//! The mine. Carve the rock from the match seed, then furnish it. Private matches use a separate deal.
//!
//! Walls are a signed distance field rather than segments. Collision, line of sight, the light bake,
//! the wall mesh and the renderer's soft shadows all read the same field, so they cannot disagree.

use crate::math::*;
use std::f32::consts::PI;
use crate::nav::Nav;
use crate::tuning::*;

mod layout;
mod plan;
use layout::{Layout, Room};
pub use plan::LIFT_DOORS;

pub const WIDTH: f32 = 96.0;
pub const DEPTH: f32 = 80.0;
/// The distance field's resolution.
pub const CELL: f32 = 0.25;
pub const GX: usize = (WIDTH / CELL) as usize;
pub const GZ: usize = (DEPTH / CELL) as usize;
/// The coarse grid's resolution: sectors, ceilings, navigation, and the light volume's floor plan.
pub const TILE: f32 = 0.5;
pub const TX: usize = (WIDTH / TILE) as usize;
pub const TZ: usize = (DEPTH / TILE) as usize;

pub const SECTORS: usize = 6;
pub const BASE: usize = 0;
pub const PROCESSING: usize = 1;
pub const REFINERY: usize = 2;
pub const MAINTENANCE: usize = 3;
pub const QUARTERS: usize = 4;
pub const EXCAVATION: usize = 5;

#[derive(Clone, Copy)]
enum Shape {
    Rect(f32, f32, f32, f32),
    Disc(f32, f32, f32),
    /// A tunnel: from, to, radius.
    Bore(f32, f32, f32, f32, f32),
}
use Shape::*;

impl Shape {
    fn contains(self, p: V2) -> bool {
        self.away(p) <= 0.0
    }
    /// Metres from a point to the edge, negative inside.
    fn away(self, p: V2) -> f32 {
        match self {
            Rect(x0, z0, x1, z1) => {
                let q = v2((x0 - p.x).max(p.x - x1), (z0 - p.z).max(p.z - z1));
                v2(q.x.max(0.0), q.z.max(0.0)).len() + q.x.max(q.z).min(0.0)
            }
            Disc(x, z, r) => p.dist(v2(x, z)) - r,
            Bore(ax, az, bx, bz, r) => {
                let (a, d) = (v2(ax, az), v2(bx - ax, bz - az));
                p.dist(a + d * clamp((p - a).dot(d) / d.dot(d), 0.0, 1.0)) - r
            }
        }
    }
    fn moved(self, by: V2) -> Self {
        match self {
            Rect(x0, z0, x1, z1) => Rect(x0 + by.x, z0 + by.z, x1 + by.x, z1 + by.z),
            Disc(x, z, r) => Disc(x + by.x, z + by.z, r),
            Bore(ax, az, bx, bz, r) => Bore(ax + by.x, az + by.z, bx + by.x, bz + by.z, r),
        }
    }
}

/// Frame centre, half width and whether people pass through along x.
pub type Door = (f32, f32, f32, bool);

/// Something the seed hangs on a wall or under a ceiling. Nobody can use it or walk into it.
#[derive(Clone, Copy, Debug)]
pub struct Fitting {
    pub kind: u8,
    pub pos: V2,
    /// Faces the way a wall station does.
    pub yaw: f32,
}
/// web/src/gfx/renderer.js names a model for each, in this order.
impl Fitting {
    pub const FAN: u8 = 0;
    pub const VOLTAGE: u8 = 1;
    pub const BERTH: u8 = 2;
    pub const TRAY: u8 = 3;
    pub const TRAY_END: u8 = 4;
    pub const DUCT: u8 = 5;
    pub const DUCT_END: u8 = 6;
    pub const DRAIN: u8 = 7;
}

/// The root of the mine, with its back to the wall and its gate to the south.
pub const LIFT: V2 = v2(48.0, 8.5);
/// Half the lift cage's inside width.
pub const LIFT_HALF: f32 = 2.3;
/// The ore cart, on its rails by the gate, and where it stands once it has rolled aboard.
pub const CART_WAITS: V2 = v2(LIFT.x + 1.35, LIFT.z + 3.45);
pub const CART_RIDES: V2 = v2(LIFT.x + 1.35, LIFT.z - 1.2);
/// The lift's own sockets stand along the wall behind it, half on each side: the nearest, and how far apart they are.
const SOCKETS_AT: V2 = v2(4.0, 6.42);
const SOCKET_GAP: f32 = 0.95;

/// A prop's footprint half extents, height, and whether a miner can search it. Few enough kinds
/// open that every lid is a real gamble.
pub struct Kind {
    pub hx: f32,
    pub hz: f32,
    pub h: f32,
    pub container: bool,
}
const fn kind(hx: f32, hz: f32, h: f32, container: bool) -> Kind {
    Kind { hx, hz, h, container }
}
pub const CRATE: u8 = 0;
pub const BARREL: u8 = 1;
pub const LOCKER: u8 = 2;
pub const TOOLBOX: u8 = 3;
pub const CART: u8 = 4;
pub const CYLINDERS: u8 = 5;
pub const GENERATOR: u8 = 6;
pub const CHAIR: u8 = 7;
pub const VENDOR: u8 = 8;
pub const BOULDER: u8 = 9;
pub const STACK: u8 = 10;
pub const CRADLE: u8 = 11;
pub const DESK: u8 = 12;
pub const DRUM: u8 = 13;
/// web/src/gfx/models.js draws one model per row, in this order and to these sizes.
pub const KINDS: [Kind; 14] = [
    kind(0.50, 0.50, 0.95, true),
    kind(0.34, 0.34, 1.05, false),
    kind(0.42, 0.32, 1.95, true),
    kind(0.55, 0.32, 0.75, true),
    kind(0.75, 0.50, 1.05, true),
    kind(0.42, 0.30, 1.40, false),
    kind(0.70, 0.45, 1.10, false),
    kind(0.32, 0.32, 1.02, false),
    kind(0.50, 0.42, 2.00, false),
    kind(0.58, 0.50, 0.80, false),
    kind(0.55, 0.52, 1.60, false),
    kind(0.34, 0.34, 1.15, false),
    kind(0.80, 0.42, 0.92, true),
    kind(0.52, 0.40, 1.04, false),
];

/// What grows where. Repeats are weights.
const PALETTE: [&[u8]; SECTORS] = [
    &[CRATE, CRATE, BARREL, TOOLBOX, LOCKER, STACK],
    &[CRATE, CRATE, STACK, BARREL, BARREL, CART, GENERATOR, DRUM],
    &[BARREL, BARREL, BARREL, CYLINDERS, CYLINDERS, CRATE, TOOLBOX, GENERATOR],
    &[TOOLBOX, TOOLBOX, LOCKER, CYLINDERS, GENERATOR, DRUM, DRUM, CRATE, DESK],
    &[LOCKER, LOCKER, CHAIR, CHAIR, DESK, DESK, VENDOR, CRATE],
    &[BOULDER, BOULDER, CART, CART, CRATE, BARREL, DRUM, TOOLBOX],
];
/// Something without a lid that stands in the same space, and hides nothing that could be seen over the other.
fn plain(kind: u8) -> u8 {
    match kind { LOCKER => CYLINDERS, CART => GENERATOR, CRATE | TOOLBOX | DESK => BARREL, other => other }
}
/// Something with a lid that stands in the same space, if anything does.
fn lidded(kind: u8) -> Option<u8> {
    match kind { GENERATOR => Some(TOOLBOX), VENDOR => Some(LOCKER), BOULDER | STACK => Some(CRATE), _ => None }
}
const CLUSTERS: [usize; SECTORS] = [5, 15, 13, 17, 17, 20];

/// What a prop holds. Cradles take cells and `Workshop::deal` puts finds under shut lids.
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum Loot {
    Empty,
    /// A power cell.
    Core,
    /// Fits round one pipe, which then never bursts.
    Collar,
    Wrench,
    Harness,
    Drill,
    Crimper,
    /// A full spray can.
    Can,
    /// A quick charge for the finder's suit and scanner.
    Boost,
}

/// Anything standing on the floor. For a cradle, `used` means its core has been taken.
#[derive(Clone, Debug)]
pub struct Prop {
    pub kind: u8,
    pub tint: u8,
    pub pos: V2,
    pub yaw: f32,
    pub loot: Loot,
    pub used: bool,
}

impl Prop {
    pub fn tempting(&self) -> bool {
        !self.used && (KINDS[self.kind as usize].container || self.kind == CRADLE)
    }

    /// Whether a hunter can pass for one. A cradle has work to do, and the crew has to be able to trust it.
    pub fn copyable(&self) -> bool {
        self.kind != CRADLE
    }

    pub fn can_be_case(&self) -> bool {
        self.kind != CRADLE && self.tempting()
    }

    pub fn front(&self, clearance: f32) -> V2 {
        self.pos + v2(self.yaw.sin(), self.yaw.cos()) * (KINDS[self.kind as usize].hz + clearance)
    }

    pub fn solid(&self) -> Obb {
        let k = &KINDS[self.kind as usize];
        Obb::new(self.pos, k.hx, k.hz, self.yaw, k.h)
    }

    pub(crate) fn screens(&self, from: V2, dir: V2, range: f32) -> bool {
        KINDS[self.kind as usize].h > 1.5 && self.solid().ray(from, 1.4, dir, 0.0, 0.0).is_some_and(|t| t > 0.05 && t < range)
    }
}

/// An upright box standing on the floor.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Obb {
    pub c: V2,
    pub hx: f32,
    pub hz: f32,
    pub h: f32,
    sin: f32,
    cos: f32,
}

impl Obb {
    pub fn new(c: V2, hx: f32, hz: f32, yaw: f32, h: f32) -> Self {
        Obb { c, hx, hz, h, sin: yaw.sin(), cos: yaw.cos() }
    }
    fn local(&self, d: V2) -> V2 {
        v2(d.x * self.cos - d.z * self.sin, d.x * self.sin + d.z * self.cos)
    }
    fn world(&self, d: V2) -> V2 {
        v2(d.x * self.cos + d.z * self.sin, -d.x * self.sin + d.z * self.cos)
    }
    /// Shortest slide out of another footprint. Test both pairs of axes.
    fn slide_off(&mut self, other: &Self) -> bool {
        let axis = self.local(v2(other.cos, -other.sin));
        let (cos, sin) = (axis.x.abs(), axis.z.abs());
        let across = |a: &Self, b: &Self| {
            let d = a.local(self.c - other.c);
            let x = a.hx + b.hx * cos + b.hz * sin - d.x.abs();
            let z = a.hz + b.hz * cos + b.hx * sin - d.z.abs();
            if x < z { (x, a.world(v2(d.x.signum(), 0.0))) } else { (z, a.world(v2(0.0, d.z.signum()))) }
        };
        let a = across(self, other);
        let b = across(other, self);
        let (depth, axis) = if a.0 < b.0 { a } else { b };
        if depth > 0.0 {
            self.c += axis * (depth + 0.001);
        }
        depth > 0.0
    }
    /// The distance from a point to the box, and the way out.
    pub fn push(&self, p: V2) -> (f32, V2) {
        let l = self.local(p - self.c);
        let q = v2(l.x.abs() - self.hx, l.z.abs() - self.hz);
        if q.x > 0.0 || q.z > 0.0 {
            let out = v2(q.x.max(0.0) * l.x.signum(), q.z.max(0.0) * l.z.signum());
            (out.len(), self.world(out.norm()))
        } else if q.x > q.z {
            (q.x, self.world(v2(l.x.signum(), 0.0)))
        } else {
            (q.z, self.world(v2(0.0, l.z.signum())))
        }
    }
    /// Whether the box stops a walking circle. Allow a step away from
    /// contact. Rounding a corner takes less room than a square pad.
    pub(crate) fn blocks_walk(&self, from: V2, to: V2, radius: f32) -> bool {
        let step = to - from;
        if self.push(from).1.dot(step) >= 0.0 { return false; }
        let (gap, normal) = self.push(to);
        if normal.dot(step) <= 0.0 { return gap < radius; }

        // The closest point lies between the ends. Project the box on
        // the perpendicular to the walk and leave room for the radius.
        let across = step.norm().perp();
        let axis = self.local(across);
        let extent = self.hx * axis.x.abs() + self.hz * axis.z.abs();
        (self.c - from).dot(across).abs() < extent + radius
    }

    /// Where a 3D ray meets the box, grown by `pad`.
    pub fn ray(&self, o: V2, oy: f32, d: V2, dy: f32, pad: f32) -> Option<f32> {
        let (lo, ld) = (self.local(o - self.c), self.local(d));
        let (mut near, mut far) = (0.0f32, f32::MAX);
        for (p, v, a, b) in [
            (lo.x, ld.x, -self.hx - pad, self.hx + pad),
            (lo.z, ld.z, -self.hz - pad, self.hz + pad),
            (oy, dy, -pad, self.h + pad),
        ] {
            if v.abs() < 1e-6 {
                if p < a || p > b {
                    return None;
                }
                continue;
            }
            let (t0, t1) = ((a - p) / v, (b - p) / v);
            near = near.max(t0.min(t1));
            far = far.min(t0.max(t1));
        }
        (near <= far).then_some(near)
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Station {
    /// Where the lift is called from.
    Lift = 0,
    Resupply = 1,
    /// It helps the crew for as long as it is whole. See `Sim::run_machines`.
    Machine = 2,
    Wrench = 3,
    Harness = 4,
    Drill = 5,
    /// Where broken tools are mended.
    Bench = 6,
    /// One length of the spray line, with a tap on it.
    Valve = 7,
    Crimper = 8,
    /// Where the crimper makes repair kits.
    KitBench = 9,
    /// The board that feeds a dug region's string lights.
    Strings = 10,
    /// The cart that takes the richium up.
    Cart = 11,
    /// What feeds a region's lamps: the works inside its cradle, whether there is a cell in it or not.
    Receptacle = 12,
}

impl Station {
    const ALL: [Self; 13] = [
        Self::Lift, Self::Resupply, Self::Machine, Self::Wrench, Self::Harness, Self::Drill, Self::Bench, Self::Valve, Self::Crimper,
        Self::KitBench, Self::Strings, Self::Cart, Self::Receptacle,
    ];

    /// What gas and claws can break.
    pub fn breaks(self) -> bool {
        matches!(self, Self::Machine | Self::Bench | Self::KitBench | Self::Valve | Self::Strings | Self::Receptacle)
    }
}

#[derive(Clone, Debug)]
pub struct Fixture {
    pub what: Station,
    pub pos: V2,
    pub yaw: f32,
    pub sector: usize,
}

impl Fixture {
    /// The wall bays meet edge to edge. Aim at the actual face of each one.
    pub fn bay(&self) -> Option<Obb> {
        match self.what {
            Station::Wrench | Station::Harness | Station::Drill | Station::Bench | Station::Crimper | Station::KitBench => Some(Obb::new(self.pos, 0.54, 0.35, self.yaw, 2.54)),
            Station::Valve => Some(Obb::new(self.pos, 0.44, 0.36, self.yaw, 3.1)),
            Station::Strings => Some(Obb::new(self.pos, 0.4, 0.2, self.yaw, 2.2)),
            Station::Lift => Some(Obb::new(self.pos, 0.24, 0.16, self.yaw, 1.7)),
            Station::Cart => Some(cart(self.pos)),
            _ => None,
        }
    }
}

pub(crate) fn cart(at: V2) -> Obb {
    Obb::new(at, 0.5, 0.78, 0.0, 1.12)
}

#[derive(Clone, Debug)]
pub struct Vein {
    pub pos: V2,
    pub yaw: f32,
    pub left: i32,
}

impl Vein {
    /// Lumps that somebody can get out of it, with the drill or only a pick.
    pub fn yields(&self, drill: bool) -> i32 {
        if drill { self.left } else { (self.left - ORE_CAP + LOOSE).max(0) }
    }
}

/// `sector` names the light channel for a region, the emergency circuit or the glow in the lift shaft.
#[derive(Clone, Copy, Debug)]
pub struct Lamp {
    pub pos: V2,
    pub y: f32,
    pub sector: usize,
    pub power: f32,
    /// Half its cable, for a string of bulbs. They shine as one lamp in the middle, or a body that moves
    /// and one that has settled would throw different shadows. Nothing for a lamp fixed to the roof.
    pub span: V2,
}

pub struct Map {
    pub sdf: Vec<f32>,
    pub sector: Vec<u8>,
    pub rock: Vec<f32>,
    pub ceiling: Vec<f32>,
    pub props: Vec<Prop>,
    pub stations: Vec<Fixture>,
    pub veins: Vec<Vein>,
    pub lamps: Vec<Lamp>,
    pub doors: Vec<Door>,
    /// Which bank of presses and of tanks, and how far each stands from where the art was drawn.
    pub banks: [(usize, V2); 2],
    pub fittings: Vec<Fitting>,
    /// Where each region opens onto the trunk.
    pub mouths: [V2; SECTORS],
    /// The small workings at the ends of the branches.
    pub scrapes: Vec<(V2, f32)>,
    /// The way into each, from just inside the room it was dug from to its middle.
    crawls: Vec<(V2, V2)>,
    /// Regions that also join each other directly.
    pub cross: Vec<(usize, usize)>,
    /// Rooms to cross from the lift, for every tile.
    pub deep: Vec<u8>,
    /// The cradle holding each region's cell. The Shaft has none.
    pub cradles: [usize; SECTORS],
    /// The cradles along the wall by the lift. It runs on the cells in these.
    pub sockets: Vec<usize>,
    /// The lift cage's walls, and its gate last.
    pub cage: Vec<Obb>,
    /// Prop indices by 4 m square, so collision and aiming only look nearby.
    buckets: Vec<Vec<u16>>,
}

const BUCKET: f32 = 4.0;
const BX: usize = 24;
const BZ: usize = 20;

impl Map {
    pub fn new(rng: &mut Rng) -> Map {
        Self::with_nav(rng, LIFT_CELLS[0], true).0
    }

    /// The crew size first matters when we furnish the mine. Each lift socket draws a tint.
    /// `mixed` is `Awake::SHUT_LIDS`. Without it this is the mine in an older recording.
    pub(crate) fn with_nav(rng: &mut Rng, sockets: usize, mixed: bool) -> (Map, Nav) {
        let mut map = Self::carve(rng);
        // A pair of innocent-looking stacks can close the only detour.
        // Repack this floor before baking the light or assigning any seats.
        for _ in 0..8 {
            if let Some(nav) = map.furnish(rng, sockets, mixed) {
                return (map, nav);
            }
        }
        // Bound setup time even if a future layout leaves an impossible gap.
        Self::reserve(sockets, mixed)
    }

    /// The rock that anybody can dig from the seed, furnished from a stream that nobody else has. `None` if
    /// nothing fits, since everybody knows how the reserve mine is furnished.
    pub(crate) fn private(seed: u32, deck: &mut Rng, sockets: usize, mixed: bool) -> Option<Map> {
        let mut map = Self::carve(&mut Rng::new(seed));
        (0..24).any(|_| map.furnish(deck, sockets, mixed).is_some()).then_some(map)
    }

    /// One try at everything that is not rock. A failure leaves the mine bare for the next.
    fn furnish(&mut self, rng: &mut Rng, sockets: usize, mixed: bool) -> Option<Nav> {
        self.place_veins(rng);
        self.place_props(rng, sockets);
        self.hide_loot(rng);
        let nav = Nav::new(self);
        if self.accessible(&nav) && self.place_wall_gear(&nav) {
            let nav = Nav::new(self);
            if self.accessible(&nav) {
                self.wire_cradles();
                let nav = if mixed { self.mix(rng.aside()) } else { Some(nav) };
                if nav.is_some() { return nav; }
            }
        }
        self.stations.retain(|s| !matches!(s.what, Station::Valve | Station::Strings | Station::Receptacle));
        self.props.clear();
        self.cradles = [usize::MAX; SECTORS];
        self.sockets.clear();
        self.veins.clear();
        self.buckets.iter_mut().for_each(Vec::clear);
        None
    }

    /// How many props anybody may know of from the start. Cradles are the first to be placed, and never move or lie.
    pub fn fixed_props(&self) -> usize {
        self.props.iter().take_while(|p| p.kind == CRADLE).count()
    }

    /// The part of a private mine that `outline` needs besides the seed. The three counts come first,
    /// followed by the fixtures, seams and cradles in that order.
    pub fn plan(&self) -> Vec<f32> {
        let mut out = vec![self.stations.len() as f32, self.veins.len() as f32, self.fixed_props() as f32];
        out.extend(self.stations.iter().flat_map(|s| [s.what as u8 as f32, s.pos.x, s.pos.z, s.yaw, s.sector as f32]));
        out.extend(self.veins.iter().flat_map(|v| [v.pos.x, v.pos.z, v.yaw]));
        out.extend(self.props.iter().take(self.fixed_props()).flat_map(|p| [p.tint as f32, p.pos.x, p.pos.z, p.yaw]));
        out
    }

    /// A private mine as a browser may know it, with no furniture but the cradles. `None` for a plan that makes no sense.
    pub(crate) fn outline(seed: u32, plan: &[f32], sockets: usize) -> Option<Map> {
        let mut map = Self::carve(&mut Rng::new(seed));
        let ([stations, veins, cradles], rest) = plan.split_first_chunk::<3>()?;
        let (stations, rest) = rest.split_at_checked(*stations as usize * 5)?;
        let (veins, cradles_at) = rest.split_at_checked(*veins as usize * 3)?;
        if cradles_at.len() != *cradles as usize * 4 { return None; }
        map.stations = stations.chunks(5).map(|s| Some(Fixture {
            what: *Station::ALL.get(s[0] as usize)?, pos: v2(s[1], s[2]), yaw: s[3], sector: (s[4] as usize).min(SECTORS - 1),
        })).collect::<Option<_>>()?;
        map.veins = veins.chunks(3).map(|v| Vein { pos: v2(v[0], v[1]), yaw: v[2], left: ORE_CAP }).collect();
        for (h, p) in cradles_at.chunks(4).enumerate() {
            let prop = Prop { kind: CRADLE, tint: p[0] as u8, pos: v2(p[1], p[2]), yaw: p[3], loot: Loot::Core, used: false };
            if h < sockets { map.sockets.push(h) } else { map.cradles[map.sector_at(prop.pos)] = h }
            map.add_prop(prop, &mut vec![]);
        }
        (map.sockets.len() == sockets && map.cradles[1..].iter().all(|&h| h != usize::MAX)).then_some(map)
    }

    fn reserve(sockets: usize, mixed: bool) -> (Map, Nav) {
        let mut reserve = Rng::new(9);
        let mut map = Self::carve(&mut reserve);
        let nav = map.furnish(&mut reserve, sockets, mixed).expect("the reserve mine can be furnished");
        (map, nav)
    }

    fn carve(rng: &mut Rng) -> Map {
        let layout = Layout::carve(rng);
        let near = [layout.first_room(false), layout.first_room(true)];
        let mut map = Map {
            sdf: distance_field(&layout),
            doors: layout.doors,
            banks: layout.banks,
            fittings: layout.fittings,
            mouths: layout.mouths,
            cross: layout.cross,
            scrapes: layout.scrapes,
            crawls: layout.crawls,
            deep: vec![u8::MAX; TX * TZ],
            cradles: [usize::MAX; SECTORS],
            sockets: vec![],
            sector: vec![255; TX * TZ],
            rock: vec![0.0; TX * TZ],
            ceiling: vec![3.0; TX * TZ],
            props: vec![],
            stations: vec![],
            veins: vec![],
            lamps: vec![],
            cage: vec![],
            buckets: vec![vec![]; BX * BZ],
        };
        map.paint_tiles(&layout.rooms);
        // The field rounds a wall to its own grid, so hang things on the wall as built.
        for i in 0..map.fittings.len() {
            let f = map.fittings[i];
            if f.kind <= Fitting::BERTH {
                map.fittings[i].pos = map.against_wall(f.pos - V2::facing(f.yaw) * 0.2, 0.01).0;
            }
        }
        map.place_fixtures(&layout.machines, near);
        map.place_lamps(&layout.rooms);
        map
    }

    fn boxes(&self) -> impl Iterator<Item = &Prop> {
        self.props.iter().filter(|p| p.kind != CRADLE && KINDS[p.kind as usize].container)
    }

    /// Change what stands at the dead ends of a furnished mine. What is added there can shut the place off, so
    /// this may take a few tries. Its draws are its own, and everything else stays as it was.
    fn mix(&mut self, mut rng: Rng) -> Option<Nav> {
        let placed = (self.props.clone(), self.veins.clone(), self.buckets.clone());
        for _ in 0..12 {
            self.vary_workings(&mut rng);
            self.hide_loot(&mut rng);
            let nav = Nav::new(self);
            // Nobody could get a hand into some of the spare ones, so those had better not look as if they open.
            for i in 0..self.props.len() {
                let p = &self.props[i];
                if p.used && p.kind != CRADLE && !self.in_reach(&nav, p.front(0.6), p.pos, 0.8) { self.props[i].kind = plain(p.kind); }
            }
            // What no longer opens cannot be left standing open.
            for p in self.props.iter_mut().filter(|p| !KINDS[p.kind as usize].container && p.kind != CRADLE) { p.used = false; }
            let nav = Nav::new(self);
            if self.accessible(&nav) && self.boxes().all(|p| self.in_reach(&nav, p.front(0.6), p.pos, 0.8)) { return Some(nav); }
            (self.props, self.veins, self.buckets) = placed.clone();
        }
        None
    }

    /// Hang valves and the light board after stocking, so that placing them consumes no match randomness.
    /// The board stands well away from the pump, or one root would do for both.
    fn place_wall_gear(&mut self, nav: &Nav) -> bool {
        let pipes = (0..SECTORS).map(|s| (Station::Valve, s, if s == BASE { 4.0 } else { 6.0 }, 0.36));
        for (what, sector, away, depth) in pipes.chain([(Station::Strings, EXCAVATION, STRINGS_AWAY, 0.2)]) {
            let end = if sector == BASE { Station::Resupply } else { Station::Machine };
            let target = self.stations.iter().find(|s| s.sector == sector && s.what == end).unwrap().pos;
            let mut best: Option<(f32, Fixture)> = None;
            for z in 2..TZ - 2 {
                for x in 2..TX - 2 {
                    let p = v2((x as f32 + 0.5) * TILE, (z as f32 + 0.5) * TILE);
                    if self.sector_at(p) != sector || !(0.25..0.8).contains(&self.sd(p)) { continue; }
                    let (pos, yaw) = self.against_wall(p, depth);
                    let n = v2(yaw.sin(), yaw.cos());
                    let side = n.perp();
                    let front = pos + n * 1.25;
                    if self.sector_at(pos) != sector || self.sector_at(front) != sector
                        || self.sd(pos - side * 0.44) < 0.22 || self.sd(pos + side * 0.44) < 0.22
                        || self.sd(front) < 0.65 || !self.sees(front, pos)
                        || (sector == BASE && (pos.x > 39.0 || !(7.0..19.0).contains(&pos.z)))
                        || self.stations.iter().any(|s| s.pos.dist(pos) < 2.5)
                        || self.veins.iter().any(|v| v.pos.dist(pos) < 2.0)
                        || self.doors.iter().any(|d| v2(d.0, d.1).dist(pos) < d.2 + 1.1)
                        || self.fittings.iter().any(|f| f.kind <= Fitting::BERTH && f.pos.dist(pos) < 1.5)
                        || self.props.iter().any(|prop| prop.solid().push(pos).0 < 0.9 || prop.solid().push(front).0 < 0.65)
                    { continue; }
                    let stand = nav.nearest(front);
                    if !nav.is_free(stand) || stand.dist(front) > 0.55 || !self.sees(stand, pos) { continue; }
                    let score = (target.dist(pos) - away).abs();
                    if best.as_ref().is_none_or(|(old, _)| score < *old) {
                        best = Some((score, Fixture { what, pos, yaw, sector }));
                    }
                }
            }
            if let Some((_, fixture)) = best { self.stations.push(fixture); } else { return false; }
        }
        true
    }

    /// Every region's cradle has works that can break. They take no room that the cradle does not.
    fn wire_cradles(&mut self) {
        for s in 1..SECTORS {
            let cradle = &self.props[self.cradles[s]];
            self.stations.push(Fixture { what: Station::Receptacle, pos: cradle.pos, yaw: cradle.yaw, sector: s });
        }
    }

    fn in_reach(&self, nav: &Nav, approach: V2, target: V2, radius: f32) -> bool {
        let stand = nav.nearest(approach);
        nav.is_free(stand) && stand.dist(approach) < radius && self.sees(stand, target)
    }

    fn accessible(&self, nav: &Nav) -> bool {
        // A link that the furniture has shut is no link.
        let open = |i: usize| v2((i % TX) as f32 + 0.5, (i / TX) as f32 + 0.5) * TILE;
        let linked = |&(a, b): &(usize, usize)| {
            (0..TX * (TZ - 1)).any(|i| {
                [i + 1, i + TX].into_iter().any(|j| {
                    let (s, t) = (self.sector[i] as usize, self.sector[j] as usize);
                    (s.min(t), s.max(t)) == (a, b) && nav.is_free(open(i)) && nav.is_free(open(j))
                })
            })
        };
        self.veins.len() == VEINS
            && self.cross.iter().all(linked)
            && (1..SECTORS).all(|s| self.cradles[s] != usize::MAX && self.lids_in(s) == LIDS)
            && self.spare_lids(nav).count() > 2 * SPARE_PAIRS
            && self.stations.iter().all(|s| self.in_reach(nav, s.pos, s.pos, 1.3))
            && self.veins.iter().all(|v| self.in_reach(nav, v.pos, v.pos, 1.3))
            && self.props.iter().filter(|p| p.tempting()).all(|p| self.in_reach(nav, p.front(0.6), p.pos, 0.8))
    }

    pub fn lids_in(&self, sector: usize) -> usize {
        self.props.iter().filter(|p| p.can_be_case() && self.sector_at(p.pos) == sector).count()
    }

    /// Lids kept back from the first deal for spare tools and personal finds, with as much room to stand as the shut ones.
    pub(crate) fn spare_lids<'a>(&'a self, nav: &'a Nav) -> impl Iterator<Item = usize> + 'a {
        self.props.iter().enumerate().filter_map(move |(h, p)| {
            if !p.used || p.kind == CRADLE || !KINDS[p.kind as usize].container || self.sector_at(p.pos) == BASE {
                return None;
            }
            (self.in_reach(nav, p.front(0.6), p.pos, 0.8) && self.rung(p.front(0.5)) > 0).then_some(h)
        })
    }

    /// The small working around a point, including the props against its walls.
    pub(crate) fn working_at(&self, p: V2) -> Option<(V2, f32)> {
        self.scrapes.iter().map(|&(at, r)| (at, r + 0.7)).find(|&(at, radius)| p.dist(at) < radius)
    }

    /// How far in a place lies: nothing for the Shaft and the trunk, 1 for a region's first room, 2 for the
    /// rooms behind it and all of the diggings, and 3 for the small workings that go nowhere.
    pub fn rung(&self, p: V2) -> usize {
        let s = self.sector_at(p);
        if s == BASE { 0 } else if self.working_at(p).is_some() { 3 }
        else if s != EXCAVATION && self.deep[Self::tile(p)] <= 2 { 1 } else { 2 }
    }

    /// Every region from the deepest to the Shaft: the way the spray line runs.
    pub fn line(&self) -> [usize; SECTORS] {
        let mut line = [1, 2, 3, 4, 5, BASE];
        line[..SECTORS - 1].sort_by(|&a, &b| self.mouths[b].z.total_cmp(&self.mouths[a].z));
        line
    }

    /// The machine in a region. The Shaft has none.
    pub fn machine(&self, sector: usize) -> Option<usize> {
        self.stations.iter().position(|s| s.what == Station::Machine && s.sector == sector)
    }

    /// The works of a region's cradle. The Shaft has none that can break.
    pub fn receptacle(&self, sector: usize) -> Option<usize> {
        self.stations.iter().position(|s| s.what == Station::Receptacle && s.sector == sector)
    }

    /// The board that a region's string lights hang from, if it has one of its own.
    pub fn strings(&self, sector: usize) -> Option<usize> {
        self.stations.iter().position(|s| s.what == Station::Strings && s.sector == sector)
    }

    pub fn station(&self, what: Station) -> usize {
        self.find(what).unwrap()
    }

    /// A station that may be missing, because its rule is dormant.
    pub fn find(&self, what: Station) -> Option<usize> {
        self.stations.iter().position(|s| s.what == what)
    }

    /// About how far it is on foot. Rooms that share a wall can be a long way round by the trunk.
    pub fn walk(&self, a: V2, b: V2) -> f32 {
        let (s, t) = (self.sector_at(a), self.sector_at(b));
        let straight = a.dist(b);
        if s == t || self.cross.contains(&(s.min(t), s.max(t))) {
            return straight * 1.25;
        }
        let mouth = |p: V2, s: usize| if s == BASE { p } else { self.mouths[s] };
        let (from, to) = (mouth(a, s), mouth(b, t));
        (a.dist(from) + to.dist(b)) * 1.15 + from.dist(to)
    }

    /// The south gate is always the final panel.
    pub(crate) fn cage_walls(&self, gate_open: bool) -> &[Obb] {
        &self.cage[..self.cage.len() - usize::from(gate_open)]
    }

    /// The lift as something to walk into: its cage, and the cart, which rolls aboard as the gate opens.
    pub(crate) fn lift_walls(&self, gate_open: bool) -> impl Iterator<Item = Obb> + '_ {
        self.cage_walls(gate_open).iter().copied().chain([cart(if gate_open { CART_RIDES } else { CART_WAITS })])
    }

    /// Everything bolted down. The cart is not: see `lift_walls`.
    fn fixed(&self) -> impl Iterator<Item = &Fixture> {
        self.stations.iter().filter(|s| s.what != Station::Cart)
    }

    /// Distance to the nearest wall: positive in the open, negative in rock.
    pub fn sd(&self, p: V2) -> f32 {
        let (fx, fz) = (p.x / CELL - 0.5, p.z / CELL - 0.5);
        if fx < 0.0 || fz < 0.0 || fx >= (GX - 1) as f32 || fz >= (GZ - 1) as f32 {
            return -1.0;
        }
        let (x, z) = (fx as usize, fz as usize);
        let (u, v) = (fx - x as f32, fz - z as f32);
        let i = z * GX + x;
        lerp(lerp(self.sdf[i], self.sdf[i + 1], u), lerp(self.sdf[i + GX], self.sdf[i + GX + 1], u), v)
    }

    /// The direction away from the nearest wall.
    pub fn normal(&self, p: V2) -> V2 {
        let e = 0.2;
        v2(self.sd(v2(p.x + e, p.z)) - self.sd(v2(p.x - e, p.z)), self.sd(v2(p.x, p.z + e)) - self.sd(v2(p.x, p.z - e))).norm()
    }

    pub fn tile(p: V2) -> usize {
        let x = clamp(p.x / TILE, 0.0, TX as f32 - 1.0) as usize;
        let z = clamp(p.z / TILE, 0.0, TZ as f32 - 1.0) as usize;
        z * TX + x
    }

    pub fn sector_at(&self, p: V2) -> usize {
        self.sector[Self::tile(p)].min(5) as usize
    }

    /// How far a ray gets before rock stops it.
    pub fn cast(&self, from: V2, dir: V2, max: f32) -> f32 {
        let mut t = 0.0;
        while t < max {
            let d = self.sd(from + dir * t);
            if d < 0.03 {
                return t;
            }
            t += (d * 0.9).max(0.06);
        }
        max
    }

    /// Whether two points at eye level can see each other past rock and tall props.
    pub fn sees(&self, a: V2, b: V2) -> bool {
        self.sees_past(a, b, std::iter::empty())
    }

    pub(crate) fn sees_past(&self, a: V2, b: V2, mut extra: impl Iterator<Item = Prop>) -> bool {
        let d = b - a;
        let len = d.len();
        if len < 0.05 {
            return true;
        }
        let dir = d * (1.0 / len);
        let range = len - 0.5;
        self.cast(a, dir, len) >= len && !self.screened(a, dir, range) && !extra.any(|p| p.screens(a, dir, range))
    }

    /// A bud sits on the floor. Even a low box can hide its roots.
    pub(crate) fn sees_floor(&self, from: V2, eye: f32, to: V2) -> bool {
        let ray = to - from;
        if self.cast(from, ray.norm(), ray.len()) < ray.len() {
            return false;
        }
        let mut blocked = false;
        self.near_segment(from, to, |p| {
            blocked |= p.solid().ray(from, eye, ray, 0.12 - eye, 0.0).is_some_and(|t| t < 1.0);
        });
        !blocked
    }

    pub(crate) fn screened(&self, from: V2, dir: V2, range: f32) -> bool {
        if range <= 0.05 {
            return false;
        }
        let mut hit = false;
        self.near_segment(from, from + dir * range, |prop| {
            hit = hit || prop.screens(from, dir, range);
        });
        hit
    }

    fn bucket(p: V2) -> (usize, usize) {
        (
            clamp(p.x / BUCKET, 0.0, BX as f32 - 1.0) as usize,
            clamp(p.z / BUCKET, 0.0, BZ as f32 - 1.0) as usize,
        )
    }

    fn near_segment(&self, a: V2, b: V2, mut f: impl FnMut(&Prop)) {
        let (x0, z0) = Self::bucket(v2(a.x.min(b.x) - 1.0, a.z.min(b.z) - 1.0));
        let (x1, z1) = Self::bucket(v2(a.x.max(b.x) + 1.0, a.z.max(b.z) + 1.0));
        for z in z0..=z1 {
            for x in x0..=x1 {
                for &i in &self.buckets[z * BX + x] {
                    f(&self.props[i as usize]);
                }
            }
        }
    }

    /// Visit every prop whose centre could lie within `r` of a point.
    pub fn near(&self, p: V2, r: f32, mut f: impl FnMut(usize, &Prop)) {
        let (x0, z0) = Self::bucket(v2(p.x - r, p.z - r));
        let (x1, z1) = Self::bucket(v2(p.x + r, p.z + r));
        for z in z0..=z1 {
            for x in x0..=x1 {
                for &i in &self.buckets[z * BX + x] {
                    let prop = &self.props[i as usize];
                    if prop.pos.dist(p) <= r {
                        f(i as usize, prop);
                    }
                }
            }
        }
    }

    /// Move a circle out of rock, props, fixtures and any extra boxes.
    pub fn resolve(&self, mut p: V2, r: f32, extra: &[Obb]) -> V2 {
        for _ in 0..3 {
            let d = self.sd(p);
            if d < r {
                p += self.normal(p) * (r - d);
            }
            let mut fix = p;
            self.near(p, r + 1.2, |_, prop| {
                let (d, n) = prop.solid().push(fix);
                if d < r {
                    fix += n * (r - d);
                }
            });
            for b in extra {
                let (d, n) = b.push(fix);
                if d < r {
                    fix += n * (r - d);
                }
            }
            for s in self.fixed() {
                if (s.pos.x - fix.x).abs() > r + 1.0 || (s.pos.z - fix.z).abs() > r + 1.0 {
                    continue;
                }
                if let Some(bay) = s.bay() {
                    let (d, n) = bay.push(fix);
                    if d < r {
                        fix += n * (r - d);
                    }
                    continue;
                }
                let d = fix.dist(s.pos);
                if d < r + FIXTURE_RADIUS && d > 1e-4 {
                    fix += (fix - s.pos) * ((r + FIXTURE_RADIUS - d) / d);
                }
            }
            if fix.dist(p) < 1e-4 {
                break;
            }
            p = fix;
        }
        p
    }

    /// Sliding out of one obstacle can put a boot back in the other.
    /// A fixed number of pushes cannot always solve a tight corner.
    pub fn can_stand(&self, p: V2, r: f32, extra: &[Obb]) -> bool {
        let overlaps = |s: &Fixture| s.bay().map_or_else(|| p.dist(s.pos) < r + FIXTURE_RADIUS, |bay| bay.push(p).0 < r);
        if self.sd(p) < r || extra.iter().any(|b| b.push(p).0 < r) || self.fixed().any(overlaps) {
            return false;
        }
        let mut clear = true;
        self.near(p, r + 1.2, |_, prop| clear &= prop.solid().push(p).0 >= r);
        clear
    }

    /// A folding hunter can tuck in alongside a real prop. Give up if
    /// the walls leave no room to fit the whole footprint.
    pub fn fit_shell(&self, mut shell: Obb, extra: &[Obb], limit: f32) -> Option<V2> {
        let start = shell.c;
        let x = shell.world(v2(shell.hx, 0.0));
        let z = shell.world(v2(0.0, shell.hz));
        for _ in 0..6 {
            // Opposing pushes can cancel out. Only a pass with no
            // contacts proves that a hide is clear on every side.
            let mut moved = false;
            self.near(shell.c, 2.2, |_, p| moved |= shell.slide_off(&p.solid()));
            for b in extra {
                moved |= shell.slide_off(b);
            }
            for s in self.fixed() {
                if let Some(bay) = s.bay() {
                    moved |= shell.slide_off(&bay);
                    continue;
                }
                let (d, n) = shell.push(s.pos);
                if d < FIXTURE_RADIUS {
                    shell.c += n * (d - FIXTURE_RADIUS - 0.001);
                    moved = true;
                }
            }
            for offset in [x + z, x - z, -x + z, -x - z, x, -x, z, -z] {
                let point = shell.c + offset;
                let d = self.sd(point);
                if d < 0.0 {
                    shell.c += self.normal(point) * (0.001 - d);
                    moved = true;
                }
            }
            if start.dist(shell.c) > limit {
                return None;
            }
            if !moved {
                return Some(shell.c);
            }
        }
        None
    }

    fn paint_tiles(&mut self, rooms: &[Room]) {
        for z in 0..TZ {
            for x in 0..TX {
                let p = v2((x as f32 + 0.5) * TILE, (z as f32 + 0.5) * TILE);
                for &(shape, sector, height, rock, deep) in rooms {
                    if shape.contains(p) {
                        let i = z * TX + x;
                        self.deep[i] = self.deep[i].min(deep);
                        // Where shapes overlap, the taller room wins its ceiling and the first its sector.
                        if self.sector[i] == 255 {
                            self.sector[i] = sector;
                            self.rock[i] = rock;
                            self.ceiling[i] = height;
                        } else {
                            self.ceiling[i] = self.ceiling[i].max(height);
                            self.rock[i] = self.rock[i].min(rock);
                        }
                    }
                }
            }
        }
        // Spread both into the rock so every wall has values to stand on, then soften the steps.
        let known: Vec<bool> = self.sector.iter().map(|&s| s != 255).collect();
        spread(&mut self.ceiling, &known);
        spread(&mut self.rock, &known);
        for _ in 0..2 {
            blur(&mut self.ceiling, TX, TZ);
            blur(&mut self.rock, TX, TZ);
        }
        for _ in 0..6 {
            let before = self.sector.clone();
            for z in 1..TZ - 1 {
                for x in 1..TX - 1 {
                    let i = z * TX + x;
                    if before[i] == 255 {
                        self.sector[i] = [i - 1, i + 1, i - TX, i + TX].iter().map(|&j| before[j]).min().unwrap();
                    }
                }
            }
        }
    }

    /// Slide a point back against the nearest wall, leaving `gap`, and face it into the room.
    fn against_wall(&self, p: V2, gap: f32) -> (V2, f32) {
        let mut q = p;
        for _ in 0..24 {
            let d = self.sd(q);
            if (d - gap).abs() < 0.01 {
                break;
            }
            q += self.normal(q) * (gap - d);
        }
        let n = self.normal(q);
        (q, n.x.atan2(n.z))
    }

    fn place_fixtures(&mut self, machines: &[V2; SECTORS], mut near: [(usize, Shape); 2]) {
        // The call box is on the corner of the cage, beside the gate, and the cart stands in front of it.
        self.stations.push(Fixture { what: Station::Lift, pos: LIFT + v2(LIFT_HALF + 0.44, LIFT_HALF - 0.04), yaw: 0.0, sector: BASE });
        self.stations.push(Fixture { what: Station::Cart, pos: CART_WAITS, yaw: 0.0, sector: BASE });
        let rooms = (PROCESSING..=QUARTERS).map(|s| (Station::Machine, machines[s].x, machines[s].z, s));
        for (what, x, z, sector) in plan::STATIONS.iter().copied().chain(rooms) {
            let (pos, yaw) = self.against_wall(v2(x, z), 0.34);
            self.stations.push(Fixture { what, pos, yaw, sector });
        }
        let (pos, yaw) = self.pump_site(machines[EXCAVATION]);
        self.stations.push(Fixture { what: Station::Machine, pos, yaw, sector: EXCAVATION });
        // East wall of the Shaft, between the two fixed pipe runs.
        let wall = [Station::Crimper, Station::Wrench, Station::Harness, Station::Drill];
        for (i, what) in wall.into_iter().enumerate() {
            let pos = v2(57.64, 12.1 + 1.08 * i as f32);
            self.stations.push(Fixture { what, pos, yaw: -std::f32::consts::FRAC_PI_2, sector: BASE });
        }
        // The two benches are in the first room on either side of the trunk.
        near.sort_by(|a, b| self.mouths[a.0].z.total_cmp(&self.mouths[b.0].z));
        for (what, (sector, room)) in [Station::KitBench, Station::Bench].into_iter().zip(near) {
            let (pos, yaw) = self.bench_site(sector, room);
            self.stations.push(Fixture { what, pos, yaw, sector });
        }
        let h = LIFT_HALF;
        self.cage = vec![
            Obb::new(LIFT + v2(0.0, -h), h, 0.12, 0.0, 3.0),
            Obb::new(LIFT + v2(-h, 0.0), 0.12, h, 0.0, 3.0),
            Obb::new(LIFT + v2(h, 0.0), 0.12, h, 0.0, 3.0),
            Obb::new(LIFT + v2(0.0, h), h, 0.12, 0.0, 3.0),
        ];
    }

    /// A flat stretch of a room's own wall for a bench: as near the way in as leaves the doorway clear.
    fn bench_site(&self, sector: usize, room: Shape) -> (V2, f32) {
        let mouth = self.mouths[sector];
        let mut best = (f32::MAX, (mouth, 0.0));
        for i in 0..TX * TZ {
            let p = v2((i % TX) as f32 + 0.5, (i / TX) as f32 + 0.5) * TILE;
            if !room.contains(p) || !(0.2..0.8).contains(&self.sd(p)) || p.dist(mouth) > best.0 + 1.0 {
                continue;
            }
            let (pos, yaw) = self.against_wall(p, 0.36);
            let n = v2(yaw.sin(), yaw.cos());
            let side = n.perp();
            let square = n.x.abs().max(n.z.abs()) > 0.995;
            // Backed by the room's own wall, not by a press or a tank, with a yard and a half to work in.
            let wall = (-0.7..0.0).contains(&room.away(pos)) && room.away(pos + n) < room.away(pos);
            let flat = [-0.62, 0.62].iter().all(|&e| (0.28..0.44).contains(&self.sd(pos + side * e)));
            let open = [-0.5, 0.0, 0.5].iter().all(|&e| self.sd(pos + n * 1.5 + side * e) > 1.0);
            if square && wall && flat && open && pos.dist(mouth) < best.0
                && self.stations.iter().all(|s| s.pos.dist(pos) > 4.0)
                && self.doors.iter().all(|d| v2(d.0, d.1).dist(pos) > d.2 + 1.6)
                && self.fittings.iter().all(|f| f.kind > Fitting::BERTH || f.pos.dist(pos) > 1.6)
            {
                best = (pos.dist(mouth), (pos, yaw));
            }
        }
        best.1
    }

    /// A flat stretch of the big cavern's wall, as near its far end as there is one.
    fn pump_site(&self, end: V2) -> (V2, f32) {
        let mut best = (f32::MAX, (end, PI));
        for i in 0..TX * TZ {
            let p = v2((i % TX) as f32 + 0.5, (i / TX) as f32 + 0.5) * TILE;
            if self.sector_at(p) != EXCAVATION || p.dist(end) > 9.0 || !(0.25..0.9).contains(&self.sd(p)) {
                continue;
            }
            let (pos, yaw) = self.against_wall(p, 0.34);
            let n = v2(yaw.sin(), yaw.cos());
            let side = n.perp() * 0.75;
            // Room to stand, and rock behind it from one edge to the other.
            let flat = [side, side * -1.0].iter().all(|&e| (0.1..0.62).contains(&self.sd(pos + e)));
            if flat && self.sd(pos + n * 1.4) > 0.9 && self.sees(pos + n * 1.4, pos) && pos.dist(end) < best.0 {
                best = (pos.dist(end), (pos, yaw));
            }
        }
        best.1
    }

    fn place_lamps(&mut self, rooms: &[Room]) {
        let mut spots: Vec<(V2, usize, f32, V2)> = vec![];
        let fixed = V2::default();
        for (x, z) in [(-6.2, 0.5), (6.2, 0.5), (-4.4, 7.6), (4.4, 7.6)] {
            spots.push((LIFT + v2(x, z), BASE, 1.15, fixed));
        }
        for &(shape, sector, _, rock, deep) in &rooms[1..] {
            // The further in, the less the wiring was ever meant to carry.
            let power = DEPTH_LIGHT[deep as usize] * if rock > 0.5 { 1.35 } else { 1.0 };
            match shape {
                Rect(x0, z0, x1, z1) => {
                    // Doorways are lit by the rooms either side of them.
                    if (x1 - x0).min(z1 - z0) < 3.2 && (x1 - x0).max(z1 - z0) < 5.0 {
                        continue;
                    }
                    let nx = ((x1 - x0) / 8.0).round().max(1.0) as usize;
                    let nz = ((z1 - z0) / 8.0).round().max(1.0) as usize;
                    for i in 0..nx {
                        for j in 0..nz {
                            let u = (i as f32 + 0.5) / nx as f32;
                            let v = (j as f32 + 0.5) / nz as f32;
                            spots.push((v2(lerp(x0, x1, u), lerp(z0, z1, v)), sector as usize, power, fixed));
                        }
                    }
                }
                // Nobody wired the diggings. A cable goes up across the widest gap, and moves on.
                Disc(x, z, r) => {
                    let mid = self.clear_of_rock(v2(x, z - r * 0.25));
                    let gap = |t: f32| (self.cast(mid, V2::facing(t), r), self.cast(mid, V2::facing(t + PI), r));
                    let (t, (a, b)) = (0..12).map(|i| i as f32 * PI / 12.0).map(|t| (t, gap(t)))
                        .max_by(|p, q| (p.1.0 + p.1.1).total_cmp(&(q.1.0 + q.1.1))).unwrap();
                    spots.push((mid + V2::facing(t) * ((a - b) * 0.5), sector as usize, power * STRING_LIGHT, V2::facing(t) * ((a + b) * 0.5)));
                }
                Bore(ax, az, bx, bz, _) => {
                    let (a, b) = (v2(ax, az), v2(bx, bz));
                    if a.dist(b) >= BORE_LAMP_MIN {
                        // In rough rock the same cable runs on along the way.
                        let along = (b - a).norm() * (a.dist(b) * 0.3).min(STRING_SPAN * 0.6);
                        spots.push(((a + b) * 0.5, sector as usize, power * 0.6, if rock > 0.5 { along } else { fixed }));
                    }
                }
            }
        }
        for (p, sector, power, span) in spots {
            let strung = span != fixed;
            let p = if strung { p } else { self.clear_of_rock(p) };
            // One hung just inside a doorway would hide the sign over it.
            if self.sd(p) < 0.6 || self.lamps.iter().any(|l| l.pos.dist(p) < 3.0) || self.doors.iter().any(|d| v2(d.0, d.1).dist(p) < 2.6) {
                continue;
            }
            // Bulbs hang where somebody could reach to change them, clear of the roof all the way along.
            let y = if strung {
                (-4..=4).map(|k| self.ceiling_at(p + span * (k as f32 * 0.24)) - 0.45).fold(3.0, f32::min)
            } else {
                (self.ceiling_at(p) - 0.35).min(4.0)
            };
            self.lamps.push(Lamp { pos: p, y, sector, power, span });
        }
        // The emergency circuit runs on its own: a red lamp by every door and every machine.
        for &(x, z, half, along_x) in &self.doors {
            let side = if along_x { v2(-0.6, half - 0.35) } else { v2(half - 0.35, -0.6) };
            self.lamps.push(Lamp { pos: v2(x, z) + side, y: 2.25, sector: 6, power: 0.34, span: fixed });
        }
        for s in self.stations.iter().filter(|s| s.what == Station::Machine) {
            let n = v2(s.yaw.sin(), s.yaw.cos());
            self.lamps.push(Lamp { pos: s.pos + n * 0.4, y: 2.8, sector: 6, power: 0.4, span: fixed });
        }
    }

    /// The nearest place to hang something that is not against a wall.
    fn clear_of_rock(&self, mut p: V2) -> V2 {
        for _ in 0..12 {
            let d = self.sd(p);
            if d > 1.0 {
                break;
            }
            p += self.normal(p) * (1.1 - d);
        }
        p
    }

    /// The ceiling over a point, including the caverns' domes.
    pub fn ceiling_at(&self, p: V2) -> f32 {
        let (fx, fz) = (clamp(p.x / TILE - 0.5, 0.0, TX as f32 - 1.01), clamp(p.z / TILE - 0.5, 0.0, TZ as f32 - 1.01));
        let (x, z) = (fx as usize, fz as usize);
        let (u, v) = (fx - x as f32, fz - z as f32);
        let i = z * TX + x;
        let grid = |g: &[f32]| lerp(lerp(g[i], g[i + 1], u), lerp(g[i + TX], g[i + TX + 1], u), v);
        let (height, rock) = (grid(&self.ceiling), grid(&self.rock));
        let d = self.sd(p).max(0.0);
        let dome = 4.2 * smoothstep(0.0, 6.5, d);
        let rough = 0.55 * smoothstep(0.0, 1.2, d) * noise3(p.x * 0.55, 7.0, p.z * 0.55);
        height + rock * (dome + rough)
    }

    pub fn rock_at(&self, p: V2) -> f32 {
        self.rock[Self::tile(p)]
    }

    fn place_veins(&mut self, rng: &mut Rng) {
        // Somebody dug every one of the small workings for a reason. The rest can be anywhere in raw rock.
        for (at, r) in self.scrapes.clone() {
            let _ = self.veins.len() < VEINS && (0..60).any(|_| {
                let p = at + V2::facing(rng.range(-PI, PI)) * rng.range(r * 0.6, r);
                self.place_vein(p)
            });
        }
        let mut tries = 0;
        while self.veins.len() < VEINS && tries < 4000 {
            tries += 1;
            self.place_vein(v2(rng.range(4.0, 92.0), rng.range(4.0, 78.0)));
        }
    }

    /// A seam in the rock beside this point, if there is raw rock there with room to swing at it.
    fn place_vein(&mut self, p: V2) -> bool {
        if !(0.3..1.5).contains(&self.sd(p)) || self.rock_at(p) < 0.8 {
            return false;
        }
        let (pos, yaw) = self.against_wall(p, 0.1);
        let approach = pos + v2(yaw.sin(), yaw.cos());
        let fits = self.rock_at(pos) >= 0.8 && self.sd(approach) >= 0.6 && self.sees(approach, pos)
            && self.veins.iter().all(|v| v.pos.dist(pos) >= 6.5)
            && self.stations.iter().all(|s| s.pos.dist(pos) >= 3.0);
        if fits { self.veins.push(Vein { pos, yaw, left: ORE_CAP }); }
        fits
    }

    /// Whether a prop fits, and whether a miner could still walk past in front of it.
    fn fits(&self, prop: &Prop, lanes: &[V2]) -> bool {
        let k = &KINDS[prop.kind as usize];
        let r = k.hx.max(k.hz);
        let n = v2(prop.yaw.sin(), prop.yaw.cos());
        if self.sd(prop.pos) < k.hx.min(k.hz) || self.sd(prop.pos + n.perp() * k.hx) < 0.15 || self.sd(prop.pos - n.perp() * k.hx) < 0.15 {
            return false;
        }
        // The crew fans out in front of the gate. Keep the
        // actual edge of a turned cabinet clear of the first steps.
        let me = prop.solid();
        let in_front = prop.pos.z + k.hx.hypot(k.hz) >= LIFT.z;
        if prop.pos.dist(LIFT) < 5.6
            || (in_front && me.push(LIFT).0 < CREW_START + CLEAR_RUN + WALK_RADIUS)
            || self.stations.iter().any(|s| s.pos.dist(prop.pos) < r + 1.25)
            || self.veins.iter().any(|v| v.pos.dist(prop.pos) < r + 0.95)
            || self.doors.iter().any(|d| v2(d.0, d.1).dist(prop.pos) < d.2 + r + 0.5)
            || self.fittings.iter().any(|f| f.kind <= Fitting::BERTH && (k.h > 1.0 || f.kind == Fitting::VOLTAGE) && f.pos.dist(prop.pos) < r + 1.0)
        {
            return false;
        }
        let lane = prop.front(0.72);
        if self.sd(lane) < 0.68 {
            return false;
        }
        // The way into a small working is one person wide. Anything standing in it shuts the place off.
        if self.crawls.iter().any(|&(from, to)| (0..=8).any(|k| me.push(from + (to - from) * (k as f32 / 8.0)).0 < WALK_RADIUS + 0.3)) {
            return false;
        }
        for other in &self.props {
            let gap = other.pos.dist(prop.pos);
            if gap > 3.0 {
                continue;
            }
            let o = &KINDS[other.kind as usize];
            // Neighbours may touch side by side; anything else needs its circle clear.
            let min = if (wrap_angle(other.yaw - prop.yaw)).abs() < 0.5 { k.hx + o.hx + 0.02 } else { r + o.hx.max(o.hz) };
            if gap < min || other.solid().push(lane).0 < 0.62 {
                return false;
            }
        }
        lanes.iter().all(|&l| l.dist(prop.pos) > 4.0 || me.push(l).0 > 0.62)
    }

    pub(crate) fn add_prop(&mut self, prop: Prop, lanes: &mut Vec<V2>) {
        lanes.push(prop.front(0.72));
        let (x, z) = Self::bucket(prop.pos);
        self.buckets[z * BX + x].push(self.props.len() as u16);
        self.props.push(prop);
    }

    fn place_props(&mut self, rng: &mut Rng, sockets: usize) {
        let mut lanes = vec![];
        let new = |kind: u8, pos: V2, yaw: f32, rng: &mut Rng| Prop { kind, tint: rng.below(4) as u8, pos, yaw, loot: Loot::Empty, used: false };

        // Put the lift sockets and regional cradles first so nothing else takes the floor they
        // need. A private match gives every player this first part of the prop list.
        for k in 0..sockets {
            let out = SOCKETS_AT.x + SOCKET_GAP * (k % (sockets / 2)) as f32;
            let side = if k < sockets / 2 { -1.0 } else { 1.0 };
            self.sockets.push(self.props.len());
            self.add_prop(new(CRADLE, v2(LIFT.x + side * out, SOCKETS_AT.z), 0.0, rng), &mut lanes);
        }
        for s in 1..SECTORS {
            let machine = self.stations[self.machine(s).unwrap()].pos;
            for tries in 0..4000 {
                let near = 3.4 + tries as f32 * 0.0008;
                let p = machine + v2(rng.range(-near, near), rng.range(-near, near));
                if self.sd(p) < 0.6 || self.sector_at(p) != s || !self.sees(p, machine) {
                    continue;
                }
                let (pos, yaw) = self.against_wall(p, 0.55);
                let prop = new(CRADLE, pos, yaw, rng);
                if self.sector_at(pos) == s && pos.dist(machine) < near && self.fits(&prop, &lanes) {
                    self.cradles[s] = self.props.len();
                    self.add_prop(prop, &mut lanes);
                    break;
                }
            }
        }
        // Whoever dug the small workings had a box of their things with them.
        let mut boxes = [0; SECTORS];
        for (at, r) in self.scrapes.clone() {
            let s = self.sector_at(at);
            let own: Vec<u8> = PALETTE[s].iter().copied().filter(|&k| KINDS[k as usize].container).collect();
            for _ in 0..400 {
                let kind = own[rng.below(own.len())];
                let p = at + V2::facing(rng.range(-PI, PI)) * rng.range(r * 0.3, r);
                if !(0.3..1.8).contains(&self.sd(p)) { continue; }
                let (pos, yaw) = self.against_wall(p, KINDS[kind as usize].hz + rng.range(0.08, 0.2));
                let prop = new(kind, pos, yaw, rng);
                if self.rung(pos) == 3 && self.sector_at(pos) == s && self.fits(&prop, &lanes) {
                    self.add_prop(prop, &mut lanes);
                    boxes[s] += 1;
                    break;
                }
            }
        }
        // Then clusters, so that one more crate among crates looks like nothing at all.
        for s in 0..SECTORS {
            let mut placed = 0;
            // Everything that opens has something in it, so there is a limit to them.
            let mut room = EXTRA_LIDS + if s == BASE { 0 } else { LIDS } - boxes[s];
            let shut: Vec<u8> = PALETTE[s].iter().copied().filter(|&k| !KINDS[k as usize].container).collect();
            for _ in 0..6000 {
                if placed == CLUSTERS[s] {
                    break;
                }
                let p = v2(rng.range(4.0, 92.0), rng.range(4.0, 78.0));
                let d = self.sd(p);
                if d < 0.3 || self.sector_at(p) != s {
                    continue;
                }
                let island = d > 3.0 && rng.chance(0.5);
                if !island && d > 1.8 {
                    continue;
                }
                let mut kinds = [PALETTE[s][rng.below(PALETTE[s].len())]; 2];
                if rng.chance(0.45) {
                    kinds[1] = PALETTE[s][rng.below(PALETTE[s].len())];
                }
                let count = 2 + rng.below(4);
                let base_yaw = rng.range(0.0, 6.28);
                let side = v2(base_yaw.sin(), base_yaw.cos()).perp();
                let (mut along, mut any) = (0.0, false);
                for i in 0..count {
                    let mut kind = kinds[(i % 3 == 2) as usize];
                    if room == 0 && KINDS[kind as usize].container { kind = shut[rng.below(shut.len())]; }
                    let k = &KINDS[kind as usize];
                    let step = along + k.hx + rng.range(0.03, 0.16);
                    let (pos, yaw) = if island {
                        (p + side * step + side.perp() * rng.range(-0.08, 0.08), base_yaw)
                    } else {
                        let tangent = self.normal(p).perp();
                        self.against_wall(p + tangent * step, k.hz + rng.range(0.08, 0.2))
                    };
                    let loose = if kind == CHAIR || kind == BOULDER { 0.4 } else { 0.07 };
                    let prop = new(kind, pos, yaw + rng.range(-loose, loose), rng);
                    if self.sector_at(pos) == s && self.fits(&prop, &lanes) {
                        room -= (KINDS[kind as usize].container && room > 0) as usize;
                        self.add_prop(prop, &mut lanes);
                        any = true;
                    }
                    along = step + k.hx;
                }
                placed += any as usize;
            }
        }
    }

    /// Nobody can count the boxes at a dead end and know whether one of them is a hunter. Some workings have none,
    /// some have two or three, and now and then the seam ran out. Things change into others that take no more room, so the
    /// mine keeps its shape and each region its number of boxes. In the Shaft nothing opens at all.
    fn vary_workings(&mut self, rng: &mut Rng) {
        let opens = |p: &Prop| p.kind != CRADLE && KINDS[p.kind as usize].container;
        let boxes = |map: &Self, s: usize| (0..map.props.len()).filter(|&i| opens(&map.props[i]) && map.sector_at(map.props[i].pos) == s).collect::<Vec<_>>();
        for i in boxes(self, BASE) { self.props[i].kind = plain(self.props[i].kind); }
        let before: Vec<usize> = (0..SECTORS).map(|s| boxes(self, s).len()).collect();
        let mut lanes: Vec<V2> = self.props.iter().map(|p| p.front(0.72)).collect();
        for (at, r) in self.scrapes.clone() {
            let s = self.sector_at(at);
            let mut here: Vec<usize> = boxes(self, s).into_iter().filter(|&i| self.props[i].pos.dist(at) < r + 0.7).collect();
            let want = match rng.unit() {
                u if u < BARE_WORKING => 0,
                u if u < BARE_WORKING + PAIRED_WORKING => 2,
                u if u < BARE_WORKING + PAIRED_WORKING + CROWDED_WORKING => 3,
                _ => 1,
            };
            rng.shuffle(&mut here);
            for &i in here.iter().skip(want) { self.props[i].kind = plain(self.props[i].kind); }
            let own: Vec<u8> = PALETTE[s].iter().copied().filter(|&k| KINDS[k as usize].container).collect();
            let mut short = want.saturating_sub(here.len());
            for _ in 0..400 {
                if short == 0 { break; }
                let kind = own[rng.below(own.len())];
                let p = at + V2::facing(rng.range(-PI, PI)) * rng.range(r * 0.3, r);
                if !(0.3..1.8).contains(&self.sd(p)) { continue; }
                let (pos, yaw) = self.against_wall(p, KINDS[kind as usize].hz + rng.range(0.08, 0.2));
                let prop = Prop { kind, tint: rng.below(4) as u8, pos, yaw, loot: Loot::Empty, used: false };
                if self.rung(pos) == 3 && self.sector_at(pos) == s && self.fits(&prop, &lanes) {
                    self.add_prop(prop, &mut lanes);
                    short -= 1;
                }
            }
        }
        for (s, &had) in before.iter().enumerate().skip(1) {
            let now = boxes(self, s).len();
            let mut others: Vec<usize> = (0..self.props.len())
                .filter(|&i| self.sector_at(self.props[i].pos) == s && self.rung(self.props[i].pos) < 3
                    && if now > had { opens(&self.props[i]) } else { lidded(self.props[i].kind).is_some() })
                .collect();
            rng.shuffle(&mut others);
            for &i in others.iter().take(now.abs_diff(had)) {
                let p = &mut self.props[i];
                p.kind = if now > had { plain(p.kind) } else { lidded(p.kind).unwrap() };
            }
        }
        for (at, r) in self.scrapes.clone() {
            let Some(k) = self.veins.iter().position(|v| v.pos.dist(at) < r + 0.7).filter(|_| rng.chance(SPENT_WORKING)) else { continue };
            let old = self.veins.swap_remove(k);
            let moved = (0..400).any(|_| {
                let p = v2(rng.range(4.0, 92.0), rng.range(4.0, 78.0));
                if !self.place_vein(p) { return false; }
                let v = &self.veins[self.veins.len() - 1];
                let face = v.pos + V2::facing(v.yaw);
                let clear = self.scrapes.iter().all(|&(at, r)| at.dist(v.pos) > r + 1.5) && self.props.iter().all(|p| {
                    let k = &KINDS[p.kind as usize];
                    v.pos.dist(p.pos) >= k.hx.max(k.hz) + 0.95 && p.solid().push(face).0 > 0.62
                });
                if !clear { self.veins.pop(); }
                clear
            });
            if !moved { self.veins.push(old); }
        }
    }

    fn hide_loot(&mut self, rng: &mut Rng) {
        let mut boxes: Vec<usize> = (0..self.props.len()).filter(|&i| self.props[i].kind != CRADLE && KINDS[self.props[i].kind as usize].container).collect();
        rng.shuffle(&mut boxes);
        // Favour one box in a first room where there is one, then the boxes furthest in.
        let mut missed = [false; SECTORS];
        boxes.sort_by_cached_key(|&i| {
            let (s, rung) = (self.sector_at(self.props[i].pos), self.rung(self.props[i].front(0.5)));
            if rung == 1 && !std::mem::replace(&mut missed[s], true) { 0 } else { 4 - rung }
        });
        let mut shut = [0; SECTORS];
        for &i in &boxes {
            let s = self.sector_at(self.props[i].pos);
            // `Workshop::deal` shuts the rest as it fills them.
            self.props[i].used = s == BASE || shut[s] >= LIDS;
            shut[s] += 1;
        }
        for p in self.props.iter_mut().filter(|p| p.kind == CRADLE) {
            p.loot = Loot::Core;
        }
    }
}

#[test]
fn reserve_mine_is_accessible_on_its_first_packing() {
    for sockets in std::collections::BTreeSet::from(LIFT_CELLS) {
        let (map, nav) = Map::reserve(sockets, true);
        assert_eq!(map.sockets.len(), sockets);
        assert!(map.accessible(&nav), "{sockets} lift sockets");
    }
}

/// Fill unknown tiles from their known neighbours, outward.
fn spread(grid: &mut [f32], known: &[bool]) {
    let mut known = known.to_vec();
    for _ in 0..8 {
        let before = known.clone();
        for z in 1..TZ - 1 {
            for x in 1..TX - 1 {
                let i = z * TX + x;
                if before[i] {
                    continue;
                }
                let (mut sum, mut n) = (0.0, 0.0);
                for j in [i - 1, i + 1, i - TX, i + TX] {
                    if before[j] {
                        sum += grid[j];
                        n += 1.0;
                    }
                }
                if n > 0.0 {
                    grid[i] = sum / n;
                    known[i] = true;
                }
            }
        }
    }
}

fn blur(grid: &mut [f32], w: usize, h: usize) {
    let src = grid.to_vec();
    for z in 1..h - 1 {
        for x in 1..w - 1 {
            let i = z * w + x;
            let cross = src[i - 1] + src[i + 1] + src[i - w] + src[i + w];
            let corners = src[i - w - 1] + src[i - w + 1] + src[i + w - 1] + src[i + w + 1];
            grid[i] = (src[i] * 4.0 + cross * 2.0 + corners) / 16.0;
        }
    }
}

fn distance_field(layout: &Layout) -> Vec<f32> {
    let open: Vec<bool> = (0..GX * GZ)
        .map(|i| {
            let p = v2(((i % GX) as f32 + 0.5) * CELL, ((i / GX) as f32 + 0.5) * CELL);
            layout.rooms.iter().any(|o| o.0.contains(p)) && !layout.solids.iter().any(|s| s.contains(p))
        })
        .collect();
    let to_rock = transform(&open, false);
    let to_open = transform(&open, true);
    let mut sdf: Vec<f32> = (0..GX * GZ)
        .map(|i| if open[i] { (to_rock[i].sqrt() - 0.5) * CELL } else { (0.5 - to_open[i].sqrt()) * CELL })
        .collect();
    // The transform sees staircases on every curve; a light blur turns them back into curves.
    for _ in 0..3 {
        blur(&mut sdf, GX, GZ);
    }
    sdf
}

/// Squared distance in cells to the nearest cell whose openness is `target` (Felzenszwalb and Huttenlocher).
fn transform(open: &[bool], target: bool) -> Vec<f32> {
    let mut grid: Vec<f32> = open.iter().map(|&o| if o == target { 0.0 } else { 1e12 }).collect();
    let mut line = vec![0.0; GX.max(GZ)];
    for z in 0..GZ {
        line[..GX].copy_from_slice(&grid[z * GX..(z + 1) * GX]);
        envelope(&line[..GX], |x, d| grid[z * GX + x] = d);
    }
    for x in 0..GX {
        for z in 0..GZ {
            line[z] = grid[z * GX + x];
        }
        envelope(&line[..GZ], |z, d| grid[z * GX + x] = d);
    }
    grid
}

fn envelope(f: &[f32], mut out: impl FnMut(usize, f32)) {
    let n = f.len();
    let (mut v, mut z) = (vec![0usize; n], vec![0f64; n + 1]);
    let f = |i: usize| f[i] as f64;
    let mut k = 0;
    (z[0], z[1]) = (-1e20, 1e20);
    for q in 1..n {
        loop {
            let p = v[k];
            let s = ((f(q) + (q * q) as f64) - (f(p) + (p * p) as f64)) / (2.0 * (q as f64 - p as f64));
            if s <= z[k] && k > 0 {
                k -= 1;
                continue;
            }
            k += 1;
            v[k] = q;
            z[k] = s;
            z[k + 1] = 1e20;
            break;
        }
    }
    k = 0;
    for q in 0..n {
        while z[k + 1] < q as f64 {
            k += 1;
        }
        let d = q as f64 - v[k] as f64;
        out(q, (d * d + f(v[k])) as f32);
    }
}
