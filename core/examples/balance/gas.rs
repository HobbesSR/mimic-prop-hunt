use super::*;
use mimic_core::map::SECTORS;
use mimic_core::workshop::Kit;

#[derive(Default)]
pub(super) struct Gas {
    grid_lost: bool,
    grid_time: f32,
    early_call: Option<(f32, f32)>,
    emergency_call: bool,
    ruptures: usize,
    seals: [usize; 2],
    sealed_seconds: f32,
    open_seconds: f32,
    open_at_end: usize,
    exposure_seconds: f32,
    dose_seconds: f32,
    breaks: usize,
    rebuilds: usize,
    planted: usize,
    mature: usize,
    sprays: usize,
    hits: usize,
    kills: usize,
    multi_root_slots: usize,
    mimic_slots: usize,
    owner_root_peak: usize,
    hive_root_peak: usize,
    drain: [f64; 5],
}

pub(super) struct Sample {
    miners: usize,
    kits: Vec<Kit>,
    open: [Option<u32>; SECTORS],
    spores: Vec<(V2, bool)>,
    roots_by_owner: Vec<usize>,
    multi_root_owners: Vec<bool>,
    waiting: bool,
    clock: f32,
}

impl Sample {
    pub(super) fn new(miners: usize) -> Self {
        Self { miners, kits: vec![Kit::None; miners], open: [None; SECTORS], spores: vec![], roots_by_owner: vec![], multi_root_owners: vec![], waiting: false, clock: 0.0 }
    }

    pub(super) fn before(&mut self, sim: &Sim, stats: &mut Gas) {
        self.waiting = sim.lift == Lift::Waiting && sim.clock > 0.0;
        self.clock = sim.clock;
        for (i, a) in sim.actors[..self.miners].iter().enumerate() {
            self.kits[i] = a.kit;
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
        if self.waiting {
            let load = &sim.gas.drain;
            let parts = [1.0, load.pipes, load.ore, load.spores, load.fault];
            let scale = (self.clock / (DT * load.total())).min(1.0) as f64 * DT as f64;
            for (total, part) in stats.drain.iter_mut().zip(parts) {
                *total += part as f64 * scale;
            }
        }
        for (pos, mature) in &mut self.spores {
            if !*mature && sim.gas.spores.iter().any(|s| s.gas.pos.dist(*pos) < 0.001 && s.stage == SPORE_LEVEL.len() - 1) {
                *mature = true;
                stats.mature += 1;
            }
        }
    }

    pub(super) fn observe(&mut self, sim: &Sim, e: &Event, stats: &mut Gas) {
        match e.what {
            What::GridLost => { stats.grid_lost = true; stats.grid_time = sim.time; }
            What::LiftCalled if stats.grid_lost => stats.emergency_call = true,
            What::LiftCalled => stats.early_call = Some((sim.time, sim.clock)),
            What::Rupture => { stats.ruptures += 1; self.open[e.a as usize] = Some(sim.tick); }
            What::Sealed => {
                let actor = e.a as usize;
                stats.seals[(self.kits.get(actor) == Some(&Kit::Wrench)) as usize] += 1;
                if let Some(start) = self.open[e.b as usize].take() {
                    let seconds = (sim.tick - start) as f32 * DT;
                    stats.sealed_seconds += seconds;
                    stats.open_seconds += seconds;
                }
            }
            What::Planted => {
                stats.planted += 1;
                self.spores.retain(|(pos, _)| pos.dist(e.pos) >= 0.001);
                self.spores.push((e.pos, false));
            }
            What::Spray => stats.sprays += 1,
            What::SporeHit => { stats.hits += 1; stats.kills += (e.b == 0.0) as usize; }
            What::KitLost => stats.breaks += 1,
            What::Rebuilt => stats.rebuilds += 1,
            _ => {}
        }
    }

    pub(super) fn finish(&mut self, sim: &Sim, stats: &mut Gas) {
        stats.mimic_slots = sim.actors.len() - self.miners;
        stats.multi_root_slots = self.multi_root_owners.iter().skip(self.miners).filter(|&&achieved| achieved).count();
        for start in self.open.iter().flatten() {
            stats.open_at_end += 1;
            stats.open_seconds += (sim.tick - start) as f32 * DT;
        }
    }
}

pub(super) fn report(all: &[Match]) {
    let sum = |f: fn(&Gas) -> usize| all.iter().map(|m| f(&m.gas)).sum::<usize>();
    let lost = sum(|s| s.grid_lost as usize);
    let emergency = sum(|s| s.emergency_call as usize);
    let wins = all.iter().filter(|m| m.gas.emergency_call && m.outcome == Outcome::Escaped).count();
    let calls: Vec<_> = all.iter().filter_map(|m| m.gas.early_call).collect();
    let mean = |values: Vec<f32>| if values.is_empty() { 0.0 } else { values.iter().sum::<f32>() / values.len() as f32 };
    println!("gas grid failed before call {lost}/{} matches, mean failure time {:.1}s ({} failures)", all.len(), mean(all.iter().filter(|m| m.gas.grid_lost).map(|m| m.gas.grid_time).collect()), lost);
    println!("gas early calls {}, mean call time {:.1}s, grid remaining {:.1}s; emergency calls {emergency}/{lost} failures, escaped {wins}/{emergency} emergency calls", calls.len(), mean(calls.iter().map(|c| c.0).collect()), mean(calls.iter().map(|c| c.1).collect()));
    let seals = sum(|s| s.seals.iter().sum());
    let sealed_time: f32 = all.iter().map(|m| m.gas.sealed_seconds).sum();
    let open_time: f32 = all.iter().map(|m| m.gas.open_seconds).sum();
    println!("gas ruptures {}, seals {seals} (hand {}, wrench {}), mean sealed open time {:.1}s/{seals} seals; open at match end {}, total open {:.1}s", sum(|s| s.ruptures), sum(|s| s.seals[0]), sum(|s| s.seals[1]), if seals > 0 { sealed_time / seals as f32 } else { 0.0 }, sum(|s| s.open_at_end), open_time);
    println!("gas equipped miner exposure {:.1}s, dose-weighted {:.1}s (sampled every 6 ticks); breaks {} (each recovered to repair queue), all kit rebuilds {}", all.iter().map(|m| m.gas.exposure_seconds).sum::<f32>(), all.iter().map(|m| m.gas.dose_seconds).sum::<f32>(), sum(|s| s.breaks), sum(|s| s.rebuilds));
    println!("gas spores planted {}, reaching mature {}, spray uses {}, spore hits {}, kills {}", sum(|s| s.planted), sum(|s| s.mature), sum(|s| s.sprays), sum(|s| s.hits), sum(|s| s.kills));
    println!("gas simultaneous live roots: multiple for one hunter in {}/{} matches and {}/{} mimic-match slots; peak for one owner {}, hive peak {}", all.iter().filter(|m| m.gas.owner_root_peak >= 2).count(), all.len(), sum(|s| s.multi_root_slots), sum(|s| s.mimic_slots), all.iter().map(|m| m.gas.owner_root_peak).max().unwrap_or(0), all.iter().map(|m| m.gas.hive_root_peak).max().unwrap_or(0));
    let parts: [f64; 5] = std::array::from_fn(|i| all.iter().map(|m| m.gas.drain[i]).sum());
    let total: f64 = parts.iter().sum();
    println!("gas pre-call grid drain {:.1}s total, base {:.1}, pipes {:.1}, ore {:.1}, spores {:.1}, fault {:.1} (seconds of grid charge)", total, parts[0], parts[1], parts[2], parts[3], parts[4]);
}
