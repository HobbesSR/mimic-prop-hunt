//! Each side of the mine runs from the north gallery to the bottom of Excavation.
//! Carve both sides with one missing link around the outside. The remaining long
//! way around still connects every wing even with a hunter guarding one spoke.

use super::Shape::*;
use super::{Door, Shape};
use crate::math::Rng;
use crate::tuning::{FORKED_BORE, SHAFT_BYPASS};

/// Shape, sector, ceiling height, fraction of raw rock.
pub(super) type Room = (Shape, u8, f32, f32);

pub(super) struct Layout {
    pub(super) rooms: Vec<Room>,
    pub(super) solids: Vec<Shape>,
    pub(super) doors: Vec<Door>,
}

#[derive(Clone, Copy, PartialEq)]
enum Link {
    Gallery,
    Annex,
    Descent,
    Caves,
}

impl Layout {
    pub(super) fn carve(rng: &mut Rng) -> Self {
        // Keep the gate, three services and four main arches as landmarks.
        let mut mine = Self {
            rooms: vec![
                (Disc(48.0, 40.0, 9.5), 0, 6.2, 0.0),
                (Rect(46.0, 21.5, 50.0, 32.0), 0, 3.0, 0.0),
                (Rect(27.5, 38.0, 40.0, 42.0), 3, 3.0, 0.0),
                (Rect(56.0, 38.0, 68.5, 42.0), 4, 3.0, 0.0),
                (Rect(46.0, 48.0, 50.0, 59.0), 5, 3.0, 0.4),
                // The gallery, Processing and Refinery.
                (Rect(40.0, 13.0, 48.0, 22.0), 1, 3.6, 0.0),
                (Rect(48.0, 13.0, 56.0, 22.0), 2, 3.6, 0.0),
                (Rect(10.0, 8.0, 34.0, 24.0), 1, 4.6, 0.0),
                (Rect(62.0, 8.0, 86.0, 22.0), 2, 5.4, 0.0),
                // Maintenance and Quarters.
                (Rect(8.0, 38.0, 28.0, 45.0), 3, 3.4, 0.0),
                (Rect(8.0, 47.0, 17.0, 54.0), 3, 3.0, 0.0),
                (Rect(19.0, 47.0, 30.0, 55.0), 3, 3.4, 0.0),
                (Rect(68.0, 37.0, 90.0, 43.0), 4, 3.1, 0.0),
                (Rect(68.0, 45.0, 76.0, 52.0), 4, 3.0, 0.0),
                (Rect(78.0, 45.0, 88.0, 52.0), 4, 3.0, 0.0),
                (Disc(48.0, 66.0, 8.5), 5, 3.0, 1.0),
            ],
            solids: vec![],
            doors: vec![(48.0, 30.9, 2.0, false), (38.9, 40.0, 2.0, true), (57.1, 40.0, 2.0, true), (48.0, 49.1, 2.0, false)],
        };
        mine.machinery(rng);
        let break_west = rng.below(2) == 0;
        let broken = [Link::Gallery, Link::Annex, Link::Descent, Link::Caves][rng.below(4)];
        for west in [true, false] {
            let gap = (west == break_west).then_some(broken);
            mine.plant(rng, west, gap);
            mine.workshop(rng, west);
            mine.excavate(rng, west, gap);
        }
        // Cut across the two quadrants free of the manifold and resupply station.
        if rng.chance(SHAFT_BYPASS) {
            mine.rooms.push((Bore(41.0, 33.0, 32.0, 22.5, 1.9), 1, 2.7, 1.0));
        }
        mine
    }

    fn machinery(&mut self, rng: &mut Rng) {
        // Turning the presses changes the long sights from the two entrances.
        self.solids.extend(match rng.below(3) {
            0 => [Rect(15.0, 12.5, 24.0, 14.5), Rect(15.0, 18.0, 21.0, 20.0), Rect(27.0, 12.0, 29.0, 19.0)],
            1 => [Rect(15.0, 14.0, 17.0, 20.0), Rect(21.0, 11.0, 23.0, 17.0), Rect(26.0, 16.0, 28.0, 21.0)],
            _ => [Rect(14.0, 12.0, 20.0, 14.0), Rect(18.0, 17.5, 26.0, 20.0), Rect(24.0, 11.0, 30.0, 13.5)],
        });
        match rng.below(3) {
            0 => self.solids.extend([Disc(68.0, 14.5, 2.0), Disc(74.0, 15.5, 2.0), Disc(80.0, 14.5, 2.0)]),
            1 => self.solids.extend([Disc(68.5, 16.5, 2.3), Disc(74.0, 12.5, 1.7), Disc(79.5, 16.5, 2.3)]),
            _ => self.solids.extend([Disc(69.0, 15.0, 3.0), Disc(79.0, 15.0, 3.0)]),
        }
        // Split the south chamber without obstructing the sector node.
        let turn = if rng.below(2) == 0 { -1.0 } else { 1.0 };
        self.solids.extend([Disc(48.0 + turn, 63.0, 1.2), Disc(48.0 - turn * 4.0, 67.0, 1.7), Disc(48.0 + turn * 4.0, 69.5, 1.5)]);
    }

    fn plant(&mut self, rng: &mut Rng, west: bool, gap: Option<Link>) {
        let (sector, bottom, hall) = if west { (1, 24.0, 38.0) } else { (2, 22.0, 37.0) };
        if gap != Some(Link::Gallery) {
            let z = 15.0 + rng.below(5) as f32;
            let (x0, x1) = if west { (34.0, 40.0) } else { (56.0, 62.0) };
            self.rooms.push((Rect(x0, z - 2.0, x1, z + 2.0), sector, 3.0, 0.0));
            self.doors.push((if west { x0 } else { x1 }, z, 2.0, true));
        }
        // Slide the annex between the inside and outside ends of the plant.
        let centre = [15.5, 21.0, 26.5][rng.below(3)];
        let x = if west { centre } else { 96.0 - centre };
        let offset = if rng.below(2) == 0 { -2.25 } else { 2.25 };
        self.rooms.push((Rect(x - 5.0, bottom + 2.0, x + 5.0, 32.0), sector, 3.3, 0.0));
        self.passage(sector, x + offset, bottom, bottom + 2.0, bottom + 1.0);
        if !west {
            self.solids.push(Rect(x - 1.0, 27.0, x + 1.0, 29.0));
        }
        if gap != Some(Link::Annex) {
            let door = if west { (x - offset).min(26.0) } else { (x - offset).max(70.0) };
            self.passage(sector + 2, door, 32.0, hall, hall - 0.8);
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

    fn excavate(&mut self, rng: &mut Rng, west: bool, gap: Option<Link>) {
        // Work in distances from the outside wall, mirrored on the east.
        let x = |metres: f32| if west { metres } else { 96.0 - metres };
        let outer = 64.0 + rng.below(6) as f32;
        let inner = 64.0 + rng.below(5) as f32;
        let pocket = 63.0 + rng.below(8) as f32;
        self.rooms.extend([(Disc(x(16.0), outer, 5.5), 5, 2.8, 1.0), (Disc(x(22.5), pocket, 5.75), 5, 2.8, 1.0), (Disc(x(29.0), inner, 6.5), 5, 2.9, 1.0)]);
        self.solids.push(Disc(x(24.5), pocket, 1.5));

        if gap != Some(Link::Descent) {
            let outside = rng.below(2) == 0;
            let both = rng.chance(FORKED_BORE);
            if outside || both {
                let (mouth, z) = if west { (12.5, 53.0) } else { (83.0, 51.0) };
                self.rooms.push((Bore(mouth, z, x(16.0), outer, 1.9), 5, 2.7, 1.0));
            }
            if !outside || both {
                let (mouth, z) = if west { (25.0, 54.0) } else { (72.0, 51.0) };
                self.rooms.push((Bore(mouth, z, x(29.0), inner, 2.0), 5, 2.7, 1.0));
            }
        }

        if gap != Some(Link::Caves) {
            let low = rng.below(2) == 0;
            let fork = rng.chance(FORKED_BORE);
            for lower in [false, true] {
                if fork || lower == low {
                    let bend = if lower { 70.0 } else { 60.0 } + rng.below(3) as f32;
                    let end = if lower { 69.0 } else { 63.0 };
                    self.rooms.extend([
                        (Bore(x(30.0), inner, x(38.0), bend, 2.5), 5, 2.8, 1.0),
                        (Disc(x(38.0), bend, 4.0), 5, 3.2, 1.0),
                        (Bore(x(38.0), bend, x(44.0), end, 2.5), 5, 2.8, 1.0),
                    ]);
                }
            }
        }
        if !west && rng.chance(SHAFT_BYPASS) {
            let turn = 60.0 + rng.below(4) as f32;
            self.rooms.extend([(Bore(54.0, 46.0, turn, 56.0, 1.9), 5, 2.7, 1.0), (Bore(turn, 56.0, 66.0, inner, 2.0), 5, 2.7, 1.0)]);
        }
    }
}
