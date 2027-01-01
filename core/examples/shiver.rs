//! How often does a folded hunter give itself away, by how long it has sat there?
//! `cargo run --release --example shiver -- <matches> <first seed index>`
use mimic_core::dormant::Awake;
use mimic_core::sim::*;

fn main() {
    let mut args = std::env::args().skip(1).map(|a| a.parse::<u32>().expect("a number"));
    let (matches, first) = (args.next().unwrap_or(40), args.next().unwrap_or(541_400));
    // By ten seconds sat: seconds spent there with a miner near enough to see, and shivers seen.
    let mut rows = [(0.0f32, 0u32); 7];
    let (mut waits, mut long, mut betrayed) = (0, 0, 0);
    for index in first..first + matches {
        let mut sim = Sim::shift(index * 7919 + 13, 4, 3, Awake::PLAYED);
        let mut sat = vec![0.0f32; sim.actors.len()];
        let mut late = vec![false; sat.len()];
        let mut last = 0;
        while sim.outcome == Outcome::Playing && sim.time < 1200.0 {
            sim.step();
            let mut seen = vec![false; sat.len()];
            for e in sim.events.iter().filter(|e| e.seq > last && e.what == What::Twitch && e.a >= DISGUISED as f32) {
                seen[e.a as usize - DISGUISED] = true;
            }
            last = sim.event_seq;
            for m in 0..sat.len() {
                let a = &sim.actors[m];
                if a.hidden() {
                    if sat[m] == 0.0 { waits += 1; }
                    let row = &mut rows[((sat[m] / 5.0) as usize).min(6)];
                    let near = sim.actors.iter().any(|o| o.team == Team::Miner && o.alive && o.pos.dist(a.pos) < 7.5);
                    row.0 += if near { DT } else { 0.0 };
                    row.1 += seen[m] as u32;
                    if sat[m] >= 25.0 && sat[m] - DT < 25.0 { long += 1; }
                    late[m] |= seen[m] && sat[m] >= 25.0;
                    sat[m] += DT;
                } else {
                    betrayed += late[m] as u32;
                    (sat[m], late[m]) = (0.0, false);
                }
            }
        }
    }
    println!("{waits} waits, {long} of 25 s or more, {betrayed} of those shivered in front of somebody after that");
    for (i, (near, seen)) in rows.iter().enumerate() {
        println!("{:>2} s{}: {seen:>4} shivers seen in {near:>5.0} s with a miner near, one in {:.0} s", i * 5, if i == 6 { " on" } else { "   " }, near / (*seen as f32).max(1.0));
    }
}
