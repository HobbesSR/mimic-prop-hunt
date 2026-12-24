//! The baked light. Each sector's lamps are baked into their own channel, so a blackout is one
//! number changing. The renderer samples the volume; the rules sample its
//! floor layer for the crew and the same volume for the light on a hunter's body.

use crate::map::*;
use crate::math::*;
use crate::tuning::{GLARE, LAMP_POWER, LAMP_REACH, LAMP_WIDTH};

pub const CHANNELS: usize = 8;
/// The channel for the emergency lamps, which never go out.
pub const EMERGENCY: usize = 6;
/// The channel for the glow in the lift shaft.
pub const SHAFT: usize = 7;
pub const VY: usize = 8;
pub const LAYER: f32 = 0.85;
const REACH: f32 = 13.0;
/// The brightest value a volume byte can hold. Stored as a square root to keep the dark end smooth.
pub const PEAK: f32 = 1.6;

pub struct Light {
    /// Two RGBA volumes holding the eight channels, and one holding the light's main direction.
    pub a: Vec<u8>,
    pub b: Vec<u8>,
    pub dir: Vec<u8>,
    floor: Vec<[f32; CHANNELS]>,
}

impl Light {
    pub fn bake(map: &Map) -> Light {
        let size = TX * VY * TZ;
        let mut direct = vec![[0.0f32; CHANNELS]; size];
        let mut dirs = vec![[0.0f32; 4]; size];
        let mut lamps = map.lamps.clone();
        lamps.push(Lamp { pos: LIFT, y: 5.4, sector: SHAFT, power: 0.9, span: V2::default() });

        for lamp in &lamps {
            let (x0, x1) = span(lamp.pos.x, TX);
            let (z0, z1) = span(lamp.pos.z, TZ);
            for z in z0..z1 {
                for x in x0..x1 {
                    let p = v2((x as f32 + 0.5) * TILE, (z as f32 + 0.5) * TILE);
                    let away = p - lamp.pos;
                    let flat = away.len();
                    // Bake a little into the rock too, so walls do not sample darkness behind them.
                    if flat > REACH || map.sd(p) < -0.8 {
                        continue;
                    }
                    let shade = shadow(map, lamp.pos, p, flat);
                    if shade <= 0.0 {
                        continue;
                    }
                    for y in 0..VY {
                        let dy = lamp.y - (y as f32 + 0.5) * LAYER;
                        let d = (flat * flat + dy * dy).sqrt().max(0.05);
                        let edge = 1.0 - (d / REACH).powi(2);
                        if edge <= 0.0 {
                            continue;
                        }
                        let down = 0.3 + 0.7 * (dy / d).max(0.0);
                        let e = 1.75 * lamp.power * shade * edge * edge * down / (1.0 + d * d / 9.0);
                        let i = x + TX * (y + VY * z);
                        direct[i][lamp.sector] += e;
                        let to = [-away.x / d, dy / d, -away.z / d];
                        for k in 0..3 {
                            dirs[i][k] += to[k] * e;
                        }
                        dirs[i][3] += e;
                    }
                }
            }
        }
        let bounce = bounce(map, &direct);
        let mut light = Light { a: vec![0; size * 4], b: vec![0; size * 4], dir: vec![0; size * 4], floor: vec![[0.0; CHANNELS]; TX * TZ] };
        for z in 0..TZ {
            for x in 0..TX {
                for y in 0..VY {
                    let i = x + TX * (y + VY * z);
                    let soft = &bounce[z / 2 * (TX / 2) + x / 2];
                    for c in 0..CHANNELS {
                        let e = direct[i][c] * 0.85 + soft[c] * 0.55;
                        if y == 1 {
                            light.floor[z * TX + x][c] = e;
                        }
                        let byte = ((e / PEAK).clamp(0.0, 1.0).sqrt() * 255.0 + 0.5) as u8;
                        if c < 4 { light.a[i * 4 + c] = byte } else { light.b[i * 4 + c - 4] = byte }
                    }
                    let d = dirs[i];
                    let total = d[3].max(1e-4);
                    for k in 0..3 {
                        light.dir[i * 4 + k] = ((d[k] / total * 0.5 + 0.5) * 255.0) as u8;
                    }
                    light.dir[i * 4 + 3] = 255;
                }
            }
        }
        light
    }

    /// How brightly the lamps light a point, given each channel's power.
    pub fn at(&self, p: V2, power: &[f32; CHANNELS]) -> f32 {
        let (fx, fz) = (clamp(p.x / TILE - 0.5, 0.0, TX as f32 - 1.01), clamp(p.z / TILE - 0.5, 0.0, TZ as f32 - 1.01));
        let (x, z) = (fx as usize, fz as usize);
        let (u, v) = (fx - x as f32, fz - z as f32);
        let i = z * TX + x;
        let sum = |i: usize| -> f32 { self.floor[i].iter().zip(power).map(|(a, b)| a * b).sum() };
        lerp(lerp(sum(i), sum(i + 1), u), lerp(sum(i + TX), sum(i + TX + 1), u), v)
    }

    /// The same reading as a share of the brightest a body can be lit, from 0 to 1.
    pub fn share(&self, p: V2, power: &[f32; CHANNELS]) -> f32 {
        1.0 - (-GLARE * look(self.at(p, power))).exp()
    }

    /// The lamps at any height, read from the volume the renderer draws with.
    pub fn at_height(&self, p: V2, y: f32, power: &[f32; CHANNELS]) -> f32 {
        let split = |x: f32, n: usize| {
            let x = clamp(x - 0.5, 0.0, n as f32 - 1.01);
            (x as usize, x.fract())
        };
        let ((x, u), (y, w), (z, v)) = (split(p.x / TILE, TX), split(y / LAYER, VY), split(p.z / TILE, TZ));
        let mut root = [0.0f32; CHANNELS];
        for corner in 0..8 {
            let (i, j, k) = (corner & 1, corner >> 1 & 1, corner >> 2);
            let near = |f: f32, far: usize| if far == 1 { f } else { 1.0 - f };
            let share = near(u, i) * near(w, j) * near(v, k);
            let at = (x + i + TX * (y + j + VY * (z + k))) * 4;
            for c in 0..CHANNELS {
                let byte = if c < 4 { self.a[at + c] } else { self.b[at + c - 4] };
                root[c] += share * byte as f32 / 255.0;
            }
        }
        root.iter().zip(power).map(|(r, power)| r * r * PEAK * power).sum()
    }
}

/// How bright a lit spot looks. Lamps make pools, with real dark between them: `lampLight` in
/// web/src/gfx/shaders.js draws with this same curve.
pub fn look(e: f32) -> f32 {
    e * 1.25 * e / (e + 0.34)
}

/// A headlamp's light `len` metres off, where `c` is the cosine of the angle from where it points.
/// `beam` in web/src/gfx/shaders.js draws with this same curve, and tests/core.test.mjs compares them.
pub fn beam(c: f32, len: f32) -> f32 {
    let c = 1.0 - (1.0 - c) / (LAMP_WIDTH * LAMP_WIDTH);
    let cone = smoothstep(0.885, 0.975, c) + 0.25 * smoothstep(0.988, 0.9995, c) + 0.05 * smoothstep(0.70, 0.90, c);
    let fade = (1.0 - smoothstep(5.0, LAMP_REACH, len)) * (0.36 + 0.64 * smoothstep(0.5, 3.5, len));
    LAMP_POWER * cone * fade / (1.0 + len * len * 0.035)
}

fn span(centre: f32, n: usize) -> (usize, usize) {
    let a = ((centre - REACH) / TILE).max(0.0) as usize;
    let b = (((centre + REACH) / TILE) as usize + 1).min(n);
    (a, b)
}

/// How much of a lamp reaches a point: the ray's closest brush with rock gives a soft edge.
fn shadow(map: &Map, from: V2, to: V2, len: f32) -> f32 {
    if len < 0.1 {
        return 1.0;
    }
    let dir = (to - from) * (1.0 / len);
    let (mut t, mut open) = (0.0, 1.0f32);
    while t < len - 0.45 {
        let d = map.sd(from + dir * t);
        if d < 0.02 {
            return 0.0;
        }
        open = open.min(4.0 * d / t.max(0.5) + 0.1);
        t += (d * 0.9).max(0.1);
    }
    open.min(1.0)
}

/// One soft bounce on a metre grid: light spreads through open floor and never through rock.
fn bounce(map: &Map, direct: &[[f32; CHANNELS]]) -> Vec<[f32; CHANNELS]> {
    let (w, h) = (TX / 2, TZ / 2);
    let open: Vec<bool> = (0..w * h).map(|i| map.sd(v2((i % w) as f32 + 0.5, (i / w) as f32 + 0.5)) > -0.2).collect();
    let mut grid = vec![[0.0; CHANNELS]; w * h];
    for z in 0..h {
        for x in 0..w {
            for c in 0..CHANNELS {
                let column: f32 = (0..VY).map(|y| direct[x * 2 + TX * (y + VY * z * 2)][c]).sum();
                grid[z * w + x][c] = column / VY as f32;
            }
        }
    }
    for _ in 0..12 {
        let src = grid.clone();
        for z in 1..h - 1 {
            for x in 1..w - 1 {
                let i = z * w + x;
                if !open[i] {
                    continue;
                }
                let around: Vec<usize> = [i - 1, i + 1, i - w, i + w].into_iter().filter(|&j| open[j]).collect();
                for c in 0..CHANNELS {
                    let sum: f32 = around.iter().map(|&j| src[j][c]).sum();
                    grid[i][c] = src[i][c] * 0.5 + 0.5 * sum / around.len().max(1) as f32;
                }
            }
        }
    }
    // Rock takes its brightest open neighbour's light, for the wall faces that sample it.
    let src = grid.clone();
    for z in 1..h - 1 {
        for x in 1..w - 1 {
            let i = z * w + x;
            if !open[i] {
                for c in 0..CHANNELS {
                    grid[i][c] = [i - 1, i + 1, i - w, i + w].iter().map(|&j| src[j][c]).fold(0.0, f32::max);
                }
            }
        }
    }
    grid
}
