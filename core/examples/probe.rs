//! What the hive does with its time: goals, distances and how set positions pay off.
use mimic_core::sim::*;
use std::collections::BTreeMap;
fn main() {
    let mut goals = BTreeMap::<String, (f32, f32)>::new();
    let (mut lit, mut secs, mut seen) = (0.0, 0.0, 0.0);
    let mut nearest = [0u32; 8];
    let mut brushes = 0;
    for seed in 0..60u32 {
        let mut sim = Sim::new(seed * 7919 + 13, 4, 2);
        let mut was = [false; 8];
        while sim.outcome == Outcome::Playing {
            sim.step();
            for m in 4..6 {
                let a = &sim.actors[m];
                let near = sim.prey(m).is_some();
                if near && !was[m] {
                    brushes += 1;
                }
                was[m] = near;
                if sim.tick % 60 != 0 {
                    continue;
                }
                let d = sim.actors[..4].iter().filter(|o| o.alive).map(|o| o.pos.dist(a.pos)).fold(99.0, f32::min);
                let name = if a.setting { "Set".into() } else { format!("{:?}", a.brain.goal).split(['(', ' ']).next().unwrap().to_string() };
                let g = goals.entry(name).or_default();
                *g = (g.0 + 1.0, g.1 + d);
                nearest[(d / 4.0).min(7.0) as usize] += 1;
                lit += a.light;
                seen += a.seen as u8 as f32;
                secs += 1.0;
            }
        }
    }
    for (k, (n, d)) in goals {
        println!("{k:7} {:4.1}% of the time, {:.1} m from a miner", n / secs * 100.0, d / n);
    }
    println!("mean light {:.2}, seen {:.1}%, brushes per match {:.1}", lit / secs, seen / secs * 100.0, brushes as f32 / 60.0);
    println!("distance to nearest miner, 4 m bins: {:?}", nearest.map(|n| (n as f32 / secs * 100.0).round()));
}
