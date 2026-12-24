//! The tree of what breaks: machines and their jobs, benches, the spray line, kits and finds.
use super::*;
use mimic_core::map::{BASE, SECTORS, Station};

const KINDS: [&str; 5] = ["machine", "pipe", "repair bench", "kit bench", "light board"];
const FINDS: [&str; 7] = ["", "cell", "collar", "wrench", "harness", "drill", "crimper"];

fn kind(what: Station) -> usize {
    match what {
        Station::Machine => 0,
        Station::Valve => 1,
        Station::Bench => 2,
        Station::Strings => 4,
        _ => 3,
    }
}

#[derive(Default)]
pub(super) struct Works {
    /// Broken by gas, broken by hand, mended.
    breaks: [[usize; 3]; 5],
    down: [Vec<f32>; 5],
    unmended: [usize; 5],
    needed: usize,
    started: Vec<f32>,
    finished: Vec<f32>,
    all_done: Option<f32>,
    extra: usize,
    /// What the lift was still waiting for when the shift ended without a call.
    short: Option<(usize, i32, i32)>,
    made: usize,
    taken: usize,
    finds: [usize; 7],
    find_times: Vec<f32>,
    collars: usize,
    /// Sprays filled at the tank and at a tap out in the mine.
    fills: [usize; 2],
    leaked: f32,
    lit: [f64; 2],
    /// Seconds before the call with the pump turning, and with it turning and every pipe shut.
    pump: [f64; 2],
    /// Sprays in hand and in the tank when somebody calls, and miners alive to use them.
    ready: Option<(usize, usize, usize)>,
}

pub(super) struct Sample {
    broken: Vec<Option<f32>>,
    called: bool,
}

impl Sample {
    pub(super) fn new(sim: &Sim, stats: &mut Works) -> Self {
        stats.needed = sim.needed.iter().filter(|&&n| n).count();
        Self { broken: vec![None; sim.map.stations.len()], called: false }
    }

    pub(super) fn after(&mut self, sim: &Sim, stats: &mut Works) {
        if sim.lift != Lift::Waiting { return; }
        for s in 1..SECTORS {
            stats.lit[sim.running(s) as usize] += DT as f64;
        }
        if sim.running(mimic_core::map::EXCAVATION) {
            stats.pump[0] += DT as f64;
            stats.pump[1] += if sim.gas.pipes.iter().all(|p| !p.leaking) { DT as f64 } else { 0.0 };
        }
        stats.leaked += sim.gas.pipes.iter().filter(|p| p.leaking && p.cloud.level > 0.0).count() as f32 * LEAK_RATE * DT;
    }

    pub(super) fn observe(&mut self, sim: &Sim, e: &Event, stats: &mut Works) {
        let (a, b) = (e.a, e.b);
        let mut broke = |s: usize, by_hand: bool, stats: &mut Works| {
            self.broken[s] = Some(sim.time);
            stats.breaks[kind(sim.map.stations[s].what)][by_hand as usize] += 1;
        };
        match e.what {
            What::Sabotage => broke(a as usize, b >= 0.0, stats),
            What::Rupture => broke(sim.gas.pipes[a as usize].station, false, stats),
            What::Repaired => {
                let k = kind(sim.map.stations[b as usize].what);
                stats.breaks[k][2] += 1;
                if let Some(t) = self.broken[b as usize].take() { stats.down[k].push(sim.time - t); }
            }
            What::Started if sim.needed[b as usize] => stats.started.push(sim.time),
            What::Operated if sim.needed[b as usize] => {
                stats.finished.push(sim.time);
                if sim.jobs_left() == 0 { stats.all_done = Some(sim.time); }
            }
            What::Operated => stats.extra += 1,
            What::LiftCalled => {
                self.called = true;
                let crew = sim.actors.iter().filter(|a| a.team == Team::Miner && a.alive);
                stats.ready = Some((crew.clone().map(|a| a.charges as usize).sum(), sim.stock() as usize, crew.count()));
            }
            What::KitMade if a >= 0.0 => stats.made += 1,
            What::KitTaken => stats.taken += 1,
            What::Collared => stats.collars += 1,
            What::Salvaged => {
                stats.finds[b as usize] += 1;
                stats.find_times.push(sim.time);
            }
            What::Resupplied => stats.fills[(sim.map.sector_at(e.pos) != BASE) as usize] += b as usize,
            _ => {}
        }
    }

    pub(super) fn finish(&mut self, sim: &Sim, stats: &mut Works) {
        for (s, t) in self.broken.iter().enumerate() {
            stats.unmended[kind(sim.map.stations[s].what)] += t.is_some() as usize;
        }
        if !self.called {
            stats.short = Some((sim.jobs_left(), (LIFT_CORES - sim.lift_cores).max(0), (sim.quota - sim.ore).max(0)));
        }
    }
}

pub(super) fn report(all: &[Match]) {
    let n = all.len() as f32;
    let sum = |f: &dyn Fn(&Works) -> usize| all.iter().map(|m| f(&m.works)).sum::<usize>();
    let each = |f: &dyn Fn(&Works) -> usize| sum(f) as f32 / n;
    let times = |f: &dyn Fn(&Works) -> Vec<f32>| all.iter().flat_map(|m| f(&m.works)).collect::<Vec<f32>>();
    for (k, name) in KINDS.iter().enumerate() {
        println!(
            "works {name}: broken by gas {:.2} and by hand {:.2} a match, mended {:.2}, median down {}, left broken {:.2}",
            each(&|w| w.breaks[k][0]), each(&|w| w.breaks[k][1]), each(&|w| w.breaks[k][2]),
            median(&mut times(&|w| w.down[k].clone()), "s"), each(&|w| w.unmended[k])
        );
    }
    println!(
        "works jobs needed {:.2} a match, started {:.2} (median {}), finished {:.2} (median {}), all done in {}/{} (median {}), other machines run {:.2}",
        each(&|w| w.needed), each(&|w| w.started.len()), median(&mut times(&|w| w.started.clone()), "s"),
        each(&|w| w.finished.len()), median(&mut times(&|w| w.finished.clone()), "s"),
        sum(&|w| w.all_done.is_some() as usize), all.len(), median(&mut times(&|w| w.all_done.into_iter().collect()), "s"), each(&|w| w.extra)
    );
    let short: Vec<_> = all.iter().filter_map(|m| m.works.short).collect();
    let lacking = |f: &dyn Fn(&(usize, i32, i32)) -> bool| short.iter().filter(|s| f(s)).count();
    println!(
        "works shifts with no call {}: jobs unfinished in {}, cells missing in {}, richium missing in {}, nothing but the call in {}",
        short.len(), lacking(&|s| s.0 > 0), lacking(&|s| s.1 > 0), lacking(&|s| s.2 > 0), lacking(&|s| *s == (0, 0, 0))
    );
    println!("works kits hung up {:.2} a match, taken {:.2}; collars fitted {:.2}", each(&|w| w.made), each(&|w| w.taken), each(&|w| w.collars));
    let found: Vec<_> = FINDS.iter().enumerate().skip(1).map(|(k, name)| format!("{name} {:.2}", each(&|w| w.finds[k]))).collect();
    println!("works finds a match: {}; median time {}", found.join(", "), median(&mut times(&|w| w.find_times.clone()), "s"));
    let ready: Vec<_> = all.iter().filter_map(|m| m.works.ready).collect();
    let of = |f: &dyn Fn(&(usize, usize, usize)) -> usize| ready.iter().map(f).sum::<usize>() as f32 / ready.len().max(1) as f32;
    println!(
        "works pump turning {:.0}s a match before a call, {:.0}s of it with no leak; at the call {:.1} sprays in hand and {:.1} in the tank for {:.1} miners",
        all.iter().map(|m| m.works.pump[0]).sum::<f64>() / n as f64, all.iter().map(|m| m.works.pump[1]).sum::<f64>() / n as f64, of(&|r| r.0), of(&|r| r.1), of(&|r| r.2)
    );
    let lit: [f64; 2] = std::array::from_fn(|k| all.iter().map(|m| m.works.lit[k]).sum());
    println!(
        "works sprays filled at the tank {:.2} and at taps {:.2} a match, up to {:.2} leaked; regions lit {:.0}% of the time before a call",
        each(&|w| w.fills[0]), each(&|w| w.fills[1]), all.iter().map(|m| m.works.leaked).sum::<f32>() / n, 100.0 * lit[1] / (lit[0] + lit[1])
    );
}
