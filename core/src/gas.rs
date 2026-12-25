//! Two clouds that work the same way: caustic gas from the hive's spores, and spray pouring out
//! of a burst pipe. Each follows distance through connected floor. A source pays for its
//! distance map once. Growth and dissipation move a front over that map.
//!
//! The spray line is here too: the pump, a tap in each region and the tank by the lift.
use crate::dormant::Awake;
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
        if d != field[i] || !(TX..TX * (TZ - 1)).contains(&i) || i % TX == 0 || i % TX == TX - 1 {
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

    /// Hang at this strength from now on, for scenes.
    pub fn hang(&mut self, map: &Map, level: f32) {
        if level > 0.0 && self.field.is_empty() {
            self.field = distances(map, self.pos);
        }
        self.level = level.clamp(0.0, 1.0);
    }

    pub fn at(&self, tile: usize) -> f32 {
        if self.level <= 0.0 { return 0.0; }
        let d = self.field[tile] as f32 * 0.1;
        let radius = self.level * CLOUD_REACH;
        self.level * (1.0 - smoothstep(radius * 0.35, radius, d))
    }
}

/// One region's length of the spray line, with a valve and a tap on it. `Sim::works` knows
/// whether it is whole. Once burst it leaks until somebody shuts the valve.
pub struct Pipe {
    pub station: usize,
    pub leaking: bool,
    /// A fitted collar. Gas cannot wear this pipe again.
    pub collar: bool,
    /// Sprays waiting in the tap here, or in the Shaft's tank.
    pub tap: f32,
    pub holds: f32,
    /// The crew's spray, hanging where the pipe let go.
    pub cloud: Cloud,
}

pub struct Spore {
    /// Its own number for as long as the match lasts, so that work on it survives the others dying.
    pub id: usize,
    pub owner: usize,
    pub stage: usize,
    pub age: f32,
    pub gas: Cloud,
    /// Somebody in the crew has seen it, and said where.
    pub seen: bool,
}

/// Extra reserve spent in the last step, in seconds of charge per second.
/// The balance tool samples the same rates that drive the grid.
#[derive(Default)]
pub struct Drain {
    pub spores: f32,
}

impl Drain {
    pub fn total(&self) -> f32 {
        1.0 + self.spores
    }
}

pub struct Gas {
    /// By region.
    pub pipes: Vec<Pipe>,
    /// The regions in the order the pump fills them, ending at the Shaft.
    pub line: [usize; SECTORS],
    pub spores: Vec<Spore>,
    pub drain: Drain,
    planted: usize,
}

impl Gas {
    pub fn new(map: &Map, crew: usize) -> Self {
        let pipes = (0..SECTORS).map(|sector| {
            let station = map.stations.iter().position(|s| s.what == Station::Valve && s.sector == sector).unwrap();
            let s = &map.stations[station];
            let forward = v2(s.yaw.sin(), s.yaw.cos());
            let outlet = s.pos + forward * 0.23 - forward.perp() * 0.255;
            let (tap, holds) = if sector == BASE { (crew as f32 * SPRAY_STOCK, crew as f32 * TANK_PER_MINER) } else { (0.0, TAP_HOLD) };
            Pipe { station, leaking: false, collar: false, tap, holds, cloud: Cloud::new(outlet) }
        }).collect();
        Self { pipes, line: map.line(), spores: vec![], drain: Drain::default(), planted: 0 }
    }

    /// Set a full-grown root down with its gas already out, for scenes and tests.
    pub fn sprout(&mut self, map: &Map, owner: usize, pos: V2) {
        let stage = SPORE_LEVEL.len() - 1;
        self.root(owner, stage, Cloud { pos, level: SPORE_LEVEL[stage], field: distances(map, pos) });
    }

    fn root(&mut self, owner: usize, stage: usize, gas: Cloud) {
        self.planted += 1;
        self.spores.push(Spore { id: self.planted, owner, stage, age: 0.0, gas, seen: false });
    }

    /// A spore by its number, while there is a root to it.
    pub fn living(&self, id: usize) -> Option<&Spore> {
        self.spores.iter().find(|s| s.id == id && s.stage > 0)
    }

    /// Adjacent hunters can cover more ground but cannot multiply the
    /// damage to one tool by planting on top of each other.
    pub fn at(&self, pos: V2) -> f32 {
        let tile = Map::tile(pos);
        self.spores.iter().map(|s| s.gas.at(tile)).fold(0.0, f32::max)
    }

    /// How thick the spray from a burst pipe hangs here.
    pub fn spray_at(&self, pos: V2) -> f32 {
        let tile = Map::tile(pos);
        self.pipes.iter().map(|p| p.cloud.at(tile)).fold(0.0, f32::max)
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
}

impl Sim {
    /// The aim is private. The growth has no public link back to its
    /// parent, even when the parent stays set and keeps calling.
    pub fn plant_site(&self, i: usize) -> Option<V2> {
        let a = &self.actors[i];
        if !a.hidden() || a.incubation < 1.0 || a.grip != Grip::Open
            || a.seized() || a.job != Job::None || self.latch_progress(i).is_some() {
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
        self.gas.root(i, 1, Cloud::new(pos));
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

    /// The drill goes in beside the stem and takes the root out whole, whatever stage it had reached.
    pub(crate) fn uproot(&mut self, i: usize, id: usize) {
        let Some(s) = self.gas.spores.iter_mut().find(|s| s.id == id) else { return };
        (s.stage, s.age) = (0, 0.0);
        let pos = s.gas.pos;
        self.emit(What::SporeHit, To::All, i as f32, 0.0, pos);
    }

    pub(crate) fn seal(&mut self, i: usize, station: usize) {
        let valve = &self.map.stations[station];
        self.gas.pipes[valve.sector].leaking = false;
        self.emit(What::Sealed, To::All, i as f32, valve.sector as f32, valve.pos);
    }

    /// Sprays in the tank by the lift, for whoever stands at the cabinet.
    pub fn stock(&self) -> f32 {
        self.gas.pipes[BASE].tap
    }

    /// Everything the pump makes goes down the line, filling each tap on the way to the tank. It
    /// stops at the first burst. A leak also drains whatever stands in the line beyond it, back
    /// from the tank, as far as the next burst.
    fn step_line(&mut self) {
        let mut flow = if self.running(EXCAVATION) { PUMP_RATE * DT } else { 0.0 };
        let line = self.gas.line;
        for (k, &s) in line.iter().enumerate() {
            let broken = self.works[self.gas.pipes[s].station].broken;
            let mut poured = 0.0;
            if self.gas.pipes[s].leaking {
                poured = std::mem::take(&mut flow);
                let mut want = LEAK_RATE * DT;
                for (j, &beyond) in line[k..].iter().enumerate() {
                    if j > 0 && self.works[self.gas.pipes[beyond].station].broken { break; }
                    let took = want.min(self.gas.pipes[beyond].tap);
                    self.gas.pipes[beyond].tap -= took;
                    want -= took;
                    poured += took;
                }
            } else if broken {
                flow = 0.0;
            }
            let pipe = &mut self.gas.pipes[s];
            pipe.cloud.spread(&self.map, if poured > 0.0 { 1.0 } else { 0.0 }, BURST_FILL);
            if !broken {
                let took = flow.min((pipe.holds - pipe.tap).max(0.0));
                pipe.tap += took;
                flow -= took;
            }
        }
    }

    pub(crate) fn step_gas(&mut self) {
        self.step_line();
        let mut drain = Drain::default();
        let mut bloom = [0.0_f32; SECTORS];
        for j in 0..self.gas.spores.len() {
            // Spray from a pipe does to a root what a can does, short of killing it.
            let doused = self.gas.spray_at(self.gas.spores[j].gas.pos) > BURST_BITE;
            let s = &mut self.gas.spores[j];
            let was = s.stage;
            if s.stage > 0 && doused {
                (s.stage, s.age) = (1, 0.0);
            } else if s.stage > 0 && s.stage + 1 < SPORE_LEVEL.len() {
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
        // Fog fills a room and says that there is a root in it. Anybody who looks in can tell the others.
        if self.tick.is_multiple_of(6) {
            for s in self.gas.spores.iter_mut().filter(|s| !s.seen) {
                s.seen = self.actors.iter().any(|a| {
                    let to = s.gas.pos - a.pos;
                    a.free_miner() && !a.head_down() && to.len() < LOOK_RANGE
                        && to.norm().dot(V2::facing(a.yaw)) > 0.45 && self.map.sees(a.pos, s.gas.pos)
                });
            }
        }
        drain.spores = SPORE_DRAIN * bloom.iter().sum::<f32>();

        self.gas.drain = drain;

        // Machines, pipes, benches and the tools on people's suits all stand in the exact
        // footprint rendered on the floor. Suits keep the crew safe.
        if self.tick.is_multiple_of(6) {
            let strain = 1.0 + STRAIN * (1.0 - self.clock / CLOCK).max(0.0);
            for s in 0..self.map.stations.len() {
                let at = &self.map.stations[s];
                if !at.what.breaks() || self.works[s].broken || at.what == Station::Valve && self.gas.pipes[at.sector].collar {
                    continue;
                }
                let dose = self.gas.at(at.pos);
                self.works[s].wear += dose * strain * DT * 6.0 / CORRODE;
                if self.works[s].wear >= 1.0 {
                    self.wreck(s, None);
                }
            }
            for i in 0..self.actors.len() {
                let a = &mut self.actors[i];
                if !self.awake.has(Awake::TOOL_WEAR) || a.team != Team::Miner || !a.alive || a.escaped || matches!(a.kit, Kit::None | Kit::Wrench) || a.torn() { continue; }
                a.wear += self.gas.at(a.pos) * strain * (DT * 6.0 / KIT_LIFE);
                if a.wear < 1.0 { continue; }
                if a.kit == Kit::Harness {
                    self.tear(i);
                } else {
                    let kit = std::mem::take(&mut a.kit);
                    a.wear = 0.0;
                    let at = a.pos;
                    self.shop.snap(kit);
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
