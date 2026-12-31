//! Tell one bot match as a story: what each side was after, and what every catch came out of.
//!
//!     cargo run --release --example story -- [index] [miners] [mimics] [from] [until] [--wake list | --rules none|list]
//!
//! With `--as m2` or `--as h1` after that, it follows one person: what they knew, and what was beside them.
//! With `--clumsy m1` in front, that miner is a beginner: they stand about, and never fight a hunter off.
//! With `--chains [matches] [miners] [mimics] [start]` it counts how often one thing led to another.
use mimic_core::bots::{Role, ROLES};
use mimic_core::dormant::Awake;
use mimic_core::map::*;
use mimic_core::math::V2;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use mimic_core::workshop::Kit;
use std::collections::BTreeMap;

#[path = "story/witness.rs"]
mod witness;
mod rules;

const REGIONS: [&str; 6] = ["the Shaft", "Processing", "Refinery", "Maintenance", "Quarters", "Excavation"];

const SHAPES: [&str; 14] = ["crate", "barrel", "locker", "toolbox", "cart", "cylinders", "generator", "chair", "vendor", "boulder", "stack", "cradle", "desk", "drum"];

fn cargo(a: &Actor) -> String {
    let mut loads = vec![];
    if a.cells == 1 { loads.push("a CELL".into()); }
    if a.cells > 1 { loads.push(format!("{} CELLS", a.cells)); }
    if a.ore > 0 { loads.push(format!("{} richium", a.ore)); }
    let mut load = loads.join(" and ");
    if a.hauling() {
        load.push_str(if a.harnessed() { " on its hooks" } else { " in its arms" });
    }
    if a.parts {
        if a.hauling() { load.push_str(" and "); }
        load.push_str("a repair kit in its arms");
    }
    if load.is_empty() { return "no load".into(); }
    load
}

/// What the last few seconds were about, for whoever is caught next.
#[derive(Default)]
struct Memory {
    /// Who broke each fixture, and when. None is gas.
    broke: BTreeMap<usize, (f32, Option<usize>)>,
    freed: Vec<(f32, usize, usize, usize)>,
    caught: Vec<(f32, usize, usize)>,
    scanned: Vec<(f32, usize, usize)>,
    /// Hunters whose false call somebody may be walking towards.
    calls: BTreeMap<usize, f32>,
    holds: BTreeMap<usize, (f32, usize, Vec<&'static str>)>,
}

pub struct Story {
    lines: Vec<String>,
    chains: BTreeMap<&'static str, usize>,
    goals: Vec<String>,
    roles: Vec<Option<Role>>,
    hid: Vec<Option<f32>>,
    memory: Memory,
    miners: usize,
    last: u32,
    /// Whether the pump still reaches the tank, and what each miner carried a moment ago.
    flowing: bool,
    cans: Vec<i32>,
    /// Contests still going: the victim, when it began, and light on the hunter added up over its steps.
    tugs: BTreeMap<usize, (f32, f32, f32, usize)>,
    /// Finished ones: mean light, most hands on it, seconds, and how it ended.
    contests: Vec<(f32, usize, f32, &'static str)>,
}

impl Story {
    fn new(sim: &Sim, miners: usize) -> Self {
        Self { lines: vec![], chains: BTreeMap::new(), goals: vec![String::new(); sim.actors.len()], roles: vec![None; miners], hid: vec![None; sim.actors.len()],
            memory: Memory::default(), miners, last: 0, flowing: true, cans: vec![0; miners], tugs: BTreeMap::new(), contests: vec![] }
    }
    fn who(&self, i: usize) -> String { if i < self.miners { format!("M{}", i + 1) } else { format!("H{}", i + 1 - self.miners) } }
    fn say(&mut self, sim: &Sim, text: String) { self.lines.push(format!("{:6.1}  {text}", sim.time)); }
    fn chain(&mut self, name: &'static str) { *self.chains.entry(name).or_default() += 1; }

    fn shape(a: &Actor) -> String {
        if a.native { "bare".into() } else { format!("{}{}", SHAPES[a.kind as usize], if a.used { " (opened)" } else { "" }) }
    }

    fn state(sim: &Sim, i: usize) -> String {
        let a = &sim.actors[i];
        let mut s = format!("{} spray", a.charges);
        if a.carrying() { s += &format!(", carrying {}", cargo(a)); }
        if a.kit != Kit::None { s += &format!(", {}{:?}", if a.spent() { "torn " } else { "" }, a.kit); }
        if a.fuel < LAMP_LOW { s += ", lamp failing"; }
        s
    }

    /// Everything about this moment that somebody might tell their friends afterwards.
    fn context(&self, sim: &Sim, v: usize, m: usize, lid: bool, cover: bool) -> Vec<&'static str> {
        let (a, h, now, mem) = (&sim.actors[v], &sim.actors[m], sim.time, &self.memory);
        let mut tags = vec![];
        if lid { tags.push("reached into it"); } else if cover { tags.push("sprung from cover"); }
        if lid && mem.scanned.iter().any(|s| s.1 == v && s.2 == m && now - s.0 < 20.0) { tags.push("had scanned it and trusted it"); }
        if mem.calls.get(&m).is_some_and(|t| now - t < 25.0) { tags.push("lured by a false tag"); }
        let at_wreck = mem.broke.iter().find(|(s, _)| sim.map.stations[**s].pos.dist(a.pos) < 9.0 && sim.works[**s].broken);
        if let Some((_, (_, by))) = at_wreck && (a.parts || a.kit == Kit::Wrench) {
            tags.push(if *by == Some(m) { "came to mend what this hunter broke" } else if by.is_some() { "came to mend what the hive broke" } else { "came to mend what gas broke" });
        }
        if a.cells > 0 { tags.push("carrying a cell"); }
        if a.parts { tags.push("carrying a repair kit"); }
        if a.ore > 0 { tags.push("carrying richium"); }
        if self.goals[v].starts_with("Rescue") { tags.push("on the way to a rescue"); }
        if mem.freed.iter().any(|f| f.2 == v && f.1 != v && now - f.0 < 6.0) { tags.push("had just saved somebody"); }
        if mem.freed.iter().any(|f| f.1 == v && f.3 != m && now - f.0 < 6.0) { tags.push("had just got loose from another hunter"); }
        if mem.holds.iter().any(|(o, (_, by, _))| *o != v && *by != m) { tags.push("while a teammate was being held"); }
        if a.charges == 0 { tags.push("no spray left"); }
        if h.pos.dist(LIFT) < 10.0 && sim.lift != Lift::Waiting { tags.push("at the lift"); }
        if !sim.gas.clear_sight(a.pos, h.pos + V2::facing(0.3) * 3.0) { tags.push("in the fog"); }
        tags
    }

    fn step(&mut self, sim: &Sim, before: &[(bool, bool, bool)]) {
        let now = sim.time;
        let burst = |s: usize| { let p = &sim.gas.pipes[s]; p.leaking || sim.works[p.station].broken };
        let flowing = sim.running(EXCAVATION) && !sim.gas.line.iter().any(|&s| burst(s));
        if flowing != self.flowing && sim.lift == Lift::Waiting {
            let why = if flowing { String::new() } else if !sim.running(EXCAVATION) { ": the pump has stopped".into() }
                else { format!(": the pipe in {} is broken", REGIONS[*sim.gas.line.iter().find(|&&s| burst(s)).unwrap()]) };
            self.say(sim, format!("~~ spray {} the tank{why}. {:.0} left in it", if flowing { "reaches" } else { "stops reaching" }, sim.stock()));
            self.flowing = flowing;
        }
        for i in self.miners..sim.actors.len() {
            let h = &sim.actors[i];
            if let (Some(_), Some(v)) = (h.tug, h.victim()) {
                let t = self.tugs.entry(v).or_insert((now, 0.0, 0.0, 0));
                (t.1, t.2, t.3) = (t.1 + h.exposure, t.2 + 1.0, t.3.max(sim.pullers(v)));
            }
        }
        for i in 0..self.miners {
            let a = &sim.actors[i];
            if a.charges < self.cans[i] && a.alive {
                let held = sim.actors[..self.miners].iter().any(|o| o.alive && o.held != Held::No && o.pos.dist(a.pos) < 6.0);
                let hunter = sim.actors[self.miners..].iter().map(|h| h.pos.dist(a.pos)).fold(99.0, f32::min);
                let root = sim.gas.spores.iter().any(|s| s.stage > 0 && s.gas.pos.dist(a.pos) < 4.0);
                self.say(sim, format!("   {} spends a spray {}. {} in hand", self.who(i), if held { "on a grab" } else if hunter < 7.0 { "to keep a hunter off" } else if root { "on a root" } else { "on nothing" }, a.charges));
            }
            self.cans[i] = a.charges;
            if a.alive && a.brain.role != self.roles[i] {
                self.say(sim, format!("   {}", a.brain.role.map_or(format!("{} looks after nothing in particular", self.who(i)), |r| format!("{} takes a {} key", self.who(i), Self::trade(r)))));
                self.roles[i] = a.brain.role;
            }
        }
        for i in 0..sim.actors.len() {
            let a = &sim.actors[i];
            let goal = format!("{:?}", a.brain.goal);
            let short = goal.split(['(', ' ']).next().unwrap().to_string();
            if a.alive && !a.escaped && goal != self.goals[i] {
                let place = REGIONS[sim.map.sector_at(a.pos)];
                let to = a.brain.goal_station().map(|s| format!(" {:?} in {}", sim.map.stations[s].what, REGIONS[sim.map.stations[s].sector])).unwrap_or_default();
                let old = self.goals[i].split(['(', ' ']).next().unwrap_or("").to_string();
                // What they expect to meet there. It is a belief, and it can be wrong.
                let fear = if a.team == Team::Miner { sim.bound_for(a).map_or(0.0, |p| a.brain.odds(p, sim.time, sim.hive())) } else { 0.0 };
                let really = sim.bound_for(a).is_some_and(|p| sim.actors.iter().any(|m| m.team == Team::Mimic && m.alive && m.pos.dist(p) < SIGN_NEAR));
                let to = if fear > 0.35 { format!("{to}, {:.0}% sure of a hunter there{}", fear * 100.0, if really { "" } else { ". There is none" }) } else { to };
                if (short != old || !to.is_empty()) && !matches!(short.as_str(), "Idle" | "Wait" | "Slink") {
                    let what = if i < self.miners { Self::state(sim, i) } else { Self::shape(a) };
                    self.say(sim, format!("  {} in {place} ({what}): {short}{to}", self.who(i)));
                }
                self.goals[i] = goal;
            }
            if i >= self.miners {
                match (self.hid[i], a.hidden()) {
                    (None, true) => {
                        self.hid[i] = Some(now);
                        let near = sim.actors[..self.miners].iter().filter(|m| m.alive && !m.escaped).map(|m| m.pos.dist(a.pos)).fold(99.0, f32::min);
                        self.say(sim, format!("{} settles as a {} in {}, nearest miner {near:.0} m", self.who(i), Self::shape(a), REGIONS[sim.map.sector_at(a.pos)]));
                    }
                    (Some(from), false) => {
                        self.hid[i] = None;
                        if a.grip == Grip::Open && !matches!(a.job, Job::Spring { .. }) { self.say(sim, format!("{} gets up after {:.0} s{}", self.who(i), now - from, if a.repelled > 0.0 { ", sprayed out" } else { "" })); }
                    }
                    _ => {}
                }
                if a.calling && a.hidden() { self.memory.calls.insert(i, now); }
            }
        }
        let events: Vec<Event> = sim.events.iter().filter(|e| e.seq > self.last).copied().collect();
        self.last = sim.event_seq;
        for e in &events { self.event(sim, e, before); }
        let mem = &mut self.memory;
        mem.freed.retain(|f| now - f.0 < 30.0);
        mem.caught.retain(|f| now - f.0 < 30.0);
        mem.scanned.retain(|f| sim.actors[f.2].hidden());
    }

    fn trade(r: Role) -> &'static str {
        match r { Role::Mender => "mender's", Role::Loader => "loader's", Role::Sweeper => "sweeper's", Role::Minder => "minder's" }
    }

    /// What the others took somebody for, now that it is too late to ask.
    fn epitaph(&self, sim: &Sim, v: usize) -> String {
        let Some(truth) = self.roles[v] else { return String::new() };
        let took: Vec<String> = (0..self.miners).filter(|&i| i != v && sim.actors[i].alive && !sim.actors[i].escaped).map(|i| {
            let p = sim.guess(&sim.actors[i].brain, v);
            let k = (0..p.len()).max_by(|&x, &y| p[x].total_cmp(&p[y])).unwrap();
            format!("{} has them down as the {} ({:.0}%)", self.who(i), format!("{:?}", ROLES[k]).to_lowercase(), 100.0 * p[k])
        }).collect();
        format!(". They had a {} key. {}", Self::trade(truth), took.join(", "))
    }

    fn finish(&mut self, now: f32, v: usize, how: &'static str) {
        if let Some((from, light, steps, hands)) = self.tugs.remove(&v) {
            self.contests.push((light / steps, hands, now - from, how));
            self.chain(match how { "pulled out" => "pulled out by hand", "sprayed" => "sprayed off during a pull", _ => "eaten out of a friend's hands" });
            if how == "pulled out" { self.lines.push(format!("{now:6.1}     {} is pulled out by hand after {:.1} s, light {:.0}%", self.who(v), now - from, 100.0 * light / steps)); }
        }
    }

    fn event(&mut self, sim: &Sim, e: &Event, before: &[(bool, bool, bool)]) {
        let (now, a, b) = (sim.time, e.a as usize, e.b as usize);
        let place = REGIONS[sim.map.sector_at(e.pos)];
        match e.what {
            What::Snare | What::Grapple => {
                let (m, lid) = (b % 100, b >= 100);
                if e.what == What::Grapple && !lid {
                    self.say(sim, format!("  {} has {} pinned", self.who(m), self.who(a)));
                    return;
                }
                let cover = before.get(m).is_some_and(|b| b.0 || b.1);
                let mut tags = self.context(sim, a, m, lid, cover);
                if !lid && before[a].2 { tags.push("with their head down"); }
                let help = sim.actors[..self.miners].iter().enumerate().filter(|(i, o)| *i != a && o.alive && !o.escaped && o.held == Held::No)
                    .map(|(i, o)| (sim.map.walk(o.pos, sim.actors[a].pos), i)).min_by(|x, y| x.0.total_cmp(&y.0));
                let help = help.map_or("nobody left to help".into(), |(d, i)| format!("{} is {d:.0} m away", self.who(i)));
                self.say(sim, format!("** {} {} {} in {place} [{}] ({}); {help}", self.who(m), if lid { "had the lid: it holds" } else { "grabs" }, self.who(a), tags.join(", "), Self::state(sim, a)));
                for t in &tags { self.chain(t); }
                self.chain("CATCHES");
                self.memory.caught.push((now, a, m));
                self.memory.holds.insert(a, (now, m, tags));
            }
            What::TookHold => {
                let Held::Grappled(m) = sim.actors[b].held else { return };
                self.say(sim, format!("   {} has nothing to spray and takes hold of {} in {place}, light on {} {:.0}%", self.who(a), self.who(b), self.who(m), sim.actors[m].exposure * 100.0));
            }
            What::Freed => {
                let sprayed = self.memory.holds.get(&a).is_some_and(|h| sim.actors[h.1].repelled > 0.0);
                self.finish(now, a, if sprayed { "sprayed" } else { "pulled out" });
                let held = self.memory.holds.remove(&a);
                let m = held.as_ref().map_or(99, |h| h.1);
                if a == b { self.say(sim, format!("   {} gets loose", self.who(a))); }
                else { self.say(sim, format!("   {} frees {} after {:.1} s", self.who(b), self.who(a), now - held.map_or(now, |h| h.0))); self.chain("saved by a teammate"); }
                self.memory.freed.push((now, a, b, m));
            }
            What::Eaten => {
                self.finish(now, a, "eaten");
                if let Some((_, _, tags)) = self.memory.holds.remove(&a) {
                    self.chain("DEATHS");
                    if tags.contains(&"on the way to a rescue") || tags.contains(&"had just saved somebody") { self.chain("a rescuer dies"); }
                }
                let left = sim.actors[..self.miners].iter().filter(|m| m.alive && !m.escaped).count();
                self.say(sim, format!("†† {} is eaten by {} in {place}. {left} left{}", self.who(a), self.who(b), self.epitaph(sim, a)));
            }
            What::Sabotage | What::Rupture => {
                let s = if e.what == What::Sabotage { a } else { sim.map.stations.iter().position(|s| s.what == Station::Valve && s.sector == a).unwrap() };
                let by = (e.what == What::Sabotage && e.b >= 0.0).then_some(e.b as usize);
                self.memory.broke.insert(s, (now, by));
                let st = &sim.map.stations[s];
                self.say(sim, format!("## {} breaks the {} in {place}", by.map_or("gas".into(), |i| self.who(i)), if st.what == Station::Valve { "spray pipe".into() } else { format!("{:?}", st.what) }));
            }
            What::Shorted => self.say(sim, format!("## the receptacle in {place} shorts. Grid {:.0}%", sim.grid * 100.0)),
            What::CutOff => self.say(sim, format!("   {} cuts off the short in {place}. Grid {:.0}%", self.who(a), sim.grid * 100.0)),
            What::Repaired => { self.memory.broke.remove(&b); self.say(sim, format!("   {} mends the {:?} in {place}", self.who(a), sim.map.stations[b].what)); }
            What::ScanMimic => { self.say(sim, format!("   {} scans {} and finds it out", self.who(a), self.who(b))); self.chain("scan finds a hunter"); }
            What::Bluffed => {
                let To::One(hunter) = e.to else { return };
                self.memory.scanned.push((now, a, hunter));
                self.say(sim, format!("   {} holds its breath through {}'s scan", self.who(hunter), self.who(a)));
                self.chain("bluffed a scan");
            }
            What::Repelled => {}
            What::Misted => self.say(sim, format!("   {} walks into mist", self.who(a))),
            What::Loot => if a != 0 { self.say(sim, format!("   {} opens a lid in {place}", match e.to { To::One(i) => self.who(i), _ => String::new() })) },
            What::Planted => self.say(sim, format!("   a root is planted in {place}")),
            What::CoreTaken => {
                let source = if matches!(sim.actors[a].focus, Focus::Core(_)) { "the floor in " } else { "" };
                let light = if sim.dark[sim.map.sector_at(e.pos)] { "out" } else { "lit" };
                self.say(sim, format!("   {} takes a cell from {source}{place} (lamps {light}). {}/{} in", self.who(a), sim.cells_in(), sim.cells_wanted()));
            }
            What::CoreDropped => {
                let action = if b == 1 { "finds a cell with no room to carry it" } else { "drops a cell" };
                self.say(sim, format!("   {} {action} in {place}", self.who(a)));
            }
            What::CoreFed => self.say(sim, format!("   {} seats a cell by the lift. {}/{} in", self.who(a), sim.cells_in(), sim.cells_wanted())),
            What::Relight => self.say(sim, format!("   {} lights {place} again", self.who(b))),
            What::OreBanked | What::Sealed | What::Collared | What::KitMade | What::KitReturned | What::KitTaken | What::FlareThrown | What::Rally =>
                self.say(sim, format!("   {} {:?} in {place}", self.who(a), e.what)),
            What::OreTaken | What::OreDropped => self.say(sim, format!("   {} {} {b} richium in {place}", self.who(a), if e.what == What::OreTaken { "picks up" } else { "drops" })),
            What::KitLost => {
                let cause = match e.loss.expect("a tool loss has a cause") {
                    KitLoss::Gas if b == Kit::Drill as usize => "drill breaks from gas exposure",
                    KitLoss::Gas if b == Kit::Crimper as usize => "crimper breaks from gas exposure",
                    KitLoss::Gas => "harness tears from gas exposure",
                    KitLoss::Cut => "drill breaks on a cut",
                    KitLoss::Sprint => "harness tears on a loaded sprint",
                    KitLoss::Pin => "harness tears when pinned",
                };
                self.say(sim, format!("   {}'s {cause} in {place}", self.who(a)));
                self.chain(cause);
            }
            What::Rebuilt => {
                let (action, chain) = if b == Kit::Harness as usize {
                    ("mends their harness", "harness mended")
                } else if b == Kit::Drill as usize {
                    ("rebuilds a drill", "drill rebuilt")
                } else {
                    ("rebuilds a crimper", "crimper rebuilt")
                };
                self.say(sim, format!("   {} {action} in {place}", self.who(a)));
                self.chain(chain);
            }
            What::Made => self.say(sim, format!("   the machine in {} turns something out. Richium {}/{}, {} kits up", REGIONS[b], sim.ore, sim.quota, sim.shop.kits)),
            What::SetDown if a >= self.miners && self.hid[a].is_some_and(|t| now - t > 0.1) => self.say(sim, format!("   {} works its own lid: {}", self.who(a), if sim.actors[a].used { "open" } else { "shut" })),
            What::GridLost | What::Act | What::LiftCalled | What::LiftHere | What::LiftGone => {
                let cans: Vec<String> = sim.actors[..self.miners].iter().filter(|m| m.alive).map(|m| m.charges.to_string()).collect();
                self.say(sim, format!("== {:?}. Sprays in hand {}, {:.0} in the tank", e.what, cans.join(" "), sim.stock()));
            }
            _ => {}
        }
    }
}

#[test]
fn a_drill_that_breaks_on_a_cut_and_gets_rebuilt_has_its_own_story() {
    let sim = Sim::new(42, 1, 1);
    let mut story = Story::new(&sim, 1);
    let drill = Event {
        seq: 1, what: What::KitLost, to: To::All, a: 0.0, b: Kit::Drill as u8 as f32,
        pos: sim.actors[0].pos, loss: Some(KitLoss::Cut),
    };
    story.event(&sim, &drill, &[]);
    story.event(&sim, &Event { seq: 2, what: What::Rebuilt, loss: None, ..drill }, &[]);
    assert!(story.lines[0].contains("drill breaks on a cut"));
    assert!(story.lines[1].contains("rebuilds a drill"));
    assert_eq!(story.chains, BTreeMap::from([("drill breaks on a cut", 1), ("drill rebuilt", 1)]));
}

#[test]
fn the_hunter_who_beat_the_scan_is_the_recipient_of_the_bluff() {
    let sim = Sim::new(42, 3, 2);
    let mut story = Story::new(&sim, 3);
    let bluff = Event { what: What::Bluffed, to: To::One(4), a: 2.0, b: 0.0, seq: 1, pos: sim.actors[4].pos, loss: None };
    story.event(&sim, &bluff, &[]);
    let trusted = |miner, hunter| story.context(&sim, miner, hunter, true, true).contains(&"had scanned it and trusted it");
    assert!(trusted(2, 4));
    assert!(!trusted(0, 4) && !trusted(2, 3));
}

/// Somebody new to the game: two stretches in five they stop where they are, and a hunter on them makes them freeze.
fn fumble(sim: &mut Sim, i: usize) {
    let stretch = (sim.time / 5.0) as u32;
    let lost = stretch.wrapping_mul(2654435761).rotate_left(9) % 5 < 2;
    let a = &mut sim.actors[i];
    a.human = a.alive && (lost || !a.free());
    if a.human { a.input = Input { yaw: a.yaw, ..Input::default() }; }
}

fn tell(index: u32, miners: usize, mimics: usize, clumsy: Option<usize>, awake: Awake) -> (Sim, Story) {
    let mut sim = Sim::waking(index * 7919 + 13, miners, mimics, awake);
    let mut story = Story::new(&sim, miners);
    while sim.outcome == Outcome::Playing && sim.time < 1200.0 {
        let before: Vec<(bool, bool, bool)> = sim.actors.iter().map(|a| (a.hidden(), matches!(a.job, Job::Spring { .. }), a.head_down())).collect();
        if let Some(i) = clumsy { fumble(&mut sim, i); }
        sim.step();
        story.step(&sim, &before);
    }
    (sim, story)
}

fn main() {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let (awake, _) = rules::take(&mut args).unwrap_or_else(|e| {
        eprintln!("{e}");
        std::process::exit(2)
    });
    let clumsy = args.iter().position(|a| a == "--clumsy").map(|k| {
        args.remove(k);
        args.remove(k)[1..].parse::<usize>().unwrap() - 1
    });
    if let Some(k) = args.iter().position(|a| a == "--as") {
        let name = args.remove(k + 1);
        args.remove(k);
        let get = |i: usize, d: usize| args.get(i).map_or(d, |a| a.parse().unwrap());
        let (miners, n) = (get(1, 4), name[1..].parse::<usize>().unwrap() - 1);
        let mut sim = Sim::waking(get(0, 0) as u32 * 7919 + 13, miners, get(2, 3), awake);
        let mut one = witness::Witness::new(&sim, if name.starts_with('h') { miners + n } else { n }, miners);
        while sim.outcome == Outcome::Playing && sim.time < 1200.0 { sim.step(); one.step(&sim); }
        println!("{:?} at {:.0} s, {} out", sim.outcome, sim.time, sim.actors.iter().filter(|a| a.escaped).count());
        return;
    }
    let chains = args.first().is_some_and(|a| a == "--chains");
    if chains { args.remove(0); }
    let get = |i: usize, d: usize| args.get(i).map_or(d, |a| a.parse().unwrap());
    if !chains {
        let (from, until) = (get(3, 0) as f32, get(4, 1200) as f32);
        let (sim, story) = tell(get(0, 0) as u32, get(1, 4), get(2, 3), clumsy, awake);
        let bodies: Vec<_> = (0..get(2, 3)).map(|k| format!("H{} is a {}", k + 1, ["Veil, a trapper", "Spindle, a chaser", "Bell, a stalker"][sim.strain(sim.actors.iter().position(|a| a.team == Team::Mimic).unwrap() + k)])).collect();
        println!("{}", bodies.join(". "));
        for line in story.lines.iter().filter(|l| l[..6].trim().parse::<f32>().is_ok_and(|t| t >= from && t <= until)) { println!("{line}"); }
        let out = sim.actors.iter().filter(|a| a.escaped).count();
        println!("{:?} at {:.0} s: {out} out, clock {:.0}, cells {}/{}, richium {}/{}", sim.outcome, sim.time, sim.clock, sim.cells_in(), sim.cells_wanted(), sim.ore, sim.quota);
        return;
    }
    let (n, miners, mimics, start) = (get(0, 100), get(1, 4), get(2, 3), get(3, 0));
    let next = std::sync::atomic::AtomicUsize::new(0);
    let total = std::sync::Mutex::new((BTreeMap::<&str, usize>::new(), BTreeMap::<&str, usize>::new(), vec![]));
    let threads = std::thread::available_parallelism().map_or(4, |c| (c.get() / 2).max(1));
    std::thread::scope(|s| for _ in 0..threads { s.spawn(|| loop {
        let k = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        if k >= n { return; }
        let (_, story) = tell((start + k) as u32, miners, mimics, clumsy, awake);
        let mut all = total.lock().unwrap();
        all.2.extend(story.contests);
        for (name, count) in story.chains { *all.0.entry(name).or_default() += count; *all.1.entry(name).or_default() += 1; }
    }); });
    let (sum, shifts, contests) = total.into_inner().unwrap();
    let mut rows: Vec<_> = sum.into_iter().collect();
    rows.sort_by_key(|r| std::cmp::Reverse(r.1));
    for (name, count) in rows { println!("{:40} {:6.2} a shift, in {:3.0}% of shifts", name, count as f32 / n as f32, 100.0 * shifts[name] as f32 / n as f32); }
    println!("\nPulls, by the light on the hunter and the hands on the victim");
    for (name, from, to) in [("dark", 0.0, 0.2), ("dim", 0.2, 0.5), ("lit", 0.5, 1.1)] {
        for hands in 1..=3 {
            let these: Vec<_> = contests.iter().filter(|c| c.0 >= from && c.0 < to && c.1.min(3) == hands).collect();
            if these.is_empty() { continue; }
            let of = |how: &str| these.iter().filter(|c| c.3 == how).count();
            let time = these.iter().map(|c| c.2).sum::<f32>() / these.len() as f32;
            println!("{name:5} {hands}{} {:4} pulls: {:3} out by hand, {:3} sprayed, {:3} eaten, {time:.1} s", if hands == 3 { "+" } else { " " }, these.len(), of("pulled out"), of("sprayed"), of("eaten"));
        }
    }
}
