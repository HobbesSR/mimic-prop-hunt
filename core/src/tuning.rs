//! Every number a playtest would want to move. Distances are metres, times are seconds.
//! `cargo run --release --example balance` plays bot matches against these and prints win rates.

/// What changes as the lights go. Act I favours the miners, act III the hive.
pub struct Act {
    pub miner_speed: f32,
    /// Repellent charges a full canister holds.
    pub charges: i32,
    /// How long a repelled or scanned mimic stays outlined.
    pub tag: f32,
    /// Extra time beyond a practised search, before the light credit.
    pub scan_extra: f32,
    pub scan_fuel: f32,
    /// Snare wind-up: the victim's window to spray for themselves.
    pub snare: f32,
    /// Grapple to eaten: the team's window to save them.
    pub eat: f32,
    pub mimic_speed: f32,
    pub set_time: f32,
    pub sonar_cooldown: f32,
    /// A bot mimic's chance to hold its breath through a scan.
    pub bot_bluff: f32,
}

pub const ACTS: [Act; 3] = [
    Act { miner_speed: 1.00, charges: 2, tag: 12.0, scan_extra: 0.35, scan_fuel: 6.0, snare: 1.7, eat: 12.0, mimic_speed: 2.8, set_time: 0.60, sonar_cooldown: 3.0, bot_bluff: 0.06 },
    Act { miner_speed: 0.98, charges: 2, tag: 10.0, scan_extra: 0.55, scan_fuel: 8.0, snare: 1.5, eat: 10.0, mimic_speed: 2.9, set_time: 0.50, sonar_cooldown: 2.5, bot_bluff: 0.18 },
    Act { miner_speed: 0.96, charges: 2, tag: 8.0, scan_extra: 0.75, scan_fuel: 10.0, snare: 1.3, eat: 8.0, mimic_speed: 3.0, set_time: 0.38, sonar_cooldown: 2.0, bot_bluff: 0.32 },
];

// The clock is how long the shift has to run before nothing about it gets any worse. It brings on the acts and wears
// things out. It has no say in the lamps.
pub const CLOCK: f32 = 600.0;
/// Surface takes the winch out of service at shift change. A trip already booked still runs.
pub const WINCH_CUTOFF: f32 = 810.0;
/// How long both sides see the last call counting down.
pub const LAST_CALL: f32 = 90.0;
pub const ACT2_AT: f32 = 445.0;
pub const ACT3_AT: f32 = 262.0;
/// The share of the load that brings on the second act, if the clock has not.
pub const ACT2_LOADED: f32 = 0.5;
/// An exposed hunter must stay by the live machine through the cut.
pub const SABOTAGE_HOLD: f32 = 1.6;
pub const SABOTAGE_REACH: f32 = 2.2;
/// Steps while the crew rides down. The hive can look, copy, move and fold.
pub const DESCENT_STEPS: u32 = 432;
/// Before the hive's first chance to break something by hand, and between one break and the next.
pub const FIRST_CUT: f32 = 25.0;
pub const SABOTAGE_COOLDOWN: f32 = 75.0;

// Everything that breaks: machines, benches and pipes. Only spore gas wears them.
/// Seconds in the thickest gas until something breaks, as the shift starts.
pub const CORRODE: f32 = 44.0;
/// How much faster all of it wears by the time the clock runs out: 1 is twice as fast.
pub const STRAIN: f32 = 1.0;
/// The share of a region's light lost by the time what feeds it is about to break.
pub const FLICKER: f32 = 0.55;

// The grid. A receptacle that gas has eaten through shorts, and every lamp in the mine sags with it.
/// Seconds for one short to bring down a grid that was steady. Two do it in half the time.
pub const SHORT_OUT: f32 = 90.0;
/// The fewest whole receptacles that can hold the grid up. With one less it fails there and then.
pub const CRADLES_LEAST: usize = 2;
/// Seconds for a grid on the point of failing to settle again, once nothing shorts.
pub const SETTLE: f32 = 150.0;
/// The lamps dip at most once in this many steps, so that nothing down here ever flashes.
pub const SAG_EVERY: u32 = 60;
/// How likely each of those is to have a dip in it when the grid has only just begun to shake. It is certain by the end.
pub const SAG_OFTEN: f32 = 0.25;
/// How deep a dip goes and how many steps it lasts, at the first tremor and at the last. A depth over 1 takes more light
/// than there is, so the lamps drop harder, hit the dark and stay down until it has climbed back.
pub const SAG_DEEP: [f32; 2] = [0.35, 2.2];
pub const SAG_LONG: [f32; 2] = [8.0, 44.0];
/// Steps from the top of a dip to the bottom.
pub const SAG_FALL: f32 = 3.0;

// The spray line, from the pump in Excavation to the tank by the lift.
/// Sprays the pump makes each second it runs.
pub const PUMP_RATE: f32 = 0.16;
/// Sprays each region's tap holds, and the tank for each miner.
pub const TAP_HOLD: f32 = 1.0;
pub const TANK_PER_MINER: f32 = 3.0;
/// Sprays a burst pours away each second, for as long as there are any.
pub const LEAK_RATE: f32 = 0.06;
/// Reach along the floor from a burst valve, time to fill, and dose that repels.
pub const BURST_REACH: f32 = 9.0;
pub const BURST_FILL: f32 = 7.0;
pub const BURST_BITE: f32 = 0.35;
pub const SEAL: f32 = 4.4;
/// Reach of a mature root through connected air, including the bends.
pub const CLOUD_REACH: f32 = 13.0;
pub const CLOUD_CLEAR: f32 = 5.0;
/// How many metres of dense gas block recognition for miners.
pub const GAS_SIGHT: f32 = 7.5;
/// Seconds an equipped tool lasts in a full cloud before the clock adds strain.
/// The wrench never wears out.
pub const KIT_LIFE: f32 = 31.0;
/// The earliest a freshly folded shell shivers. It has by `SHIVER_MOST` at the latest.
pub const SHIVER_SOONEST: f32 = 1.0;
/// Seconds between shivers to begin with.
pub const SHIVER_LEAST: f32 = 5.0;
pub const SHIVER_MOST: f32 = 10.0;
/// How much longer the gaps have grown by the time they would stop, as a share of the first.
pub const SHIVER_EASE: f32 = 1.5;
pub const SHIVER_SIGHT: f32 = 7.5;
/// Sit this long without getting up and the shell never shivers by itself again.
pub const STILL_AFTER: f32 = 25.0;
/// One uninterrupted stretch fully settled per seed, then time per stage in the ground.
pub const INCUBATE: f32 = 15.0;
pub const SPORE_GROW: f32 = 16.0;
pub const SPORE_REST: f32 = 5.0;
pub const SPORE_THROW: f32 = 4.8;
pub const SPORE_GAP: f32 = 6.0;
pub const SPORE_LEVEL: [f32; 4] = [0.0, 0.27, 0.58, 1.0];
// Once the grid dies, all of this goes to a hunter with no light on it.
pub const BLACKOUT_PACE: f32 = 0.23;
/// How much sooner it finishes a hold and gets over a spray: 1 is twice as fast.
pub const BLACKOUT_MIGHT: f32 = 0.2;
/// What every further minute in the dark adds to both, and how many minutes that goes on for.
pub const NIGHT_PACE: f32 = 0.04;
pub const NIGHT_MIGHT: f32 = 0.2;
pub const NIGHT_LONG: f32 = 4.0;

// The tool wall, the two benches and tagged lids.
pub const CREW_PER_SET: usize = 3;
/// There are fewer harnesses and rock drills, so that everybody knows whose back theirs is on.
pub const CREW_PER_HEAVY: usize = 4;
/// And how many more of each the mine hides than such a crew would be issued. The wall has none.
pub const LEFT_OUT: u8 = 1;
/// Extra wrench and crimper pairs stowed away in the mine, beyond the issued tools.
pub const SPARE_PAIRS: usize = 1;
/// Seconds the drill takes over a lump. There is nothing to aim.
pub const DRILL: f32 = 0.6;
/// Completed cuts per bit in clean air. One lump or one growth stage makes a cut.
pub const DRILL_LIFE: f32 = 16.0;
/// Seat the bit once per hold, then cut through one growth stage at a time.
pub const UPROOT_SETUP: f32 = 1.2;
pub const UPROOT_STAGE: f32 = 0.9;
/// A miner can recognise the job before they are close enough to do it.
pub const ROOT_SIGHT: f32 = 7.0;
/// Lumps that stand out of a seam far enough for a pick. The drill cuts all `ORE_CAP`.
pub const LOOSE: i32 = 2;
/// Recovery tags answer only a charged sweep. Moving before the next reading gives a new bearing.
pub const SWEEP_CHARGES: u8 = 2;
pub const SWEEP_REFILL: f32 = 18.0;
pub const TAG_RANGE: f32 = 26.0;
pub const READING_TIME: f32 = 5.0;
pub const CONCENTRATE: f32 = 4.0;
pub const TAG_REPLY: f32 = 2.5;
/// A personal cache runs the suit servos harder and recharges one sweep.
pub const SERVO_TIME: f32 = 12.0;
pub const SERVO_GAIN: f32 = 0.15;
pub const SPLICE: f32 = 5.0;
/// Repair kits the rack holds, and how many the last shift left on it.
pub const KIT_RACK: u8 = 3;
pub const KIT_START: u8 = 1;
/// Time a practised bot budgets to make one.
pub const ASSEMBLE: f32 = 5.6;
/// Maximum press duration for taking a ready kit with the crimper.
pub const KIT_TAP: f32 = 0.25;

// The mine: a trunk from the lift to the diggings, and rooms hung off either side of it.
/// The most rough cuts between rooms that happen to lie close. A mine has any number up to this, or none.
pub const MOST_LINKS: usize = 3;
/// Chance that a room off the trunk has a second one behind it, and that a room at the back was
/// being mined rather than used.
pub const SECOND_ROOM: f32 = 0.8;
pub const DUG_ROOM: f32 = 0.3;
/// Chance of a small working off the last room of a branch, and that it was dug on through to another room.
pub const SCRAPE: f32 = 0.75;
pub const SCRAPE_THROUGH: f32 = 0.45;
/// Lamp power by how many rooms lie between a lamp and the lift. The ends of the branches start dim.
pub const DEPTH_LIGHT: [f32; 4] = [1.0, 0.85, 0.7, 0.36];
/// Chance of another gallery between two neighbouring caves.
pub const FORKED_BORE: f32 = 0.35;
/// Short connectors borrow light from their chambers at either end.
pub const BORE_LAMP_MIN: f32 = 11.5;
/// Dug rooms are lit from a cable: metres from hook to hook in a passage, and its bulbs together beside one lamp.
pub const STRING_SPAN: f32 = 3.6;
pub const STRING_LIGHT: f32 = 1.15;
/// About how far the light board stands from the pump.
pub const STRINGS_AWAY: f32 = 15.0;
pub const VEINS: usize = 9;

// The way out.
/// Sockets on the wall behind it, by the size of the crew. It wants a cell in each.
pub const LIFT_CELLS: [usize; 9] = [6, 6, 6, 6, 6, 8, 8, 8, 8];
/// Regions still lit when the shift starts, from the nearest outwards. Each is lit by a cell that the lift also wants.
pub const LIT_BY_CREW: [usize; 9] = [2, 2, 2, 3, 3, 4, 4, 5, 5];
/// Cells the crew must find under lids. The rest start in the lift or lighting a region.
pub const FOUND_BY_CREW: [usize; 9] = [2, 2, 2, 2, 3, 3, 3, 3, 3];
/// Containers in each region outside the Shaft with something in them for the crew, and how many more there can be
/// for spare tools and personal finds. All of them start shut.
pub const LIDS: usize = 3;
pub const EXTRA_LIDS: usize = 2;
/// How often a small working has no box in it, two, or three where they fit. The rest have one. A hunter beside
/// a pair makes three, so three has to turn up without one.
pub const BARE_WORKING: f32 = 0.25;
pub const PAIRED_WORKING: f32 = 0.28;
pub const CROWDED_WORKING: f32 = 0.18;
/// How often the seam in a small working has run out.
pub const SPENT_WORKING: f32 = 0.25;
/// How much further a bot will walk to look for a cell where they usually are, in metres.
pub const DEEPER: f32 = 6.0;
/// How many more cells than the crew has to find are down there, so that bad luck costs time and never the shift.
pub const SPARE_CELLS: usize = 4;
/// Armfuls of richium that the lift wants, by the size of the crew. Every seam holds one.
pub const LIFT_LOADS: [i32; 9] = [2, 2, 2, 2, 2, 3, 3, 4, 4];
/// Sprays in the tank for each miner as the shift starts.
pub const SPRAY_STOCK: f32 = 2.5;
pub const LIFT_ETA: f32 = 40.0;
/// The light the lift brings down with it, for a crew that has none of its own.
pub const LIFT_LIGHT: f32 = 0.55;
pub const LIFT_HOLD: f32 = 24.0;
// What each region's machine gives the crew for as long as it runs. The pump has its own numbers above.
/// Processing: seconds to press a lump of richium out of the last shift's hopper, which holds one armful.
pub const PRESS_EVERY: f32 = 24.0;
pub const PRESS_ORE: i32 = ORE_CAP;
/// Refinery: sprays it adds to the tank each second.
pub const STILL_RATE: f32 = 0.05;
/// Maintenance: seconds to turn out a repair kit, while there is a hook for it. The first is waiting in the machine
/// when somebody mends it, so it gives back the kit it cost.
pub const LATHE_EVERY: f32 = 15.0;
/// Quarters: the share of every short that it soaks up.
pub const DYNAMO: f32 = 0.5;
// The hive's response to the lift call.
/// When the lift is this close, a waiting hunter breaks cover and makes for the gate.
pub const LAST_RUSH: f32 = 9.0;
/// How long the bolder hunters give a lift ambush before they break cover.
pub const LIFT_STALK: f32 = 14.0;
/// Ambush distances from the gate for bolder and more patient hunters.
pub const LIFT_INNER: f32 = 10.0;
pub const LIFT_OUTER: f32 = 16.0;
/// Intercept a runner this close even before reaching the Shaft.
pub const LIFT_RUNNER: f32 = 6.0;
/// Limit pursuit both from the hunter and from the gate.
pub const LIFT_PURSUIT: f32 = 12.0;

// Miners.
/// Distance from the lift centre to the crew, with a clear first stride beyond it.
pub const CREW_START: f32 = 5.35;
pub const CLEAR_RUN: f32 = 1.65;
/// Boarding marks (across, towards the door) from the centre of the lift.
/// Fill the middle first. The loaded cart rides in the back right corner.
pub const BOARD_PLACES: [(f32, f32); 8] = [
    (-1.60, 0.40), (-0.70, -0.60), (0.40, 0.40), (1.50, 0.00),
    (-1.55, -1.45), (1.60, 1.40), (0.00, -1.55), (-1.65, 1.55),
];
/// Clearance against walls and furniture. A hunter can get closer to a miner's boots.
pub const WALK_RADIUS: f32 = 0.34;
pub const FIXTURE_RADIUS: f32 = 0.32;
pub const WALK: f32 = 3.1;
pub const SPRINT: f32 = 4.75;
pub const CROUCH: f32 = 1.55;
pub const FUEL_MAX: f32 = 100.0;
/// Fuel in a sealed tin under a lid. The tank takes what fits.
pub const CACHE_FUEL: f32 = 18.0;
pub const SPRINT_FUEL: f32 = 7.5;
/// What a burning headlamp takes from the same tank each second.
pub const LAMP_FUEL: f32 = 0.45;
/// Below this much fuel a lamp stutters, more and more until it goes out.
pub const LAMP_LOW: f32 = 14.0;
/// Let a beam settle between a bot’s switch presses at the edge of a pool of light.
pub const LAMP_SETTLE: f32 = 1.0;
/// How far a headlamp carries, and how far off it can pick out a hunter in the dark.
pub const LAMP_REACH: f32 = 15.0;
pub const LAMP_SIGHT: f32 = 9.0;
/// How wide and how bright its beam is. `uBeam` in web/src/gfx/shaders.js draws with the same two.
pub const LAMP_WIDTH: f32 = 0.59;
pub const LAMP_POWER: f32 = 0.71;
/// Fuel that comes back by itself each second, up to a mark. Not while running or with the lamp on.
pub const FUEL_BACK: f32 = 0.9;
pub const FUEL_SPARE: f32 = 20.0;
/// Lumps of richium that one miner can lift, and so the most in one heap.
pub const ORE_CAP: i32 = 4;
/// How far in front of a seam its lumps fall, and how near each other two heaps can lie.
pub const SEAM_FOOT: f32 = 0.6;
pub const HEAP_GAP: f32 = 0.6;
/// The share of their pace that a cell, each lump of an armful as heavy as one, or a repair kit takes from a miner
/// without a harness. Nobody can run with richium or a cell without one either, so a full load moves at a creep.
pub const CORE_WEIGHT: f32 = 0.5;
pub const ORE_WEIGHT: f32 = CORE_WEIGHT / ORE_CAP as f32;
pub const PARTS_WEIGHT: f32 = 0.10;
/// Loads that a harness has hooks for. Each takes a cell or an armful of richium.
pub const HOOKS: i32 = 2;
/// Seconds of running with a load that a harness is good for, and half as many with two. It is made for walking, which
/// costs it nothing.
pub const HARNESS_RUN: f32 = 30.0;
/// Wear at which the bench can refurbish a tool with a single lead.
pub const REFIT_WEAR: f32 = 0.2;
/// Time a practised bot budgets to slide a lock through its stops.
pub const SEARCH: f32 = 3.5;
/// Maximum travel across a mechanism in board units per second.
pub const HAND_SPEED: f32 = 3.4;
// Close work in the browser, mirrored in web/src/core.js.
/// Ignore an isolated pixel of mouse jitter. A longer swipe at normal sensitivity carries to the stop.
pub const WORK_NUDGE: f32 = 2.0;
pub const WORK_SWIPE: f32 = 12.0;
/// A pause this long starts a new stroke. A tap can arrive WORK_EARLY before a turn.
pub const WORK_PAUSE: f32 = 0.09;
pub const WORK_EARLY: f32 = 0.14;
/// Minimum cosine toward the target, and maximum cosine with the last stroke to count as a turn.
pub const WORK_AIM: f32 = 0.5;
pub const WORK_TURN: f32 = 0.87;
/// Station needle travel per second, and the fraction that remains inside the notch.
pub const DIAL_SPEED: f32 = 2.8;
pub const DIAL_DRAG: f32 = 0.36;
pub const DIAL_MARGIN: f32 = 0.19;
pub const DIAL_STEADY: f32 = 0.2;
/// Travel per second, capture radius and time to punch through a crystal.
pub const PICK_SPEED: f32 = 2.25;
pub const PICK_RADIUS: f32 = 0.12;
pub const PICK_BITE: f32 = 0.3;
/// Bot time budgets for station work and mining.
/// How much a bot would rather clear the far end of the trunk than the rooms by the lift.
pub const FAR_FIRST: f32 = 24.0;
/// How much a bot will go out of its way to work near someone else, and what counts as near.
pub const COMPANY: f32 = 26.0;
pub const COMPANY_RANGE: f32 = 18.0;
pub const CROWD: f32 = 16.0;
/// Back off a stalled step and take a wide path round the remembered bump.
pub const BLOCK_DELAY: f32 = 0.8;
pub const BLOCK_STEP: f32 = 0.85;
pub const BLOCK_MEMORY: f32 = 5.0;
pub const BLOCK_RADIUS: f32 = 1.2;
pub const BLOCK_COST: f32 = 12.0;
pub const BLOCK_WIDE: f32 = 2.5;
/// Risk spray only after pushing towards the same nearby spot again.
pub const BLOCK_PROBE: f32 = 0.65;
pub const BLOCK_REACH: f32 = 1.6;
/// How far to walk back from a door we cannot clear.
pub const BLOCK_BACK: f32 = 7.0;
/// How long to give another errand a chance after a failed approach.
pub const BLOCK_RETRY: f32 = 20.0;
/// If there is no room to run, stick with the job for a sprint instead.
pub const FLEE_MIN: f32 = 2.0;
pub const FLEE_FOR: f32 = 3.0;
/// How close a lid that a sweep points at has to be before a bot turns aside for it, and the most extra walking it will do.
pub const LEAD_RANGE: f32 = 18.0;
pub const LEAD_DETOUR: f32 = 9.0;
/// Bot miners spend their first charge away from the lift and their second after moving.
pub const FIRST_SWEEP: f32 = 12.0;
pub const NEXT_SWEEP: f32 = 7.0;
pub const TAG_DETOUR: f32 = 14.0;
/// Give a miner who picked up a fake tag time to reach the shell.
pub const WAIT_FOR_BOOTS: f32 = 10.0;
/// The crew looks into a room before deciding which lid to open.
pub const LOOK_RANGE: f32 = 21.0;
pub const SWEEP_GAP: f32 = 5.8;
pub const LOOK_AROUND: f32 = 1.45;
/// Stand this far out from the machine to look for its empty cradle.
pub const SOCKET_VIEW: f32 = 1.6;
pub const SWEEP_MEMORY: f32 = 70.0;
/// What a sign of a hunter is worth to a miner bot. `examples/signs.rs` measures these: how often one is within
/// `SIGN_NEAR` of a place at any time, for each in the hive, and how that rises after a sign and falls again, in seconds.
pub const SIGN_NEAR: f32 = 8.0;
pub const SIGN_USUAL: f32 = 0.03;
pub const SIGN_SITS: f32 = 30.0;
pub const SIGN_MOVES: f32 = 13.0;
/// Hunters go back to places that suited them, so a sign never quite wears off.
pub const HAUNT: f32 = 0.22;
pub const HAUNT_FADES: f32 = 400.0;
/// Two signs closer than this are one place, and a hunter can have come this far a second between two of them.
pub const SIGN_BLUR: f32 = 3.0;
pub const HUNTER_PACE: f32 = 4.5;
/// How many places a miner keeps in mind, and how much faster one is forgotten by standing in it unharmed.
pub const HUNCHES: usize = 12;
pub const NOTHING_THERE: f32 = 1.5;
/// What a certain hunter is worth in extra metres of walking, and the odds at which the wariest and the boldest will not reach into a lid.
pub const DREAD: f32 = 45.0;
pub const WARY_LEAST: f32 = 0.55;
pub const WARY_MOST: f32 = 0.95;
/// What it is worth to find that a remembered box has gone. Whatever it was left some time ago.
pub const BOX_GONE: f32 = 0.6;
/// How much a certain hunter nearby adds to the chance of scanning a lid first.
pub const SCAN_HUNCH: f32 = 0.6;
/// How badly a bot wants to cut off a short, and how much worse that gets as the grid goes.
pub const SHORT_WORTH: f32 = 66.0;
pub const SHORT_PANIC: f32 = 50.0;
/// How much a repair has to be worth, less the walk and the dread of it, before a bot sets out.
pub const ERRAND_LEAST: f32 = 25.0;
/// After topping up the free miners, keep this many sprays in the tank before deferring pump duty.
pub const SPRAY_RESERVE: f32 = 4.0;
pub const PUMP_URGENT: f32 = 92.0;
pub const PUMP_SPARE: f32 = 50.0;
/// The odds of one close by at which a miner walks with the can out.
pub const DRAW_ODDS: f32 = 0.55;
/// How far off a bot will ask another to come along, and how long before it asks again.
pub const RALLY_BOTS: f32 = 45.0;
pub const ASK_AGAIN: f32 = 40.0;
/// The odds of a hunter at the far end that make a kit worth walking beside.
pub const BAD_ERRAND: f32 = 0.3;
/// A nearby free miner covers a partner while their visor is occupied.
pub const COVER_RANGE: f32 = 5.5;
/// A hunter will chase the last footfall this long after a miner goes quiet.
pub const TRACK_FOR: f32 = 3.0;
/// The cosine of how far off the middle of a miner's view a mini game hides. Only what is further out shows round it.
pub const HEAD_DOWN: f32 = 0.72;
/// How likely a bot is to look up from its work at a noise close behind it, for how long, and how often.
pub const LOOK_UP: f32 = 0.4;
pub const LOOK_NEAR: f32 = 9.0;
pub const LOOK_FOR: f32 = 0.9;
pub const LOOK_AGAIN: f32 = 2.5;
/// How much readier a hunter is to come for somebody at work if it is dark there.
pub const DARK_NERVE: f32 = 1.5;
/// Metres from somebody at work where it slows to a creep, so that they hear it coming and then hear nothing.
pub const CREEP_UP: f32 = 6.0;
/// With this many boxes in a small working, another is too easy to spot.
pub const AMBUSH_LIDS: usize = 3;
/// How a bot hunts in each of the three bodies.
pub struct Nature {
    /// The odds that it springs from cover at a back in reach: one with its head down, one with its arms full, and one
    /// that is only walking by. It makes up its mind once for each of them.
    pub spring: [f32; 3],
    /// How ready it is to come out after somebody at work, and after anybody else.
    pub stalk: [f32; 2],
    /// How long it will sit in one place, against the usual.
    pub wait: f32,
    /// What a lid is worth to it in a shape, what each unopened lid nearby is, and how much it cares to be where people
    /// stand and work.
    pub lid: f32,
    pub room: f32,
    pub work: f32,
}

/// In the order of `STRAINS` in web/src/core.js.
pub const NATURES: [Nature; 3] = [
    // Veil, the trapper. It sits in a shut box until somebody puts a hand in, whatever else goes by.
    Nature { spring: [0.0, 0.0, 0.0], stalk: [0.4, 0.0], wait: 5.0, lid: 30.0, room: 4.0, work: 0.6 },
    // Spindle, the chaser. It goes for whoever passes, and above all for whoever is carrying.
    Nature { spring: [0.6, 1.0, 0.6], stalk: [1.0, 0.8], wait: 0.6, lid: 9.0, room: 1.8, work: 0.6 },
    // Bell, the stalker. It lets people walk by, and comes when their heads are down.
    Nature { spring: [1.0, 0.5, 0.0], stalk: [2.1, 0.0], wait: 1.0, lid: 6.0, room: 1.8, work: 1.8 },
];
/// How much further off a chaser will notice somebody carrying a load.
pub const SCENT: f32 = 1.4;
/// How much likelier a bot is to hold its breath through a scan once it has sat for `STILL_AFTER`.
pub const STILL_NERVE: f32 = 4.0;
/// How badly a bot with the drill wants to dig out a root it knows of, and what each stage adds.
pub const ROOT_WORTH: f32 = 70.0;
pub const ROOT_STAGE: f32 = 4.0;
/// Roles among the bots. The smallest crew that shares them out, how long a miner keeps one before thinking again,
/// and how much they would sooner keep it.
pub const ROLE_CREW: usize = 3;
pub const ROLE_TERM: f32 = 40.0;
pub const ROLE_KEPT: f32 = 0.2;
/// What a role adds to the worth of its own sort of work.
pub const ROLE_PULL: f32 = 14.0;
/// How sure a miner has to be that somebody has a job before leaving it to them.
pub const ROLE_TRUST: f32 = 0.6;
/// Working out who does what: steps between looks at the others, what each second of work in plain view and each line
/// of the feed say about somebody, the most that can add up to, and the seconds it takes to fade.
pub const CREW_LOOK: u32 = 12;
pub const ROLE_SHOWS: f32 = 0.5;
pub const ROLE_NEWS: f32 = 1.0;
pub const ROLE_SURE: f32 = 3.0;
pub const ROLE_FADES: f32 = 60.0;
/// What it says about all of them that the last place has gone.
pub const ROLE_GONE: f32 = 0.5;
/// How many seconds of an arrow's trail say where it is going. What it is worth, in metres of walking, that somebody is
/// headed for a thing, that they are at it already, and that it is their sort of work.
pub const ARROW_TRAIL: f32 = 1.5;
pub const HEADED: f32 = 16.0;
pub const AT_IT: f32 = 40.0;
pub const THEIR_SORT: f32 = 30.0;
/// How badly a minder wants to be beside somebody at work, and how much more for a load, a dark room or a bad one.
pub const MIND: f32 = 46.0;
pub const MIND_RISK: f32 = 16.0;
/// What a certain hunter is worth to a sweeper, how far they will walk for one, and how far round the spot they look.
pub const FLUSH: f32 = 60.0;
pub const FLUSH_FAR: f32 = 30.0;
pub const FLUSH_ROOM: f32 = 5.0;
/// How badly a bot wants to walk a cell home beside whoever carries it.
pub const ESCORT: f32 = 58.0;
/// How much readier a miner in a harness is to go for a cell or a heap of richium.
pub const HAULER: f32 = 12.0;
/// How much readier one without is to leave it for them.
pub const LEAVE_IT: f32 = 15.0;
/// Minimum distance home to justify passing a load, and maximum range to a wearer.
pub const LEAVE_FAR: f32 = 30.0;
pub const HANDOFF: f32 = 9.0;
/// How many seconds the bots leave the only harness for a person who has yet to take a tool.
pub const AFTER_YOU: f32 = 45.0;
/// How far out of its way a bot goes to fill the other hook.
pub const SECOND_LOAD: f32 = 25.0;
/// The furthest a bot will walk to put a torn harness back together, and how strained one is before it stops running.
pub const MEND_WALK: f32 = 60.0;
pub const NURSE: f32 = 0.8;
/// How badly a bot wants to pick up richium that is cut already.
pub const HEAP_WORTH: f32 = 52.0;
/// And a tool that somebody left on the floor, to a miner who could use it.
pub const TOOL_WORTH: f32 = 58.0;
/// How many seconds ahead a bot counts on the press.
pub const PRESS_WAIT: f32 = 50.0;
/// How far off a bot will answer a scream.
pub const RESCUE_RANGE: f32 = 34.0;
/// Tipping an armful into the cart.
pub const DEPOSIT: f32 = 0.6;
pub const CALL_LIFT: f32 = 1.5;
pub const MINE: f32 = 4.4;
pub const RESUPPLY: f32 = 1.6;
pub const REACH: f32 = 2.3;
pub const SCAN_RANGE: f32 = 6.5;
pub const SCAN_LIGHT: f32 = 0.6;
pub const SCAN_CREDIT: f32 = 0.35;
/// Fear that a clear scan takes away, whatever was scanned.
pub const SCAN_CALM: f32 = 18.0;
/// How often a clear trace shivers: over a hunter holding its breath, over an honest prop, and how much more often
/// that is for a scanner frightened out of their wits.
pub const TRACE_BLUFF: f32 = 0.75;
pub const TRACE_HONEST: f32 = 0.12;
pub const TRACE_FEAR: f32 = 0.4;
/// Needle units from centre when the first scanner locks on. The safe band is one unit either side.
pub const BREATH_START: f32 = 2.15;
/// Strafe speed across the gauge. Leave time to recognise the direction and release the key.
pub const BREATH_SPEED: f32 = 5.6;
/// A small unsteady pull while trying to hold still.
pub const BREATH_TREMOR: f32 = 1.5;
pub const SPRAY_RANGE: f32 = 3.5;
/// Within the splash even when outside the cone, including at a braced shoulder.
pub const SPRAY_SPLASH: f32 = 0.9;
/// Cosine of the spray cone's half angle.
pub const SPRAY_CONE: f32 = 0.86;
pub const DRAW_SPRAY: f32 = 0.28;
/// Seconds of quiet between wheel gestures. A trackpad keeps sending events as it slows down.
pub const WHEEL_PAUSE: f32 = 0.16;
/// Cautious miners prepare near the end of a pause. Other miners wait for a threat or rescue.
pub const DRAW_CAUTION: f32 = 0.35;
pub const DRAW_AHEAD: f32 = 4.0;
pub const DRAW_HEARING: f32 = 5.0;
pub const FEAR_HEARTBEAT: f32 = 55.0;
pub const SPRAY_TRIGGER: f32 = 0.08;
pub const SPRAY_CAST: f32 = 0.42;
/// A burst hangs where the stream landed and spreads along the floor.
pub const MIST_THROW: f32 = 2.1;
pub const MIST_LIFE: f32 = 4.4;
pub const MIST_START: f32 = 0.9;
pub const MIST_RADIUS: f32 = 1.95;
/// Clear the fringe with your trailing legs before the next crossing counts.
pub const MIST_CLEAR: f32 = 0.35;
pub const FLARE_BURN: f32 = 24.0;
pub const FLARE_HOT: f32 = 6.0;
pub const FLARE_FADE: f32 = 5.0;
pub const FLARE_EMBER: f32 = 0.26;
pub const FLARE_RADIUS: f32 = 4.6;
pub const EYE: f32 = 1.62;
pub const EYE_CROUCH: f32 = 1.05;

// Mimics.
/// Below this, miners get frightened and burn fuel faster.
pub const DARK: f32 = 0.22;
/// Share of its pace a mimic gains with no light on it at all. It fades in all the way from full light.
/// A sprinting miner with empty hands can outrun a hunter wearing a shell.
pub const DARK_PACE: f32 = 0.40;
/// Shedding buys extra speed in shade. A bare back takes more of the same light.
pub const BARE_PACE: f32 = 0.27;
pub const BARE_GLARE: f32 = 1.65;
/// How quickly brightness fills the 0 to 1 scale of light on a body. A lamp overhead reads about 0.9.
pub const GLARE: f32 = 1.1;
/// Strength of a flare and of a headlamp on that scale, beside the ceiling lamps.
pub const FLARE_GLARE: f32 = 4.5;
pub const LAMP_GLARE: f32 = 0.5;
/// Time for bare skin to feel a change of light, and to settle once back in the dark.
pub const EXPOSE: f32 = 0.30;
pub const RECOVER: f32 = 1.10;
/// What full light takes from bare skin: pace, and time added to a hold and to changing shape.
pub const LIGHT_DRAG: f32 = 0.55;
pub const LIGHT_GRIP: f32 = 0.40;
pub const LIGHT_SHAPE: f32 = 2.6;
/// Exposure at which skin starts to scream, and where it stops.
pub const SEAR: f32 = 0.60;
pub const SOOTHE: f32 = 0.30;
pub const GRAB: f32 = 2.5;
pub const HUNTER_RADIUS: f32 = 0.4;
/// How far a folding shell can edge aside to fit, in metres.
pub const SET_SHIFT: f32 = 0.45;
/// A roaming mimic has to go round a miner's boots.
pub const MINER_RADIUS: f32 = 0.24;
/// How close a rescuer can run to the centre of a hunter braced over a catch.
pub const BRACE_GAP: f32 = 0.86;
/// How much room a bot leaves to circle a miner while keeping its claws in reach.
pub const FLANK_RADIUS: f32 = 1.25;
/// Extra path cost under a lamp and how far a stalking bot can cut a corner.
pub const GLARE_COST: f32 = 1.6;
/// Extra walking cost through a burst pipe's repellent cloud.
pub const LEAK_COST: f32 = 15.0;
/// Extra value per metre closer to a machine feeding a sheltered miner's leak.
pub const STARVE_LEAK: f32 = 8.0;
pub const STALK_AHEAD: f32 = 2.5;
pub const SNARE_LEASH: f32 = 4.2;
pub const SNARE_DRAG: f32 = 0.35;
/// How close and how fast the arms draw in a pinned miner.
pub const HAUL_GAP: f32 = 0.95;
pub const HAUL_SPEED: f32 = 2.5;
pub const GRAB_COOLDOWN: f32 = 3.0;

// Pulling a friend free by hand. Sides run from -1 to 1, over PULL_ARC to either side of straight.
pub const PULL_REACH: f32 = 1.9;
/// How far round a pull can swing, and the camera with it, in radians.
pub const PULL_ARC: f32 = 0.55;
/// How far off the middle of the weak side a pull still works, with no light on the hunter and with all there is.
pub const GIVE_IN_DARK: f32 = 0.22;
pub const GIVE_IN_LIGHT: f32 = 0.75;
/// What a lurch can make of that, for better or worse, and the limits whatever the deal.
pub const LUCK_LEAST: f32 = 0.6;
pub const LUCK_MOST: f32 = 1.5;
pub const GIVE_LEAST: f32 = 0.09;
pub const GIVE_MOST: f32 = 0.9;
/// Seconds between lurches, how far one carries the weak side, how fast, and past where it always comes back.
pub const LURCH_LEAST: f32 = 0.9;
pub const LURCH_MOST: f32 = 1.9;
pub const LURCH_FAR: (f32, f32) = (0.35, 1.1);
pub const LURCH_SPEED: f32 = 1.1;
pub const LURCH_TURN: f32 = 0.35;
/// How far a hunter can wrench the weak side round, and how fast.
pub const TWIST: f32 = 0.75;
pub const TWIST_SPEED: f32 = 1.7;
/// How much of the hold a perfect pull opens in a second, what one at the edge is worth, and what a wrong one closes.
pub const HEAVE: f32 = 0.36;
pub const PULL_EDGE: f32 = 0.45;
pub const SLIP: f32 = 0.13;
/// Seconds between the heaves that everybody hears.
pub const HEAVE_BEAT: f32 = 0.62;
/// Several people hauling get in each other's way. Each pull is worth this much of itself for every other pair of hands.
pub const CROWDED_HANDS: f32 = 0.65;
/// How fast the arms shut again once nobody is pulling, and how long losing somebody leaves a hunter off its feet.
pub const HOLD_BACK: f32 = 0.25;
/// How fast a hunter feeds with somebody hauling the other way, against its usual pace.
pub const FEED_PULLED: f32 = 0.5;
/// How often a bot reads the struggle, how fast it can swing after it and how far off it judges.
pub const BOT_READ: f32 = 0.5;
pub const BOT_LEAN: f32 = 2.2;
pub const BOT_SWAY: f32 = 0.24;
/// How far a bot with nothing to spray will run to pull.
pub const PULL_RANGE: f32 = 18.0;
pub const PULL_SHOVE: f32 = 0.6;
/// The straight step a hunter can take as it springs from a settled shell.
pub const SPRING_STEP: f32 = 1.20;
/// Fold still left when the feet start to push.
pub const SPRING_PUSH: f32 = 0.75;
/// A waiting hunter bot can react as soon as it hears a back go by.
pub const SPRING_REACTION: (f32, f32) = (0.06, 0.20);
/// A miner who turns during the rise gets a moment before the next attempt.
pub const SPRING_MISS: f32 = 0.6;
/// Time to take a step after spray breaks a grip, before another lunge can land.
pub const BREAKAWAY: f32 = 0.50;
/// Optional wall pin. A deliberate frontal strike sends a guard skidding one step.
pub const SHOVE_AIM: f32 = 0.65;
pub const SHOVE_STEP: f32 = 1.20;
pub const SHOVE_STEPS: u32 = 12;
/// The attacker and the rest of the hive must give the guard time to move.
pub const SHOVE_RECOVERY: f32 = 0.80;
/// Boots stumble briefly on impact. Aim, spray and the lamp stay in the miner's hands.
pub const WALL_STAGGER: f32 = 0.24;
/// From impact until the miner recovers, or steps away from the point of impact.
pub const WALL_WINDOW: f32 = 1.75;
pub const WALL_ESCAPE: f32 = 0.80;
pub const WALL_CLEAR: f32 = 0.35;
/// A direct impact against rock, allowing for the small error of the distance field.
pub const WALL_FACING: f32 = 0.45;
pub const WALL_TOUCH: f32 = 0.04;
/// Enough light on a hunter's skin to stop a frontal pounce, or a headlamp trained on it.
pub const POUNCE_GLARE: f32 = 0.36;
pub const POUNCE_BEAM: f32 = 0.035;
pub const DAZZLE_SPEED: f32 = 4.5;
pub const DAZZLE_TIME: f32 = 0.25;
pub const DAZZLE_RECOVERY: f32 = 1.25;
/// Hunters will try to herd across this much floor. A guard needs time to
/// recognise a wall hit, varying with caution and fear.
pub const HERD_RANGE: f32 = 2.75;
pub const WALL_REACTION: (f32, f32) = (0.30, 0.70);
/// The jet throws the hunter for the start of `SPRAY_REEL`. Then its legs run backwards.
/// Next they obey but stagger, and last comes a haze with its powers back.
pub const SPRAY_SHOVE: f32 = 0.24;
pub const SPRAY_REEL: f32 = 8.0;
pub const SPRAY_STUMBLE: f32 = 3.0;
pub const SPRAY_HAZE: f32 = 3.0;
pub const REPELLED: f32 = SPRAY_REEL + SPRAY_STUMBLE + SPRAY_HAZE;
/// How hard the last two stages bite, beside the first.
pub const STUMBLE_DAZE: f32 = 0.55;
pub const HAZE_DAZE: f32 = 0.25;
/// At its worst: steering error in radians, and the share of pace lost.
pub const SPRAY_SWAY: f32 = 1.0;
pub const SPRAY_DRAG: f32 = 0.25;
/// Swerves a second.
pub const SPRAY_WEAVE: f32 = 0.45;
/// How fast a reeling hunter bot can turn its back towards cover, in radians per second.
pub const REPEL_TURN: f32 = 3.0;
/// How far a sprayed bot keeps from the crew and the cloud.
pub const REPEL_CLEARANCE: f32 = 4.0;
pub const DIGEST: f32 = 3.5;
/// Seconds planted to grow or shed a shell in the dark. Folding keeps the act's own timing.
pub const MORPH: f32 = 1.05;
pub const MORPH_RANGE: f32 = 7.0;
/// Keep this far from every living player when drawing a hatch site.
pub const HATCH_GAP: f32 = 12.0;
/// Metres of separation a hatchling can trade for a visible first shell.
pub const HATCH_COPY: f32 = 14.0;
/// How much of that preference to reserve for a shell miners might open.
pub const HATCH_LID: f32 = 2.0;
/// Clear run for the chase camera behind a new hunter.
pub const HATCH_ROOM: f32 = 3.5;
/// Radius lit up on the rock. The wave continues to sample suits beyond it at the same speed.
pub const SONAR_RANGE: f32 = 33.0;
pub const SONAR_SPEED: f32 = 1.18 * SONAR_RANGE;
pub const SONAR_LINGER: f32 = 3.0;
/// In a private match, how far a prop is told of through rock: as far as its shadow reaches, `REACH` in
/// web/src/gfx/grounding.js, and a little more.
pub const SHADOW: f32 = 7.0;
/// How far the crew is told of the noises hunters make, which is as far as web/src/audio.js plays them, and the
/// most that rock can throw one off.
pub const EARSHOT: f32 = 45.0;
pub const BLUR: f32 = 2.0;
/// Imagined footsteps stay close enough to be mistaken for prey.
pub const MIRAGE_RANGE: f32 = 9.5;
/// After the coating dries, the first few seconds of echovision can still invent footsteps.
pub const RINGING: f32 = 12.0;
