use super::Match;
use mimic_core::math::V2;
use mimic_core::sim::{DT, Grip, Held, Job, Lift, Sim};

#[derive(Default)]
pub struct Crew {
    enabled: u64,
    stutter: u64,
    switches: u64,
    rapid: u64,
    idle: Bouts,
    stationary: Bouts,
}

#[derive(Default)]
struct Bouts {
    count: u64,
    ticks: u64,
    worst: Option<(u32, u32, usize)>, // duration, starting tick, slot
}

#[derive(Clone, Copy)]
struct Bout {
    anchor: V2,
    start: u32,
    ticks: u32,
}

impl Bouts {
    fn end(&mut self, bout: Option<Bout>, slot: usize) {
        if let Some(bout) = bout && bout.ticks >= 600 {
            self.count += 1;
            self.ticks += u64::from(bout.ticks);
            if self.worst.is_none_or(|worst| bout.ticks > worst.0) {
                self.worst = Some((bout.ticks, bout.start, slot));
            }
        }
    }

    fn sample(&mut self, bout: &mut Option<Bout>, eligible: bool, pos: V2, tick: u32, slot: usize) {
        if !eligible || bout.is_some_and(|b| b.anchor.dist(pos) > 0.65) {
            self.end(bout.take(), slot);
        }
        if eligible {
            let current = bout.get_or_insert(Bout { anchor: pos, start: tick, ticks: 0 });
            current.ticks += 1;
        }
    }
}

struct Miner {
    lamp: bool,
    last_switch: Option<u32>,
    idle: Option<Bout>,
    stationary: Option<Bout>,
}

pub struct Sample {
    stats: Crew,
    miners: Vec<Miner>,
}

impl Sample {
    pub fn new(sim: &Sim, miners: usize) -> Self {
        Self {
            stats: Crew::default(),
            miners: sim.actors.iter().take(miners).map(|a| Miner {
                lamp: a.lamp, last_switch: None, idle: None, stationary: None,
            }).collect(),
        }
    }

    pub fn after(&mut self, sim: &Sim) {
        for (slot, state) in self.miners.iter_mut().enumerate() {
            let actor = &sim.actors[slot];
            let active = actor.alive && !actor.escaped;
            if active {
                self.stats.enabled += u64::from(actor.lamp);
                self.stats.stutter += u64::from(actor.lamp && !sim.shining(actor));
                if actor.lamp != state.lamp {
                    self.stats.switches += 1;
                    self.stats.rapid += u64::from(state.last_switch.is_some_and(|tick| sim.tick - tick < 60));
                    state.last_switch = Some(sim.tick);
                }
                state.lamp = actor.lamp;
            }
            let eligible = active && actor.held == Held::No && actor.grip == Grip::Open
                && sim.lift == Lift::Waiting && actor.stagger <= 0.0 && actor.job == Job::None;
            self.stats.stationary.sample(&mut state.stationary, eligible, actor.pos, sim.tick, slot);
            self.stats.idle.sample(&mut state.idle, eligible && actor.brain.idle(), actor.pos, sim.tick, slot);
        }
    }

    pub fn finish(mut self) -> Crew {
        for (slot, miner) in self.miners.iter_mut().enumerate() {
            self.stats.idle.end(miner.idle.take(), slot);
            self.stats.stationary.end(miner.stationary.take(), slot);
        }
        self.stats
    }
}

pub fn report(all: &[Match]) {
    let sum = |f: fn(&Crew) -> u64| all.iter().map(|m| f(&m.crew)).sum::<u64>();
    println!("crew lamps enabled {:.1}s, switches {}, rapid switches {}, stutter dark {:.1}s",
        sum(|c| c.enabled) as f64 * DT as f64, sum(|c| c.switches), sum(|c| c.rapid),
        sum(|c| c.stutter) as f64 * DT as f64);
    for (label, select) in [("idle", (|c: &Crew| &c.idle) as fn(&Crew) -> &Bouts),
                            ("stationary", |c: &Crew| &c.stationary)] {
        let count: u64 = all.iter().map(|m| select(&m.crew).count).sum();
        let ticks: u64 = all.iter().map(|m| select(&m.crew).ticks).sum();
        let worst = all.iter().filter_map(|m| select(&m.crew).worst.map(|b| (m.seed, b)))
            .max_by_key(|(_, b)| b.0);
        print!("crew {label} bouts {count}, duration {:.1}s", ticks as f64 * DT as f64);
        if let Some((index, (duration, tick, slot))) = worst {
            print!(", longest {:.1}s at index {index} slot {slot} tick {tick}", duration as f64 * DT as f64);
        }
        println!();
    }
}
