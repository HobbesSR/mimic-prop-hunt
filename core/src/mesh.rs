//! The mine's walls, floors and ceilings, traced from the distance field by marching squares.
//! Each vertex is ten floats: position, normal, surface (0 floor, 1 wall, 2 ceiling), rockness,
//! and two of ambient occlusion and height for the shader.

use crate::map::*;
use crate::math::*;

/// Half the width of the opening above the lift, in whole tiles.
const HOISTWAY: f32 = 5.0 * TILE;

const STRIDE: usize = 10;
const WALL_ROWS: usize = 9;

struct Out(Vec<f32>);

impl Out {
    fn push(&mut self, p: [f32; 3], n: [f32; 3], surface: f32, rock: f32, open: f32) {
        self.0.extend_from_slice(&[p[0], p[1], p[2], n[0], n[1], n[2], surface, rock, open, p[1]]);
    }
}

pub fn build(map: &Map) -> Vec<f32> {
    let mut out = Out(Vec::with_capacity(400_000 * STRIDE));
    let corner = |x: usize, z: usize| v2(x as f32 * TILE, z as f32 * TILE);
    for z in 0..TZ {
        for x in 0..TX {
            let c = [corner(x, z), corner(x + 1, z), corner(x + 1, z + 1), corner(x, z + 1)];
            let d = c.map(|p| map.sd(p));
            if d.iter().all(|&d| d <= 0.0) {
                continue;
            }
            // Walk the tile's corners, keeping the open side of the wall line.
            let mut poly: Vec<(V2, bool)> = vec![];
            for i in 0..4 {
                let j = (i + 1) % 4;
                if d[i] > 0.0 {
                    poly.push((c[i], false));
                }
                if (d[i] > 0.0) != (d[j] > 0.0) {
                    let t = d[i] / (d[i] - d[j]);
                    // `true` marks the crossing where the outline leaves the open side.
                    poly.push((c[i] + (c[j] - c[i]) * t, d[i] > 0.0));
                }
            }
            for i in 1..poly.len() - 1 {
                flat(map, &mut out, [poly[0].0, poly[i].0, poly[i + 1].0]);
            }
            for i in 0..poly.len() {
                if poly[i].1 {
                    wall(map, &mut out, poly[i].0, poly[(i + 1) % poly.len()].0);
                }
            }
        }
    }
    out.0
}

fn flat(map: &Map, out: &mut Out, tri: [V2; 3]) {
    for p in [tri[0], tri[2], tri[1]] {
        let open = (map.sd(p) / 1.2).clamp(0.0, 1.0);
        out.push([p.x, 0.0, p.z], [0.0, 1.0, 0.0], 0.0, map.rock_at(p), open);
    }
    // The lift comes down through the roof. Its lining meets the edge of the opening.
    let middle = (tri[0] + tri[1] + tri[2]) * (1.0 / 3.0) - LIFT;
    if middle.x.abs().max(middle.z.abs()) < HOISTWAY {
        return;
    }
    for p in tri {
        let h = map.ceiling_at(p);
        let e = 0.25;
        let gx = (map.ceiling_at(v2(p.x + e, p.z)) - map.ceiling_at(v2(p.x - e, p.z))) / (2.0 * e);
        let gz = (map.ceiling_at(v2(p.x, p.z + e)) - map.ceiling_at(v2(p.x, p.z - e))) / (2.0 * e);
        let l = (gx * gx + gz * gz + 1.0).sqrt();
        let open = (map.sd(p) / 1.2).clamp(0.0, 1.0);
        out.push([p.x, h, p.z], [gx / l, -1.0 / l, gz / l], 2.0, map.rock_at(p), open);
    }
}

/// How far a rock wall bellies back into the rock, always away from where players walk.
fn belly(p: V2, y: f32, h: f32, rock: f32) -> f32 {
    let taper = (std::f32::consts::PI * (y / h).clamp(0.0, 1.0)).sin();
    let rough = 0.5 + 0.35 * noise3(p.x * 0.8, y * 0.8, p.z * 0.8) + 0.2 * noise3(p.x * 2.1, y * 2.1, p.z * 2.1);
    rock * taper * rough.max(0.0) * 0.75
}

fn wall(map: &Map, out: &mut Out, a: V2, b: V2) {
    let place = |p: V2, row: usize| {
        let h = map.ceiling_at(p);
        let y = h * row as f32 / (WALL_ROWS - 1) as f32;
        let n = map.normal(p);
        let rock = map.rock_at(p + n * 0.3);
        let d = belly(p, y, h, rock);
        let at = p - n * d;
        // The displaced surface's normal, from how the belly changes along the wall and up it.
        let (e, t) = (0.12, n.perp());
        let along = (belly(p + t * e, y, h, rock) - belly(p - t * e, y, h, rock)) / (2.0 * e);
        let up = (belly(p, y + e, h, rock) - belly(p, y - e, h, rock)) / (2.0 * e);
        let m = n + t * along;
        let l = (m.dot(m) + up * up).sqrt();
        ([at.x, y, at.z], [m.x / l, up / l, m.z / l], rock)
    };
    for row in 0..WALL_ROWS - 1 {
        let q = [place(a, row), place(b, row), place(b, row + 1), place(a, row + 1)];
        for i in [0, 1, 2, 0, 2, 3] {
            let (p, n, rock) = q[i];
            out.push(p, n, 1.0, rock, 0.0);
        }
    }
}
