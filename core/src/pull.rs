//! Pulling a pinned friend out of a hunter's arms with nothing but hands.
//!
//! One needle swings over one dial. The lit patch of the dial is the crew's and the rest is the
//! hunter's. Light on the hunter sets how much of it is lit, each swing deals the patch a new
//! place and size, and what a strike is worth depends on how near the middle of your part it lands.
use crate::math::*;
use crate::sim::*;
use crate::tuning::*;

/// The state of one contest. It lives on the hunter, for as long as somebody has hold of its victim.
#[derive(Clone, Copy, Debug)]
pub struct Tug {
    /// 1 with the hunter's arms shut, 0 once the victim is out of them.
    pub hold: f32,
    /// Counts the swings, so that a bot can tell a new one.
    pub swing: u32,
    /// Seconds into this swing, and how many it takes.
    pub t: f32,
    pub len: f32,
    /// Where the lit patch was dealt, and how much wider or narrower than the light alone would have it.
    pub at: f32,
    pub luck: f32,
    /// Everybody who has struck during this swing, a bit for each slot. Nobody gets a second go.
    pub struck: u32,
}

impl Tug {
    /// How far the needle has come, from 0 to 1. Every other swing goes the other way across the dial.
    pub fn needle(&self) -> f32 {
        (self.t / self.len).min(1.0)
    }

    /// The two edges of the lit patch, along the needle's way.
    pub fn patch(&self, exposure: f32) -> (f32, f32) {
        let share = LIT_IN_DARK + (LIT_IN_LIGHT - LIT_IN_DARK) * exposure;
        let half = 0.5 * clamp(share * self.luck, LIT_LEAST, LIT_MOST);
        let at = clamp(self.at, SWING_REST + half, 1.0 - half);
        (at - half, at + half)
    }

    /// Whose part the needle is over, and how near the middle of it: 1 there and 0 at the edge.
    pub fn read(&self, exposure: f32) -> (bool, f32) {
        let (x, (from, to)) = (self.needle(), self.patch(exposure));
        let (lit, a, b) = if x < from { (false, SWING_REST, from) } else if x > to { (false, to, 1.0) } else { (true, from, to) };
        let half = (b - a) * 0.5;
        (lit, if half > 0.0 { (1.0 - (x - a - half).abs() / half).max(0.0) } else { 0.0 })
    }
}

impl Sim {
    pub fn pull_reaches(&self, i: usize, v: usize) -> bool {
        let (a, b) = (self.actors[i].pos, self.actors[v].pos);
        a.dist(b) < PULL_REACH && self.map.sees(a, b)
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

    pub(crate) fn take_hold(&mut self, i: usize, v: usize) {
        let Held::Grappled(m) = self.actors[v].held else { return };
        self.actors[i].tool = Tool::Hands;
        self.start(i, Job::Pull(v), 1.0);
        self.actors[i].wait_release = true;
        if self.actors[m].tug.is_none() {
            self.actors[m].tug = Some(Tug { hold: 1.0, swing: 0, t: 0.0, len: 1.0, at: 0.5, luck: 1.0, struck: 0 });
            self.deal(m);
        }
        self.emit(What::TookHold, To::All, i as f32, v as f32, self.actors[i].pos);
    }

    /// Luck has its say here, where everybody can see it before they strike, and nowhere else.
    fn deal(&mut self, m: usize) {
        let (at, luck) = (self.rng.range(0.0, 1.0), self.rng.range(LUCK_LEAST, LUCK_MOST));
        let len = self.rng.range(SWING_LEAST, SWING_MOST);
        if let Some(tug) = &mut self.actors[m].tug {
            (tug.at, tug.luck, tug.len, tug.t, tug.struck) = (at, luck, len, 0.0, 0);
            tug.swing += 1;
        }
    }

    /// Miner or hunter, `i` throws their weight in as the needle stands.
    pub(crate) fn strike(&mut self, i: usize) {
        let Some(m) = self.contest(i) else { return };
        let (exposure, might) = (self.actors[m].exposure, self.might(self.actors[m].exposure));
        let hands = self.actors[m].victim().map_or(0, |v| self.pullers(v)) as i32;
        if hands == 0 {
            return;
        }
        let Some(tug) = &mut self.actors[m].tug else { return };
        if tug.struck & 1 << i != 0 || tug.needle() < SWING_REST {
            return;
        }
        tug.struck |= 1 << i;
        let (lit, near) = tug.read(exposure);
        let worth = STRIKE_EDGE + (1.0 - STRIKE_EDGE) * near;
        let hive = i == m;
        // Heaving at the wrong moment gives the hunter a better grip. Clenching into the light burns.
        let gain = match (hive, lit) {
            (false, true) => HEAVE * worth * CROWDED_HANDS.powi(hands - 1),
            (false, false) => -SLIP * CROWDED_HANDS.powi(hands - 1),
            (true, false) => CLENCH * worth * (1.0 + might),
            (true, true) => -SCALD,
        };
        tug.hold = clamp(tug.hold + if hive { gain } else { -gain }, 0.0, 1.0);
        let free = tug.hold <= 0.0;
        self.emit(What::Strike, To::All, i as f32, if gain > 0.0 { worth } else { -1.0 }, self.actors[i].pos);
        if free {
            // A clench into the light can be the end of it, and then whoever is pulling gets the credit.
            let v = self.actors[m].victim();
            let by = if hive { (0..self.actors.len()).find(|&j| v.is_some_and(|v| self.actors[j].job == Job::Pull(v))).unwrap_or(m) } else { i };
            self.let_go(m, by);
            self.actors[m].stagger = PULL_SHOVE;
        }
    }

    pub(crate) fn step_tug(&mut self, m: usize, victim: usize) {
        let pulled = self.pullers(victim) > 0;
        let Some(tug) = &mut self.actors[m].tug else { return };
        if !pulled {
            // Left alone, it takes a better hold.
            tug.hold += HOLD_BACK * DT;
            if tug.hold >= 1.0 {
                self.actors[m].tug = None;
            }
            return;
        }
        tug.t += DT;
        let (over, open) = (tug.t >= tug.len, 1.0 - tug.hold);
        for a in self.actors.iter_mut().filter(|a| a.job == Job::Pull(victim)) {
            a.job_t = open;
        }
        if over {
            self.deal(m);
        }
    }
}
