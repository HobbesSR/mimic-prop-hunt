//! Stage a scene for the test bed or the start of a local First Shift drill.
//! The test bed holds the pose. In practice the normal rules take over from there.

use crate::light::{CHANNELS, EMERGENCY};
use crate::map::{BASE, CRADLE, SECTORS, Station};
use crate::math::*;
use crate::sim::*;
use crate::tuning::{ORE_CAP, SEAR};
use crate::workshop::{Kit, LeftTool, Works};

#[derive(Clone, Copy, Default)]
pub struct Pose {
    pub pos: V2,
    pub vel: V2,
    pub yaw: f32,
    pub pitch: f32,
    /// How far a hunter has folded into its shell, 0 to 1.
    pub set: f32,
    pub kind: u8,
    pub tint: u8,
    pub used: bool,
    pub native: bool,
    pub lamp: bool,
    pub crouch: bool,
    pub fuel: f32,
}

impl Sim {
    /// Set the tick for lamp stutter, dips in the grid and travelling sonar.
    pub fn testbed_clear(&mut self, tick: u32) {
        self.tick = tick;
        self.actors.iter_mut().for_each(|a| a.alive = false);
        self.flares.clear();
        self.events.clear();
        self.ambient = 1.0;
    }

    pub fn testbed_power(&mut self, channel: usize, power: f32) {
        if channel >= CHANNELS {
            return;
        }
        self.power[channel] = clamp(power, 0.0, 1.0);
        self.feed[channel] = self.power[channel];
        // A lamp far below the rest is drawn as one that is failing.
        if channel < SECTORS && power > 0.0 {
            self.ambient = self.ambient.min(power);
        }
    }

    /// Shake the lamps as a grid this steady would. Say it after what they are fed.
    pub fn testbed_grid(&mut self, grid: f32) {
        self.grid = clamp(grid, 0.0, 1.0);
        let sag = if self.blackout() { 0.0 } else { self.sag() };
        self.ambient *= sag;
        for channel in (0..CHANNELS).filter(|&c| c != EMERGENCY) {
            self.power[channel] = self.feed[channel] * sag;
        }
    }

    pub fn testbed_flare(&mut self, pos: V2, left: f32) {
        self.flares.push(Flare { pos, y: 0.05, vel: V2::default(), vy: 0.0, left });
    }

    /// Start a fresh loading drill with the last cell in the miner's hands.
    pub fn testbed_last_cell(&mut self, slot: usize) {
        let Some(miner) = self.actors.get_mut(slot).filter(|a| a.free_miner()) else { return };
        for sector in 0..SECTORS {
            if sector == BASE { continue; }
            self.map.props[self.map.cradles[sector]].used = true;
            self.dark[sector] = true;
            (self.feed[sector], self.power[sector]) = (0.0, 0.0);
        }
        self.ore = self.quota;
        // The empty one is beside the call box.
        let last = self.map.sockets.len() / 2;
        for (k, &h) in self.map.sockets.iter().enumerate() {
            self.map.props[h].used = k == last;
        }
        miner.tool = Tool::Hands;
        miner.cells = 1;
    }

    /// Say whether there is a cell in a cradle, which may be one of the lift's.
    pub fn testbed_cell(&mut self, h: usize, full: bool) {
        if self.map.props.get(h).is_none_or(|p| p.kind != CRADLE) { return; }
        self.map.props[h].used = !full;
        if let Some(sector) = (1..SECTORS).find(|&s| self.map.cradles[s] == h) {
            self.dark[sector] = !full;
        }
    }

    /// Load the cart to this many lumps.
    pub fn testbed_ore(&mut self, lumps: i32) {
        self.ore = lumps;
    }

    /// Give a miner a tool and the load packed by `Game.gear` in web/src/core.js.
    /// Bits 0–1 count cells, bit 2 adds a repair kit, bit 3 breaks the tool and the rest count richium.
    pub fn testbed_gear(&mut self, slot: usize, kit: Kit, load: i32) {
        let Some(miner) = self.actors.get_mut(slot).filter(|a| a.free_miner()) else { return };
        miner.tool = Tool::Hands;
        let broken = load & 8 != 0;
        if broken && matches!(kit, Kit::Drill | Kit::Crimper) {
            self.shop.snap(kit);
            (miner.kit, miner.wear) = (Kit::None, 0.0);
        } else {
            (miner.kit, miner.wear) = (kit, if broken && kit == Kit::Harness { 1.0 } else { 0.0 });
        }
        (miner.cells, miner.parts) = ((load & 3).min(miner.hooks()), load & 4 != 0);
        miner.ore = 0;
        miner.ore = (load >> 4).clamp(0, miner.ore_room());
    }

    /// Leave one heap of richium on the floor, and no other.
    pub fn testbed_heap(&mut self, pos: V2, lumps: i32) {
        self.heaps = if lumps > 0 { vec![(pos, lumps.min(ORE_CAP))] } else { vec![] };
    }

    /// Leave one more tool on the floor, or none at all.
    pub fn testbed_tool(&mut self, at: V2, kit: Kit) {
        if kit == Kit::None { self.tools.clear(); } else { self.tools.push(LeftTool { kit, at, wear: 0.0 }); }
    }

    /// Leave a miner nothing to spray.
    pub fn testbed_spend(&mut self, slot: usize) {
        if let Some(miner) = self.actors.get_mut(slot) {
            miner.charges = 0;
        }
    }

    /// Break a region's machine or its length of pipe, or in the Shaft one of the benches.
    pub fn testbed_break(&mut self, station: usize) {
        if self.map.stations.get(station).is_some_and(|s| s.what.breaks()) {
            self.wreck(station, None);
        }
    }

    /// Say whether a fixture is whole, and how thick the cloud from a burst pipe hangs there. A broken cradle shorts with any at all.
    pub fn testbed_works(&mut self, station: usize, broken: bool, leak: f32) {
        let Some(at) = self.map.stations.get(station).filter(|s| s.what.breaks()) else { return };
        self.works[station] = Works { wear: if broken { 1.0 } else { 0.0 }, broken };
        if at.what == Station::Receptacle {
            self.shorted[at.sector] = broken && leak > 0.0;
        }
        if at.what == Station::Valve {
            let sector = at.sector;
            self.gas.pipes[sector].leaking = broken && leak > 0.0;
            self.gas.pipes[sector].cloud.hang(&self.map, leak);
        }
    }

    /// One full-grown root, with its gas out as far as this. Zero takes it away.
    pub fn testbed_root(&mut self, pos: V2, level: f32) {
        self.gas.spores.clear();
        if level > 0.0 {
            self.gas.sprout(&self.map, 0, pos);
            self.gas.spores[0].gas.level = clamp(level, 0.0, 1.0);
        }
    }

    /// Fit a collar without the work.
    pub fn testbed_collar(&mut self, sector: usize) {
        if let Some(pipe) = self.gas.pipes.get_mut(sector) {
            debug_assert_eq!(self.map.stations[pipe.station].what, Station::Valve);
            pipe.collar = true;
        }
    }

    /// Put hunters last. Each one feels whatever light is there already, for as long as it takes.
    pub fn testbed_put(&mut self, slot: usize, p: Pose) {
        if slot >= self.actors.len() {
            return;
        }
        let glare = self.glare_at(p.pos);
        let light = self.light_at(p.pos);
        let (walk, sprint) = self.speeds(slot);
        let a = &mut self.actors[slot];
        (a.alive, a.pos, a.vel, a.yaw, a.pitch, a.body) = (true, p.pos, p.vel, p.yaw, p.pitch, p.yaw);
        (a.set, a.setting) = (clamp(p.set, 0.0, 1.0), p.set > 0.0 && p.set < 1.0);
        (a.kind, a.tint, a.used, a.native) = (p.kind, p.tint, p.used, p.native);
        (a.lamp, a.crouch, a.fuel) = (p.lamp, p.crouch, p.fuel);
        // Whoever is moved faster than a walk is running.
        a.sprint = a.team == Team::Miner && !p.crouch && p.vel.len() > 0.5 * (walk + sprint);
        a.focus = Focus::None;
        (a.light, a.glare) = (light, glare);
        a.exposure = if a.team == Team::Mimic { a.skin_light() * (1.0 - a.set) } else { 0.0 };
        a.seared = a.exposure > SEAR;
        if a.team == Team::Mimic { self.hear_sonar(slot); }
    }

    /// One sonar pulse. Returns how long a hunter waits for the next.
    pub fn testbed_sonar(&mut self, slot: usize) -> f32 {
        if self.actors.get(slot).is_some_and(|a| a.hidden()) {
            self.pulse(slot);
        }
        self.tune().sonar_cooldown
    }
}
