//! Paths for bots: A* over half-metre tiles, with a cost the caller can bend around danger and sight.

use crate::map::*;
use crate::math::*;
use crate::tuning::SWEEP_GAP;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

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
            free: clearance.iter().map(|&d| d > 0.36).collect(),
            tight: clearance.iter().map(|&d| (0.9 - d).max(0.0) * 1.6).collect(),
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

    /// The nearest walkable point, or the input if the local search finds none.
    pub fn nearest(&self, p: V2) -> V2 {
        if self.is_free(p) {
            return p;
        }
        let t = Map::tile(p);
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
                    if self.free[i] && found.is_none_or(|(b, _)| d < b) {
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
        let (start, goal) = (Map::tile(self.nearest(from)), Map::tile(self.nearest(to)));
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
                let mut path = vec![target];
                let mut at = goal;
                while at != start {
                    at = self.from[at] as usize;
                    path.push(centre(at));
                }
                path.reverse();
                return Some(path);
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
                let j = ((z as i32 + dz) as usize) * TX + (x as i32 + dx) as usize;
                let diagonal = dx != 0 && dz != 0;
                if !self.free[j] || diagonal && !(self.free[z * TX + (x as i32 + dx) as usize] && self.free[(z as i32 + dz) as usize * TX + x]) {
                    continue;
                }
                let step = if diagonal { TILE * std::f32::consts::SQRT_2 } else { TILE };
                let cost = g + step * (1.0 + self.tight[j] + extra(centre(j)).max(0.0));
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
