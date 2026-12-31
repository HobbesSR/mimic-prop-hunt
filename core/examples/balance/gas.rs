use super::*;
use mimic_core::workshop::{Kit, TOOLS};

#[derive(Default)]
pub(super) struct Gas {
    failure_before_call: Option<f32>,
    bare: bool,
    early_call: Option<(f32, f32)>,
    emergency_call: bool,
    exposure_seconds: f32,
    dose_seconds: f32,
    corroded: [usize; TOOLS + 1],
    cut_breaks: usize,
    sprint_tears: usize,
    pin_tears: usize,
    rebuilds: [usize; TOOLS + 1],
    planted: usize,
    mature: usize,
    sprays: usize,
    pipe_hits: usize,
    pipe_returns: usize,
    pipe_renewals: usize,
    prolonged_pipe_run: bool,
    longest_pipe_run: Option<PipeRun>,
    hits: usize,
    kills: usize,
    multi_root_slots: usize,
    mimic_slots: usize,
    owner_root_peak: usize,
    hive_root_peak: usize,
    /// Shorts, those somebody cut off, the seconds anything was shorting, and the lowest the grid got.
    shorts: usize,
    cut: usize,
    shorting: f32,
    lowest: f32,
    /// Seconds with the lamps well down in a dip.
    sagging: f32,
}

#[derive(Clone, Copy)]
struct PipeRun {
    hits: usize,
    slot: usize,
    first_tick: u32,
    last_tick: u32,
}

pub(super) struct Sample {
    miners: usize,
    spores: Vec<(V2, bool)>,
    roots_by_owner: Vec<usize>,
    multi_root_owners: Vec<bool>,
    last_pipe_hit: Vec<Option<f32>>,
    pipe_runs: Vec<Option<PipeRun>>,
}

impl Sample {
    pub(super) fn new(miners: usize) -> Self {
        Self {
            miners,
            spores: vec![],
            roots_by_owner: vec![],
            multi_root_owners: vec![],
            last_pipe_hit: vec![],
            pipe_runs: vec![],
        }
    }

    pub(super) fn before(&mut self, sim: &Sim, stats: &mut Gas) {
        self.pipe_runs.resize(sim.actors.len(), None);
        for (slot, actor) in sim.actors.iter().enumerate().skip(self.miners) {
            if !actor.reeling() { self.pipe_runs[slot] = None; }
        }
        for a in &sim.actors[..self.miners] {
            if sim.tick % 6 == 5 && a.alive && !a.escaped && a.kit != Kit::None {
                let dose = sim.gas.at(a.pos);
                if dose > 0.0 { stats.exposure_seconds += DT * 6.0; }
                stats.dose_seconds += dose * DT * 6.0;
            }
        }
    }

    pub(super) fn after(&mut self, sim: &Sim, stats: &mut Gas) {
        self.roots_by_owner.resize(sim.actors.len(), 0);
        self.roots_by_owner.fill(0);
        self.multi_root_owners.resize(sim.actors.len(), false);
        let mut live_roots = 0;
        for spore in &sim.gas.spores {
            if spore.stage > 0 {
                self.roots_by_owner[spore.owner] += 1;
                live_roots += 1;
            }
        }
        stats.hive_root_peak = stats.hive_root_peak.max(live_roots);
        for (owner, &roots) in self.roots_by_owner.iter().enumerate().skip(self.miners) {
            stats.owner_root_peak = stats.owner_root_peak.max(roots);
            self.multi_root_owners[owner] |= roots >= 2;
        }
        if sim.shorted.iter().any(|s| *s) { stats.shorting += DT; }
        if !sim.blackout() && sim.ambient < 0.7 { stats.sagging += DT; }
        stats.lowest = sim.grid;
        for (pos, mature) in &mut self.spores {
            if !*mature && sim.gas.spores.iter().any(|s| s.gas.pos.dist(*pos) < 0.001 && s.stage == SPORE_LEVEL.len() - 1) {
                *mature = true;
                stats.mature += 1;
            }
        }
    }

    pub(super) fn observe(&mut self, sim: &Sim, e: &Event, stats: &mut Gas) {
        match e.what {
            What::GridLost => {
                stats.bare = e.a == 1.0;
                stats.failure_before_call = stats.early_call.is_none().then_some(sim.time);
            }
            What::Shorted => stats.shorts += 1,
            What::CutOff => stats.cut += 1,
            What::LiftCalled if stats.failure_before_call.is_some() => stats.emergency_call = true,
            What::LiftCalled => stats.early_call = Some((sim.time, sim.grid)),
            What::Planted => {
                stats.planted += 1;
                self.spores.retain(|(pos, _)| pos.dist(e.pos) >= 0.001);
                self.spores.push((e.pos, false));
            }
            What::Spray => stats.sprays += 1,
            What::Misted if e.b < 0.0 => {
                stats.pipe_hits += 1;
                self.last_pipe_hit.resize(sim.actors.len(), None);
                let slot = e.a as usize;
                let last = self.last_pipe_hit[slot].replace(sim.time);
                if last.is_some_and(|t| sim.time - t <= 30.0) { stats.pipe_returns += 1; }
                let run = self.pipe_runs[slot].get_or_insert(PipeRun {
                    hits: 0, slot, first_tick: sim.tick, last_tick: sim.tick,
                });
                if run.hits > 0 { stats.pipe_renewals += 1; }
                run.hits += 1;
                run.last_tick = sim.tick;
                stats.prolonged_pipe_run |= (run.last_tick - run.first_tick) as f32 * DT >= SPRAY_REEL;
                if stats.longest_pipe_run.is_none_or(|longest| run.hits > longest.hits) {
                    stats.longest_pipe_run = Some(*run);
                }
            }
            What::SporeHit => { stats.hits += 1; stats.kills += (e.b == 0.0) as usize; }
            What::KitLost => match e.loss.expect("a tool loss has a cause") {
                KitLoss::Gas => stats.corroded[e.b as usize] += 1,
                KitLoss::Cut => stats.cut_breaks += 1,
                KitLoss::Sprint => stats.sprint_tears += 1,
                KitLoss::Pin => stats.pin_tears += 1,
            },
            What::Rebuilt => stats.rebuilds[e.b as usize] += 1,
            _ => {}
        }
    }

    pub(super) fn finish(&mut self, sim: &Sim, stats: &mut Gas) {
        stats.mimic_slots = sim.actors.len() - self.miners;
        stats.multi_root_slots = self.multi_root_owners.iter().skip(self.miners).filter(|&&achieved| achieved).count();
    }
}

#[test]
fn a_blackout_only_counts_against_the_call_if_it_comes_first() {
    let mut sim = Sim::new(7, 2, 1);
    sim.time = 30.0;
    let mut sample = Sample::new(2);
    // Even on the same tick, the order of the events decides which happened first.
    let mut record = |stats: &mut Gas, what| {
        sim.emit(what, To::All, 1.0, 0.0, LIFT);
        sample.observe(&sim, sim.events.last().unwrap(), stats);
    };

    let mut early = Gas::default();
    record(&mut early, What::LiftCalled);
    record(&mut early, What::GridLost);
    assert!(early.early_call.is_some() && !early.emergency_call);
    assert_eq!(early.failure_before_call, None);
    assert!(early.bare, "the whole shift still lost its grid for want of cradles");

    let mut late = Gas::default();
    record(&mut late, What::GridLost);
    assert_eq!(late.failure_before_call, Some(30.0));
    assert!(late.early_call.is_none() && !late.emergency_call);
    record(&mut late, What::LiftCalled);
    assert!(late.early_call.is_none() && late.emergency_call);
    assert_eq!(late.failure_before_call, Some(30.0));
}

pub(super) fn report(all: &[Match]) {
    let sum = |f: fn(&Gas) -> usize| all.iter().map(|m| f(&m.gas)).sum::<usize>();
    let failures: Vec<_> = all.iter().filter_map(|m| m.gas.failure_before_call).collect();
    let lost = failures.len();
    let emergency = sum(|s| s.emergency_call as usize);
    let wins = all.iter().filter(|m| m.gas.emergency_call && m.outcome == Outcome::Escaped).count();
    let calls: Vec<_> = all.iter().filter_map(|m| m.gas.early_call).collect();
    let mean = |values: Vec<f32>| if values.is_empty() { 0.0 } else { values.iter().sum::<f32>() / values.len() as f32 };
    println!("gas grid failed before call {lost}/{} matches, mean failure time {:.1}s ({lost} failures)", all.len(), mean(failures));
    println!("gas early calls {}, mean call time {:.1}s, grid steady {:.2}; emergency calls {emergency}/{lost} failures, escaped {wins}/{emergency} emergency calls", calls.len(), mean(calls.iter().map(|c| c.0).collect()), mean(calls.iter().map(|c| c.1).collect()));
    println!("gas equipped miner exposure {:.1}s, dose-weighted {:.1}s (sampled every 6 ticks)", all.iter().map(|m| m.gas.exposure_seconds).sum::<f32>(), all.iter().map(|m| m.gas.dose_seconds).sum::<f32>());
    let corroded = |kit: Kit| all.iter().map(|m| m.gas.corroded[kit as usize]).sum::<usize>();
    let rebuilt = |kit: Kit| all.iter().map(|m| m.gas.rebuilds[kit as usize]).sum::<usize>();
    let drill_shifts = all.iter().filter(|m| m.gas.cut_breaks + m.gas.corroded[Kit::Drill as usize] > 0).count();
    println!("drills sent to the bench in {drill_shifts}/{} shifts, last damage from gas {}, cutting {}, rebuilt {}",
        all.len(), corroded(Kit::Drill), sum(|s| s.cut_breaks), rebuilt(Kit::Drill));
    println!("crimpers sent to the bench by gas {}, rebuilt {}", corroded(Kit::Crimper), rebuilt(Kit::Crimper));
    println!("harness tears from gas {}, loaded sprint {}, pin {}, mended on the wearer {}",
        corroded(Kit::Harness), sum(|s| s.sprint_tears), sum(|s| s.pin_tears), rebuilt(Kit::Harness));
    println!("gas spores planted {}, reaching mature {}, spray uses {}, spore hits {}, kills {}", sum(|s| s.planted), sum(|s| s.mature), sum(|s| s.sprays), sum(|s| s.hits), sum(|s| s.kills));
    println!("burst pipe hits {}, same hunter hit again within 30s {}", sum(|s| s.pipe_hits), sum(|s| s.pipe_returns));
    let longest = all.iter().filter_map(|m| m.gas.longest_pipe_run.map(|run| (m.seed, run)))
        .rev().max_by_key(|(_, run)| run.hits);
    let location = longest.map_or_else(|| "none".to_string(), |(seed, run)|
        format!("{} hits at index {seed}, slot {}, first tick {}, last hit tick {}", run.hits, run.slot, run.first_tick, run.last_tick));
    let repeated = all.iter().filter(|m| m.gas.longest_pipe_run.is_some_and(|run| run.hits >= 4)).count();
    let prolonged = sum(|s| s.prolonged_pipe_run as usize);
    println!("burst pipe renewals {}, shifts with a run of at least 4 hits {repeated}, longest run {location}, shifts hit again after {SPRAY_REEL}s of continuous reeling {prolonged}", sum(|s| s.pipe_renewals));
    println!("gas simultaneous live roots: multiple for one hunter in {}/{} matches and {}/{} mimic-match slots; peak for one owner {}, hive peak {}", all.iter().filter(|m| m.gas.owner_root_peak >= 2).count(), all.len(), sum(|s| s.multi_root_slots), sum(|s| s.mimic_slots), all.iter().map(|m| m.gas.owner_root_peak).max().unwrap_or(0), all.iter().map(|m| m.gas.hive_root_peak).max().unwrap_or(0));
    let n = all.len() as f32;
    let shifts = |k: usize| all.iter().filter(|m| m.gas.shorts == k).count();
    println!("grid shorts {:.2} a shift, {:.2} cut off, {:.0}s shorting, {:.1}s in a deep dip; shifts with none {}, one {}, two {}; steady at the end {:.2}; failed for want of cradles {}",
        sum(|s| s.shorts) as f32 / n, sum(|s| s.cut) as f32 / n, all.iter().map(|m| m.gas.shorting).sum::<f32>() / n, all.iter().map(|m| m.gas.sagging).sum::<f32>() / n,
        shifts(0), shifts(1), shifts(2), all.iter().map(|m| m.gas.lowest).sum::<f32>() / n, sum(|s| s.bare as usize));
}
