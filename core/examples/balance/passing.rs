//! What a miner does about a shut box in front of them, when it is a copy and when it is not.
use super::{Match, Replay};
use mimic_core::bots::Goal;
use mimic_core::map::{KINDS, Prop};
use mimic_core::math::V2;
use mimic_core::sim::*;
use mimic_core::tuning::{REACH, SCAN_RANGE};
use std::collections::BTreeSet;

/// Close enough to make something of a box, in metres.
const NEAR: f32 = 5.0;
/// Half the picture across and up at a distance of one, assuming 74 degrees and a 16 by 10 window.
const PICTURE: (f32, f32) = (1.206, 0.754);
const LOOKING: &str = "looking for something to open";
/// Looking away for less than this is still the same meeting, in ticks.
const GAP: u32 = 120;
/// A copy met this soon after it settled was seen folding, or near enough.
const FRESH: u32 = 60;
/// Real boxes met this long before or after a copy, in the same region, were on the same walk.
const WALK: u32 = 1200;

#[derive(Clone, Copy, PartialEq, Debug)]
enum End {
    /// They went on without laying a hand on it.
    Passed,
    ScanDropped,
    /// The scan was finished, and nothing more came of it.
    ScanRead,
    LetGo,
    LastPull,
    /// The hunter sprang at this very miner.
    Sprung,
    /// The hunter left, or somebody else got to the box first.
    Gone,
}
const ENDS: [(End, &str); 7] = [
    (End::Passed, "passed"), (End::ScanDropped, "scan dropped"), (End::ScanRead, "scan read"), (End::LetGo, "bolt let go"),
    (End::LastPull, "last pull"), (End::Sprung, "sprung at"), (End::Gone, "gone first"),
];

#[derive(Clone, Debug)]
struct Meeting {
    miner: usize,
    handle: usize,
    first: bool,
    /// It folded with this miner already there, so nobody was fooled.
    watched: bool,
    region: usize,
    start: u32,
    last: u32,
    closest: (f32, u32),
    /// Cells that nobody had found yet, so that any shut box might matter.
    needed: bool,
    errand: &'static str,
    /// The miner had chosen this box to open.
    meant: bool,
    scanning: bool,
    read: bool,
    bluffed: bool,
    hand: bool,
    end: Option<(End, u32)>,
}

impl Meeting {
    fn copy(&self) -> bool { self.handle >= DISGUISED }
    fn how(&self) -> End {
        match self.end {
            Some((end @ (End::LastPull | End::Sprung), _)) => end,
            _ if self.hand => End::LetGo,
            _ if self.read => End::ScanRead,
            _ if self.scanning => End::ScanDropped,
            Some((end, _)) => end,
            None => End::Passed,
        }
    }
    /// A scan or a hand on the bolt, finished or not, even if the hunter then sprang.
    fn touched(&self) -> bool { self.scanning || self.read || self.hand || matches!(self.end, Some((End::LastPull, _))) }
}

/// What a closed copy had for company while it lasted.
#[derive(Default)]
struct Wait { since: u32, near: bool, busy: bool, met: bool }

#[derive(Default)]
pub struct Passing {
    done: Vec<Meeting>,
    waits: Vec<Wait>,
    other_hides: usize,
    /// Springs from a closed copy: at someone who had met it, at someone who saw it fold, then at anybody else. How many
    /// began, and how many landed.
    springs: [[usize; 2]; 3],
}

pub struct Sample {
    out: Passing,
    open: Vec<Meeting>,
    seen: BTreeSet<(usize, usize, usize)>,
    /// Those of them where the miner saw it fold.
    watched: BTreeSet<(usize, usize, usize)>,
    /// The hide in progress for each actor, and whether it is folded as anything at all.
    hides: Vec<Option<usize>>,
    folded: Vec<bool>,
    rising: Vec<Option<(usize, usize)>>,
    last: u32,
    miners: usize,
}

fn errand(goal: Goal) -> &'static str {
    match goal {
        Goal::Search(_) | Goal::Survey(_) => LOOKING,
        Goal::Follow(_) | Goal::Rescue(_) => "with a crewmate",
        Goal::Flee(_) | Goal::Flush(_) => "dealing with a hunter",
        Goal::BackOff(_) => "leaving a blocked door",
        Goal::Mine(_) | Goal::Take(_) | Goal::Uproot(_) | Goal::Visit(_) | Goal::Reach(_) => "on another job",
        _ => "nothing in particular",
    }
}

/// Whether the middle of a box is on this miner's screen, with no rock, tall furniture or thick fog in the way.
fn on_screen(sim: &Sim, a: &Actor, p: &Prop) -> bool {
    let to = p.pos - a.pos;
    let d = to.len();
    if d > NEAR { return false; }
    let ahead = V2::facing(a.yaw);
    let (along, across) = (to.dot(ahead), to.x * ahead.z - to.z * ahead.x);
    let rise = KINDS[p.kind as usize].h * 0.5 - a.eye();
    let deep = along * a.pitch.cos() + rise * a.pitch.sin();
    let up = rise * a.pitch.cos() - along * a.pitch.sin();
    // Look at the near face. A tall locker can screen its own centre.
    deep > 0.0 && across.abs() < deep * PICTURE.0 && up.abs() < deep * PICTURE.1
        && sim.map.sees(a.pos, p.pos - to.norm() * d.min(0.45)) && sim.gas.clear_sight(a.pos, p.pos)
}

impl Sample {
    pub fn new(sim: &Sim, miners: usize) -> Self {
        let n = sim.actors.len();
        Self { out: Passing::default(), open: vec![], seen: BTreeSet::new(), watched: BTreeSet::new(), hides: vec![None; n], folded: vec![false; n], rising: vec![None; n], last: 0, miners }
    }

    fn meeting(&mut self, miner: usize, handle: usize) -> Option<&mut Meeting> {
        self.open.iter_mut().find(|m| m.miner == miner && m.handle == handle)
    }

    /// Call once after every step, before anything else is asked of the events.
    pub fn after(&mut self, sim: &Sim, crew_active: bool) {
        for m in self.miners..sim.actors.len() {
            let a = &sim.actors[m];
            self.out.other_hides += (a.hidden() && !self.folded[m] && !a.disguise().can_be_case()) as usize;
            self.folded[m] = a.hidden();
        }
        self.listen(sim);
        self.break_cover(sim);
        if !crew_active { return; }
        for i in 0..self.miners { self.look(sim, i); }
        let mut i = 0;
        while i < self.open.len() {
            let m = &self.open[i];
            let gone = m.handle < DISGUISED && sim.map.props[m.handle].used;
            if m.end.is_some() || gone || sim.tick - m.last > GAP {
                let mut m = self.open.swap_remove(i);
                if gone && m.end.is_none() { m.end = Some((End::Gone, sim.tick)); }
                self.out.done.push(m);
            } else {
                i += 1;
            }
        }
    }

    fn listen(&mut self, sim: &Sim) {
        let last = std::mem::replace(&mut self.last, sim.event_seq);
        for e in sim.events.iter().filter(|e| e.seq > last) {
            let (a, b) = (e.a.max(0.0) as usize, e.b.max(0.0) as usize);
            match (e.what, e.to) {
                (What::ScanClear, To::One(i)) => if let Some(m) = self.meeting(i, a) { (m.read, m.bluffed) = (true, b == 1); },
                (What::ScanMimic, _) => if let Some(m) = self.meeting(a, DISGUISED + b) { m.read = true; },
                (What::Loot, To::One(i)) => if let Some(m) = self.meeting(i, b) { m.end = Some((End::LastPull, sim.tick)); },
                (What::Grapple, _) if b >= 100 => if let Some(m) = self.meeting(a, DISGUISED + b - 100) { m.end = Some((End::LastPull, sim.tick)); },
                (What::Snare, _) => if let Some((victim, met)) = self.rising[b].take() && victim == a { self.out.springs[met][1] += 1; },
                _ => {}
            }
        }
    }

    /// Follow each closed copy from the step it settles until it gets up, or opens its lid.
    fn break_cover(&mut self, sim: &Sim) {
        for m in self.miners..sim.actors.len() {
            let a = &sim.actors[m];
            let shut = a.hidden() && a.disguise().can_be_case();
            match (self.hides[m], shut) {
                (None, true) => {
                    self.hides[m] = Some(self.out.waits.len());
                    self.out.waits.push(Wait { since: sim.tick, ..Wait::default() });
                }
                (Some(hide), false) => {
                    self.hides[m] = None;
                    let victim = if let Job::Spring { victim, .. } = a.job { Some(victim) } else { None };
                    if let Some(v) = victim {
                        let who = (v, DISGUISED + m, hide);
                        let met = if self.watched.contains(&who) { 1 } else if self.seen.contains(&who) { 0 } else { 2 };
                        self.out.springs[met][0] += 1;
                        self.rising[m] = Some((v, met));
                    }
                    for o in self.open.iter_mut().filter(|o| o.handle == DISGUISED + m && o.end.is_none()) {
                        o.end = Some((if victim == Some(o.miner) { End::Sprung } else { End::Gone }, sim.tick));
                    }
                }
                _ => {}
            }
            if !shut && !matches!(a.job, Job::Spring { .. }) && a.grip == Grip::Open { self.rising[m] = None; }
        }
    }

    fn look(&mut self, sim: &Sim, i: usize) {
        let a = &sim.actors[i];
        if !a.alive || a.escaped { return; }
        let mut boxes: Vec<(usize, usize, Prop)> = vec![];
        // A scan reaches a little further than the rest.
        sim.map.near(a.pos, SCAN_RANGE, |h, p| if p.can_be_case() { boxes.push((h, 0, p.clone())); });
        for (m, hunter) in sim.actors.iter().enumerate().skip(self.miners) {
            let Some(hide) = self.hides[m] else { continue };
            self.out.waits[hide].near |= hunter.pos.dist(a.pos) <= 2.0 * NEAR;
            // Everybody can see what this one is.
            if hunter.tag <= 0.0 && hunter.pos.dist(a.pos) <= SCAN_RANGE { boxes.push((DISGUISED + m, hide, hunter.disguise())); }
        }
        for (handle, hide, p) in boxes {
            let on = a.job.mechanism() == Focus::Prop(handle) || a.job == Job::Scan(handle);
            if !on && !on_screen(sim, a, &p) { continue; }
            if !a.free() || !on && (a.laden() || a.head_down()) {
                if handle >= DISGUISED { self.out.waits[hide].busy = true; }
                continue;
            }
            if handle >= DISGUISED { self.out.waits[hide].met = true; }
            if self.meeting(i, handle).is_none() {
                let first = self.seen.insert((i, handle, hide));
                let watched = handle >= DISGUISED && sim.tick - self.out.waits[hide].since < FRESH;
                if watched { self.watched.insert((i, handle, hide)); }
                self.open.push(Meeting {
                    miner: i, handle, first, watched, region: sim.map.sector_at(p.pos), start: sim.tick, last: sim.tick, closest: (f32::MAX, 0),
                    needed: sim.lift == Lift::Waiting && sim.to_find() > 0, errand: errand(a.brain.goal),
                    meant: false, scanning: false, read: false, bluffed: false, hand: false, end: None,
                });
            }
            let m = self.meeting(i, handle).unwrap();
            m.last = sim.tick;
            let d = a.pos.dist(p.pos);
            if d < m.closest.0 { m.closest = (d, sim.tick); }
            m.meant |= matches!(a.brain.goal, Goal::Search(at) if at == p.pos);
            m.scanning |= a.job == Job::Scan(handle);
            m.hand |= a.job.mechanism() == Focus::Prop(handle);
        }
    }

    pub fn finish(mut self) -> Passing {
        self.out.done.append(&mut self.open);
        self.out.done.sort_by_key(|m| (m.start, m.miner, m.handle));
        self.out
    }
}

fn share(part: usize, whole: usize) -> String {
    format!("{part}/{whole} ({:.1}%)", 100.0 * part as f32 / whole.max(1) as f32)
}

fn tally<'a>(name: &str, group: impl Iterator<Item = &'a Meeting> + Clone) {
    let of = |end| group.clone().filter(|m| m.how() == end).count();
    let line: Vec<String> = ENDS.iter().map(|&(end, label)| format!("{label} {}", of(end))).collect();
    println!("  {name}: {}. {}", group.clone().count(), line.join(", "));
}

fn answered<'a>(name: &str, group: impl Iterator<Item = &'a Meeting> + Clone) {
    let n = group.clone().count();
    println!("  {name}: touched {}, last pull {}", share(group.clone().filter(|m| m.touched()).count(), n), share(group.filter(|m| m.how() == End::LastPull).count(), n));
}

pub fn match_line(p: &Passing) {
    let of = |f: &dyn Fn(&Meeting) -> bool| p.done.iter().filter(|m| m.copy() && f(m)).count();
    println!("    copies met {} ({} first), touched {}, last pull {}, sprung at {}; real boxes met {}, last pull {}",
        of(&|_| true), of(&|m| m.first), of(&Meeting::touched), of(&|m| m.how() == End::LastPull), of(&|m| m.how() == End::Sprung),
        p.done.iter().filter(|m| !m.copy()).count(), p.done.iter().filter(|m| !m.copy() && m.how() == End::LastPull).count());
}

pub fn report(all: &[Match], replay: &Replay) {
    if all.is_empty() { return; }
    let every = all.iter().flat_map(|m| &m.passing.done);
    let copies = every.clone().filter(|m| m.copy());
    let real = every.clone().filter(|m| !m.copy());
    let waits = all.iter().flat_map(|m| &m.passing.waits);
    let n = waits.clone().count();
    let count = |f: fn(&Wait) -> bool| share(waits.clone().filter(|w| f(w)).count(), n);
    println!("closed copies {n}, other hides {}", all.iter().map(|m| m.passing.other_hides).sum::<usize>());
    println!("  met by a miner who could use one {}, only by busy hands {}, only within {} m {}, nobody within {} m {}",
        count(|w| w.met), count(|w| !w.met && w.busy), 2.0 * NEAR, count(|w| !w.met && !w.busy && w.near), 2.0 * NEAR, count(|w| !w.near));
    println!("meetings");
    tally("copies, first", copies.clone().filter(|m| m.first));
    tally("copies, again", copies.clone().filter(|m| !m.first));
    tally("real, first", real.clone().filter(|m| m.first));
    tally("real, again", real.clone().filter(|m| !m.first));

    println!("copies that settled with the miner already there: {}", share(copies.clone().filter(|m| m.first && m.watched).count(), copies.clone().filter(|m| m.first).count()));
    println!("the rest leave those out");
    let every = every.filter(|m| !m.watched);
    let copies = every.clone().filter(|m| m.copy());
    let real = every.clone().filter(|m| !m.copy());
    println!("first meetings, by what the crew needed");
    for (needed, name) in [(true, "cells to find"), (false, "none to find")] {
        answered(&format!("copies, {name}"), copies.clone().filter(|m| m.first && m.needed == needed));
        answered(&format!("real, {name}"), real.clone().filter(|m| m.first && m.needed == needed));
    }
    println!("first meetings with cells to find, by what the miner was doing");
    let wanted = every.clone().filter(|m| m.first && m.needed);
    for name in wanted.clone().map(|m| m.errand).collect::<BTreeSet<_>>() {
        answered(&format!("copies, {name}"), wanted.clone().filter(|m| m.copy() && m.errand == name));
        answered(&format!("real, {name}"), wanted.clone().filter(|m| !m.copy() && m.errand == name));
    }
    println!("first meetings with cells to find, {LOOKING}");
    tally("copies", wanted.clone().filter(|m| m.copy() && m.errand == LOOKING));
    tally("real", wanted.clone().filter(|m| !m.copy() && m.errand == LOOKING));
    println!("first meetings with cells to find, within reach");
    answered("copies", wanted.clone().filter(|m| m.copy() && m.closest.0 <= REACH));
    answered("real", wanted.clone().filter(|m| !m.copy() && m.closest.0 <= REACH));
    // The same miner, in the same region, at about the same time.
    let (mut pairs, mut boxes) = (vec![], vec![]);
    for m in all {
        let done = &m.passing.done;
        let mut beside = BTreeSet::new();
        for c in done.iter().filter(|c| c.copy() && !c.watched && c.first && c.needed) {
            let near: Vec<_> = done.iter().enumerate().filter(|(_, r)| !r.copy() && r.first && r.needed && r.miner == c.miner && r.region == c.region && r.start.abs_diff(c.start) <= WALK).map(|(k, _)| k).collect();
            if !near.is_empty() { pairs.push(c); beside.extend(near); }
        }
        boxes.extend(beside.into_iter().map(|k| &done[k]));
    }
    println!("first meetings with cells to find, copy and real box on one walk");
    answered("copies", pairs.iter().copied());
    answered("real", boxes.iter().copied());
    answered("copies, looking", pairs.iter().copied().filter(|m| m.errand == LOOKING));
    answered("real, looking", boxes.iter().copied().filter(|m| m.errand == LOOKING));

    println!("why a copy in need went untouched, first meetings");
    let left: Vec<_> = wanted.clone().filter(|m| m.copy() && !m.touched()).collect();
    let of = |f: &dyn Fn(&Meeting) -> bool| share(left.iter().filter(|m| f(m)).count(), left.len());
    let cover = |m: &Meeting| matches!(m.how(), End::Gone | End::Sprung);
    println!("  hunter sprang at them {}, hunter left first {}, chosen then left {}, looking but chose another {}, on some other errand {}",
        of(&|m| m.how() == End::Sprung), of(&|m| m.how() == End::Gone), of(&|m| !cover(m) && m.meant), of(&|m| !cover(m) && !m.meant && m.errand == LOOKING),
        of(&|m| !cover(m) && !m.meant && m.errand != LOOKING));

    let springs = all.iter().fold([[0; 2]; 3], |mut sum, m| { for i in 0..3 { for j in 0..2 { sum[i][j] += m.passing.springs[i][j]; } } sum });
    println!("springs from a closed copy: {} at a miner who had met it, {} landed; {} at one who saw it fold, {} landed; {} at anybody else, {} landed",
        springs[0][0], springs[0][1], springs[1][0], springs[1][1], springs[2][0], springs[2][1]);
    println!("shifts with at least one, of {}", all.len());
    let shifts = |f: &dyn Fn(&Meeting) -> bool| all.iter().filter(|m| m.passing.done.iter().any(|x| x.copy() && !x.watched && f(x))).count();
    println!("  copy met {}, met with cells to find {}, touched {}, scan read {}, bluffed {}, last pull {}, last pull after a bluff {}, sprung at after a meeting {}",
        shifts(&|_| true), shifts(&|m| m.needed), shifts(&Meeting::touched), shifts(&|m| m.read), shifts(&|m| m.bluffed),
        shifts(&|m| m.how() == End::LastPull), shifts(&|m| m.how() == End::LastPull && m.bluffed), shifts(&|m| m.how() == End::Sprung));
    let mut met: Vec<_> = all.iter().map(|m| m.passing.done.iter().filter(|x| x.copy() && !x.watched && x.first).count()).collect();
    met.sort_unstable();
    println!("  first meetings with a copy per shift: lowest {}, median {}, highest {}", met[0], met[met.len() / 2], met[met.len() - 1]);

    let found = |f: &dyn Fn(&Meeting) -> bool| all.iter().flat_map(|m| m.passing.done.iter().map(move |x| (m.seed, x))).filter(|(_, x)| x.copy() && !x.watched && f(x))
        .min_by(|a, b| a.1.closest.0.total_cmp(&b.1.closest.0));
    let show = |name: &str, seed: u32, tick: u32, m: &Meeting| {
        let command = replay.command(seed, tick.max(1), &[m.miner, m.handle - DISGUISED]);
        println!("{name}, {:.1} m, {}: {command}", m.closest.0, m.errand);
    };
    if let Some((seed, m)) = found(&|m| m.first && m.needed && m.how() == End::Passed && m.errand == LOOKING) { show("closest pass while looking", seed, m.closest.1, m); }
    if let Some((seed, m)) = found(&|m| m.first && m.needed && m.how() == End::Passed && m.errand == "on another job") { show("closest pass on another job", seed, m.closest.1, m); }
    if let Some((seed, m)) = found(&|m| m.how() == End::LastPull && m.bluffed).or_else(|| found(&|m| m.how() == End::LastPull)) { show("deceived", seed, m.end.unwrap().1.saturating_sub(20), m); }
}
