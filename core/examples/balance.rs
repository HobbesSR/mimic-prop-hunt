//! Plays bot-only matches, several at a time, and reports how they went.
//!
//!     cargo run --release --example balance -- [matches] [miners] [mimics] [-v]

use mimic_core::sim::*;
use mimic_core::tuning::*;
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Instant;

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
    setup: f64,
    steps: f64,
}

fn play(seed: u32, miners: usize, mimics: usize) -> Match {
    let t = Instant::now();
    let mut sim = Sim::new(seed * 7919 + 13, miners, mimics);
    let setup = t.elapsed().as_secs_f64();
    let t = Instant::now();
    let mut counts = BTreeMap::<String, usize>::new();
    let mut last = 0;
    while sim.outcome == Outcome::Playing && sim.tick < 60 * 1200 {
        sim.step();
        for e in sim.events.iter().filter(|e| e.seq > last) {
            *counts.entry(format!("{:?}", e.what)).or_default() += 1;
            if e.what == What::Grapple && e.b >= 100.0 {
                *counts.entry("Grapple by ambush".into()).or_default() += 1;
            }
        }
        last = sim.event_seq;
    }
    Match {
        seed,
        outcome: sim.outcome,
        time: sim.time,
        clock: CLOCK - sim.clock,
        cores: sim.lift_cores,
        ore: sim.ore,
        eaten: sim.actors.iter().filter(|a| a.team == Team::Miner && !a.alive).count(),
        out: sim.actors.iter().filter(|a| a.escaped).count(),
        counts,
        setup,
        steps: t.elapsed().as_secs_f64() / sim.tick as f64,
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let verbose = args.iter().any(|a| a == "-v");
    let mut args = args.iter().filter_map(|a| a.parse::<usize>().ok());
    let (n, miners, mimics) = (args.next().unwrap_or(40), args.next().unwrap_or(4), args.next().unwrap_or(2));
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
                    let m = play(seed, miners, mimics);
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
}
