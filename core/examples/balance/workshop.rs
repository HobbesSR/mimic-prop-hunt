use super::*;
use mimic_core::map::Loot;
use mimic_core::workshop::Kit;

#[derive(Default)]
pub(super) struct Workshop {
    salvage_trial: bool,
    sweeps: [usize; 3], // empty, genuine, mimic readings
    boosts: usize,
    searches: [usize; 2], // genuine calling cases, calling decoys
    first_engagements: [[usize; 2]; 4], // calling case, calling decoy, ordinary lid, disguised lid; scan or search
    search_cover: [[usize; 2]; 4], // no cover, cover
    lid_grapples: [usize; 2],
    lid_rescues: [Vec<u32>; 2],
    traps: usize,
    hides: [usize; 2],
    heard: [usize; 2],
    scans: [usize; 2],
    pulls: [usize; 2],
    grapples: [usize; 2],
    equipped: [usize; 5],
    switches: usize,
    equip_sources: [[usize; 2]; 2], // at peg or elsewhere, changed or unchanged
    transitions: [[usize; 5]; 5],
    repeat: Option<(u32, usize)>,
    wearers: [usize; 5],
    use_ticks: [u64; 5],
    rebuilt: [usize; 5],
    /// Metres that cells and richium travelled on a harness, and in somebody's arms.
    hauled: [f32; 2],
    torn: usize,
    /// Seconds that the crew had no harness that worked, on a suit or on the wall.
    without: f32,
    replay: Option<(u32, usize, usize)>,
}

pub(super) struct Sample {
    miners: usize,
    jobs: Vec<Job>,
    kits: Vec<Kit>,
    worn: Vec<[bool; 5]>,
    heard: Vec<bool>,
    calling: Vec<bool>,
    hidden: Vec<bool>,
    engaged: std::collections::BTreeSet<(usize, usize)>,
    at_lid: Vec<bool>,
    grapple_cover: Vec<Option<(bool, u32)>>,
}

impl Sample {
    pub(super) fn new(miners: usize, mimics: usize) -> Self {
        Self {
            miners, jobs: vec![Job::None; miners], kits: vec![Kit::None; miners],
            worn: vec![[false; 5]; miners], heard: vec![false; miners * mimics],
            calling: vec![false; mimics], 
            hidden: vec![false; mimics], engaged: std::collections::BTreeSet::new(),
            at_lid: vec![false; miners], grapple_cover: vec![None; miners],
        }
    }

    fn covered(&self, sim: &Sim, miner: usize, at: V2) -> bool {
        sim.actors[..self.miners].iter().enumerate().any(|(other, a)| {
            other != miner && a.alive && !a.escaped && a.free() && a.charges > 0
                && a.pos.dist(at) < SPRAY_RANGE && sim.map.sees(a.pos, at)
        })
    }

    pub(super) fn before(&mut self, sim: &Sim, stats: &mut Workshop) {
        stats.salvage_trial |= sim.awake.has(Awake::SALVAGE);
        for (i, miner) in sim.actors[..self.miners].iter().enumerate() {
            self.jobs[i] = miner.job;
            // Use the last instant before the jaws close. A rescuer can
            // fire on that very tick, spending the charge we need to count.
            if let Job::Search(h) = miner.job && h >= DISGUISED {
                self.at_lid[i] = self.covered(sim, i, sim.actors[h - DISGUISED].pos);
            }
            if !matches!(miner.held, Held::Grappled(_)) { self.grapple_cover[i] = None; }
            self.kits[i] = miner.kit;
            if !miner.alive || miner.escaped { continue; }
            let kit = miner.kit as usize;
            if !self.worn[i][kit] {
                self.worn[i][kit] = true;
                stats.wearers[kit] += 1;
            }
            let used = match miner.kit {
                Kit::Wrench => miner.parts || miner.job.turning() || miner.job.splicing() || matches!(miner.job, Job::Resupply(_) | Job::CallLift(_)),
                Kit::Crimper => matches!(miner.job, Job::Assemble(_)),
                Kit::Harness => miner.hauling() && miner.harnessed(),
                Kit::Drill => matches!(miner.job, Job::Mine(_) | Job::Uproot(_)),
                Kit::None => false,
            };
            if used { stats.use_ticks[kit] += 1; }
            if miner.hauling() { stats.hauled[miner.burdened() as usize] += miner.vel.len() * DT; }
        }
        let hung = sim.shop.available(Kit::Harness) > 0 && sim.shop.next_wear(Kit::Harness as usize - 1) < 1.0;
        if !hung && !sim.actors[..self.miners].iter().any(|a| a.alive && a.harnessed()) { stats.without += DT; }
        for (j, hunter) in sim.actors[self.miners..].iter().enumerate() {
            if self.hidden[j] && !hunter.hidden() {
                let h = DISGUISED + self.miners + j;
                self.engaged.retain(|&(_, target)| target != h);
            }
            self.hidden[j] = hunter.hidden();
            let h = DISGUISED + self.miners + j;
            let calling = sim.calling(h);
            if calling && !self.calling[j] {
                stats.hides[1] += 1;
                if sim.act == 0 { stats.hides[0] += 1; }
            }
            if !calling {
                for i in 0..self.miners { self.heard[j * self.miners + i] = false; }
            } else if !stats.salvage_trial {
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
        for (i, miner) in sim.actors[..self.miners].iter().enumerate() {
            if stats.salvage_trial && miner.sweep.tick == sim.tick && sim.tick > 0 {
                let kind = match miner.sweep.source {
                    None => 0,
                    Some(h) if h < DISGUISED => 1,
                    Some(h) => {
                        if let Some(j) = h.checked_sub(DISGUISED + self.miners)
                            && j < self.calling.len() && !self.heard[j * self.miners + i] {
                            self.heard[j * self.miners + i] = true;
                            stats.heard[1] += 1;
                            if sim.act == 0 { stats.heard[0] += 1; }
                        }
                        2
                    }
                };
                stats.sweeps[kind] += 1;
            }
            if miner.job == self.jobs[i] { continue; }
            let (h, scan) = match miner.job {
                Job::Search(h) => (h, false),
                Job::Scan(h) => (h, true),
                _ => continue,
            };
            let calling = sim.calling(h);
            let kind = match (calling, h >= DISGUISED) {
                (true, false) => 0,
                (true, true) => 1,
                (false, false) => 2,
                (false, true) => 3,
            };
            if self.engaged.insert((i, h)) {
                stats.first_engagements[kind][(!scan) as usize] += 1;
            }
            if !scan && let Some(prop) = sim.prop(h) {
                let cover = self.covered(sim, i, prop.pos);
                stats.search_cover[kind][cover as usize] += 1;
            }
            if !calling { continue; }
            if !scan { stats.searches[(h >= DISGUISED) as usize] += 1; }
            if h < DISGUISED { continue; }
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
            What::Loot if stats.salvage_trial && e.a == Loot::Boost as u8 as f32 && matches!(e.to, To::One(i) if i < self.miners) => stats.boosts += 1,
            What::Equipped if b < 5 => {
                stats.equipped[b] += 1;
                let old = self.kits[a] as usize;
                let wall = sim.map.stations.iter().any(|s| s.bay().is_some() && s.pos.dist(e.pos) < 0.01);
                let unchanged = old == b;
                stats.equip_sources[!wall as usize][unchanged as usize] += 1;
                stats.transitions[old][b] += 1;
                if unchanged { stats.repeat.get_or_insert((sim.tick, a)); }
                stats.switches += (b != 0 && self.kits[a] != Kit::None) as usize;
            }
            What::Rebuilt if b < 5 => stats.rebuilt[b] += 1,
            What::KitLost if b == Kit::Harness as usize => stats.torn += 1,
            What::Freed if a < self.miners && b != a => {
                if let Some((cover, start)) = self.grapple_cover[a].take() {
                    stats.lid_rescues[cover as usize].push(sim.tick - start);
                }
            }
            What::Grapple if b >= 100 => {
                let hunter = b - 100;
                if a < self.miners && self.jobs[a] == Job::Search(DISGUISED + hunter) {
                    let cover = self.at_lid[a];
                    stats.lid_grapples[cover as usize] += 1;
                    self.grapple_cover[a] = Some((cover, sim.tick));
                }
                let Some(j) = hunter.checked_sub(self.miners) else { return };
                if j < self.calling.len() && a < self.miners && self.calling[j] {
                    stats.traps += 1;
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

}

pub(super) fn report(all: &[Match], miners: usize, mimics: usize, wake: Option<&str>) {
    let sum = |f: fn(&Workshop) -> usize| all.iter().map(|m| f(&m.workshop)).sum::<usize>();
    if all.iter().any(|m| m.workshop.salvage_trial) {
        let empty = sum(|s| s.sweeps[0]);
        let genuine = sum(|s| s.sweeps[1]);
        let mimic = sum(|s| s.sweeps[2]);
        println!("salvage sweeps {}: empty {empty}, genuine {genuine}, mimic {mimic}; completed boost payouts {}", empty + genuine + mimic, sum(|s| s.boosts));
        println!("calling searches below are tag-capable search starts, regardless of whether a sweep was received");
    }
    println!("calling case search starts {}, calling decoy search starts {}, calling decoy grapples {}", sum(|s| s.searches[0]), sum(|s| s.searches[1]), sum(|s| s.traps));
    for (kind, name) in ["calling case", "calling decoy", "ordinary lid", "disguised lid"].iter().enumerate() {
        let first = |method| all.iter().map(|m| m.workshop.first_engagements[kind][method]).sum::<usize>();
        let cover = |present| all.iter().map(|m| m.workshop.search_cover[kind][present]).sum::<usize>();
        println!("{name}: first engagements scan {}, direct search {}; search starts with cover {}, without {}", first(0), first(1), cover(1), cover(0));
    }
    for (cover, name) in [(1, "with"), (0, "without")] {
        let catches = all.iter().map(|m| m.workshop.lid_grapples[cover]).sum::<usize>();
        let mut delays: Vec<_> = all.iter().flat_map(|m| &m.workshop.lid_rescues[cover]).map(|&t| t as f32 * DT).collect();
        println!("lid grapples {name} cover {catches}, teammate rescues {}, median {}", delays.len(), median(&mut delays, "s"));
    }
    for (period, name) in ["act 1", "all acts"].iter().enumerate() {
        let total = |f: fn(&Workshop) -> [usize; 2]| all.iter().map(|m| f(&m.workshop)[period]).sum::<usize>();
        println!("calling hides {name}: {}, miner-hide hearings {}, subsequent targeted scan starts {}, search starts {}, lid grapples {}", total(|s| s.hides), total(|s| s.heard), total(|s| s.scans), total(|s| s.pulls), total(|s| s.grapples));
    }
    for (kit, name) in ["none", "wrench", "harness", "drill", "crimper"].iter().enumerate().skip(1) {
        let equipped = all.iter().map(|m| m.workshop.equipped[kit]).sum::<usize>();
        let wearers = all.iter().map(|m| m.workshop.wearers[kit]).sum::<usize>();
        let rebuilt = all.iter().map(|m| m.workshop.rebuilt[kit]).sum::<usize>();
        let ticks = all.iter().map(|m| m.workshop.use_ticks[kit]).sum::<u64>();
        println!("{name}: {equipped} equips, {wearers} miner-matches wearing, {rebuilt} rebuilds, {:.1} relevant worker-seconds", ticks as f64 * DT as f64);
    }
    let mean = |f: fn(&Workshop) -> f32| all.iter().map(|m| f(&m.workshop)).sum::<f32>() / all.len() as f32;
    println!("a shift hauls {:.0} m on a harness and {:.0} m by hand. {:.1} torn, {:.1} rebuilt, {:.0} s with none that works",
        mean(|s| s.hauled[0]), mean(|s| s.hauled[1]), mean(|s| s.torn as f32), mean(|s| s.rebuilt[Kit::Harness as usize] as f32), mean(|s| s.without));
    println!("tool swaps {}", sum(|s| s.switches));
    for (source, name) in ["at a peg", "elsewhere"].into_iter().enumerate() {
        println!("{name} equips: {} changed kit, {} unchanged kit", all.iter().map(|m| m.workshop.equip_sources[source][0]).sum::<usize>(), all.iter().map(|m| m.workshop.equip_sources[source][1]).sum::<usize>());
    }
    for (old, name) in ["none", "wrench", "harness", "drill", "crimper"].into_iter().enumerate() {
        let counts: Vec<_> = (0..5).map(|new| all.iter().map(|m| m.workshop.transitions[old][new]).sum::<usize>()).collect();
        println!("{name} transitions to none/wrench/harness/drill/crimper: {counts:?}");
    }
    let wake = wake.map(|names| format!(" --wake {names}")).unwrap_or_default();
    if let Some((seed, (tick, miner))) = all.iter().find_map(|m| m.workshop.repeat.map(|r| (m.seed, r))) {
        println!("unchanged equip: node tools/replay.mjs {seed} {miners} {mimics} {tick} {miner}{wake}");
    }
    if let Some((seed, (tick, miner, hunter))) = all.iter().find_map(|m| m.workshop.replay.map(|r| (m.seed, r))) {
        println!("heard decoy lid: node tools/replay.mjs {seed} {miners} {mimics} {tick} {miner} {hunter}{wake}");
    }
}

pub(super) fn match_line(stats: &Workshop) {
    if stats.salvage_trial {
        println!("  salvage sweeps {}: empty {}, genuine {}, mimic {}; completed boost payouts {}", stats.sweeps.iter().sum::<usize>(), stats.sweeps[0], stats.sweeps[1], stats.sweeps[2], stats.boosts);
    }
    println!("  case/decoy searches {}/{}, heard miner-hides {}, heard decoy grapples {}", stats.searches[0], stats.searches[1], stats.heard[1], stats.grapples[1]);
}
