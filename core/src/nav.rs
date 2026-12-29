//! Paths for bots: A* over half-metre tiles, with a cost the caller can bend around danger and sight.

use crate::map::*;
use crate::math::*;
use crate::tuning::{SWEEP_GAP, WALK_RADIUS};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

const CLEARANCE: f32 = 0.36;

fn tightness(clearance: f32) -> f32 {
    (0.9 - clearance).max(0.0) * 1.6
}

pub struct Nav {
    free: Vec<bool>,
    /// Places to stop and look around, chosen from the floor plan alone.
    pub survey: Vec<V2>,
    /// Extra cost beside walls and props, so paths keep off the corners.
    tight: Vec<f32>,
    best: Vec<f32>,
    from: Vec<u32>,
    stamp: Vec<u32>,
    round: u32,
}

#[derive(PartialEq)]
struct Open(f32, u32);
impl Eq for Open {}
impl PartialOrd for Open {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Open {
    fn cmp(&self, o: &Self) -> Ordering {
        o.0.total_cmp(&self.0).then(o.1.cmp(&self.1))
    }
}

fn centre(i: usize) -> V2 {
    v2(((i % TX) as f32 + 0.5) * TILE, ((i / TX) as f32 + 0.5) * TILE)
}

impl Nav {
    pub fn new(map: &Map) -> Nav {
        let n = TX * TZ;
        let clearance: Vec<f32> = (0..n)
            .map(|i| {
                let p = centre(i);
                let mut d = map.sd(p);
                map.near(p, 2.2, |_, prop| d = d.min(prop.solid().push(p).0));
                for s in &map.stations {
                    d = d.min(if s.what == Station::Valve { s.bay().unwrap().push(p).0 } else { s.pos.dist(p) - 0.3 });
                }
                // The cage counts as solid even with its gate open: nobody paths through the lift by accident.
                d.min((p.x - LIFT.x).abs().max((p.z - LIFT.z).abs()) - LIFT_HALF - 0.12)
            })
            .collect();
        let mut nav = Nav {
            survey: Vec::new(),
            free: clearance.iter().map(|&d| d > CLEARANCE).collect(),
            tight: clearance.iter().map(|&d| tightness(d)).collect(),
            best: vec![0.0; n],
            from: vec![0; n],
            stamp: vec![0; n],
            round: 0,
        };
        // A pocket walled off by props is not floor: nobody can stand there, so nobody should try.
        nav.free = nav.flood(LIFT + v2(0.0, 5.0));
        nav.survey = nav.lookouts(map);
        nav
    }

    fn lookouts(&self, map: &Map) -> Vec<V2> {
        // Start in the open, then fill gaps around blind corners. A search
        // route must be possible before anybody knows where a box is.
        let mut floor = Vec::new();
        for z in (2..TZ).step_by(4) {
            for x in (2..TX).step_by(4) {
                let p = centre(z * TX + x);
                if map.sector_at(p) != BASE && map.sd(p) > 1.0 {
                    floor.push((p, map.sd(p)));
                }
            }
        }
        floor.sort_by(|a, b| b.1.total_cmp(&a.1));
        let mut spots = Vec::new();
        for (centre, _) in floor {
            let p = self.nearest(centre);
            if self.is_free(p) && map.sector_at(p) != BASE && !spots.iter().any(|&q| {
                let d = p.dist(q);
                d < SWEEP_GAP && map.sector_at(q) == map.sector_at(p) && map.cast(q, (p - q).norm(), d) >= d
            }) {
                spots.push(p);
            }
        }
        spots
    }

    pub fn is_free(&self, p: V2) -> bool {
        self.free[Map::tile(p)]
    }

    /// Combine the floor plan with this walker's observations. A box seen
    /// on the way takes up just as much room as one built into the plan.
    fn tile_cost(&self, i: usize, props: &[Obb]) -> Option<f32> {
        if !self.free[i] { return None; }
        let mut cost = self.tight[i];
        for prop in props {
            let d = prop.push(centre(i)).0;
            if d <= CLEARANCE { return None; }
            cost = cost.max(tightness(d));
        }
        Some(cost)
    }

    /// The nearest walkable point, or the input if the local search finds none.
    pub fn nearest(&self, p: V2) -> V2 {
        self.nearest_where(p, |i| self.free[i])
    }

    fn nearest_where(&self, p: V2, free: impl Fn(usize) -> bool) -> V2 {
        let t = Map::tile(p);
        if free(t) {
            return p;
        }
        let (cx, cz) = ((t % TX) as i32, (t / TX) as i32);
        for r in 1..14i32 {
            let mut found: Option<(f32, V2)> = None;
            for dz in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dz.abs()) != r {
                        continue;
                    }
                    let (x, z) = (cx + dx, cz + dz);
                    if x < 0 || z < 0 || x >= TX as i32 || z >= TZ as i32 {
                        continue;
                    }
                    let i = z as usize * TX + x as usize;
                    let d = centre(i).dist(p);
                    if free(i) && found.is_none_or(|(b, _)| d < b) {
                        found = Some((d, centre(i)));
                    }
                }
            }
            if let Some((_, q)) = found {
                return q;
            }
        }
        p
    }

    /// Whether a straight walk between two points stays on free tiles.
    pub fn clear_line(&self, a: V2, b: V2) -> bool {
        let steps = (a.dist(b) / 0.2).ceil() as usize;
        (0..=steps).all(|i| self.is_free(a + (b - a) * (i as f32 / steps.max(1) as f32)))
    }

    pub fn path(&mut self, from: V2, to: V2, extra: impl Fn(V2) -> f32) -> Option<Vec<V2>> {
        self.path_around(from, to, &[], extra).map(|(steps, _)| steps)
    }

    /// Reachable steps and, if a prop cuts the route short, the spot to watch.
    pub(crate) fn path_around(
        &mut self, from: V2, to: V2, props: &[Obb], extra: impl Fn(V2) -> f32,
    ) -> Option<(Vec<V2>, Option<V2>)> {
        let free = |i| self.tile_cost(i, props).is_some();
        // A miner squeezed off the grid must be able to join the route
        // without stepping through the box to get to its first tile.
        let start = Map::tile(self.nearest_where(from, |i| {
            free(i) && !props.iter().any(|prop| prop.blocks_walk(from, centre(i), WALK_RADIUS))
        }));
        let goal = Map::tile(self.nearest_where(to, free));
        let plan = self.search(start, goal, &[], &extra)?;
        if props.is_empty() || !plan.iter().any(|&p| props.iter().any(|prop| tightness(prop.push(p).0) > 0.0)) {
            return Some((plan, None));
        }
        if let Some(path) = self.search(start, goal, props, &extra) {
            return Some((path, None));
        }
        // A remembered box may seal the only door. The failed search
        // reached every tile on our side. Go as far along the original
        // route as possible to see whether the doorway is still blocked.
        let edge = plan.windows(2).rev().find(|pair| self.stamp[Map::tile(pair[0])] == self.round)?;
        let (end, next) = (edge[0], edge[1]);
        // A diagonal can also be closed by either tile beside it.
        let crossing = [next, v2(end.x, next.z), v2(next.x, end.z)];
        let blocker = props.iter().find(|prop| crossing.iter().any(|&p| prop.push(p).0 <= CLEARANCE))?;
        Some((self.retrace(Map::tile(end)), Some(blocker.c)))
    }

    fn retrace(&self, mut at: usize) -> Vec<V2> {
        let mut path = vec![centre(at)];
        while self.from[at] as usize != at {
            at = self.from[at] as usize;
            path.push(centre(at));
        }
        path.reverse();
        path
    }

    fn search(&mut self, start: usize, goal: usize, props: &[Obb], extra: &impl Fn(V2) -> f32) -> Option<Vec<V2>> {
        let target = centre(goal);
        self.round += 1;
        let round = self.round;
        let mut open = BinaryHeap::new();
        self.best[start] = 0.0;
        self.stamp[start] = round;
        self.from[start] = start as u32;
        open.push(Open(centre(start).dist(target), start as u32));
        while let Some(Open(f, i)) = open.pop() {
            let i = i as usize;
            if i == goal {
                return Some(self.retrace(goal));
            }
            let here = centre(i);
            let g = self.best[i];
            if f > g + here.dist(target) + 1e-3 {
                continue;
            }
            let (x, z) = (i % TX, i / TX);
            if x == 0 || z == 0 || x == TX - 1 || z == TZ - 1 {
                continue;
            }
            for (dx, dz) in [(1i32, 0i32), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let (nx, nz) = ((x as i32 + dx) as usize, (z as i32 + dz) as usize);
                let j = nz * TX + nx;
                let diagonal = dx != 0 && dz != 0;
                let Some(tight) = self.tile_cost(j, props) else { continue };
                if diagonal && (self.tile_cost(z * TX + nx, props).is_none() || self.tile_cost(nz * TX + x, props).is_none()) {
                    continue;
                }
                let step = if diagonal { TILE * std::f32::consts::SQRT_2 } else { TILE };
                let cost = g + step * (1.0 + tight + extra(centre(j)).max(0.0));
                if self.stamp[j] != round || cost < self.best[j] - 1e-4 {
                    self.stamp[j] = round;
                    self.best[j] = cost;
                    self.from[j] = i as u32;
                    open.push(Open(cost + centre(j).dist(target), j as u32));
                }
            }
        }
        None
    }

    /// Every tile reachable on foot from a point.
    pub fn flood(&self, from: V2) -> Vec<bool> {
        self.flood_where(from, |_| true)
    }

    fn flood_where(&self, from: V2, enter: impl Fn(V2) -> bool) -> Vec<bool> {
        let mut seen = vec![false; TX * TZ];
        let mut stack = vec![Map::tile(self.nearest(from))];
        while let Some(i) = stack.pop() {
            if seen[i] || !self.free[i] || !enter(centre(i)) {
                continue;
            }
            seen[i] = true;
            stack.extend([i - 1, i + 1, i - TX, i + TX]);
        }
        seen
    }
}

#[test]
fn a_box_in_the_doorway_still_leaves_a_route_around_the_box_in_the_room() {
    let (_, mut nav) = Map::with_nav(&mut Rng::new(42), crate::tuning::LIFT_CELLS[0]);
    // A room with a single narrow exit to the east.
    nav.free.fill(false);
    nav.tight.fill(0.0);
    let start = Map::tile(v2(10.0, 10.0));
    for row in (start - 3 * TX..=start + 3 * TX).step_by(TX) {
        nav.free[row..=row + 9].fill(true);
    }
    nav.free[start..=start + 20].fill(true);
    let from = centre(start);
    let to = centre(start + 20);
    let props = [4, 14].map(|offset| Obb::new(centre(start + offset), 0.5, 0.5, 0.0, 1.0));
    let (path, blocker) = nav.path_around(from, to, &props, |_| 0.0).unwrap();
    assert_eq!(blocker, Some(props[1].c));
    assert_eq!(path.last(), Some(&centre(start + 12)));
    assert!(path.iter().all(|&p| props.iter().all(|prop| prop.push(p).0 > CLEARANCE)));
    // A walker who hasn't seen either box still has the original plan.
    assert!(nav.path(from, to, |_| 0.0).unwrap().iter().all(|p| p.z == from.z));
}

#[test]
fn a_box_beside_a_diagonal_can_seal_the_last_step() {
    let (_, mut nav) = Map::with_nav(&mut Rng::new(42), crate::tuning::LIFT_CELLS[0]);
    nav.free.fill(false);
    nav.tight.fill(0.0);
    let start = Map::tile(v2(10.0, 10.0));
    for i in [start, start + 1, start + TX, start + TX + 1] { nav.free[i] = true; }
    let from = centre(start);
    let to = centre(start + TX + 1);
    let props = [v2(0.75, -0.25), v2(-0.25, 0.75)].map(|d| Obb::new(from + d, 0.3, 0.3, 0.0, 1.0));
    assert!(props.iter().all(|p| p.push(to).0 > CLEARANCE));
    let (path, blocker) = nav.path_around(from, to, &props, |_| 0.0).unwrap();
    assert_eq!(path, [from]);
    assert!(props.iter().any(|p| Some(p.c) == blocker));
}
