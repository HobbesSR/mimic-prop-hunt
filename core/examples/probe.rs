//! What the hive does with its time: goals, distances and how set positions pay off.
#[path = "balance/contact.rs"]
mod contact;

use mimic_core::dormant::Awake;
use mimic_core::sim::*;
use std::collections::BTreeMap;

#[derive(Default, Clone)]
struct Hide {
    ticks: u32,
    contact: bool,
    // Samples within ten metres, then with clear sight, then within five in sight.
    samples: [u32; 3],
    moment: Option<(u32, usize)>,
}

impl Hide {
    fn sample(&mut self, sim: &Sim, m: usize, miners: usize) {
        self.ticks += 1;
        self.contact = self.contact || contact::touched(sim, m);
        let hunter = &sim.actors[m];
        if sim.descending() || self.contact || !sim.tick.is_multiple_of(6) || sim.cells_in() >= sim.cells_wanted() || !Sim::tempting(&hunter.disguise()) {
            return;
        }
        let mut eligible = [false; 3];
        for (slot, miner) in sim.actors[..miners].iter().enumerate() {
            let d = miner.pos.dist(hunter.pos);
            if miner.alive && !miner.escaped && miner.free() && miner.cells == 0 && d <= 10.0 {
                self.moment.get_or_insert((sim.tick, slot));
                eligible[0] = true;
                if sim.map.sees(miner.pos, hunter.pos) {
                    eligible[1] = true;
                    eligible[2] |= d <= 5.0;
                }
            }
        }
        for (n, present) in self.samples.iter_mut().zip(eligible) {
            *n += present as u32;
        }
    }
}

#[derive(Default)]
struct Opportunities {
    hides: u64,
    ticks: u64,
    quiet: u64,
    quiet_ticks: u64,
    spells: [u64; 3],
    samples: [u64; 3],
    longest: u32,
    replay: Option<(usize, u32, usize, usize)>,
}

impl Opportunities {
    fn record(&mut self, hide: Hide, seed: usize, hunter: usize) {
        self.hides += 1;
        self.ticks += hide.ticks as u64;
        if hide.contact {
            return;
        }
        self.quiet += 1;
        self.quiet_ticks += hide.ticks as u64;
        for (i, samples) in hide.samples.into_iter().enumerate() {
            self.spells[i] += (samples > 0) as u64;
            self.samples[i] += samples as u64;
        }
        if hide.samples[0] > self.longest {
            self.longest = hide.samples[0];
            self.replay = hide.moment.map(|(tick, miner)| (seed, tick, miner, hunter));
        }
    }

    fn report(&self, miners: usize, mimics: usize) {
        let seconds = |ticks: u64| ticks as f64 * DT as f64;
        println!("hides {}, without contact {} ({:.0} of {:.0} mimic-seconds)",
            self.hides, self.quiet, seconds(self.quiet_ticks), seconds(self.ticks));
        for (i, label) in ["within 10m", "in sight within 10m", "in sight within 5m"].into_iter().enumerate() {
            println!("quiet tempting hides {label}: {} ({:.1}s)", self.spells[i], seconds(self.samples[i] * 6));
        }
        if let Some((seed, tick, miner, hunter)) = self.replay {
            println!("richest quiet opportunity: node tools/replay.mjs {seed} {miners} {mimics} {tick} {miner} {hunter}");
        }
    }
}

fn usage() -> ! {
    eprintln!("expected [count miners mimics startIndex], 1..8 miners, 1..4 mimics and indices in 0..=542362");
    std::process::exit(2)
}

fn main() {
    let mut params = [60usize, 4, 2, 0];
    for (i, arg) in std::env::args().skip(1).enumerate() {
        *params.get_mut(i).unwrap_or_else(|| usage()) = arg.parse().unwrap_or_else(|_| usage());
    }
    let [count, miners, mimics, start] = params;
    let max = ((u32::MAX - 13) / 7919) as usize;
    if !(1..=8).contains(&miners) || !(1..=4).contains(&mimics) || count == 0 || start.checked_add(count - 1).is_none_or(|last| last > max) {
        usage();
    }
    let mut chances = Opportunities::default();
    let mut goals = BTreeMap::<String, (f32, f32)>::new();
    let (mut lit, mut secs, mut seen) = (0.0, 0.0, 0.0);
    let mut nearest = [0u32; 8];
    let mut brushes = 0;
    for seed in start..start + count {
        let mut sim = Sim::shift(seed as u32 * 7919 + 13, miners, mimics, Awake::PLAYED);
        let mut was = vec![false; miners + mimics];
        let mut active = vec![None; miners + mimics];
        while sim.outcome == Outcome::Playing && sim.tick < 60 * 1200 {
            sim.step();
            for m in miners..miners + mimics {
                let a = &sim.actors[m];
                if a.hidden() {
                    active[m].get_or_insert_with(Hide::default).sample(&sim, m, miners);
                } else if let Some(hide) = active[m].take() {
                    chances.record(hide, seed, m);
                }
                let near = sim.prey(m).is_some();
                if near && !was[m] {
                    brushes += 1;
                }
                was[m] = near;
                if !sim.tick.is_multiple_of(60) {
                    continue;
                }
                let d = sim.actors[..miners].iter().filter(|o| o.alive).map(|o| o.pos.dist(a.pos)).fold(99.0, f32::min);
                let name = if a.setting { "Set".into() } else { format!("{:?}", a.brain.goal).split(['(', ' ']).next().unwrap().to_string() };
                let g = goals.entry(name).or_default();
                *g = (g.0 + 1.0, g.1 + d);
                nearest[(d / 4.0).min(7.0) as usize] += 1;
                lit += a.light;
                seen += a.seen as u8 as f32;
                secs += 1.0;
            }
        }
        for (m, hide) in active.into_iter().enumerate() {
            if let Some(hide) = hide {
                chances.record(hide, seed, m);
            }
        }
    }
    for (k, (n, d)) in goals {
        println!("{k:7} {:4.1}% of the time, {:.1} m from a miner", n / secs * 100.0, d / n);
    }
    println!("mean light {:.2}, seen {:.1}%, brushes per match {:.1}", lit / secs, seen / secs * 100.0, brushes as f32 / count as f32);
    println!("distance to nearest miner, 4 m bins: {:?}", nearest.map(|n| (n as f32 / secs * 100.0).round()));
    chances.report(miners, mimics);
}
