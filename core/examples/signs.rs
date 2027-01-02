//! How long a sign of a hunter stays good: how often one is still within reach of it later.
//!
//!     cargo run --release --example signs -- [matches] [miners] [mimics] [start]
//!
//! Then it asks the miners. Of all the times one put the odds at 40%, how often was a hunter really there?
use mimic_core::math::V2;
use mimic_core::dormant::Awake;
use mimic_core::sim::*;
use std::collections::BTreeMap;

const AGES: [f32; 7] = [0.0, 5.0, 10.0, 20.0, 40.0, 80.0, 160.0];
const NEAR: f32 = 8.0;

/// What kind of sign an event is, if it says where a hunter is.
fn sign(e: &Event) -> Option<(&'static str, V2)> {
    Some((match e.what {
        What::Skitter => "legs",
        What::SetDown => "folds",
        What::GetUp => "gets up",
        What::Morph => "changes shape",
        What::Sonar => "sonar",
        What::Snare => "snares",
        What::Grapple => "catches",
        What::Eaten => "eats",
        What::Freed => "loses a catch",
        What::Repelled => "sprayed",
        What::ScanMimic => "scanned",
        What::Planted => "plants",
        What::Sabotage if e.b >= 0.0 => "tears",
        What::Twitch if e.a >= DISGUISED as f32 => "shivers",
        What::Twitch => "honest shiver",
        What::Phantom => "phantom",
        _ => return None,
    }, e.pos))
}

fn main() {
    let args: Vec<u32> = std::env::args().skip(1).map(|a| a.parse().unwrap()).collect();
    let get = |i: usize, d: u32| args.get(i).copied().unwrap_or(d);
    let (matches, miners, mimics, start) = (get(0, 40), get(1, 4), get(2, 3), get(3, 0));
    let mut beliefs = [[[0u32; 2]; 10]; 2];
    let mut tally: BTreeMap<&str, [[u32; 2]; AGES.len()]> = BTreeMap::new();
    for m in start..start + matches {
        let mut sim = Sim::shift(m * 7919 + 13, miners as usize, mimics as usize, Awake::PLAYED);
        let (mut seen, mut open): (u32, Vec<(&str, V2, f32, usize)>) = (0, vec![]);
        let mut second = 0;
        while sim.outcome == Outcome::Playing && sim.time < 900.0 {
            sim.step();
            for e in sim.events.iter().filter(|e| e.seq > seen) {
                let Some((kind, at)) = sign(e) else { continue };
                // Legs patter many times a second. One of them will do.
                if kind == "legs" && open.iter().any(|o| o.0 == kind && sim.time - o.2 < 1.0 && o.1.dist(at) < 5.0) { continue; }
                open.push((kind, at, sim.time, 0));
            }
            seen = sim.events.last().map_or(seen, |e| e.seq);
            if (sim.time / 2.0) as u32 > second {
                second += 1;
                for &p in sim.nav.survey.clone().iter().step_by(3) { open.push(("anywhere", p, sim.time, AGES.len() - 1)); }
            }
            let there = |p: V2| sim.actors.iter().any(|a| a.team == Team::Mimic && a.alive && a.pos.dist(p) < NEAR);
            if sim.tick.is_multiple_of(60) {
                for a in sim.actors.iter().filter(|a| a.free_miner()) {
                    let ask = |p: V2| ((a.brain.odds(p, sim.time, sim.hive()) * 10.0) as usize).min(9);
                    for &p in sim.nav.survey.iter().step_by(7) { beliefs[0][ask(p)][there(p) as usize] += 1; }
                    if let Some(p) = sim.bound_for(a) { beliefs[1][ask(p)][there(p) as usize] += 1; }
                }
            }
            open.retain_mut(|(kind, at, when, next)| {
                let last = *kind == "anywhere";
                while *next < AGES.len() && (last || sim.time >= *when + AGES[*next]) {
                    let cell = &mut tally.entry(kind).or_default()[*next];
                    cell[there(*at) as usize] += 1;
                    *next += 1;
                }
                *next < AGES.len()
            });
        }
    }
    println!("{matches} shifts of {miners} against {mimics}. A hunter within {NEAR} m of the sign, after so many seconds:");
    println!("{:<14}{:>8} |{}", "", "a shift", AGES.map(|a| format!("{a:>6}")).join(""));
    for (kind, ages) in &tally {
        let n = ages[if *kind == "anywhere" { AGES.len() - 1 } else { 0 }];
        println!("{kind:<14}{:>8.1} |{}", (n[0] + n[1]) as f32 / matches as f32, ages.map(|c| if c[0] + c[1] == 0 { "     .".into() } else { format!("{:>5.0}%", 100.0 * c[1] as f32 / (c[0] + c[1]) as f32) }).join(""));
    }
    for (name, bins) in ["anywhere", "where they are going"].iter().zip(&beliefs) {
        println!("\nWhat miners think of {name}, and how often they are right:");
        let all: u32 = bins.iter().flatten().sum();
        for (k, [no, yes]) in bins.iter().enumerate().filter(|(_, b)| b[0] + b[1] > 0) {
            println!("  {:>3}-{:<3}% thought  {:>5.1}% of the time  {:>4.0}% were", k * 10, k * 10 + 10, 100.0 * (no + yes) as f32 / all as f32, 100.0 * *yes as f32 / (no + yes) as f32);
        }
    }
}
