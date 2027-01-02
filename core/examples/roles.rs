//! Who looks after what, what the others make of it, and how often they are right.
//!
//!     cargo run --release --example roles -- [matches] [miners] [mimics] [start]
use mimic_core::bots::{Goal, ROLES};
use mimic_core::dormant::Awake;
use mimic_core::sim::*;
use std::collections::BTreeMap;

#[derive(Default)]
struct Tally {
    out: u32,
    home: u32,
    time: f32,
    deaths: u32,
    catches: u32,
    /// Seconds each role is held, and how many of them doing its own work.
    held: [[u32; 2]; ROLES.len()],
    /// Seconds nobody holds it, and seconds in all.
    nobody: [u32; ROLES.len()],
    seconds: u32,
    none: u32,
    /// By how sure a miner was of its best guess: how often it asked and how often it was right.
    sure: [[u32; 2]; 5],
    /// What somebody in each role is taken for.
    took: [[u32; ROLES.len()]; ROLES.len()],
    /// Seconds with two after one thing.
    same: BTreeMap<String, u32>,
    flushed: u32,
    found: u32,
}

impl Tally {
    fn add(mut self, o: Tally) -> Tally {
        for r in 0..ROLES.len() {
            self.nobody[r] += o.nobody[r];
            for k in 0..2 { self.held[r][k] += o.held[r][k]; }
            for k in 0..ROLES.len() { self.took[r][k] += o.took[r][k]; }
        }
        for (a, b) in self.sure.iter_mut().zip(o.sure) { a[0] += b[0]; a[1] += b[1]; }
        for (k, v) in o.same { *self.same.entry(k).or_default() += v; }
        self.time += o.time;
        for (a, b) in [(&mut self.out, o.out), (&mut self.home, o.home), (&mut self.deaths, o.deaths), (&mut self.catches, o.catches), (&mut self.seconds, o.seconds),
            (&mut self.none, o.none), (&mut self.flushed, o.flushed), (&mut self.found, o.found)] { *a += b; }
        self
    }
}

fn shift(t: &mut Tally, m: u32, miners: usize, mimics: usize) {
    let mut sim = Sim::shift(m * 7919 + 13, miners, mimics, Awake::PLAYED);
    let mut last = 0;
    let mut flushing = vec![false; miners];
    while sim.outcome == Outcome::Playing && sim.time < 900.0 {
        sim.step();
        for e in sim.events.iter().filter(|e| e.seq > last) {
            t.catches += (e.what == What::Snare) as u32;
            t.deaths += (e.what == What::Eaten) as u32;
            t.found += (e.what == What::ScanMimic && flushing.get(e.a as usize) == Some(&true)) as u32;
        }
        last = sim.event_seq;
        if !sim.tick.is_multiple_of(60) || sim.lift != Lift::Waiting { continue; }
        t.seconds += 1;
        let crew: Vec<usize> = (0..miners).filter(|&i| sim.actors[i].alive).collect();
        for &i in &crew {
            let (a, b) = (&sim.actors[i], &sim.actors[i].brain);
            let hunt = matches!(b.goal, Goal::Flush(_));
            t.flushed += (hunt && !flushing[i]) as u32;
            flushing[i] = hunt;
            if crew.iter().any(|&j| j < i && a.free_miner() && sim.actors[j].free_miner() && sim.actors[j].brain.goal == b.goal)
                && matches!(b.goal, Goal::Search(_) | Goal::Take(_) | Goal::Mine(_) | Goal::Visit(_) | Goal::Follow(_) | Goal::Uproot(_)) {
                let what = b.goal_station().map(|s| format!("{:?}", sim.map.stations[s].what));
                *t.same.entry(what.unwrap_or(format!("{:?}", b.goal).split('(').next().unwrap().into())).or_default() += 1;
            }
            match b.role {
                Some(r) => { t.held[r as usize][0] += 1; t.held[r as usize][1] += (sim.role_for(b.goal) == Some(r)) as u32; }
                None => t.none += 1,
            }
            for &j in crew.iter().filter(|&&j| j != i) {
                let Some(truth) = sim.actors[j].brain.role else { continue };
                let p = sim.guess(b, j);
                let best = (0..p.len()).max_by(|&x, &y| p[x].total_cmp(&p[y])).unwrap();
                let cell = &mut t.sure[((p[best] * 5.0) as usize).min(4)];
                cell[0] += 1;
                cell[1] += (best == truth as usize) as u32;
                t.took[truth as usize][best] += 1;
            }
        }
        for r in ROLES { t.nobody[r as usize] += !crew.iter().any(|&i| sim.actors[i].brain.role == Some(r)) as u32; }
    }
    let safe = sim.actors.iter().filter(|a| a.escaped).count() as u32;
    t.out += (safe > 0) as u32;
    t.home += safe;
    t.time += sim.time;
}

fn main() {
    let args: Vec<u32> = std::env::args().skip(1).map(|a| a.parse().unwrap()).collect();
    let get = |i: usize, d: u32| args.get(i).copied().unwrap_or(d);
    let (matches, miners, mimics, start) = (get(0, 120), get(1, 4), get(2, 3), get(3, 0));
    let workers = std::thread::available_parallelism().map_or(2, |n| n.get() / 2).clamp(1, matches.max(1) as usize) as u32;
    let t = std::thread::scope(|scope| {
        let parts: Vec<_> = (0..workers).map(|w| scope.spawn(move || {
            let mut t = Tally::default();
            for m in (start..start + matches).filter(|m| m % workers == w) { shift(&mut t, m, miners as usize, mimics as usize); }
            t
        })).collect();
        parts.into_iter().map(|p| p.join().unwrap()).fold(Tally::default(), Tally::add)
    });
    let Tally { out, home, time, deaths, catches, held, nobody, seconds, none, sure, took, same, flushed, found } = t;
    let n = matches as f32;
    println!("{miners}v{mimics}: {out} of {matches} crews get somebody out, {:.2} home, {:.0} s, {:.1} caught and {:.2} eaten a shift", home as f32 / n, time / n, catches as f32 / n, deaths as f32 / n);
    println!("seconds a shift with two after one thing: {}", same.iter().map(|(k, v)| format!("{k} {:.0}  ", *v as f32 / n)).collect::<String>());
    println!("{:.1} goes at a hunter's lair, {:.2} find one", flushed as f32 / n, found as f32 / n);
    let share = |a: u32, b: u32| 100.0 * a as f32 / b.max(1) as f32;
    if none > 0 { println!("no role: {:.0}% of a miner's time", share(none, none + held.iter().map(|h| h[0]).sum::<u32>())); }
    println!("role      s/shift  own work  nobody has it   taken for {ROLES:?}");
    for r in ROLES {
        let (k, all) = (r as usize, took[r as usize].iter().sum::<u32>());
        println!("{:<9} {:>7.0} {:>8.0}% {:>13.0}%   {}", format!("{r:?}"), held[k][0] as f32 / n, share(held[k][1], held[k][0]), share(nobody[k], seconds),
            took[k].iter().map(|&t| format!("{:>4.0}%", share(t, all))).collect::<String>());
    }
    println!("how sure   asked   right");
    for (k, c) in sure.iter().enumerate().filter(|(_, c)| c[0] > 0) { println!("{:>3}-{:<3}% {:>7} {:>6.0}%", k * 20, k * 20 + 20, c[0], share(c[1], c[0])); }
}
