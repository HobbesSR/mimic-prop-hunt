//! Print what happened in one bot match, and what every miner set out to do.
//!
//!     cargo run --release --example trace -- [index] [miners] [mimics] [until]
use mimic_core::sim::*;

fn main() {
    let args: Vec<usize> = std::env::args().skip(1).map(|a| a.parse().unwrap()).collect();
    let get = |i: usize, d: usize| args.get(i).copied().unwrap_or(d);
    let (index, miners, mimics, until) = (get(0, 0), get(1, 4), get(2, 3), get(3, 600));
    let mut sim = Sim::new(index as u32 * 7919 + 13, miners, mimics);
    println!("needed {:?} dark {:?} line {:?}", sim.needed, sim.dark, sim.gas.line);
    let mut goals = vec![String::new(); miners + mimics];
    let mut last = 0;
    while sim.outcome == Outcome::Playing && sim.time < until as f32 {
        sim.step();
        for (i, a) in sim.actors.iter().enumerate() {
            let goal = format!("{:?}", a.brain.goal);
            if a.alive && goal != goals[i] && a.team == Team::Miner {
                let sector = sim.map.sector_at(a.pos);
                let to = match a.brain.goal_station() { Some(s) => format!(" {:?} in {}", sim.map.stations[s].what, sim.map.stations[s].sector), None => String::new() };
                println!("{:6.1} m{i} in {sector} {:?}{}{} fuel {:.0} can {} ore {} -> {goal}{to}", sim.time, a.kit, if a.core { " +cell" } else { "" }, if a.parts { " +kit" } else { "" }, a.fuel, a.charges, a.ore);
                goals[i] = goal;
            }
        }
        for e in sim.events.iter().filter(|e| e.seq > last) {
            if !matches!(e.what, What::Footstep | What::Skitter | What::Heartbeat | What::Rummage | What::Pick | What::Ratchet | What::Twitch | What::Mirage | What::Phantom | What::Draw | What::Ready | What::GetUp | What::SetDown | What::Morph | What::Sonar | What::ScanStart | What::ScanClear | What::Bloom | What::Seared | What::Recovered) {
                println!("{:6.1}    {:?} a={} b={} in {}", sim.time, e.what, e.a, e.b, sim.map.sector_at(e.pos));
            }
        }
        last = sim.event_seq;
    }
    println!("{:?} at {:.0}, clock {:.0}, cells {}, ore {}/{}, jobs left {}", sim.outcome, sim.time, sim.clock, sim.lift_cores, sim.ore, sim.quota, sim.jobs_left());
}
