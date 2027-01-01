//! The optional frontal attack. Rock can take a miner's footing away. Furniture,
//! the cage and other people can stop the skid, but never give the hive a pin.
use super::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PounceLight {
    Dark,
    Shade,
    Bright,
    Headlamp,
}

impl PounceLight {
    pub fn stops(self) -> bool {
        matches!(self, Self::Bright | Self::Headlamp)
    }
}

/// The two bits shown to the attacker in the viewer flags.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pounce {
    Shove = 1,
    Pin,
    Dazzle,
}

#[derive(Clone, Copy, Debug)]
enum Footing {
    Sliding(V2),
    Against { at: V2, hit: u32 },
    Clear,
}

#[derive(Clone, Copy, Debug)]
pub(super) struct Shove {
    by: usize,
    start: u32,
    footing: Footing,
}

impl Shove {
    pub(super) fn sliding(self) -> bool {
        matches!(self.footing, Footing::Sliding(_))
    }
}

impl Sim {
    /// Test the light now. The usual gradual exposure and the six-step lighting
    /// sample would miss a lamp swung up just in time.
    pub fn pounce_light(&self, m: usize) -> PounceLight {
        let hunter = &self.actors[m];
        let skin = if hunter.native { BARE_GLARE } else { 1.0 };
        let lit = self.lit(hunter.pos);
        let glare = |power: f32| skin * (1.0 - (-GLARE * power).exp());
        if glare(lit) >= POUNCE_GLARE {
            return PounceLight::Bright;
        }
        let beam = self.crew_over(hunter.pos);
        if beam >= POUNCE_BEAM || glare(lit + beam) >= POUNCE_GLARE {
            PounceLight::Headlamp
        } else if glare(lit + beam) < DARK {
            PounceLight::Dark
        } else {
            PounceLight::Shade
        }
    }

    /// A step along the wall or a shorter one away from it breaks the pin.
    /// Check the current position, including any movement earlier this step.
    pub fn wall_time(&self, v: usize) -> f32 {
        let miner = &self.actors[v];
        let Some(Shove { footing: Footing::Against { at, hit }, .. }) = miner.shove else { return 0.0 };
        if !miner.free_miner() || miner.pos.dist(at) >= WALL_ESCAPE || self.map.sd(miner.pos) >= WALK_RADIUS + WALL_CLEAR {
            return 0.0;
        }
        (WALL_WINDOW - (self.tick - hit) as f32 * DT).max(0.0)
    }

    pub(super) fn can_pounce(&self, hunter: &Actor, miner: &Actor, to: V2) -> bool {
        hunter.grip == Grip::Open
            && hunter.job == Job::None
            && !hunter.setting
            && hunter.set <= 0.0
            && miner.breakaway(self.tick) == 0.0
            && V2::facing(hunter.yaw).dot(to.norm()) >= SHOVE_AIM
            && miner.shove.is_none_or(|s| (self.tick - s.start) as f32 * DT >= SHOVE_RECOVERY)
    }

    pub fn pounce_result(&self, m: usize, v: usize) -> Pounce {
        if self.pounce_light(m).stops() {
            return Pounce::Dazzle;
        }
        let at = self.actors[v].pos;
        let axis = (at - self.actors[m].pos).norm();
        if self.wall_time(v) > 0.0 && self.map.normal(at).dot(axis) <= -WALL_FACING { Pounce::Pin } else { Pounce::Shove }
    }

    pub(super) fn pounce(&mut self, m: usize, v: usize) {
        let (from, at) = (self.actors[m].pos, self.actors[v].pos);
        let axis = (at - from).norm();
        match self.pounce_result(m, v) {
            Pounce::Dazzle => {
                let hunter = &mut self.actors[m];
                hunter.cooldown = DAZZLE_RECOVERY;
                hunter.stagger = DAZZLE_TIME;
                hunter.vel = axis * -DAZZLE_SPEED;
                self.actors[v].shove = None;
                self.emit(What::Dazzled, To::All, v as f32, m as f32, from);
            }
            Pounce::Pin => {
                self.emit(What::WallPin, To::All, v as f32, m as f32, at);
                self.grapple(m, v, false);
            }
            Pounce::Shove => {
                self.actors[m].cooldown = SHOVE_RECOVERY;
                let miner = &mut self.actors[v];
                // A braced miner can still have a drill in a seam or an arm on the cart.
                if miner.job.mechanism() != Focus::None {
                    miner.job = Job::None;
                    miner.wait_release = true;
                }
                miner.shove = Some(Shove { by: m, start: self.tick, footing: Footing::Sliding(axis) });
                self.emit(What::Shoved, To::All, v as f32, m as f32, at);
            }
        }
    }

    /// Spray breaks the attack. The miner keeps the shared recovery even then.
    pub(super) fn interrupt_shove(&mut self, m: usize) {
        for miner in &mut self.actors {
            if let Some(s) = &mut miner.shove
                && s.by == m
            {
                s.footing = Footing::Clear;
            }
        }
    }

    /// True while the shove supplies this step of walking. Resolve each step
    /// against the same rock, props and bodies that stop a miner on foot.
    pub(super) fn skid(&mut self, v: usize) -> bool {
        let Some(mut shove) = self.actors[v].shove else { return false };
        let steps = self.tick - shove.start;
        if let Footing::Sliding(axis) = shove.footing
            && steps <= SHOVE_STEPS
        {
            let speed = axis * (SHOVE_STEP / (SHOVE_STEPS as f32 * DT));
            let at = self.actors[v].pos;
            let (next, vel) = walk_step(&self.map, &self.solids(v), at, speed, speed, 0.0, Team::Miner);
            let impact = self.map.sd(next) <= WALK_RADIUS + WALL_TOUCH && self.map.normal(next).dot(axis) <= -WALL_FACING;
            let miner = &mut self.actors[v];
            miner.pos = next;
            miner.vel = if impact || steps == SHOVE_STEPS { V2::default() } else { vel };
            miner.sprint = false;
            if impact {
                shove.footing = Footing::Against { at: next, hit: self.tick };
                miner.shove = Some(shove);
                self.emit(What::WallHit, To::All, v as f32, shove.by as f32, next);
            }
            return true;
        }
        let left = self.wall_time(v);
        if left > WALL_WINDOW - WALL_STAGGER {
            self.actors[v].sprint = false;
            return true;
        }
        if left <= 0.0 {
            shove.footing = Footing::Clear;
            self.actors[v].shove = (steps as f32 * DT < SHOVE_RECOVERY).then_some(shove);
        }
        false
    }
}
