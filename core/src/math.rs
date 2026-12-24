//! Ground-plane vectors and a small seeded generator. The game is flat: x is east, z is south, y is up.

use std::ops::{Add, AddAssign, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V2 {
    pub x: f32,
    pub z: f32,
}

pub const fn v2(x: f32, z: f32) -> V2 {
    V2 { x, z }
}

impl Add for V2 {
    type Output = V2;
    fn add(self, o: V2) -> V2 {
        v2(self.x + o.x, self.z + o.z)
    }
}
impl AddAssign for V2 {
    fn add_assign(&mut self, o: V2) {
        *self = *self + o;
    }
}
impl Sub for V2 {
    type Output = V2;
    fn sub(self, o: V2) -> V2 {
        v2(self.x - o.x, self.z - o.z)
    }
}
impl Mul<f32> for V2 {
    type Output = V2;
    fn mul(self, k: f32) -> V2 {
        v2(self.x * k, self.z * k)
    }
}
impl Neg for V2 {
    type Output = V2;
    fn neg(self) -> V2 {
        v2(-self.x, -self.z)
    }
}

impl V2 {
    pub fn dot(self, o: V2) -> f32 {
        self.x * o.x + self.z * o.z
    }
    pub fn len(self) -> f32 {
        self.dot(self).sqrt()
    }
    pub fn dist(self, o: V2) -> f32 {
        (self - o).len()
    }
    pub fn norm(self) -> V2 {
        let l = self.len();
        if l > 1e-6 { self * (1.0 / l) } else { v2(0.0, 0.0) }
    }
    pub fn perp(self) -> V2 {
        v2(-self.z, self.x)
    }
    /// The facing direction of a yaw, in the renderer's convention: yaw 0 looks along -z.
    pub fn facing(yaw: f32) -> V2 {
        v2(-yaw.sin(), -yaw.cos())
    }
    /// The yaw that faces along this direction.
    pub fn yaw(self) -> f32 {
        (-self.x).atan2(-self.z)
    }
}

pub fn clamp(x: f32, a: f32, b: f32) -> f32 {
    x.max(a).min(b)
}
pub fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
pub fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = clamp((x - a) / (b - a), 0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
pub fn wrap_angle(mut a: f32) -> f32 {
    use std::f32::consts::{PI, TAU};
    a %= TAU;
    if a > PI {
        a -= TAU
    } else if a < -PI {
        a += TAU
    }
    a
}

/// SplitMix32. Every random choice in a match comes from one of these, so a seed replays exactly.
#[derive(Clone, Debug)]
pub struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng(seed ^ 0x9e37_79b9)
    }
    /// Not an iterator: there is always another.
    #[allow(clippy::should_implement_trait)]
    pub fn next(&mut self) -> u32 {
        self.0 = self.0.wrapping_add(0x9e37_79b9);
        let mut z = self.0;
        z = (z ^ (z >> 16)).wrapping_mul(0x21f0_aaad);
        z = (z ^ (z >> 15)).wrapping_mul(0x735a_2d97);
        z ^ (z >> 15)
    }
    pub fn unit(&mut self) -> f32 {
        (self.next() >> 8) as f32 / 16_777_216.0
    }
    pub fn range(&mut self, a: f32, b: f32) -> f32 {
        a + (b - a) * self.unit()
    }
    pub fn below(&mut self, n: usize) -> usize {
        if n == 0 { 0 } else { (self.next() as usize) % n }
    }
    pub fn chance(&mut self, p: f32) -> bool {
        self.unit() < p
    }
    pub fn shuffle<T>(&mut self, items: &mut [T]) {
        for i in (1..items.len()).rev() {
            items.swap(i, self.below(i + 1));
        }
    }
}

fn hash(x: i32, y: i32, z: i32) -> f32 {
    let mut h = (x.wrapping_mul(374_761_393) as u32)
        .wrapping_add(y.wrapping_mul(668_265_263) as u32)
        .wrapping_add(z.wrapping_mul(1_274_126_177) as u32);
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    ((h ^ (h >> 16)) & 0xffff) as f32 / 65535.0
}

/// Smooth value noise in -1..1, for rock displacement.
pub fn noise3(x: f32, y: f32, z: f32) -> f32 {
    let (xi, yi, zi) = (x.floor(), y.floor(), z.floor());
    let f = |t: f32| t * t * (3.0 - 2.0 * t);
    let (u, v, w) = (f(x - xi), f(y - yi), f(z - zi));
    let (xi, yi, zi) = (xi as i32, yi as i32, zi as i32);
    let mut layer = [0.0; 2];
    for (k, out) in layer.iter_mut().enumerate() {
        let k = k as i32;
        let a = lerp(hash(xi, yi, zi + k), hash(xi + 1, yi, zi + k), u);
        let b = lerp(hash(xi, yi + 1, zi + k), hash(xi + 1, yi + 1, zi + k), u);
        *out = lerp(a, b, v);
    }
    lerp(layer[0], layer[1], w) * 2.0 - 1.0
}
