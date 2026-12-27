use super::Match;
use mimic_core::map::Station;
use mimic_core::math::V2;
use mimic_core::sim::{DT, Event, Focus, Grip, Held, Job, Lift, Sim, What, btn};

#[derive(Default)]
pub struct Crew {
    enabled: u64,
    stutter: u64,
    switches: u64,
    rapid: u64,
    idle: Bouts,
    stationary: Bouts,
    missed_tap: Bouts,
    retakes: u64,
    repeated: u64,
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

#[derive(Default)]
struct Miner {
    lamp: bool,
    last_switch: Option<u32>,
    idle: Option<Bout>,
    stationary: Option<Bout>,
    missed_tap: Option<Bout>,
    last_take: Option<u32>,
    returned: bool,
    consecutive: usize,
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
                lamp: a.lamp, ..Miner::default()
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
            let holding = eligible && actor.before & btn::USE != 0
                && matches!(actor.focus, Focus::Station(s) if actor.brain.goal_station() == Some(s))
                && sim.offer(slot, actor.focus).is_some_and(Job::at_once);
            self.stats.missed_tap.sample(&mut state.missed_tap, holding, actor.pos, sim.tick, slot);
        }
    }

    pub fn observe(&mut self, sim: &Sim, e: &Event) {
        let slot = e.a as usize;
        match e.what {
            What::KitReturned => self.miners[slot].returned = true,
            What::KitTaken if matches!(sim.actors[slot].focus, Focus::Station(s) if sim.map.stations[s].what == Station::KitBench) => {
                let state = &mut self.miners[slot];
                let again = state.returned && state.last_take.is_some_and(|t| sim.tick - t <= 300);
                state.consecutive = if again { state.consecutive + 1 } else { 1 };
                self.stats.retakes += u64::from(again);
                self.stats.repeated += u64::from(state.consecutive == 3);
                state.last_take = Some(sim.tick);
                state.returned = false;
            }
            _ => {}
        }
    }

    pub fn finish(mut self) -> Crew {
        for (slot, miner) in self.miners.iter_mut().enumerate() {
            self.stats.idle.end(miner.idle.take(), slot);
            self.stats.stationary.end(miner.stationary.take(), slot);
            self.stats.missed_tap.end(miner.missed_tap.take(), slot);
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
                            ("stationary", |c: &Crew| &c.stationary),
                            ("missed tap", |c: &Crew| &c.missed_tap)] {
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
    println!("crew rapid kit retakes {}, runs of three or more {}", sum(|c| c.retakes), sum(|c| c.repeated));
}
