//! The mine branches from the lift. Two arms leave the Shaft, each runs through a branch to a leaf,
//! and the caves between them hang from whichever region the seed picks. Most seeds also cut one
//! connection across from branch to branch, the only way round that does not pass the Shaft.

use super::Shape::*;
use super::{Door, EXCAVATION, MAINTENANCE, PROCESSING, QUARTERS, REFINERY, SECTORS, Shape, plan};
use crate::math::{Rng, V2, v2};
use crate::tuning::{CROSS_LINK, FORKED_BORE};

/// Shape, sector, ceiling height, fraction of raw rock.
pub(super) type Room = (Shape, u8, f32, f32);

pub(super) struct Layout {
    pub(super) rooms: Vec<Room>,
    pub(super) solids: Vec<Shape>,
    pub(super) doors: Vec<Door>,
    pub(super) machinery: [usize; 2],
    /// The region each one hangs from on the way to the lift, and the link across the branches if any.
    pub(super) parent: [usize; SECTORS],
    pub(super) cross: Option<(usize, usize)>,
}

impl Layout {
    pub(super) fn carve(rng: &mut Rng) -> Self {
        let presses = rng.below(plan::PRESSES.len());
        let tanks = rng.below(plan::TANKS.len());
        let mut mine = Self {
            rooms: plan::rooms(),
            solids: [plan::PRESSES[presses], plan::TANKS[tanks]].concat(),
            doors: plan::SHAFT_DOORS.to_vec(),
            machinery: [presses, tanks],
            parent: [0, MAINTENANCE, QUARTERS, 0, 0, 0],
            cross: None,
        };
        for west in [true, false] {
            mine.arm(rng, west);
            mine.workshop(rng, west);
            mine.plant(rng, west);
        }
        let mut branches = [[MAINTENANCE, PROCESSING], [QUARTERS, REFINERY]];
        rng.shuffle(&mut branches);
        mine.parent[EXCAVATION] = branches[0][rng.below(2)];
        if rng.chance(CROSS_LINK) {
            mine.cross = Some(if rng.below(2) == 0 { (EXCAVATION, branches[1][rng.below(2)]) } else { (PROCESSING, REFINERY) });
        }
        if mine.cross == Some((PROCESSING, REFINERY)) {
            // The two raw cuts break into each other.
            mine.rooms.push((Bore(43.0, 17.0, 53.5, 17.0, 1.7), 1, 2.6, 1.0));
        }
        mine.excavate(rng);
        mine
    }

    /// From the Shaft's arch to the first room, and out of that into the bays by two doors.
    fn arm(&mut self, rng: &mut Rng, west: bool) {
        let (sector, frame, pillar, left, right, bays, room) =
            if west { (3, 28.1, 18.5, 12.5, 24.5, [54.0, 55.0], 57.0) } else { (4, 67.9, 77.5, 72.0, 83.0, [52.0, 52.0], 56.0) };
        self.doors.push((frame, 60.0, 2.0, true));
        let z = room + 3.5 + rng.below(2) as f32;
        self.solids.push(Rect(pillar - 1.0, z - 1.0, pillar + 1.0, z + 1.0));
        for (x, top) in [(left, bays[0]), (right, bays[1])] {
            self.passage(sector, x, top, room, (top + room) / 2.0);
        }
    }

    fn passage(&mut self, sector: u8, x: f32, top: f32, bottom: f32, frame: f32) {
        self.rooms.push((Rect(x - 1.5, top, x + 1.5, bottom), sector, 2.8, 0.0));
        self.doors.push((x, frame, 1.5, false));
    }

    fn workshop(&mut self, rng: &mut Rng, west: bool) {
        let (sector, hall, left, right, link) = if west { (3, 45.0, 12.5, 24.5, 18.0) } else { (4, 43.0, 72.0, 83.0, 77.0) };
        // Two bays and a common hall, with at least two of three doors.
        let closed = rng.below(4);
        if closed != 0 {
            self.passage(sector, left, hall, hall + 2.0, hall + 1.0);
        }
        if closed != 1 {
            self.passage(sector, right, hall, hall + 2.0, hall + 1.0);
        }
        if closed != 2 {
            let z = hall + 4.5 + rng.below(3) as f32;
            self.rooms.push((Rect(link - 1.0, z - 1.25, link + 1.0, z + 1.25), sector, 2.7, 0.0));
            self.doors.push((link, z, 1.25, true));
        }
        if west {
            self.solids.push(Rect(17.0, 42.5, 19.0, 45.0));
            self.solids.push(Rect(23.5, 50.25, 25.5, 51.75));
        }
    }

    /// Up through the annex to the plant at the end of the arm, and a raw cut behind it.
    fn plant(&mut self, rng: &mut Rng, west: bool) {
        let (sector, bottom, hall) = if west { (1, 24.0, 38.0) } else { (2, 22.0, 37.0) };
        let centre = [15.5, 21.0, 25.5][rng.below(3)];
        let x = if west { centre } else { 96.0 - centre };
        let offset = if rng.below(2) == 0 { -2.25 } else { 2.25 };
        self.rooms.push((Rect(x - 5.0, bottom + 2.0, x + 5.0, 32.0), sector, 3.3, 0.0));
        self.passage(sector, x + offset, bottom, bottom + 2.0, bottom + 1.0);
        if !west {
            self.solids.push(Rect(x - 1.0, 27.0, x + 1.0, 29.0));
        }
        self.passage(sector + 2, x - offset, 32.0, hall, hall - 0.8);
        // The cut behind the machines.
        let z = 15.0 + rng.below(4) as f32;
        let (mouth, end) = if west { (33.0, 41.0) } else { (63.0, 55.0) };
        self.rooms.push((Bore(mouth, z, end, 17.0, 1.9), sector, 2.7, 1.0));
    }

    fn excavate(&mut self, rng: &mut Rng) {
        const CAVES: u8 = EXCAVATION as u8;
        let middle = v2(48.0, 37.5);
        // Clockwise from the north west.
        let mut around = |x: f32, z: f32| v2(x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8));
        let pockets = [around(38.2, 28.8), around(57.8, 28.8), around(57.8, 46.0), around(38.2, 46.0)];
        let turn = if rng.below(2) == 0 { -1.0 } else { 1.0 };
        for (x, z, r) in [(turn, -3.0, 1.2), (-turn * 3.6, 0.6, 1.6), (turn * 3.8, 2.6, 1.4)] {
            self.solids.push(Disc(middle.x + x, middle.z + z, r));
        }
        let mut bore = |a: V2, b: V2, r: f32| self.rooms.push((Bore(a.x, a.z, b.x, b.z, r), CAVES, 2.8, 1.0));
        // One pocket is only reached round the outside, from both its neighbours.
        let apart = rng.below(4);
        for (i, &at) in pockets.iter().enumerate() {
            if i != apart {
                bore(at, middle, 2.2);
            }
            let next = (i + 1) % 4;
            if i == apart || next == apart || rng.chance(FORKED_BORE) {
                bore(at, pockets[next], 2.0);
            }
        }
        let across = self.cross.filter(|c| c.0 == EXCAVATION).map(|c| c.1);
        for from in [Some(self.parent[EXCAVATION]), across].into_iter().flatten() {
            let (at, to) = match from {
                MAINTENANCE => (v2(26.5, 41.5), pockets[if rng.below(2) == 0 { 0 } else { 3 }]),
                QUARTERS => (v2(69.5, 40.0), pockets[if rng.below(2) == 0 { 1 } else { 2 }]),
                PROCESSING => (v2(32.6, 22.0), pockets[0]),
                _ => (v2(63.4, 20.4), pockets[1]),
            };
            bore(at, to, 1.9);
        }
        self.rooms.extend(pockets.map(|p| (Disc(p.x, p.z, 4.9), CAVES, 2.9, 1.0)));
    }
}
