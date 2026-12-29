//! One person's shift. What they knew, and what was really beside them.
use mimic_core::sim::*;
use mimic_core::tuning::*;
use mimic_core::workshop::Kit;

use crate::{REGIONS, SHAPES, cargo};

/// Closer than this, somebody in the way of a hidden hunter could be taken.
const REACH: f32 = 5.0;

pub struct Witness {
    i: usize,
    miners: usize,
    place: usize,
    near: Vec<Option<(f32, f32)>>,
    company: Option<usize>,
    goal: String,
    job: String,
    dark: bool,
    scared: bool,
    /// Whether it had its head up from its work a moment ago.
    up: bool,
    grid: i32,
    last: u32,
    hands: (i32, bool, i32, i32, Kit),
    alone_since: f32,
}

impl Witness {
    pub fn new(sim: &Sim, i: usize, miners: usize) -> Self {
        Self { i, miners, place: 99, near: vec![None; sim.actors.len()], company: Some(0), goal: String::new(), job: String::new(), dark: false, scared: false, up: false,
            grid: 10, last: 0, hands: (0, false, 0, 2, Kit::None), alone_since: 0.0 }
    }

    fn who(&self, i: usize) -> String { if i < self.miners { format!("M{}", i + 1) } else { format!("H{}", i + 1 - self.miners) } }

    pub fn step(&mut self, sim: &Sim) {
        let (i, now) = (self.i, sim.time);
        let a = &sim.actors[i];
        let say = |s: String| println!("{:4.0}:{:02.0}  {s}", (now / 60.0).floor(), (now % 60.0).floor());
        let events: Vec<Event> = sim.events.iter().filter(|e| e.seq > self.last).copied().collect();
        self.last = sim.event_seq;
        let grid = (sim.grid * 5.0).ceil() as i32;
        if grid != self.grid { self.grid = grid; say(format!("-- grid {}%. Cells {}/{}, richium {}/{}, {} cells still to find", grid * 20, sim.cells_in(), sim.cells_wanted(), sim.ore, sim.quota, sim.to_find())); }
        for e in &events { self.event(sim, e, &say); }
        if !a.alive || a.escaped { return; }

        let free: Vec<(f32, usize)> = (0..self.miners).filter(|o| *o != i && sim.actors[*o].alive && !sim.actors[*o].escaped).map(|o| (sim.map.walk(a.pos, sim.actors[o].pos), o)).collect();
        if i < self.miners {
            let friend = free.iter().filter(|(d, _)| *d < if self.company.is_some() { 16.0 } else { 11.0 }).min_by(|x, y| x.0.total_cmp(&y.0)).map(|x| x.1);
            match (self.company, friend) {
                (Some(_), None) => { self.alone_since = now; say(format!("is on its own now (nearest is {:.0} m off)", free.iter().map(|x| x.0).fold(999.0, f32::min))); }
                (None, Some(o)) => say(format!("meets {} after {:.0} s alone", self.who(o), now - self.alone_since)),
                _ => {}
            }
            self.company = friend;
        }
        let dark = a.light < DARK * 0.8 || self.dark && a.light < DARK * 1.3;
        let place = sim.map.sector_at(a.pos);
        if place != self.place { self.place = place; say(format!("walks into {} ({})", REGIONS[place], if sim.dark[place] || sim.clock == 0.0 { "lamps out" } else { "lit" })); }
        if dark != self.dark { self.dark = dark; if i < self.miners { say(if dark { format!("is in the dark, headlamp {}, fuel {:.0}%", if a.lamp { "on" } else { "off" }, a.fuel) } else { "is back in the light".into() }); } }
        let scared = a.fear > FEAR_HEARTBEAT || self.scared && a.fear > FEAR_HEARTBEAT * 0.6;
        if scared && !self.scared { say(format!("hears its own heart (fear {:.0})", a.fear)); }
        self.scared = scared;

        // What only the audience knows.
        for o in 0..sim.actors.len() {
            if (o < self.miners) == (i < self.miners) { continue; }
            let (m, h) = if i < self.miners { (i, o) } else { (o, i) };
            let (p, q) = (&sim.actors[m], &sim.actors[h]);
            let d = p.pos.dist(q.pos);
            let close = p.free_miner() && q.hidden() && d < if self.near[o].is_some() { REACH + 1.5 } else { REACH } && sim.map.sees(p.pos, q.pos);
            match (&mut self.near[o], close) {
                (slot @ None, true) => {
                    *slot = Some((now, d));
                    let what = SHAPES[q.kind as usize];
                    if i < self.miners { say(format!("      (H{} is that {what}, {d:.0} m off{})", h + 1 - self.miners, if q.calling { ", faking a tag" } else { "" })); }
                    else {
                        let load = if p.carrying() { format!(", carrying {}", cargo(p)) }
                            else if p.job != Job::None { ", busy".into() } else { String::new() };
                        say(format!("  M{} comes within {d:.0} m{load}", m + 1));
                    }
                }
                (Some((_, least)), true) => *least = least.min(d),
                (slot @ Some(_), false) => {
                    let (from, least) = slot.take().unwrap();
                    if p.free_miner() && q.hidden() {
                        if i < self.miners { say(format!("      (goes past H{} untouched: {:.0} s beside it, {least:.1} m at the closest)", h + 1 - self.miners, now - from)); }
                        else { say(format!("  lets M{} go by, {least:.1} m at the closest", m + 1)); }
                    }
                }
                _ => {}
            }
        }

        let goal = format!("{:?}", a.brain.goal).split(['(', ' ']).next().unwrap().to_string();
        let to = a.brain.goal_station().map_or(String::new(), |s| format!(" the {:?} in {}", sim.map.stations[s].what, REGIONS[sim.map.stations[s].sector]));
        let whole = format!("{goal}{to}");
        if whole != self.goal { say(format!("  > {whole}")); self.goal = whole; }
        let up = a.brain.glance.0 > sim.time;
        if up && !self.up { say("  looks up from its work".into()); }
        self.up = up;
        let job = format!("{:?}", a.job).split(['(', ' ']).next().unwrap().to_string();
        if job != self.job && job != "None" && !matches!(job.as_str(), "Draw" | "Mine") { say(format!("  starts to {}", job.to_lowercase())); }
        self.job = job;
        let hands = (a.cells, a.parts, a.ore, a.charges, a.kit);
        if i < self.miners && hands != self.hands {
            say(format!("  has {}, {} spray, {:?}", cargo(a), a.charges, a.kit));
        }
        self.hands = hands;
    }

    fn event(&self, sim: &Sim, e: &Event, say: &dyn Fn(String)) {
        let (i, a, b) = (self.i, e.a as usize, e.b as usize);
        let me = &sim.actors[i];
        let far = sim.map.walk(me.pos, e.pos);
        let place = REGIONS[sim.map.sector_at(e.pos)];
        let whom = |x: usize| if x == i { "it".to_string() } else { self.who(x) };
        match e.what {
            What::Snare | What::Grapple if e.what == What::Snare || b >= 100 => {
                let m = b % 100;
                if a == i || m == i { say(format!("** {} {} {}", whom(m), if b >= 100 { "was the lid. It has" } else { "takes" }, whom(a))); }
                else { say(format!("** hears {} caught in {place}, {far:.0} m away", self.who(a))); }
            }
            What::Freed => say(format!("** {} is loose{}", whom(a), if a == b { ", by itself".into() } else { format!(", thanks to {}", whom(b)) })),
            What::Eaten => say(format!("†† {} is eaten in {place}, {far:.0} m away", whom(a))),
            What::ScanMimic if a == i || b == i => say(format!("** the scan finds {} out", whom(b))),
            What::ScanClear if e.to == To::One(i) => say("  the scan reads clear".into()),
            What::Bluffed => {
                if e.to == To::One(i) {
                    say(format!("  beats the scan by {}", self.who(a)));
                } else if a == i && let To::One(hunter) = e.to {
                    say(format!("      ({} fooled the scanner)", self.who(hunter)));
                }
            }
            What::Loot if e.to == To::One(i) => say("  opens a lid".into()),
            What::CoreTaken | What::CoreFed | What::KitMade | What::KitReturned | What::Repaired | What::Sealed | What::Collared | What::OreBanked if a != i && i < self.miners => {}
            What::CoreTaken | What::CoreFed | What::KitMade | What::KitReturned | What::Sealed | What::Collared | What::OreBanked if a == i => say(format!("  {:?}", e.what)),
            What::Repaired if a == i => say(format!("  mends the {:?}", sim.map.stations[b].what)),
            What::Sabotage => say(format!("## the {:?} in {place} breaks, {far:.0} m away{}", sim.map.stations[a].what, if e.b >= 0.0 && b == i { ". Its own work" } else { "" })),
            What::Shorted => say(format!("## the cradle in {place} shorts, {far:.0} m away")),
            What::CutOff => say(format!("   {} cuts the short off in {place}", if a == i { "it".into() } else { format!("M{}", a + 1) })),
            What::Rupture => say(format!("## the pipe in {place} bursts, {far:.0} m away")),
            What::GridLost => say(format!("== THE GRID DIES. Cells {}/{}, richium {}/{}, {} alive", sim.cells_in(), sim.cells_wanted(), sim.ore, sim.quota, sim.actors[..self.miners].iter().filter(|a| a.alive).count())),
            What::LiftCalled | What::LiftHere | What::LiftGone => say(format!("== {:?}", e.what)),
            What::Spray if a == i && i < self.miners => say("  SPRAYS".into()),
            What::Repelled if a == i && i >= self.miners => say("** is sprayed off".into()),
            What::Planted if sim.gas.spores.iter().any(|s| s.owner == i && s.gas.pos == e.pos) => say("  plants a root".into()),
            _ => {}
        }
    }
}
