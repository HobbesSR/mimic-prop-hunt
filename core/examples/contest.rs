//! Pull at a pinned friend a few hundred times, with a set light and hands of a set steadiness.
//!
//!     cargo run --release --example contest -- [tries]
//!
//! Skill is how far off the middle of their own part a player strikes, in hundredths of a second:
//! 4 is a practised hand, 10 an ordinary one and 25 somebody hammering the key.
use mimic_core::map::LIFT;
use mimic_core::math::*;
use mimic_core::pull::Tug;
use mimic_core::sim::*;
use mimic_core::tuning::*;

/// Where on the dial this player means to strike.
fn aim(rng: &mut Rng, tug: &Tug, exposure: f32, hive: bool, off: f32) -> f32 {
    let (from, to) = tug.patch(exposure);
    let middle = if !hive { (from + to) * 0.5 } else if from - SWING_REST > 1.0 - to { (SWING_REST + from) * 0.5 } else { (to + 1.0) * 0.5 };
    // Two draws make a hump, so that most strikes land near the middle of the error.
    middle + (rng.range(-1.0, 1.0) + rng.range(-1.0, 1.0)) * off / tug.len
}

/// Seconds until the victim is out, or `None` if they are eaten first.
fn pull(sim: &mut Sim, fresh: &[Actor], seed: u32, light: f32, hands: usize, crew: f32, hive: f32, night: bool) -> Option<f32> {
    // Digging a mine takes far longer than a contest, so they share one.
    sim.actors = fresh.to_vec();
    sim.outcome = Outcome::Playing;
    sim.gas.spores.clear();
    sim.rng = Rng::new(seed * 7919 + 13);
    let mut rng = Rng::new(seed + 1);
    let (m, v) = (4, 3);
    sim.act = 1;
    sim.clock = if night { 0.0 } else { CLOCK };
    sim.night = 0.0;
    for i in 0..5 { sim.actors[i].human = true; }
    let at = LIFT + v2(0.0, 6.0);
    sim.actors[m].pos = at;
    sim.actors[v].pos = at + v2(0.0, HAUL_GAP);
    for i in 0..3 { sim.actors[i].pos = if i < hands { at + v2(0.9 * (i as f32 - 1.0), HAUL_GAP + 0.9) } else { LIFT + v2(30.0, 40.0) }; }
    sim.grapple(m, v, false);
    let mut read = [(0, 0.0); 5];
    // A friend is seldom there at once.
    let start = sim.time + 2.0;
    while sim.actors[v].alive {
        if sim.actors[v].held == Held::No { return Some(sim.time - start); }
        sim.actors[m].exposure = light;
        for i in (0..hands).chain([m]) {
            let press = match sim.actors[m].tug {
                _ if sim.time < start => false,
                None => i != m,
                Some(_) if i != m && !sim.actors[i].job.pulling() => true,
                Some(tug) => {
                    if read[i].0 != tug.swing { read[i] = (tug.swing, aim(&mut rng, &tug, light, i == m, if i == m { hive } else { crew })); }
                    tug.struck & 1 << i == 0 && tug.needle() >= read[i].1.max(SWING_REST)
                }
            };
            let last = sim.actors[i].input.buttons & btn::USE != 0;
            sim.actors[i].input.buttons = if press && !last { btn::USE } else { 0 };
        }
        sim.step();
    }
    None
}

fn main() {
    let tries: u32 = std::env::args().nth(1).map_or(200, |a| a.parse().unwrap());
    let lights = [0.0, 0.25, 0.5, 0.75, 1.0];
    let table = |title: &str, rows: &[(&str, usize, f32, f32, bool)]| {
        println!("\n{title:36}{}", lights.map(|l| format!("{:>12}", format!("light {:.0}%", l * 100.0))).concat());
        let lines: Vec<String> = std::thread::scope(|s| {
            let jobs: Vec<_> = rows.iter().map(|&(name, hands, crew, hive, night)| s.spawn(move || {
                let mut sim = Sim::new(13, 4, 1);
                let fresh = sim.actors.clone();
                let cells = lights.map(|l| {
                    let times: Vec<f32> = (0..tries).filter_map(|k| pull(&mut sim, &fresh, k, l, hands, crew, hive, night)).collect();
                    format!("{:>12}", format!("{:.0}% {:.1}s", 100.0 * times.len() as f32 / tries as f32, times.iter().sum::<f32>() / times.len().max(1) as f32))
                });
                format!("{name:36}{}", cells.concat())
            })).collect();
            jobs.into_iter().map(|j| j.join().unwrap()).collect()
        });
        for line in lines { println!("{line}"); }
    };
    table("One friend pulling", &[("practised against ordinary", 1, 0.04, 0.10, false), ("ordinary against ordinary", 1, 0.10, 0.10, false),
        ("ordinary against practised", 1, 0.10, 0.04, false), ("hammering against ordinary", 1, 0.25, 0.10, false), ("ordinary against no reply", 1, 0.10, 9.0, false)]);
    table("Two friends pulling", &[("practised against ordinary", 2, 0.04, 0.10, false), ("ordinary against ordinary", 2, 0.10, 0.10, false), ("ordinary against practised", 2, 0.10, 0.04, false)]);
    table("In a dead grid", &[("one, ordinary against ordinary", 1, 0.10, 0.10, true), ("two, ordinary against ordinary", 2, 0.10, 0.10, true)]);
}
