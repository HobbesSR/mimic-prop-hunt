//! Every shift digs a different mine to the same idea. The lift stands against a wall in a room with
//! one way out. A trunk runs from there to the big diggings at the far end. Two rooms open off each
//! side of it, and further rooms hang from those: the near pair double back beside the lift room, the
//! far pair fork. A few rough cuts may join rooms that the halls do not.
//!
//! The west side is planned first and the east is the same procedure in a mirror. `Self::draft` gives
//! up as soon as something does not fit, and `carve` starts it again.

use super::Shape::*;
use super::{CELL, Door, EXCAVATION, Fitting, LIFT, MAINTENANCE, PROCESSING, QUARTERS, REFINERY, SECTORS, Shape, WIDTH, plan};
use crate::math::{Rng, V2, clamp, v2};
use crate::tuning::{DUG_ROOM, FORKED_BORE, MOST_LINKS, SCRAPE, SCRAPE_THROUGH, SECOND_ROOM};

/// Shape, sector, ceiling height, fraction of raw rock, rooms to cross from the lift.
pub(super) type Room = (Shape, u8, f32, f32, u8);

/// The lift room, as art/level.blend has it.
const LIFT_ROOM: Plot = Plot { x0: 38.0, z0: 6.0, x1: 58.0, z1: 20.0 };
/// The trunk's walls, where it leaves the lift room and where it reaches the diggings.
const TRUNK: Plot = Plot { x0: 45.5, z0: 19.6, x1: 50.5, z1: 59.0 };
/// Side rooms keep between these, clear of the lift room and the diggings.
const NEAR: f32 = 22.5;
const FAR: f32 = 54.0;
/// The least rock left between two rooms.
const ROCK: f32 = 2.4;
/// Half the width of a hall, and of a rough cut.
const HALL: f32 = 1.5;
const CUT: f32 = 1.6;
const CEILING: [f32; SECTORS] = [3.4, 4.6, 5.4, 3.4, 3.1, 3.0];
/// The middle of the halls that the presses and the tanks were drawn in.
const DRAWN: [V2; 2] = [v2(22.0, 16.0), v2(74.0, 15.0)];

/// Half the width of the way into a scrape.
const SCRAPE_WAY: f32 = 1.45;

/// A way through the rock between two rooms, and the part of it that lies in neither.
struct Cut {
    sectors: (usize, usize),
    from: V2,
    to: V2,
    line: Vec<V2>,
}

#[derive(Clone, Copy)]
struct Plot {
    x0: f32,
    z0: f32,
    x1: f32,
    z1: f32,
}

impl Plot {
    fn around(p: V2, r: f32) -> Self {
        Self { x0: p.x - r, z0: p.z - r, x1: p.x + r, z1: p.z + r }
    }
    fn middle(self) -> V2 {
        v2((self.x0 + self.x1) * 0.5, (self.z0 + self.z1) * 0.5)
    }
    /// Metres from a point to the edge, or 0 inside.
    fn away(self, p: V2) -> f32 {
        v2((self.x0 - p.x).max(p.x - self.x1).max(0.0), (self.z0 - p.z).max(p.z - self.z1).max(0.0)).len()
    }
    fn apart(self, o: Plot, gap: f32) -> bool {
        self.x0 - o.x1 >= gap || o.x0 - self.x1 >= gap || self.z0 - o.z1 >= gap || o.z0 - self.z1 >= gap
    }
    fn mirrored(self) -> Self {
        Self { x0: WIDTH - self.x1, x1: WIDTH - self.x0, ..self }
    }
    /// The nearest point to `p` that keeps `inset` from the walls.
    fn toward(self, p: V2, inset: f32) -> V2 {
        v2(clamp(p.x, self.x0 + inset, self.x1 - inset), clamp(p.z, self.z0 + inset, self.z1 - inset))
    }
    fn rect(self) -> Shape {
        Rect(self.x0, self.z0, self.x1, self.z1)
    }
}

struct Chamber {
    plot: Plot,
    sector: usize,
    dug: bool,
    /// The room it opens off, if that is not the trunk.
    from: Option<usize>,
}

/// Where a room lies from the one it hangs from.
#[derive(Clone, Copy, PartialEq)]
enum Way {
    Back,
    Out,
    On,
}

pub(super) struct Layout {
    pub(super) rooms: Vec<Room>,
    pub(super) solids: Vec<Shape>,
    pub(super) doors: Vec<Door>,
    /// Which bank of presses and of tanks, and how far each stands from where it was drawn.
    pub(super) banks: [(usize, V2); 2],
    pub(super) machines: [V2; SECTORS],
    /// Where each region opens onto the trunk.
    pub(super) mouths: [V2; SECTORS],
    /// Regions that a rough cut joins behind the trunk's back.
    pub(super) cross: Vec<(usize, usize)>,
    pub(super) fittings: Vec<Fitting>,
    /// The hollows at the ends of the branches, each with a radius.
    pub(super) scrapes: Vec<(V2, f32)>,
    /// The way into each, from just inside the room it was dug from to its middle.
    pub(super) crawls: Vec<(V2, V2)>,
    chambers: Vec<Chamber>,
    /// Halls and cuts, which open floor has to stay clear of.
    ways: Vec<Plot>,
}

impl Layout {
    pub(super) fn carve(rng: &mut Rng) -> Self {
        loop {
            if let Some(mine) = Self::draft(rng) {
                return mine;
            }
        }
    }

    /// The room nearest the lift on one side of the trunk, and the region it belongs to.
    pub(super) fn first_room(&self, east: bool) -> (usize, Shape) {
        self.chambers.iter()
            .filter(|c| c.from.is_none() && c.sector != EXCAVATION && (c.plot.x0 > LIFT.x) == east)
            .min_by(|a, b| a.plot.z0.total_cmp(&b.plot.z0))
            .map(|c| (c.sector, c.plot.rect())).unwrap()
    }

    fn draft(rng: &mut Rng) -> Option<Self> {
        let mut mine = Self {
            rooms: plan::rooms(),
            solids: vec![],
            doors: plan::LIFT_DOORS.to_vec(),
            banks: [(rng.below(plan::PRESSES.len()), v2(0.0, 0.0)), (rng.below(plan::TANKS.len()), v2(0.0, 0.0))],
            machines: [LIFT; SECTORS],
            mouths: [v2(48.0, TRUNK.z0); SECTORS],
            cross: vec![],
            fittings: vec![],
            scrapes: vec![],
            crawls: vec![],
            chambers: vec![],
            ways: vec![],
        };
        // Jambs bring the trunk in to the width of a frame at either end.
        for (z0, z1) in [(20.1, 21.3), (56.6, 57.8)] {
            mine.solids.extend([Rect(45.0, z0, 46.0, z1), Rect(50.0, z0, 51.0, z1)]);
        }
        // Two lengths, so that its lamps can fade on the way.
        let half = 39.0;
        mine.rooms.push((Plot { z1: half, ..TRUNK }.rect(), 0, CEILING[0], 0.0, 1));
        mine.rooms.push((Plot { z0: half, ..TRUNK }.rect(), 0, CEILING[0], 0.0, 2));
        mine.diggings(rng);
        // The two long halls never share a side. Either can be the near one.
        let (mut long, mut short) = ([PROCESSING, REFINERY], [MAINTENANCE, QUARTERS]);
        rng.shuffle(&mut long);
        rng.shuffle(&mut short);
        for side in 0..2 {
            let mut pair = [long[side], short[side]];
            rng.shuffle(&mut pair);
            mine.side(rng, side == 1, pair)?;
        }
        let built = mine.chambers.len();
        mine.scrapes(rng);
        mine.cuts(rng);
        for i in 0..built {
            mine.furnish(rng, i);
        }
        mine.fit_out(rng)?;
        Some(mine)
    }

    /// The big workings that the trunk runs out into.
    fn diggings(&mut self, rng: &mut Rng) {
        const CAVES: u8 = EXCAVATION as u8;
        self.mouths[EXCAVATION] = v2(48.0, 57.0);
        self.doors.push((48.0, 57.2, 2.0, false));
        let middle = v2(48.0 + rng.range(-2.0, 2.0), 66.0);
        let big = rng.range(7.2, 8.4);
        // Clockwise from the north west: where each may lie, and how large it is.
        let pockets = [(35.0, 63.0, -1.0), (61.0, 63.0, 1.0), (59.0, 71.0, 1.0), (37.0, 71.0, -1.0)]
            .map(|(x, z, out)| (v2(x + out * rng.range(-3.0, 3.6), z + rng.range(-1.2, 1.4)), rng.range(3.7, 5.7)));
        let turn = if rng.below(2) == 0 { -1.0 } else { 1.0 };
        for (x, z, r) in [(turn * 1.4, -1.6, 1.2), (-turn * 3.8, 1.2, 1.6), (turn * 3.6, 3.0, 1.4)] {
            self.solids.push(Disc(middle.x + x, middle.z + z, r));
        }
        self.rooms.push((Disc(middle.x, middle.z, big), CAVES, CEILING[EXCAVATION], 1.0, 3));
        self.machines[EXCAVATION] = v2(middle.x, middle.z + big);
        self.chambers.push(Chamber { plot: Plot::around(middle, big), sector: EXCAVATION, dug: true, from: None });
        // One pocket is only reached round the outside, from both its neighbours.
        let apart = rng.below(4);
        for (i, &(at, _)) in pockets.iter().enumerate() {
            let mut bore = |b: V2, r: f32| self.rooms.push((Bore(at.x, at.z, b.x, b.z, r), CAVES, 2.8, 1.0, 3));
            if i != apart {
                bore(middle, 2.2);
            }
            let next = (i + 1) % 4;
            if i == apart || next == apart || rng.chance(FORKED_BORE) {
                bore(pockets[next].0, 2.0);
            }
        }
        for (at, r) in pockets {
            self.rooms.push((Disc(at.x, at.z, r), CAVES, 2.9, 1.0, 3));
            self.chambers.push(Chamber { plot: Plot::around(at, r), sector: EXCAVATION, dug: true, from: Some(0) });
        }
    }

    /// Two rooms off one side of the trunk, and the rooms behind them.
    fn side(&mut self, rng: &mut Rng, east: bool, pair: [usize; 2]) -> Option<()> {
        let size = pair.map(|s| match s {
            PROCESSING => (22.0, 14.0),
            REFINERY => (22.0, 13.0),
            _ => (rng.range(13.0, 18.0), rng.range(10.0, 12.0)),
        });
        let near = NEAR + rng.range(0.0, FAR - NEAR - ROCK - size[0].1 - size[1].1);
        let far = rng.range(near + size[0].1 + ROCK, FAR - size[1].1);
        let mut hubs = [0; 2];
        for (k, (z0, (w, d))) in [near, far].into_iter().zip(size).enumerate() {
            let s = pair[k];
            let x1 = TRUNK.x0 - rng.range(2.8, if w > 20.0 { 4.8 } else { 7.0 });
            let plot = Plot { x0: x1 - w, z0, x1, z1: z0 + d };
            let z = rng.range(z0 + 2.6, z0 + d - 2.6);
            hubs[k] = self.chamber(plot, s, false, None, east);
            self.mouths[s] = v2(48.0, z);
            self.hall(Plot { x0: x1 - 0.4, z0: z - 2.0, x1: TRUNK.x0 + 0.4, z1: z + 2.0 }, s, 2, east);
            self.door(TRUNK.x0 - 0.9, z, 2.0, true, east);
            if s == PROCESSING || s == REFINERY {
                // By whole cells of the distance field, so the rock behind the metal keeps its shape.
                let snap = |v: f32| (v / CELL).round() * CELL;
                let by = self.chambers[hubs[k]].plot.middle() - DRAWN[s - 1];
                let by = v2(snap(by.x), snap(by.z));
                self.banks[s - 1].1 = by;
                let bank = self.banks[s - 1].0;
                let shapes = if s == PROCESSING { plan::PRESSES[bank] } else { plan::TANKS[bank] };
                self.solids.extend(shapes.iter().map(|s| s.moved(by)));
            }
        }
        // The first always turns back, or the ground beside the lift room would stay solid.
        self.branch(rng, hubs[0], Way::Back, east)?;
        if rng.chance(SECOND_ROOM) {
            let _ = self.branch(rng, hubs[0], Way::Out, east);
        }
        let mut ways = [Way::On, Way::Out];
        rng.shuffle(&mut ways);
        self.branch(rng, hubs[1], ways[0], east)?;
        if rng.chance(SECOND_ROOM) {
            let _ = self.branch(rng, hubs[1], ways[1], east);
        }
        Some(())
    }

    /// Hang another room from this one, at the end of its own hall. Planned as if on the west side.
    fn branch(&mut self, rng: &mut Rng, hub: usize, way: Way, east: bool) -> Option<()> {
        let side = |p: Plot| if east { p.mirrored() } else { p };
        let from = side(self.chambers[hub].plot);
        let sector = self.chambers[hub].sector;
        let dug = rng.chance(DUG_ROOM);
        for _ in 0..60 {
            let (w, d) = if dug { let r = rng.range(9.6, 12.0); (r, r) } else { (rng.range(9.0, 14.0), rng.range(8.0, 12.0)) };
            let gap = rng.range(3.4, 7.0);
            let (x0, z0) = match way {
                Way::Back => (rng.range(from.x0 - w + 5.0, from.x1 - 5.0), from.z0 - gap - d),
                Way::On => (rng.range(from.x0 - w + 5.0, from.x1 - 5.0), from.z1 + gap),
                Way::Out => (from.x0 - gap - w, rng.range(from.z0 - d - 4.0, from.z1 + 4.0)),
            };
            let plot = Plot { x0, z0, x1: x0 + w, z1: z0 + d };
            if plot.x0 < 4.5 || plot.z0 < 6.0 || plot.z1 > 76.5 {
                continue;
            }
            let Some((halls, frame)) = Self::lead(rng, from, plot, dug) else { continue };
            // Room for both among everything dug so far, but for the wall the hall opens through.
            let clear = |p: Plot, gap: f32, skip: usize| {
                p.apart(LIFT_ROOM, gap) && p.apart(TRUNK, gap)
                    && self.chambers.iter().enumerate().all(|(i, c)| i == skip || p.apart(side(c.plot), gap))
                    && self.ways.iter().all(|&h| p.apart(side(h), gap.min(1.6)))
            };
            if !clear(plot, ROCK, usize::MAX) || !halls.iter().all(|&h| clear(h, 1.5, hub)) {
                continue;
            }
            self.chamber(plot, sector, dug, Some(hub), east);
            for h in halls {
                self.hall(h, sector, 3, east);
            }
            self.door(frame.0, frame.1, HALL, frame.2, east);
            return Some(());
        }
        None
    }

    /// The hall from one room to the next: straight where they face each other, or round one corner.
    fn lead(rng: &mut Rng, a: Plot, b: Plot, dug: bool) -> Option<(Vec<Plot>, (f32, f32, bool))> {
        // Rock is round. Aim for the middle of it.
        let into = if dug { 3.0 } else { 0.4 };
        let mut along = |lo: f32, hi: f32, middle: f32| {
            let (lo, hi) = if dug { (lo.max(middle - 1.0), hi.min(middle + 1.0)) } else { (lo, hi) };
            (lo + 0.1 < hi).then(|| rng.range(lo, hi))
        };
        let inset = HALL + 0.7;
        if let Some(x) = along(a.x0.max(b.x0) + inset, a.x1.min(b.x1) - inset, b.middle().x) {
            let (z0, z1, frame) = if b.z0 > a.z1 { (a.z1 - 0.4, b.z0 + into, a.z1 + 0.9) } else { (b.z1 - into, a.z0 + 0.4, a.z0 - 0.9) };
            return Some((vec![Plot { x0: x - HALL, z0, x1: x + HALL, z1 }], (x, frame, false)));
        }
        if let Some(z) = along(a.z0.max(b.z0) + inset, a.z1.min(b.z1) - inset, b.middle().z) {
            return Some((vec![Plot { x0: b.x1 - into, z0: z - HALL, x1: a.x0 + 0.4, z1: z + HALL }], (a.x0 - 0.9, z, true)));
        }
        // Out through the side, then up or down into the end of it.
        let x = b.middle().x;
        let below = b.z0 > a.z0;
        let z = if below { a.z1 - inset } else { a.z0 + inset };
        if x + HALL + 1.8 > a.x0 || (if below { b.z0 - z } else { z - b.z1 }) < HALL + 1.0 {
            return None;
        }
        let across = Plot { x0: x - HALL, z0: z - HALL, x1: a.x0 + 0.4, z1: z + HALL };
        let (z0, z1) = if below { (z - HALL, b.z0 + into) } else { (b.z1 - into, z + HALL) };
        Some((vec![across, Plot { x0: x - HALL, z0, x1: x + HALL, z1 }], (a.x0 - 0.9, z, true)))
    }

    fn chamber(&mut self, plot: Plot, sector: usize, dug: bool, from: Option<usize>, east: bool) -> usize {
        let plot = if east { plot.mirrored() } else { plot };
        let depth = if from.is_some() { 3 } else { 2 };
        let at = plot.middle();
        if dug {
            self.rooms.push((Disc(at.x, at.z, (plot.x1 - plot.x0) * 0.5), sector as u8, 3.0, 1.0, depth));
        } else {
            let height = if from.is_some() { CEILING[sector].min(3.4) - 0.2 } else { CEILING[sector] };
            self.rooms.push((plot.rect(), sector as u8, height, 0.0, depth));
        }
        self.chambers.push(Chamber { plot, sector, dug, from });
        self.chambers.len() - 1
    }

    fn hall(&mut self, plot: Plot, sector: usize, depth: u8, east: bool) {
        let plot = if east { plot.mirrored() } else { plot };
        self.rooms.push((plot.rect(), sector as u8, 2.9, 0.0, depth));
        self.ways.push(plot);
    }

    fn door(&mut self, x: f32, z: f32, half: f32, along_x: bool, east: bool) {
        self.doors.push((if east { WIDTH - x } else { x }, z, half, along_x));
    }

    /// Small workings off the ends of the branches, where somebody followed a seam out through the back
    /// wall. Now and then one of them came out into another room.
    fn scrapes(&mut self, rng: &mut Rng) {
        let leaves: Vec<usize> = (0..self.chambers.len())
            .filter(|&i| self.chambers[i].sector != EXCAVATION && self.chambers[i].from.is_some() && !self.chambers.iter().any(|c| c.from == Some(i)))
            .collect();
        for i in leaves {
            if !rng.chance(SCRAPE) {
                continue;
            }
            let Some((from, at, r)) = (0..60).find_map(|_| self.scrape(rng, i)) else { continue };
            let sector = self.chambers[i].sector;
            self.rooms.push((Bore(from.x, from.z, at.x, at.z, SCRAPE_WAY), sector as u8, 2.6, 1.0, 3));
            self.rooms.push((Disc(at.x, at.z, r), sector as u8, 2.7, 1.0, 3));
            // Not its middle: a cut may still come in on the far side of it.
            self.ways.extend((0..4).map(|k| Plot::around(from + (at - from) * (k as f32 * 0.2), SCRAPE_WAY)));
            let j = self.chambers.len();
            self.chambers.push(Chamber { plot: Plot::around(at, r), sector, dug: true, from: Some(i) });
            self.scrapes.push((at, r));
            let Chamber { plot, dug, .. } = self.chambers[i];
            let inside = if dug { ((plot.x1 - plot.x0) * 0.5 - 1.2).max(0.0) } else { 0.0 };
            self.crawls.push((from + (at - from).norm() * inside, at));
            if rng.chance(SCRAPE_THROUGH) {
                let through = (0..j).filter(|&k| k != i).filter_map(|k| self.cut(k, j))
                    .min_by(|a, b| a.line.len().cmp(&b.line.len()));
                if let Some(cut) = through { self.dig(&cut); }
            }
        }
    }

    /// One try at a passage out through a room's wall, and the hollow at the end of it.
    fn scrape(&self, rng: &mut Rng, i: usize) -> Option<(V2, V2, f32)> {
        let Chamber { plot: p, dug, .. } = self.chambers[i];
        let (out, inset) = (rng.below(4), 2.4);
        let (x, z) = (rng.range(p.x0 + inset, p.x1 - inset), rng.range(p.z0 + inset, p.z1 - inset));
        let (wall, n) = [(v2(p.x0, z), v2(-1.0, 0.0)), (v2(p.x1, z), v2(1.0, 0.0)), (v2(x, p.z0), v2(0.0, -1.0)), (v2(x, p.z1), v2(0.0, 1.0))][out];
        let from = if dug { p.middle() } else { wall - n * 0.8 };
        let r = rng.range(2.5, 3.4);
        let at = wall + (n + n.perp() * rng.range(-0.6, 0.6)).norm() * (r + rng.range(2.6, 5.5));
        let apart = |q: V2, r: f32| {
            LIFT_ROOM.away(q) > r + 1.6 && TRUNK.away(q) > r + 1.6
                && self.chambers.iter().enumerate().all(|(k, c)| k == i || c.plot.away(q) > r + 1.6)
                && self.ways.iter().all(|w| w.away(q) > r + 1.2)
                && self.solids.iter().all(|s| s.away(q) > r)
        };
        let inside = Plot { x0: 3.5 + r, z0: 4.5 + r, x1: WIDTH - 3.5 - r, z1: 76.5 - r };
        let line = (0..12).map(|k| wall + (at - wall) * (k as f32 / 12.0));
        let clear = inside.away(at) == 0.0 && p.away(at) > r + 1.0 && apart(at, r)
            && line.into_iter().all(|q| p.away(q) == 0.0 || apart(q, SCRAPE_WAY)) && (dug || apart(from, SCRAPE_WAY));
        clear.then_some((from, at, r))
    }

    /// The straight way through the rock from one room to another, if there is one worth digging.
    fn cut(&self, i: usize, j: usize) -> Option<Cut> {
        let end = |c: &Chamber, p: V2| if c.dug { c.plot.middle() } else { c.plot.toward(p, 1.8) };
        let (a, b) = (&self.chambers[i], &self.chambers[j]);
        if b.from == Some(i) || a.from == Some(j) || a.sector == EXCAVATION && b.sector == EXCAVATION {
            return None;
        }
        let from = end(a, b.plot.middle());
        let to = end(b, from);
        let from = end(a, to);
        let steps = (from.dist(to) / 0.5) as usize;
        let line: Vec<V2> = (0..=steps)
            .map(|k| from + (to - from) * (k as f32 / steps as f32))
            .filter(|&p| a.plot.away(p) > 0.0 && b.plot.away(p) > 0.0)
            .collect();
        let clear = line.iter().all(|&p| {
            LIFT_ROOM.away(p) > CUT + 1.4 && TRUNK.away(p) > CUT + 1.4 && p.x > CUT + 2.0 && p.x < WIDTH - CUT - 2.0
                && self.chambers.iter().enumerate().all(|(k, c)| k == i || k == j || c.plot.away(p) > CUT + 1.4)
                && self.ways.iter().all(|w| w.away(p) > CUT + 1.2)
        });
        let ends = [(a, from), (b, to)].into_iter().filter(|(c, _)| !c.dug).map(|(_, p)| p);
        let open = line.iter().copied().chain(ends).all(|p| self.solids.iter().all(|s| s.away(p) > CUT));
        (clear && open && line.len() < 28).then_some(Cut { sectors: (a.sector, b.sector), from, to, line })
    }

    fn dig(&mut self, cut: &Cut) {
        let Cut { sectors: (a, b), from, to, ref line } = *cut;
        self.rooms.push((Bore(from.x, from.z, to.x, to.z, CUT), a as u8, 2.7, 1.0, 3));
        self.ways.extend([from, to].map(|p| Plot::around(p, CUT)));
        self.ways.extend(line.iter().map(|&p| Plot::around(p, CUT)));
        let pair = (a.min(b), a.max(b));
        if a != b && !self.cross.contains(&pair) {
            self.cross.push(pair);
        }
    }

    /// Rough cuts between rooms that happen to lie close, whoever they belong to.
    fn cuts(&mut self, rng: &mut Rng) {
        let n = self.chambers.len();
        let mut found: Vec<Cut> = (0..n).flat_map(|i| (i + 1..n).map(move |j| (i, j))).filter_map(|(i, j)| self.cut(i, j)).collect();
        rng.shuffle(&mut found);
        let mut kept: Vec<Cut> = vec![];
        let most = rng.below(MOST_LINKS + 1);
        for cut in found {
            if kept.len() == most {
                break;
            }
            // Two cuts side by side would only be one wide one.
            if kept.iter().flat_map(|k| &k.line).any(|p| cut.line.iter().any(|q| p.dist(*q) < CUT * 2.0 + 1.6)) {
                continue;
            }
            self.dig(&cut);
            kept.push(cut);
        }
    }

    /// Something to walk round and wait behind: a stub wall, a pair of pillars or a block.
    fn furnish(&mut self, rng: &mut Rng, i: usize) {
        let Chamber { plot, sector, dug, from } = self.chambers[i];
        // The caves have their pillars, and the big halls their machinery.
        if sector == EXCAVATION || from.is_none() && (sector == PROCESSING || sector == REFINERY) {
            return;
        }
        let at = plot.middle();
        if dug {
            self.solids.push(Disc(at.x + rng.range(-1.6, 1.6), at.z + rng.range(-1.6, 1.6), rng.range(0.9, 1.3)));
            return;
        }
        let (w, d) = (plot.x1 - plot.x0, plot.z1 - plot.z0);
        for _ in 0..8 {
            let shift = v2(rng.range(-0.8, 0.8), rng.range(-0.4, 0.4));
            let (x, z) = (at.x + shift.x, at.z + shift.z);
            let made = match rng.below(3) {
                // It leaves a gap at one end, wide enough for two.
                0 => {
                    let (top, bottom) = if rng.below(2) == 0 { (plot.z0 - 0.5, plot.z1 - 3.2) } else { (plot.z0 + 3.2, plot.z1 + 0.5) };
                    vec![Plot { x0: x - 0.6, z0: top, x1: x + 0.6, z1: bottom }]
                }
                1 => [-1.0, 1.0].map(|s| Plot::around(v2(x + s * w * 0.2, z), 0.8)).to_vec(),
                _ => vec![Plot { x0: x - w * 0.12, z0: z - 0.8, x1: x + w * 0.12, z1: z + 0.8 }],
            };
            if d > 7.5 && made.iter().all(|&m| self.ways.iter().all(|&h| m.apart(h, 1.8))) {
                self.solids.extend(made.into_iter().map(Plot::rect));
                return;
            }
        }
    }

    /// A machine in each side room, then whatever the walls have space for.
    fn fit_out(&mut self, rng: &mut Rng) -> Option<()> {
        let mut taken: Vec<(V2, f32)> = vec![];
        for i in 0..self.chambers.len() {
            let Chamber { sector, from: None, .. } = self.chambers[i] else { continue };
            if sector != EXCAVATION {
                let (at, _) = self.spot(rng, i, 1.0, &taken)?;
                self.machines[sector] = at;
                taken.push((at, 1.4));
            }
        }
        for i in 0..self.chambers.len() {
            let Chamber { plot, sector, dug, from } = self.chambers[i];
            let kinds: &[(u8, f32)] = match sector {
                MAINTENANCE => &[(Fitting::FAN, 1.4), (Fitting::VOLTAGE, 0.9), (Fitting::FAN, 1.4)],
                QUARTERS => &[(Fitting::BERTH, 1.5), (Fitting::BERTH, 1.5), (Fitting::BERTH, 1.5)],
                _ => continue,
            };
            if dug {
                continue;
            }
            for &(kind, half) in kinds {
                if let Some((pos, yaw)) = self.spot(rng, i, half, &taken) {
                    self.fittings.push(Fitting { kind, pos, yaw });
                    if kind == Fitting::FAN {
                        self.fittings.push(Fitting { kind: Fitting::DRAIN, pos: pos - V2::facing(yaw) * 1.1, yaw });
                    }
                    taken.push((pos, half));
                }
            }
            if from.is_none() {
                // A run of cable tray or duct along the ceiling, capped at both ends.
                let (run, cap, step, z) =
                    if sector == MAINTENANCE { (Fitting::TRAY, Fitting::TRAY_END, 4.83, plot.z1 - 1.34) } else { (Fitting::DUCT, Fitting::DUCT_END, 5.26, plot.z0 + 1.1) };
                let n = ((plot.x1 - plot.x0 - 1.4) / step).floor();
                let left = plot.middle().x - n * step * 0.5;
                for k in 0..n as usize {
                    self.fittings.push(Fitting { kind: run, pos: v2(left + (k as f32 + 0.5) * step, z), yaw: 0.0 });
                }
                for x in [left, left + n * step] {
                    self.fittings.push(Fitting { kind: cap, pos: v2(x, z), yaw: 0.0 });
                }
            }
        }
        // The same tray follows the trunk all the way from the lift.
        for k in 0..7 {
            self.fittings.push(Fitting { kind: Fitting::TRAY, pos: v2(46.6, 24.0 + k as f32 * 4.83), yaw: std::f32::consts::FRAC_PI_2 });
        }
        // Buttresses along it, to break up the view and give something a corner to wait in.
        for _ in 0..12 {
            let (z, west) = (rng.range(25.0, 53.0), rng.below(2) == 0);
            let post = if west { Plot { x0: 45.0, z0: z, x1: 46.5, z1: z + 1.5 } } else { Plot { x0: 49.5, z0: z, x1: 51.0, z1: z + 1.5 } };
            let clear = self.ways.iter().all(|&h| post.apart(h, 1.2)) && taken.iter().all(|t| t.0.dist(post.middle()) > 5.0);
            if clear {
                taken.push((post.middle(), 0.8));
                self.solids.push(post.rect());
            }
        }
        Some(())
    }

    /// Somewhere along a room's walls with nothing in front of it, and which way that faces.
    fn spot(&self, rng: &mut Rng, i: usize, half: f32, taken: &[(V2, f32)]) -> Option<(V2, f32)> {
        use std::f32::consts::{FRAC_PI_2, PI};
        let p = self.chambers[i].plot;
        for _ in 0..80 {
            let (x, z) = (rng.range(p.x0 + half + 0.5, p.x1 - half - 0.5), rng.range(p.z0 + half + 0.5, p.z1 - half - 0.5));
            let (at, yaw) = [(v2(p.x0, z), FRAC_PI_2), (v2(p.x1, z), -FRAC_PI_2), (v2(x, p.z0), 0.0), (v2(x, p.z1), PI)][rng.below(4)];
            let front = at + V2::facing(yaw) * -1.2;
            let clear = self.ways.iter().all(|w| w.away(at) > half + 0.7)
                && taken.iter().all(|t| t.0.dist(at) > t.1 + half + 0.4)
                && self.solids.iter().all(|s| s.away(front) > 0.9 && s.away(at) > half.min(1.0));
            if clear {
                return Some((at, yaw));
            }
        }
        None
    }
}
