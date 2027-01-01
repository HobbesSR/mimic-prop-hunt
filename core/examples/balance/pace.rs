use super::Match;
use mimic_core::math::V2;
use mimic_core::sim::{DT, Event, Held, Job, Outcome, Sim, Team, What};

/// Close enough that a miner who sees a hunter would jump.
const CLOSE: f32 = 7.0;
/// Quieter than this for this long and a player starts to look at the clock.
const DULL: f32 = 45.0;

/// How one seat's shift went, from the first tick to its death, its escape or the end.
#[derive(Clone, Default)]
struct Seat {
    ticks: u32,
    /// Ticks since the last thing that would make this player sit up, and the longest run of them.
    calm: u32,
    longest: u32,
    dull: u32,
    /// Runs of attention, a few seconds apart at least.
    beats: u32,
    first: Option<f32>,
    /// Working, travelling, held and standing still for a miner. Set, on the move and out of the fight for a hunter.
    spent: [u32; 4],
    strikes: [usize; 3],
}

impl Seat {
    fn beat(&mut self) {
        self.beats += (self.beats == 0 || self.calm as f32 * DT > 4.0) as u32;
        self.first.get_or_insert(self.ticks as f32 * DT);
        self.calm = 0;
    }

    fn rest(&mut self) {
        self.ticks += 1;
        self.calm += 1;
        self.longest = self.longest.max(self.calm);
        self.dull += (self.calm as f32 * DT > DULL) as u32;
    }
}

/// Consecutive active steps near their first position, including completed spells.
#[derive(Clone, Default)]
struct Walk {
    from: V2,
    ticks: u32,
    total: u32,
    long: u32,
    longest: Option<(u32, u32)>, // duration and first tick
}

impl Walk {
    // Count a spell as it reaches each threshold, even if the match ends mid-step.
    fn watch(&mut self, active: bool, pos: V2, tick: u32, radius: f32, threshold: u32, long: u32) {
        if !active {
            self.ticks = 0;
            return;
        }
        if self.ticks == 0 || pos.dist(self.from) > radius {
            self.from = pos;
            self.ticks = 0;
        }
        self.ticks += 1;
        self.total += (self.ticks == threshold) as u32;
        self.long += (self.ticks == long) as u32;
        if self.ticks >= threshold && self.longest.is_none_or(|(duration, _)| self.ticks > duration) {
            self.longest = Some((self.ticks, tick + 1 - self.ticks));
        }
    }
}

/// One time somebody was caught, until they are loose or dead.
struct Catch {
    act: usize,
    victim: usize,
    /// How far the nearest free teammate has to walk, and whether the hunter came out of hiding.
    help: f32,
    cover: bool,
    tight: bool,
    tick: u32,
    ended: Option<(u32, bool)>,
}

#[derive(Default)]
pub struct Pace {
    hiding: Vec<bool>,
    catches: Vec<Catch>,
    miners: Vec<Seat>,
    walks: Vec<(Walk, Walk)>,
    hunters: Vec<Seat>,
    deaths: [usize; 3],
    /// Miners alive and jobs still owed as the last act begins.
    last_act: Option<(usize, usize)>,
    /// Traps sprung by a lid, how many ended in a meal, and the same for a spring from cover.
    lids: [usize; 2],
    held_by: Vec<bool>,
    alive_at_call: Option<usize>,
    charge_at_call: f32,
    out: usize,
}

impl Pace {
    pub fn new(sim: &Sim, miners: usize) -> Self {
        Self { miners: vec![Seat::default(); miners], hunters: vec![Seat::default(); sim.actors.len() - miners],
            walks: vec![(Walk::default(), Walk::default()); miners],
            hiding: vec![false; sim.actors.len()],
            held_by: vec![false; miners], ..Self::default() }
    }

    /// A spring shows its legs before it lands, so remember who began this step in cover or coming out of it.
    pub fn before(&mut self, sim: &Sim) {
        for (was, a) in self.hiding.iter_mut().zip(&sim.actors) {
            *was = a.hidden() || matches!(a.job, Job::Spring { .. });
        }
    }

    fn caught(&mut self, sim: &Sim, e: &Event) {
        let (victim, by) = (e.a as usize, (e.b % 100.0) as usize);
        let at = sim.actors[victim].pos;
        let help = sim.actors[..self.miners.len()].iter().enumerate()
            .filter(|(i, a)| *i != victim && a.alive && !a.escaped && a.held == Held::No)
            .map(|(_, a)| sim.map.walk(a.pos, at)).fold(f32::INFINITY, f32::min);
        let cover = self.hiding.get(by).copied().unwrap_or(false);
        self.catches.push(Catch { act: sim.act, victim, help, cover, tight: false, tick: sim.tick, ended: None });
    }

    fn open(&mut self, victim: usize) -> Option<&mut Catch> {
        self.catches.iter_mut().rev().find(|c| c.victim == victim && c.ended.is_none())
    }

    pub fn after(&mut self, sim: &Sim, crew_active: bool) {
        let count = self.miners.len();
        let (crew, hive) = sim.actors.split_at(count);
        for (j, (seat, h)) in self.hunters.iter_mut().zip(hive).enumerate() {
            if !h.alive { continue; }
            seat.rest();
            seat.spent[if h.repelled > 0.0 { 2 } else if h.hidden() { 0 } else { 1 }] += 1;
            let slot = count + j;
            let near = sim.contact(slot);
            if near.prey.is_some() || near.guarded || h.seized() || sim.scan_progress(slot) > 0.0 || sim.latch_progress(slot).is_some() {
                seat.beat();
            }
        }
        if !crew_active { return; }
        if sim.act == 2 && self.last_act.is_none() {
            self.last_act = Some((crew.iter().filter(|a| a.alive).count(), (sim.cells_wanted() - sim.cells_in()).max(0) as usize));
        }
        for ((small, large), a) in self.walks.iter_mut().zip(crew) {
            let active = a.free_miner() && a.job == Job::None && a.input.mx * a.input.mx + a.input.mz * a.input.mz > 0.5;
            small.watch(active, a.pos, sim.tick, 0.9, 120, 300);
            large.watch(active, a.pos, sim.tick, 3.0, 480, 901);
        }
        for (i, (seat, a)) in self.miners.iter_mut().zip(crew).enumerate() {
            if !a.alive || a.escaped { continue; }
            seat.rest();
            let kind = if a.held != Held::No { 2 } else if a.job != Job::None { 0 } else if a.vel.len() > 0.5 { 1 } else { 3 };
            seat.spent[kind] += 1;
            let close = hive.iter().enumerate().any(|(j, h)| h.alive && !h.hidden() && h.pos.dist(a.pos) < CLOSE && sim.miner_sees(i, count + j));
            if a.held != Held::No || close { seat.beat(); }
        }
    }

    pub fn observe(&mut self, sim: &Sim, e: &Event) {
        let count = self.miners.len();
        match e.what {
            What::Snare => self.caught(sim, e),
            What::Grapple => {
                if self.open(e.a as usize).is_none() { self.caught(sim, e); }
                if let Some(c) = self.open(e.a as usize) { c.tight = true; }
            }
            What::Freed | What::Eaten => if let Some(c) = self.open(e.a as usize) {
                c.ended = Some((sim.tick, e.what == What::Eaten));
            },
            _ => {}
        }
        match e.what {
            What::Snare => if let Some(seat) = (e.b as usize).checked_sub(count).and_then(|j| self.hunters.get_mut(j)) {
                seat.strikes[sim.act] += 1;
                self.held_by[e.a as usize] = false;
            },
            What::Grapple if e.b >= 100.0 => {
                self.lids[0] += 1;
                self.held_by[e.a as usize] = true;
            }
            What::Freed => self.held_by[e.a as usize] = false,
            What::Eaten => {
                self.deaths[sim.act] += 1;
                self.lids[1] += std::mem::take(&mut self.held_by[e.a as usize]) as usize;
            }
            What::LiftCalled => {
                self.alive_at_call = Some(sim.actors[..count].iter().filter(|a| a.alive).count());
                self.charge_at_call = sim.clock;
            }
            _ => {}
        }
    }

    pub fn finish(&mut self, sim: &Sim) {
        self.out = sim.actors.iter().filter(|a| a.team == Team::Miner && a.escaped).count();
    }
}

#[test]
fn the_first_wait_begins_when_that_side_can_move() {
    let mut sim = Sim::new(7, 2, 1);
    sim.descend(3);
    let mut pace = Pace::new(&sim, 2);
    for _ in 0..4 {
        let crew_active = !sim.descending();
        pace.before(&sim);
        sim.step();
        pace.after(&sim, crew_active);
    }
    assert_eq!(sim.tick, 4);
    assert_eq!(pace.hunters[0].ticks, 4);
    for seat in &mut pace.miners {
        assert_eq!(seat.ticks, 1);
        seat.beat();
        assert_eq!(seat.first, Some(DT));
    }
}

fn middle(mut list: Vec<f32>, at: f32) -> f32 {
    list.sort_by(f32::total_cmp);
    list.get(((list.len() as f32 - 1.0) * at) as usize).copied().unwrap_or(0.0)
}

pub fn report(all: &[Match]) {
    let n = all.len() as f32;
    let secs = |t: u32| t as f32 * DT;
    for (label, kinds, pick) in [
        ("miner", ["working", "travelling", "held", "standing"], (|p: &Pace| &p.miners) as fn(&Pace) -> &Vec<Seat>),
        ("hunter", ["set", "roaming", "sprayed", ""], |p: &Pace| &p.hunters),
    ] {
        let seats: Vec<&Seat> = all.iter().flat_map(|m| pick(&m.pace)).collect();
        let total: u32 = seats.iter().map(|s| s.ticks).sum();
        let share = |t: u32| 100.0 * t as f32 / total as f32;
        let calm: Vec<f32> = seats.iter().map(|s| secs(s.longest)).collect();
        println!("pace {label}: a scare or a chance every {:.0}s, the first at {:.0}s, longest wait {:.0}s (one in ten over {:.0}s), {:.0}% of the time over {DULL:.0}s since the last",
            secs(total) / seats.iter().map(|s| s.beats).sum::<u32>().max(1) as f32,
            middle(seats.iter().filter_map(|s| s.first).collect(), 0.5), middle(calm.clone(), 0.5), middle(calm, 0.9),
            share(seats.iter().map(|s| s.dull).sum()));
        let spent: Vec<String> = kinds.iter().enumerate().filter(|(_, k)| !k.is_empty())
            .map(|(i, k)| format!("{k} {:.0}%", share(seats.iter().map(|s| s.spent[i]).sum()))).collect();
        println!("pace {label} time: {}", spent.join(", "));
    }
    let walks = all.iter().flat_map(|m| m.pace.walks.iter().enumerate().map(move |(slot, pair)| (m.seed, slot, pair)));
    let small_total: u32 = walks.clone().map(|(_, _, (small, _))| small.total).sum();
    let small_long: u32 = walks.clone().map(|(_, _, (small, _))| small.long).sum();
    let large_total: u32 = walks.clone().map(|(_, _, (_, large))| large.total).sum();
    let large_long: u32 = walks.clone().map(|(_, _, (_, large))| large.long).sum();
    let longest = walks.filter_map(|(seed, slot, (_, large))| large.longest.map(|(duration, first)| (duration, seed, slot, first)))
        .max_by_key(|&(duration, _, _, _)| duration);
    let replay = longest.map_or_else(|| "none".to_string(), |(duration, seed, slot, first)|
        format!("{:.1}s at index {seed}, slot {slot}, replay tick {}", secs(duration), first + duration / 2));
    println!("pace confined movement within 0.9 m {small_total} spells of 2s+ ({small_long} of 5s+), within 3 m {large_total} of 8s+ ({large_long} over 15s), longest 3 m {replay}");
    let hunters: Vec<&Seat> = all.iter().flat_map(|m| &m.pace.hunters).collect();
    let acts = |f: &dyn Fn(&Seat, usize) -> usize| (0..3).map(|a| format!("{:.2}", hunters.iter().map(|s| f(s, a)).sum::<usize>() as f32 / n)).collect::<Vec<_>>().join(" / ");
    println!("pace snares by act {}; hunters who never snared anyone {:.0}%", acts(&|s, a| s.strikes[a]),
        100.0 * hunters.iter().filter(|s| s.strikes.iter().sum::<usize>() == 0).count() as f32 / hunters.len() as f32);
    let deaths = |a: usize| all.iter().map(|m| m.pace.deaths[a]).sum::<usize>() as f32 / n;
    let early = all.iter().filter(|m| m.pace.deaths[0] + m.pace.deaths[1] > 0).count() as f32 / n;
    println!("pace deaths by act {:.2} / {:.2} / {:.2} a match; somebody dies before the last act in {:.0}% of shifts; lids caught {:.2} and killed {:.2}",
        deaths(0), deaths(1), deaths(2), 100.0 * early,
        all.iter().map(|m| m.pace.lids[0]).sum::<usize>() as f32 / n, all.iter().map(|m| m.pace.lids[1]).sum::<usize>() as f32 / n);
    for act in 0..3 {
        let line: Vec<String> = [(0.0, 6.0, "under 6 m"), (6.0, 14.0, "6 to 14 m"), (14.0, 26.0, "14 to 26 m"), (26.0, f32::INFINITY, "further or none")].iter().map(|&(near, far, label)| {
            let some: Vec<&Catch> = all.iter().flat_map(|m| &m.pace.catches).filter(|c| c.act == act && c.help >= near && (c.help < far || far.is_infinite())).collect();
            let eaten = some.iter().filter(|c| c.ended.is_some_and(|(_, eaten)| eaten)).count();
            let tight = some.iter().filter(|c| c.tight).count();
            let held: Vec<f32> = some.iter().filter_map(|c| c.ended.map(|(t, _)| (t - c.tick) as f32 * DT)).collect();
            format!("{label} {:.2} ({:.0}% from cover, {:.0}% held tight, {:.0}% eaten, median {:.1}s)", some.len() as f32 / n,
                100.0 * some.iter().filter(|c| c.cover).count() as f32 / some.len().max(1) as f32,
                100.0 * tight as f32 / some.len().max(1) as f32, 100.0 * eaten as f32 / some.len().max(1) as f32, middle(held, 0.5))
        }).collect();
        println!("pace catches in act {} by the nearest help: {}", act + 1, line.join("; "));
    }
    // Is it still open? How the last act turns out for each state it can start in.
    let mut states = std::collections::BTreeMap::<(usize, usize), (usize, usize)>::new();
    for m in all {
        if let Some((alive, owed)) = m.pace.last_act {
            let s = states.entry((alive, owed.min(2))).or_default();
            s.0 += 1;
            s.1 += (m.outcome == Outcome::Escaped) as usize;
        }
    }
    let line: Vec<String> = states.iter().rev().filter(|(_, s)| s.0 as f32 >= 0.03 * n)
        .map(|((alive, owed), s)| format!("{alive} alive {owed}{} owed: {:.0}% of {}", if *owed == 2 { "+" } else { "" }, 100.0 * s.1 as f32 / s.0 as f32, s.0)).collect();
    println!("pace escape from the start of the last act, {}", line.join("; "));
    let miners = all.first().map_or(0, |m| m.pace.miners.len());
    let out: Vec<String> = (0..=miners).map(|k| format!("{k}: {:.0}%", 100.0 * all.iter().filter(|m| m.pace.out == k).count() as f32 / n)).collect();
    let calls: Vec<&Match> = all.iter().filter(|m| m.pace.alive_at_call.is_some()).collect();
    println!("pace miners who got out, {}; called in {:.0}% with {:.0}s of charge left, and {:.0}% of those calls still lost everyone", out.join(" "),
        100.0 * calls.len() as f32 / n, middle(calls.iter().map(|m| m.pace.charge_at_call).collect(), 0.5),
        100.0 * calls.iter().filter(|m| m.pace.out == 0).count() as f32 / calls.len().max(1) as f32);
}
