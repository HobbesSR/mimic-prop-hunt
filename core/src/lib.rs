//! Mimic Hunt's simulation core, built natively for tests and to `wasm32-unknown-unknown` as the
//! one module the browser and the Node server both load.
//!
//! The exports are plain functions over flat buffers in WASM memory, with no wasm-bindgen, so
//! there is no generated glue to keep in step. web/src/core.js wraps them for both callers.

pub mod bots;
pub mod chronicle;
pub mod dormant;
pub mod gas;
pub mod harm;
pub mod light;
pub mod map;
pub mod math;
pub mod mesh;
pub mod nav;
pub mod pull;
pub mod recovery;
pub mod sim;
pub mod snapshot;
mod sonar;
pub mod testbed;
pub mod tuning;
pub mod veil;
pub mod work;
pub mod workshop;

use map::*;
use math::*;
use sim::*;
use workshop::Kit;

/// Bump when an export or a buffer's layout changes. The loader refuses a mismatch.
pub const VERSION: u32 = 51;

pub struct Game {
    sim: Sim,
    out: Vec<f32>,
    /// What the hive has been told of the light, and the last thing said.
    harm: harm::Harm,
    news: Vec<u8>,
    /// Matches the moving obstacles that the server uses for this player.
    solids: Solids,
}

#[unsafe(no_mangle)]
pub extern "C" fn version() -> u32 {
    VERSION
}

/// New matches always include the standard rules, even for a link from an earlier build.
#[unsafe(no_mangle)]
pub extern "C" fn game_new(seed: u32, miners: u32, mimics: u32, awake: u32) -> *mut Game {
    game_recorded(seed, miners, mimics, dormant::Awake(awake).with_defaults().0)
}

/// A film needs precisely its recorded fixtures, even if the default rules have changed.
#[unsafe(no_mangle)]
pub extern "C" fn game_recorded(seed: u32, miners: u32, mimics: u32, awake: u32) -> *mut Game {
    let (miners, mimics) = seats(miners, mimics);
    game_of(Sim::waking(seed, miners, mimics, dormant::Awake(awake)))
}

fn seats(miners: u32, mimics: u32) -> (usize, usize) {
    (miners.clamp(1, 8) as usize, mimics.clamp(1, 4) as usize)
}

fn game_of(sim: Sim) -> *mut Game {
    let solids = Solids { walls: sim.map.cage.clone(), players: vec![] };
    Box::into_raw(Box::new(Game { sim, out: vec![], harm: harm::Harm::default(), news: vec![], solids }))
}

/// A match for a server, furnished from a secret of four words that nobody else may be told. Null if this seed
/// digs a mine that cannot be furnished.
#[unsafe(no_mangle)]
pub extern "C" fn game_private(seed: u32, miners: u32, mimics: u32, awake: u32, a: u32, b: u32, c: u32, d: u32) -> *mut Game {
    let (miners, mimics) = seats(miners, mimics);
    let awake = dormant::Awake(awake).with_defaults();
    let word = |high: u32, low: u32| (high as u64) << 32 | low as u64;
    Sim::private(seed, [word(a, b), word(c, d)], miners, mimics, awake).map_or(std::ptr::null_mut(), game_of)
}

/// Room for the plan of a private match, which `game_outline` takes back.
#[unsafe(no_mangle)]
pub extern "C" fn plan_new(length: usize) -> *mut f32 {
    Box::into_raw(vec![0.0f32; length].into_boxed_slice()).cast()
}

/// A browser's copy of a private match, from the seed and the plan in table 11. Null if they do not fit together.
///
/// # Safety
/// `plan` came from `plan_new` with the same length and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_outline(seed: u32, miners: u32, mimics: u32, awake: u32, plan: *mut f32, length: usize) -> *mut Game {
    let plan = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(plan, length)) };
    let (miners, mimics) = seats(miners, mimics);
    Sim::outline(seed, &plan, miners, mimics, dormant::Awake(awake).with_defaults()).map_or(std::ptr::null_mut(), game_of)
}

/// # Safety
/// `game` is a live pointer as for `game!` and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_free(game: *mut Game) {
    drop(unsafe { Box::from_raw(game) });
}

/// Each game pointer must be a non-null result of `game_new`, `game_recorded`, `game_private` or `game_outline`,
/// still live and exclusively held for this call.
macro_rules! game {
    ($p:expr) => {
        unsafe { &mut *$p }
    };
}

/// The rules that this match plays by.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_awake(game: *mut Game) -> u32 {
    game!(game).sim.awake.0
}

/// Give the hive the steps of the crew's ride down, before the first step.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_descend(game: *mut Game, steps: u32) {
    game!(game).sim.descend(steps);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_step(game: *mut Game) {
    game!(game).sim.step();
}

/// Seat a person as a miner (0) or a mimic (1). Returns the slot, or -1 when that side is full.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_join(game: *mut Game, team: u32) -> i32 {
    let team = if team == 1 { Team::Mimic } else { Team::Miner };
    game!(game).sim.join(team).map_or(-1, |s| s as i32)
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_leave(game: *mut Game, slot: u32) {
    game!(game).sim.leave(slot as usize);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_possess(game: *mut Game, slot: u32, hive: u32) -> i32 {
    game!(game).sim.possess(slot as usize, hive == 1).map_or(-1, |s| s as i32)
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_input(game: *mut Game, slot: u32, seq: u32, buttons: u32, mx: f32, mz: f32, yaw: f32, pitch: f32) {
    // Off the socket, so nothing here is trusted to be a number.
    let ok = |x: f32| if x.is_finite() { x } else { 0.0 };
    let input = Input { seq, buttons, mx: clamp(ok(mx), -1.0, 1.0), mz: clamp(ok(mz), -1.0, 1.0), yaw: wrap_angle(ok(yaw)), pitch: ok(pitch) };
    game!(game).sim.steer(slot as usize, input);
}

/// Write a slot's snapshot with the events after `after`. Returns its length in floats.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_snapshot(game: *mut Game, slot: u32, after: u32) -> usize {
    let g = game!(game);
    if slot as usize >= g.sim.actors.len() {
        return 0;
    }
    snapshot::write(&g.sim, slot as usize, after, &mut g.out);
    g.out.len()
}

/// The number of the newest event, for the next `after`. A private match does not tell its players.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_events(game: *mut Game) -> u32 {
    game!(game).sim.event_seq
}

/// Write the story of a finished match. Returns its length in floats, or 0 while there is anyone
/// left to give away.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_report(game: *mut Game) -> usize {
    let g = game!(game);
    if g.sim.outcome == Outcome::Playing {
        return 0;
    }
    g.sim.chronicle.write(&g.sim, &mut g.out);
    g.out.len()
}

/// Fill the output buffer with one of the static float tables. Returns its length in floats.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_table(game: *mut Game, which: u32) -> usize {
    let g = game!(game);
    let map = &g.sim.map;
    g.out = match which {
        0 => mesh::build(map),
        1 => map.sdf.clone(),
        2 => snapshot::props(map),
        3 => snapshot::stations(map),
        4 => snapshot::veins(map),
        5 => snapshot::lamps(map),
        6 => snapshot::doors(map),
        7 => map.sector.iter().map(|&s| s as f32).collect(),
        8 => map.banks.iter().flat_map(|(i, by)| [*i as f32, by.x, by.z]).collect(),
        // Where each region opens onto the trunk.
        9 => map.mouths.iter().flat_map(|m| [m.x, m.z]).collect(),
        10 => map.fittings.iter().flat_map(|f| [f.kind as f32, f.pos.x, f.pos.z, f.yaw]).collect(),
        11 => map.plan(),
        _ => vec![],
    };
    g.out.len()
}

/// Sparse pairs of tile index and travel distance in metres. The
/// renderer requests these once when a patch of gas first appears.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_air(game: *mut Game, x: f32, z: f32) -> usize {
    let g = game!(game);
    g.out.clear();
    for (i, d) in gas::distances(&g.sim.map, v2(x, z)).into_iter().enumerate() {
        if d != gas::ROCK {
            g.out.extend_from_slice(&[i as f32, d as f32 * 0.1]);
        }
    }
    g.out.len()
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_out(game: *mut Game) -> *const f32 {
    game!(game).out.as_ptr()
}

/// A light volume's bytes: channels 0-3, channels 4-7, or the light's direction. All are the same size.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_volume(game: *mut Game, which: u32) -> *const u8 {
    let light = &game!(game).sim.light;
    match which {
        0 => light.a.as_ptr(),
        1 => light.b.as_ptr(),
        _ => light.dir.as_ptr(),
    }
}

/// How far a sound or a glance gets from one point toward another, as a fraction of the way.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_reach(game: *mut Game, ax: f32, az: f32, bx: f32, bz: f32) -> f32 {
    let (a, b) = (v2(ax, az), v2(bx, bz));
    let len = a.dist(b);
    if len < 0.1 { 1.0 } else { game!(game).sim.map.cast(a, (b - a).norm(), len) / len }
}

/// Write what has changed of the light round a hunter since it was last told, or all of it.
/// Returns the length in bytes, or 0 for anyone who is not a hunter on its legs.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_harm(game: *mut Game, slot: u32, whole: u32) -> usize {
    let g = game!(game);
    g.harm.write(&g.sim, slot as usize, whole == 1, &mut g.news);
    g.news.len()
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_news(game: *mut Game) -> *const u8 {
    game!(game).news.as_ptr()
}

/// The light a hunter standing here would feel, from 0 to 1. For checking the picture against.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_glare(game: *mut Game, x: f32, z: f32) -> f32 {
    game!(game).sim.glare_at(v2(x, z))
}

/// Empty a local scene of people and loose lights before placing the cast.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_clear(game: *mut Game, tick: u32) {
    game!(game).sim.testbed_clear(tick);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_power(game: *mut Game, channel: u32, power: f32) {
    game!(game).sim.testbed_power(channel as usize, power);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_grid(game: *mut Game, grid: f32) {
    game!(game).sim.testbed_grid(grid);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_flare(game: *mut Game, x: f32, z: f32, left: f32) {
    game!(game).sim.testbed_flare(v2(x, z), left);
}

/// `look` packs kind and tint into the low two bytes, open, bare, headlamp and crouched into bits 16–19,
/// and fuel into bits 20–26.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_put(
    game: *mut Game, slot: u32, x: f32, z: f32, vx: f32, vz: f32, yaw: f32, pitch: f32, set: f32, look: u32,
) {
    let on = |bit: u32| look & (1 << bit) != 0;
    game!(game).sim.testbed_put(slot as usize, testbed::Pose {
        pos: v2(x, z), vel: v2(vx, vz), yaw: wrap_angle(yaw), pitch, set,
        kind: (look as u8).min(KINDS.len() as u8 - 1), tint: (look >> 8) as u8,
        used: on(16), native: on(17), lamp: on(18), crouch: on(19), fuel: (look >> 20 & 127) as f32,
    });
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_sonar(game: *mut Game, slot: u32) -> f32 {
    game!(game).sim.testbed_sonar(slot as usize)
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_last_cell(game: *mut Game, slot: u32) {
    game!(game).sim.testbed_last_cell(slot as usize);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_cell(game: *mut Game, handle: u32, full: u32) {
    game!(game).sim.testbed_cell(handle as usize, full == 1);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_ore(game: *mut Game, lumps: u32) {
    game!(game).sim.testbed_ore(lumps as i32);
}

/// `load` packs cells into bits 0–1, a repair kit into bit 2, a broken tool into bit 3 and ore from bit 4.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_gear(game: *mut Game, slot: u32, kit: u32, load: u32) {
    let kit = [Kit::None, Kit::Wrench, Kit::Harness, Kit::Drill, Kit::Crimper].get(kit as usize).copied().unwrap_or_default();
    game!(game).sim.testbed_gear(slot as usize, kit, load as i32);
}

/// `kit` as in `testbed_gear`, or 0 to clear the floor.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_tool(game: *mut Game, x: f32, z: f32, kit: u32) {
    let kit = [Kit::None, Kit::Wrench, Kit::Harness, Kit::Drill, Kit::Crimper].get(kit as usize).copied().unwrap_or_default();
    game!(game).sim.testbed_tool(v2(x, z), kit);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_heap(game: *mut Game, x: f32, z: f32, lumps: u32) {
    game!(game).sim.testbed_heap(v2(x, z), lumps as i32);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_break(game: *mut Game, station: u32) {
    game!(game).sim.testbed_break(station as usize);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_spend(game: *mut Game, slot: u32) {
    game!(game).sim.testbed_spend(slot as usize);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_collar(game: *mut Game, sector: u32) {
    game!(game).sim.testbed_collar(sector as usize);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_works(game: *mut Game, station: u32, broken: u32, leak: f32) {
    game!(game).sim.testbed_works(station as usize, broken == 1, leak);
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn testbed_root(game: *mut Game, x: f32, z: f32, level: f32) {
    game!(game).sim.testbed_root(v2(x, z), level);
}

/// Start a predicting client's list of boxes again: the cage, with or without its gate.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn walls_reset(game: *mut Game, gate_open: u32, descending: u32) {
    let g = game!(game);
    g.solids.players.clear();
    g.solids.walls.clear();
    g.solids.walls.extend(g.sim.map.lift_walls(gate_open == 1));
    if descending == 1 { g.solids.walls.extend(landing_gates()); }
}

/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn walls_add(game: *mut Game, kind: u32, x: f32, z: f32, yaw: f32) {
    let k = &KINDS[(kind as usize).min(KINDS.len() - 1)];
    game!(game).solids.walls.push(Obb::new(v2(x, z), k.hx, k.hz, yaw, k.h));
}

/// Predict walking around a free miner or a hunter braced over its catch.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn walls_player(game: *mut Game, x: f32, z: f32) {
    game!(game).solids.players.push(v2(x, z));
}

// In a blackout the darkness can wear the spray off faster. Use the observed
// fall per server step when it exceeds the ordinary countdown.
fn spray_left(sprayed: f32, fall: f32, ahead: u32) -> f32 {
    sprayed * tuning::REPELLED - ahead as f32 * DT.max(fall * tuning::REPELLED)
}

/// The snapshot's walk speed already counts spray and the tag. Keep its pace
/// in this light, then apply both effects and the crouch at the predicted step.
#[unsafe(no_mangle)]
pub extern "C" fn hunter_stride(walk: f32, sprayed: f32, tag: f32, buttons: u32, ahead: u32, fall: f32) -> f32 {
    let left = sprayed * tuning::REPELLED;
    let elapsed = ahead as f32 * DT;
    let pace = walk / hunter_speed(1.0, left, tag, false);
    hunter_speed(pace, spray_left(sprayed, fall, ahead), tag - elapsed, buttons & btn::CROUCH != 0)
}

/// Walk one step exactly as the simulation would. Leaves x, z, vx, vz in the output buffer.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn walk(
    game: *mut Game, x: f32, z: f32, vx: f32, vz: f32, mx: f32, mz: f32, yaw: f32,
    speed: f32, mimic: u32, sprayed: f32, stagger: f32, ahead: u32, fall: f32,
) {
    let g = game!(game);
    let input = Input { mx, mz, yaw, ..Input::default() };
    let (wish, accel, team) = if mimic == 1 {
        // Extrapolate from the last server sample until the next correction.
        let elapsed = ahead as f32 * DT;
        let (push, accel) = hunter_motion(&input, speed, spray_left(sprayed, fall, ahead), stagger - elapsed);
        (push, accel, Team::Mimic)
    } else {
        (predict_wish(&input, speed), 13.0, Team::Miner)
    };
    let (p, v) = walk_step(&g.sim.map, &g.solids, v2(x, z), v2(vx, vz), wish, accel, team);
    g.out.clear();
    g.out.extend_from_slice(&[p.x, p.z, v.x, v.z]);
}
