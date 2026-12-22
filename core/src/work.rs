//! Mechanisms seen up close. The core owns both the layout and the moving parts.
//! Coordinates run right and up from the middle of the work surface.
use crate::math::*;
use crate::sim::DT;
use crate::tuning::HAND_SPEED;

#[derive(Clone, Copy, Default, Debug)]
pub struct Work {
    pub track: [V2; 6],
    pub hand: V2,
    pub stop: usize,
}

impl Work {
    /// Cut the same keyway every time somebody tries this lid. Never consume match randomness.
    pub fn latch(handle: usize, pos: V2) -> Self {
        let cut = handle + pos.x as usize + 3 * pos.z as usize;
        let x = if cut & 1 == 0 { 1.0 } else { -1.0 };
        let z = if cut & 2 == 0 { 1.0 } else { -1.0 };
        let (a, b, middle, end) = match (cut / 4) % 3 {
            0 => (0.44, -0.44, 0.0, -0.32),
            1 => (-0.36, 0.36, -0.32, 0.32),
            _ => (-0.36, 0.36, 0.0, -0.32),
        };
        let track = [
            v2(-0.82 * x, 0.32 * z),
            v2(a * x, 0.32 * z),
            v2(a * x, middle * z),
            v2(b * x, middle * z),
            v2(b * x, end * z),
            v2(0.82 * x, end * z),
        ];
        Self { track, hand: track[0], stop: 0 }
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
        self.stop == self.track.len() - 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_keyway_opens_with_five_pulls_even_at_a_shallow_angle() {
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
}
