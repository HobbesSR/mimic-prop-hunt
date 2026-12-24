//! Mimic Hunt's simulation core, built natively for tests and to `wasm32-unknown-unknown` as the
//! one module the browser and the Node server both load.
//!
//! The exports are plain functions over flat buffers in WASM memory, with no wasm-bindgen, so
//! there is no generated glue to keep in step. web/src/core.js is the only caller.

mod bots;
pub mod chronicle;
pub mod gas;
pub mod light;
pub mod map;
pub mod math;
pub mod mesh;
pub mod nav;
pub mod sim;
pub mod snapshot;
pub mod tuning;
pub mod work;
pub mod workshop;

use map::*;
use math::*;
use sim::*;

/// Bump when an export or a buffer's layout changes. The loader refuses a mismatch.
pub const VERSION: u32 = 26;

pub struct Game {
    sim: Sim,
    out: Vec<f32>,
    /// Matches the moving obstacles that the server uses for this player.
    solids: Solids,
}

#[unsafe(no_mangle)]
pub extern "C" fn version() -> u32 {
    VERSION
}

#[unsafe(no_mangle)]
pub extern "C" fn game_new(seed: u32, miners: u32, mimics: u32) -> *mut Game {
    let sim = Sim::new(seed, miners.clamp(1, 8) as usize, mimics.clamp(1, 4) as usize);
    let solids = Solids { walls: sim.map.cage.clone(), players: vec![] };
    Box::into_raw(Box::new(Game { sim, out: vec![], solids }))
}

/// # Safety
/// `game` came from `game_new` and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn game_free(game: *mut Game) {
    drop(unsafe { Box::from_raw(game) });
}

/// Every export below takes a pointer from `game_new` that has not been freed.
macro_rules! game {
    ($p:expr) => {
        unsafe { &mut *$p }
    };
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

/// Start a predicting client's list of boxes again: the cage, with or without its gate.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn walls_reset(game: *mut Game, gate_open: u32) {
    let g = game!(game);
    g.solids.players.clear();
    g.solids.walls.clear();
    g.solids.walls.extend_from_slice(g.sim.map.cage_walls(gate_open == 1));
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

/// Walk one step exactly as the simulation would. Leaves x, z, vx, vz in the output buffer.
///
/// # Safety
/// See `game!`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn walk(
    game: *mut Game, x: f32, z: f32, vx: f32, vz: f32, mx: f32, mz: f32, yaw: f32,
    speed: f32, mimic: u32, sprayed: f32, stagger: f32, ahead: u32,
) {
    let g = game!(game);
    let input = Input { mx, mz, yaw, ..Input::default() };
    let (wish, accel, team) = if mimic == 1 {
        // Extrapolate from the last server sample until the next correction.
        let elapsed = ahead as f32 * DT;
        let (push, accel) = hunter_motion(&input, speed, sprayed * tuning::REPELLED - elapsed, stagger - elapsed);
        (push, accel, Team::Mimic)
    } else {
        (predict_wish(&input, speed), 13.0, Team::Miner)
    };
    let (p, v) = walk_step(&g.sim.map, &g.solids, v2(x, z), v2(vx, vz), wish, accel, team);
    g.out.clear();
    g.out.extend_from_slice(&[p.x, p.z, v.x, v.z]);
}
