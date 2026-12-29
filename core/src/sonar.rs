//! The room lights up around a pulse. The wave keeps going through rock, leaving a brief
//! impression of each suit where it met the wave, even in a silent branch across the mine.
use crate::math::V2;
use crate::sim::{DT, Sim, Team, To, What};
use crate::tuning::{SONAR_LINGER, SONAR_RANGE, SONAR_SPEED};

struct Wave {
    owner: usize,
    origin: V2,
    sent: u32,
    pending: Vec<usize>,
}

struct Print {
    owner: usize,
    miner: usize,
    hit: u32,
    pos: V2,
    yaw: f32,
    crouch: bool,
}

#[derive(Default)]
pub(crate) struct Sonar {
    waves: Vec<Wave>,
    prints: Vec<Print>,
}

impl Sim {
    pub(crate) fn pulse(&mut self, owner: usize) {
        let origin = self.actors[owner].pos;
        let pending = self.actors.iter().enumerate().filter_map(|(i, a)| {
            (a.team == Team::Miner && a.alive && !a.escaped).then_some(i)
        }).collect();
        self.sonar.waves.push(Wave { owner, origin, sent: self.tick, pending });
        self.emit(What::Sonar, To::All, owner as f32, SONAR_RANGE, origin);
    }

    /// Miners move before the hunters, both in a match and when posing a scene for the test bed.
    pub(crate) fn hear_sonar(&mut self, owner: usize) {
        let here = self.actors[owner].hidden();
        let Sonar { waves, prints } = &mut self.sonar;
        prints.retain(|p| p.owner != owner || here && self.tick >= p.hit && (self.tick - p.hit) as f32 * DT < SONAR_LINGER);
        waves.retain_mut(|wave| {
            if wave.owner != owner { return true; }
            if !here || self.tick < wave.sent { return false; }
            let radius = (self.tick - wave.sent) as f32 * DT * SONAR_SPEED;
            wave.pending.retain(|&miner| {
                let a = &self.actors[miner];
                if !a.alive || a.escaped { return false; }
                if a.pos.dist(wave.origin) > radius { return true; }
                // A second wave replaces an older image on contact, never between pulses.
                prints.retain(|p| p.owner != owner || p.miner != miner);
                prints.push(Print { owner, miner, hit: self.tick, pos: a.pos, yaw: a.yaw, crouch: a.crouch });
                false
            });
            !wave.pending.is_empty()
        });
    }

    pub(crate) fn write_sonar(&self, owner: usize, out: &mut Vec<f32>) {
        let count = out.len();
        out.push(0.0);
        if !self.actors[owner].hidden() { return; }
        for p in self.sonar.prints.iter().filter(|p| p.owner == owner) {
            let life = 1.0 - self.tick.saturating_sub(p.hit) as f32 * DT / SONAR_LINGER;
            if life <= 0.0 { continue; }
            out[count] += 1.0;
            out.extend_from_slice(&[p.pos.x, p.pos.z, p.yaw, u8::from(p.crouch) as f32, life]);
        }
    }
}
