//! Mechanisms seen up close. The core owns both the layout and the moving parts.
//! Coordinates run right and up from the middle of the work surface.
use crate::math::*;
use crate::sim::DT;
use crate::tuning::*;

#[derive(Clone, Copy, Default, Debug)]
pub struct Work {
    pub track: [V2; PULLS + 1],
    pub hand: V2,
    pub stop: usize,
    pub last: usize,
    pub bite: f32,
}

/// Pulls it takes to slide a bolt from one end of its keyway to the other. `PULLS` in web/src/core.js.
pub const PULLS: usize = 7;
/// Quarter turns in shutting a valve, leads in a patch bay and blows to a lump of rock. `QUARTERS` and `BLOWS` are in
/// web/src/core.js too.
const QUARTERS: usize = 6;
const LEADS: usize = 4;
pub const BLOWS: usize = 4;
/// How far apart the sockets of a patch bay lie. `LEAD_GAP` in web/src/mechanism.js.
const LEAD_GAP: f32 = 0.19;

impl Work {
    /// Whether this is the same piece of work, however far either has got.
    pub fn same(&self, other: &Self) -> bool {
        self.last == other.last && self.track == other.track
    }

    /// Cut the same keyway every time somebody tries this lid. Never consume match randomness.
    pub fn latch(handle: usize, pos: V2) -> Self {
        let cut = handle + pos.x as usize + 3 * pos.z as usize;
        let x = if cut & 1 == 0 { 1.0 } else { -1.0 };
        let z = if cut & 2 == 0 { 1.0 } else { -1.0 };
        // Up and down across the lid in three columns.
        let [a, b, c] = match (cut / 4) % 3 {
            0 => [-0.41, 0.0, 0.41],
            1 => [-0.46, 0.05, 0.44],
            _ => [-0.44, -0.05, 0.46],
        };
        let track = [
            v2(-0.82 * x, 0.32 * z),
            v2(a * x, 0.32 * z),
            v2(a * x, -0.32 * z),
            v2(b * x, -0.32 * z),
            v2(b * x, 0.32 * z),
            v2(c * x, 0.32 * z),
            v2(c * x, -0.32 * z),
            v2(0.82 * x, -0.32 * z),
        ];
        Self { track, hand: track[0], last: track.len() - 1, ..Self::default() }
    }

    /// The fraction of the current slot travelled, plus all the finished pulls.
    pub fn latch_progress(&self) -> f32 {
        if self.stop == self.last {
            return 1.0;
        }
        let from = self.track[self.stop];
        let part = from.dist(self.hand) / from.dist(self.track[self.stop + 1]);
        (self.stop as f32 + part) / self.last as f32
    }

    /// The bolt can move only along the current slot. Each corner catches a ratchet.
    pub fn slide(&mut self, motion: V2) -> bool {
        let target = self.track[self.stop + 1];
        let along = target - self.hand;
        let direction = along.norm();
        // A pull has to favour this slot. Holding two directions cannot round a corner.
        let pull = motion.dot(direction);
        if pull <= motion.dot(direction.perp()).abs() {
            return false;
        }
        let distance = pull.min(1.0) * HAND_SPEED * DT;
        if along.len() <= distance + 0.00001 {
            self.hand = target;
            self.stop += 1;
        } else {
            self.hand += direction * distance;
        }
        self.stop == self.last
    }

    /// A quarter turn is one cardinal pull. The ratchet catches at
    /// each corner. A wrench gives enough purchase to do it in half the turns.
    pub fn valve(start: usize, wrench: bool) -> Self {
        let corners = [v2(-0.45, 0.45), v2(0.45, 0.45), v2(0.45, -0.45), v2(-0.45, -0.45)];
        let mut work = Self { last: if wrench { QUARTERS / 2 } else { QUARTERS }, ..Self::default() };
        for i in 0..=work.last {
            work.track[i] = corners[(start + i) % 4];
        }
        work.hand = work.track[0];
        work
    }

    /// Each notch stores its centre and half-width. A second contact lies across the dial.
    pub fn dial(cut: usize, double: bool) -> Self {
        let side = if cut & 1 == 0 { 1.0 } else { -1.0 };
        let mut work = Self { last: if double { 2 } else { 1 }, ..Self::default() };
        work.track[1] = v2(side * (0.46 + 0.08 * ((cut / 2) % 4) as f32), DIAL_MARGIN);
        work.track[2] = v2(-side * (0.50 + 0.08 * ((cut / 3) % 3) as f32), DIAL_MARGIN);
        work.track[3] = v2(side * 0.35, DIAL_MARGIN);
        work
    }

    /// Turn the needle onto a contact, then let it settle without moving the control.
    pub fn tune(&mut self, pull: f32) -> bool {
        let notch = self.track[self.stop + 1];
        let matched = (self.hand.x - notch.x).abs() <= notch.z;
        if matched && pull.abs() < 0.05 {
            self.hand.z += DT / DIAL_STEADY;
            if self.hand.z >= 1.0 - f32::EPSILON {
                self.stop += 1;
                self.hand.z = 0.0;
            }
        } else {
            let rate = if matched { DIAL_SPEED * DIAL_DRAG } else { DIAL_SPEED };
            self.hand.x = clamp(self.hand.x + pull * rate * DT, -1.0, 1.0);
            self.hand.z = 0.0;
        }
        self.stop == self.last
    }

    /// The leads on the left are in order. Match them to the numbered
    /// sockets on the right. A line wrench bridges the whole bank.
    pub fn splice(pattern: usize, wrench: bool) -> Self {
        let mut work = Self { last: if wrench { 1 } else { LEADS }, ..Self::default() };
        if wrench {
            work.track[1] = v2(0.67, 0.0);
        } else {
            let mut sockets: [f32; LEADS] = std::array::from_fn(Self::lead);
            sockets.rotate_left(pattern % LEADS);
            if pattern % (2 * LEADS) >= LEADS {
                sockets.swap(0, 1);
            }
            for (i, z) in sockets.into_iter().enumerate() {
                work.track[i + 1] = v2(0.67, z);
            }
        }
        work.hand = work.next_lead();
        work
    }

    /// How high a lead hangs, from the top one down.
    fn lead(i: usize) -> f32 {
        ((LEADS - 1) as f32 * 0.5 - i as f32) * LEAD_GAP
    }

    fn next_lead(&self) -> V2 {
        v2(-0.67, if self.last == 1 { 0.0 } else { Self::lead(self.stop) })
    }

    pub fn connect(&mut self, motion: V2) -> bool {
        let stop = self.stop;
        let done = self.chip(motion);
        if !done && self.stop != stop {
            self.hand = self.next_lead();
        }
        done
    }

    /// Each layer of rock has a different fault. The pick starts at the centre.
    pub fn seam(vein: usize, left: i32, pos: V2) -> Self {
        let cut = vein * 5 + left as usize * 11 + pos.x as usize + pos.z as usize;
        let x = if cut & 1 == 0 { 1.0 } else { -1.0 };
        let z = if cut & 2 == 0 { 1.0 } else { -1.0 };
        let mut work = Self { last: BLOWS, ..Self::default() };
        work.track[1] = v2(x * (0.54 + 0.06 * ((cut / 4) % 3) as f32), z * 0.21);
        work.track[2] = v2(x * (0.09 - 0.09 * ((cut / 12) % 3) as f32), -z * 0.19);
        work.track[3] = v2(-x * 0.62, z * (0.10 + 0.05 * ((cut / 8) % 3) as f32));
        work.track[4] = v2(-x * (0.10 + 0.05 * ((cut / 6) % 3) as f32), z * 0.27);
        work
    }

    /// The point catches the bright spot on contact. Keep working to drive it through.
    pub fn chip(&mut self, motion: V2) -> bool {
        let target = self.track[self.stop + 1];
        if self.hand == target {
            self.bite += DT;
            if self.bite >= PICK_BITE {
                self.stop += 1;
                self.bite = 0.0;
            }
        } else {
            self.hand += motion * (PICK_SPEED * DT / motion.len().max(1.0));
            self.hand.x = clamp(self.hand.x, -0.84, 0.84);
            self.hand.z = clamp(self.hand.z, -0.35, 0.35);
            if self.hand.dist(target) <= PICK_RADIUS {
                self.hand = target;
            }
        }
        self.stop == self.last
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_keyway_opens_pull_by_pull_even_at_a_shallow_angle() {
        let mut layouts = Vec::new();
        for id in 0..256 {
            let pos = v2(1.0, 1.0);
            let mut work = Work::latch(id, pos);
            if !layouts.contains(&work.track) {
                layouts.push(work.track);
            }
            for stop in 1..work.track.len() {
                let along = (work.track[stop] - work.hand).norm();
                let pull = along * 0.75 + along.perp() * 0.4;
                for _ in 0..60 {
                    if work.stop == stop {
                        break;
                    }
                    let done = work.slide(pull);
                    assert_eq!(done, work.stop == work.track.len() - 1);
                }
                assert_eq!(work.hand, work.track[stop]);
            }
        }
        assert_eq!(layouts.len(), 12);
    }

    #[test]
    fn a_continuous_sweep_cannot_connect_but_a_short_reaction_delay_is_ok() {
        for cut in 0..24 {
            let mut swept = Work::dial(cut, true);
            let pull = swept.track[1].x.signum();
            for _ in 0..60 {
                swept.tune(pull);
            }
            assert_eq!(swept.stop, 0);
            assert_eq!(swept.hand.x, pull);
            for reaction_steps in [0, 6, 12, 18] {
                let mut dial = Work::dial(cut, true);
                for contact in 1..=dial.last {
                    let notch = dial.track[contact];
                    let pull = notch.x.signum();
                    for _ in 0..60 {
                        if (dial.hand.x - notch.x).abs() <= notch.z {
                            break;
                        }
                        dial.tune(pull);
                    }
                    for _ in 0..reaction_steps {
                        dial.tune(pull);
                    }
                    for _ in 0..30 {
                        if dial.stop == contact {
                            break;
                        }
                        assert_eq!(dial.tune(0.0), dial.stop == dial.last);
                    }
                    assert_eq!(dial.stop, contact);
                }
            }
        }
    }

    #[test]
    fn a_pick_can_catch_every_crystal_on_a_slightly_off_centre_swipe() {
        for vein in 0..72 {
            for drift in [-0.12, 0.0, 0.12] {
                let mut work = Work::seam(vein, 3, v2(40.0, 30.0));
                for pocket in 1..=work.last {
                    let toward = (work.track[pocket] - work.hand).norm();
                    let swipe = toward + toward.perp() * drift;
                    for _ in 0..60 {
                        let done = work.chip(swipe);
                        assert_eq!(done, work.stop == work.last);
                        if work.stop == pocket {
                            break;
                        }
                    }
                    assert_eq!(work.stop, pocket);
                    assert_eq!(work.hand, work.track[pocket]);
                }
            }
        }
    }
}
