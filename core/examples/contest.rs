//! Pull at a pinned friend a few hundred times, with a set light and hands of a set steadiness.
//!
//!     cargo run --release --example contest -- [tries]
//!
//! Skill is how late somebody follows what they see, and how far off they judge it. A practised hand is
//! 0.18 s behind, an ordinary one 0.3 s, and somebody who only holds on never swings at all.
use mimic_core::map::LIFT;
use mimic_core::math::*;
use mimic_core::pull::*;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use std::collections::VecDeque;

#[derive(Clone, Copy, PartialEq)]
struct Hand { late: f32, off: f32, speed: f32 }
const PRACTISED: Hand = Hand { late: 0.18, off: 0.08, speed: 5.0 };
const ORDINARY: Hand = Hand { late: 0.3, off: 0.16, speed: 3.0 };
const STILL: Hand = Hand { late: 9.0, off: 0.0, speed: 0.0 };

/// What one player last decided to do, and how far they have swung.
#[derive(Clone, Copy, Default)]
struct Swing { until: f32, to: f32, lean: f32 }

/// Seconds until the victim is out, or `None` if they are eaten first.
fn pull(sim: &mut Sim, fresh: &[Actor], seed: u32, light: f32, (hands, crew, hive, night): (usize, Hand, Hand, bool)) -> Option<f32> {
    // Digging a mine takes far longer than a contest, so they share one.
    sim.actors = fresh.to_vec();
    sim.outcome = Outcome::Playing;
    sim.gas.spores.clear();
    sim.rng = Rng::new(seed * 7919 + 13);
    let mut rng = Rng::new(seed + 1);
    let (m, v) = (4, 3);
    sim.act = 1;
    sim.grid = if night { 0.0 } else { 1.0 };
    sim.night = 0.0;
    for i in 0..5 { sim.actors[i].human = true; }
    let at = LIFT + v2(0.0, 6.0);
    sim.actors[m].pos = at;
    sim.actors[v].pos = at + v2(0.0, HAUL_GAP);
    for i in 0..3 { sim.actors[i].pos = if i < hands { at + v2(0.9 * (i as f32 - 1.0), HAUL_GAP + 0.9) } else { LIFT + v2(30.0, 40.0) }; }
    sim.grapple(m, v, false);
    let mut swings = [Swing::default(); 5];
    // What the struggle looked like, newest first: the weak side, where the crew pull, the twist and the width.
    let mut seen: VecDeque<[f32; 4]> = VecDeque::new();
    // A friend is seldom there at once.
    let start = sim.time + 2.0;
    while sim.actors[v].alive {
        if sim.actors[v].held == Held::No { return Some(sim.time - start); }
        sim.actors[m].exposure = light;
        if let Some(tug) = sim.actors[m].tug {
            seen.push_front([tug.centre(), sim.pulled_to(m, v), tug.twist, tug.half(light)]);
            seen.truncate(60);
        }
        for i in (0..hands).chain([m]) {
            let last = sim.actors[i].input.buttons;
            sim.actors[i].input.buttons = 0;
            if sim.actors[m].tug.is_none() || i != m && !sim.actors[i].job.pulling() {
                if i != m && sim.time >= start && last == 0 { sim.actors[i].input.buttons = btn::USE; }
                continue;
            }
            let (hand, s) = (if i == m { hive } else { crew }, &mut swings[i]);
            if let Some(&[centre, pull, twist, half]) = seen.get((hand.late / DT) as usize) && sim.time > s.until {
                let clear = centre - pull;
                s.to = if i != m { centre * sim.mirror(i, m, v) }
                    else if clear.abs() < half && twist.abs() > 0.5 { -twist.signum() } else { clear.signum() };
                s.to += rng.range(-1.0, 1.0) * hand.off;
                s.until = sim.time + rng.range(0.08, 0.2);
            }
            s.lean = clamp(s.lean + clamp(s.to - s.lean, -hand.speed * DT, hand.speed * DT), -1.0, 1.0);
            sim.actors[i].input.yaw = swing_to(sim.straight(i, m, v), s.lean);
        }
        sim.step();
    }
    None
}

fn main() {
    let tries: u32 = std::env::args().nth(1).map_or(200, |a| a.parse().unwrap());
    let lights = [0.0, 0.25, 0.5, 0.75, 1.0];
    let table = |title: &str, rows: &[(&str, usize, Hand, Hand, bool)]| {
        println!("\n{title:36}{}", lights.map(|l| format!("{:>12}", format!("light {:.0}%", l * 100.0))).concat());
        let lines: Vec<String> = std::thread::scope(|s| {
            let jobs: Vec<_> = rows.iter().map(|&(name, hands, crew, hive, night)| s.spawn(move || {
                let mut sim = Sim::new(13, 4, 1);
                let fresh = sim.actors.clone();
                let cells = lights.map(|l| {
                    let times: Vec<f32> = (0..tries).filter_map(|k| pull(&mut sim, &fresh, k, l, (hands, crew, hive, night))).collect();
                    format!("{:>12}", format!("{:.0}% {:.1}s", 100.0 * times.len() as f32 / tries as f32, times.iter().sum::<f32>() / times.len().max(1) as f32))
                });
                format!("{name:36}{}", cells.concat())
            })).collect();
            jobs.into_iter().map(|j| j.join().unwrap()).collect()
        });
        for line in lines { println!("{line}"); }
    };
    let (p, o, s) = (PRACTISED, ORDINARY, STILL);
    table("One friend pulling", &[("practised against ordinary", 1, p, o, false), ("ordinary against ordinary", 1, o, o, false),
        ("ordinary against practised", 1, o, p, false), ("only holding on, against ordinary", 1, s, o, false), ("ordinary against no reply", 1, o, s, false)]);
    table("Two friends pulling", &[("practised against ordinary", 2, p, o, false), ("ordinary against ordinary", 2, o, o, false), ("ordinary against practised", 2, o, p, false)]);
    table("In a dead grid", &[("one, ordinary against ordinary", 1, o, o, true), ("two, ordinary against ordinary", 2, o, o, true)]);
}
