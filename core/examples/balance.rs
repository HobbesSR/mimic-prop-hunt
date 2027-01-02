//! Plays bot-only matches, several at a time, and reports how they went.
//!
//!     cargo run --release --example balance -- [matches] [miners] [mimics] [start] [-v] [--wake list | --rules none|list] [--encounters] [--finale] [--exposure] [--pressure] [--hive] [--workshop] [--gas] [--works] [--crew] [--pace] [--tension] [--passing] [--pins]

#[path = "balance/contact.rs"]
mod contact;
#[path = "balance/crew.rs"]
mod crew;
#[path = "balance/gas.rs"]
mod gas;
#[path = "balance/hive.rs"]
mod hive;
#[path = "balance/pace.rs"]
mod pace;
#[path = "balance/passing.rs"]
mod passing;
#[path = "balance/pins.rs"]
mod pins;
#[path = "balance/tension.rs"]
mod tension;
#[path = "balance/works.rs"]
mod works;
#[path = "balance/workshop.rs"]
mod workshop;
mod rules;

use mimic_core::dormant::Awake;
use mimic_core::map::LIFT;
use mimic_core::math::V2;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use std::collections::{BTreeMap, VecDeque};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Instant;

// The original sample used a stride to spread adjacent indices across different mines.
const SEED_STRIDE: u32 = 7919;
const FIRST_SEED: u32 = 13;

#[derive(Clone, Copy, Default)]
struct Reports {
    encounters: bool,
    finale: bool,
    exposure: bool,
    pressure: bool,
    hive: bool,
    workshop: bool,
    gas: bool,
    works: bool,
    crew: bool,
    pace: bool,
    tension: bool,
    passing: bool,
    pins: bool,
    /// Complete rule set for this run.
    awake: Awake,
}

struct Match {
    seed: u32,
    outcome: Outcome,
    time: f32,
    clock: f32,
    cores: i32,
    ore: i32,
    eaten: usize,
    out: usize,
    counts: BTreeMap<String, usize>,
    hides: Vec<Hide>,
    finale: Option<Finale>,
    exposure: Exposure,
    pressure: Pressure,
    hive: hive::Hive,
    workshop: workshop::Workshop,
    gas: gas::Gas,
    works: works::Works,
    crew: crew::Crew,
    pace: pace::Pace,
    tension: tension::Tension,
    passing: passing::Passing,
    pins: pins::Pins,
    setup: f64,
    steps: f64,
}

#[derive(Clone, Default)]
struct Pair {
    facing: u32,
    skitters: VecDeque<u32>,
    charged_job: Option<usize>,
}

#[derive(Default)]
struct Pressure {
    pair_ticks: u64,
    spells: usize,
    long_spells: usize,
    longest: u32,
    first_tick: u32,
    slots: (usize, usize),
    working_ticks: u64,
    interrupted: [usize; 3],
    charged: [usize; 3],
    sprayed_free: [usize; 3],
    tightened: [usize; 3],
    warning_hidden: usize,
    warning_roaming: usize,
    warning_heard: usize,
    warning_replay: Option<(u32, usize, usize)>,
}

impl Pressure {
    /// Sample before the step so a snare cannot erase the job it interrupted.
    fn sample(&mut self, sim: &Sim, jobs: &mut [Focus], pairs: &mut [Pair]) {
        let (miners, hunters) = sim.actors.split_at(jobs.len());
        for (i, miner) in miners.iter().enumerate() {
            let job = &mut jobs[i];
            *job = miner.job.mechanism();
            self.working_ticks += (*job != Focus::None) as u64;
            for (j, hunter) in hunters.iter().enumerate() {
                let ticks = &mut pairs[i * hunters.len() + j].facing;
                // An opportunity to stare down the hunter, independent of the current attack rule.
                let active = miner.alive && !miner.escaped && miner.free()
                    && hunter.alive && !hunter.hidden() && hunter.grip == Grip::Open
                    && hunter.cooldown <= 0.0 && !hunter.seized()
                    && miner.pos.dist(hunter.pos) < GRAB
                    && V2::facing(miner.yaw).dot(hunter.pos - miner.pos) >= 0.0
                    && sim.map.sees(miner.pos, hunter.pos);
                if active {
                    *ticks += 1;
                    self.pair_ticks += 1;
                    if *ticks > self.longest {
                        self.longest = *ticks;
                        self.first_tick = sim.tick + 1 - *ticks;
                        self.slots = (i, miners.len() + j);
                    }
                } else if *ticks > 0 {
                    self.finish(*ticks);
                    *ticks = 0;
                }
            }
        }
    }

    /// A cue counts only if emitted near the worker with a clear path for the direct sound.
    fn observe(&mut self, sim: &Sim, e: &Event, jobs: &[Focus], hunters: &[Hunter], pairs: &mut [Pair]) {
        let miners = jobs.len();
        let pair = |i: usize, m: usize| i * (hunters.len() - miners) + m - miners;
        if e.what == What::Skitter {
            for (i, actor) in sim.actors.iter().take(miners).enumerate() {
                let distance = e.pos.dist(actor.pos);
                if distance <= 6.0 && (distance < 0.1 || sim.map.cast(e.pos, (actor.pos - e.pos).norm(), distance) / distance > 0.95) {
                    let history = &mut pairs[pair(i, e.a as usize)].skitters;
                    while history.front().is_some_and(|tick| (sim.tick - tick) as f32 * DT > 2.0) {
                        history.pop_front();
                    }
                    history.push_back(sim.tick);
                }
            }
        }
        if e.what == What::Grapple && e.b < 100.0
            && let Some(job) = pairs[pair(e.a as usize, e.b as usize)].charged_job.take()
        {
            self.tightened[job] += 1;
        }
        if e.what == What::Freed {
            // A broken leash also credits the victim. Only a direct jet follows with Repelled.
            let miner = e.a as usize;
            for hunter in miners..hunters.len() {
                if let Some(job) = pairs[pair(miner, hunter)].charged_job.take()
                    && e.a == e.b
                    && sim.events.iter().rev().any(|next| {
                        next.seq == e.seq + 1 && next.what == What::Repelled && next.a == hunter as f32 && next.b == e.a
                    })
                {
                    self.sprayed_free[job] += 1;
                }
            }
        }
        if e.what != What::Snare {
            return;
        }
        let (miner, hunter) = (e.a as usize, e.b as usize);
        let job = match jobs[miner] {
            Focus::Prop(_) => 0,
            Focus::Vein(_) => 1,
            _ => 2,
        };
        if sim.actors[miner].charges > 0 {
            pairs[pair(miner, hunter)].charged_job = Some(job);
            self.charged[job] += 1;
        }
        if jobs[miner] == Focus::None {
            return;
        }
        self.interrupted[job] += 1;
        if hunters[hunter].spring.is_some() {
            self.warning_hidden += 1;
            return;
        }
        self.warning_roaming += 1;
        let cues = &pairs[pair(miner, hunter)].skitters;
        if cues.iter().any(|tick| (0.30..=2.0).contains(&((sim.tick - tick) as f32 * DT))) {
            self.warning_heard += 1;
            if job == 1 {
                self.warning_replay.get_or_insert((sim.tick, miner, hunter));
            }
        }
    }

    fn finish(&mut self, ticks: u32) {
        if ticks > 0 {
            self.spells += 1;
            self.long_spells += ((ticks as f32 * DT) >= 2.0) as usize;
        }
    }
}

#[derive(Default)]
struct Exposure {
    hidden: usize,
    front: usize,
    rear: usize,
    bright: usize,
    repels: usize,
    mist_hits: usize,
    refreshed: usize,
    flushed: usize,
    mist_replay: Option<(u32, usize, usize)>,
    returns_to_mist: usize,
    most_crossings: usize,
    mist_chain: Option<(u32, usize)>,
    returns: usize,
    displacement: Vec<f32>,
    recoil: Vec<f32>,
    close_after_hit: usize,
    blocked_hit: Option<(u32, usize, usize)>,
    bright_rear: [usize; 3],
    roaming_ticks: u64,
    bright_ticks: u64,
    lit: f64,
    shaft_ticks: u64,
    shaft_seared: u64,
    shaft_lamps: u64,
    shaft_flares: u64,
    seared_ticks: u64,
    burns_over_eight: usize,
    longest_burn: u32,
    burn_replay: Option<(u32, usize)>,
    seared_close: u64,
    lingering: usize,
    longest_linger: usize,
    linger_replay: Option<(u32, usize, usize)>,
    repeat_burns: usize,
    longest_chain: usize,
    chain_replay: Option<(u32, usize)>,
    sprayed_hot: usize,
    spells: Vec<f32>,
    near_recovery: usize,
    long_spells: usize,
}

#[derive(Default, Clone)]
struct Hunter {
    hidden: bool,
    spring: Option<usize>,
    // Start of this continuous spell, position of the most recent hit.
    sprayed: Option<(u32, V2)>,
    crossings: usize,
    shove: Option<(V2, usize)>,
    ready: Option<u32>,
    bright_run: u32,
    burn_ticks: u32,
    last_burn: Option<(u32, V2, usize)>,
    // A run can span several miners. Keep one slot per tick of just this run.
    close_run: Vec<u8>,
}

impl Exposure {
    // A spell in progress can qualify as renewed, but has no recovery to measure.
    fn record_spell(&mut self, duration: f32, displacement: Option<f32>) {
        if let Some(distance) = displacement {
            self.displacement.push(distance);
            self.spells.push(duration);
        }
        self.long_spells += (duration >= REPELLED + 5.0) as usize;
    }

    fn sample(&mut self, sim: &Sim, hunter: &mut Hunter, actor: &Actor, slot: usize) {
        let roaming = actor.alive && !hunter.hidden && actor.grip == Grip::Open && actor.repelled <= 0.0;
        let bright = actor.glare > SEAR;
        self.roaming_ticks += roaming as u64;
        self.bright_ticks += (roaming && bright) as u64;
        self.lit += if roaming { actor.exposure as f64 } else { 0.0 };
        if !actor.reeling() && let Some((from, by)) = hunter.shove.take() {
            let shifted = from.dist(actor.pos);
            self.recoil.push(shifted);
            self.close_after_hit += sim.miner_in_sight(actor.pos, GRAB).is_some() as usize;
            if shifted < 0.5 {
                self.blocked_hit.get_or_insert((sim.tick, by, slot));
            }
        }
        hunter.bright_run = if roaming && bright { hunter.bright_run + 1 } else { 0 };
        hunter.burn_ticks = if actor.seared { hunter.burn_ticks + 1 } else { 0 };
        self.seared_ticks += actor.seared as u64;
        self.burns_over_eight += (hunter.burn_ticks == (8.0 / DT).round() as u32 + 1) as usize;
        if hunter.burn_ticks > self.longest_burn {
            self.longest_burn = hunter.burn_ticks;
            self.burn_replay = Some((sim.tick - hunter.burn_ticks / 2, slot));
        }

        // A hunter circling a miner it cannot bite should have a reason to leave.
        if roaming && actor.seared && let Some(miner) = sim.miner_in_sight(actor.pos, GRAB) {
            self.seared_close += 1;
            hunter.close_run.push(miner as u8);
            let ticks = hunter.close_run.len();
            if ticks > self.longest_linger {
                self.longest_linger = ticks;
                let mid = ticks / 2;
                let tick = sim.tick + 1 - ticks as u32 + mid as u32;
                self.linger_replay = Some((tick, hunter.close_run[mid] as usize, slot));
            }
            self.lingering += (ticks == (2.0 / DT).round() as usize) as usize;
        } else {
            hunter.close_run.clear();
        }
        if roaming && sim.lift != Lift::Waiting && actor.pos.dist(LIFT) <= 10.0 {
            self.shaft_ticks += 1;
            self.shaft_seared += actor.seared as u64;
            if bright {
                if sim.lamps_on(actor.pos) > SEAR {
                    self.shaft_lamps += 1;
                } else {
                    self.shaft_flares += 1;
                }
            }
        }
    }

    fn observe(&mut self, sim: &Sim, hunters: &mut [Hunter], e: &Event) {
        match e.what {
            What::Seared => {
                let slot = e.a as usize;
                let hunter = &mut hunters[slot];
                let chain = hunter.last_burn
                    .filter(|&(tick, at, _)| (sim.tick - tick) as f32 * DT <= 6.0 && at.dist(e.pos) <= 5.0)
                    .map_or(1, |(_, _, count)| count + 1);
                hunter.last_burn = Some((sim.tick, e.pos, chain));
                if chain > 1 {
                    self.repeat_burns += 1;
                    if chain > self.longest_chain {
                        self.longest_chain = chain;
                        self.chain_replay = Some((sim.tick, slot));
                    }
                }
            }
            What::Repelled | What::Misted => {
                self.repels += 1;
                let hunter = &mut hunters[e.a as usize];
                if hunter.sprayed.is_none() {
                    hunter.crossings = 0;
                }
                if e.what == What::Misted {
                    hunter.crossings += 1;
                    self.returns_to_mist += (hunter.crossings == 2) as usize;
                    if hunter.crossings > self.most_crossings {
                        self.most_crossings = hunter.crossings;
                        self.mist_chain = Some((sim.tick, e.a as usize));
                    }
                    self.mist_hits += 1;
                    self.refreshed += hunter.sprayed.is_some() as usize;
                    self.flushed += hunter.hidden as usize;
                    self.mist_replay.get_or_insert((sim.tick, e.b as usize, e.a as usize));
                }
                self.sprayed_hot += (hunter.burn_ticks > 0) as usize;
                let start = hunter.sprayed.map_or(sim.tick, |(start, _)| start);
                hunter.sprayed = Some((start, e.pos));
                hunter.shove = Some((e.pos, e.b as usize));
                hunter.ready = None;
            }
            What::Snare => {
                let victim = &sim.actors[e.a as usize];
                let mimic = e.b as usize;
                let hunter = &mut hunters[mimic];
                if hunter.hidden {
                    self.hidden += 1;
                } else {
                    if V2::facing(victim.yaw).dot(e.pos - victim.pos) >= 0.0 {
                        self.front += 1;
                    } else {
                        self.rear += 1;
                        if sim.actors[mimic].glare > SEAR {
                            self.bright_rear[0] += 1;
                            self.bright_rear[1] += (hunter.bright_run as f32 * DT >= 1.0) as usize;
                            self.bright_rear[2] += (hunter.bright_run as f32 * DT >= 2.0) as usize;
                        }
                    }
                    self.bright += (sim.actors[mimic].glare > SEAR) as usize;
                }
                if hunter.ready.take().is_some_and(|tick| (sim.tick - tick) as f32 * DT <= 5.0) {
                    self.returns += 1;
                }
            }
            _ => {}
        }
    }
}

#[test]
fn five_extra_seconds_count_as_renewed_even_at_match_end() {
    let threshold = REPELLED + 5.0;
    for displacement in [Some(2.0), None] {
        let mut exposure = Exposure::default();
        for (duration, expected) in [(REPELLED, 0), (threshold - DT, 0), (threshold, 1), (threshold + DT, 2)] {
            exposure.record_spell(duration, displacement);
            assert_eq!(exposure.long_spells, expected, "{duration}s, displacement {displacement:?}");
        }
        let completed = if displacement.is_some() { 4 } else { 0 };
        assert_eq!(exposure.spells.len(), completed);
        assert_eq!(exposure.displacement.len(), completed);
    }
}

/// One uninterrupted spell as a prop, including one still in progress at the end.
#[derive(Default)]
struct Hide {
    act: usize,
    origin: V2,
    drift: f32,
    ticks: u32,
    contact: bool,
}

#[derive(Default)]
struct Finale {
    called_at: f32,
    arrived: bool,
    escaped: usize,
    left: usize,
    overlaps: usize,
    near: Option<f32>,
    snares: usize,
    grapples: usize,
    ambushes: usize,
    meals: usize,
    sprays: usize,
    flares: usize,
    saves: usize,
}

impl Finale {
    fn observe(&mut self, e: &Event) {
        match e.what {
            What::LiftHere => self.arrived = true,
            What::Snare => self.snares += 1,
            What::Grapple => {
                self.grapples += 1;
                self.ambushes += (e.b >= 100.0) as usize;
            }
            What::Eaten => self.meals += 1,
            What::Spray => self.sprays += 1,
            What::FlareThrown => self.flares += 1,
            What::Freed if e.a != e.b => self.saves += 1,
            _ => {}
        }
    }
}

fn play(seed: u32, miners: usize, mimics: usize, reports: Reports) -> Match {
    let Reports { encounters, finale, exposure, pressure, hive, workshop, gas, works, crew, pace, tension, passing, pins, .. } = reports;
    let t = Instant::now();
    let mut sim = Sim::shift(seed * SEED_STRIDE + FIRST_SEED, miners, mimics, reports.awake);
    let setup = t.elapsed().as_secs_f64();
    let t = Instant::now();
    let mut counts = BTreeMap::<String, usize>::new();
    let mut hides = Vec::<Hide>::new();
    let mut active = vec![None; sim.actors.len()];
    let mut last = 0;
    let mut final_stats: Option<Finale> = None;
    let mut attacks = Exposure::default();
    let mut hunters = vec![Hunter::default(); sim.actors.len()];
    let mut pressure_stats = Pressure::default();
    let mut hive_stats = hive::Hive::default();
    let mut pins_sample = pins.then(|| pins::Sample::new(miners));
    let mut passing_sample = passing.then(|| passing::Sample::new(&sim, miners));
    let mut crew_sample = crew.then(|| crew::Sample::new(&sim, miners));
    let mut gas_stats = gas::Gas::default();
    let mut gas_sample = if gas { Some(gas::Sample::new(miners)) } else { None };
    let mut works_stats = works::Works::default();
    let mut works_sample = works.then(|| works::Sample::new(&sim, &mut works_stats));
    let mut pace_sample = pace.then(|| pace::Pace::new(&sim, miners));
    let mut tension_sample = tension.then(|| tension::Tension::new(miners));
    let mut workshop_stats = workshop::Workshop::default();
    let mut workshop_sample = if workshop { Some(workshop::Sample::new(miners, mimics)) } else { None };
    let mut pairs = if pressure { vec![Pair::default(); miners * mimics] } else { vec![] };
    let mut jobs = vec![Focus::None; miners];
    while sim.outcome == Outcome::Playing && sim.tick < 60 * 1200 {
        if exposure || pressure || hive {
            // Snaring finishes the rise. Remember who was still springing at the start.
            for (slot, (hunter, actor)) in hunters.iter_mut().zip(&sim.actors).enumerate().skip(miners) {
                hunter.hidden = actor.hidden();
                hunter.spring = if let Job::Spring { victim, .. } = actor.job { Some(victim) } else { None };
                if hive {
                    hive_stats.sample(sim.act, actor);
                }
                if exposure {
                    attacks.sample(&sim, hunter, actor, slot);
                }
            }
        }
        // The landing step finishes the ride. Only the hive could act on that step.
        let crew_active = !sim.descending();
        if pressure && crew_active {
            pressure_stats.sample(&sim, &mut jobs, &mut pairs);
        }
        if let Some(sample) = &mut workshop_sample {
            sample.before(&sim, &mut workshop_stats);
        }
        if let Some(sample) = &mut gas_sample { sample.before(&sim, &mut gas_stats); }
        if let Some(sample) = &mut pace_sample { sample.before(&sim); }
        if let Some(sample) = &mut pins_sample { sample.before(&sim); }
        sim.step();
        if let Some(sample) = &mut passing_sample { sample.after(&sim, crew_active); }
        if crew_active {
            if let Some(sample) = &mut crew_sample { sample.after(&sim); }
            if let Some(sample) = &mut tension_sample { sample.after(&sim); }
        }
        if let Some(sample) = &mut gas_sample { sample.after(&sim, &mut gas_stats); }
        if let Some(sample) = &mut works_sample { sample.after(&sim, &mut works_stats); }
        if let Some(sample) = &mut pace_sample { sample.after(&sim, crew_active); }
        if let Some(sample) = &mut workshop_sample {
            sample.after(&sim, &mut workshop_stats);
        }
        if hive {
            hive_stats.after_step(&sim, &hunters, miners);
        }
        if exposure {
            for (hunter, actor) in hunters.iter_mut().zip(&sim.actors).skip(miners) {
                if actor.repelled <= 0.0 && let Some((start, from)) = hunter.sprayed.take() {
                    hunter.ready = Some(sim.tick);
                    attacks.record_spell((sim.tick - start) as f32 * DT, Some(actor.pos.dist(from)));
                    let close = sim.actors[..miners].iter().any(|miner| {
                        miner.alive && !miner.escaped && miner.free() && miner.pos.dist(actor.pos) <= 4.0 && sim.map.sees(miner.pos, actor.pos)
                    });
                    attacks.near_recovery += close as usize;
                }
            }
        }
        if encounters {
            for (slot, a) in sim.actors.iter().enumerate().skip(miners) {
                if !a.hidden() {
                    active[slot] = None;
                    continue;
                }
                let index = active[slot].get_or_insert_with(|| {
                    hides.push(Hide { act: sim.act, origin: a.pos, ..Default::default() });
                    hides.len() - 1
                });
                let hide = &mut hides[*index];
                hide.ticks += 1;
                hide.drift = hide.drift.max(hide.origin.dist(a.pos));
                hide.contact = hide.contact || contact::touched(&sim, slot);
            }
        }
        for e in sim.events.iter().filter(|e| e.seq > last) {
            if let Some(sample) = &mut pins_sample { sample.observe(&sim, e); }
            if let Some(sample) = &mut crew_sample { sample.observe(&sim, e); }
            if let Some(sample) = &mut gas_sample { sample.observe(&sim, e, &mut gas_stats); }
            if let Some(sample) = &mut works_sample { sample.observe(&sim, e, &mut works_stats); }
            if let Some(sample) = &mut pace_sample { sample.observe(&sim, e); }
            if let Some(sample) = &mut tension_sample { sample.observe(&sim, e); }
            *counts.entry(format!("{:?}", e.what)).or_default() += 1;
            if let Some(sample) = &mut workshop_sample {
                sample.observe(&sim, e, &mut workshop_stats);
            }
            if hive {
                hive_stats.observe(&sim, e, &hunters);
            }
            if pressure {
                pressure_stats.observe(&sim, e, &jobs, &hunters, &mut pairs);
            }
            if exposure {
                attacks.observe(&sim, &mut hunters, e);
            }
            if e.what == What::Grapple && e.b >= 100.0 {
                *counts.entry("Grapple by ambush".into()).or_default() += 1;
            }
            if finale && e.what == What::LiftCalled {
                final_stats = Some(Finale { called_at: sim.time, ..Finale::default() });
            }
            if let Some(stats) = &mut final_stats {
                stats.observe(e);
            }
            if encounters && e.what == What::Freed && e.a != e.b {
                *counts.entry("Teammate saves".into()).or_default() += 1;
            }
        }
        if let Some(sample) = &mut pins_sample { sample.after(&sim); }
        if hive {
            hive_stats.sample_pins(&sim);
        }
        if let Some(stats) = &mut final_stats
            && stats.near.is_none()
            && sim.actors.iter().any(|a| a.team == Team::Mimic && a.alive && a.pos.dist(LIFT) <= 10.0)
        {
            stats.near = Some(sim.time - stats.called_at);
        }
        last = sim.event_seq;
    }
    if exposure {
        for hunter in hunters.iter().skip(miners) {
            if let Some((start, _)) = hunter.sprayed {
                attacks.record_spell((sim.tick - start) as f32 * DT, None);
            }
        }
    }
    if let Some(stats) = &mut final_stats {
        let riders: Vec<_> = sim.actors.iter().filter(|a| a.team == Team::Miner && a.escaped).collect();
        stats.escaped = riders.len();
        for (i, a) in riders.iter().enumerate() {
            stats.overlaps += riders[..i].iter().filter(|b| a.pos.dist(b.pos) < 2.0 * WALK_RADIUS).count();
        }
        stats.left = sim.actors.iter().filter(|a| a.team == Team::Miner && a.alive && !a.escaped).count();
    }
    for pair in pairs {
        pressure_stats.finish(pair.facing);
    }
    if let Some(sample) = &mut gas_sample { sample.finish(&sim, &mut gas_stats); }
    if let Some(sample) = &mut works_sample { sample.finish(&sim, &mut works_stats); }
    if let Some(sample) = &mut pace_sample { sample.finish(&sim); }
    Match {
        crew: crew_sample.map_or_else(crew::Crew::default, |sample| sample.finish()),
        pace: pace_sample.unwrap_or_default(),
        tension: tension_sample.unwrap_or_default(),
        pins: pins_sample.map_or_else(pins::Pins::default, pins::Sample::finish),
        passing: passing_sample.map_or_else(passing::Passing::default, passing::Sample::finish),
        gas: gas_stats,
        works: works_stats,
        workshop: workshop_stats,
        hive: hive_stats,
        pressure: pressure_stats,
        exposure: attacks,
        finale: final_stats,
        seed,
        outcome: sim.outcome,
        time: sim.time,
        clock: CLOCK - sim.clock,
        cores: sim.cells_in(),
        ore: sim.ore,
        eaten: sim.actors.iter().filter(|a| a.team == Team::Miner && !a.alive).count(),
        out: sim.actors.iter().filter(|a| a.escaped).count(),
        counts,
        hides,
        setup,
        steps: t.elapsed().as_secs_f64() / sim.tick as f64,
    }
}

struct Replay {
    miners: usize,
    mimics: usize,
    rules: Option<String>,
}

impl Replay {
    fn command(&self, seed: u32, tick: u32, slots: &[usize]) -> String {
        let mut command = format!("node tools/replay.mjs {seed} {} {} {tick}", self.miners, self.mimics);
        for slot in slots {
            command.push(' ');
            command.push_str(&slot.to_string());
        }
        if let Some(option) = &self.rules {
            command.push(' ');
            command.push_str(option);
        }
        command
    }
}

#[test]
fn replay_keeps_the_selected_rules_after_the_viewer_slots() {
    for (option, expected) in [
        ("", Awake::PLAYED),
        (" --wake salvage", Awake::PLAYED),
        (" --wake flares,salvage", Awake::FLARES.with_defaults()),
        (" --rules none", Awake(0)),
        (" --rules salvage", Awake::SALVAGE),
        (" --rules tool-wear,flares", Awake(Awake::TOOL_WEAR.0 | Awake::FLARES.0)),
    ] {
        let mut args = format!("1{option} --gas").split_whitespace().map(String::from).collect();
        let (awake, rules) = rules::take(&mut args).unwrap();
        assert_eq!(awake, expected);
        assert_eq!(args, ["1", "--gas"]);
        let replay = Replay { miners: 4, mimics: 3, rules };
        assert_eq!(replay.command(1, 6488, &[2, 6]), format!("node tools/replay.mjs 1 4 3 6488 2 6{option}"));
    }
    for bad in ["--rules", "--rules typo", "--rules none,all", "--wake flares --rules none"] {
        assert!(rules::take(&mut bad.split_whitespace().map(String::from).collect()).is_err());
    }
}

fn main() {
    let mut args = std::env::args().skip(1).collect();
    let (awake, rules) = rules::take(&mut args).unwrap_or_else(|e| {
        eprintln!("{e}");
        std::process::exit(2)
    });
    let mut reports = Reports { awake, ..Reports::default() };
    let mut verbose = false;
    let mut values = Vec::new();
    for arg in args {
        match arg.as_str() {
            "-v" => verbose = true,
            "--pressure" => reports.pressure = true,
            "--exposure" => reports.exposure = true,
            "--finale" => reports.finale = true,
            "--encounters" => reports.encounters = true,
            "--hive" => reports.hive = true,
            "--workshop" => reports.workshop = true,
            "--gas" => reports.gas = true,
            "--works" => reports.works = true,
            "--crew" => reports.crew = true,
            "--pace" => reports.pace = true,
            "--tension" => reports.tension = true,
            "--passing" => reports.passing = true,
            "--pins" => reports.pins = true,
            _ => values.push(arg.parse::<usize>().unwrap_or_else(|_| {
                eprintln!("invalid argument: {arg}");
                std::process::exit(2)
            })),
        }
    }
    reports.encounters |= reports.hive;
    let Reports { encounters, finale, exposure, pressure, hive, workshop, gas, works, crew, pace, tension, passing, pins, .. } = reports;
    if values.len() > 4 {
        eprintln!("expected [matches] [miners] [mimics] [start] [-v] [--wake list | --rules none|list] [--encounters] [--finale] [--exposure] [--pressure] [--hive] [--workshop] [--gas] [--works] [--crew] [--pace] [--tension] [--passing] [--pins]");
        std::process::exit(2);
    }
    let mut params = [40, 4, 2, 0];
    params[..values.len()].copy_from_slice(&values);
    let [n, miners, mimics, start] = params;
    if !(1..=8).contains(&miners) || !(1..=4).contains(&mimics) {
        eprintln!("expected 1 to 8 miners and 1 to 4 mimics");
        std::process::exit(2);
    }
    let max_seed = ((u32::MAX - FIRST_SEED) / SEED_STRIDE) as usize;
    if n == 0 || start.checked_add(n - 1).is_none_or(|last| last > max_seed) {
        eprintln!("match count must be positive and the seed range must end at or below {max_seed}");
        std::process::exit(2);
    }
    // Leave half the machine for whoever is using it.
    let threads = std::thread::available_parallelism().map_or(4, |c| (c.get() / 2).max(1));
    let (next, done) = (AtomicU32::new(0), Mutex::new(vec![]));
    std::thread::scope(|s| {
        for _ in 0..threads {
            s.spawn(|| {
                loop {
                    let seed = next.fetch_add(1, Ordering::Relaxed);
                    if seed >= n as u32 {
                        return;
                    }
                    let t = Instant::now();
                    let seed = seed + start as u32;
                    let m = play(seed, miners, mimics, reports);
                    if t.elapsed().as_secs_f32() > 3.0 {
                        println!("seed {seed} was slow: {:.1}s, setup {:.0} ms, step {:.0} us", t.elapsed().as_secs_f32(), m.setup * 1e3, m.steps * 1e6);
                    }
                    done.lock().unwrap().push(m);
                }
            });
        }
    });
    let mut all = done.into_inner().unwrap();
    all.sort_by_key(|m| m.seed);
    let mut ends = [0; 5];
    let mut counts = BTreeMap::<&str, usize>::new();
    for m in &all {
        ends[m.outcome as usize] += 1;
        for (k, v) in &m.counts {
            *counts.entry(k).or_default() += v;
        }
        if verbose {
            println!("{:3} {:?} at {:.0}s, cores {}, ore {}, eaten {}, out {}", m.seed, m.outcome, m.time, m.cores, m.ore, m.eaten, m.out);
            if workshop { workshop::match_line(&m.workshop); }
            if passing { passing::match_line(&m.passing); }
        }
    }
    let mean = |f: &dyn Fn(&Match) -> f64| all.iter().map(f).sum::<f64>() / n as f64;
    println!("{miners} miners, {mimics} mimics: escaped {}, eaten {}, dark {}, abandoned {}, unfinished {}", ends[1], ends[2], ends[3], ends[4], ends[0]);
    println!(
        "match {:.0}s, clock used {:.0}s, cores {:.1}, ore {:.1}, miners eaten {:.1}, out {:.1}",
        mean(&|m| m.time as f64),
        mean(&|m| m.clock as f64),
        mean(&|m| m.cores as f64),
        mean(&|m| m.ore as f64),
        mean(&|m| m.eaten as f64),
        mean(&|m| m.out as f64)
    );
    println!("setup {:.0} ms, step {:.0} us", mean(&|m| m.setup) * 1e3, mean(&|m| m.steps) * 1e6);
    let line: Vec<String> = counts.iter().map(|(k, v)| format!("{k} {:.1}", *v as f32 / n as f32)).collect();
    println!("{}", line.join(", "));
    if encounters {
        let hides = all.iter().flat_map(|m| &m.hides);
        let total = hides.clone().count();
        let duration = |h: &Hide| h.ticks as f64 * DT as f64;
        let hidden = hides.clone().map(duration).sum::<f64>();
        let moved = hides.clone().filter(|h| h.drift > 0.001).count();
        let worst = hides.clone().map(|h| h.drift).fold(0.0, f32::max);
        let quiet = hides.filter(|h| !h.contact);
        let missed = quiet.clone().count();
        let seconds = quiet.map(duration).sum::<f64>();
        let count = |key: &str| counts.get(key).copied().unwrap_or(0);
        let ambushes = count("Grapple by ambush");
        let bluffs = count("Bluffed");
        println!("hides {total}, without contact {missed} ({seconds:.0} of {hidden:.0} mimic-seconds)");
        println!("disguise drift: {moved} moved over 1 mm, furthest {:.1} mm", worst * 1000.0);
        println!(
            "ambushes {ambushes} of {} opens, bluffs {bluffs} of {} completed disguise scans, teammate saves {}",
            ambushes + count("Loot"),
            bluffs + count("ScanMimic"),
            count("Teammate saves"),
        );
    }
    let replay = Replay { miners, mimics, rules };
    if hive {
        hive::report(&all, &replay);
    }
    if workshop {
        workshop::report(&all, &replay);
    }
    if gas {
        gas::report(&all);
    }
    if works {
        works::report(&all);
    }
    if crew {
        crew::report(&all);
    }
    if tension {
        tension::report(&all);
    }
    if passing {
        passing::report(&all, &replay);
    }
    if pins {
        pins::report(&all, &replay);
    }
    if pace {
        pace::report(&all);
    }
    if exposure {
        let sum = |f: &dyn Fn(&Exposure) -> usize| all.iter().map(|m| f(&m.exposure)).sum::<usize>();
        let mut distances: Vec<_> = all.iter().flat_map(|m| m.exposure.displacement.iter().copied()).collect();
        println!(
            "snare starts hidden {}, exposed frontal {}, exposed rear {}, exposed bright {}",
            sum(&|s| s.hidden), sum(&|s| s.front), sum(&|s| s.rear), sum(&|s| s.bright)
        );
        println!(
            "repels {}, fully recovered {}, median displacement {}, snared within 5s of recovery {}",
            sum(&|s| s.repels), distances.len(), median(&mut distances, "m"), sum(&|s| s.returns)
        );
    }
    if finale {
        report_finales(&all);
    }
    if pressure {
        let longest = all.iter().max_by_key(|m| m.pressure.longest).unwrap();
        let sum = |f: fn(&Pressure) -> usize| all.iter().map(|m| f(&m.pressure)).sum::<usize>();
        let seconds = |f: fn(&Pressure) -> u64| all.iter().map(|m| f(&m.pressure)).sum::<u64>() as f64 * DT as f64;
        println!(
            "face-offs {:.2} pair-seconds, {} spells, {} lasting at least 2s, longest {:.2}s at index {}",
            seconds(|p| p.pair_ticks), sum(|p| p.spells), sum(|p| p.long_spells), longest.pressure.longest as f32 * DT, longest.seed
        );
        println!(
            "work {:.2} miner-seconds, snared during search {}, mining {}, station {}",
            seconds(|p| p.working_ticks), sum(|p| p.interrupted[0]), sum(|p| p.interrupted[1]), sum(|p| p.interrupted[2])
        );
        let p = &longest.pressure;
        if p.longest > 0 {
            let mid = (p.first_tick + p.longest / 2).max(1);
            println!("midpoint: {}", replay.command(longest.seed, mid, &[p.slots.0, p.slots.1]));
        }
        println!(
            "work snare attackers from cover {}, roaming {}, roaming with skitter warning {}",
            sum(|p| p.warning_hidden), sum(|p| p.warning_roaming), sum(|p| p.warning_heard)
        );
        if let Some((seed, (tick, miner, hunter))) = all.iter().find_map(|m| Some((m.seed, m.pressure.warning_replay?))) {
            let before = tick.saturating_sub((0.3 / DT).round() as u32).max(1);
            println!("warning: {}", replay.command(seed, before, &[miner, hunter]));
        }
    }
    if exposure {
        let sum = |f: fn(&Exposure) -> usize| all.iter().map(|m| f(&m.exposure)).sum::<usize>();
        let bright = |i| all.iter().map(|m| m.exposure.bright_rear[i]).sum::<usize>();
        let seconds = |f: fn(&Exposure) -> u64| all.iter().map(|m| f(&m.exposure)).sum::<u64>() as f32 * DT;
        let mut spells: Vec<_> = all.iter().flat_map(|m| m.exposure.spells.iter().copied()).collect();
        let med = median(&mut spells, "s");
        let p90 = if spells.is_empty() {
            "none".to_string()
        } else {
            format!("{:.1}s", spells[(spells.len() * 9).div_ceil(10) - 1])
        };
        println!(
            "bright rear starts {}, preceded by >=1s {}, >=2s {}, bright {:.1} of {:.1} roaming mimic-seconds, mean exposure {:.2}",
            bright(0), bright(1), bright(2), seconds(|s| s.bright_ticks), seconds(|s| s.roaming_ticks),
            all.iter().map(|m| m.exposure.lit).sum::<f64>() / all.iter().map(|m| m.exposure.roaming_ticks).sum::<u64>().max(1) as f64
        );
        println!(
            "repelled spells completed {}, median {}, p90 {}, recovered near visible free miner {}, renewed for 5s or more including censored {}",
            spells.len(), med, p90, sum(|s| s.near_recovery), sum(|s| s.long_spells)
        );
        println!(
            "roaming near called lift {:.1}s, seared {:.1}s, bright from lamps {:.1}s, other bright {:.1}s",
            seconds(|s| s.shaft_ticks), seconds(|s| s.shaft_seared), seconds(|s| s.shaft_lamps), seconds(|s| s.shaft_flares)
        );
        let longest = all.iter().max_by_key(|m| m.exposure.longest_linger).unwrap();
        let exposure = &longest.exposure;
        println!(
            "seared in reach {:.1}s, spells >=2s {}, longest {:.2}s",
            seconds(|s| s.seared_close), sum(|s| s.lingering), exposure.longest_linger as f32 * DT
        );
        if let Some((tick, miner, hunter)) = exposure.linger_replay {
            println!("seared: {}", replay.command(longest.seed, tick, &[miner, hunter]));
        }
        let repeated = all.iter().max_by_key(|m| m.exposure.longest_chain).unwrap();
        println!(
            "repeat burns {}, longest chain {}, sprayed while seared {}",
            sum(|s| s.repeat_burns), repeated.exposure.longest_chain, sum(|s| s.sprayed_hot)
        );
        if let Some((tick, hunter)) = repeated.exposure.chain_replay {
            println!("repeat: {}", replay.command(repeated.seed, tick, &[hunter]));
        }
        let worst = all.iter().max_by_key(|m| m.exposure.longest_burn).unwrap();
        println!(
            "seared {:.1}s, burns over 8s {}, longest {:.2}s",
            seconds(|s| s.seared_ticks), sum(|s| s.burns_over_eight), worst.exposure.longest_burn as f32 * DT
        );
        if let Some((tick, hunter)) = worst.exposure.burn_replay {
            println!("burn: {}", replay.command(worst.seed, tick, &[hunter]));
        }
        let mut recoil: Vec<_> = all.iter().flat_map(|m| m.exposure.recoil.iter().copied()).collect();
        println!(
            "recoils {}, median {}, under half a metre {}, still within grab range of a free miner {}",
            recoil.len(), median(&mut recoil, "m"), recoil.iter().filter(|&&d| d < 0.5).count(), sum(|s| s.close_after_hit)
        );
        if let Some((seed, (tick, by, hunter))) = all.iter().find_map(|m| m.exposure.blocked_hit.map(|hit| (m.seed, hit))) {
            println!("short recoil: {}", replay.command(seed, tick, &[by, hunter]));
        }
        println!(
            "mist hits {}, renewed coating {}, caught fully set {}",
            sum(|s| s.mist_hits), sum(|s| s.refreshed), sum(|s| s.flushed)
        );
        if let Some((seed, (tick, by, hunter))) = all.iter().find_map(|m| m.exposure.mist_replay.map(|hit| (m.seed, hit))) {
            println!("in the cloud: {}", replay.command(seed, tick, &[by, hunter]));
        }
        let worst = all.iter().max_by_key(|m| m.exposure.most_crossings).unwrap();
        if let Some((tick, hunter)) = worst.exposure.mist_chain {
            println!(
                "spells with repeated mist hits {}, most {}, end: {}",
                sum(|s| s.returns_to_mist), worst.exposure.most_crossings, replay.command(worst.seed, tick, &[hunter])
            );
        }
    }
    if pressure {
        for (j, name) in ["search", "mining", "other activity"].iter().enumerate() {
            let sum = |f: fn(&Pressure) -> [usize; 3]| all.iter().map(|m| f(&m.pressure)[j]).sum::<usize>();
            println!(
                "snared with spray during {name} {}, sprayed free {}, tightened {}",
                sum(|p| p.charged), sum(|p| p.sprayed_free), sum(|p| p.tightened)
            );
        }
    }
}

fn median(values: &mut [f32], unit: &str) -> String {
    values.sort_by(f32::total_cmp);
    if values.is_empty() {
        "none".to_string()
    } else {
        let lo = values[(values.len() - 1) / 2];
        let hi = values[values.len() / 2];
        format!("{:.1}{unit}", (lo + hi) / 2.0)
    }
}

fn report_finales(all: &[Match]) {
    let calls: Vec<_> = all.iter().filter_map(|m| m.finale.as_ref()).collect();
    let sum = |f: &dyn Fn(&Finale) -> usize| calls.iter().map(|c| f(c)).sum::<usize>();
    let mut delays: Vec<_> = calls.iter().filter_map(|c| c.near).collect();
    // Miners cannot spawn after the call. Include a meal on the call tick itself.
    println!(
        "finale calls {}, arrivals {}, alive at call {}, escaped {}, alive left behind {}, eaten after call {}",
        calls.len(),
        sum(&|c| c.arrived as usize),
        sum(&|c| c.escaped + c.left + c.meals),
        sum(&|c| c.escaped),
        sum(&|c| c.left),
        sum(&|c| c.meals)
    );
    println!(
        "departures with multiple riders {}, with overlap {}, overlapping pairs {}",
        sum(&|c| (c.escaped >= 2) as usize),
        sum(&|c| (c.overlaps > 0) as usize),
        sum(&|c| c.overlaps)
    );
    println!(
        "calls without snare or ambush {}, with teammate save {}, with mimic within 10 of lift {} (median first delay {})",
        sum(&|c| (c.snares == 0 && c.ambushes == 0) as usize),
        sum(&|c| (c.saves > 0) as usize),
        delays.len(),
        median(&mut delays, "s")
    );
    println!(
        "after call snares {}, grapples {}, meals {}, sprays {}, flares {}, saves {}",
        sum(&|c| c.snares), sum(&|c| c.grapples), sum(&|c| c.meals), sum(&|c| c.sprays), sum(&|c| c.flares), sum(&|c| c.saves)
    );
}
