use super::*;
use mimic_core::workshop::Kit;

#[derive(Default)]
pub(super) struct Workshop {
    faults: Vec<(u32, u8)>, // duration in ticks, 0 unresolved, 1 machine, 2 case, 3 other
    faults_with_call: usize,
    faults_with_contact: usize,
    faults_with_trap: usize,
    searches: [usize; 2], // genuine calling cases, calling decoys
    traps: usize,
    hides: [usize; 2],
    heard: [usize; 2],
    scans: [usize; 2],
    pulls: [usize; 2],
    grapples: [usize; 2],
    equipped: [usize; 4],
    switches: usize,
    wearers: [usize; 4],
    use_ticks: [u64; 4],
    rebuilt: [usize; 4],
    salvage: [usize; 2],
    replay: Option<(u32, usize, usize)>,
}

pub(super) struct Sample {
    miners: usize,
    jobs: Vec<Job>,
    kits: Vec<Kit>,
    worn: Vec<[bool; 4]>,
    heard: Vec<bool>,
    calling: Vec<bool>,
    fault: Option<(usize, u32)>,
    calling_in_fault: bool,
    contacted_in_fault: bool,
    trapped_in_fault: bool,
    ended: Option<(usize, usize)>,
}

impl Sample {
    pub(super) fn new(miners: usize, mimics: usize) -> Self {
        Self {
            miners, jobs: vec![Job::None; miners], kits: vec![Kit::None; miners],
            worn: vec![[false; 4]; miners], heard: vec![false; miners * mimics],
            calling: vec![false; mimics], fault: None, ended: None,
            calling_in_fault: false, contacted_in_fault: false, trapped_in_fault: false,
        }
    }

    pub(super) fn before(&mut self, sim: &Sim, stats: &mut Workshop) {
        for (i, miner) in sim.actors[..self.miners].iter().enumerate() {
            self.jobs[i] = miner.job;
            self.kits[i] = miner.kit;
            if !miner.alive || miner.escaped { continue; }
            let kit = miner.kit as usize;
            if !self.worn[i][kit] {
                self.worn[i][kit] = true;
                stats.wearers[kit] += 1;
            }
            let used = match miner.kit {
                Kit::Wrench => matches!(miner.job, Job::Operate(_) | Job::Repair(_) | Job::Resupply(_) | Job::CallLift(_) | Job::Rebuild(_, _)),
                Kit::Harness => miner.core || miner.ore > 0,
                Kit::Drill => matches!(miner.job, Job::Mine(_)),
                Kit::None => false,
            };
            if used { stats.use_ticks[kit] += 1; }
        }
        for (j, hunter) in sim.actors[self.miners..].iter().enumerate() {
            let calling = hunter.alive && hunter.hidden() && hunter.calling;
            if calling && !self.calling[j] {
                stats.hides[1] += 1;
                if sim.act == 0 { stats.hides[0] += 1; }
            }
            if !calling {
                for i in 0..self.miners { self.heard[j * self.miners + i] = false; }
            } else {
                let h = DISGUISED + self.miners + j;
                if sim.fault == Some(sim.map.sector_at(hunter.pos)) && !self.calling_in_fault {
                    stats.faults_with_call += 1;
                    self.calling_in_fault = true;
                }
                for (i, miner) in sim.actors[..self.miners].iter().enumerate() {
                    let heard = &mut self.heard[j * self.miners + i];
                    if !*heard && miner.alive && !miner.escaped && sim.hears_call(miner.pos, h) {
                        *heard = true;
                        stats.heard[1] += 1;
                        if sim.act == 0 { stats.heard[0] += 1; }
                    }
                }
            }
            self.calling[j] = calling;
        }
    }

    pub(super) fn after(&mut self, sim: &Sim, stats: &mut Workshop) {
        self.ended = None;
        if self.fault.map(|(sector, _)| sector) != sim.fault {
            if let Some((sector, start)) = self.fault.take() {
                stats.faults.push((sim.tick - start, 3));
                self.ended = Some((sector, stats.faults.len() - 1));
            }
            self.fault = sim.fault.map(|sector| (sector, sim.tick));
            self.calling_in_fault = false;
            self.contacted_in_fault = false;
            self.trapped_in_fault = false;
        }
        for (i, miner) in sim.actors[..self.miners].iter().enumerate() {
            if miner.job == self.jobs[i] { continue; }
            let (h, scan) = match miner.job {
                Job::Search(h) => (h, false),
                Job::Scan(h) => (h, true),
                _ => continue,
            };
            if !sim.calling(h) { continue; }
            if !scan { stats.searches[(h >= DISGUISED) as usize] += 1; }
            if h < DISGUISED { continue; }
            if !self.contacted_in_fault && sim.fault == Some(sim.map.sector_at(sim.actors[h - DISGUISED].pos)) {
                stats.faults_with_contact += 1;
                self.contacted_in_fault = true;
            }
            let Some(j) = h.checked_sub(DISGUISED + self.miners) else { continue };
            if j >= self.calling.len() || !self.heard[j * self.miners + i] { continue; }
            let counts = if scan { &mut stats.scans } else { &mut stats.pulls };
            counts[1] += 1;
            if sim.act == 0 { counts[0] += 1; }
        }
    }

    pub(super) fn observe(&mut self, sim: &Sim, e: &Event, stats: &mut Workshop) {
        let (a, b) = (e.a as usize, e.b as usize);
        match e.what {
            What::Repaired if self.ended.is_some_and(|(sector, _)| sector == b) => {
                let (_, index) = self.ended.unwrap();
                stats.faults[index].1 = if self.jobs.get(a).is_some_and(|j| matches!(j, Job::Repair(_))) { 1 } else { 2 };
            }
            What::Equipped if b < 4 => {
                stats.equipped[b] += 1;
                stats.switches += (b != 0 && self.kits[a] != Kit::None) as usize;
            }
            What::Rebuilt if b < 4 => stats.rebuilt[b] += 1,
            What::Salvaged => stats.salvage[(b == Kit::Drill as usize) as usize] += 1,
            What::Grapple if b >= 100 => {
                let hunter = b - 100;
                let Some(j) = hunter.checked_sub(self.miners) else { return };
                if j < self.calling.len() && a < self.miners && self.calling[j] {
                    stats.traps += 1;
                    if !self.trapped_in_fault && sim.fault == Some(sim.map.sector_at(e.pos)) {
                        stats.faults_with_trap += 1;
                        self.trapped_in_fault = true;
                    }
                    if self.heard[j * self.miners + a] {
                        stats.grapples[1] += 1;
                        if sim.act == 0 { stats.grapples[0] += 1; }
                        stats.replay.get_or_insert((sim.tick, a, hunter));
                    }
                }
            }
            _ => {}
        }
    }

    pub(super) fn finish(&mut self, tick: u32, stats: &mut Workshop) {
        if let Some((_, start)) = self.fault.take() { stats.faults.push((tick - start, 0)); }
    }
}

pub(super) fn report(all: &[Match], miners: usize, mimics: usize) {
    let sum = |f: fn(&Workshop) -> usize| all.iter().map(|m| f(&m.workshop)).sum::<usize>();
    let faults: Vec<_> = all.iter().flat_map(|m| &m.workshop.faults).collect();
    let count = |kind| faults.iter().filter(|f| f.1 == kind).count();
    println!("workshop faults {}, machine {}, case {}, other {}, unresolved {}", faults.len(), count(1), count(2), count(3), count(0));
    println!("faults with local decoy {}, targeted scan or search {}, lid grapple {}", sum(|s| s.faults_with_call), sum(|s| s.faults_with_contact), sum(|s| s.faults_with_trap));
    for (kind, name) in [(1, "machine"), (2, "case")] {
        let mut durations: Vec<_> = faults.iter().filter(|f| f.1 == kind).map(|f| f.0 as f32 * DT).collect();
        println!("  {name} resolution median {}", median(&mut durations, "s"));
    }
    println!("calling case search starts {}, calling decoy search starts {}, calling decoy grapples {}", sum(|s| s.searches[0]), sum(|s| s.searches[1]), sum(|s| s.traps));
    for (period, name) in ["act 1", "all acts"].iter().enumerate() {
        let total = |f: fn(&Workshop) -> [usize; 2]| all.iter().map(|m| f(&m.workshop)[period]).sum::<usize>();
        println!("calling hides {name}: {}, miner-hide hearings {}, subsequent targeted scan starts {}, search starts {}, lid grapples {}", total(|s| s.hides), total(|s| s.heard), total(|s| s.scans), total(|s| s.pulls), total(|s| s.grapples));
    }
    for (kit, name) in ["none", "wrench", "harness", "drill"].iter().enumerate().skip(1) {
        let equipped = all.iter().map(|m| m.workshop.equipped[kit]).sum::<usize>();
        let wearers = all.iter().map(|m| m.workshop.wearers[kit]).sum::<usize>();
        let rebuilt = all.iter().map(|m| m.workshop.rebuilt[kit]).sum::<usize>();
        let ticks = all.iter().map(|m| m.workshop.use_ticks[kit]).sum::<u64>();
        println!("{name}: {equipped} equips, {wearers} miner-matches wearing, {rebuilt} rebuilds, {:.1} relevant worker-seconds", ticks as f64 * DT as f64);
    }
    println!("tool swaps {}, salvages {}, of which drill sent to bench {}", sum(|s| s.switches), sum(|s| s.salvage.iter().sum()), sum(|s| s.salvage[1]));
    if let Some((seed, (tick, miner, hunter))) = all.iter().find_map(|m| m.workshop.replay.map(|r| (m.seed, r))) {
        println!("heard decoy lid: node tools/replay.mjs {seed} {miners} {mimics} {tick} {miner} {hunter}");
    }
}

pub(super) fn match_line(stats: &Workshop) {
    let machine = stats.faults.iter().filter(|f| f.1 == 1).count();
    let case = stats.faults.iter().filter(|f| f.1 == 2).count();
    let unresolved = stats.faults.iter().filter(|f| f.1 == 0).count();
    println!("  workshop faults {} ({machine} machine, {case} case, {unresolved} unresolved), case/decoy searches {}/{}, heard miner-hides {}, heard decoy grapples {}", stats.faults.len(), stats.searches[0], stats.searches[1], stats.heard[1], stats.grapples[1]);
}
