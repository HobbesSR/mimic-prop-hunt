use super::Match;
use mimic_core::bots::Goal;
use mimic_core::map::{CRADLE, SECTORS, Station};
use mimic_core::sim::{DT, Event, Focus, Held, Job, Lift, Sim, What};
use std::collections::BTreeMap;

/// What the lift waits for, in the order `ready` and `tally` list them.
const WANTS: [&str; 2] = ["cells", "richium"];

#[derive(Clone, Copy, Default)]
struct Chore {
    ticks: u32,
    turns: u32,
    caught: u32,
    /// Dropped to run away, and dropped to save somebody.
    fled: u32,
    rescued: u32,
}

/// What each miner spends a shift on before the call, what it costs them, and what the lift is waiting for.
#[derive(Default)]
pub struct Tension {
    chores: BTreeMap<&'static str, Chore>,
    now: Vec<Option<&'static str>>,
    held: Vec<bool>,
    ready: [Option<f32>; 2],
    called: Option<f32>,
    grid_died: bool,
    /// Ticks by how many more things needed somebody than there were free miners.
    demand: BTreeMap<i32, u32>,
    asks: BTreeMap<&'static str, u32>,
    ticks: u32,
}

fn chore(sim: &Sim, i: usize) -> &'static str {
    let a = &sim.actors[i];
    if a.cells > 0 { return "carry a cell"; }
    let offered = |s: usize| sim.offer(i, Focus::Station(s));
    match a.brain.goal {
        Goal::Survey(_) => "look round for lids",
        Goal::Search(at) if sim.map.props.iter().any(|p| p.pos == at && p.kind == CRADLE) => "pull a cell",
        Goal::Search(_) => "open a lid",
        Goal::Mine(_) => "mine",
        Goal::Take(_) => "pick something up",
        Goal::Visit(s) => match sim.map.stations[s].what {
            Station::Cart => "bank richium",
            Station::Lift => "call the lift",
            Station::Resupply => "refill at the tank",
            Station::KitBench if a.parts => "return a kit",
            Station::KitBench => "make or fetch a kit",
            Station::Bench if !sim.works[s].broken => "mend a tool",
            Station::Wrench | Station::Harness | Station::Drill | Station::Crimper => "change tools",
            what if what.breaks() && sim.works[s].broken => "mend the works",
            Station::Valve => match offered(s) {
                Some(Job::Seal(_)) => "close a leak",
                Some(Job::Fit(_)) => "fit a collar",
                _ => "refill at a tap",
            },
            _ => "other",
        },
        Goal::Rescue(_) => "rescue",
        Goal::Flee(_) => "run away",
        Goal::BackOff(_) => "back away from a blocked door",
        Goal::Follow(_) => "escort",
        Goal::Reach(_) => "look for a cradle",
        Goal::Board | Goal::Idle => "nothing to do",
        _ => "other",
    }
}

impl Tension {
    pub fn new(miners: usize) -> Self {
        Self { now: vec![None; miners], held: vec![false; miners], ..Self::default() }
    }

    pub fn after(&mut self, sim: &Sim) {
        if sim.lift != Lift::Waiting { return; }
        self.grid_died |= sim.blackout();
        for (at, met) in [sim.cells_in() >= sim.cells_wanted(), sim.ore >= sim.quota].into_iter().enumerate() {
            if met { self.ready[at].get_or_insert(sim.time); }
        }
        let crew = self.now.len();
        for i in 0..crew {
            let a = &sim.actors[i];
            if !a.alive || a.escaped { self.now[i] = None; continue; }
            let held = a.held != Held::No;
            if held {
                if !self.held[i] && let Some(what) = self.now[i] { self.chores.entry(what).or_default().caught += 1; }
                self.held[i] = true;
                continue;
            }
            self.held[i] = false;
            let what = chore(sim, i);
            if self.now[i] != Some(what) {
                if let Some(old) = self.now[i] {
                    let old = self.chores.entry(old).or_default();
                    old.fled += (what == "run away") as u32;
                    old.rescued += (what == "rescue") as u32;
                }
                self.chores.entry(what).or_default().turns += 1;
                self.now[i] = Some(what);
            }
            self.chores.entry(what).or_default().ticks += 1;
        }
        // Count the separate things that want a person this second.
        if !sim.tick.is_multiple_of(15) || sim.blackout() { return; }
        let free = sim.actors[..crew].iter().filter(|a| a.free_miner()).count() as i32;
        let mut asks = 0;
        let mut ask = |name: &'static str, count: i32| {
            if count > 0 { *self.asks.entry(name).or_default() += 1; }
            asks += count;
        };
        ask("a machine broken", (1..SECTORS).filter(|&s| !sim.running(s)).count() as i32);
        ask("a burst pipe", sim.gas.pipes.iter().filter(|p| sim.works[p.station].broken).count() as i32);
        ask("richium short", (sim.ore < sim.quota) as i32);
        ask("a socket empty", (sim.cells_in() < sim.cells_wanted()) as i32);
        ask("somebody short of spray", sim.actors[..crew].iter().any(|a| a.free_miner() && a.charges == 0) as i32);
        *self.demand.entry(asks - free).or_default() += 1;
        self.ticks += 1;
    }

    pub fn observe(&mut self, sim: &Sim, e: &Event) {
        if e.what == What::LiftCalled { self.called = Some(sim.time); }
    }
}

pub fn report(all: &[Match]) {
    let n = all.len() as f32;
    let secs = |t: u32| t as f32 * DT;
    let mut chores = BTreeMap::<&str, Chore>::new();
    for (what, c) in all.iter().flat_map(|m| &m.tension.chores) {
        let sum = chores.entry(what).or_default();
        for (a, b) in [(&mut sum.ticks, c.ticks), (&mut sum.turns, c.turns), (&mut sum.caught, c.caught), (&mut sum.fled, c.fled), (&mut sum.rescued, c.rescued)] { *a += b; }
    }
    let total: u32 = chores.values().map(|c| c.ticks).sum();
    let caught: u32 = chores.values().map(|c| c.caught).sum();
    println!("tension before the call: a miner is caught every {:.0}s", secs(total) / caught as f32);
    let mut rows: Vec<_> = chores.into_iter().collect();
    rows.sort_by_key(|(_, c)| std::cmp::Reverse(c.ticks));
    println!("tension {:22} {:>6} {:>7} {:>7} {:>13} {:>6} {:>8}", "chore", "share", "turns", "each", "caught/100s", "fled", "rescued");
    for (what, c) in rows {
        println!("tension {what:22} {:5.1}% {:7.1} {:6.1}s {:13.2} {:5.0}% {:7.0}%", 100.0 * c.ticks as f32 / total as f32, c.turns as f32 / n,
            secs(c.ticks) / c.turns.max(1) as f32, 100.0 * c.caught as f32 / secs(c.ticks).max(1.0),
            100.0 * c.fled as f32 / c.turns.max(1) as f32, 100.0 * c.rescued as f32 / c.turns.max(1) as f32);
    }
    // Compare the first time each order was filled on shifts that called with the grid still up.
    let called: Vec<&Tension> = all.iter().map(|m| &m.tension).filter(|t| t.called.is_some() && !t.grid_died && t.ready.iter().all(|r| r.is_some())).collect();
    let mut last = [0; 2];
    let mut gaps = vec![];
    for t in &called {
        let mut order: Vec<(f32, usize)> = t.ready.iter().enumerate().map(|(i, r)| (r.unwrap(), i)).collect();
        order.sort_by(|a, b| a.0.total_cmp(&b.0));
        last[order[1].1] += 1;
        gaps.push(order[1].0 - order[0].0);
    }
    gaps.sort_by(f32::total_cmp);
    println!("tension last thing the lift waited for, in {} powered calls: {}; median gap to the one before {:.0}s", called.len(),
        (0..2).map(|i| format!("{} {:.0}%", WANTS[i], 100.0 * last[i] as f32 / called.len().max(1) as f32)).collect::<Vec<_>>().join(", "), gaps.get(gaps.len() / 2).copied().unwrap_or(0.0));
    let ticks: u32 = all.iter().map(|m| m.tension.ticks).sum();
    let mut demand = BTreeMap::<i32, u32>::new();
    let mut asks = BTreeMap::<&str, u32>::new();
    for m in all {
        for (k, c) in &m.tension.demand { *demand.entry(*k).or_default() += c; }
        for (k, c) in &m.tension.asks { *asks.entry(k).or_default() += c; }
    }
    let share = |f: &dyn Fn(i32) -> bool| 100.0 * demand.iter().filter(|(k, _)| f(**k)).map(|(_, c)| c).sum::<u32>() as f32 / ticks as f32;
    println!("tension things wanting a person against free miners: more {:.0}% of the time, as many {:.0}%, fewer {:.0}%", share(&|k| k > 0), share(&|k| k == 0), share(&|k| k < 0));
    println!("tension open: {}", asks.iter().map(|(k, c)| format!("{k} {:.0}%", 100.0 * *c as f32 / ticks as f32)).collect::<Vec<_>>().join(", "));
}
