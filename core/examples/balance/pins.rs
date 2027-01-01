//! Whole-shift observations of wall shoves and their outcomes.
use super::{Match, Replay};
use mimic_core::sim::{DT, Event, PounceLight, Sim, What};
use mimic_core::tuning::{LAMP_LOW, SHOVE_RECOVERY, WALL_WINDOW};

#[derive(Clone, Copy, Default)]
struct Context {
    fuel: f32,
    loads: i32,
    nearby: bool,
}

impl Context {
    fn groups(self) -> [bool; 4] {
        [self.nearby, self.fuel < LAMP_LOW, self.fuel <= 0.0, self.loads > 0]
    }
}

struct Shove {
    hunter: usize,
    tick: u32,
    wall: Option<u32>,
    interrupted: bool,
    context: Context,
}

#[derive(Default)]
pub struct Pins {
    // Columns are shoves, pins, and dazzled attempts. Rows are impact light.
    light: [[usize; 3]; 4],
    walls: usize,
    same: usize,
    teammate: usize,
    followup_light: [usize; 2],
    // Wall opportunities ending by movement, expiry, interruption, another grab, or other.
    ends: [usize; 5],
    censored: usize,
    rescued: usize,
    self_freed: usize,
    eaten: usize,
    unresolved: usize,
    // At the first shove, before the crew reacts or drops a load.
    context: [[usize; 3]; 4],
    // Wall hit, second strike, miner and hunter for the two cameras.
    replay: Option<(u32, u32, usize, usize)>,
}

pub struct Sample {
    out: Pins,
    miners: usize,
    before: Vec<Context>,
    shoves: Vec<Option<Shove>>,
    pinned: Vec<bool>,
}

fn light_index(light: PounceLight) -> usize {
    match light {
        PounceLight::Dark => 0,
        PounceLight::Shade => 1,
        PounceLight::Bright => 2,
        PounceLight::Headlamp => 3,
    }
}

impl Sample {
    pub fn new(miners: usize) -> Self {
        Self {
            out: Pins::default(),
            miners,
            before: vec![Context::default(); miners],
            shoves: (0..miners).map(|_| None).collect(),
            pinned: vec![false; miners],
        }
    }

    pub fn before(&mut self, sim: &Sim) {
        for i in 0..self.miners {
            let a = &sim.actors[i];
            self.before[i] = Context {
                fuel: a.fuel,
                loads: a.loads(),
                nearby: sim.actors[..self.miners]
                    .iter()
                    .enumerate()
                    .any(|(j, other)| i != j && other.alive && !other.escaped && a.pos.dist(other.pos) <= 5.0),
            };
        }
    }

    pub fn observe(&mut self, sim: &Sim, e: &Event) {
        let v = e.a as usize;
        let h = e.b as usize;
        if matches!(e.what, What::Shoved | What::WallPin | What::Dazzled) && h < sim.actors.len() {
            let column = match e.what {
                What::Shoved => 0,
                What::WallPin => 1,
                _ => 2,
            };
            self.out.light[light_index(sim.pounce_light(h))][column] += 1;
        }
        match e.what {
            What::Shoved if v < self.miners => {
                if self.shoves[v].take().is_some_and(|s| s.wall.is_some()) {
                    self.out.ends[4] += 1;
                }
                let context = self.before[v];
                for (i, yes) in context.groups().into_iter().enumerate() {
                    self.out.context[i][0] += yes as usize;
                }
                self.shoves[v] = Some(Shove { hunter: h, tick: sim.tick, wall: None, interrupted: false, context });
            }
            What::WallHit if v < self.miners => {
                self.out.walls += 1;
                if let Some(shove) = &mut self.shoves[v] {
                    shove.wall = Some(sim.tick);
                    for (i, yes) in shove.context.groups().into_iter().enumerate() {
                        self.out.context[i][1] += yes as usize;
                    }
                }
            }
            What::WallPin if v < self.miners => {
                if let Some(shove) = self.shoves[v].take() {
                    if let Some(hit) = shove.wall {
                        self.out.replay.get_or_insert((hit, sim.tick, v, h));
                    }
                    if h == shove.hunter {
                        self.out.same += 1;
                    } else {
                        self.out.teammate += 1;
                    }
                    for (i, yes) in shove.context.groups().into_iter().enumerate() {
                        self.out.context[i][2] += yes as usize;
                    }
                }
                self.pinned[v] = true;
            }
            What::Dazzled if v < self.miners => {
                if let Some(shove) = &mut self.shoves[v] {
                    shove.interrupted = true;
                    if shove.wall.is_some() {
                        self.out.followup_light[(h != shove.hunter) as usize] += 1;
                    }
                }
            }
            What::Repelled | What::Misted => {
                for shove in self.shoves.iter_mut().flatten() {
                    if shove.hunter == v {
                        shove.interrupted = true;
                    }
                }
            }
            What::Snare | What::Grapple if v < self.miners => {
                if self.shoves[v].take().is_some_and(|s| s.wall.is_some()) {
                    self.out.ends[3] += 1;
                }
            }
            What::Freed if v < self.miners && self.pinned[v] => {
                if v == h {
                    self.out.self_freed += 1;
                } else {
                    self.out.rescued += 1;
                }
                self.pinned[v] = false;
            }
            What::Eaten if v < self.miners && self.pinned[v] => {
                self.out.eaten += 1;
                self.pinned[v] = false;
            }
            _ => {}
        }
    }

    pub fn after(&mut self, sim: &Sim) {
        for v in 0..self.miners {
            let Some(shove) = &self.shoves[v] else { continue };
            let age = (sim.tick - shove.tick) as f32 * DT;
            if let Some(hit) = shove.wall {
                if sim.wall_time(v) <= 0.0 {
                    let end = if shove.interrupted {
                        2
                    } else if (sim.tick - hit) as f32 * DT >= WALL_WINDOW {
                        1
                    } else if sim.actors[v].free_miner() {
                        0
                    } else {
                        4
                    };
                    self.out.ends[end] += 1;
                    self.shoves[v] = None;
                }
            } else if age > SHOVE_RECOVERY {
                self.shoves[v] = None;
            }
        }
    }

    pub fn finish(mut self) -> Pins {
        self.out.censored = self.shoves.iter().flatten().filter(|s| s.wall.is_some()).count();
        self.out.unresolved = self.pinned.iter().filter(|&&p| p).count();
        self.out
    }
}

pub fn report(all: &[Match], replay: &Replay) {
    let sum = |f: fn(&Pins) -> usize| all.iter().map(|m| f(&m.pins)).sum::<usize>();
    println!("wall pins across {} shifts", all.len());
    println!("  impact light: shoves / pins / dazzled attempts");
    for (i, name) in ["dark", "shade", "bright room", "headlamp"].iter().enumerate() {
        let n = |j| all.iter().map(|m| m.pins.light[i][j]).sum::<usize>();
        println!("  {name}: {} / {} / {}", n(0), n(1), n(2));
    }
    println!("  wall hits {}, pins by original hunter {}, teammate {}", sum(|p| p.walls), sum(|p| p.same), sum(|p| p.teammate));
    let end = |i| all.iter().map(|m| m.pins.ends[i]).sum::<usize>();
    println!("  dazzled follow-ups by original hunter {}, teammate {}", sum(|p| p.followup_light[0]), sum(|p| p.followup_light[1]));
    println!(
        "  wall opportunities ending: moved {}, window expired {}, spray or light observed {}, other grab {}, other {}, still open at shift end {}",
        end(0),
        end(1),
        end(2),
        end(3),
        end(4),
        sum(|p| p.censored)
    );
    println!(
        "  pinned miners freed by teammate {}, self or environmental release {}, eaten {}, unresolved at shift end {}",
        sum(|p| p.rescued),
        sum(|p| p.self_freed),
        sum(|p| p.eaten),
        sum(|p| p.unresolved)
    );
    println!("  first-shove context, shoves / wall hits / resulting pins");
    for (i, name) in ["crew within 5m", "low fuel", "empty tank", "carrying"].iter().enumerate() {
        let n = |j| all.iter().map(|m| m.pins.context[i][j]).sum::<usize>();
        println!("  {name}: {} / {} / {}", n(0), n(1), n(2));
    }
    if let Some((seed, (hit, pin, miner, hunter))) = all.iter().find_map(|m| m.pins.replay.map(|r| (m.seed, r))) {
        println!("at the thud: {}", replay.command(seed, hit, &[miner, hunter]));
        println!("second pounce: {}", replay.command(seed, pin, &[miner, hunter]));
    }
}
