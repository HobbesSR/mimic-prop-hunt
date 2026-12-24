//! Gas follows distance through connected floor. A source pays for its
//! distance map once. Growth and dissipation move a front over that map.
use crate::map::*;
use crate::math::*;
use crate::sim::*;
use crate::tuning::*;
use crate::workshop::Kit;
use std::cmp::Reverse;
use std::collections::BinaryHeap;

pub const ROCK: u16 = u16::MAX;

/// Decimetres along the floor. A diagonal cannot slip between two walls.
/// The client calls this same routine once for each new source it draws.
pub fn distances(map: &Map, origin: V2) -> Vec<u16> {
    let start = Map::tile(origin);
    let mut field = vec![ROCK; TX * TZ];
    if !origin.x.is_finite() || !origin.z.is_finite() || map.sd(origin) < 0.0 {
        return field;
    }
    // The colour and sector grids extend into the walls. Sample the
    // collision field instead, including pillars in the middle of a room.
    let open = |i: usize| {
        let point = v2((i % TX) as f32 + 0.5, (i / TX) as f32 + 0.5) * TILE;
        map.sd(point) > 0.0
    };
    let mut edge = BinaryHeap::new();
    field[start] = 0;
    edge.push(Reverse((0, start)));
    while let Some(Reverse((d, i))) = edge.pop() {
        if d != field[i] || i < TX || i >= TX * (TZ - 1) || i % TX == 0 || i % TX == TX - 1 {
            continue;
        }
        let mut visit = |j, cost| {
            let next = d + cost;
            if next < field[j] && next as f32 * 0.1 <= CLOUD_REACH && open(j) {
                field[j] = next;
                edge.push(Reverse((next, j)));
            }
        };
        for x in [i - 1, i + 1] {
            visit(x, 5);
            for z in [i - TX, i + TX] {
                if open(x) && open(z) {
                    visit(x + z - i, 7);
                }
            }
        }
        visit(i - TX, 5);
        visit(i + TX, 5);
    }
    field
}

pub struct Cloud {
    pub pos: V2,
    pub level: f32,
    field: Vec<u16>,
}

impl Cloud {
    fn new(pos: V2) -> Self {
        Self { pos, level: 0.0, field: vec![] }
    }

    fn spread(&mut self, map: &Map, to: f32, fill: f32) {
        if self.level == to { return; }
        if self.field.is_empty() {
            self.field = distances(map, self.pos);
        }
        self.level += clamp(to - self.level, -DT / CLOUD_CLEAR, DT / fill);
    }

    pub fn at(&self, tile: usize) -> f32 {
        if self.level <= 0.0 { return 0.0; }
        let d = self.field[tile] as f32 * 0.1;
        let radius = self.level * CLOUD_REACH;
        self.level * (1.0 - smoothstep(radius * 0.35, radius, d))
    }
}

pub struct Pipe {
    pub station: usize,
    pub burst_at: f32,
    pub leaking: bool,
    pub sealed: bool,
    pub gas: Cloud,
}

pub struct Spore {
    pub owner: usize,
    pub stage: usize,
    pub age: f32,
    pub gas: Cloud,
}

/// Extra reserve spent in the last step, in seconds of charge per second.
/// The balance tool samples the same rates that drive the grid.
#[derive(Default)]
pub struct Drain {
    pub pipes: f32,
    pub ore: f32,
    pub spores: f32,
    pub fault: f32,
}

impl Drain {
    pub fn total(&self) -> f32 {
        1.0 + self.pipes + self.ore + self.spores + self.fault
    }
}

pub struct Gas {
    pub pipes: Vec<Pipe>,
    pub seams: Vec<Cloud>,
    pub spores: Vec<Spore>,
    pub rust: [f32; SECTORS],
    pub drain: Drain,
    /// Once the grid fails, the car drops on the emergency brake.
    pub descent: Option<f32>,
}

impl Gas {
    pub fn new(seed: u32, map: &Map) -> Self {
        let mut rooms = [PROCESSING, REFINERY, MAINTENANCE, QUARTERS];
        Rng::new(seed ^ 0x65a7_2ce1).shuffle(&mut rooms);
        let mut burst = [0.0; SECTORS];
        for (j, sector) in rooms.into_iter().chain([BASE]).enumerate() {
            burst[sector] = (j + 1) as f32 * PIPE_INTERVAL;
        }
        let pipes = map.stations.iter().enumerate().filter(|(_, s)| s.what == Station::Valve).map(|(station, s)| {
            let forward = v2(s.yaw.sin(), s.yaw.cos());
            let outlet = s.pos + forward * 0.23 - forward.perp() * 0.255;
            Pipe { station, burst_at: burst[s.sector], leaking: false, sealed: false, gas: Cloud::new(outlet) }
        }).collect::<Vec<_>>();
        debug_assert_eq!(pipes.len(), SECTORS);
        let seams = map.veins.iter().map(|v| Cloud::new(v.pos)).collect();
        Self { pipes, seams, spores: vec![], rust: [0.0; SECTORS], drain: Drain::default(), descent: None }
    }

    pub fn seized(&self, s: usize) -> bool {
        self.rust[s] >= SEIZED_AT
    }

    pub fn clouds(&self) -> impl Iterator<Item = &Cloud> {
        self.pipes.iter().map(|p| &p.gas).chain(&self.seams).chain(self.spores.iter().map(|s| &s.gas))
    }

    /// Adjacent hunters can cover more ground but cannot multiply the
    /// damage to one tool by planting on top of each other.
    pub fn at(&self, pos: V2) -> f32 {
        let tile = Map::tile(pos);
        self.clouds().map(|c| c.at(tile)).fold(0.0, f32::max)
    }

    /// A coarse optical path at eye height. The thinner low-lying gas
    /// leaves the upper half of a corridor clear.
    pub fn clear_sight(&self, from: V2, to: V2) -> bool {
        let distance = from.dist(to);
        if distance <= GAS_SIGHT { return true; }
        let ray = (to - from) * 0.125;
        let mut density = 0.0;
        for i in 0..8 {
            let p = from + ray * (i as f32 + 0.5);
            let amount = self.at(p);
            density += amount * smoothstep(0.4, 0.8, amount);
        }
        density * distance < GAS_SIGHT * 8.0
    }

    pub fn mine(&mut self, map: &Map, vein: usize, pieces: i32) {
        let cloud = &mut self.seams[vein];
        if cloud.field.is_empty() { cloud.field = distances(map, cloud.pos); }
        cloud.level = (cloud.level + ORE_PUFF * pieces as f32).min(1.0);
    }
}

impl Sim {
    /// The aim is private. The growth has no public link back to its
    /// parent, even when the parent stays set and keeps calling.
    pub fn plant_site(&self, i: usize) -> Option<V2> {
        let a = &self.actors[i];
        if a.team != Team::Mimic || !a.alive || a.incubation < 1.0 || a.grip != Grip::Open
            || a.seized() || a.job != Job::None || self.latch_progress(i).is_some()
            || self.lift != Lift::Waiting || self.clock <= 0.0 {
            return None;
        }
        let dir = V2::facing(a.yaw);
        // Look down to bring the landing point closer. A wall or box
        // shortens the cast until the player can see the patch of floor.
        let aim = EYE / (-a.pitch.tan()).max(0.1);
        let reach = (self.map.cast(a.pos, dir, SPORE_THROW + 0.5) - 0.5).min(aim.max(1.8));
        for offset in [0.0, 0.7, 1.4, 2.1, 2.8] {
            let d = reach - offset;
            if d < 1.7 { break; }
            let pos = a.pos + dir * d;
            if !self.nav.is_free(pos) || self.map.sd(pos) < 0.48 || !self.map.sees_floor(a.pos, EYE, pos)
                || pos.dist(LIFT) < LIFT_HALF + 1.8 || self.map.stations.iter().any(|s| s.pos.dist(pos) < 1.4)
                || self.gas.spores.iter().any(|s| s.stage > 0 && s.gas.pos.dist(pos) < SPORE_GAP) {
                continue;
            }
            return Some(pos);
        }
        None
    }

    pub(crate) fn plant(&mut self, i: usize) {
        let Some(pos) = self.plant_site(i) else { return };
        self.actors[i].incubation = 0.0;
        for spore in &mut self.gas.spores {
            if spore.owner == i { spore.stage = 0; }
        }
        self.gas.spores.push(Spore { owner: i, stage: 1, age: 0.0, gas: Cloud::new(pos) });
        self.emit(What::Planted, To::All, 0.0, 0.0, pos);
    }

    pub(crate) fn spore_in_reach(&self, miner: &Actor, s: &Spore) -> bool {
        let pos = s.gas.pos;
        s.stage > 0 && spray_reaches(&self.map, miner.pos, V2::facing(miner.yaw), pos)
            && self.map.sees_floor(miner.pos, miner.eye(), pos)
    }

    pub(crate) fn spray_spores(&mut self, by: usize) {
        for j in 0..self.gas.spores.len() {
            if self.spore_in_reach(&self.actors[by], &self.gas.spores[j]) {
                let s = &mut self.gas.spores[j];
                s.stage -= 1;
                s.age = -SPORE_REST;
                let (stage, pos) = (s.stage, s.gas.pos);
                self.emit(What::SporeHit, To::All, by as f32, stage as f32, pos);
            }
        }
    }

    pub(crate) fn seal(&mut self, i: usize, station: usize) {
        let valve = &self.map.stations[station];
        let pipe = &mut self.gas.pipes[valve.sector];
        pipe.sealed = true;
        pipe.leaking = false;
        // Bleeding a live line into the can buys the same overfill as a
        // spare from a crate. Enough to clear even a mature root alone.
        if self.clock > 0.0 {
            self.actors[i].charges = (self.actors[i].charges + 1).min(self.tune().charges + 1);
        }
        self.emit(What::Sealed, To::All, i as f32, valve.sector as f32, valve.pos);
    }

    /// First the survey breach, then the return lines. The backing
    /// circuit keeps failing even when nobody goes to the working face.
    pub(crate) fn step_gas(&mut self) {
        let live = self.clock > 0.0 && self.lift == Lift::Waiting;
        let mut drain = Drain::default();
        for s in 0..SECTORS {
            let pipe = &mut self.gas.pipes[s];
            if live && !pipe.sealed && !pipe.leaking && self.time >= pipe.burst_at {
                pipe.leaking = true;
                let at = pipe.gas.pos;
                self.emit(What::Rupture, To::All, s as f32, 0.0, at);
            }
            let pipe = &mut self.gas.pipes[s];
            pipe.gas.spread(&self.map, if pipe.leaking { 1.0 } else { 0.0 }, PIPE_FILL);
            drain.pipes += PIPE_DRAIN * pipe.gas.level;
        }
        for cloud in &mut self.gas.seams {
            cloud.level = (cloud.level - DT / ORE_CLEAR).max(0.0);
            drain.ore += ORE_DRAIN * cloud.level;
        }
        let mut bloom = [0.0_f32; SECTORS];
        for j in 0..self.gas.spores.len() {
            let s = &mut self.gas.spores[j];
            let was = s.stage;
            if s.stage > 0 && s.stage + 1 < SPORE_LEVEL.len() {
                s.age += DT;
                if s.age >= SPORE_GROW {
                    s.age = 0.0;
                    s.stage += 1;
                }
            }
            s.gas.spread(&self.map, SPORE_LEVEL[s.stage], CLOUD_CLEAR);
            let sector = self.map.sector_at(s.gas.pos);
            bloom[sector] = bloom[sector].max(s.gas.level);
            if s.stage != was {
                let (stage, pos) = (s.stage, s.gas.pos);
                self.emit(What::Bloom, To::All, 0.0, stage as f32, pos);
            }
        }
        self.gas.spores.retain(|s| s.stage > 0 || s.gas.level > 0.0);
        drain.spores = SPORE_DRAIN * bloom.iter().sum::<f32>();
        if self.fault.is_some() { drain.fault = FAULT_DRAIN; }
        self.gas.drain = drain;

        // Contacts, lamp circuits and exposed tools share the exact
        // footprint rendered on the floor. Suits keep the crew safe.
        if self.tick % 6 == 0 {
            let mut dose = [0.0_f32; SECTORS];
            for st in &self.map.stations {
                dose[st.sector] = dose[st.sector].max(self.gas.at(st.pos));
            }
            for (s, rust) in self.gas.rust.iter_mut().enumerate() {
                let delta = if dose[s] > 0.0 { dose[s] / CORRODE } else { -1.0 / VENTILATE };
                *rust = clamp(*rust + delta * DT * 6.0, 0.0, 1.0);
            }
            for i in 0..self.actors.len() {
                let a = &mut self.actors[i];
                if a.team != Team::Miner || !a.alive || a.escaped || a.kit == Kit::None { continue; }
                a.wear += self.gas.at(a.pos) * (DT * 6.0 / KIT_LIFE);
                if a.wear >= 1.0 {
                    let kit = std::mem::take(&mut a.kit);
                    a.wear = 0.0;
                    let at = a.pos;
                    self.shop.recover(kit);
                    self.emit(What::KitLost, To::All, i as f32, kit as u8 as f32, at);
                }
            }
        }
    }
}

/// One squeeze, one cone. Lingering mist can drive a hunter back but
/// cannot spend the same charge on several stages of a spore.
pub(crate) fn spray_reaches(map: &Map, from: V2, dir: V2, pos: V2) -> bool {
    let delta = pos - from;
    let d = delta.len();
    d < SPRAY_RANGE && (d < SPRAY_SPLASH || delta.norm().dot(dir) > SPRAY_CONE)
        && map.cast(from, delta.norm(), d) >= d - 0.1
}
