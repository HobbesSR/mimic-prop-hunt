use super::Match;
use mimic_core::bots::Goal;
use mimic_core::map::Station;
use mimic_core::math::V2;
use mimic_core::sim::{DT, Event, Focus, Grip, Held, Job, Lift, Sim, What, btn};

#[derive(Default)]
pub struct Crew {
    enabled: u64,
    stutter: u64,
    switches: u64,
    rapid: u64,
    idle: Bouts,
    stationary: Bouts,
    missed_tap: Bouts,
    retakes: u64,
    repeated: u64,
    loads: Loads,
}

#[derive(Default)]
struct Bouts {
    count: u64,
    ticks: u64,
    worst: Option<(u32, u32, usize)>, // duration, starting tick, slot
}

#[derive(Clone, Copy)]
struct Bout {
    anchor: V2,
    start: u32,
    ticks: u32,
}

impl Bouts {
    fn end(&mut self, bout: Option<Bout>, slot: usize) {
        if let Some(bout) = bout && bout.ticks >= 600 {
            self.count += 1;
            self.ticks += u64::from(bout.ticks);
            if self.worst.is_none_or(|worst| bout.ticks > worst.0) {
                self.worst = Some((bout.ticks, bout.start, slot));
            }
        }
    }

    fn sample(&mut self, bout: &mut Option<Bout>, eligible: bool, pos: V2, tick: u32, slot: usize) {
        if !eligible || bout.is_some_and(|b| b.anchor.dist(pos) > 0.65) {
            self.end(bout.take(), slot);
        }
        if eligible {
            let current = bout.get_or_insert(Bout { anchor: pos, start: tick, ticks: 0 });
            current.ticks += 1;
        }
    }
}

/// Estimate who took a load set down with Q. Floor pickups give the
/// miner's position rather than the handle of a heap or cell.
struct SetDown {
    owner: usize,
    tick: u32,
    ore: bool,
    at: V2,
    picked: Option<usize>,
    run: usize,
    start: u32,
}

#[derive(Default)]
struct Loads {
    drops: u64,
    back: u64,
    passed: u64,
    hooks: u64,
    repeats: u64,
    deliveries: u64,
    still_loaded: u64,
    longest: Option<(usize, u32, usize)>,
}

impl Loads {
    fn observe(&mut self, floor: &mut Vec<SetDown>, sim: &Sim, e: &Event) {
        let i = e.a as usize;
        if matches!(e.what, What::CoreFed | What::OreBanked) {
            self.deliveries += u64::from(sim.actors[i].harnessed());
            self.still_loaded += u64::from(sim.actors[i].hauling());
            return;
        }
        let ore = matches!(e.what, What::OreTaken | What::OreDropped);
        let a = &sim.actors[i];
        floor.retain(|item| sim.tick - item.tick <= 720);
        if matches!(e.what, What::CoreDropped | What::OreDropped) {
            if sim.lift != Lift::Waiting || a.brain.goal != Goal::Drop || a.before & btn::DROP == 0 { return; }
            self.drops += 1;
            let mut current = SetDown { owner: i, tick: sim.tick, ore, at: e.pos, picked: None, run: 1, start: sim.tick };
            if let Some(last) = floor.iter().rev().find(|d| d.owner == i && d.ore == ore)
                && last.picked == Some(i) && last.at.dist(e.pos) <= 2.0 {
                current.run += last.run;
                current.start = last.start;
                self.repeats += 1;
                if self.longest.is_none_or(|(length, _, _)| length < current.run) {
                    self.longest = Some((current.run, current.start, i));
                }
            }
            floor.push(current);
        } else if let Some(last) = floor.iter_mut().rev().find(|d| d.ore == ore && d.picked.is_none() && d.at.dist(e.pos) <= 2.0) {
            last.picked = Some(i);
            if last.owner == i {
                self.back += 1;
            } else {
                self.passed += 1;
                self.hooks += u64::from(a.harnessed());
            }
        }
    }
}

#[derive(Default)]
struct Miner {
    lamp: bool,
    last_switch: Option<u32>,
    idle: Option<Bout>,
    stationary: Option<Bout>,
    missed_tap: Option<Bout>,
    last_take: Option<u32>,
    returned: bool,
    consecutive: usize,
}

pub struct Sample {
    stats: Crew,
    miners: Vec<Miner>,
    floor: Vec<SetDown>,
}

impl Sample {
    pub fn new(sim: &Sim, miners: usize) -> Self {
        Self {
            stats: Crew::default(),
            floor: vec![],
            miners: sim.actors.iter().take(miners).map(|a| Miner {
                lamp: a.lamp, ..Miner::default()
            }).collect(),
        }
    }

    pub fn after(&mut self, sim: &Sim) {
        for (slot, state) in self.miners.iter_mut().enumerate() {
            let actor = &sim.actors[slot];
            let active = actor.alive && !actor.escaped;
            if active {
                self.stats.enabled += u64::from(actor.lamp);
                self.stats.stutter += u64::from(actor.lamp && !sim.shining(actor));
                if actor.lamp != state.lamp {
                    self.stats.switches += 1;
                    self.stats.rapid += u64::from(state.last_switch.is_some_and(|tick| sim.tick - tick < 60));
                    state.last_switch = Some(sim.tick);
                }
                state.lamp = actor.lamp;
            }
            let eligible = active && actor.held == Held::No && actor.grip == Grip::Open
                && sim.lift == Lift::Waiting && actor.stagger <= 0.0 && actor.job == Job::None;
            self.stats.stationary.sample(&mut state.stationary, eligible, actor.pos, sim.tick, slot);
            self.stats.idle.sample(&mut state.idle, eligible && actor.brain.idle(), actor.pos, sim.tick, slot);
            let holding = eligible && actor.before & btn::USE != 0
                && matches!(actor.focus, Focus::Station(s) if actor.brain.goal_station() == Some(s))
                && sim.offer(slot, actor.focus).is_some_and(Job::at_once);
            self.stats.missed_tap.sample(&mut state.missed_tap, holding, actor.pos, sim.tick, slot);
        }
    }

    pub fn observe(&mut self, sim: &Sim, e: &Event) {
        let slot = e.a as usize;
        match e.what {
            What::CoreFed | What::OreBanked if slot < self.miners.len() =>
                self.stats.loads.observe(&mut self.floor, sim, e),
            What::CoreDropped | What::OreDropped | What::OreTaken =>
                self.stats.loads.observe(&mut self.floor, sim, e),
            What::CoreTaken if matches!(sim.actors[slot].focus, Focus::Core(_)) =>
                self.stats.loads.observe(&mut self.floor, sim, e),
            What::KitReturned => self.miners[slot].returned = true,
            What::KitTaken if matches!(sim.actors[slot].focus, Focus::Station(s) if sim.map.stations[s].what == Station::KitBench) => {
                let state = &mut self.miners[slot];
                let again = state.returned && state.last_take.is_some_and(|t| sim.tick - t <= 300);
                state.consecutive = if again { state.consecutive + 1 } else { 1 };
                self.stats.retakes += u64::from(again);
                self.stats.repeated += u64::from(state.consecutive == 3);
                state.last_take = Some(sim.tick);
                state.returned = false;
            }
            _ => {}
        }
    }

    pub fn finish(mut self) -> Crew {
        for (slot, miner) in self.miners.iter_mut().enumerate() {
            self.stats.idle.end(miner.idle.take(), slot);
            self.stats.stationary.end(miner.stationary.take(), slot);
            self.stats.missed_tap.end(miner.missed_tap.take(), slot);
        }
        self.stats
    }
}

pub fn report(all: &[Match]) {
    let sum = |f: fn(&Crew) -> u64| all.iter().map(|m| f(&m.crew)).sum::<u64>();
    println!("crew lamps enabled {:.1}s, switches {}, rapid switches {}, stutter dark {:.1}s",
        sum(|c| c.enabled) as f64 * DT as f64, sum(|c| c.switches), sum(|c| c.rapid),
        sum(|c| c.stutter) as f64 * DT as f64);
    for (label, select) in [("idle", (|c: &Crew| &c.idle) as fn(&Crew) -> &Bouts),
                            ("stationary", |c: &Crew| &c.stationary),
                            ("missed tap", |c: &Crew| &c.missed_tap)] {
        let count: u64 = all.iter().map(|m| select(&m.crew).count).sum();
        let ticks: u64 = all.iter().map(|m| select(&m.crew).ticks).sum();
        let worst = all.iter().filter_map(|m| select(&m.crew).worst.map(|b| (m.seed, b)))
            .max_by_key(|(_, b)| b.0);
        print!("crew {label} bouts {count}, duration {:.1}s", ticks as f64 * DT as f64);
        if let Some((index, (duration, tick, slot))) = worst {
            print!(", longest {:.1}s at index {index} slot {slot} tick {tick}", duration as f64 * DT as f64);
        }
        println!();
    }
    println!("crew rapid kit retakes {}, runs of three or more {}", sum(|c| c.retakes), sum(|c| c.repeated));
    print!("crew loads set down {}, collected by a teammate {} ({} on hooks), taken back {}, set down again {}",
        sum(|c| c.loads.drops), sum(|c| c.loads.passed), sum(|c| c.loads.hooks), sum(|c| c.loads.back), sum(|c| c.loads.repeats));
    let longest = all.iter().filter_map(|m| m.crew.loads.longest.map(|run| (m.seed, run)))
        .max_by_key(|(_, run)| run.0);
    if let Some((index, (length, tick, slot))) = longest {
        print!(", longest run {length} at index {index} slot {slot} tick {tick}");
    }
    println!();
    println!("crew deposits on hooks {}, with a load left after depositing {}",
        sum(|c| c.loads.deliveries), sum(|c| c.loads.still_loaded));
}
