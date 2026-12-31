//! A miner spends a charge to sample the nearest recovery tag. The reading stays at the
//! original bearing even if the miner moves, the box opens or the hunter slips away.
use crate::dormant::Awake;
use crate::math::V2;
use crate::sim::{DISGUISED, DT, Sim, Team};
use crate::tuning::*;
use std::f32::consts::FRAC_PI_4;

#[derive(Clone, Copy, Debug)]
pub struct Sweep {
    /// Whole charges plus the part of the next one that has filled.
    pub charge: f32,
    pub tick: u32,
    pub origin: V2,
    /// One of eight sectors. Only the snapshot needs the angle in radians.
    pub bearing: Option<u8>,
    /// For the balance report and the finished chronicle. Bots and snapshots never get the handle.
    pub source: Option<usize>,
}

impl Default for Sweep {
    fn default() -> Self {
        Self { charge: SWEEP_CHARGES as f32, tick: 0, origin: V2::default(), bearing: None, source: None }
    }
}

fn remaining(tick: u32, start: u32, duration: f32) -> f32 {
    if start == 0 { return 0.0; }
    (duration - tick.saturating_sub(start) as f32 * DT).max(0.0)
}

impl Sweep {
    fn direction(offset: V2) -> u8 {
        ((offset.yaw() / FRAC_PI_4).round() as i32).rem_euclid(8) as u8
    }

    pub(crate) fn left(&self, tick: u32) -> f32 {
        remaining(tick, self.tick, READING_TIME)
    }

    /// A bot can compare places it already knows with the same sector drawn on the miner's plan.
    pub(crate) fn covers(&self, tick: u32, place: V2) -> bool {
        self.left(tick) > 0.0 && self.origin.dist(place) <= TAG_RANGE
            && self.bearing == Some(Self::direction(place - self.origin))
    }
}

impl Sim {
    pub(crate) fn sweep(&mut self, i: usize) {
        let miner = &self.actors[i];
        if miner.sweep.charge < 1.0 { return; }
        let origin = miner.pos;
        // Resolve ties by geometry. Changing a real tag into a copy in the same place
        // must leave exactly the same trace on the scanner.
        let nearest = self.signals().filter(|&h| self.calling(h)).filter_map(|h| {
            let pos = self.prop(h)?.pos;
            let distance = pos.dist(origin);
            (distance <= TAG_RANGE).then_some((distance, pos, h))
        }).min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.x.total_cmp(&b.1.x)).then(a.1.z.total_cmp(&b.1.z)));
        let sweep = &mut self.actors[i].sweep;
        sweep.charge -= 1.0;
        sweep.tick = self.tick;
        sweep.origin = origin;
        sweep.bearing = nearest.map(|(_, pos, _)| Sweep::direction(pos - origin));
        sweep.source = nearest.map(|(_, _, h)| h);
        if let Some((_, _, h)) = nearest && h >= DISGUISED {
            self.actors[h - DISGUISED].answered = self.tick;
        }
    }

    pub(crate) fn write_recovery(&self, slot: usize, out: &mut Vec<f32>) {
        let a = &self.actors[slot];
        if !self.awake.has(Awake::SALVAGE) {
            out.push(0.0);
        } else if a.team == Team::Miner {
            let s = &a.sweep;
            let next = if s.charge >= SWEEP_CHARGES as f32 { 0.0 } else { (1.0 - s.charge.fract()) * SWEEP_REFILL };
            out.extend_from_slice(&[
                1.0, s.charge, SWEEP_CHARGES as f32, next, s.tick as f32, s.left(self.tick),
                s.bearing.map_or(-1.0, |octant| f32::from(octant) * FRAC_PI_4),
                s.origin.x, s.origin.z, TAG_RANGE, a.boost, SERVO_TIME, SERVO_GAIN,
            ]);
        } else {
            out.extend_from_slice(&[
                2.0, a.concentration / CONCENTRATE, a.answered as f32, remaining(self.tick, a.answered, TAG_REPLY),
            ]);
        }
    }
}
