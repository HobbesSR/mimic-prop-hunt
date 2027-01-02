//! A match. One `step` is a sixtieth of a second; nothing here knows about rendering or sockets.

use crate::bots::Brain;
use crate::chronicle::Chronicle;
use crate::dormant::Awake;
use crate::gas::{Gas, spray_reaches};
use crate::light::{CHANNELS, EMERGENCY, Light, SHAFT, look};
use crate::map::*;
use crate::math::*;
use crate::nav::Nav;
use crate::pull::Tug;
use crate::recovery::Sweep;
use crate::sonar::Sonar;
use crate::tuning::*;
use crate::veil::Veil;
use crate::work::{BLOWS, Work};
use crate::workshop::{Kit, LeftTool, Works, Workshop};

mod miner;
mod pounce;
pub use pounce::{Pounce, PounceLight};
use pounce::Shove;

const STEPS_PER_SECOND: f32 = 60.0;
pub const DT: f32 = 1.0 / STEPS_PER_SECOND;

/// The shutter across the Shaft mouth leaves the landing clear until the cage arrives.
pub(crate) fn landing_gates() -> impl Iterator<Item = Obb> {
    LIFT_DOORS.iter().map(|&(x, z, half, along_x)| {
        let (hx, hz) = if along_x { (0.1, half) } else { (half, 0.1) };
        Obb::new(v2(x, z), hx, hz, 0.0, 3.0)
    })
}

/// Input bits. `BTN` in web/src/core.js mirrors these.
pub mod btn {
    pub const SPRINT: u32 = 1;
    pub const CROUCH: u32 = 2;
    pub const USE: u32 = 4;
    pub const FIRE: u32 = 8;
    pub const ALT: u32 = 16;
    pub const FLARE: u32 = 32;
    pub const LAMP: u32 = 64;
    pub const DROP: u32 = 128;
    pub const SET: u32 = 256;
    pub const RALLY: u32 = 512;
    /// The axes move a mechanism instead of the player's feet.
    pub const HAND: u32 = 1024;
    pub const DRAW: u32 = 2048;
    pub const SWEEP: u32 = 4096;
    pub const CYCLE: u32 = 8192;
}

#[derive(Clone, Copy, Default, Debug)]
pub struct Input {
    pub seq: u32,
    pub buttons: u32,
    /// Strafe right and walk forward, each -1..1.
    pub mx: f32,
    pub mz: f32,
    pub yaw: f32,
    pub pitch: f32,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Team {
    Miner,
    Mimic,
}

/// Props are named by handle: an index into the map's props, or this plus a slot for a set mimic.
pub const DISGUISED: usize = 1000;

/// A hunter can have an open back to strike and another miner watching it at the same time.
#[derive(Default)]
pub struct Contact {
    pub prey: Option<usize>,
    /// A guarded miner in the line of an optional frontal pounce.
    pub front: Option<usize>,
    pub guarded: bool,
    /// Fraction of the shortest wait for a miner who would otherwise be in reach.
    pub breakaway: f32,
}

/// Resolve soft body contact first. Even a charging miner cannot push a hunter through the cage.
#[derive(Default)]
pub struct Solids {
    pub walls: Vec<Obb>,
    pub players: Vec<V2>,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Focus {
    None,
    Prop(usize),
    Vein(usize),
    Station(usize),
    Core(usize),
    /// A repair kit on the floor.
    Kit(usize),
    /// Richium on the floor.
    Heap(usize),
    /// A tool on the floor.
    Tool(usize),
    /// The root of a spore, by its number.
    Root(usize),
}

/// The right hand stays as the last action left it until the miner draws or starts new work.
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum Tool {
    Hands,
    Spray,
    Pick,
    Scanner,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Job {
    None,
    Search(usize),
    Mine(usize),
    Resupply(usize),
    Scan(usize),
    Deposit(usize),
    CallLift(usize),
    Spray,
    Draw,
    Sabotage(usize),
    Morph(usize),
    /// Put a cell back in an empty cradle.
    Seat(usize),
    /// Discard the whole shell and run bare again.
    Shed,
    /// Come out of cover towards one turned back. Check again on landing.
    Spring { victim: usize, direction: V2 },
    /// Tap to exchange the tool on the suit with one on this peg.
    Equip(usize),
    /// Mend a machine, a bench or a length of pipe.
    Repair(usize),
    /// Mend a tool in the vise.
    Rebuild(usize, Kit),
    Seal(usize),
    /// Make a repair kit.
    Assemble(usize),
    /// Tap to take a repair kit off the rack, or to put one back.
    Kit(usize),
    /// Bolt a collar round a pipe.
    Fit(usize),
    /// Hold on to a pinned crewmate and haul.
    Pull(usize),
    /// Drill a spore out of the floor.
    Uproot(usize),
}

impl Job {
    pub fn splicing(self) -> bool {
        matches!(self, Job::Repair(_) | Job::Rebuild(_, _) | Job::Assemble(_))
    }

    /// Hauling round the wheel on a valve.
    pub fn turning(self) -> bool {
        matches!(self, Job::Seal(_) | Job::Fit(_))
    }

    /// Over at the press of a key.
    pub fn at_once(self) -> bool {
        matches!(self, Job::Equip(_) | Job::Kit(_))
    }

    pub fn pulling(self) -> bool {
        matches!(self, Job::Pull(_))
    }

    pub fn changing(self) -> bool {
        matches!(self, Job::Morph(_) | Job::Shed)
    }

    pub fn code(self) -> f32 {
        match self {
            Job::None => 0.0,
            Job::Search(_) => 1.0,
            Job::Mine(_) => 2.0,
            Job::Resupply(_) => 3.0,
            Job::Scan(_) => 4.0,
            Job::Deposit(_) => 6.0,
            Job::CallLift(_) => 7.0,
            Job::Spray => 8.0,
            Job::Draw => 9.0,
            Job::Sabotage(_) => 10.0,
            Job::Morph(_) => 11.0,
            Job::Seat(_) => 12.0,
            Job::Shed => 14.0,
            Job::Spring { .. } => 15.0,
            Job::Equip(_) => 16.0,
            Job::Repair(_) => 17.0,
            Job::Rebuild(_, _) => 18.0,
            Job::Seal(_) => 19.0,
            Job::Assemble(_) => 20.0,
            Job::Kit(_) => 21.0,
            Job::Fit(_) => 22.0,
            Job::Pull(_) => 23.0,
            Job::Uproot(_) => 24.0,
        }
    }

    /// The hardware being worked, independent of where the miner is looking this step.
    pub fn mechanism(self) -> Focus {
        match self {
            Job::Search(h) | Job::Seat(h) => Focus::Prop(h),
            Job::Mine(v) => Focus::Vein(v),
            Job::Uproot(id) => Focus::Root(id),
            Job::Repair(s) | Job::Rebuild(s, _) | Job::Seal(s) | Job::Assemble(s) | Job::Fit(s) => Focus::Station(s),
            Job::Resupply(s) | Job::Deposit(s) | Job::CallLift(s) => Focus::Station(s),
            _ => Focus::None,
        }
    }
}

/// What a mimic has done to a miner.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Held {
    No,
    Snared(usize),
    Grappled(usize),
}

/// The same bond from the mimic's end, with its progress in seconds.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Grip {
    Open,
    Snare { victim: usize, t: f32, len: f32 },
    Grapple { victim: usize, t: f32, len: f32 },
    Digest(f32),
}

/// What happened, for sound, effects and the message feed. web/src/core.js mirrors the order.
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum What {
    Footstep,
    Skitter,
    SetDown,
    GetUp,
    Sonar,
    ScanStart,
    ScanClear,
    ScanMimic,
    Spray,
    Repelled,
    Snare,
    Grapple,
    Eaten,
    Freed,
    Rummage,
    Loot,
    Pick,
    Ore,
    CoreTaken,
    CoreFed,
    OreBanked,
    Blackout,
    Relight,
    Act,
    LiftCalled,
    LiftHere,
    LiftGone,
    FlareThrown,
    Twitch,
    Phantom,
    Heartbeat,
    Resupplied,
    Sabotage,
    Over,
    Morph,
    Rally,
    Hatched,
    CoreDropped,
    Bluffed,
    Ratchet,
    /// Light on bare skin, loud enough for everyone.
    Seared,
    /// A sprayed hunter has its powers back.
    Recovered,
    Misted,
    Draw,
    Ready,
    Mirage,
    /// A machine has turned something out: a lump of richium, or a repair kit.
    Made,
    /// Somebody took a find out of a lid.
    Salvaged,
    Repaired,
    Rebuilt,
    Equipped,
    Rupture,
    Sealed,
    Planted,
    SporeHit,
    KitLost,
    GridLost,
    Bloom,
    KitMade,
    KitTaken,
    KitDropped,
    Collared,
    /// Hands on somebody pinned, and one side's strike in the contest that follows.
    TookHold,
    Strike,
    /// Richium off the floor and back onto it, and how many lumps.
    OreTaken,
    OreDropped,
    /// A region's receptacle has gone, and is dragging the grid down. Then somebody has cut it off.
    Shorted,
    CutOff,
    /// For the searcher alone. Fuel added, or none for a flare when those are awake.
    Provisioned,
    /// A miner put a kit back on the rack.
    KitReturned,
    /// Report only. This miner's sweep picked up this mimic's tag.
    TagAnswered,
    /// A miner set their tool down on purpose.
    ToolDropped,
    /// Private. The searcher opened their last tag, real or a trap.
    TagMatched,
    // Frontal pounces. First the miner, then the hunter.
    Shoved,
    WallHit,
    WallPin,
    Dazzled,
    /// Report only. This hunter first came into this miner's view.
    FirstSight,
}

/// Who gets to know.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum To {
    All,
    Mimics,
    One(usize),
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum KitLoss {
    Gas,
    Cut,
    Sprint,
    Pin,
}

#[derive(Clone, Copy, Debug)]
pub struct Event {
    pub seq: u32,
    pub what: What,
    pub to: To,
    pub a: f32,
    pub b: f32,
    pub pos: V2,
    /// Native reports use the cause of the final damage. Snapshots carry the slot and tool only.
    pub loss: Option<KitLoss>,
}

#[derive(Clone, Debug)]
pub struct Actor {
    pub team: Team,
    pub human: bool,
    pub alive: bool,
    pub escaped: bool,
    pub name: u8,
    pub pos: V2,
    pub vel: V2,
    pub yaw: f32,
    pub pitch: f32,
    pub crouch: bool,
    pub sprint: bool,
    pub focus: Focus,
    pub job: Job,
    pub job_t: f32,
    pub work: Work,
    /// What they last let go of before it was done. Both hands off it, it stays where it was.
    pub left: Option<(Job, Work, f32)>,
    pub job_len: f32,
    pub stride: f32,
    pub input: Input,
    pub before: u32,
    pub light: f32,

    pub lamp: bool,
    pub fuel: f32,
    pub winded: bool,
    pub charges: i32,
    pub sweep: Sweep,
    pub boost: f32,
    pub tool: Tool,
    /// A portable specialist tool worn in addition to the standard kit.
    pub kit: Kit,
    pub wear: f32,
    /// The next job needs a fresh press after a repair, draw or escape.
    pub(crate) wait_release: bool,
    /// A crimper at a partly stocked rack can still choose to take a kit on release.
    rack_press: f32,
    pub flares: i32,
    pub fear: f32,
    /// Lumps of richium and power cells, in their arms or on the hooks of a harness: see `hooks`. A repair kit is always in the hands.
    pub ore: i32,
    pub cells: i32,
    pub parts: bool,
    pub held: Held,
    breakaway_until: u32,
    pub beat: f32,

    /// A new hunter has no shell. Kind and tint become meaningful on its first successful copy.
    pub native: bool,
    /// Imitating a gear tag while set.
    pub calling: bool,
    pub concentration: f32,
    pub answered: u32,
    pub incubation: f32,
    pub kind: u8,
    pub tint: u8,
    pub used: bool,
    /// The disguise's yaw. It follows the view while roaming and stays put once set.
    pub body: f32,
    /// 0 with legs out, 1 when it is a prop.
    pub set: f32,
    pub setting: bool,
    pub seen: bool,
    pub tag: f32,
    pub repelled: f32,
    pub ringing: f32,
    pub in_mist: bool,
    /// Light landing on the body where it stands, 0 to 1, and how much of it bare skin is feeling.
    pub glare: f32,
    pub exposure: f32,
    pub seared: bool,
    /// Recoiling from a jet or a pounce into the light.
    pub stagger: f32,
    /// The miner's skid, recovery and place of impact.
    shove: Option<Shove>,
    pub grip: Grip,
    /// Somebody is pulling its victim the other way.
    pub tug: Option<Tug>,
    pub cooldown: f32,
    pub sonar: f32,
    /// Seconds until the shell shivers, and how long it has sat here without getting up.
    pub tell: f32,
    pub sat: f32,
    pub blend: f32,
    /// Holding its breath under a scan: the needle must finish inside -1..1.
    pub needle: f32,

    /// Cores fed, ore banked, rescues, mimics exposed; or miners eaten, ambushes, scans bluffed, metres stalked.
    pub stats: [f32; 4],
    pub brain: Brain,
}

impl Actor {
    pub fn eye(&self) -> f32 {
        if self.crouch { EYE_CROUCH } else { EYE }
    }
    pub fn free(&self) -> bool {
        self.held == Held::No
    }
    /// With something the lift wants: a cell, or a heap of richium. A harness has it on their back, and otherwise it
    /// takes both arms.
    pub fn hauling(&self) -> bool {
        self.cells > 0 || self.ore > 0
    }
    /// What they are hauling, counted in armfuls. A cell is one.
    pub fn loads(&self) -> i32 {
        self.cells + (self.ore + ORE_CAP - 1) / ORE_CAP
    }
    /// How many loads they could haul: one in the arms, or one on each hook of a harness.
    pub fn hooks(&self) -> i32 {
        if self.harnessed() { HOOKS } else { 1 }
    }
    /// Whether there is anywhere to put another cell. It takes free hands to lift one, even onto a hook.
    pub fn cell_room(&self) -> bool {
        !self.laden() && self.loads() < self.hooks()
    }
    /// Wearing a harness that works.
    pub fn harnessed(&self) -> bool {
        self.has(Kit::Harness)
    }
    /// Wearing a tool that has broken. It does nothing until it has been to the repair bench.
    pub fn spent(&self) -> bool {
        self.kit != Kit::None && self.wear >= 1.0
    }
    /// The tool they can work with. A broken one is only weight.
    pub fn working(&self) -> Kit {
        if self.spent() { Kit::None } else { self.kit }
    }
    pub fn has(&self, kit: Kit) -> bool {
        self.kit == kit && !self.spent()
    }
    /// Hauling in their arms, which is slow, and too heavy to run with.
    pub fn burdened(&self) -> bool {
        self.hauling() && !self.harnessed()
    }
    /// With both hands full.
    pub fn laden(&self) -> bool {
        self.burdened() || self.parts
    }
    /// With anything at all, in the hands or on the back.
    pub fn carrying(&self) -> bool {
        self.hauling() || self.parts
    }
    /// Room for more richium, in lumps.
    pub fn ore_room(&self) -> i32 {
        if self.parts { 0 } else { (self.hooks() - self.cells) * ORE_CAP - self.ore }
    }
    pub fn breakaway(&self, tick: u32) -> f32 {
        if tick >= self.breakaway_until {
            return 0.0;
        }
        ((self.breakaway_until - tick) as f32 * DT / BREAKAWAY).min(1.0)
    }
    pub fn free_miner(&self) -> bool {
        self.team == Team::Miner && self.alive && !self.escaped && self.free()
    }
    /// The worst of a spraying: its legs run backwards whatever it wants.
    pub fn reeling(&self) -> bool {
        forced_back(self.repelled)
    }
    /// Sprayed too badly to grab, copy or fold.
    pub fn seized(&self) -> bool {
        self.repelled > SPRAY_HAZE
    }
    /// The same patch of floor stings more without a shell.
    pub fn skin_light(&self) -> f32 {
        if self.native { (self.glare * BARE_GLARE).min(1.0) } else { self.glare }
    }
    pub fn wearing(&self, prop: &Prop) -> bool {
        !self.native && self.kind == prop.kind && self.tint == prop.tint && self.used == prop.used
    }
    /// Passing for a prop: legs in, eyes shut.
    pub fn hidden(&self) -> bool {
        self.team == Team::Mimic && self.alive && !self.native && self.set >= 1.0
    }
    /// Folded for so long that nothing but its own sonar will shake it.
    pub fn still(&self) -> bool {
        self.hidden() && self.sat >= STILL_AFTER
    }
    /// Nothing to steer in this job: they only have to hold on until it is done.
    pub fn just_holding(&self) -> bool {
        matches!(self.job, Job::Deposit(_) | Job::Uproot(_)) || matches!(self.job, Job::Mine(_)) && self.has(Kit::Drill)
    }
    /// Both hands and the whole visor full of a lock, a panel or a rock face. They see no more than its edges, and
    /// have nothing free to fend a hunter off with, whichever way they face.
    pub fn head_down(&self) -> bool {
        self.team == Team::Miner && self.job.mechanism() != Focus::None && !self.just_holding()
    }
    pub fn disguise(&self) -> Prop {
        Prop { kind: self.kind, tint: self.tint, pos: self.pos, yaw: self.body, loot: Loot::Empty, used: self.used }
    }
    pub fn victim(&self) -> Option<usize> {
        match self.grip {
            Grip::Snare { victim, .. } | Grip::Grapple { victim, .. } => Some(victim),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Mist {
    pub pos: V2,
    pub by: usize,
    pub age: f32,
}

impl Mist {
    pub fn radius(&self) -> f32 {
        let left = 1.0 - self.age / MIST_LIFE;
        lerp(MIST_START, MIST_RADIUS, 1.0 - left * left)
    }

    fn reaches(&self, map: &Map, pos: V2, margin: f32) -> bool {
        let delta = pos - self.pos;
        let d = delta.len();
        d <= self.radius() + margin && map.cast(self.pos, delta.norm(), d) >= d
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Flare {
    pub pos: V2,
    pub y: f32,
    pub vel: V2,
    pub vy: f32,
    pub left: f32,
}

impl Flare {
    /// The stick still lights the way after its white-hot centre dies down.
    pub fn strength(&self) -> f32 {
        let fade = clamp((FLARE_BURN - self.left - FLARE_HOT) / FLARE_FADE, 0.0, 1.0);
        (1.0 - fade * (1.0 - FLARE_EMBER)) * clamp(self.left / 2.0, 0.0, 1.0)
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Lift {
    Waiting,
    Called(f32),
    Open(f32),
    Gone,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Outcome {
    Playing = 0,
    /// At least one free miner rode the lift up.
    Escaped = 1,
    /// Every miner was eaten.
    Eaten = 2,
    /// The crew missed the last call for the lift.
    Dark = 3,
    /// The lift left without a free miner aboard.
    Abandoned = 4,
}

pub struct Sim {
    pub seed: u32,
    /// Rules for this shift, including any local variants.
    pub awake: Awake,
    pub map: Map,
    pub light: Light,
    pub nav: Nav,
    pub rng: Rng,
    pub tick: u32,
    pub time: f32,
    /// The film runs during the descent. The shift and the winch start on landing.
    pub shift_tick: u32,
    descent: u32,
    /// What is left of the shift before nothing about it gets any worse. The acts go by it.
    pub clock: f32,
    /// How steady the grid is, from 1 down to 0. The red lamps have their own circuit.
    pub grid: f32,
    pub act: usize,
    pub ambient: f32,
    pub outcome: Outcome,
    pub stowaway: bool,
    pub actors: Vec<Actor>,
    /// Cells and repair kits lying on the ground.
    pub cores: Vec<V2>,
    pub parts: Vec<V2>,
    pub tools: Vec<LeftTool>,
    /// Richium that somebody has cut or put down, and how many lumps. None is more than one miner can lift.
    pub heaps: Vec<(V2, i32)>,
    pub flares: Vec<Flare>,
    pub mists: Vec<Mist>,
    pub(crate) sonar: Sonar,
    /// What a scanner has read as safe: a prop handle, when that is forgotten, and who scanned it. Nobody else is told.
    pub cleared: Vec<(usize, f32, usize)>,
    pub lift: Lift,
    /// Cells the last shift had left in the lift's own sockets.
    pub loaded: i32,
    pub ore: i32,
    pub quota: i32,
    pub shop: Workshop,
    /// Seconds since the grid died. The hive grows bolder on them.
    pub night: f32,
    /// Wear on each of the map's stations, in their order.
    pub works: Vec<Works>,
    pub gas: Gas,
    /// Per region: no cell in its cradle, and how far its machine is through the next thing it makes.
    pub dark: [bool; SECTORS],
    pub made: [f32; SECTORS],
    /// Lumps the press has got out of the last shift's hopper.
    pub pressed: i32,
    /// Regions whose receptacle is shorting. It does until somebody cuts it off, and is broken until somebody mends it.
    pub shorted: [bool; SECTORS],
    /// What each lamp circuit is fed, and what it gives at this moment. They part while the grid shakes.
    pub feed: [f32; CHANNELS],
    pub power: [f32; CHANNELS],
    pub sabotage: f32,
    pub events: Vec<Event>,
    pub event_seq: u32,
    pub chronicle: Chronicle,
    /// What a match on a server keeps from the browsers of the crew. None in solo play, where the page runs it all.
    pub veil: Option<Veil>,
}

impl Sim {
    pub fn new(seed: u32, miners: usize, mimics: usize) -> Sim {
        Self::waking(seed, miners, mimics, Awake::PLAYED)
    }

    /// A whole bot shift, from the first step of the crew's descent.
    pub fn shift(seed: u32, miners: usize, mimics: usize, awake: Awake) -> Sim {
        let mut sim = Self::waking(seed, miners, mimics, awake);
        sim.descend(DESCENT_STEPS);
        sim
    }

    /// Rebuild a particular set of rules, including the mine in an older recording.
    pub fn waking(seed: u32, miners: usize, mimics: usize, awake: Awake) -> Sim {
        let mut rng = Rng::new(seed);
        let (map, _) = Map::with_nav(&mut rng, Self::sockets_for(miners), awake.has(Awake::SHUT_LIDS));
        // Keep the lottery out of the match random stream.
        Self::furnished(seed, miners, mimics, awake, map, rng, Rng::new(seed ^ 0x7483_2b0d), None)
    }

    /// A shift for a server. The seed digs the rock and may be told to anybody. Everything else comes from the
    /// secret, which may not. `None` if this rock cannot be furnished.
    pub fn private(seed: u32, secret: [u64; 2], miners: usize, mimics: usize, awake: Awake) -> Option<Sim> {
        let mut deck = Rng::keyed(secret, 0);
        let map = Map::private(seed, &mut deck, Self::sockets_for(miners), awake.has(Awake::SHUT_LIDS))?;
        let veil = Veil::new(secret, &map);
        Some(Self::furnished(seed, miners, mimics, awake, map, deck, Rng::keyed(secret, 1), Some(veil)))
    }

    /// The same shift as a browser may know it, for its picture and for predicting a walk. Nobody plays it.
    pub fn outline(seed: u32, plan: &[f32], miners: usize, mimics: usize, awake: Awake) -> Option<Sim> {
        let map = Map::outline(seed, plan, Self::sockets_for(miners))?;
        Some(Self::furnished(seed, miners, mimics, awake, map, Rng::new(seed), Rng::new(seed), None))
    }

    fn sockets_for(miners: usize) -> usize {
        LIFT_CELLS[miners.min(LIFT_CELLS.len() - 1)]
    }

    #[allow(clippy::too_many_arguments)]
    fn furnished(seed: u32, miners: usize, mimics: usize, awake: Awake, mut map: Map, rng: Rng, lottery: Rng, veil: Option<Veil>) -> Sim {
        let crew = miners.min(LIFT_CELLS.len() - 1);
        let (sockets, lit, found) = (LIFT_CELLS[crew], LIT_BY_CREW[crew], FOUND_BY_CREW[crew]);
        // The mine is dug round every fixture, so waking a rule moves nothing else.
        map.stations.retain(|s| awake.hangs(s.what));
        let nav = Nav::new(&map);
        let light = Light::bake(&map);
        let mut sim = Sim {
            seed,
            awake,
            shop: Workshop::deal(&mut map, &nav, lottery, miners, found + SPARE_CELLS, awake),
            gas: Gas::new(&map, miners),
            works: vec![Works::default(); map.stations.len()],
            map,
            light,
            nav,
            rng,
            tick: 0,
            shift_tick: 0,
            descent: 0,
            time: 0.0,
            clock: CLOCK,
            grid: 1.0,
            night: 0.0,
            act: 0,
            ambient: 1.0,
            outcome: Outcome::Playing,
            stowaway: false,
            actors: vec![],
            cores: vec![],
            parts: vec![],
            tools: vec![],
            heaps: vec![],
            flares: vec![],
            mists: vec![],
            sonar: Sonar::default(),
            cleared: vec![],
            lift: Lift::Waiting,
            loaded: (sockets - lit - found) as i32,
            ore: 0,
            quota: LIFT_LOADS[crew] * ORE_CAP,
            dark: [false; SECTORS],
            made: [0.0; SECTORS],
            pressed: 0,
            shorted: [false; SECTORS],
            feed: [1.0; CHANNELS],
            power: [1.0; CHANNELS],
            sabotage: FIRST_CUT,
            events: vec![],
            event_seq: 0,
            chronicle: Chronicle::default(),
            veil,
        };
        // The last shift had already brought in what this crew is too small to fetch, from the deep end
        // first. The regions it took them from start dark, and nobody has mended a machine in months.
        let line = sim.gas.line;
        for &s in &line[..SECTORS - 1 - lit] {
            sim.map.props[sim.map.cradles[s]].used = true;
            (sim.dark[s], sim.feed[s], sim.power[s]) = (true, 0.0, 0.0);
        }
        for k in sim.loaded as usize..sockets {
            let h = sim.map.sockets[k];
            sim.map.props[h].used = true;
        }
        for (works, at) in sim.works.iter_mut().zip(&sim.map.stations) {
            if at.what == Station::Machine { *works = Works { wear: 1.0, broken: true }; }
        }
        for i in 0..miners {
            let a = (i as f32 - (miners as f32 - 1.0) / 2.0) * 0.42;
            let pos = LIFT + v2(a.sin(), a.cos()) * CREW_START;
            // There is one way out, and everybody starts by looking at it.
            let yaw = (LIFT + v2(0.0, 24.0) - pos).yaw();
            sim.spawn(Team::Miner, i as u8, pos, yaw);
        }
        for i in 0..mimics {
            sim.hatch(i as u8);
        }
        sim
    }

    fn spawn(&mut self, team: Team, name: u8, pos: V2, yaw: f32) -> usize {
        let brain = Brain::new(&mut self.rng);
        self.actors.push(Actor {
            team,
            human: false,
            alive: true,
            escaped: false,
            name,
            pos,
            vel: V2::default(),
            yaw,
            pitch: 0.0,
            crouch: false,
            sprint: false,
            focus: Focus::None,
            job: Job::None,
            job_t: 0.0,
            work: Work::default(),
            left: None,
            job_len: 0.0,
            stride: 0.0,
            input: Input { yaw, ..Input::default() },
            before: 0,
            light: 1.0,
            lamp: false,
            fuel: FUEL_MAX,
            winded: false,
            charges: ACTS[self.act].charges,
            sweep: Sweep::default(),
            boost: 0.0,
            tool: if team == Team::Miner { Tool::Spray } else { Tool::Hands },
            kit: Kit::None,
            wear: 0.0,
            wait_release: false,
            rack_press: 0.0,
            flares: if self.awake.has(Awake::FLARES) { 2 } else { 0 },
            fear: 0.0,
            ore: 0,
            cells: 0,
            parts: false,
            held: Held::No,
            breakaway_until: 0,
            beat: 0.0,
            native: team == Team::Mimic,
            calling: false,
            concentration: 0.0,
            answered: 0,
            incubation: 0.0,
            kind: CRATE,
            tint: 0,
            used: false,
            body: yaw + std::f32::consts::PI,
            set: 0.0,
            setting: false,
            seen: false,
            tag: 0.0,
            repelled: 0.0,
            ringing: 0.0,
            in_mist: false,
            glare: 0.0,
            exposure: 0.0,
            seared: false,
            stagger: 0.0,
            shove: None,
            grip: Grip::Open,
            tug: None,
            cooldown: 0.0,
            sonar: 0.0,
            tell: 0.0,
            sat: 0.0,
            blend: 0.0,
            needle: 0.0,
            stats: [0.0; 4],
            brain,
        });
        self.actors.len() - 1
    }

    /// Face a local model at a comfortable distance, favouring an unopened lid.
    fn first_model(&self, from: V2) -> (f32, Option<V2>) {
        let mut best = (0.0, None);
        self.map.near(from, MORPH_RANGE, |_, p| {
            if !p.copyable() { return; }
            let dir = p.pos - from;
            let mut score = HATCH_COPY - (dir.len() - MORPH_RANGE * 0.5).abs();
            if !Self::tempting(p) {
                score -= HATCH_LID;
            }
            if score > best.0 && self.map.sees(from, p.pos) {
                if !self.map.sees(from, from - dir.norm() * HATCH_ROOM) {
                    score *= 0.5;
                }
                if score > best.0 {
                    best = (score, Some(dir));
                }
            }
        });
        best
    }

    /// A bare hunter needs both a model and shade to grow a shell quickly.
    fn hatch_site(&mut self) -> (V2, Option<V2>) {
        let gap = |p| self.actors.iter().filter(|a| a.alive).map(|a| a.pos.dist(p)).fold(f32::INFINITY, f32::min);
        let mut best = (false, f32::MIN);
        let mut site = None;
        for _ in 0..60 {
            let p = v2(self.rng.range(6.0, 90.0), self.rng.range(6.0, 76.0));
            if !self.nav.is_free(p) || self.map.sd(p) < 0.6 {
                continue;
            }
            let near = gap(p);
            let score = near.min(30.0) + self.rng.range(0.0, 8.0) - self.lamps_on(p) * 24.0;
            // The tile is open at its centre. Check the actual feet, including the rim of a prop.
            if near <= HATCH_GAP || !self.map.can_stand(p, HUNTER_RADIUS, &[]) {
                continue;
            }
            let (bonus, model) = self.first_model(p);
            let rank = (self.glare_here(p) < DARK, score + bonus);
            if model.is_some() && rank > best {
                best = rank;
                site = Some((p, model));
            }
        }
        if let Some(site) = site { return site; }

        // A late join may find the players spread across all the draws. The survey
        // covers the mine. The crew's first stride is always clear by construction.
        let p = self.nav.survey.iter().copied()
            .filter(|&p| self.map.can_stand(p, HUNTER_RADIUS, &[]))
            .max_by(|&a, &b| gap(a).total_cmp(&gap(b)))
            .unwrap_or(LIFT + v2(0.0, CREW_START));
        (p, self.first_model(p).1)
    }

    fn hatch(&mut self, name: u8) -> usize {
        let (pos, model) = self.hatch_site();
        let yaw = model.map_or(self.rng.range(-3.1, 3.1), |dir| dir.yaw());
        let i = self.spawn(Team::Mimic, name, pos, yaw);
        self.actors[i].light = self.light_at(pos);
        self.actors[i].glare = self.glare_at(pos);
        self.actors[i].focus = self.covet(i);
        i
    }

    // ---- Seats ----

    /// Take over a bot. A full hive can hatch one more hunter, up to four.
    pub fn join(&mut self, team: Team) -> Option<usize> {
        let seat = self.actors.iter().position(|a| a.team == team && a.alive && !a.human && a.free());
        let seat = seat.or_else(|| {
            let hive = self.actors.iter().filter(|a| a.team == Team::Mimic).count();
            (team == Team::Mimic && hive < 4).then(|| {
                let i = self.hatch(hive as u8);
                self.emit(What::Hatched, To::Mimics, i as f32, 0.0, self.actors[i].pos);
                i
            })
        })?;
        self.actors[seat].human = true;
        self.actors[seat].brain.forget_role();
        self.actors[seat].before = u32::MAX;
        Some(seat)
    }

    pub fn leave(&mut self, slot: usize) {
        if let Some(a) = self.actors.get_mut(slot) {
            a.human = false;
        }
    }

    /// Only a new shift has a descent. Old films and staged scenes start on the ground.
    pub fn descend(&mut self, steps: u32) {
        if self.tick == 0 { self.descent = steps; }
    }

    pub fn descending(&self) -> bool {
        self.descent > 0
    }

    pub fn landing_in(&self) -> f32 {
        self.descent as f32 / STEPS_PER_SECOND
    }

    pub fn steer(&mut self, slot: usize, input: Input) {
        let riding = self.descending();
        if let Some(a) = self.actors.get_mut(slot).filter(|a| a.human && (!riding || a.team == Team::Mimic)) {
            a.input = input;
        }
    }

    // ---- Helpers ----

    pub fn tune(&self) -> &'static Act {
        &ACTS[self.act]
    }

    pub fn emit(&mut self, what: What, to: To, a: f32, b: f32, pos: V2) {
        self.emit_with_loss(what, to, a, b, pos, None);
    }

    pub(crate) fn kit_lost(&mut self, i: usize, kit: Kit, cause: KitLoss) {
        // Corrosion can finish a tool while its owner is joining the single lead.
        // The next hold must open the full panel for the break.
        let a = &mut self.actors[i];
        if matches!(a.job, Job::Rebuild(..)) {
            a.job = Job::None;
            a.wait_release = true;
        }
        self.emit_with_loss(What::KitLost, To::All, i as f32, kit as u8 as f32, self.actors[i].pos, Some(cause));
    }

    fn emit_with_loss(&mut self, what: What, to: To, a: f32, b: f32, pos: V2, loss: Option<KitLoss>) {
        // A crew still in the cage cannot hear a copy or a fold, even in a later packet.
        let to = match (self.descending(), to) {
            (true, To::All) => To::Mimics,
            (true, To::One(j)) if self.actors[j].team == Team::Miner => return,
            _ => to,
        };
        self.event_seq += 1;
        self.events.push(Event { seq: self.event_seq, what, to, a, b, pos, loss });
        if !self.descending() { self.overhear(what, to, b, pos); }
        self.credit(what, a, b);
    }

    pub fn light_at(&self, p: V2) -> f32 {
        let mut e = self.light.at(p, &self.power);
        for f in &self.flares {
            let d = f.pos.dist(p);
            if d < FLARE_RADIUS * 2.0 && self.map.cast(f.pos, (p - f.pos).norm(), d) >= d - 0.3 {
                e += f.strength() * 1.3 * (1.0 - d / (FLARE_RADIUS * 2.0));
            }
        }
        e
    }

    /// A quick reading of the ceiling lamps alone, for planning a route across a room.
    pub fn lamps_on(&self, p: V2) -> f32 {
        self.light.share(p, &self.power)
    }

    /// How much light lands on a body standing here, from 0 to 1. This follows what the screen
    /// shows: lamps from the drawn volume, sampled over the body from feet to crown so that half
    /// in a pool counts as half, then flares and the crew's headlamps with rock in the way.
    pub fn glare_at(&self, p: V2) -> f32 {
        1.0 - (-GLARE * (self.lit(p) + self.crew_over(p))).exp()
    }

    /// The part of that light which stays put. A headlamp moves on, so a bot can wait it out.
    pub(crate) fn glare_here(&self, p: V2) -> f32 {
        1.0 - (-GLARE * self.lit(p)).exp()
    }

    fn lit(&self, p: V2) -> f32 {
        self.lamps_over(p) + self.flares_over(p)
    }

    /// The three parts of `glare_at`, before they are weighed together. `harm.rs` reads them apart.
    pub(crate) fn lamps_over(&self, p: V2) -> f32 {
        const BODY: [(f32, f32, f32); 7] =
            [(0.0, 0.3, 0.0), (0.0, 0.9, 0.0), (0.0, 1.4, 0.0), (0.4, 0.6, 0.0), (-0.4, 0.6, 0.0), (0.0, 0.6, 0.4), (0.0, 0.6, -0.4)];
        BODY.iter().map(|&(x, y, z)| look(self.light.at_height(p + v2(x, z), y, &self.power))).sum::<f32>() / BODY.len() as f32
    }

    pub(crate) fn flares_over(&self, p: V2) -> f32 {
        self.flares.iter().map(|f| {
            // The falloff of a loose light in web/src/gfx/shaders.js, `shade`.
            let (d, strength) = (f.pos.dist(p), f.strength());
            let reach = 6.0 + 5.0 * strength;
            if d >= reach || self.map.cast(f.pos, (p - f.pos).norm(), d) < d - 0.3 {
                return 0.0;
            }
            FLARE_GLARE * strength * (1.0 - (d / reach).powi(2)).powi(2) / (1.0 + d * d * 0.6)
        }).sum()
    }

    pub(crate) fn crew_over(&self, p: V2) -> f32 {
        self.actors.iter().map(|a| LAMP_GLARE * self.beam(a, p)).sum()
    }

    /// Whether a miner's lamp gives light at this moment. On the last of its fuel it stutters, never
    /// more than three times in two seconds, and everybody sees it.
    pub fn shining(&self, a: &Actor) -> bool {
        if !a.lamp || a.fuel <= 0.0 || self.descending() {
            return false;
        }
        // Not from the match's own dice, which a lamp must not disturb.
        let spell = self.tick / 40;
        let roll = (spell ^ (a.name as u32 + 1).wrapping_mul(0x9e37_79b9)).wrapping_mul(0x85eb_ca6b);
        let out = (roll >> 16 & 255) as f32 / 255.0 < 0.9 * (1.0 - a.fuel / LAMP_LOW);
        !(out && self.tick % 40 < 5 + (roll >> 24) % 7)
    }

    /// A miner's headlamp on a body, stopped by rock and tall props.
    fn beam(&self, a: &Actor, p: V2) -> f32 {
        let flat = p - a.pos;
        let d = flat.len();
        if a.team != Team::Miner || !a.alive || a.escaped || !self.shining(a) || !(0.1..LAMP_REACH).contains(&d) || flat.dot(V2::facing(a.yaw)) <= 0.0 {
            return 0.0;
        }
        let aim = V2::facing(a.yaw) * a.pitch.cos();
        let light = [0.5, 1.2].iter().map(|y| {
            let rise = y - a.eye() - 0.1;
            let len = (d * d + rise * rise).sqrt();
            let c = (flat.dot(aim) + rise * a.pitch.sin()) / len;
            crate::light::beam(c, len)
        }).sum::<f32>() / 2.0;
        // Looking for something in the way is the slow part, so only where there is light to stop.
        if light > 0.0 && self.map.sees(a.pos, p) { light } else { 0.0 }
    }

    /// The prop a handle names, whichever kind it really is.
    pub fn prop(&self, handle: usize) -> Option<Prop> {
        if handle >= DISGUISED {
            self.actors.get(handle - DISGUISED).filter(|a| a.team == Team::Mimic && !a.native).map(|a| a.disguise())
        } else {
            self.map.props.get(handle).cloned()
        }
    }

    /// Whether a prop looks like something worth opening.
    pub fn tempting(prop: &Prop) -> bool {
        prop.tempting()
    }

    /// Cells in the lift's own sockets, and how many it wants there.
    pub fn cells_in(&self) -> i32 {
        self.map.sockets.iter().filter(|&&h| !self.map.props[h].used).count() as i32
    }

    pub fn cells_wanted(&self) -> i32 {
        self.map.sockets.len() as i32
    }

    /// Cells the lift still needs that nobody has found yet. The rest are in cradles, on the floor or in somebody's hands.
    pub fn to_find(&self) -> i32 {
        let seated = (1..SECTORS).filter(|&s| !self.dark[s]).count();
        let carried = self.actors.iter().filter(|a| a.alive && !a.escaped).map(|a| a.cells as usize).sum::<usize>();
        (self.cells_wanted() - self.cells_in() - (seated + carried + self.cores.len()) as i32).max(0)
    }

    /// Seconds until shift change. Count steps so the last second and the last pull agree.
    pub(crate) fn winch_left(&self) -> f32 {
        (WINCH_CUTOFF - self.shift_tick as f32 / STEPS_PER_SECOND).max(0.0)
    }

    /// A cell in every socket and the quota in the cart.
    pub fn can_call(&self) -> bool {
        self.outcome == Outcome::Playing && self.lift == Lift::Waiting && self.cells_in() >= self.cells_wanted() && self.ore >= self.quota
    }

    /// How much of what the crew came down to load is loaded, from 0 to 1, cells and richium alike.
    pub fn loaded_share(&self) -> f32 {
        let cells = (self.cells_in() - self.loaded).max(0) as f32 / (self.cells_wanted() - self.loaded).max(1) as f32;
        (cells + (self.ore as f32 / self.quota.max(1) as f32).min(1.0)) * 0.5
    }

    pub fn aboard(p: V2) -> bool {
        (p.x - LIFT.x).abs() < LIFT_HALF && (p.z - LIFT.z).abs() < LIFT_HALF
    }

    fn cage_walls(&self) -> &[Obb] {
        self.map.cage_walls(matches!(self.lift, Lift::Open(_)))
    }

    /// Sight and spray pass through the mesh. Hands and tendrils must go
    /// through the gate. The unnormalised ray reaches the other actor at t=1.
    pub(crate) fn through_bars(&self, from: V2, to: V2) -> bool {
        self.cage_walls().iter().any(|panel| panel.ray(from, 1.0, to - from, 0.0, 0.0).is_some_and(|t| t <= 1.0))
    }

    /// Tendrils can reach over a cart. A locker cuts the line, even when
    /// a second hunter is wearing it. Only a loose snare can still break.
    fn clear_grab(&self, hunter: usize, to: V2, rock_margin: f32) -> bool {
        let from = self.actors[hunter].pos;
        let ray = to - from;
        let dir = ray.norm();
        let len = ray.len();
        !self.through_bars(from, to)
            && self.map.cast(from, dir, len) >= len - rock_margin
            && !self.map.screened(from, dir, len)
            && !self.actors.iter().enumerate().any(|(i, a)| i != hunter && a.hidden() && a.disguise().screens(from, dir, len))
    }

    pub(crate) fn folded_shells(&self, except: usize) -> impl Iterator<Item = Obb> + Clone {
        self.actors.iter().enumerate()
            .filter(move |(i, a)| *i != except && a.hidden())
            .map(|(_, a)| a.disguise().solid())
    }

    /// Everything that blocks walking and is not part of the map's props.
    pub fn solids(&self, except: usize) -> Solids {
        let mut walls: Vec<Obb> = self.map.lift_walls(matches!(self.lift, Lift::Open(_))).collect();
        walls.extend(self.folded_shells(except));
        let mut players = Vec::new();
        let me = &self.actors[except];
        if self.descending() {
            walls.extend(landing_gates());
        } else if me.team == Team::Mimic && !me.hidden() && me.grip == Grip::Open {
            players.extend(self.actors.iter().filter(|a| a.free_miner()).map(|a| a.pos));
        } else if me.free_miner() {
            players.extend(self.actors.iter().filter(|a| a.victim().is_some()).map(|a| a.pos));
        }
        Solids { walls, players }
    }

    /// Minutes the hive has had of the dark, as far as they count.
    fn nights(&self) -> f32 {
        (self.night / 60.0).min(NIGHT_LONG)
    }

    /// How much the dead grid gives a hunter standing in this much light: none in the light, and more
    /// the longer the crew stays down here. It eats faster by this much and shakes off spray sooner.
    pub fn might(&self, exposure: f32) -> f32 {
        let dark = 1.0 - exposure;
        if !self.blackout() { 0.0 } else { dark * dark * (BLACKOUT_MIGHT + NIGHT_MIGHT * self.nights()) }
    }

    /// Pace in steady light, before tags or repellent. Also used to compare routes.
    pub(crate) fn pace(&self, native: bool, exposure: f32) -> f32 {
        let dark = 1.0 - exposure;
        let gain = DARK_PACE + if native { BARE_PACE } else { 0.0 }
            + if self.blackout() { BLACKOUT_PACE + NIGHT_PACE * self.nights() } else { 0.0 };
        self.tune().mimic_speed * (1.0 + gain * dark * dark) * (1.0 - LIGHT_DRAG * exposure)
    }

    /// Walking and sprinting speeds, with the act, the load and the snare counted in.
    pub fn speeds(&self, i: usize) -> (f32, f32) {
        let a = &self.actors[i];
        let act = self.tune();
        if a.team == Team::Mimic {
            let v = hunter_speed(self.pace(a.native, a.exposure), a.repelled, a.tag, false);
            return (v, v);
        }
        let weight = ORE_WEIGHT * a.ore as f32 + if a.cells > 0 { CORE_WEIGHT } else if a.parts { PARTS_WEIGHT } else { 0.0 };
        let load = if a.harnessed() { 1.0 } else { 1.0 - weight };
        let servo = if a.boost > 0.0 { 1.0 + SERVO_GAIN } else { 1.0 };
        let k = act.miner_speed * load * servo * if matches!(a.held, Held::Snared(_)) { SNARE_DRAG } else { 1.0 };
        (WALK * k, if a.winded || a.burdened() { WALK * k } else { SPRINT * k })
    }

    // ---- The step ----

    pub fn step(&mut self) {
        self.tick += 1;
        self.time += DT;
        self.events.retain(|e| e.seq + 400 > self.event_seq);
        if self.outcome != Outcome::Playing {
            return;
        }
        self.advance();
        // The report sees the same landing step as the first crew snapshot.
        self.descent = self.descent.saturating_sub(1);
        let mut chronicle = std::mem::take(&mut self.chronicle);
        chronicle.observe(self);
        self.chronicle = chronicle;
    }

    fn advance(&mut self) {
        let now = self.time;
        let riding = self.descending();
        if !riding {
            self.step_gas();
            self.run_clock();
        }
        if self.outcome != Outcome::Playing { return; }
        self.mists.retain_mut(|mist| {
            mist.age += DT;
            mist.age < MIST_LIFE
        });
        for i in 0..self.actors.len() {
            if !self.actors[i].alive || self.actors[i].escaped || riding && self.actors[i].team == Team::Miner {
                continue;
            }
            if self.tick % 6 == i as u32 % 6 {
                self.actors[i].light = self.light_at(self.actors[i].pos);
                if self.actors[i].team == Team::Mimic {
                    self.actors[i].glare = self.glare_at(self.actors[i].pos);
                }
            }
            if !self.actors[i].human {
                self.actors[i].input = self.think(i);
            }
            match self.actors[i].team {
                Team::Miner => self.step_miner(i),
                Team::Mimic => {
                    if riding {
                        // Let the hive choose a shell and settle, without hunting or planting.
                        self.actors[i].input.buttons &= btn::USE | btn::DRAW | btn::SET | btn::CROUCH | btn::LAMP;
                    }
                    self.step_mimic(i);
                    if !riding { self.hear_sonar(i); }
                }
            }
            self.actors[i].before = self.actors[i].input.buttons;
        }
        if riding { return; }
        for i in 0..self.actors.len() {
            self.step_grip(i);
        }
        self.step_flares();
        if self.tick.is_multiple_of(5) {
            self.look_around();
        }
        self.cleared.retain(|c| c.1 > now);
        self.check_over();
    }

    /// The grid has failed. The red lamps and the lift's own light draw power elsewhere.
    pub fn blackout(&self) -> bool {
        self.grid <= 0.0
    }

    /// Each short drags the whole grid down until somebody cuts it off, and then it settles. When too few
    /// receptacles are left whole to hold it, it fails there and then. Nothing else moves it: not the time, and not
    /// the call for the lift.
    fn run_grid(&mut self) {
        if self.blackout() { return; }
        let shorts = self.shorted.iter().filter(|s| **s).count() as f32;
        let soaked = if self.running(QUARTERS) { DYNAMO } else { 0.0 };
        let change = if shorts > 0.0 { -shorts * (1.0 - soaked) / SHORT_OUT } else { 1.0 / SETTLE };
        let bare = self.cradles_whole() < CRADLES_LEAST;
        self.grid = if bare { 0.0 } else { clamp(self.grid + change * DT, 0.0, 1.0) };
        if self.blackout() {
            // Every lamp on the grid dies at once. The machines run on, and the lift still wants
            // everything it wanted before.
            self.feed = [0.0; CHANNELS];
            // Nothing sparks on a dead grid, and nobody has a short left to run to.
            self.shorted = [false; SECTORS];
            self.emit(What::GridLost, To::All, bare as u8 as f32, 0.0, LIFT);
        }
    }

    /// How much of their light the lamps have at this moment. A shaken grid dips now and then, sharper, deeper, longer and
    /// more often the nearer it is to failing, until every dip goes all the way to the dark. It is the same everywhere at once. It takes nothing from the match's own dice.
    pub fn sag(&self) -> f32 {
        let shaken = 1.0 - self.grid;
        if shaken <= 0.0 { return 1.0; }
        let roll = |k: u32| {
            let h = ((self.tick / SAG_EVERY) ^ self.seed.rotate_left(k * 7 + 3)).wrapping_add(k).wrapping_mul(0x9e37_79b9);
            ((h ^ h >> 15).wrapping_mul(0x85eb_ca6b) >> 16 & 255) as f32 / 255.0
        };
        if roll(0) > SAG_OFTEN + (1.0 - SAG_OFTEN) * shaken { return 1.0; }
        let grown = |[first, last]: [f32; 2]| first + (last - first) * shaken;
        let (deep, long) = (grown(SAG_DEEP) * (0.7 + 0.3 * roll(1)), grown(SAG_LONG) * (0.7 + 0.5 * roll(2)));
        // A spike: it drops at once and climbs straight back, and whatever goes past the dark is cut off.
        let t = (self.tick % SAG_EVERY) as f32;
        (1.0 - deep * (t / SAG_FALL).min((long - t) / (long - SAG_FALL)).max(0.0)).max(0.0)
    }

    fn run_clock(&mut self) {
        self.shift_tick += 1;
        self.clock = (self.clock - DT).max(0.0);
        self.run_grid();
        let failed = self.blackout();
        if failed { self.night += DT; }
        // Progress wakes the hive as surely as the clock does, and so does the dark.
        let act = if failed || self.clock <= ACT3_AT {
            2
        } else if self.clock <= ACT2_AT || self.loaded_share() >= ACT2_LOADED {
            1
        } else {
            0
        };
        if act > self.act {
            self.act = act;
            self.emit(What::Act, To::All, act as f32, 0.0, LIFT);
        }
        for s in 0..SECTORS {
            // Lamps fade as gas gets into whatever feeds them, and die with it.
            let wear = [self.map.receptacle(s), self.map.strings(s)].into_iter().flatten().map(|f| self.works[f].wear).fold(0.0, f32::max);
            let want = if self.lamps_fed(s) { 1.0 - FLICKER * wear } else { 0.0 };
            // Lamps die fast and strike slowly.
            let rate = if want < self.feed[s] { 0.8 } else { 0.5 };
            self.feed[s] += clamp(want - self.feed[s], -rate * DT, rate * DT);
        }
        let shaft = match self.lift {
            Lift::Waiting | Lift::Called(_) if failed => 0.0,
            _ if failed => LIFT_LIGHT,
            _ => 0.25 + 0.6 * self.cells_in() as f32 / self.cells_wanted() as f32,
        };
        self.feed[SHAFT] += clamp(shaft - self.feed[SHAFT], -1.2 * DT, 1.2 * DT);
        // The red lamps are on a circuit of their own that nothing can touch. Everything else shakes with the grid.
        self.feed[EMERGENCY] = 1.0;
        self.ambient = if failed { 0.0 } else { self.sag() };
        self.power = self.feed.map(|p| p * self.ambient);
        self.power[EMERGENCY] = self.feed[EMERGENCY];
        if failed { self.power[SHAFT] = self.feed[SHAFT]; }
        self.sabotage = (self.sabotage - DT).max(0.0);
        self.run_machines();

        match self.lift {
            Lift::Called(t) if t <= 0.0 => {
                self.lift = Lift::Open(LIFT_HOLD);
                self.emit(What::LiftHere, To::All, 0.0, 0.0, LIFT);
            }
            Lift::Called(t) => self.lift = Lift::Called(t - DT),
            Lift::Open(t) => {
                let living = || self.actors.iter().filter(|a| a.team == Team::Miner && a.alive);
                let all = living().all(|a| Self::aboard(a.pos) && a.free());
                // Once everyone is in, the doors only wait a moment.
                let t = if all { t.min(1.5) } else { t } - DT;
                self.lift = Lift::Open(t);
                if t <= 0.0 {
                    self.leave_with_lift();
                }
            }
            _ => {}
        }
    }

    fn leave_with_lift(&mut self) {
        self.lift = Lift::Gone;
        let mut out = 0;
        for a in &mut self.actors {
            if a.alive && Self::aboard(a.pos) {
                match a.team {
                    Team::Miner if a.free() => {
                        a.escaped = true;
                        out += 1;
                    }
                    Team::Mimic => self.stowaway = true,
                    _ => {}
                }
            }
        }
        self.emit(What::LiftGone, To::All, out as f32, 0.0, LIFT);
        self.finish(if out > 0 { Outcome::Escaped } else { Outcome::Abandoned });
    }

    fn finish(&mut self, outcome: Outcome) {
        if self.outcome == Outcome::Playing {
            self.outcome = outcome;
            self.emit(What::Over, To::All, outcome as u8 as f32, self.stowaway as u8 as f32, LIFT);
        }
    }

    fn check_over(&mut self) {
        if !self.actors.iter().any(|a| a.team == Team::Miner && a.alive) {
            self.finish(Outcome::Eaten);
        } else if self.lift == Lift::Waiting && self.winch_left() == 0.0 {
            // Jobs on this step have had their turn. A call at the bell gets the whole ride.
            self.finish(Outcome::Dark);
        }
    }

    /// Who can see whom, fear, and the small tells that give a mimic away.
    fn look_around(&mut self) {
        let dt = DT * 5.0;
        for m in 0..self.actors.len() {
            if self.actors[m].team != Team::Mimic {
                continue;
            }
            let seen = (0..self.actors.len()).any(|i| self.miner_sees(i, m));
            self.actors[m].seen = seen;
            self.actors[m].blend = self.blend(m);
        }
        for i in 0..self.actors.len() {
            let a = &self.actors[i];
            if a.team != Team::Miner || !a.alive {
                continue;
            }
            let (pos, light) = (a.pos, a.light);
            let others = self.actors.iter().enumerate();
            let friends = others.clone().filter(|(j, o)| *j != i && o.team == Team::Miner && o.alive && o.pos.dist(pos) < 9.0).count();
            let hunted = others.clone().any(|(j, o)| o.team == Team::Mimic && !o.hidden() && o.pos.dist(pos) < 9.0 && self.miner_sees(i, j));
            let mut d = if light < DARK { 2.6 } else if light > 0.5 { -4.5 } else { 0.4 };
            d += if friends > 0 { -1.6 } else { 0.9 };
            d += if hunted { 14.0 } else { 0.0 };
            let a = &mut self.actors[i];
            a.fear = clamp(a.fear + d * dt, 0.0, 100.0);
            a.beat -= dt;
            let fear = a.fear;
            // Only the hive hears the heartbeat.
            if fear > FEAR_HEARTBEAT && a.beat <= 0.0 {
                a.beat = 1.25 - fear * 0.006;
                self.emit(What::Heartbeat, To::Mimics, i as f32, fear, pos);
            }
            if self.rng.chance((fear - 35.0).max(0.0) * 0.0016 * dt) {
                // A frightened miner sees honest furniture move.
                let mut near = vec![];
                self.map.near(pos, 7.5, |h, p| if p.copyable() { near.push(h) });
                if !near.is_empty() && self.rng.chance(0.6) {
                    let h = near[self.rng.below(near.len())];
                    self.emit(What::Twitch, To::One(i), h as f32, 0.0, self.map.props[h].pos);
                } else {
                    let t = self.rng.range(0.0, 6.28);
                    self.emit(What::Phantom, To::One(i), 0.0, 0.0, pos + v2(t.sin(), t.cos()) * 5.0);
                }
            }
        }
    }

    /// Whether a miner has a clear, lit view of a mimic.
    pub fn miner_sees(&self, i: usize, m: usize) -> bool {
        let (a, o) = (&self.actors[i], &self.actors[m]);
        if self.descending() || a.team != Team::Miner || !a.alive {
            return false;
        }
        let to = o.pos - a.pos;
        let d = to.len();
        let lit = o.light > 0.14 || (self.shining(a) && d < LAMP_SIGHT);
        let ahead = to.norm().dot(V2::facing(a.yaw));
        let shown = if a.head_down() { (0.45..HEAD_DOWN).contains(&ahead) } else { d < 1.2 || ahead > 0.45 };
        d < 24.0 && lit && shown
            && self.map.sees(a.pos, o.pos) && self.gas.clear_sight(a.pos, o.pos)
    }

    /// How well a mimic's disguise belongs where it stands, 0..1. Also what bots judge a spot by.
    fn blend(&self, m: usize) -> f32 {
        let a = &self.actors[m];
        if a.native {
            return 0.0;
        }
        let (mut twins, mut company, mut askew) = (0.0f32, 0.0f32, 1.0f32);
        self.map.near(a.pos, 4.5, |_, p| {
            company += 1.0;
            if p.kind == a.kind {
                twins += 1.0;
                askew = askew.min(wrap_angle(p.yaw - a.body).abs());
            }
        });
        let wall = self.map.sd(a.pos) - KINDS[a.kind as usize].hz;
        let mut score = 0.15 + 0.22 * twins.min(3.0) + 0.05 * company.min(3.0);
        score += if askew < 0.25 { 0.15 } else { 0.0 };
        score -= if wall > 1.2 && twins == 0.0 { 0.2 } else { 0.0 };
        clamp(score, 0.0, 1.0)
    }

    fn step_flares(&mut self) {
        for f in &mut self.flares {
            f.left -= DT;
            if f.y > 0.05 || f.vel.len() > 0.05 {
                f.vy -= 14.0 * DT;
                f.y += f.vy * DT;
                if f.y < 0.05 {
                    f.y = 0.05;
                    f.vy = if f.vy < -1.5 { -f.vy * 0.35 } else { 0.0 };
                    f.vel = f.vel * 0.6;
                }
                let next = f.pos + f.vel * DT;
                if self.map.sd(next) < 0.12 {
                    let n = self.map.normal(f.pos);
                    f.vel = (f.vel - n * (2.0 * f.vel.dot(n))) * 0.4;
                } else {
                    f.pos = next;
                }
            }
        }
        self.flares.retain(|f| f.left > 0.0);
    }

    /// A hunter feels the furthest bolt being drawn on its own shell.
    pub fn latch_progress(&self, m: usize) -> Option<f32> {
        if !self.actors[m].hidden() {
            return None;
        }
        self.actors.iter()
            .filter(|a| a.job.mechanism() == Focus::Prop(DISGUISED + m))
            .map(|a| a.work.latch_progress())
            .max_by(f32::total_cmp)
    }

    /// A shell has just come down on this spot.
    fn settle(&mut self, i: usize) {
        let pos = self.actors[i].pos;
        self.emit(What::SetDown, To::All, i as f32, 0.0, pos);
        self.false_steps(i, 1);
    }

    /// The number a miner knows a prop by. In a private match it says nothing of what the prop is.
    pub fn shown(&self, h: usize) -> usize {
        self.veil.as_ref().map_or(h, |veil| veil.shown(h))
    }

    /// Which of the three bodies it hatched in. They take turns from one match to the next, and in a hive of three there
    /// is one of each.
    pub fn strain(&self, i: usize) -> usize {
        (self.seed as usize % 3 + self.actors[i].name as usize) % 3
    }

    /// Whether this hunter wears something that opens.
    pub fn has_lid(&self, i: usize) -> bool {
        let a = &self.actors[i];
        !a.native && KINDS[a.kind as usize].container
    }

    /// Open the shell or shut it, on foot or folded. For a folded one this is as good as having only just sat
    /// down: it is heard, its nerves start again, and no miner's hand or earlier reading holds good any longer.
    fn work_lid(&mut self, i: usize) {
        let a = &self.actors[i];
        if !self.has_lid(i) || a.grip != Grip::Open || a.reeling() || a.job.changing() || matches!(a.job, Job::Spring { .. }) {
            return;
        }
        self.actors[i].used = !self.actors[i].used;
        if self.actors[i].hidden() {
            self.uncover(i);
            self.actors[i].sat = 0.0;
            self.settle(i);
        }
    }

    /// Release every hand still on this shell on the very step it gets up.
    /// A scan, unlike a bolt, can follow a hunter onto its feet.
    fn uncover(&mut self, m: usize) {
        self.actors[m].calling = false;
        self.actors[m].concentration = 0.0;
        self.actors[m].answered = 0;
        self.actors[m].incubation = 0.0;
        let h = DISGUISED + m;
        self.cleared.retain(|c| c.0 != h);
        for a in &mut self.actors {
            if a.job.mechanism() == Focus::Prop(h) {
                a.job = Job::None;
                a.wait_release = true;
            }
        }
    }

    /// The next reading due on this disguise. A cancelled job leaves no lingering breath prompt.
    pub fn scan_progress(&self, m: usize) -> f32 {
        if !self.actors[m].hidden() {
            return 0.0;
        }
        self.actors.iter()
            .filter(|a| a.job == Job::Scan(DISGUISED + m))
            .map(|a| a.job_t / a.job_len)
            .fold(0.0, f32::max)
    }

    fn scan(&mut self, i: usize, h: usize) {
        let at = self.prop(h).map_or(self.actors[i].pos, |p| p.pos);
        if h >= DISGUISED {
            let m = h - DISGUISED;
            let act = self.tune();
            let nerve = if self.actors[m].still() { STILL_NERVE } else { 1.0 };
            let roll = self.rng.chance(act.bot_bluff * nerve);
            let o = &mut self.actors[m];
            let held_breath = o.set >= 1.0 && if o.human { o.needle.abs() < 1.0 } else { roll };
            if !held_breath {
                o.tag = act.tag;
                self.actors[i].stats[3] += 1.0;
                self.emit(What::ScanMimic, To::All, i as f32, m as f32, at);
                return;
            }
            o.stats[2] += 1.0;
            self.emit(What::Bluffed, To::One(m), i as f32, 0.0, at);
        }
        // A bluffed scan reads clear too, and calms just as well. `b` lets the scanner's trace shiver, for those who
        // look. It is a hint and never proof: a bluff can hide it, and shaking hands can shake an honest trace.
        let fear = self.actors[i].fear;
        let shivers = self.rng.chance(if h >= DISGUISED { TRACE_BLUFF } else { TRACE_HONEST + TRACE_FEAR * fear / 100.0 });
        self.actors[i].fear = (fear - SCAN_CALM).max(0.0);
        self.cleared.retain(|c| c.0 != h || c.2 != i);
        self.cleared.push((h, self.time + 45.0, i));
        self.emit(What::ScanClear, To::One(i), h as f32, shivers as u8 as f32, at);
    }

    fn spray(&mut self, i: usize) {
        let (pos, f, held) = (self.actors[i].pos, V2::facing(self.actors[i].yaw), self.actors[i].held);
        // A closing grip can still interrupt the squeeze up to this tick.
        self.actors[i].charges -= 1;
        self.emit(What::Spray, To::All, i as f32, 0.0, pos);
        let distance = self.map.cast(pos, f, MIST_THROW + 0.12);
        let centre = pos + f * (distance - 0.12).max(0.0);
        self.mists.push(Mist { pos: centre, by: i, age: 0.0 });
        self.spray_spores(i);
        for m in 0..self.actors.len() {
            let o = &self.actors[m];
            if o.team != Team::Mimic || !o.alive {
                continue;
            }
            // A snared miner cannot miss what has hold of them.
            let mine = held == Held::Snared(m);
            if mine || spray_reaches(&self.map, pos, f, o.pos) {
                self.repel(m, i);
            }
        }
    }

    pub fn repel(&mut self, m: usize, by: usize) {
        let away = (self.actors[m].pos - self.actors[by].pos).norm();
        self.actors[m].vel = away * 7.0;
        self.coat(m, by, What::Repelled);
    }

    fn coat(&mut self, m: usize, by: usize, hit: What) {
        self.let_go(m, by);
        self.actors[by].stats[3] += 1.0;
        self.drench(m, by as f32, hit);
    }

    /// Whoever it holds is out, by somebody's hand.
    pub(crate) fn let_go(&mut self, m: usize, by: usize) {
        self.uncover(m);
        if let Some(v) = self.release(m) {
            // Start here so even a second hunter acting later in this step has to wait.
            let miner = &mut self.actors[v];
            miner.breakaway_until = self.tick + (BREAKAWAY / DT).round() as u32;
            miner.wait_release = miner.input.buttons & btn::USE != 0;
            let pos = miner.pos;
            self.emit(What::Freed, To::All, v as f32, by as f32, pos);
            if v != by {
                self.actors[by].stats[2] += 1.0;
            }
        }
    }

    /// Spray on a hunter that has let go of whoever it held. Nobody gets the credit for a pipe.
    fn drench(&mut self, m: usize, by: f32, hit: What) {
        if self.awake.has(Awake::WALL_PIN) { self.interrupt_shove(m); }
        let tag = self.tune().tag;
        let o = &mut self.actors[m];
        o.set = 0.0;
        o.setting = false;
        o.tag = tag;
        o.repelled = REPELLED;
        o.ringing = RINGING;
        // Only the jet has the pressure to throw a hunter. Mist goes straight to the backward stride.
        o.stagger = if hit == What::Repelled { SPRAY_SHOVE } else { 0.0 };
        o.job = Job::None;
        let pos = o.pos;
        self.emit(hit, To::All, m as f32, by, pos);
    }

    /// Let go of whoever a mimic holds.
    fn release(&mut self, m: usize) -> Option<usize> {
        let v = self.actors[m].victim();
        self.actors[m].grip = Grip::Open;
        self.actors[m].tug = None;
        self.actors[m].cooldown = GRAB_COOLDOWN;
        if let Some(v) = v {
            self.actors[v].held = Held::No;
            if !matches!(self.actors[v].job, Job::Draw | Job::Spray) {
                self.actors[v].job = Job::None;
            }
        }
        v
    }

    // ---- Mimics ----

    /// Ducking behind cover works even if the crew is close on the other side.
    pub fn miner_in_sight(&self, pos: V2, range: f32) -> Option<usize> {
        self.actors.iter().position(|a| a.free_miner() && a.pos.dist(pos) < range && self.map.sees(pos, a.pos))
    }

    fn weather(&mut self, i: usize) {
        // Overlapping plumes count as one crossing. A direct hit already supplied the shove.
        let pos = self.actors[i].pos;
        let margin = if self.actors[i].in_mist { MIST_CLEAR } else { 0.0 };
        let mist = self.mists.iter().rev().find(|m| m.reaches(&self.map, pos, margin)).copied();
        let burst = self.gas.spray_at(pos) > BURST_BITE * if self.actors[i].in_mist { 0.8 } else { 1.0 };
        if !self.actors[i].in_mist && self.actors[i].stagger <= 0.0 {
            if let Some(m) = mist {
                self.coat(i, m.by, What::Misted);
            } else if burst {
                self.uncover(i);
                if let Some(v) = self.release(i) {
                    let at = self.actors[v].pos;
                    self.emit(What::Freed, To::All, v as f32, v as f32, at);
                }
                self.drench(i, -1.0, What::Misted);
            }
        }
        let might = self.might(self.actors[i].exposure);
        let a = &mut self.actors[i];
        a.in_mist = mist.is_some() || burst;
        let seized = a.seized();
        a.repelled = (a.repelled - DT * (1.0 + might)).max(0.0);
        if a.repelled <= 0.0 {
            a.ringing = (a.ringing - DT).max(0.0);
        }
        // A shell keeps the light off whatever it covers.
        let bare = a.skin_light() * (1.0 - a.set);
        a.exposure += (bare - a.exposure) * DT / if bare > a.exposure { EXPOSE } else { RECOVER };
        let seared = a.seared;
        a.seared = a.exposure > if seared { SOOTHE } else { SEAR };
        let (recovered, screams) = (seized && !a.seized(), !seared && a.seared);
        if screams {
            self.emit(What::Seared, To::All, i as f32, 0.0, pos);
        }
        if recovered {
            self.emit(What::Recovered, To::One(i), i as f32, 0.0, pos);
        }
    }

    /// Lay short footsteps on real floor without consulting the crew or advancing the match RNG.
    fn false_steps(&mut self, i: usize, count: usize) {
        let a = &self.actors[i];
        if a.ringing <= 0.0 {
            return;
        }
        let (origin, yaw) = (a.pos, a.yaw);
        let mut noise = self.rng.clone();
        let side = if noise.chance(0.5) { 1.0 } else { -1.0 };
        let mut first = None;
        for attempt in 0..36 {
            // Prefer a return in front. In a tight corner a sound behind you works too.
            let spread = if attempt < 16 { 0.66 } else { std::f32::consts::PI };
            let offset = noise.range(0.06, spread) * if attempt % 2 == 0 { side } else { -side };
            let ray = V2::facing(yaw + offset);
            let from = origin + ray * noise.range(GRAB + 2.4, MIRAGE_RANGE);
            if first.is_some_and(|other| from.dist(other) < 3.0) || !self.nav.is_free(from) {
                continue;
            }
            let across = ray.perp() * offset.signum() * noise.range(0.3, 2.2);
            let to = from - ray * noise.range(1.3, 2.0) + across;
            if self.nav.clear_line(from, to) && self.map.sees(origin, from) && self.map.sees(origin, to) {
                self.emit(What::Mirage, To::One(i), to.x, to.z, from);
                if count == 1 || first.is_some() {
                    return;
                }
                first = Some(from);
            }
        }
    }

    fn step_mimic(&mut self, i: usize) {
        let act = self.tune();
        let riding = self.descending();
        let input = self.actors[i].input;
        let pressed = input.buttons & !self.actors[i].before;
        let down = |b: u32| input.buttons & b != 0;
        let hit = |b: u32| pressed & b != 0;
        let pos = self.actors[i].pos;
        let scanned = self.scan_progress(i) > 0.0;
        self.weather(i);
        {
            let a = &mut self.actors[i];
            a.yaw = input.yaw;
            a.pitch = clamp(input.pitch, -1.5, 1.5);
            for t in [&mut a.tag, &mut a.stagger, &mut a.cooldown, &mut a.sonar] {
                *t = (*t - DT).max(0.0);
            }
            a.crouch = down(btn::CROUCH) && !a.reeling();
            if !riding && a.hidden() {
                a.incubation = (a.incubation + DT / INCUBATE).min(1.0);
            }
            if scanned {
                let tremor = (self.time * 11.0 + i as f32).sin() * BREATH_TREMOR;
                let speed = clamp(input.mx, -1.0, 1.0) * BREATH_SPEED + tremor;
                a.needle = clamp(a.needle + speed * DT, -3.0, 3.0);
            }
        }
        if hit(btn::LAMP) { self.work_lid(i); }
        if hit(btn::FLARE) { self.plant(i); }
        let actor = &self.actors[i];
        let busy = actor.grip != Grip::Open || actor.reeling() || actor.job.changing() || matches!(actor.job, Job::Spring { .. });
        let strike = hit(btn::FIRE) && !busy && actor.cooldown <= 0.0;

        if hit(btn::SET) && !busy {
            let a = &mut self.actors[i];
            if a.setting {
                a.setting = false;
            } else if !a.native && !a.seized() {
                a.setting = true;
                a.job = Job::None;
            }
        } else if strike && actor.hidden() && let Some(victim) = self.prey(i) {
            // The target is still free. Commit to this line even if they sidestep.
            let direction = (self.actors[victim].pos - pos).norm();
            let a = &mut self.actors[i];
            a.setting = false;
            a.job = Job::Spring { victim, direction };
        }
        // A miner can catch the transformation in reach by facing the hunter.
        let mut destination = pos;
        if self.actors[i].setting && !self.actors[i].hidden() {
            if let Some(at) = self.fold_site(i).filter(|_| !self.contact(i).guarded) {
                destination = at;
            } else {
                self.actors[i].setting = false;
            }
        }
        let a = &mut self.actors[i];
        let before = a.set;
        // Flesh is slow to change with light on it, folding away and climbing out alike.
        let shaping = 1.0 / (1.0 + LIGHT_SHAPE * a.skin_light());
        let rate = shaping * DT / act.set_time;
        a.set = clamp(a.set + if a.setting { rate } else { -rate * 1.4 }, 0.0, 1.0);
        let after = a.set;
        if a.setting && before < 1.0 {
            a.pos += (destination - pos) * ((after - before) / (1.0 - before));
            a.vel = (a.pos - pos) * (1.0 / DT);
        }
        let pos = a.pos;
        if before < 1.0 && after >= 1.0 {
            if let Some(veil) = &mut self.veil { veil.renumber(i); }
            self.settle(i);
        } else if before >= 1.0 && after < 1.0 {
            self.uncover(i);
            let spring = matches!(self.actors[i].job, Job::Spring { .. });
            self.emit(What::GetUp, To::All, i as f32, if spring { 1.0 } else { 0.0 }, pos);
        }

        self.actors[i].focus = self.covet(i);
        if let Job::Spring { victim, direction } = self.actors[i].job {
            // Give the feet a moment to come out, then drive one straight
            // step. Each part of it meets the same walls and boots as a walk.
            let advance = |set: f32| {
                let u = (1.0 - set / SPRING_PUSH).max(0.0);
                SPRING_STEP * u * u * (3.0 - 2.0 * u)
            };
            let push = direction * ((advance(after) - advance(before)) / DT);
            let (next, vel) = walk_step(&self.map, &self.solids(i), pos, push, push, 0.0, Team::Mimic);
            let a = &mut self.actors[i];
            a.pos = next;
            a.stats[3] += next.dist(pos);
            a.vel = vel;
            if after <= 0.0 {
                a.vel = V2::default();
                if self.prey(i) == Some(victim) {
                    self.snare(i, victim);
                } else {
                    self.actors[i].job = Job::None;
                    self.actors[i].cooldown = SPRING_MISS;
                }
            }
            return;
        }
        if strike && before <= 0.0 && after <= 0.0 {
            let contact = self.contact(i);
            if let Some(v) = contact.prey {
                self.snare(i, v);
                return;
            }
            if let Some(v) = contact.front {
                self.pounce(i, v);
                return;
            }
        }
        if hit(btn::USE) && !busy && self.can_signal(i) {
            self.actors[i].calling = !self.actors[i].calling;
        }
        if hit(btn::ALT) && self.actors[i].set >= 1.0 && self.actors[i].sonar <= 0.0 {
            self.actors[i].calling = false;
            self.actors[i].sonar = act.sonar_cooldown;
            self.pulse(i);
            self.false_steps(i, 2);
            // The pulse shakes the disguise that sent it.
            self.show_tell(i, 6.0);
        }
        let a = &mut self.actors[i];
        if a.calling {
            a.concentration = (a.concentration + DT).min(CONCENTRATE);
        } else {
            a.concentration = 0.0;
            a.answered = 0;
        }
        if !riding { self.fidget(i); }

        // A tap commits the feet to this spot. The eyes can still follow a passer-by.
        let a = &self.actors[i];
        if !busy && a.set <= 0.0 && a.job == Job::None {
            if hit(btn::DRAW) && !a.native && !a.seized() {
                self.start(i, Job::Shed, MORPH);
            } else if hit(btn::USE) && let Some(job) = self.offer(i, a.focus) {
                self.start(i, job, if job.changing() { MORPH } else { SABOTAGE_HOLD });
            }
        }
        if self.actors[i].job.changing() {
            self.reshape(i, shaping);
            return;
        }
        if let Job::Sabotage(s) = self.actors[i].job {
            let valid = self.can_cut(i, s);
            let a = &mut self.actors[i];
            a.job_t += DT;
            if busy || !down(btn::USE) || !valid {
                a.job = Job::None;
            } else if a.job_t >= a.job_len {
                a.job = Job::None;
                self.wreck(s, Some(i));
            }
        }

        // A seated disguise is scenery. Neither momentum nor a neighbour
        // settling beside it can slide it along the floor.
        if self.actors[i].setting {
            if self.actors[i].hidden() {
                self.actors[i].vel = V2::default();
            }
            return;
        }
        let a = &self.actors[i];
        let rooted = a.set > 0.05 || a.grip != Grip::Open || matches!(a.job, Job::Sabotage(_));
        let stride = if rooted { 0.0 } else {
            hunter_speed(self.pace(a.native, a.exposure), a.repelled, a.tag, a.crouch)
        };
        let (push, accel) = hunter_motion(&input, stride, a.repelled, a.stagger);
        let solids = self.solids(i);
        let a = &mut self.actors[i];
        let from = a.pos;
        (a.pos, a.vel) = walk_step(&self.map, &solids, a.pos, a.vel, push, accel, Team::Mimic);
        let moved = a.pos.dist(from);
        a.stride += moved;
        a.stats[3] += moved;
        if a.set <= 0.0 && a.grip == Grip::Open {
            let turn = wrap_angle(a.yaw + std::f32::consts::PI - a.body);
            a.body = wrap_angle(a.body + clamp(turn, -9.0 * DT, 9.0 * DT));
        }
        if a.stride > 0.85 {
            a.stride = 0.0;
            if !a.crouch {
                let pos = a.pos;
                self.emit(What::Skitter, To::All, i as f32, 0.0, pos);
            }
        }
    }

    /// Only spray interrupts a change. Keep the old skin until the last tick.
    fn reshape(&mut self, i: usize, shaping: f32) {
        let a = &mut self.actors[i];
        a.vel = V2::default();
        a.job_t += DT * shaping;
        if a.job_t < a.job_len {
            return;
        }
        match a.job {
            Job::Morph(h) => {
                let p = &self.map.props[h];
                a.native = false;
                (a.kind, a.tint, a.used) = (p.kind, p.tint, p.used);
            }
            Job::Shed => a.native = true,
            _ => unreachable!(),
        }
        a.job = Job::None;
        let (pos, shed) = (a.pos, a.native);
        self.emit(What::Morph, To::All, i as f32, if shed { 1.0 } else { 0.0 }, pos);
    }

    /// A new shell takes a while to sit right. Each shiver is longer in coming than the last,
    /// and whoever has the patience to wait them out is furniture until they get up.
    fn fidget(&mut self, i: usize) {
        let a = &mut self.actors[i];
        if a.set < 1.0 {
            a.sat = 0.0;
            return;
        }
        let fresh = a.sat == 0.0;
        a.sat += DT;
        a.tell -= DT;
        if a.still() || !fresh && a.tell > 0.0 {
            return;
        }
        if fresh {
            a.tell = self.rng.range(SHIVER_SOONEST, SHIVER_MOST);
        } else {
            a.tell = self.rng.range(SHIVER_LEAST, SHIVER_MOST) * (1.0 + SHIVER_EASE * a.sat / STILL_AFTER);
            self.show_tell(i, SHIVER_SIGHT);
        }
    }

    /// Every miner near enough might notice a shiver. They are told which prop, not why.
    fn show_tell(&mut self, m: usize, range: f32) {
        let pos = self.actors[m].pos;
        for i in 0..self.actors.len() {
            if self.actors[i].team == Team::Miner && self.actors[i].alive && self.actors[i].pos.dist(pos) < range {
                self.emit(What::Twitch, To::One(i), (DISGUISED + m) as f32, 0.0, pos);
            }
        }
    }

    /// What a mimic would copy or cut: the prop best lined up with its gaze, or a node beside it.
    fn covet(&self, i: usize) -> Focus {
        let a = &self.actors[i];
        let f = V2::facing(a.yaw);
        if let Some(j) = (0..self.map.stations.len()).find(|&j| self.can_cut(i, j) && f.dot((self.map.stations[j].pos - a.pos).norm()) > 0.7) {
            return Focus::Station(j);
        }
        if a.seized() {
            return Focus::None;
        }
        let mut best = (f32::MAX, Focus::None);
        self.map.near(a.pos, MORPH_RANGE, |h, p| {
            let to = p.pos - a.pos;
            let aim = to.norm().dot(f);
            let score = (1.0 - aim) * 9.0 + to.len() * 0.25;
            if aim > 0.8 && score < best.0 && p.copyable() && self.map.sees(a.pos, p.pos) {
                best = (score, Focus::Prop(h));
            }
        });
        best.1
    }

    /// A back in reach. From a full disguise this starts the rise first.
    pub fn prey(&self, m: usize) -> Option<usize> {
        self.contact(m).prey
    }

    /// Teach the guard only when looking straight at an exposed hunter on its feet.
    pub fn guarding(&self, i: usize) -> bool {
        let miner = &self.actors[i];
        if !miner.free_miner() || miner.job != Job::None {
            return false;
        }
        self.actors.iter().enumerate().any(|(m, hunter)| {
            if hunter.team != Team::Mimic || !hunter.alive || hunter.grip != Grip::Open || hunter.set > 0.0 || hunter.seized() {
                return false;
            }
            let to = hunter.pos - miner.pos;
            to.len() < GRAB && V2::facing(miner.yaw).dot(to.norm()) > 0.8 && self.miner_sees(i, m) && self.clear_grab(m, miner.pos, 0.0)
        })
    }

    /// Fit the shell to the furniture and other disguises. Leave room
    /// for everyone's feet, even if they walked in mid-fold.
    pub fn fold_site(&self, m: usize) -> Option<V2> {
        let hunter = &self.actors[m];
        let mut shell = hunter.disguise().solid();
        shell.c = self.map.fit_shell(shell, &self.solids(m).walls, SET_SHIFT * (1.0 - hunter.set))?;
        // Leave room to pick up anything on the floor.
        if self.cores.iter().chain(&self.parts).chain(self.heaps.iter().map(|h| &h.0)).chain(self.tools.iter().map(|t| &t.at)).any(|&cell| shell.push(cell).0 < FIXTURE_RADIUS) {
            return None;
        }
        for (i, other) in self.actors.iter().enumerate() {
            if i == m || !other.alive || other.escaped || other.hidden() {
                continue;
            }
            let radius = match other.team {
                Team::Miner => WALK_RADIUS,
                Team::Mimic => HUNTER_RADIUS,
            };
            if shell.push(other.pos).0 < radius {
                return None;
            }
        }
        Some(shell.c)
    }

    pub fn contact(&self, m: usize) -> Contact {
        let hunter = &self.actors[m];
        let mut result = Contact::default();
        if self.descending() || hunter.seized() || hunter.job.changing() {
            return result;
        }
        let mut nearest = GRAB;
        let mut front_range = GRAB;
        for (j, miner) in self.actors.iter().enumerate().filter(|(_, a)| a.free_miner()) {
            if let Job::Spring { victim, .. } = hunter.job && j != victim {
                continue;
            }
            let to = miner.pos - hunter.pos;
            let distance = to.len();
            if distance >= GRAB || !self.clear_grab(m, miner.pos, 0.0) {
                continue;
            }
            if V2::facing(miner.yaw).dot(to) <= 0.0 && !miner.head_down() {
                result.guarded = true;
                if self.awake.has(Awake::WALL_PIN) && distance < front_range && self.can_pounce(hunter, miner, to) {
                    result.front = Some(j);
                    front_range = distance;
                }
                continue;
            }
            // A shell can open towards any back. A hunter already on its
            // feet aims its own lunge. Neither can strike partway up.
            if !hunter.hidden() && hunter.set > 0.0 {
                continue;
            }
            if !hunter.hidden() && !matches!(hunter.job, Job::Spring { .. })
                && distance >= 1.0 && to.norm().dot(V2::facing(hunter.yaw)) <= 0.25 {
                continue;
            }
            let wait = miner.breakaway(self.tick);
            if wait > 0.0 {
                if result.breakaway == 0.0 || wait < result.breakaway {
                    result.breakaway = wait;
                }
                continue;
            }
            if distance < nearest {
                result.prey = Some(j);
                nearest = distance;
            }
        }
        result
    }

    pub fn snare(&mut self, m: usize, v: usize) {
        self.actors[v].shove = None;
        let len = self.tune().snare;
        let pos = self.actors[m].pos;
        let a = &mut self.actors[m];
        a.grip = Grip::Snare { victim: v, t: 0.0, len };
        (a.set, a.setting, a.job) = (0.0, false, Job::None);
        self.actors[v].held = Held::Snared(m);
        if !matches!(self.actors[v].job, Job::Spray | Job::Draw) {
            self.actors[v].job = Job::None;
        }
        self.uncover(m);
        self.emit(What::Snare, To::All, v as f32, m as f32, pos);
    }

    pub fn grapple(&mut self, m: usize, v: usize, ambush: bool) {
        self.actors[v].shove = None;
        self.drop_kit(v);
        // Four arms pull at whatever they can get hold of, and a harness is all straps.
        if self.actors[v].harnessed() {
            self.tear(v, KitLoss::Pin);
        }
        self.drop_all(v);
        let len = self.tune().eat;
        let pos = self.actors[m].pos;
        let a = &mut self.actors[m];
        a.grip = Grip::Grapple { victim: v, t: 0.0, len };
        (a.set, a.setting, a.job) = (0.0, false, Job::None);
        a.stats[1] += ambush as u8 as f32;
        self.actors[v].held = Held::Grappled(m);
        self.actors[v].job = Job::None;
        self.actors[v].fear = 100.0;
        self.uncover(m);
        self.emit(What::Grapple, To::All, v as f32, m as f32 + if ambush { 100.0 } else { 0.0 }, pos);
    }

    /// A harness comes apart, and whatever was on it falls. It is only so much webbing until it has been to the repair bench.
    pub(crate) fn tear(&mut self, i: usize, cause: KitLoss) {
        self.drop_all(i);
        self.actors[i].wear = 1.0;
        self.kit_lost(i, Kit::Harness, cause);
    }

    fn step_grip(&mut self, m: usize) {
        // Light loosens every coil. A friend's headlamp buys the victim time.
        let exposure = self.actors[m].exposure;
        let pull = DT * (1.0 + self.might(exposure)) / (1.0 + LIGHT_GRIP * exposure);
        // It can hold on or it can eat, and it does neither well at once.
        let pulled = self.actors[m].victim().is_some_and(|v| self.pullers(v) > 0);
        let pull = if pulled { pull * FEED_PULLED } else { pull };
        match self.actors[m].grip {
            Grip::Open => {}
            Grip::Snare { victim, t, len } => {
                let (a, v) = (&self.actors[m], &self.actors[victim]);
                if !v.alive || v.pos.dist(a.pos) > SNARE_LEASH || !self.clear_grab(m, v.pos, 0.3) {
                    self.release(m);
                    self.emit(What::Freed, To::All, victim as f32, victim as f32, self.actors[victim].pos);
                } else if t + pull >= len {
                    self.grapple(m, victim, false);
                } else {
                    self.actors[m].grip = Grip::Snare { victim, t: t + pull, len };
                }
            }
            Grip::Grapple { victim, t, len } => {
                if t + pull < len {
                    self.actors[m].grip = Grip::Grapple { victim, t: t + pull, len };
                    self.step_tug(m, victim);
                    return;
                }
                self.actors[m].tug = None;
                let v = &mut self.actors[victim];
                // The tool is back on its hook at once, as worn as it was. A death costs the crew
                // a pair of hands and never a job that only one tool can do.
                self.shop.hang(std::mem::take(&mut v.kit), std::mem::take(&mut v.wear));
                v.alive = false;
                v.held = Held::No;
                v.job = Job::None;
                let pos = v.pos;
                self.actors[m].grip = Grip::Digest(DIGEST);
                self.actors[m].stats[0] += 1.0;
                self.emit(What::Eaten, To::All, victim as f32, m as f32, pos);
            }
            Grip::Digest(t) => {
                self.actors[m].grip = if t > DT { Grip::Digest(t - DT) } else { Grip::Open };
                self.actors[m].cooldown = 1.0;
            }
        }
    }

    /// Give a dead miner's player a new body: a surviving miner's, or one of the hive's.
    pub fn possess(&mut self, slot: usize, hive: bool) -> Option<usize> {
        let a = self.actors.get(slot)?;
        if a.alive || !a.human || self.outcome != Outcome::Playing {
            return None;
        }
        let next = self.join(if hive { Team::Mimic } else { Team::Miner })?;
        self.actors[slot].human = false;
        Some(next)
    }
}

fn wish(input: &Input) -> V2 {
    let f = V2::facing(input.yaw);
    let right = v2(-f.z, f.x);
    let w = f * clamp(input.mz, -1.0, 1.0) * if input.mz < 0.0 { 0.8 } else { 1.0 } + right * clamp(input.mx, -1.0, 1.0);
    if w.len() > 1.0 { w.norm() } else { w }
}

fn forced_back(sprayed: f32) -> bool {
    sprayed > SPRAY_STUMBLE + SPRAY_HAZE
}

/// How quickly a hunter can walk at this point in its recovery.
pub(crate) fn hunter_speed(pace: f32, sprayed: f32, tag: f32, crouch: bool) -> f32 {
    let walk = pace * (1.0 - SPRAY_DRAG * daze(sprayed));
    let walk = if tag > 0.0 { walk * 0.88 } else { walk };
    if crouch && !forced_back(sprayed) { walk * 0.55 } else { walk }
}

/// How hard a spraying still bites, from 1 while reeling. It eases in steps, so each can be felt.
pub fn daze(left: f32) -> f32 {
    if forced_back(left) {
        1.0
    } else if left > SPRAY_HAZE {
        STUMBLE_DAZE
    } else {
        HAZE_DAZE * (left / SPRAY_HAZE).max(0.0)
    }
}

/// Reeling legs behave as if S were held. Turning and strafing still work, through the swerve.
pub(crate) fn hunter_motion(input: &Input, speed: f32, sprayed: f32, stagger: f32) -> (V2, f32) {
    if stagger > 0.0 {
        return (V2::default(), 3.0);
    }
    if sprayed <= 0.0 {
        return (wish(input) * speed, 9.0);
    }
    let stride = if forced_back(sprayed) { wish(&Input { mz: -1.0, ..*input }) } else { wish(input) } * speed;
    // Two swings out of step, so there is no rhythm to lean against.
    let phase = sprayed * SPRAY_WEAVE * std::f32::consts::TAU;
    let turn = SPRAY_SWAY * daze(sprayed) * (phase.sin() + 0.5 * (phase * 1.7 + 1.0).sin()) / 1.5;
    (stride * turn.cos() + stride.perp() * turn.sin(), 9.0)
}

/// One step of walking. The client predicts its own movement with this same function.
pub fn walk_step(map: &Map, solids: &Solids, pos: V2, vel: V2, wish: V2, accel: f32, team: Team) -> (V2, V2) {
    let vel = vel + (wish - vel) * (accel * DT).min(1.0);
    let mut next = pos + vel * DT;
    let r = if team == Team::Miner { WALK_RADIUS } else { HUNTER_RADIUS };
    for &other in &solids.players {
        // A lunge can start with another miner already at the hunter's side.
        // Let them slide along the shoulder without knocking them backwards.
        let gap = match team {
            Team::Miner => BRACE_GAP.min(pos.dist(other)),
            Team::Mimic => r + MINER_RADIUS,
        };
        let delta = next - other;
        if delta.len() < gap {
            next = other + delta.norm() * gap;
        }
    }
    let next = map.resolve(next, r, &solids.walls);
    let real = (next - pos) * (1.0 / DT);
    // Sliding along a wall keeps its speed; being pushed out of one adds none.
    let vel = if real.len() > vel.len() { real.norm() * vel.len() } else { real };
    (next, vel)
}

pub fn predict_wish(input: &Input, speed: f32) -> V2 {
    wish(input) * speed
}
