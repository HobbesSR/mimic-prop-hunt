//! Pulling a pinned friend out of a hunter's arms with nothing but hands.
//!
//! The arms are always weaker on one side, and the side keeps moving. Whoever pulls swings after it
//! and the hunter wrenches it away from them. Light on the hunter sets how wide the weak side is,
//! and each lurch of the struggle deals it a new place and a new width.
//!
//! Sides run from -1 to 1. In the tug they are the hunter's own left and right as it faces its catch.
//! Everybody else gets them the way they see them, by [`Sim::mirror`].
use crate::math::*;
use crate::sim::*;
use crate::tuning::*;

/// The state of one contest. It lives on the hunter, for as long as somebody has hold of its victim.
#[derive(Clone, Copy, Debug)]
pub struct Tug {
    /// 1 with the hunter's arms shut, 0 once the victim is out of them.
    pub hold: f32,
    /// Where the struggle itself has carried the weak side, and where this lurch is taking it.
    pub at: f32,
    pub to: f32,
    /// How much wider or narrower than the light alone would have it, and what it is becoming.
    pub luck: f32,
    pub deal: f32,
    /// Seconds left of this lurch, and until the next heave.
    pub t: f32,
    pub beat: f32,
    /// How far the hunter has wrenched its catch round, and the way it was looking when they took hold.
    pub twist: f32,
    pub base: f32,
}

impl Tug {
    /// The middle of the weak side.
    pub fn centre(&self) -> f32 {
        clamp(self.at + TWIST * self.twist, -1.0, 1.0)
    }

    /// How far to either side of the middle a pull still opens the arms.
    pub fn half(&self, exposure: f32) -> f32 {
        clamp((GIVE_IN_DARK + (GIVE_IN_LIGHT - GIVE_IN_DARK) * exposure) * self.luck, GIVE_LEAST, GIVE_MOST)
    }

    /// How well a pull to this side goes: 1 in the middle, 0 at the edge and less beyond it.
    pub fn read(&self, lean: f32, exposure: f32) -> f32 {
        1.0 - (lean - self.centre()).abs() / self.half(exposure)
    }
}

/// How far to the right of `middle` somebody has swung, as a part of all they can.
fn swung(yaw: f32, middle: f32) -> f32 {
    clamp(-wrap_angle(yaw - middle) / PULL_ARC, -1.0, 1.0)
}

/// The way to look to swing that far.
pub fn swing_to(middle: f32, lean: f32) -> f32 {
    wrap_angle(middle - lean * PULL_ARC)
}

impl Sim {
    pub fn pull_reaches(&self, i: usize, v: usize) -> bool {
        let (a, b) = (self.actors[i].pos, self.actors[v].pos);
        a.dist(b) < PULL_REACH && !self.through_bars(a, b) && self.map.sees(a, b)
    }

    /// Somebody pinned within reach, for a miner with both hands free.
    pub fn can_pull(&self, i: usize) -> Option<usize> {
        let a = &self.actors[i];
        if !a.free_miner() || a.laden() || !matches!(a.job, Job::None) {
            return None;
        }
        (0..self.actors.len()).find(|&v| v != i && self.actors[v].alive && matches!(self.actors[v].held, Held::Grappled(_)) && self.pull_reaches(i, v))
    }

    /// The hunter whose contest this player is part of: its own, the one they pull against or the one that has them.
    pub fn contest(&self, i: usize) -> Option<usize> {
        let a = &self.actors[i];
        let m = match (a.job, a.held) {
            (Job::Pull(v), _) => match self.actors[v].held { Held::Grappled(m) => m, _ => return None },
            (_, Held::Grappled(m)) => m,
            _ => i,
        };
        self.actors[m].tug.map(|_| m)
    }

    pub fn pullers(&self, v: usize) -> usize {
        self.actors.iter().filter(|a| a.job == Job::Pull(v)).count()
    }

    /// 1 if this player has the hunter's left on their own left, and -1 from the other side of the catch.
    pub fn mirror(&self, i: usize, m: usize, v: usize) -> f32 {
        let from = if i == v { m } else { v };
        let way = if i == m { 1.0 } else { (self.actors[from].pos - self.actors[i].pos).dot(self.actors[v].pos - self.actors[m].pos) };
        if way < 0.0 { -1.0 } else { 1.0 }
    }

    /// The way this player looks with their pull dead straight.
    pub fn straight(&self, i: usize, m: usize, v: usize) -> f32 {
        let at = |j: usize| self.actors[j].pos;
        if i == m { self.actors[m].tug.map_or(0.0, |t| t.base) } else { (at(if i == v { m } else { v }) - at(i)).yaw() }
    }

    /// How far to their own right a player is swinging.
    pub fn lean(&self, i: usize, m: usize, v: usize) -> f32 {
        swung(self.actors[i].yaw, self.straight(i, m, v))
    }

    /// Where the crew are pulling, taken together, as the hunter sees it.
    pub fn pulled_to(&self, m: usize, v: usize) -> f32 {
        let (sum, n) = (0..self.actors.len()).filter(|&i| self.actors[i].job == Job::Pull(v))
            .fold((0.0, 0), |(sum, n), i| (sum + self.lean(i, m, v) * self.mirror(i, m, v), n + 1));
        if n == 0 { 0.0 } else { sum / n as f32 }
    }

    pub(crate) fn take_hold(&mut self, i: usize, v: usize) {
        let Held::Grappled(m) = self.actors[v].held else { return };
        self.actors[i].tool = Tool::Hands;
        self.start(i, Job::Pull(v), 1.0);
        self.actors[i].wait_release = true;
        if self.actors[m].tug.is_none() {
            let base = self.actors[m].yaw;
            self.actors[m].tug = Some(Tug { hold: 1.0, at: 0.0, to: 0.0, luck: 1.0, deal: 1.0, t: 0.0, beat: HEAVE_BEAT, twist: 0.0, base });
        }
        self.emit(What::TookHold, To::All, i as f32, v as f32, self.actors[i].pos);
    }

    /// The struggle carries everybody along, and where it goes next is luck.
    fn lurch(&mut self, m: usize) {
        let exposure = self.actors[m].exposure;
        let Some(mut tug) = self.actors[m].tug else { return };
        tug.t -= DT;
        if tug.t <= 0.0 {
            tug.t = self.rng.range(LURCH_LEAST, LURCH_MOST);
            // Always somewhere else, or standing still would do.
            let far = self.rng.range(LURCH_FAR.0, LURCH_FAR.1);
            let way = if tug.at > LURCH_TURN || tug.at >= -LURCH_TURN && self.rng.chance(0.5) { -1.0 } else { 1.0 };
            tug.to = clamp(tug.at + far * way, -1.0, 1.0);
            tug.deal = self.rng.range(LUCK_LEAST, LUCK_MOST);
        }
        let near = |x: f32, to: f32, step: f32| x + clamp(to - x, -step, step);
        tug.at = near(tug.at, tug.to, LURCH_SPEED * DT);
        tug.luck = near(tug.luck, tug.deal, 2.0 * DT);
        // With no light on it a hunter in a dead grid is stronger.
        let speed = TWIST_SPEED * (1.0 + self.might(exposure));
        tug.twist = near(tug.twist, swung(self.actors[m].yaw, tug.base), speed * DT);
        self.actors[m].tug = Some(tug);
    }

    pub(crate) fn step_tug(&mut self, m: usize, v: usize) {
        let hands: Vec<usize> = (0..self.actors.len()).filter(|&i| self.actors[i].job == Job::Pull(v)).collect();
        let Some(tug) = &mut self.actors[m].tug else { return };
        if hands.is_empty() {
            // Left alone, it takes a better hold.
            tug.hold += HOLD_BACK * DT;
            if tug.hold >= 1.0 {
                self.actors[m].tug = None;
            }
            return;
        }
        self.lurch(m);
        let exposure = self.actors[m].exposure;
        let Some(mut tug) = self.actors[m].tug else { return };
        tug.beat -= DT;
        let heave = tug.beat <= 0.0;
        if heave { tug.beat += HEAVE_BEAT; }
        let share = CROWDED_HANDS.powi(hands.len() as i32 - 1) * DT;
        let mut best = (0.0, hands[0]);
        for &i in &hands {
            let near = tug.read(self.lean(i, m, v) * self.mirror(i, m, v), exposure);
            // Pulling against the strong side only helps it.
            let worth = if near >= 0.0 { PULL_EDGE + (1.0 - PULL_EDGE) * near } else { -1.0 };
            tug.hold -= share * if worth > 0.0 { HEAVE * worth } else { -SLIP };
            if worth > best.0 { best = (worth, i); }
            if heave { self.emit(What::Strike, To::All, i as f32, worth, self.actors[i].pos); }
        }
        tug.hold = clamp(tug.hold, 0.0, 1.0);
        self.actors[m].tug = Some(tug);
        for &i in &hands { self.actors[i].job_t = 1.0 - tug.hold; }
        if tug.hold <= 0.0 {
            self.let_go(m, best.1);
            self.actors[m].stagger = PULL_SHOVE;
        }
    }
}
