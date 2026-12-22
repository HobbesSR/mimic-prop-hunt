//! Plays bot-only matches, several at a time, and reports how they went.
//!
//!     cargo run --release --example balance -- [matches] [miners] [mimics] [start] [-v] [--encounters] [--finale]

use mimic_core::map::LIFT;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Instant;

// The original sample used a stride to spread adjacent indices across different mines.
const SEED_STRIDE: u32 = 7919;
const FIRST_SEED: u32 = 13;

struct Match {
    seed: u32,
    outcome: Outcome,
    time: f32,
    clock: f32,
    cores: i32,
    ore: i32,
    eaten: usize,
    out: usize,
    counts: BTreeMap<String, usize>,
    hides: Vec<Hide>,
    finale: Option<Finale>,
    setup: f64,
    steps: f64,
}

/// One uninterrupted spell as a prop, including one still in progress at the end.
#[derive(Default)]
struct Hide {
    ticks: u32,
    contact: bool,
}

#[derive(Default)]
struct Finale {
    called_at: f32,
    arrived: bool,
    escaped: usize,
    left: usize,
    near: Option<f32>,
    snares: usize,
    grapples: usize,
    ambushes: usize,
    meals: usize,
    sprays: usize,
    flares: usize,
    saves: usize,
}

impl Finale {
    fn observe(&mut self, e: &Event) {
        match e.what {
            What::LiftHere => self.arrived = true,
            What::Snare => self.snares += 1,
            What::Grapple => {
                self.grapples += 1;
                self.ambushes += (e.b >= 100.0) as usize;
            }
            What::Eaten => self.meals += 1,
            What::Spray => self.sprays += 1,
            What::FlareThrown => self.flares += 1,
            What::Freed if e.a != e.b => self.saves += 1,
            _ => {}
        }
    }
}

fn play(seed: u32, miners: usize, mimics: usize, encounters: bool, finale: bool) -> Match {
    let t = Instant::now();
    let mut sim = Sim::new(seed * SEED_STRIDE + FIRST_SEED, miners, mimics);
    let setup = t.elapsed().as_secs_f64();
    let t = Instant::now();
    let mut counts = BTreeMap::<String, usize>::new();
    let mut hides = Vec::<Hide>::new();
    let mut active = vec![None; sim.actors.len()];
    let mut last = 0;
    let mut final_stats: Option<Finale> = None;
    while sim.outcome == Outcome::Playing && sim.tick < 60 * 1200 {
        sim.step();
        if encounters {
            for (slot, a) in sim.actors.iter().enumerate().skip(miners) {
                if !a.hidden() {
                    active[slot] = None;
                    continue;
                }
                let index = active[slot].get_or_insert_with(|| {
                    hides.push(Hide::default());
                    hides.len() - 1
                });
                let hide = &mut hides[*index];
                hide.ticks += 1;
                if !hide.contact {
                    hide.contact = sim.scan_progress(slot) > 0.0 || sim.prey(slot).is_some();
                }
            }
        }
        for e in sim.events.iter().filter(|e| e.seq > last) {
            *counts.entry(format!("{:?}", e.what)).or_default() += 1;
            if e.what == What::Grapple && e.b >= 100.0 {
                *counts.entry("Grapple by ambush".into()).or_default() += 1;
            }
            if finale && e.what == What::LiftCalled {
                final_stats = Some(Finale { called_at: sim.time, ..Finale::default() });
            }
            if let Some(stats) = &mut final_stats {
                stats.observe(e);
            }
            if encounters && e.what == What::Freed && e.a != e.b {
                *counts.entry("Teammate saves".into()).or_default() += 1;
            }
        }
        if let Some(stats) = &mut final_stats
            && stats.near.is_none()
            && sim.actors.iter().any(|a| a.team == Team::Mimic && a.alive && a.pos.dist(LIFT) <= 10.0)
        {
            stats.near = Some(sim.time - stats.called_at);
        }
        last = sim.event_seq;
    }
    if let Some(stats) = &mut final_stats {
        stats.escaped = sim.actors.iter().filter(|a| a.team == Team::Miner && a.escaped).count();
        stats.left = sim.actors.iter().filter(|a| a.team == Team::Miner && a.alive && !a.escaped).count();
    }
    Match {
        finale: final_stats,
        seed,
        outcome: sim.outcome,
        time: sim.time,
        clock: CLOCK - sim.clock,
        cores: sim.lift_cores,
        ore: sim.ore,
        eaten: sim.actors.iter().filter(|a| a.team == Team::Miner && !a.alive).count(),
        out: sim.actors.iter().filter(|a| a.escaped).count(),
        counts,
        hides,
        setup,
        steps: t.elapsed().as_secs_f64() / sim.tick as f64,
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let verbose = args.iter().any(|a| a == "-v");
    let finale = args.iter().any(|a| a == "--finale");
    let encounters = args.iter().any(|a| a == "--encounters");
    let mut values = Vec::new();
    for arg in args.iter().filter(|a| *a != "-v" && *a != "--encounters" && *a != "--finale") {
        values.push(arg.parse::<usize>().unwrap_or_else(|_| {
            eprintln!("invalid argument: {arg}");
            std::process::exit(2)
        }));
    }
    if values.len() > 4 {
        eprintln!("expected [matches] [miners] [mimics] [start] [-v] [--encounters] [--finale]");
        std::process::exit(2);
    }
    let mut params = [40, 4, 2, 0];
    params[..values.len()].copy_from_slice(&values);
    let [n, miners, mimics, start] = params;
    if !(1..=8).contains(&miners) || !(1..=4).contains(&mimics) {
        eprintln!("expected 1 to 8 miners and 1 to 4 mimics");
        std::process::exit(2);
    }
    let max_seed = ((u32::MAX - FIRST_SEED) / SEED_STRIDE) as usize;
    if n == 0 || start.checked_add(n - 1).is_none_or(|last| last > max_seed) {
        eprintln!("match count must be positive and the seed range must end at or below {max_seed}");
        std::process::exit(2);
    }
    // Leave half the machine for whoever is using it.
    let threads = std::thread::available_parallelism().map_or(4, |c| (c.get() / 2).max(1));
    let (next, done) = (AtomicU32::new(0), Mutex::new(vec![]));
    std::thread::scope(|s| {
        for _ in 0..threads {
            s.spawn(|| {
                loop {
                    let seed = next.fetch_add(1, Ordering::Relaxed);
                    if seed >= n as u32 {
                        return;
                    }
                    let t = Instant::now();
                    let seed = seed + start as u32;
                    let m = play(seed, miners, mimics, encounters, finale);
                    if t.elapsed().as_secs_f32() > 3.0 {
                        println!("seed {seed} was slow: {:.1}s, setup {:.0} ms, step {:.0} us", t.elapsed().as_secs_f32(), m.setup * 1e3, m.steps * 1e6);
                    }
                    done.lock().unwrap().push(m);
                }
            });
        }
    });
    let mut all = done.into_inner().unwrap();
    all.sort_by_key(|m| m.seed);
    let mut ends = [0; 5];
    let mut counts = BTreeMap::<&str, usize>::new();
    for m in &all {
        ends[m.outcome as usize] += 1;
        for (k, v) in &m.counts {
            *counts.entry(k).or_default() += v;
        }
        if verbose {
            println!("{:3} {:?} at {:.0}s, cores {}, ore {}, eaten {}, out {}", m.seed, m.outcome, m.time, m.cores, m.ore, m.eaten, m.out);
        }
    }
    let mean = |f: &dyn Fn(&Match) -> f64| all.iter().map(f).sum::<f64>() / n as f64;
    println!("{miners} miners, {mimics} mimics: escaped {}, eaten {}, dark {}, abandoned {}, unfinished {}", ends[1], ends[2], ends[3], ends[4], ends[0]);
    println!(
        "match {:.0}s, clock used {:.0}s, cores {:.1}, ore {:.1}, miners eaten {:.1}, out {:.1}",
        mean(&|m| m.time as f64),
        mean(&|m| m.clock as f64),
        mean(&|m| m.cores as f64),
        mean(&|m| m.ore as f64),
        mean(&|m| m.eaten as f64),
        mean(&|m| m.out as f64)
    );
    println!("setup {:.0} ms, step {:.0} us", mean(&|m| m.setup) * 1e3, mean(&|m| m.steps) * 1e6);
    let line: Vec<String> = counts.iter().map(|(k, v)| format!("{k} {:.1}", *v as f32 / n as f32)).collect();
    println!("{}", line.join(", "));
    if encounters {
        let hides = all.iter().flat_map(|m| &m.hides);
        let total = hides.clone().count();
        let duration = |h: &Hide| h.ticks as f64 * DT as f64;
        let hidden = hides.clone().map(duration).sum::<f64>();
        let quiet = hides.filter(|h| !h.contact);
        let missed = quiet.clone().count();
        let seconds = quiet.map(duration).sum::<f64>();
        let count = |key: &str| counts.get(key).copied().unwrap_or(0);
        let ambushes = count("Grapple by ambush");
        let bluffs = count("Bluffed");
        println!("hides {total}, without contact {missed} ({seconds:.0} of {hidden:.0} mimic-seconds)");
        println!(
            "ambushes {ambushes} of {} opens, bluffs {bluffs} of {} completed disguise scans, teammate saves {}",
            ambushes + count("Loot"),
            bluffs + count("ScanMimic"),
            count("Teammate saves"),
        );
    }
    if finale {
        report_finales(&all);
    }
}

fn report_finales(all: &[Match]) {
    let calls: Vec<_> = all.iter().filter_map(|m| m.finale.as_ref()).collect();
    let sum = |f: &dyn Fn(&Finale) -> usize| calls.iter().map(|c| f(c)).sum::<usize>();
    let mut delays: Vec<_> = calls.iter().filter_map(|c| c.near).collect();
    delays.sort_by(f32::total_cmp);
    let median = if delays.is_empty() {
        "none".to_string()
    } else {
        let lo = delays[(delays.len() - 1) / 2];
        let hi = delays[delays.len() / 2];
        format!("{:.1}s", (lo + hi) / 2.0)
    };
    // Miners cannot spawn after the call. Include a meal on the call tick itself.
    println!(
        "finale calls {}, arrivals {}, alive at call {}, escaped {}, alive left behind {}, eaten after call {}",
        calls.len(),
        sum(&|c| c.arrived as usize),
        sum(&|c| c.escaped + c.left + c.meals),
        sum(&|c| c.escaped),
        sum(&|c| c.left),
        sum(&|c| c.meals)
    );
    println!(
        "calls without snare or ambush {}, with teammate save {}, with mimic within 10 of lift {} (median first delay {})",
        sum(&|c| (c.snares == 0 && c.ambushes == 0) as usize),
        sum(&|c| (c.saves > 0) as usize),
        delays.len(),
        median
    );
    println!(
        "after call snares {}, grapples {}, meals {}, sprays {}, flares {}, saves {}",
        sum(&|c| c.snares), sum(&|c| c.grapples), sum(&|c| c.meals), sum(&|c| c.sprays), sum(&|c| c.flares), sum(&|c| c.saves)
    );
}
