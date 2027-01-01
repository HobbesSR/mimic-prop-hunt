//! What was a miner doing when a hunter got them, was it dark, and how long had that hunter been waiting?
//! `cargo run --release --example caught -- <matches> <miners> <mimics> <first seed index>`
use mimic_core::dormant::Awake;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

const DOING: [&str; 7] = ["lock or cradle", "pick at a seam", "wiring", "valve or dial", "only holding E", "carrying", "anything else"];
/// How many of those fill the whole visor.
const GAMES: usize = 4;

/// Lit or dark: seconds of it, snares, hands put into a hunter's lid, and deaths that came of either.
type Row = [[f32; 4]; 2];

#[derive(Default)]
struct Tally {
    rows: [Row; DOING.len()],
    out: u32,
    /// Hands in a hunter's lid, and springs from a shell, by whether it had sat still for `STILL_AFTER`.
    lids: [u32; 2],
    springs: [u32; 2],
    /// What each body of hunter caught people at: a hand in it, a mini game, a load, or nothing much.
    bodies: [[u32; 4]; 3],
}

fn doing(a: &Actor) -> usize {
    match a.job {
        _ if a.just_holding() => 4,
        Job::Search(_) | Job::Seat(_) => 0,
        Job::Mine(_) => 1,
        job if job.splicing() => 2,
        _ if a.head_down() => 3,
        _ if a.hauling() || a.laden() => 5,
        _ => 6,
    }
}

fn play(index: u32, miners: usize, mimics: usize) -> Tally {
    let mut sim = Sim::shift(index * 7919 + 13, miners, mimics, Awake::PLAYED);
    let mut tally = Tally::default();
    let (mut last, mut was, mut held) = (0, vec![(6, 0); miners], vec![(6, 0); miners]);
    while sim.outcome == Outcome::Playing && sim.time < 1200.0 {
        for (i, a) in sim.actors[..miners].iter().enumerate().filter(|(_, a)| a.free_miner()) {
            was[i] = (doing(a), (a.light < DARK) as usize);
            if sim.lift == Lift::Waiting { tally.rows[was[i].0][was[i].1][0] += DT; }
        }
        let still: Vec<Option<bool>> = sim.actors.iter().map(|a| (a.hidden() || matches!(a.job, Job::Spring { .. })).then_some(a.sat >= STILL_AFTER)).collect();
        sim.step();
        for e in sim.events.iter().filter(|e| e.seq > last) {
            let (i, b) = (e.a as usize, e.b as usize);
            let trap = e.what == What::Grapple && b >= 100;
            match e.what {
                What::Snare => if let Some(still) = still[b] { tally.springs[still as usize] += 1; },
                What::Grapple if trap => tally.lids[still[b - 100].unwrap_or_default() as usize] += 1,
                What::Eaten => { tally.rows[held[i].0][held[i].1][3] += 1.0; continue; }
                _ => continue,
            }
            held[i] = was[i];
            let how = if trap { 0 } else if was[i].0 < GAMES { 1 } else if was[i].0 == 5 { 2 } else { 3 };
            tally.bodies[sim.strain(if trap { b - 100 } else { b })][how] += 1;
            tally.rows[was[i].0][was[i].1][1 + trap as usize] += 1.0;
        }
        last = sim.event_seq;
    }
    tally.out = (sim.outcome == Outcome::Escaped) as u32;
    tally
}

fn main() {
    let mut args = std::env::args().skip(1).map(|a| a.parse::<u32>().expect("a number"));
    let mut arg = |usual| args.next().unwrap_or(usual);
    let (matches, miners, mimics, first) = (arg(160), arg(4) as usize, arg(3) as usize, arg(503_000));
    let (next, all) = (AtomicU32::new(0), Mutex::new(Tally::default()));
    // Half the machine, so that two of these can run side by side.
    std::thread::scope(|s| for _ in 0..(std::thread::available_parallelism().map_or(2, |n| n.get()) / 2).max(1) {
        s.spawn(|| loop {
            let k = next.fetch_add(1, Ordering::Relaxed);
            if k >= matches { break; }
            let one = play(first + k, miners, mimics);
            let mut all = all.lock().unwrap();
            for (sum, add) in all.rows.iter_mut().flatten().flatten().zip(one.rows.iter().flatten().flatten()) { *sum += add; }
            for k in 0..2 { all.lids[k] += one.lids[k]; all.springs[k] += one.springs[k]; }
            for (sum, add) in all.bodies.iter_mut().flatten().zip(one.bodies.iter().flatten()) { *sum += add; }
            all.out += one.out;
        });
    });
    let all = all.into_inner().unwrap();
    let n = matches as f32;
    println!("{miners}v{mimics}: {} of {matches} crews got somebody out", all.out);
    let caught = |rows: &[Row], dark: usize| rows.iter().map(|r| r[dark][1] + r[dark][2]).sum::<f32>();
    let games = &all.rows[..GAMES];
    let total = caught(&all.rows, 0) + caught(&all.rows, 1);
    let lids = (all.lids[0] + all.lids[1]) as f32;
    println!("caught {:.1} times a shift: {:.0}% at a mini game ({:.2} in the light, {:.2} in the dark)",
        total / n, 100.0 * (caught(games, 0) + caught(games, 1)) / total, caught(games, 0) / n, caught(games, 1) / n);
    println!("{:.0}% had a hand in the hunter ({:.2} a shift), and {:.0}% of those hunters had sat still for {STILL_AFTER:.0} s; it sprang {:.2} times a shift",
        100.0 * lids / total, lids / n, 100.0 * all.lids[1] as f32 / lids.max(1.0), (all.springs[0] + all.springs[1]) as f32 / n);
    for (name, how) in ["Veil, trapper", "Spindle, chaser", "Bell, stalker"].iter().zip(&all.bodies) {
        let share = how.map(|h| h as f32 / n);
        println!("{name:<16} {:.2} hands in it, {:.2} at a mini game, {:.2} carrying, {:.2} otherwise", share[0], share[1], share[2], share[3]);
    }
    println!("{:<16} {:>37}   {:>37}", "a shift", "light s  snared  lid  eaten  a minute", "dark s  snared  lid  eaten  a minute");
    for (name, row) in DOING.iter().zip(&all.rows) {
        let show = |r: &[f32; 4]| format!("{:>7.0} {:>7.2} {:>4.2} {:>6.2} {:>9.2}", r[0] / n, r[1] / n, r[2] / n, r[3] / n, (r[1] + r[2]) / (r[0] / 60.0).max(0.01));
        println!("{name:<16} {}   {}", show(&row[0]), show(&row[1]));
    }
}
