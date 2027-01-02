//! The rules a playtest would notice breaking.

mod common;

use mimic_core::chronicle::{End, FOOTPRINT};
use mimic_core::dormant::Awake;
use mimic_core::map::*;
use mimic_core::math::*;
use mimic_core::nav::Nav;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use mimic_core::workshop::Kit;

/// Floats at the end of the viewer's block about what caught them.
const FATE: usize = 9;
use mimic_core::snapshot::CONTEST;

/// Drive everyone by hand. Return the first miner and the only hunter.
fn stage() -> (Sim, usize, usize) {
    let mut sim = Sim::new(42, 3, 1);
    for a in &mut sim.actors {
        a.human = true;
    }
    (sim, 0, 3)
}

fn run(sim: &mut Sim, seconds: f32) {
    for _ in 0..(seconds / DT) as usize {
        sim.step();
    }
}

fn press(sim: &mut Sim, slot: usize, buttons: u32) {
    let yaw = sim.actors[slot].yaw;
    sim.steer(slot, Input { buttons, yaw, ..Input::default() });
}

/// Stand a mimic, set, in a dim open spot, with a miner `gap` metres in front looking at it.
fn face_off(sim: &mut Sim, miner: usize, mimic: usize, gap: f32) {
    sim.dark = [true; SECTORS];
    let spot = (0..TX * TZ)
        .map(|i| v2((i % TX) as f32 * TILE, (i / TX) as f32 * TILE))
        .filter(|&p| {
            // Room behind the mimic too, for the tests that drive it back.
            let mut clear = sim.map.sd(p) > 1.0 && sim.map.cast(p + v2(0.0, gap), v2(0.0, -1.0), gap + 3.0) >= gap + 3.0 && p.dist(LIFT) > 25.0;
            sim.map.near(p, 5.0, |_, _| clear = false);
            clear && sim.map.stations.iter().all(|s| s.pos.dist(p) > 5.0) && sim.map.veins.iter().all(|v| v.pos.dist(p) > 5.0)
        })
        .max_by_key(|&p| (0..32).filter(|&k| sim.map.cast(p, V2::facing(k as f32 * 0.196), 8.0) >= 6.0).count())
        .expect("an empty stretch of floor");
    run(sim, 1.4);
    let m = &mut sim.actors[mimic];
    m.native = false;
    (m.pos, m.set, m.setting, m.kind, m.used, m.light) = (spot, 1.0, true, CRATE, false, 0.0);
    let a = &mut sim.actors[miner];
    a.pos = spot + v2(0.0, gap);
    (a.yaw, a.pitch, a.light) = (0.0, -0.45, 0.0);
    sim.steer(miner, Input { yaw: 0.0, pitch: -0.45, ..Input::default() });
}

#[test]
fn a_native_mimic_must_copy_a_prop_before_setting() {
    let (mut sim, miner, mimic) = stage();
    assert!(!sim.actors[miner].native);
    assert!(sim.actors[mimic].native);
    assert!((sim.actors[mimic].kind as usize) < KINDS.len());
    sim.actors.iter_mut().for_each(|a| a.lamp = false);
    sim.dark.fill(true);
    run(&mut sim, 2.0);
    press(&mut sim, mimic, btn::SET);
    sim.step();
    assert!(!sim.actors[mimic].setting);
    assert!(sim.actors[mimic].native);
    press(&mut sim, mimic, 0);
    sim.step();
    let prop = sim.map.props.iter().find(|p| {
        let from = p.pos + v2(0.0, 1.5);
        p.copyable() && sim.map.sd(from) > 1.3 && sim.glare_at(from) < 0.01 && sim.map.sees(from, p.pos)
    }).unwrap();
    let from = prop.pos + v2(0.0, 1.5);
    let yaw = (prop.pos - from).yaw();
    sim.actors[mimic].pos = from;
    sim.steer(mimic, Input { yaw, buttons: btn::USE, ..Input::default() });
    sim.step();
    let Job::Morph(h) = sim.actors[mimic].job else { panic!("nothing to copy") };
    let expected = (sim.map.props[h].kind, sim.map.props[h].tint, sim.map.props[h].used);
    run(&mut sim, MORPH + 0.2);
    assert!(!sim.actors[mimic].native);
    assert_eq!((sim.actors[mimic].kind, sim.actors[mimic].tint, sim.actors[mimic].used), expected);
    press(&mut sim, mimic, btn::SET);
    sim.step();
    assert!(sim.actors[mimic].setting);
}

fn aim_and(sim: &mut Sim, miner: usize, buttons: u32) {
    sim.steer(miner, Input { buttons, yaw: 0.0, pitch: -0.45, ..Input::default() });
}

/// Stand a miner at something and do one whole job there by hand.
fn work_at(sim: &mut Sim, i: usize, target: Focus) {
    let aim = common::drive_job(sim, i, target);
    // Keep holding the same controls for another tick after completion.
    sim.step();
    assert_eq!(sim.actors[i].job, Job::None, "one hold must finish at {target:?}");
    sim.steer(i, aim);
    sim.step();
}

fn station(sim: &Sim, what: Station) -> Focus {
    Focus::Station(sim.map.station(what))
}

/// A cell in every one of the lift's sockets but the last few, and the quota in its cart.
fn load_lift(sim: &mut Sim, short: usize) {
    let n = sim.map.sockets.len();
    for k in 0..n { sim.testbed_cell(sim.map.sockets[k], k < n - short); }
    sim.ore = sim.quota;
}

#[test]
fn every_region_hangs_from_one_trunk_with_its_cell_by_its_machine() {
    let (mut linked, mut shapes) = (0, vec![]);
    for seed in 0..60 {
        let map = Map::new(&mut Rng::new(seed));
        for s in 1..SECTORS {
            assert_eq!(map.lids_in(s), LIDS, "seed {seed}: shut lids in {s}");
            let cradle = &map.props[map.cradles[s]];
            assert!(cradle.kind == CRADLE && cradle.loot == Loot::Core && map.sector_at(cradle.pos) == s, "seed {seed}: the cradle of {s}");
            let machine = map.stations[map.machine(s).unwrap()].pos;
            assert!(cradle.pos.dist(machine) < 7.0 && map.sees(cradle.pos, machine), "seed {seed}: the cell of {s} stands by its machine");
            assert!(map.sees(map.mouths[s], v2(48.0, map.mouths[s].z.clamp(25.0, 55.0))), "seed {seed}: {s} opens onto the trunk");
        }
        // The lift room has its back to the rock and one way out.
        assert!(map.sd(LIFT - v2(0.0, LIFT_HALF + 0.5)) < 0.0);
        assert_eq!(map.doors.iter().filter(|d| (d.1 - LIFT_DOORS[0].1).abs() < 1.0 && (d.0 - LIFT.x).abs() < 14.0).count(), 1);
        linked += !map.cross.is_empty() as i32;
        assert!(!shapes.contains(&map.mouths), "seed {seed} repeats an earlier layout");
        shapes.push(map.mouths);
    }
    assert!((25..60).contains(&linked), "{linked} of 60 mines join two regions behind the trunk");
}

#[test]
fn a_cell_lights_its_region_and_its_machine_never_asks_for_one() {
    let (mut sim, a, m) = stage();
    sim.actors[m].pos = v2(8.0, 8.0);
    let mut lit = (PROCESSING..=QUARTERS).filter(|&s| !sim.dark[s]);
    let (s, other) = (lit.next().unwrap(), lit.next().unwrap());
    let cradle = sim.map.cradles[s];
    let machine = sim.map.machine(s).unwrap();
    sim.testbed_works(machine, false, 0.0);
    work_at(&mut sim, a, Focus::Prop(cradle));
    assert!(sim.actors[a].cells > 0 && sim.dark[s] && sim.running(s));
    let mut return_path = sim.actors[a].work.track;
    return_path.reverse();
    run(&mut sim, 3.0);
    assert!(sim.power[s] == 0.0 && sim.power[other] > 0.3);

    // Any cell goes in any empty cradle.
    assert_eq!(sim.offer(a, Focus::Prop(cradle)), Some(Job::Seat(cradle)));
    work_at(&mut sim, a, Focus::Prop(cradle));
    assert!(sim.actors[a].cells == 0 && !sim.dark[s]);
    assert_eq!(sim.actors[a].work.track, return_path);
    run(&mut sim, 3.0);
    assert!(sim.power[s] > 0.3);
}

#[test]
fn a_cell_can_be_borrowed_back_from_the_lift_until_the_winch_has_hold_of_it() {
    let (mut sim, a, m) = stage();
    sim.actors[m].pos = v2(8.0, 8.0);
    load_lift(&mut sim, 0);
    assert!(sim.can_call());
    let first = sim.map.sockets[0];
    work_at(&mut sim, a, Focus::Prop(first));
    assert!(sim.actors[a].cells > 0 && !sim.can_call());
    assert_eq!(sim.cells_in(), sim.cells_wanted() - 1);
    // It will light any dark region.
    let s = (PROCESSING..=QUARTERS).find(|&s| sim.dark[s]).unwrap();
    let cradle = sim.map.cradles[s];
    work_at(&mut sim, a, Focus::Prop(cradle));
    assert!(!sim.dark[s] && sim.actors[a].cells == 0);
    work_at(&mut sim, a, Focus::Prop(cradle));
    work_at(&mut sim, a, Focus::Prop(first));
    assert!(sim.dark[s] && sim.can_call());
    let call = station(&sim, Station::Lift);
    work_at(&mut sim, a, call);
    assert!(matches!(sim.lift, Lift::Called(_)));
    assert_eq!(sim.offer(a, Focus::Prop(first)), None);
}

#[test]
fn the_hive_can_copy_and_set_while_the_lift_is_descending() {
    let (mut sim, miner, hunter) = stage();
    sim.descend(DESCENT_STEPS);
    let landed = sim.actors[miner].clone();
    let mut snap = Vec::new();
    mimic_core::snapshot::write(&sim, hunter, 0, &mut snap);
    assert_eq!(snap[24], 1.0, "the crew have not arrived");
    assert_eq!((snap[76] / DT).round() as u32, DESCENT_STEPS);
    let facing = sim.actors[hunter].yaw;
    sim.steer(miner, Input { seq: 4, buttons: btn::FIRE, mz: 1.0, ..Input::default() });
    press(&mut sim, hunter, btn::USE);
    sim.step();
    assert!(matches!(sim.actors[hunter].job, Job::Morph(_)));
    press(&mut sim, hunter, 0);
    while sim.actors[hunter].native && sim.descending() { sim.step(); }
    press(&mut sim, hunter, btn::SET);
    sim.step();
    press(&mut sim, hunter, 0);
    while !sim.actors[hunter].hidden() && sim.descending() { sim.step(); }
    assert!(sim.descending() && sim.actors[hunter].hidden());
    assert_eq!(sim.actors[hunter].yaw, facing);
    press(&mut sim, hunter, btn::ALT | btn::FIRE | btn::FLARE | btn::USE);
    sim.step();
    let a = &sim.actors[hunter];
    assert!(a.hidden() && !a.calling);
    assert_eq!((a.sonar, a.incubation), (0.0, 0.0));
    assert!(!sim.miner_sees(miner, hunter));
    mimic_core::snapshot::write(&sim, miner, 0, &mut snap);
    assert_eq!((snap[24], snap[25], snap[29]), (3.0, 0.0, 0.0));
    press(&mut sim, hunter, 0);
    while sim.descending() { sim.step(); }
    assert_eq!((sim.tick, sim.shift_tick), (DESCENT_STEPS, 0));
    assert_eq!((sim.clock, sim.sabotage, sim.act), (CLOCK, FIRST_CUT, 0));
    let a = &sim.actors[miner];
    assert_eq!((a.pos, a.fuel, a.charges, a.input.seq), (landed.pos, landed.fuel, landed.charges, 0));
    mimic_core::snapshot::write(&sim, miner, 0, &mut snap);
    assert_eq!(snap[29], 0.0, "a late packet does not give away a fold");
    sim.descend(DESCENT_STEPS);
    sim.step();
    assert!(!sim.descending() && sim.clock < CLOCK && sim.sabotage < FIRST_CUT);
    assert_eq!(sim.shift_tick, 1);
    assert_eq!(sim.actors[miner].pos, landed.pos);
}

#[test]
fn the_report_remembers_first_sight_from_landing_even_under_a_disguise() {
    let (mut sim, miner, hunter) = stage();
    sim.descend(DESCENT_STEPS);
    face_off(&mut sim, miner, hunter, 4.0);
    sim.actors[miner].lamp = true;
    while sim.descending() {
        assert!(!sim.miner_sees(miner, hunter));
        sim.step();
    }
    let landed = sim.time;
    assert!(sim.actors[hunter].hidden() && sim.miner_sees(miner, hunter));
    assert!(sim.chronicle.hides.iter().any(|h| h.slot == hunter && h.from < landed));
    run(&mut sim, 0.5);
    let sightings: Vec<_> = sim.chronicle.beats.iter().filter(|b| b.what == What::FirstSight)
        .map(|b| (b.time, b.a as usize, b.b as usize)).collect();
    assert_eq!(sightings, [(landed, hunter, miner)]);
    assert!(!sim.events.iter().any(|e| e.what == What::FirstSight));
}

#[test]
fn the_shaft_stays_clear_until_landing() {
    let (mut sim, _miner, hunter) = stage();
    let (x, z, _, _) = LIFT_DOORS[0];
    sim.actors[hunter].pos = v2(x, z + 1.0);
    sim.descend(60);
    sim.steer(hunter, Input { mz: 1.0, yaw: 0.0, ..Input::default() });
    while sim.descending() { sim.step(); }
    assert!(sim.actors[hunter].pos.z > z);
    run(&mut sim, 0.75);
    assert!(sim.actors[hunter].pos.z < z);
}

#[test]
fn last_call_reaches_both_sides_and_a_loaded_lift_still_needs_the_call() {
    let end = (WINCH_CUTOFF / DT).round() as u32;
    let warning = (LAST_CALL / DT).round() as u32;
    let seconds = |sim: &Sim, slot| {
        let mut view = Vec::new();
        mimic_core::snapshot::write(sim, slot, 0, &mut view);
        view[11]
    };
    for dark in [false, true] {
        let (mut sim, miner, hunter) = stage();
        load_lift(&mut sim, 0);
        if dark { sim.grid = 0.0; }
        sim.clock = 0.0;
        sim.tick = end;
        assert_eq!(seconds(&sim, miner), 0.0, "a staged film clock does not start last call");
        sim.shift_tick = end - warning - 1;
        assert_eq!(seconds(&sim, miner), 0.0);
        sim.step();
        assert_eq!(seconds(&sim, miner), LAST_CALL);
        assert_eq!(seconds(&sim, hunter), LAST_CALL);
        sim.shift_tick = end - 2;
        sim.step();
        assert!(sim.can_call() && seconds(&sim, miner) > 0.0);
        sim.step();
        assert_eq!(sim.outcome, Outcome::Dark);
        assert!(!sim.can_call() && sim.actors[miner].alive);
        assert_eq!(seconds(&sim, hunter), 0.0);
        sim.step();
        assert_eq!(sim.events.iter().filter(|e| e.what == What::Over).count(), 1);
    }
}

#[test]
fn a_call_completed_on_the_last_step_gets_a_full_trip() {
    let call_at = |tick| {
        let (mut sim, miner, _) = stage();
        load_lift(&mut sim, 0);
        let call = station(&sim, Station::Lift);
        sim.shift_tick = tick;
        common::drive_job(&mut sim, miner, call);
        assert_eq!(sim.lift, Lift::Called(LIFT_ETA));
        sim
    };
    // Time the same dial, then start it just early enough to finish on the bell.
    let end = (WINCH_CUTOFF / DT).round() as u32;
    let mut sim = call_at(end - call_at(0).shift_tick);
    assert_eq!(sim.shift_tick, end);
    run(&mut sim, LIFT_ETA + 0.2);
    assert!(matches!(sim.lift, Lift::Open(_)));
    sim.actors[0].pos = LIFT;
    run(&mut sim, LIFT_HOLD + 0.2);
    assert_eq!(sim.outcome, Outcome::Escaped);
}

#[test]
fn the_cart_waits_by_the_gate_and_rolls_aboard_when_it_opens() {
    let (mut sim, a, _) = stage();
    let inside = |sim: &Sim, p: V2| sim.solids(a).walls.iter().any(|w| w.push(p).0 < 0.0);
    assert!(inside(&sim, CART_WAITS) && !inside(&sim, CART_RIDES));
    assert!(CART_WAITS.z > LIFT.z + LIFT_HALF && Sim::aboard(CART_RIDES));
    sim.actors[a].ore = 3;
    let cart = station(&sim, Station::Cart);
    work_at(&mut sim, a, cart);
    assert_eq!((sim.actors[a].ore, sim.ore), (0, 3), "the whole pack in one go");
    sim.lift = Lift::Open(LIFT_HOLD);
    assert!(!inside(&sim, CART_WAITS) && inside(&sim, CART_RIDES));
}

#[test]
fn no_hunter_can_pass_for_a_cradle() {
    let (mut sim, miner, hunter) = stage();
    let other = sim.map.props.iter().position(|p| p.kind == CRATE).unwrap();
    for h in (1..SECTORS).map(|s| sim.map.cradles[s]).chain(sim.map.sockets.clone()) {
        for used in [false, true] {
            sim.map.props[h].used = used;
            assert_eq!(sim.offer(hunter, Focus::Prop(h)), None, "cradle {h}, empty {used}");
        }
    }
    assert_eq!(sim.offer(hunter, Focus::Prop(other)), Some(Job::Morph(other)));
    // So nobody need spend a scan on one either.
    let h = sim.map.cradles[1];
    let (at, front) = (sim.map.props[h].pos, sim.map.props[h].front(1.0));
    let a = &mut sim.actors[miner];
    (a.pos, a.yaw, a.pitch) = (front, (at - front).yaw(), -0.6);
    assert_eq!(sim.aim(miner, SCAN_RANGE), Focus::Prop(h));
    assert_eq!(sim.suspect(miner), None);
}

#[test]
fn a_hatchling_faces_a_shell_it_can_copy_even_beside_a_cradle() {
    for seed in [308854, 306 * 7919 + 13] {
        let mut sim = Sim::new(seed, 4, 3);
        for _ in 0..3 {
            let hunter = sim.join(Team::Mimic).unwrap();
            assert!(matches!(sim.offer(hunter, sim.actors[hunter].focus), Some(Job::Morph(_))), "{seed} slot {hunter}");
        }
    }
}

#[test]
fn the_first_step_of_the_ride_does_not_push_a_hunter_out_of_the_scenery() {
    let mut sim = Sim::shift(82 * 7919 + 13, 3, 2, Awake::PLAYED);
    let hunter = sim.join(Team::Mimic).unwrap();
    let start = sim.actors[hunter].pos;
    sim.step();
    assert_eq!(sim.actors[hunter].pos, start);
    assert!(sim.map.can_stand(start, HUNTER_RADIUS, &[]));
}

#[test]
fn a_late_join_can_hatch_even_when_the_first_draws_miss_the_open_floor() {
    let mut sim = Sim::new(256 * 7919 + 13, 8, 3);
    // Spread the players across the mine. On this deal they rule out every random start.
    let mut spots = Vec::new();
    for &p in &sim.nav.survey {
        if sim.map.can_stand(p, HUNTER_RADIUS, &[]) && spots.iter().all(|&q| p.dist(q) > HATCH_GAP) {
            spots.push(p);
        }
    }
    assert!(spots.len() > sim.actors.len());
    for (a, p) in sim.actors.iter_mut().zip(spots) {
        a.pos = p;
        a.human = true;
    }
    let last = sim.join(Team::Mimic).unwrap();
    let start = sim.actors[last].pos;
    assert!(sim.map.can_stand(start, HUNTER_RADIUS, &[]));
    assert!(sim.actors[..last].iter().all(|a| a.pos.dist(start) > HATCH_GAP));
}

#[test]
fn the_last_hunters_have_time_to_copy_and_fold_before_landing() {
    let mut sim = Sim::shift(166 * 7919 + 13, 6, 4, Awake::PLAYED);
    for i in 6..10 {
        assert_eq!(sim.join(Team::Mimic), Some(i));
    }
    let copy = (4.0 / DT).round() as u32;
    let retry = (0.5 / DT).round() as u32;
    while sim.descending() {
        for i in 6..10 {
            let a = &sim.actors[i];
            let buttons = if sim.tick == copy { btn::USE }
                else if !a.native && !a.setting && !a.hidden() && sim.tick.is_multiple_of(retry) { btn::SET }
                else { 0 };
            sim.steer(i, Input { buttons, yaw: a.yaw, pitch: a.pitch, ..Input::default() });
        }
        sim.step();
    }
    for a in &sim.actors[6..] { assert!(a.hidden(), "still changing at {:?}", a.pos); }
}

#[test]
fn bots_never_wear_a_cradle() {
    for seed in 0..4 {
        let mut sim = Sim::new(seed, 4, 3);
        for _ in 0..(150.0 / DT) as usize {
            sim.step();
            assert!(sim.actors.iter().all(|a| a.team == Team::Miner || a.native || a.kind != CRADLE), "seed {seed}");
        }
    }
}

#[test]
fn every_machine_starts_broken_and_helps_for_as_long_as_it_is_whole() {
    let (mut sim, a, m) = stage();
    let (mut idle, ..) = stage();
    for sim in [&mut sim, &mut idle] {
        sim.actors[m].pos = v2(48.0, 37.0);
        sim.actors[a].pos = LIFT;
        sim.dark.fill(true);
        sim.gas.pipes[BASE].tap = 0.0;
        assert!((1..SECTORS).all(|s| !sim.running(s)), "nobody has looked after them");
    }
    for s in 1..SECTORS {
        let at = sim.map.machine(s).unwrap();
        assert_eq!(sim.offer(a, Focus::Station(at)), None);
        (sim.actors[a].kit, sim.actors[a].parts) = (Kit::Wrench, true);
        assert_eq!(sim.offer(a, Focus::Station(at)), Some(Job::Repair(at)));
        (sim.actors[a].kit, sim.actors[a].parts) = (Kit::None, false);
        sim.testbed_works(at, false, 0.0);
        assert_eq!(sim.offer(a, Focus::Station(at)), None, "it starts by itself");
    }
    let kits = sim.shop.kits;
    for _ in 0..(LATHE_EVERY / DT) as usize + 5 { sim.step(); idle.step(); }
    assert_eq!(sim.shop.kits, kits + 1);
    for _ in 0..(PRESS_EVERY / DT) as usize { sim.step(); idle.step(); }
    assert_eq!((sim.ore, idle.ore), (1, 0));
    assert!(sim.stock() > 1.0 && idle.stock() == 0.0);
    assert_eq!(sim.clock, idle.clock, "no machine buys any time");
    assert!(sim.gas.pipes[EXCAVATION].tap > 0.9, "and the pump has filled the line");
    // The hopper runs out, and the rack fills up.
    run(&mut sim, PRESS_EVERY * PRESS_ORE as f32);
    assert_eq!((sim.ore, sim.shop.kits), (PRESS_ORE, KIT_RACK));
}

#[test]
fn the_lift_wants_its_cells_and_its_richium_and_nothing_else() {
    for miners in 1..=8 {
        let mut sim = Sim::new(9, miners, 1);
        let lit = LIT_BY_CREW[miners];
        let found = sim.to_find();
        assert_eq!(sim.cells_wanted(), if miners > 4 { 8 } else { 6 });
        assert_eq!(sim.cells_wanted() - sim.cells_in(), lit as i32 + found, "every lamp left burning is on a cell the lift wants, and nobody has seen the others");
        assert!(found == FOUND_BY_CREW[miners] as i32 && found > 0, "{miners} miners: nobody leaves without opening a lid");
        let line = sim.gas.line;
        assert_eq!((line[0], line[SECTORS - 1]), (EXCAVATION, BASE), "the pump is at one end and the tank at the other");
        for (k, &s) in line[..SECTORS - 1].iter().enumerate() {
            assert_eq!(!sim.dark[s], k >= SECTORS - 1 - lit, "{miners} miners: a cell in {s}");
            assert_eq!(sim.map.props[sim.map.cradles[s]].used, sim.dark[s]);
        }
        load_lift(&mut sim, 1);
        assert!(!sim.can_call(), "one socket is empty");
        load_lift(&mut sim, 0);
        sim.ore -= 1;
        assert!(!sim.can_call(), "one lump short");
        sim.ore += 1;
        assert!(sim.can_call() && (1..SECTORS).all(|s| !sim.running(s)), "with every machine still broken");
        sim.grid = 0.0;
        assert!(sim.can_call(), "a dead grid keeps nobody down here who has done the work");
    }
}

#[test]
fn the_benches_are_in_the_first_rooms_off_the_trunk() {
    for seed in 0..60 {
        let map = Map::new(&mut Rng::new(seed));
        let [kits, vise] = [Station::KitBench, Station::Bench].map(|w| &map.stations[map.station(w)]);
        assert!(kits.sector != vise.sector && (kits.pos.x < LIFT.x) != (vise.pos.x < LIFT.x), "seed {seed}: one on each side");
        for b in [kits, vise] {
            let side = |s: usize| map.stations[map.machine(s).unwrap()].pos.x < LIFT.x;
            let nearest = (PROCESSING..=QUARTERS).filter(|&s| side(s) == side(b.sector)).min_by(|&s, &t| map.mouths[s].z.total_cmp(&map.mouths[t].z)).unwrap();
            assert_eq!(b.sector, nearest, "seed {seed}: {:?}", b.what);
            assert!(b.pos.dist(map.mouths[b.sector]) < 22.0, "seed {seed}: {:?} is {} from the trunk", b.what, b.pos.dist(map.mouths[b.sector]));
        }
    }
}

#[test]
fn small_workings_hang_off_the_ends_of_the_branches_and_some_go_through() {
    let (mut dug, mut through, mut seams) = (0, 0, 0);
    for seed in 0..60 {
        let map = Map::new(&mut Rng::new(seed));
        for &(at, r) in &map.scrapes {
            assert!(map.sector_at(at) != EXCAVATION && map.sector_at(at) != BASE && map.rock_at(at) > 0.6, "seed {seed}");
            seams += map.veins.iter().any(|v| v.pos.dist(at) < r + 1.0) as i32;
        }
        dug += map.scrapes.len() as i32;
        through += !map.cross.is_empty() as i32;
    }
    assert!((120..360).contains(&dug), "{dug} in 60 mines");
    assert!(seams * 10 > dug * 6, "{seams} of {dug} have richium in them");
    assert!((25..60).contains(&through), "{through} of 60 mines have a way round the trunk");
}

#[test]
fn every_box_starts_shut_with_something_in_it_and_none_stands_in_the_shaft() {
    for seed in 0..20 {
        for crew in [1, 4, 8] {
            let sim = Sim::new(seed, crew, 1);
            for p in sim.map.props.iter().filter(|p| p.kind != CRADLE && KINDS[p.kind as usize].container) {
                assert!(!p.used && p.loot != Loot::Empty, "seed {seed}: an open or empty box at {:?}", p.pos);
                assert_ne!(sim.map.sector_at(p.pos), BASE, "seed {seed}: a box in the Shaft");
            }
            // A box that was changed into something plain keeps nothing of the box.
            for p in sim.map.props.iter().filter(|p| p.kind != CRADLE && !KINDS[p.kind as usize].container) {
                assert!(!p.used && p.loot == Loot::Empty, "seed {seed}: a {} with a lid at {:?}", p.kind, p.pos);
            }
        }
    }
}

#[test]
fn counting_what_stands_in_a_small_working_says_nothing_about_a_hunter() {
    let (mut boxes, mut bare_rock, mut all) = ([0; 4], 0, 0);
    for seed in 0..60 {
        let map = Map::new(&mut Rng::new(seed));
        for &(at, r) in &map.scrapes {
            let n = map.props.iter().filter(|p| p.kind != CRADLE && KINDS[p.kind as usize].container && p.pos.dist(at) < r + 0.7).count();
            boxes[n.min(3)] += 1;
            bare_rock += map.veins.iter().all(|v| v.pos.dist(at) >= r + 0.7) as i32;
            all += 1;
        }
    }
    // A hunter can make one of none, two of one and three of two, and each of those is common enough without one.
    for (n, &seen) in boxes[..3].iter().enumerate() { assert!(seen * 5 > all, "{seen} of {all} have {n}"); }
    assert!(boxes[3] * 12 > all && boxes[3] < boxes[2], "{} of {all} have three or more", boxes[3]);
    assert!(bare_rock * 7 > all && bare_rock * 2 < all, "{bare_rock} of {all} have no seam");
}

#[test]
fn a_hunter_opens_and_shuts_its_own_lid_and_folded_that_starts_the_wait_again() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 1.3);
    let fake = Focus::Prop(DISGUISED + hunter);
    run(&mut sim, STILL_AFTER + 1.0);
    assert!(sim.actors[hunter].still() && sim.actors[hunter].incubation == 1.0);
    // The bolt is half drawn when the box opens in their face.
    aim_and(&mut sim, miner, btn::USE);
    sim.step();
    assert_eq!(sim.actors[miner].job, Job::Search(DISGUISED + hunter));
    let from = sim.event_seq;
    press(&mut sim, hunter, btn::LAMP);
    sim.step();
    let a = &sim.actors[hunter];
    assert!(a.used && a.hidden() && !a.still() && a.sat < 0.1 && a.incubation < 0.1);
    assert!(sim.events.iter().any(|e| e.seq > from && e.what == What::SetDown), "it is heard, as sitting down is");
    assert_eq!((sim.actors[miner].job, sim.offer(miner, fake)), (Job::None, None), "nothing to search in an open box");
    // Holding the key works it once.
    run(&mut sim, 0.5);
    assert!(sim.actors[hunter].used);
    press(&mut sim, hunter, 0);
    sim.step();
    press(&mut sim, hunter, btn::LAMP);
    sim.step();
    assert!(!sim.actors[hunter].used && sim.actors[hunter].hidden());
    assert_eq!(sim.offer(miner, fake), Some(Job::Search(DISGUISED + hunter)));
    // On foot too, and never for a shape without a lid.
    (sim.actors[hunter].set, sim.actors[hunter].setting) = (0.0, false);
    for (kind, native, works) in [(CRATE, false, true), (LOCKER, false, true), (BARREL, false, false), (CRATE, true, false)] {
        (sim.actors[hunter].kind, sim.actors[hunter].native, sim.actors[hunter].used) = (kind, native, false);
        press(&mut sim, hunter, 0);
        sim.step();
        press(&mut sim, hunter, btn::LAMP);
        sim.step();
        assert_eq!(sim.actors[hunter].used, works, "kind {kind}, bare {native}");
    }
}

#[test]
fn the_dead_cannot_take_the_quota_with_them() {
    for miners in 1..=8 {
        let sim = Sim::new(5, miners, 1);
        let dug: i32 = sim.map.veins.iter().map(|v| v.left).sum();
        assert!(dug >= sim.quota * 2, "{miners} miners: {dug} in the rock for a quota of {}", sim.quota);
        assert_eq!(sim.quota % ORE_CAP, 0, "the lift wants whole armfuls");
    }
    // Whatever they had in their arms stays where they were caught.
    let (mut sim, miner, mimic) = stage();
    sim.actors[miner].ore = 3;
    sim.actors[mimic].pos = sim.actors[miner].pos + v2(0.0, 1.0);
    sim.grapple(mimic, miner, false);
    assert_eq!(sim.actors[miner].ore, 0);
    assert_eq!(sim.heaps.iter().map(|h| h.1).sum::<i32>(), 3);
    assert!(sim.heaps[0].0.dist(sim.actors[miner].pos) < 1.0);
}

#[test]
fn everything_in_the_mine_can_be_reached() {
    // In two layouts a whole plant was cut off. The local search fell back to
    // its input, which is close to the target but still unreachable.
    for seed in (0..60).chain([2725, 3458].map(|i| i * 7919 + 13)) {
        let map = Map::new(&mut Rng::new(seed));
        let nav = Nav::new(&map);
        let near = |p: V2, r: f32| {
            let stand = nav.nearest(p);
            nav.is_free(stand) && stand.dist(p) < r
        };
        assert_eq!(map.veins.len(), VEINS, "seed {seed}");
        for s in &map.stations {
            assert!(near(s.pos, 1.3), "seed {seed}: {:?} is walled in", s.what);
        }
        for v in &map.veins {
            assert!(near(v.pos, 1.3), "seed {seed}: a vein is walled in");
        }
        for p in map.props.iter().filter(|p| Sim::tempting(p)) {
            let front = p.pos + v2(p.yaw.sin(), p.yaw.cos()) * (KINDS[p.kind as usize].hz + 0.6);
            assert!(near(front, 0.8), "seed {seed}: a {} at {:?} is walled in", p.kind, p.pos);
        }
        assert_eq!(map.props.iter().filter(|p| p.loot == Loot::Core).count(), SECTORS - 1 + map.sockets.len(), "seed {seed}");
        for s in 0..SECTORS {
            let floor = (0..TX * TZ).filter(|&i| map.sector[i] as usize == s && nav.is_free(v2((i % TX) as f32 * TILE + 0.2, (i / TX) as f32 * TILE + 0.2))).count();
            assert!(floor > 200, "seed {seed}: sector {s} is cut off");
        }
    }
}

#[test]
fn crew_have_room_to_step_off_the_lift() {
    // A five-seat crew used to brush the console. A stack pinned the first
    // of four miners against the lift on the second seed.
    for (miners, seed) in [(5, 7), (4, 1_084_916), (8, 1_765_950)] {
        let sim = Sim::new(seed, miners, 3);
        for (slot, a) in sim.actors[..miners].iter().enumerate() {
            for step in 0..=8 {
                let pos = a.pos + V2::facing(a.yaw) * (CLEAR_RUN * step as f32 / 8.0);
                let clear = sim.map.resolve(pos, WALK_RADIUS, &sim.map.cage);
                assert!(pos.dist(clear) < 0.001, "seed {seed}, slot {slot}, step {step}");
            }
        }
    }
}

#[test]
fn a_seed_replays_the_same_positions_on_every_step() {
    let mut first = Sim::new(7, 4, 2);
    let mut second = Sim::new(7, 4, 2);
    let position = |a: &Actor| (a.pos.x.to_bits(), a.pos.z.to_bits());
    for _ in 0..(60.0 / DT) as usize {
        first.step();
        second.step();
        assert_eq!(first.actors.len(), second.actors.len());
        for (slot, (a, b)) in first.actors.iter().zip(&second.actors).enumerate() {
            assert_eq!(position(a), position(b), "tick {}, slot {slot}", first.tick);
        }
    }
}

#[test]
fn a_search_needs_distinct_pulls_and_can_be_abandoned() {
    let (mut sim, miner, hunter) = stage();
    let h = sim.map.props.iter().position(|p| p.kind == CRATE && !p.used).unwrap();
    let lid = &sim.map.props[h];
    let from = lid.pos + v2(lid.yaw.sin(), lid.yaw.cos()) * 1.1;
    let aim = Input { yaw: (lid.pos - from).yaw(), pitch: -0.74, ..Input::default() };
    sim.actors[miner].pos = from;
    sim.steer(miner, Input { buttons: btn::USE, ..aim });
    run(&mut sim, SEARCH + 0.5);
    assert_eq!(sim.actors[miner].job, Job::Search(h));
    let latch = sim.actors[miner].work;
    assert_eq!(latch.stop, 0);
    let pull = Input { buttons: btn::USE | btn::HAND, mx: (latch.track[1].x - latch.hand.x).signum(), ..aim };
    sim.steer(miner, Input { mz: 1.0, ..pull });
    run(&mut sim, 0.5);
    assert_eq!(sim.actors[miner].work.hand, latch.hand);
    sim.steer(miner, pull);
    run(&mut sim, 0.5);
    assert_eq!(sim.actors[miner].work.stop, 1);
    sim.steer(miner, aim);
    sim.step();
    assert_eq!(sim.actors[miner].job, Job::None);
    // It stays where it was left, for the one who left it.
    sim.steer(miner, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert_eq!(sim.actors[miner].work.stop, 1);
    assert_eq!(sim.actors[miner].work.track, latch.track);
    sim.snare(hunter, miner);
    assert_eq!(sim.actors[miner].job, Job::None);
    assert!(!sim.map.props[h].used);
}

#[test]
fn drawing_interrupts_search_and_held_fire_waits_for_the_spray() {
    let (mut sim, miner, _) = stage();
    let h = sim.map.props.iter().position(|p| p.kind == CRATE && !p.used).unwrap();
    let lid = &sim.map.props[h];
    let from = lid.pos + v2(lid.yaw.sin(), lid.yaw.cos()) * 1.1;
    let aim = Input { yaw: (lid.pos - from).yaw(), pitch: -0.74, ..Input::default() };
    sim.actors[miner].pos = from;
    assert_eq!(sim.actors[miner].tool, Tool::Spray);
    sim.steer(miner, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert_eq!(sim.actors[miner].job, Job::Search(h));
    assert_eq!(sim.actors[miner].tool, Tool::Hands);
    sim.steer(miner, Input { buttons: btn::USE | btn::FIRE, ..aim });
    run(&mut sim, SPRAY_TRIGGER + 0.2);
    assert!(sim.mists.is_empty());
    sim.steer(miner, Input { buttons: btn::USE | btn::DRAW | btn::FIRE, ..aim });
    sim.step();
    assert_eq!(sim.actors[miner].job, Job::Draw);
    let charges = sim.actors[miner].charges;
    run(&mut sim, DRAW_SPRAY - 3.0 * DT);
    assert_eq!(sim.actors[miner].tool, Tool::Hands);
    assert_eq!(sim.actors[miner].charges, charges);
    run(&mut sim, SPRAY_TRIGGER + 0.3);
    assert_eq!(sim.actors[miner].tool, Tool::Spray);
    assert_eq!(sim.actors[miner].charges, charges - 1);
    assert_eq!(sim.mists.len(), 1);
    run(&mut sim, 0.3);
    assert_eq!(sim.mists.len(), 1);
    assert_ne!(sim.actors[miner].job, Job::Search(h));
    sim.steer(miner, aim);
    sim.step();
    sim.steer(miner, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert_eq!(sim.actors[miner].job, Job::Search(h));
}

#[test]
fn cycling_hands_uses_the_normal_draw_and_never_costs_a_load() {
    let (mut sim, i, _) = stage();
    let cycle = |sim: &mut Sim| {
        press(sim, i, btn::CYCLE);
        sim.step();
        press(sim, i, 0);
        sim.step();
    };
    cycle(&mut sim);
    assert_eq!(sim.actors[i].tool, Tool::Pick);
    cycle(&mut sim);
    assert_eq!(sim.actors[i].tool, Tool::Scanner);
    let charges = sim.actors[i].charges;
    cycle(&mut sim);
    assert_eq!(sim.actors[i].job, Job::Draw);
    cycle(&mut sim);
    run(&mut sim, DRAW_SPRAY);
    assert_eq!(sim.actors[i].tool, Tool::Spray);
    assert_eq!(sim.actors[i].charges, charges);
    assert_eq!(sim.events.iter().filter(|e| e.what == What::Draw).count(), 1);
    sim.actors[i].tool = Tool::Hands;
    for (cells, ore, parts) in [(1, 0, false), (0, 2, false), (0, 0, true)] {
        let a = &mut sim.actors[i];
        (a.cells, a.ore, a.parts) = (cells, ore, parts);
        cycle(&mut sim);
        let a = &sim.actors[i];
        assert_eq!((a.cells, a.ore, a.parts, a.job, a.tool), (cells, ore, parts, Job::None, Tool::Hands));
    }
    assert!(sim.parts.is_empty() && sim.heaps.is_empty() && sim.cores.is_empty());
    press(&mut sim, i, btn::DRAW);
    sim.step();
    assert!(!sim.actors[i].parts && sim.parts.len() == 1 && sim.actors[i].job == Job::Draw);
    run(&mut sim, DRAW_SPRAY);
    (sim.actors[i].kit, sim.actors[i].cells, sim.actors[i].tool) = (Kit::Harness, 2, Tool::Hands);
    cycle(&mut sim);
    assert_eq!(sim.actors[i].job, Job::Draw);
    assert_eq!(sim.actors[i].cells, 2);
    run(&mut sim, DRAW_SPRAY);
    sim.actors[i].charges = 0;
    sim.actors[i].tool = Tool::Scanner;
    cycle(&mut sim);
    assert_eq!(sim.actors[i].tool, Tool::Pick);
}

#[test]
fn mining_leaves_the_pick_equipped_until_drawn() {
    let (mut sim, miner, _) = stage();
    let vein = &sim.map.veins[0];
    let from = vein.pos + v2(vein.yaw.sin(), vein.yaw.cos()) * 1.3;
    let aim = Input { yaw: (vein.pos - from).yaw(), pitch: -0.4, ..Input::default() };
    sim.actors[miner].pos = from;
    sim.steer(miner, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert_eq!(sim.actors[miner].tool, Tool::Pick);
    sim.steer(miner, aim);
    sim.step();
    assert_eq!(sim.actors[miner].tool, Tool::Pick);
    sim.steer(miner, Input { buttons: btn::FIRE, ..aim });
    run(&mut sim, SPRAY_TRIGGER + 0.2);
    assert!(sim.mists.is_empty());
}

#[test]
fn snaring_preserves_a_draw_but_grappling_cancels_it() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 1.6);
    sim.actors[miner].tool = Tool::Hands;
    aim_and(&mut sim, miner, btn::DRAW);
    sim.step();
    assert_eq!(sim.actors[miner].job, Job::Draw);
    sim.snare(hunter, miner);
    assert_eq!(sim.actors[miner].job, Job::Draw);
    sim.grapple(hunter, miner, false);
    assert_eq!(sim.actors[miner].job, Job::None);
}

#[test]
fn taking_a_loose_core_holsters_and_drawing_drops_it() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 4.0);
    let at = sim.actors[miner].pos + v2(0.0, -1.0);
    sim.cores.push(at);
    sim.steer(miner, Input { buttons: btn::USE, yaw: 0.0, pitch: -0.9, ..Input::default() });
    sim.step();
    assert!(sim.actors[miner].cells > 0);
    assert_eq!(sim.actors[miner].tool, Tool::Hands);
    aim_and(&mut sim, miner, 0);
    sim.step();
    aim_and(&mut sim, miner, btn::DRAW);
    sim.step();
    assert!(sim.actors[miner].cells == 0);
    assert_eq!(sim.cores.len(), 1);
    assert_eq!(sim.actors[miner].job, Job::Draw);
}

#[test]
fn two_miners_can_only_fill_the_last_socket_once() {
    let (mut sim, _, _) = stage();
    load_lift(&mut sim, 1);
    let last = *sim.map.sockets.last().unwrap();
    let at = sim.map.props[last].pos;
    for i in 0..2 {
        let from = at + v2(i as f32 * 0.7 - 0.35, 1.2);
        sim.actors[i].pos = from;
        sim.actors[i].cells = 1;
        sim.actors[i].tool = Tool::Hands;
        sim.steer(i, Input { buttons: btn::USE, yaw: (at - from).yaw(), pitch: -0.6, ..Input::default() });
    }
    run(&mut sim, 0.5);
    for i in 0..2 {
        assert_eq!(sim.actors[i].job, Job::Seat(last));
        assert!(sim.actors[i].cells > 0);
    }
    for _ in 0..240 {
        for i in 0..2 {
            let a = &sim.actors[i];
            if a.job == Job::None { continue; }
            let pull = (a.work.track[a.work.stop + 1] - a.work.hand).norm();
            sim.steer(i, Input { buttons: btn::USE | btn::HAND, mx: pull.x, mz: pull.z, ..a.input });
        }
        sim.step();
        if sim.can_call() { break; }
    }
    assert!(sim.can_call());
    assert_ne!(sim.actors[0].cells, sim.actors[1].cells);
    sim.step();
    assert!(sim.actors[..2].iter().all(|a| a.job == Job::None));
}

#[test]
fn mining_takes_real_strikes_and_stops_when_the_seam_runs_out() {
    let (mut sim, miner, _) = stage();
    let vein = &sim.map.veins[0];
    let from = vein.pos + v2(vein.yaw.sin(), vein.yaw.cos()) * 1.3;
    let aim = Input { buttons: btn::USE | btn::HAND, yaw: (vein.pos - from).yaw(), pitch: -0.4, ..Input::default() };
    sim.actors[miner].pos = from;
    sim.steer(miner, aim);
    run(&mut sim, MINE + 0.5);
    assert_eq!(sim.actors[miner].job, Job::Mine(0));
    assert!(sim.heaps.is_empty());
    let left = sim.map.veins[0].left;
    for _ in 0..240 {
        let work = &sim.actors[miner].work;
        let pull = (work.track[work.stop + 1] - work.hand).norm();
        sim.steer(miner, Input { mx: pull.x, mz: pull.z, ..aim });
        sim.step();
        if !sim.heaps.is_empty() {
            break;
        }
    }
    // The pick is still in their hands, so the lump is on the floor.
    assert_eq!((sim.actors[miner].ore, sim.heaps[0].1), (0, 1));
    assert!(sim.heaps[0].0.dist(sim.map.veins[0].pos) < 1.2);
    assert_eq!(sim.map.veins[0].left, left - 1);
    assert_eq!(sim.actors[miner].job, Job::Mine(0));
    assert_eq!(sim.actors[miner].work.stop, 0);
    sim.map.veins[0].left = 0;
    sim.step();
    assert_eq!(sim.actors[miner].job, Job::None);
    assert_eq!(sim.heaps.len(), 1);
}

/// Face something on the floor from arm's length and tap use.
fn tap_on(sim: &mut Sim, miner: usize, at: V2, from: V2) {
    sim.actors[miner].pos = from;
    let look = Input { yaw: (at - from).yaw(), pitch: (0.25 - EYE).atan2(at.dist(from)), ..Input::default() };
    sim.steer(miner, look);
    sim.step();
    sim.steer(miner, Input { buttons: btn::USE, ..look });
    sim.step();
    sim.steer(miner, look);
    sim.step();
}

#[test]
fn an_armful_of_richium_fills_both_arms() {
    let (mut sim, miner, _) = stage();
    let from = sim.actors[miner].pos;
    let at = from + v2(0.0, 1.1);
    sim.heaps = vec![(at, 3)];
    sim.cores = vec![from + v2(1.1, 0.0)];
    tap_on(&mut sim, miner, at, from);
    let a = &sim.actors[miner];
    assert_eq!((a.ore, a.tool, sim.heaps.len()), (3, Tool::Hands, 0));
    assert!(a.laden() && a.burdened());

    // No cell, lid, seam or tool with it.
    tap_on(&mut sim, miner, from + v2(1.1, 0.0), from);
    assert!(sim.actors[miner].cells == 0 && sim.cores.len() == 1);
    let shut = sim.map.props.iter().position(|p| !p.used && p.kind == CRATE).unwrap();
    assert_eq!(sim.offer(miner, Focus::Prop(shut)), None);
    assert_eq!(sim.offer(miner, Focus::Vein(0)), None);
    let peg = sim.map.station(Station::Wrench);
    assert_eq!(sim.offer(miner, Focus::Station(peg)), None);

    // Room for one more, and the rest stays where it is.
    sim.heaps = vec![(at, 2)];
    tap_on(&mut sim, miner, at, from);
    assert_eq!((sim.actors[miner].ore, sim.heaps[0].1), (ORE_CAP, 1));
    tap_on(&mut sim, miner, at, from);
    assert_eq!((sim.actors[miner].ore, sim.heaps[0].1), (ORE_CAP, 1));

    // Drawing spray drops it. It tops up the heap that is there, and what is over goes beside it.
    sim.actors[miner].charges = 1;
    sim.steer(miner, Input { buttons: btn::DRAW, yaw: (at - from).yaw(), ..Input::default() });
    sim.step();
    assert_eq!((sim.actors[miner].ore, sim.actors[miner].job), (0, Job::Draw));
    let mut lumps: Vec<i32> = sim.heaps.iter().map(|h| h.1).collect();
    lumps.sort();
    assert_eq!(lumps, [1, ORE_CAP], "no heap is more than one miner can lift");
    assert!(sim.heaps[0].0.dist(sim.heaps[1].0) > HEAP_GAP * 0.8);
}

#[test]
fn looking_down_at_the_lumps_means_the_lumps() {
    let (mut sim, miner, _) = stage();
    for (j, vein) in sim.map.veins.clone().into_iter().enumerate() {
        let front = v2(vein.yaw.sin(), vein.yaw.cos());
        let heap = vein.pos + front * SEAM_FOOT;
        sim.heaps = vec![(heap, 2)];
        // Straight on, and from either side.
        for side in [-0.7, 0.0, 0.7] {
            let from = vein.pos + front * 1.5 + front.perp() * side;
            sim.actors[miner].pos = from;
            for (at, y, want) in [(heap, 0.25, Focus::Heap(0)), (vein.pos, 1.0, Focus::Vein(j))] {
                sim.actors[miner].yaw = (at - from).yaw();
                sim.actors[miner].pitch = (y - EYE).atan2(at.dist(from));
                assert_eq!(sim.aim(miner, REACH), want, "seam {j} from {side}");
            }
        }
    }
}

fn pull_latch(sim: &mut Sim, miner: usize) {
    let a = &sim.actors[miner];
    assert!(matches!(a.job, Job::Search(_) | Job::Seat(_)));
    let pull = (a.work.track[a.work.stop + 1] - a.work.hand).norm();
    sim.steer(miner, Input { buttons: btn::USE | btn::HAND, yaw: a.yaw, pitch: a.pitch, mx: pull.x, mz: pull.z, ..Input::default() });
    sim.step();
}

fn approach_last_pull(sim: &mut Sim, miner: usize) {
    for _ in 0..900 {
        let work = &sim.actors[miner].work;
        if work.stop + 1 == work.last { return; }
        pull_latch(sim, miner);
    }
    panic!("latch did not reach its last pull");
}

/// Pull each remaining section of the current bolt until the job ends.
fn finish_latch(sim: &mut Sim, miner: usize) {
    for _ in 0..900 {
        if sim.actors[miner].job == Job::None { return; }
        pull_latch(sim, miner);
    }
    panic!("latch did not finish");
}

#[test]
fn a_false_lid_waits_for_the_last_pull_and_can_be_abandoned() {
    for kind in [CRATE, LOCKER] {
        let (mut sim, miner, hunter) = stage();
        face_off(&mut sim, miner, hunter, 1.3);
        sim.actors[hunter].kind = kind;
        aim_and(&mut sim, miner, btn::USE);
        sim.step();
        assert_eq!(sim.actors[miner].job, Job::Search(DISGUISED + hunter));
        assert_eq!(sim.actors[miner].tool, Tool::Hands);
        let latch = sim.actors[miner].work;
        assert_eq!(latch.stop, 0);
        assert!(sim.actors[miner].free());
        run(&mut sim, SEARCH + 0.5);
        assert_eq!(sim.actors[miner].work.stop, 0, "holding use cannot pull the bolt");
        approach_last_pull(&mut sim, miner);
        assert!(sim.actors[miner].free());
        let mut snapshot = vec![];
        for slot in 0..sim.actors.len() {
            mimic_core::snapshot::write(&sim, slot, 0, &mut snapshot);
            let progress = snapshot[mimic_core::snapshot::FIXED_FIELDS - CONTEST - FATE - 4];
            if slot == hunter {
                assert!(progress > 0.0 && progress < 1.0);
            } else {
                assert_eq!(progress, -1.0);
            }
        }
        aim_and(&mut sim, miner, 0);
        sim.step();
        assert_eq!(sim.actors[miner].job, Job::None);
        assert!(sim.actors[miner].free() && sim.actors[hunter].hidden());
        aim_and(&mut sim, miner, btn::USE);
        sim.step();
        assert_eq!(sim.actors[miner].work.track, latch.track);
        finish_latch(&mut sim, miner);
        assert_eq!(sim.actors[miner].held, Held::Grappled(hunter));
        assert!(sim.actors[miner].cells == 0);
        assert_eq!(sim.actors[miner].boost, 0.0);
        assert!(!sim.events.iter().any(|e| e.what == What::Loot));
        run(&mut sim, tuning_eat() + 0.5);
        assert!(!sim.actors[miner].alive);
    }
}

#[test]
fn a_false_lid_aborts_when_the_hunter_rises_or_is_sprayed() {
    for sprayed in [false, true] {
        let (mut sim, miner, hunter) = stage();
        face_off(&mut sim, miner, hunter, 1.3);
        aim_and(&mut sim, miner, btn::USE);
        sim.step();
        assert_eq!(sim.actors[miner].job, Job::Search(DISGUISED + hunter));
        approach_last_pull(&mut sim, miner);
        if sprayed { sim.repel(hunter, miner); } else { press(&mut sim, hunter, btn::SET); }
        sim.step();
        assert_eq!(sim.actors[miner].job, Job::None);
        assert!(sim.actors[miner].free());
    }
}

#[test]
fn a_set_hunter_springs_only_at_an_unguarded_back() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 1.6);
    assert_eq!(sim.prey(hunter), None);
    press(&mut sim, hunter, btn::FIRE);
    sim.step();
    assert_eq!(sim.actors[hunter].job, Job::None);
    let yaw = std::f32::consts::PI;
    sim.steer(miner, Input { yaw, ..Input::default() });
    sim.step();
    assert_eq!(sim.prey(hunter), Some(miner));
    press(&mut sim, hunter, 0);
    sim.step();
    let (mut normal_rise, normal_miner, normal_hunter) = stage();
    face_off(&mut normal_rise, normal_miner, normal_hunter, 1.6);
    press(&mut normal_rise, normal_hunter, btn::SET);
    normal_rise.step();
    press(&mut sim, hunter, btn::FIRE);
    sim.step();
    assert!(matches!(sim.actors[hunter].job, Job::Spring { victim, .. } if victim == miner));
    assert!((sim.actors[hunter].set - normal_rise.actors[normal_hunter].set).abs() < 0.001);
    assert!(sim.actors[miner].free());
    let mut last = sim.actors[hunter].set;
    for _ in 0..300 {
        sim.step();
        let set = sim.actors[hunter].set;
        assert!(set <= last);
        if sim.actors[miner].held == Held::Snared(hunter) {
            assert_eq!(set, 0.0);
            return;
        }
        assert!(sim.actors[miner].free());
        last = set;
    }
    panic!("spring did not finish");
}

#[test]
fn a_spring_commits_to_one_back_and_one_direction() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 2.1);
    let start = sim.actors[hunter].pos;
    let away = Input { yaw: std::f32::consts::PI, ..Input::default() };
    sim.steer(miner, away);
    sim.step();
    press(&mut sim, hunter, btn::FIRE);
    sim.step();
    assert!(matches!(sim.actors[hunter].job, Job::Spring { victim, .. } if victim == miner));
    // The intended victim turns and a different back becomes available.
    aim_and(&mut sim, miner, 0);
    sim.actors[1].pos = start + v2(0.8, 1.5);
    sim.steer(1, away);
    sim.steer(hunter, Input { mx: 1.0, mz: -1.0, buttons: btn::SET, ..Input::default() });
    for _ in 0..180 {
        sim.step();
        assert!(sim.actors[miner].free() && sim.actors[1].free());
        if sim.actors[hunter].job == Job::None {
            let at = sim.actors[hunter].pos;
            assert!(at.dist(start + v2(0.0, SPRING_STEP)) < 0.001);
            assert!(sim.actors[hunter].cooldown > 0.0);
            return;
        }
    }
    panic!("spring did not finish");
}

#[test]
fn a_miner_can_turn_to_block_a_spring_and_partial_fold_cannot_fire() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 1.6);
    let yaw = std::f32::consts::PI;
    sim.steer(miner, Input { yaw, ..Input::default() });
    sim.step();
    press(&mut sim, hunter, btn::FIRE);
    sim.step();
    assert!(matches!(sim.actors[hunter].job, Job::Spring { victim, .. } if victim == miner));
    aim_and(&mut sim, miner, 0);
    run(&mut sim, 3.0);
    assert!(sim.actors[miner].free());
    sim.actors[hunter].set = 0.5;
    sim.actors[hunter].setting = false;
    sim.steer(miner, Input { yaw, ..Input::default() });
    press(&mut sim, hunter, 0);
    sim.step();
    press(&mut sim, hunter, btn::FIRE);
    sim.step();
    assert!(sim.actors[miner].free());
    assert_eq!(sim.actors[hunter].grip, Grip::Open);
}

/// The longest a meal can take, with every light in the mine on it.
fn tuning_eat() -> f32 {
    ACTS[0].eat * (1.0 + LIGHT_GRIP)
}

#[test]
fn face_a_hunter_to_stop_a_rush_but_keep_watching() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 1.6);
    sim.actors[a].lamp = true;
    assert!(!sim.guarding(a), "a settled disguise must not give a hint");
    assert_eq!(sim.prey(m), None);

    let yaw = std::f32::consts::PI;
    sim.actors[m].set = 0.0;
    sim.actors[m].setting = false;
    sim.steer(m, Input { yaw, mz: 1.0, buttons: btn::SET | btn::FIRE, ..Input::default() });
    run(&mut sim, 2.0);
    assert!(sim.actors[a].free() && sim.guarding(a));
    assert!(sim.contact(m).guarded && !sim.actors[m].setting);
    assert!(sim.actors[m].pos.z < sim.actors[a].pos.z - MINER_RADIUS);
    assert_eq!(sim.prey(m), None);

    sim.steer(m, Input { yaw, ..Input::default() });
    sim.steer(a, Input { yaw, ..Input::default() });
    sim.step();
    assert_eq!(sim.prey(m), Some(a));
    press(&mut sim, m, btn::FIRE);
    sim.step();
    assert_eq!(sim.actors[a].held, Held::Snared(m));
}

#[test]
fn a_watcher_does_not_protect_another_miners_back() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 1.2);
    sim.actors[m].set = 0.0;
    sim.actors[m].setting = false;
    sim.actors[m].yaw = std::f32::consts::PI;
    sim.actors[1].pos = sim.actors[m].pos + v2(0.6, 1.8);
    sim.actors[1].yaw = std::f32::consts::PI;
    let contact = sim.contact(m);
    assert!(contact.guarded);
    assert_eq!(contact.prey, Some(1));
}

/// Put a hunter just outside a panel, behind the only miner in reach.
fn either_side_of_panel(outward: V2) -> (Sim, usize, usize) {
    let (mut sim, miner, hunter) = stage();
    for other in &mut sim.actors[1..hunter] {
        other.pos = LIFT + v2(8.0, 9.0);
    }
    sim.actors[miner].pos = LIFT + outward * (LIFT_HALF - 0.8);
    sim.actors[hunter].pos = LIFT + outward * (LIFT_HALF + 0.8);
    let inward = (outward * -1.0).yaw();
    sim.actors[miner].yaw = inward;
    sim.actors[hunter].yaw = inward;
    sim.actors[hunter].native = false;
    sim.actors[hunter].kind = CRATE;
    (sim, miner, hunter)
}

#[test]
fn cage_mesh_blocks_grabs_guarding_and_reaching_into_a_disguise() {
    let west = v2(-1.0, 0.0);
    let (mut sim, miner, hunter) = either_side_of_panel(west);
    sim.lift = Lift::Open(LIFT_HOLD);
    assert_eq!(sim.prey(hunter), None);
    sim.actors[miner].yaw = west.yaw();
    sim.actors[miner].lamp = true;
    assert!(sim.miner_sees(miner, hunter));
    assert!(!sim.contact(hunter).guarded);
    assert!(!sim.guarding(miner));
    sim.actors[hunter].set = 1.0;
    assert_eq!(sim.prey(hunter), None);
    assert_eq!(sim.offer(miner, Focus::Prop(DISGUISED + hunter)), None);
}

#[test]
fn cage_gate_allows_a_snare_until_the_miner_rounds_the_post() {
    let (mut sim, miner, hunter) = either_side_of_panel(v2(0.0, 1.0));
    assert_eq!(sim.prey(hunter), None);
    sim.lift = Lift::Open(LIFT_HOLD);
    assert_eq!(sim.prey(hunter), Some(miner));
    sim.snare(hunter, miner);
    run(&mut sim, 0.1);
    assert_eq!(sim.actors[miner].held, Held::Snared(hunter));

    sim.actors[miner].pos = LIFT + v2(-1.8, 1.4);
    sim.actors[hunter].pos = LIFT + v2(-2.9, 2.8);
    run(&mut sim, 0.1);
    assert_eq!(sim.actors[miner].held, Held::No);
    assert_eq!(sim.actors[miner].breakaway(sim.tick), 0.0);
}

#[test]
fn a_snared_miner_can_spray_free_but_a_grappled_one_cannot() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 1.6);
    sim.snare(m, a);
    aim_and(&mut sim, a, btn::FIRE);
    run(&mut sim, 0.3);
    assert_eq!(sim.actors[a].held, Held::No);
    assert!(sim.actors[m].repelled > 0.0 && sim.actors[m].tag > 0.0);

    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 1.6);
    sim.grapple(m, a, false);
    aim_and(&mut sim, a, btn::FIRE);
    run(&mut sim, 2.0);
    assert_eq!(sim.actors[a].held, Held::Grappled(m));
}

#[test]
fn the_jet_must_leave_the_can_before_the_grip_closes() {
    for (len, jets) in [(SPRAY_TRIGGER - DT, 0), (SPRAY_TRIGGER, 1)] {
        let (mut sim, miner, mimic) = stage();
        face_off(&mut sim, miner, mimic, 1.6);
        sim.snare(mimic, miner);
        sim.actors[mimic].grip = Grip::Snare { victim: miner, t: 0.0, len };
        sim.actors[miner].charges = 1;
        press(&mut sim, miner, btn::FIRE);
        sim.step();
        assert_eq!(sim.actors[miner].job, Job::Spray);
        assert_eq!(sim.actors[miner].charges, 1);
        assert!(!sim.events.iter().any(|e| e.what == What::Spray));

        run(&mut sim, SPRAY_CAST);
        assert_eq!(sim.mists.len(), jets);
        assert_eq!(sim.events.iter().filter(|e| e.what == What::Spray).count(), jets);
        assert_eq!(sim.actors[miner].charges, 1 - jets as i32);
        assert_eq!(sim.actors[miner].held, if jets == 0 { Held::Grappled(mimic) } else { Held::No });
    }
}

#[test]
fn a_rescuer_meets_the_hunters_shoulder_until_the_jet_lands() {
    let (mut sim, victim, hunter) = stage();
    face_off(&mut sim, victim, hunter, 1.6);
    let at = sim.actors[hunter].pos;
    sim.actors[1].pos = at + v2(0.0, 1.6);
    sim.snare(hunter, victim);
    let rush = Input { mz: 1.0, buttons: btn::SPRINT, ..Input::default() };
    sim.steer(1, rush);
    run(&mut sim, 0.5);
    assert!((sim.actors[1].pos.dist(at) - BRACE_GAP).abs() < 0.001);
    sim.grapple(hunter, victim, false);
    run(&mut sim, 0.3);
    assert!((sim.actors[1].pos.dist(at) - BRACE_GAP).abs() < 0.001);
    // Turn to cover the room. The hunter touching your shoulder still takes the splash.
    sim.steer(1, Input { yaw: std::f32::consts::PI, mz: -1.0, buttons: btn::FIRE, ..rush });
    run(&mut sim, 0.6);
    assert!(sim.actors[victim].free());
    assert!(sim.actors[1].pos.z < at.z, "the path opens on release");
}

#[test]
fn a_new_grip_leaves_a_close_bystander_room_to_back_out() {
    let (mut sim, victim, hunter) = stage();
    face_off(&mut sim, victim, hunter, 1.6);
    let at = sim.actors[hunter].pos;
    let shoulder = at + v2(0.0, BRACE_GAP * 0.7);
    sim.actors[1].pos = shoulder;
    sim.grapple(hunter, victim, false);
    sim.steer(1, Input { mz: 1.0, ..Input::default() });
    run(&mut sim, 0.15);
    assert!(sim.actors[1].pos.dist(shoulder) < 0.001);
    sim.steer(1, Input { mz: -1.0, ..Input::default() });
    run(&mut sim, 0.4);
    assert!(sim.actors[1].pos.dist(at) > BRACE_GAP);
}

#[test]
fn the_rescue_prompt_measures_the_hunter_in_the_spray_cone() {
    use mimic_core::snapshot::{FIXED_FIELDS, write};

    let (mut sim, victim, hunter) = stage();
    face_off(&mut sim, victim, hunter, 1.4);
    sim.grapple(hunter, victim, false);
    let can_free = |sim: &Sim, viewer| {
        let mut row = vec![];
        write(sim, viewer, sim.event_seq, &mut row);
        (row[FIXED_FIELDS + victim * 30 + 11] as u32) & (1 << 23) != 0
    };
    let pos = sim.actors[hunter].pos;
    sim.actors[1].yaw = 0.0;
    sim.actors[1].pos = pos + v2(0.0, SPRAY_RANGE + 0.5);
    assert!(!can_free(&sim, 1), "only the victim is in reach");
    sim.actors[1].pos = pos + v2(0.0, 2.6);
    assert!(can_free(&sim, 1));
    assert!(!can_free(&sim, victim));
    assert!(!can_free(&sim, hunter));
    sim.actors[1].yaw = std::f32::consts::PI;
    assert!(!can_free(&sim, 1));
}

#[test]
fn a_teammate_can_spray_a_victim_free() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 1.4);
    sim.grapple(m, a, false);
    let at = sim.actors[m].pos;
    sim.actors[1].pos = at + v2(0.0, 2.6);
    sim.steer(1, Input { buttons: btn::FIRE, ..Input::default() });
    run(&mut sim, 0.3);
    assert_eq!(sim.actors[a].held, Held::No);
    assert_eq!(sim.actors[1].stats[2], 1.0);
    assert!(!sim.events.iter().any(|e| e.what == What::Misted), "direct hit counts once");
}

/// Two planted crates with a miner halfway between them. The other miner is at the lift.
fn pincer() -> Sim {
    let mut sim = Sim::new(42, 2, 2);
    for a in &mut sim.actors {
        a.human = true;
    }
    face_off(&mut sim, 0, 2, 3.0);
    let far = sim.actors[0].pos;
    sim.actors[0].pos.z -= 1.5;
    let other = &mut sim.actors[3];
    other.pos = far;
    other.native = false;
    other.set = 1.0;
    other.setting = true;
    other.kind = CRATE;
    other.light = 0.0;
    sim
}

/// Put a second disguise between a hunter and its prey.
fn across_disguise(kind: u8) -> Sim {
    let mut sim = pincer();
    let midway = sim.actors[2].pos + v2(0.0, 1.1);
    sim.actors[0].pos = midway + v2(0.0, 1.1);
    sim.actors[3].kind = kind;
    sim.actors[3].pos = midway;
    sim.actors[3].body = 0.0;
    sim
}

#[test]
fn rounding_a_locker_cuts_a_snare_even_if_another_hunter_is_wearing_it() {
    let mut sim = across_disguise(LOCKER);
    sim.actors[0].yaw = std::f32::consts::PI;
    sim.actors[3].pos.x += 0.35;
    assert_eq!(sim.prey(2), None);
    sim.actors[0].pos.x -= 0.5;
    assert_eq!(sim.prey(2), Some(0));
    sim.snare(2, 0);
    sim.step();
    assert_eq!(sim.actors[0].held, Held::Snared(2));
    sim.steer(0, Input { mx: 1.0, ..Input::default() });
    run(&mut sim, 0.6);
    assert!(sim.actors[3].hidden());
    assert_eq!(sim.actors[0].held, Held::No);
    assert_eq!(sim.actors[0].breakaway(sim.tick), 0.0);
}

#[test]
fn a_second_hunter_cannot_set_over_a_pinned_miner() {
    let mut sim = pincer();
    sim.grapple(2, 0, false);
    let miner = sim.actors[0].pos;
    let other = &mut sim.actors[3];
    other.pos = miner + v2(0.0, 0.64);
    other.body = 0.0;
    other.set = 0.0;
    other.setting = false;
    assert!(!sim.contact(3).guarded && sim.fold_site(3).is_none());
    let mut snapshot = vec![];
    for slot in 0..4 {
        mimic_core::snapshot::write(&sim, slot, 0, &mut snapshot);
        let flags = snapshot[mimic_core::snapshot::FIXED_FIELDS - CONTEST - FATE - 5] as u32;
        assert_eq!(flags & 32 != 0, slot == 3);
    }
    press(&mut sim, 3, btn::SET);
    sim.step();
    assert!(!sim.actors[3].setting);
    assert_eq!(sim.actors[0].held, Held::Grappled(2));
    assert!(sim.actors[0].pos.dist(miner) <= HAUL_SPEED * DT + 1e-4);
    press(&mut sim, 3, 0);
    run(&mut sim, 0.5);
    // The first hunter has now hauled the miner clear of the same spot.
    assert!(sim.fold_site(3).is_some());
    press(&mut sim, 3, btn::SET);
    run(&mut sim, 2.0);
    assert!(sim.actors[3].hidden());
}

#[test]
fn a_hunter_on_foot_can_interrupt_a_teammates_fold() {
    let mut sim = pincer();
    sim.actors[0].pos = sim.actors[1].pos;
    for hunter in &mut sim.actors[2..] {
        hunter.set = 0.0;
        hunter.setting = false;
        hunter.body = 0.0;
    }
    let landing = sim.fold_site(3).expect("clear floor");
    sim.actors[2].pos = landing - v2(0.0, 1.2);
    press(&mut sim, 3, btn::SET);
    sim.step();
    assert!(sim.actors[3].setting);

    // Back into the spot while the other hunter is folding.
    sim.steer(2, Input { mz: -1.0, ..Input::default() });
    run(&mut sim, 0.2);
    assert!(sim.fold_site(3).is_none());
    assert!(!sim.actors[3].setting);
    press(&mut sim, 2, 0);
    sim.actors[2].vel = V2::default();
    let teammate = sim.actors[2].pos;
    press(&mut sim, 3, 0);
    sim.step();
    press(&mut sim, 3, btn::SET);
    run(&mut sim, 1.0);
    assert_eq!(sim.actors[2].pos, teammate);
    assert!(!sim.actors[3].setting);

    sim.steer(2, Input { mz: 1.0, ..Input::default() });
    press(&mut sim, 3, 0);
    run(&mut sim, 0.4);
    press(&mut sim, 3, btn::SET);
    run(&mut sim, 2.0);
    assert!(sim.actors[3].hidden());
}

#[test]
fn a_disguise_cannot_bury_a_dropped_cell() {
    let mut sim = pincer();
    let hunter = 3;
    sim.actors[0].pos = sim.actors[1].pos;
    sim.actors[hunter].set = 0.0;
    sim.actors[hunter].setting = false;
    let spot = sim.fold_site(hunter).expect("clear floor");
    sim.cores.push(spot);
    assert!(sim.fold_site(hunter).is_none());
    sim.cores.clear();
    assert_eq!(sim.fold_site(hunter), Some(spot));
}

#[test]
fn tucking_in_beside_a_disguise_never_moves_it() {
    let mut sim = pincer();
    sim.actors[0].pos = sim.actors[1].pos;
    let start = sim.actors[2].pos;
    sim.actors[2].body = 0.0;
    let other = &mut sim.actors[3];
    other.pos = start + v2(0.0, 0.85);
    other.body = 0.0;
    other.set = 0.0;
    other.setting = false;
    let from = other.pos;
    let to = sim.fold_site(3).expect("space along the crate");
    assert!(to.z > from.z && to.dist(from) <= SET_SHIFT);
    press(&mut sim, 3, btn::SET);
    sim.step();
    assert!(sim.actors[3].pos.z > from.z && sim.actors[3].pos.z < to.z);
    run(&mut sim, 2.0);
    assert!(sim.actors[3].hidden());
    assert_eq!(sim.actors[2].pos, start);
    assert!(sim.actors[3].pos.dist(to) < 0.001);
    let settled = sim.actors[3].pos;
    run(&mut sim, 1.0);
    assert_eq!(sim.actors[3].pos, settled);

    // A crate jammed between two opposing faces can end a pass in
    // exactly the same place, even when it still intersects the first.
    let shell = sim.actors[3].disguise().solid();
    let mut wall = shell;
    wall.c.z = shell.c.z + 0.98;
    assert!(sim.map.fit_shell(shell, &[sim.actors[2].disguise().solid(), wall], SET_SHIFT).is_none());
}

#[test]
fn arms_reach_over_a_cart_but_the_pinned_miner_stops_at_its_near_face() {
    let mut sim = across_disguise(CART);
    let cart = sim.actors[3].disguise().solid();
    sim.actors[0].yaw = std::f32::consts::PI;
    assert_eq!(sim.prey(2), Some(0));
    sim.grapple(2, 0, false);
    for _ in 0..90 {
        sim.step();
        assert_eq!(sim.actors[0].held, Held::Grappled(2));
        assert!(sim.actors[0].pos.z >= cart.c.z + cart.hz + WALK_RADIUS - 0.001);
    }
    assert!((cart.push(sim.actors[0].pos).0 - WALK_RADIUS).abs() < 0.001);
}

#[test]
fn a_spray_breaks_the_pincer_for_one_step_but_the_rescuer_is_fair_game() {
    let mut sim = pincer();
    sim.snare(2, 0);
    aim_and(&mut sim, 0, btn::FIRE);
    for _ in 1..(SPRAY_TRIGGER / DT).ceil() as u32 {
        sim.step();
    }
    assert_eq!(sim.actors[0].held, Held::Snared(2));
    press(&mut sim, 3, btn::FIRE);
    sim.step();
    assert!(sim.actors[0].free(), "the second hunter fired on the release tick");
    assert_eq!(sim.actors[0].job, Job::Spray, "the can still needs to reset");
    assert!(sim.actors[2].seized() && sim.actors[3].hidden());
    let mut snapshot = vec![];
    for slot in 0..4 {
        mimic_core::snapshot::write(&sim, slot, 0, &mut snapshot);
        let wait = snapshot[mimic_core::snapshot::FIXED_FIELDS - CONTEST - 2 - FATE];
        assert_eq!(wait > 0.0, slot == 0 || slot == 3);
    }
    let lift = sim.actors[1].pos;
    sim.actors[1].pos = sim.actors[0].pos + v2(0.0, 0.5);
    sim.actors[1].yaw = 0.0;
    assert_eq!(sim.prey(3), Some(1));
    sim.actors[1].pos = lift;
    press(&mut sim, 3, 0);
    for _ in 1..(BREAKAWAY / DT).round() as u32 {
        sim.step();
        assert_eq!(sim.prey(3), None);
    }
    sim.step();
    assert_eq!(sim.prey(3), Some(0));
    sim.snare(3, 0);
    assert_eq!(sim.actors[0].held, Held::Snared(3));
}

#[test]
fn aiming_at_the_second_hunter_can_clear_both_with_one_charge() {
    let mut sim = pincer();
    sim.snare(2, 0);
    let charges = sim.actors[0].charges;
    sim.steer(0, Input { yaw: std::f32::consts::PI, buttons: btn::FIRE, ..Input::default() });
    run(&mut sim, SPRAY_CAST);
    assert!(sim.actors[0].free());
    assert_eq!(sim.actors[0].charges, charges - 1);
    assert!(sim.actors[2].seized() && sim.actors[3].seized());
}

#[test]
fn a_teammate_rescuing_you_during_the_trigger_pull_cannot_cancel_your_jet() {
    let mut sim = pincer();
    sim.snare(2, 0);
    sim.steer(0, Input { yaw: std::f32::consts::PI, buttons: btn::FIRE, ..Input::default() });
    sim.step();
    assert!(!sim.actors[3].seized());
    sim.repel(2, 1);
    run(&mut sim, SPRAY_TRIGGER + DT);
    assert!(sim.actors[3].seized());
}

#[test]
fn only_a_fresh_reach_can_open_a_trap_after_mist_breaks_a_grapple() {
    let mut sim = pincer();
    sim.grapple(3, 0, false);
    aim_and(&mut sim, 0, btn::USE);
    sim.mists.push(Mist { pos: sim.actors[3].pos, by: 1, age: 0.0 });
    sim.step();
    assert!(sim.actors[0].breakaway(sim.tick) > 0.0);
    sim.step();
    assert!(sim.actors[0].free());
    aim_and(&mut sim, 0, 0);
    sim.step();
    aim_and(&mut sim, 0, btn::USE);
    sim.step();
    assert_eq!(sim.actors[0].job, Job::Search(DISGUISED + 2));
    finish_latch(&mut sim, 0);
    assert_eq!(sim.actors[0].held, Held::Grappled(2));
}

#[test]
fn mist_coats_on_entry_and_again_after_leaving() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 4.0);
    aim_and(&mut sim, a, btn::FIRE);
    run(&mut sim, 0.15);
    assert_eq!(sim.mists.len(), 1);
    let cloud = sim.mists[0].pos;
    let initial = sim.mists[0].radius();
    assert!(sim.actors[m].hidden());
    aim_and(&mut sim, a, 0);

    sim.actors[m].pos = cloud;
    sim.step();
    assert!(sim.actors[m].in_mist);
    assert!(sim.actors[m].tag > 0.0 && sim.actors[m].repelled > 0.0);
    assert!(sim.actors[m].ringing > 0.0);
    assert!(!sim.actors[m].setting);
    let count = sim.events.iter().filter(|e| matches!(e.what, What::Misted)).count();
    assert_eq!(count, 1);
    run(&mut sim, 0.3);
    assert!(sim.mists[0].radius() > initial);
    assert_eq!(sim.events.iter().filter(|e| matches!(e.what, What::Misted)).count(), count);

    // Brushing the edge with the centre of the body is still one crossing.
    sim.actors[m].pos = cloud - v2(0.0, sim.mists[0].radius() + MIST_CLEAR * 0.5);
    sim.step();
    assert!(sim.actors[m].in_mist);
    sim.actors[m].pos = cloud;
    sim.step();
    assert_eq!(sim.events.iter().filter(|e| e.what == What::Misted).count(), count);

    sim.actors[m].pos = cloud + v2(4.0, 0.0);
    sim.step();
    assert!(!sim.actors[m].in_mist);
    sim.actors[m].pos = cloud;
    let remaining = sim.actors[m].repelled;
    sim.step();
    assert!(sim.actors[m].repelled > remaining);
    assert_eq!(sim.events.iter().filter(|e| matches!(e.what, What::Misted)).count(), count + 1);

    sim.actors[m].pos = cloud + v2(4.0, 0.0);
    run(&mut sim, MIST_LIFE + 0.5);
    assert!(sim.mists.is_empty());
    sim.actors[m].pos = cloud;
    sim.step();
    assert!(!sim.actors[m].in_mist);
}

#[test]
fn rock_stops_a_cloud_from_breaking_a_hold() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 1.4);
    sim.grapple(hunter, miner, false);
    let centre = sim.actors[miner].pos;
    sim.mists.push(Mist { pos: centre, by: 1, age: MIST_LIFE * 0.75 });
    assert!(sim.mists[0].radius() > centre.dist(sim.actors[hunter].pos));

    // Insert a thin ridge across this otherwise open stretch of floor.
    let wall = (centre.z + sim.actors[hunter].pos.z) * 0.5;
    let open = sim.map.sdf.clone();
    for (i, d) in sim.map.sdf.iter_mut().enumerate() {
        let z = (i / GX) as f32 * CELL + 0.5 * CELL;
        *d = d.min((z - wall).abs() - CELL * 0.5);
    }
    sim.step();
    assert_eq!(sim.actors[miner].held, Held::Grappled(hunter));
    sim.map.sdf = open;
    sim.step();
    assert_eq!(sim.actors[miner].held, Held::No);
    assert_eq!(sim.actors[1].stats[2], 1.0);
}

fn finish_scan(sim: &mut Sim, who: usize) {
    let a = &sim.actors[who];
    assert!(matches!(a.job, Job::Scan(_)));
    assert!(a.job_len >= SEARCH);
    let left = a.job_len - a.job_t;
    run(sim, left + 2.0 * DT);
}

#[test]
fn scans_expose_a_mimic_unless_it_holds_its_breath() {
    for caught in [true, false] {
        let (mut sim, a, m) = stage();
        face_off(&mut sim, a, m, 3.0);
        aim_and(&mut sim, a, btn::ALT);
        run(&mut sim, 0.25);
        assert!(sim.scan_progress(m) > 0.0);
        if !caught {
            let mx = -sim.actors[m].needle.signum();
            sim.steer(m, Input { mx, ..Input::default() });
            run(&mut sim, 0.37);
            sim.steer(m, Input::default());
        }
        finish_scan(&mut sim, a);
        assert_eq!(sim.actors[m].tag > 0.0, caught);
        assert_eq!(sim.cleared.iter().any(|c| c.0 == DISGUISED + m), !caught);
        assert_eq!(sim.scan_progress(m), 0.0);
    }
}

#[test]
fn scan_interruptions_remove_breath_control() {
    for spray in [true, false] {
        let (mut sim, a, m) = stage();
        face_off(&mut sim, a, m, 3.0);
        aim_and(&mut sim, a, btn::ALT);
        run(&mut sim, 0.2);
        assert!(sim.scan_progress(m) > 0.0);
        if spray {
            aim_and(&mut sim, a, btn::ALT | btn::FIRE);
            sim.step();
        } else {
            let other = sim.join(Team::Mimic).unwrap();
            sim.snare(other, a);
        }
        assert!(sim.actors[m].hidden());
        assert_eq!(sim.actors[a].fuel, FUEL_MAX);
        assert_eq!(sim.scan_progress(m), 0.0);
    }
}

#[test]
fn overlapping_scans_preserve_breath_control() {
    for cancel in [true, false] {
        let (mut sim, a, m) = stage();
        face_off(&mut sim, a, m, 3.0);
        sim.actors[1].pos = sim.actors[a].pos;
        aim_and(&mut sim, a, btn::ALT);
        run(&mut sim, 0.2);
        let mx = -sim.actors[m].needle.signum();
        sim.steer(m, Input { mx, ..Input::default() });
        run(&mut sim, 0.15);
        sim.steer(m, Input::default());
        let needle = sim.actors[m].needle;
        aim_and(&mut sim, 1, btn::ALT);
        sim.step();
        assert!((sim.actors[m].needle - needle).abs() < 0.1, "late scan reset the needle");
        assert!(matches!(sim.actors[1].job, Job::Scan(_)));
        // Hold the needle steady enough to fool both scanners.
        sim.actors[m].needle = 0.0;
        if cancel {
            aim_and(&mut sim, a, 0);
            sim.step();
        } else {
            finish_scan(&mut sim, a);
            assert_eq!(sim.actors[a].job, Job::None);
        }
        assert!(sim.scan_progress(m) > 0.0);
        finish_scan(&mut sim, 1);
        assert_eq!(sim.scan_progress(m), 0.0);
        // A second opinion cannot erase the first miner's private reading.
        let read = |who| sim.cleared.iter().any(|c| c.0 == DISGUISED + m && c.2 == who);
        assert!(read(1));
        assert_eq!(read(a), !cancel);
    }
}

#[test]
fn getting_up_hides_breath_control_but_scan_can_finish() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 3.0);
    aim_and(&mut sim, a, btn::ALT);
    run(&mut sim, 0.2);
    press(&mut sim, m, btn::SET);
    run(&mut sim, 0.1);
    assert_eq!(sim.scan_progress(m), 0.0);
    finish_scan(&mut sim, a);
    assert!(sim.actors[m].tag > 0.0);
}

fn flare_beside(sim: &mut Sim, pos: V2) {
    sim.flares.push(Flare { pos: pos + v2(1.0, 0.0), y: 0.05, vel: V2::default(), vy: 0.0, left: FLARE_BURN });
}

#[test]
fn a_headlamp_burns_the_fuel_they_run_on_and_stutters_before_it_goes_out() {
    let (mut sim, a, _) = stage();
    let tap = |sim: &mut Sim| {
        for buttons in [btn::LAMP, 0] {
            press(sim, a, buttons);
            sim.step();
        }
    };
    // Off to begin with, and free while it is.
    assert!(!sim.actors[a].lamp);
    run(&mut sim, 2.0);
    assert_eq!(sim.actors[a].fuel, FUEL_MAX);
    tap(&mut sim);
    assert!(sim.actors[a].lamp && sim.shining(&sim.actors[a]));
    let before = sim.actors[a].fuel;
    run(&mut sim, 4.0);
    assert!((before - sim.actors[a].fuel - 4.0 * LAMP_FUEL).abs() < 0.1);

    // The last of it, watched every tick.
    sim.actors[a].fuel = LAMP_LOW;
    let (mut out, mut changes, mut was, start) = (0, vec![], true, sim.time);
    while sim.actors[a].lamp {
        let on = sim.shining(&sim.actors[a]);
        if was && !on {
            changes.push(sim.time);
        }
        out += !on as i32;
        was = on;
        sim.step();
        assert!(sim.time - start < 60.0, "it must go out");
    }
    assert!((sim.time - start - LAMP_LOW / LAMP_FUEL).abs() < 1.0);
    assert!(changes.len() > 8 && out > 30, "{} stutters, {out} ticks", changes.len());
    assert!(changes.windows(3).all(|w| w[2] - w[0] > 1.0), "slow enough for any eyes");
    assert!(changes.last().unwrap() - start > 25.0 && changes[0] - start > 0.5);
    assert!(!sim.shining(&sim.actors[a]));

    // It cannot be lit on nothing. Left off, enough comes back for a while.
    tap(&mut sim);
    run(&mut sim, 6.0);
    assert!(sim.actors[a].fuel > 4.0);
}

#[test]
fn a_headlamp_reaches_no_further_than_it_is_drawn() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 5.0);
    let spot = sim.actors[m].pos;
    sim.actors[a].lamp = false;
    let dark = sim.glare_at(spot);
    (sim.actors[a].lamp, sim.actors[a].pitch) = (true, -0.15);
    let aimed = sim.glare_at(spot);
    assert!(aimed > dark + 0.1);
    // So narrow a beam has to be pointed at them.
    let yaw = sim.actors[a].yaw;
    sim.actors[a].yaw = yaw + 0.5;
    assert!(sim.glare_at(spot) < dark + 0.01);
    (sim.actors[a].yaw, sim.actors[a].pitch) = (yaw, 0.35);
    assert!(sim.glare_at(spot) < dark + 0.01);
    use mimic_core::light::beam;
    let edge = 1.0 - 0.3 * LAMP_WIDTH * LAMP_WIDTH;
    assert!(beam(1.0, LAMP_REACH) == 0.0 && beam(edge - 0.001, 4.0) == 0.0 && beam(edge + 0.01, 4.0) > 0.0);
    assert!((1..30).all(|i| beam(1.0, 3.5 + i as f32 * 0.4) <= beam(1.0, 3.1 + i as f32 * 0.4)));
}

#[test]
fn light_adds_up_on_the_body_and_fades_with_distance() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 5.0);
    sim.actors[a].lamp = false;
    let spot = sim.actors[m].pos;
    let dark = sim.glare_at(spot);
    assert!(dark < 0.1);
    // One flare, read from ever further away.
    sim.flares.push(Flare { pos: spot, y: 0.05, vel: V2::default(), vy: 0.0, left: FLARE_BURN });
    let mut last = sim.glare_at(spot);
    assert!(last > 0.9 && last <= 1.0);
    let clear = (0..16).map(|k| V2::facing(k as f32 * 0.39)).find(|&dir| sim.map.cast(spot, dir, 5.0) >= 5.0).unwrap();
    for step in 1..8 {
        let next = sim.glare_at(spot + clear * (step as f32 * 0.6));
        assert!(next < last && last - next < 0.35, "no hard edge between {last} and {next}");
        last = next;
    }
    sim.flares.clear();
    // A headlamp lands where it points.
    let miner = &mut sim.actors[a];
    (miner.pos, miner.yaw, miner.pitch, miner.lamp) = (spot + clear * 4.5, (clear * -1.0).yaw(), -0.2, true);
    let beam = sim.glare_at(spot);
    assert!(beam > dark + 0.2, "{beam} against {dark}");
    sim.actors[a].yaw += std::f32::consts::PI;
    assert!((sim.glare_at(spot) - dark).abs() < 0.01);
}

#[test]
fn a_disguise_shuts_out_the_light_but_changing_shape_in_it_is_slow() {
    let change = |lit: bool, from: f32| {
        let (mut sim, a, m) = stage();
        face_off(&mut sim, a, m, 5.0);
        sim.actors[a].lamp = false;
        if lit {
            let spot = sim.actors[m].pos;
            flare_beside(&mut sim, spot);
            run(&mut sim, 0.2);
            assert!(sim.actors[m].glare > SEAR && sim.actors[m].hidden(), "a flare must not peel it");
        }
        run(&mut sim, 2.0);
        assert!(sim.actors[m].hidden() && sim.actors[m].exposure < 0.1);
        sim.actors[m].set = from;
        sim.actors[m].setting = from <= 0.0;
        let start = sim.tick;
        while sim.actors[m].set != 1.0 - from {
            sim.step();
        }
        (sim.tick - start) as f32 * DT
    };
    for from in [0.0, 1.0] {
        assert!(change(true, from) > change(false, from) * 2.0);
    }
}

#[test]
fn spray_wears_off_in_stages() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 1.6);
    sim.repel(m, a);
    sim.mists.clear();
    // Put the prey within reach, facing away, for the whole of it.
    let spot = sim.actors[m].pos;
    let mut stages = vec![];
    let mut last = 1.0;
    for _ in 0..((REPELLED + 0.5) / DT) as usize {
        sim.actors[m].pos = spot;
        sim.actors[a].pos = spot + v2(0.0, 1.2);
        sim.steer(a, Input { yaw: std::f32::consts::PI, ..Input::default() });
        sim.steer(m, Input { yaw: std::f32::consts::PI, mz: 1.0, ..Input::default() });
        sim.step();
        let hunter = &sim.actors[m];
        let stage = (hunter.reeling(), hunter.seized(), hunter.repelled > 0.0, sim.prey(m).is_some());
        if stages.last().is_none_or(|&(seen, _)| seen != stage) {
            stages.push((stage, 0.0));
        }
        stages.last_mut().unwrap().1 += DT;
        let now = daze(hunter.repelled);
        assert!(now <= last);
        last = now;
    }
    let (seen, times): (Vec<_>, Vec<_>) = stages.into_iter().unzip();
    assert_eq!(seen, [(true, true, true, false), (false, true, true, false), (false, false, true, true), (false, false, false, true)]);
    for (time, want) in times.iter().zip([SPRAY_REEL, SPRAY_STUMBLE, SPRAY_HAZE]) {
        assert!((time - want).abs() < 0.05, "{time} against {want}");
    }
}

#[test]
fn a_reeling_hunter_cannot_change_shape_and_backs_away_all_the_while() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 1.6);
    sim.repel(m, a);
    let mut back = 0.0;
    for tick in 0..((SPRAY_REEL - 0.1) / DT) as u32 {
        let yaw = std::f32::consts::PI;
        sim.steer(m, Input { yaw, mz: 1.0, buttons: if tick % 2 == 0 { btn::SET | btn::USE } else { 0 }, ..Input::default() });
        let from = sim.actors[m].pos;
        sim.step();
        back -= (sim.actors[m].pos - from).dot(V2::facing(yaw));
        assert!(!sim.actors[m].setting && sim.actors[m].job == Job::None);
    }
    assert!(back > 1.0, "only {back:.1}m");
}

#[test]
fn the_tank_serves_whoever_gets_there_first() {
    let (mut sim, first, m) = stage();
    let second = 1;
    sim.actors[m].pos = v2(8.0, 8.0);
    let find = |sim: &Sim, what: Station| sim.map.stations.iter().position(|s| s.what == what).unwrap();
    let (cart, cabinet) = (find(&sim, Station::Cart), find(&sim, Station::Resupply));
    sim.gas.pipes[BASE].tap = 0.0;
    for i in [first, second] {
        sim.actors[i].charges = 0;
        assert!(sim.offer(i, Focus::Station(cabinet)).is_none(), "nothing in the tank, nothing to take");
    }
    sim.actors[first].ore = ORE_CAP;
    sim.actors[first].fuel = 10.0;
    work_at(&mut sim, first, Focus::Station(cart));
    assert_eq!((sim.ore, sim.stock()), (ORE_CAP, 0.0), "richium is only the quota");
    let full = ACTS[0].charges;
    sim.gas.pipes[BASE].tap = full as f32 + 1.0;
    work_at(&mut sim, first, Focus::Station(cabinet));
    assert_eq!((sim.actors[first].charges, sim.stock()), (full, 1.0));
    work_at(&mut sim, second, Focus::Station(cabinet));
    assert_eq!((sim.actors[second].charges, sim.stock()), (1, 0.0));
}

#[test]
fn after_the_shove_the_hunter_runs_backwards_and_can_still_turn_and_strafe() {
    let recoil = |mx, turn| {
        let (mut sim, miner, hunter) = stage();
        face_off(&mut sim, miner, hunter, 1.6);
        let origin = sim.actors[hunter].pos;
        let toward = (sim.actors[miner].pos - origin).norm();
        sim.repel(hunter, miner);
        // Remove the impulse. Even holding forward and crouching, the legs run back.
        sim.actors[hunter].vel = V2::default();
        let yaw = toward.yaw() + turn;
        sim.steer(hunter, Input { yaw, mx, mz: 1.0, buttons: btn::CROUCH, ..Input::default() });
        run(&mut sim, SPRAY_SHOVE + 0.18);
        let offset = sim.actors[hunter].pos - origin;
        assert!(offset.dot(V2::facing(yaw)) < -0.05);
        assert!(!sim.actors[hunter].crouch);
        offset.dot(toward.perp())
    };
    assert!(recoil(1.0, 0.0) > recoil(-1.0, 0.0) + 0.1);
    recoil(0.0, std::f32::consts::PI);
}

#[test]
fn light_weakens_a_hold_without_forbidding_one() {
    let swallow = |lit: bool| {
        let (mut sim, a, m) = stage();
        face_off(&mut sim, a, m, 1.2);
        (sim.actors[m].set, sim.actors[m].setting) = (0.0, false);
        let yaw = std::f32::consts::PI;
        sim.steer(m, Input { yaw, ..Input::default() });
        sim.steer(a, Input { yaw, ..Input::default() });
        if lit {
            let spot = sim.actors[m].pos;
            flare_beside(&mut sim, spot);
        }
        run(&mut sim, 1.5);
        assert_eq!(sim.actors[m].seared, lit);
        press(&mut sim, m, btn::FIRE);
        sim.step();
        assert_eq!(sim.actors[a].held, Held::Snared(m));
        let start = sim.tick;
        while sim.actors[a].alive {
            sim.step();
        }
        (sim.tick - start) as f32 * DT
    };
    let (dark, lit) = (swallow(false), swallow(true));
    assert!(lit > dark * 1.15 && lit < dark * (1.0 + LIGHT_GRIP), "{dark:.1}s and {lit:.1}s");
}

#[test]
fn lamps_hold_until_their_cell_goes_or_gas_gets_into_their_light_board() {
    let mut sim = Sim::waking(42, 3, 1, Awake::LIGHT_BOARD);
    for a in &mut sim.actors { a.human = true; }
    let s = (1..SECTORS).find(|&s| !sim.dark[s]).unwrap();
    let (machine, board) = (sim.map.machine(s).unwrap(), sim.map.strings(EXCAVATION).unwrap());
    sim.dark[EXCAVATION] = false;
    run(&mut sim, 3.0);
    let (bright, strung) = (sim.power[s], sim.power[EXCAVATION]);
    sim.clock = CLOCK * 0.25;
    run(&mut sim, 3.0);
    assert!((sim.power[s] - bright).abs() < 0.05, "the time of the shift alone dims nothing");
    assert!(sim.works[machine].broken, "and a broken machine never did");
    sim.works[board].wear = 0.9;
    run(&mut sim, 3.0);
    let worn = sim.power[EXCAVATION];
    assert!(worn < strung - 0.1 && worn > 0.1, "{strung} worn to {worn}");
    sim.works[board].broken = true;
    sim.dark[s] = true;
    run(&mut sim, 3.0);
    assert_eq!((sim.power[EXCAVATION], sim.power[s]), (0.0, 0.0));
}

#[test]
fn calling_the_lift_only_brings_the_lift() {
    let (mut sim, a, m) = stage();
    let (mut other, ..) = stage();
    let cabinet = sim.map.stations.iter().position(|s| s.what == Station::Resupply).unwrap();
    for sim in [&mut sim, &mut other] {
        sim.actors[a].pos = LIFT + v2(0.0, LIFT_HALF + 2.0);
        sim.actors[m].pos = v2(8.0, 8.0);
        (sim.gas.pipes[BASE].tap, sim.actors[a].charges) = (4.0, 0);
        run(sim, 3.0);
    }
    sim.lift = Lift::Called(LIFT_ETA);
    for _ in 0..(20.0 / DT) as usize {
        sim.step();
        other.step();
        assert_eq!((sim.clock, sim.power, sim.act, sim.dark), (other.clock, other.power, other.act, other.dark));
        assert_eq!(sim.gas.pipes[BASE].tap, other.gas.pipes[BASE].tap);
        assert_eq!(sim.offer(a, Focus::Station(cabinet)), Some(Job::Resupply(cabinet)));
    }
    assert!(matches!(sim.lift, Lift::Called(_)) && sim.power[BASE] > 0.5, "they wait in the light");
}

#[test]
fn only_a_short_shakes_the_grid_and_cutting_it_off_lets_it_settle() {
    let (mut sim, a, m) = stage();
    sim.actors[m].pos = v2(8.0, 8.0);
    let s = (PROCESSING..=QUARTERS).find(|&s| !sim.dark[s]).unwrap();
    let (works, cradle) = (sim.map.receptacle(s).unwrap(), sim.map.cradles[s]);
    assert!(sim.map.receptacle(BASE).is_none(), "the lift's sockets never break");
    sim.clock = 1.0;
    run(&mut sim, 3.0);
    assert_eq!((sim.clock, sim.grid), (0.0, 1.0), "time alone does nothing to it");
    // Taking a cell out darkens one region and troubles nobody else.
    work_at(&mut sim, a, Focus::Prop(cradle));
    run(&mut sim, 3.0);
    assert!(sim.power[s] == 0.0 && sim.grid == 1.0 && sim.ambient == 1.0);
    work_at(&mut sim, a, Focus::Prop(cradle));
    sim.testbed_break(works);
    assert!(sim.shorted[s] && !sim.lamps_fed(s));
    run(&mut sim, 20.0);
    let low = sim.grid;
    assert!((1.0 - low - 20.0 / SHORT_OUT).abs() < 0.01, "{low}");
    // Anybody with free hands can cut it off, and the cell waits until they have.
    (sim.actors[a].kit, sim.actors[a].parts) = (Kit::None, false);
    assert_eq!(sim.offer(a, Focus::Station(works)), Some(Job::Seal(works)));
    work_at(&mut sim, a, Focus::Station(works));
    assert!(!sim.shorted[s] && sim.cradle_broken(s) && !sim.lamps_fed(s));
    let cut = sim.grid;
    run(&mut sim, 10.0);
    assert!(sim.grid > cut, "it settles");
    // The light wants the wrench and a kit.
    assert_eq!(sim.offer(a, Focus::Station(works)), None);
    (sim.actors[a].kit, sim.actors[a].parts) = (Kit::Wrench, true);
    work_at(&mut sim, a, Focus::Station(works));
    assert!(!sim.cradle_broken(s) && sim.lamps_fed(s));
}

/// They have a circuit of their own, and burn the same whatever happens to the rest.
fn only_the_red_ones(sim: &Sim) -> bool {
    use mimic_core::light::EMERGENCY;
    sim.power.iter().enumerate().all(|(c, &p)| p == if c == EMERGENCY { 1.0 } else { 0.0 })
}

#[test]
fn the_grid_fails_at_once_when_too_few_receptacles_are_left_to_hold_it() {
    let (mut sim, a, m) = stage();
    (sim.actors[a].pos, sim.actors[m].pos) = (LIFT, v2(8.0, 8.0));
    // Every cell gone is only dark. An empty receptacle still holds the grid up.
    sim.dark = [true; SECTORS];
    run(&mut sim, 2.0);
    assert_eq!((sim.grid, sim.cradles_whole()), (1.0, SECTORS - 1));
    let works: Vec<_> = (1..SECTORS).map(|s| sim.map.receptacle(s).unwrap()).collect();
    let (rest, held) = works.split_at(works.len() - CRADLES_LEAST);
    let last = &held[0];
    for &s in rest { sim.testbed_works(s, true, 0.0); }
    let from = sim.event_seq;
    run(&mut sim, 5.0);
    assert_eq!((sim.grid, sim.cradles_whole()), (1.0, CRADLES_LEAST), "these are enough");
    sim.testbed_break(*last);
    sim.step();
    assert!(sim.blackout() && sim.act == 2);
    let lost: Vec<_> = sim.events.iter().filter(|e| e.seq > from && e.what == What::GridLost).map(|e| e.a).collect();
    assert_eq!(lost, [1.0]);
    assert_eq!(sim.shorted, [false; SECTORS], "nothing sparks on a dead grid");
    // Too late to mend it.
    sim.testbed_works(*last, false, 0.0);
    run(&mut sim, 5.0);
    assert!(sim.blackout() && only_the_red_ones(&sim));
}

#[test]
fn a_shaken_grid_dips_every_lamp_but_the_red_ones_until_they_hit_the_dark_and_never_flashes() {
    let (mut sim, a, m) = stage();
    (sim.actors[a].pos, sim.actors[m].pos) = (LIFT, v2(8.0, 8.0));
    let s = (1..SECTORS).find(|&s| !sim.dark[s]).unwrap();
    let (mut lost, mut lows, mut drops) = (vec![], vec![], vec![]);
    for grid in [0.9, 0.5, 0.1] {
        run(&mut sim, 1.0);
        let (mut down, mut since, mut dark) = (false, 600, 0.0);
        let (mut was, mut drop, mut low) = (1.0, 0.0_f32, vec![]);
        for _ in 0..60 * 60 {
            sim.grid = grid;
            sim.step();
            assert!(sim.power[mimic_core::light::EMERGENCY] == 1.0 && sim.power[s] <= sim.feed[s]);
            dark += 1.0 - sim.ambient;
            drop = drop.max(was - sim.ambient);
            was = sim.ambient;
            since += 1;
            if !down && sim.ambient < 0.97 {
                assert!(since > 30, "two dips within half a second at {grid}");
                (down, since) = (true, 0);
                low.push(sim.ambient);
            } else if sim.ambient >= 1.0 { down = false; }
            if let Some(l) = low.last_mut().filter(|_| down) { *l = sim.ambient.min(*l); }
        }
        lost.push(dark / 3600.0);
        lows.push(low);
        drops.push(drop);
    }
    assert!(lost[0] > 0.0 && lost[1] > 2.0 * lost[0] && lost[2] > 1.5 * lost[1] && lost[2] < 0.6, "{lost:?}");
    // They bite harder the worse it gets: nowhere near the dark at first, into it at the half, and every time by the end.
    assert!(drops[0] < drops[1] && drops[1] < drops[2], "{drops:?}");
    let floored = |k: usize| lows[k].iter().filter(|&&l| l == 0.0).count();
    assert!(lows[0].iter().all(|&l| l > 0.4), "{:?}", lows[0]);
    assert!(floored(1) > 0 && floored(1) < lows[1].len() && floored(2) == lows[2].len(), "{lows:?}");
}

#[test]
fn the_grid_can_die_while_the_crew_waits_for_the_lift() {
    let (mut sim, a, m) = stage();
    sim.actors[a].pos = LIFT + v2(0.0, LIFT_HALF + 2.0);
    sim.actors[a].lamp = false;
    sim.actors[m].pos = v2(8.0, 8.0);
    sim.lift = Lift::Called(LIFT_ETA);
    let s = (1..SECTORS).find(|&s| !sim.dark[s]).unwrap();
    sim.testbed_break(sim.map.receptacle(s).unwrap());
    sim.grid = 0.5 / SHORT_OUT;
    let from = sim.event_seq;
    run(&mut sim, 2.0);
    assert!(sim.events.iter().any(|e| e.seq > from && e.what == What::GridLost));
    assert!(sim.blackout() && sim.night > 1.0 && only_the_red_ones(&sim));
    // The cage brings a light of its own.
    sim.lift = Lift::Open(LIFT_HOLD);
    run(&mut sim, 2.0);
    let gate = LIFT + v2(0.0, LIFT_HALF + 1.5);
    assert!(sim.light_at(gate) > sim.light_at(v2(12.0, 18.0)));
}

#[test]
fn darkness_quickens_a_mimic_by_degrees() {
    let (mut sim, miner, m) = stage();
    sim.actors[m].native = false;
    for act in 0..ACTS.len() {
        sim.act = act;
        let pace: Vec<_> = (0..=20).map(|k| {
            sim.actors[m].exposure = 1.0 - k as f32 / 20.0;
            sim.speeds(m).0
        }).collect();
        let gains: Vec<_> = pace.windows(2).map(|w| w[1] - w[0]).collect();
        assert!(gains.windows(2).all(|g| g[0] > 0.0 && g[1] > g[0]), "every step counts, the darkest most: {gains:?}");
        assert!(gains.iter().all(|&g| g < 0.25), "no edge to step over: {gains:?}");
        let (walk, sprint) = sim.speeds(miner);
        assert!(pace[20] > walk * 1.25 && pace[20] < sprint * 0.98, "act {act}: {} beside {walk} and {sprint}", pace[20]);
    }
}

#[test]
fn bare_skin_runs_faster_in_darkness_and_feels_more_glare() {
    let (mut sim, miner, hunter) = stage();
    sim.act = ACTS.len() - 1;
    sim.actors[hunter].exposure = 0.0;
    sim.actors[hunter].native = false;
    let copy = sim.speeds(hunter).0;
    sim.actors[hunter].native = true;
    let bare = sim.speeds(hunter).0;
    let sprint = sim.speeds(miner).1;
    assert!(copy < sprint && bare > sprint, "copy {copy}, bare {bare}, sprint {sprint}");

    let exposure = |native| {
        let (mut sim, miner, hunter) = stage();
        face_off(&mut sim, miner, hunter, 5.0);
        sim.actors[miner].lamp = false;
        sim.actors[hunter].native = native;
        (sim.actors[hunter].set, sim.actors[hunter].setting, sim.actors[hunter].exposure) = (0.0, false, 0.0);
        let spot = sim.actors[hunter].pos;
        flare_beside(&mut sim, spot);
        run(&mut sim, 0.2);
        sim.actors[hunter].exposure
    };
    let copy_exposure = exposure(false);
    let bare_exposure = exposure(true);
    assert!(bare_exposure > copy_exposure, "bare {bare_exposure}, copy {copy_exposure}");
}

#[test]
fn exposure_slows_a_mimic_step_by_step() {
    let (mut sim, _, m) = stage();
    let speeds = [0.0, 0.1, 0.4, 0.7, 1.0].map(|exposure| {
        sim.actors[m].exposure = exposure;
        sim.speeds(m).0
    });
    assert!(speeds.windows(2).all(|w| w[0] > w[1] + 0.1), "{speeds:?}");
    assert!(speeds[4] < speeds[0] * 0.5);
}

#[test]
fn skin_answers_to_light_quickly_and_settles_in_the_dark() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 5.0);
    (sim.actors[m].set, sim.actors[m].setting) = (0.0, false);
    sim.actors[a].lamp = false;
    let spot = sim.actors[m].pos;
    flare_beside(&mut sim, spot);
    run(&mut sim, 1.2);
    assert!(sim.actors[m].exposure > SEAR);
    assert_eq!(sim.events.iter().filter(|e| e.what == What::Seared && e.to == To::All).count(), 1);
    sim.flares.clear();
    run(&mut sim, 0.5);
    let fading = sim.actors[m].exposure;
    assert!(fading > 0.2);
    run(&mut sim, 3.0);
    assert!(sim.actors[m].exposure < 0.12 && !sim.actors[m].seared);
}

#[test]
fn copying_in_the_light_works_but_takes_longer() {
    let copy = |lit: bool| {
        let (mut sim, a, m) = stage();
        sim.actors[a].lamp = false;
        sim.dark.fill(true);
        run(&mut sim, 1.0);
        let prop = sim.map.props.iter().find(|p| {
            let from = p.pos + v2(0.0, 1.5);
            sim.map.sd(from) > 1.3 && sim.glare_at(from) < 0.01 && sim.map.sees(from, p.pos) && sim.map.sd(from + v2(1.0, 0.0)) > 0.3 && sim.map.sees(from, from + v2(1.0, 0.0))
        }).unwrap();
        let (kind, from) = (prop.kind, prop.pos + v2(0.0, 1.5));
        let yaw = (prop.pos - from).yaw();
        sim.actors[m].pos = from;
        sim.steer(m, Input { yaw, ..Input::default() });
        if lit {
            flare_beside(&mut sim, from);
        }
        run(&mut sim, 1.0);
        press(&mut sim, m, btn::USE);
        let start = sim.tick;
        sim.step();
        assert!(matches!(sim.actors[m].job, Job::Morph(_)));
        while sim.actors[m].job != Job::None {
            sim.step();
        }
        assert_eq!((sim.actors[m].native, sim.actors[m].kind), (false, kind));
        (sim.tick - start) as f32 * DT
    };
    let (lit, dark) = (copy(true), copy(false));
    assert!(lit > dark * 2.0, "{lit} s beside {dark}");
}

/// Approach a copyable prop with crawl input and momentum.
fn moving_shape_hunter(lit: bool, shed: bool) -> (Sim, usize, usize, f32) {
    let (mut sim, miner, hunter) = stage();
    sim.actors.iter_mut().for_each(|a| a.lamp = false);
    sim.dark.fill(true);
    run(&mut sim, 2.0);
    let prop = sim.map.props.iter().find(|p| {
        let from = p.pos + v2(0.0, 1.5);
        p.copyable() && sim.map.sd(from) > 1.3 && sim.glare_at(from) < 0.01 && sim.map.sees(from, p.pos)
    }).unwrap();
    let from = prop.pos + v2(0.0, 1.5);
    let yaw = (prop.pos - from).yaw();
    sim.actors[hunter].pos = from;
    sim.actors[hunter].native = !shed;
    if lit {
        flare_beside(&mut sim, from);
    }
    sim.steer(hunter, Input { yaw, mx: 1.0, buttons: btn::CROUCH, ..Input::default() });
    sim.step();
    assert!(sim.actors[hunter].vel.len() > 0.0);
    (sim, miner, hunter, yaw)
}

#[test]
fn changing_shape_plants_a_moving_hunter_until_done() {
    let change = |shed: bool, lit: bool| {
        let (mut sim, _, hunter, yaw) = moving_shape_hunter(lit, shed);
        let from = sim.actors[hunter].pos;
        let form = (sim.actors[hunter].native, sim.actors[hunter].kind, sim.actors[hunter].tint, sim.actors[hunter].used);
        let start = sim.tick;
        let key = if shed { btn::DRAW } else { btn::USE };
        sim.steer(hunter, Input { yaw, mx: 1.0, buttons: btn::CROUCH | key, ..Input::default() });
        sim.step();
        let job = sim.actors[hunter].job;
        assert!(if shed { job == Job::Shed } else { matches!(job, Job::Morph(_)) });
        while sim.actors[hunter].job != Job::None {
            let a = &sim.actors[hunter];
            assert_eq!(a.pos, from);
            assert_eq!(a.vel, V2::default());
            assert_eq!((a.native, a.kind, a.tint, a.used), form);
            assert!(!a.setting && a.grip == Grip::Open);
            let buttons = if sim.tick == start + 2 { btn::SET | btn::FIRE | if shed { btn::USE } else { btn::DRAW } } else { 0 };
            sim.steer(hunter, Input { yaw: yaw + 0.4, mx: 1.0, buttons: btn::CROUCH | buttons, ..Input::default() });
            sim.step();
            assert!(sim.tick - start < (10.0 / DT) as u32);
        }
        let elapsed = (sim.tick - start) as f32 * DT;
        assert_eq!(sim.actors[hunter].pos, from);
        assert_eq!(sim.actors[hunter].vel, V2::default());
        assert_eq!(sim.actors[hunter].native, shed);
        assert!((sim.actors[hunter].yaw - (yaw + 0.4)).abs() < 0.001);
        run(&mut sim, 0.2);
        assert!(sim.actors[hunter].pos.dist(from) > 0.01);
        elapsed
    };
    for shed in [false, true] {
        let dark = change(shed, false);
        let lit = change(shed, true);
        assert!((dark - MORPH).abs() < 3.0 * DT, "{dark} versus {MORPH}");
        assert!(lit > dark, "{lit} versus {dark}");
    }
}

#[test]
fn shedding_cannot_be_interrupted_by_a_reachable_miner() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 1.6);
    (sim.actors[hunter].set, sim.actors[hunter].setting) = (0.0, false);
    let yaw = std::f32::consts::PI;
    sim.actors[miner].yaw = yaw;
    sim.actors[hunter].yaw = yaw;
    assert_eq!(sim.prey(hunter), Some(miner));
    sim.steer(miner, Input { yaw, ..Input::default() });
    sim.steer(hunter, Input { yaw, buttons: btn::DRAW, ..Input::default() });
    sim.step();
    assert_eq!(sim.actors[hunter].job, Job::Shed);
    sim.steer(hunter, Input { yaw, buttons: btn::FIRE, ..Input::default() });
    sim.step();
    assert_eq!(sim.actors[hunter].job, Job::Shed);
    assert_eq!(sim.actors[hunter].grip, Grip::Open);
    assert!(sim.actors[miner].free());
}

#[test]
fn spray_cancels_shape_change_without_changing_the_old_form() {
    for shed in [false, true] {
        let (mut sim, miner, hunter, yaw) = moving_shape_hunter(false, shed);
        let form = (sim.actors[hunter].native, sim.actors[hunter].kind, sim.actors[hunter].tint, sim.actors[hunter].used);
        let key = if shed { btn::DRAW } else { btn::USE };
        sim.steer(hunter, Input { yaw, mx: 1.0, buttons: btn::CROUCH | key, ..Input::default() });
        sim.step();
        assert_ne!(sim.actors[hunter].job, Job::None);
        sim.repel(hunter, miner);
        sim.step();
        assert_eq!(sim.actors[hunter].job, Job::None);
        assert_eq!((sim.actors[hunter].native, sim.actors[hunter].kind, sim.actors[hunter].tint, sim.actors[hunter].used), form);
    }
}

#[test]
fn a_miners_snapshot_never_names_a_hidden_mimic() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 3.0);
    let mut out = vec![];
    mimic_core::snapshot::write(&sim, a, 0, &mut out);
    let actors = out[24] as usize;
    assert_eq!(actors, 3);
    let first = mimic_core::snapshot::FIXED_FIELDS;
    assert!((0..actors).all(|k| out[first + k * 30 + 1] == 0.0));
    assert_eq!(out[25], 1.0, "it is there, as a prop");
}

#[test]
fn the_dead_see_what_the_living_could_and_no_further() {
    let (mut sim, a, m) = stage();
    let shown = |sim: &Sim, slot: usize| {
        let mut out = vec![];
        mimic_core::snapshot::write(sim, slot, 0, &mut out);
        let first = mimic_core::snapshot::FIXED_FIELDS;
        (0..out[24] as usize).any(|k| out[first + k * 30] == m as f32)
    };
    sim.actors[m].pos = v2(8.0, 8.0);
    sim.actors[a].pos = v2(88.0, 70.0);
    let friend = 1;
    sim.actors[friend].pos = v2(12.0, 8.0);
    assert!(!shown(&sim, a) && shown(&sim, friend));
    sim.actors[a].alive = false;
    assert!(shown(&sim, a), "they are looking over a friend's shoulder");
    sim.actors[m].set = 1.0;
    sim.actors[m].native = false;
    assert!(!shown(&sim, a), "a disguise holds for them too");
    sim.actors[m].set = 0.0;
    sim.actors[friend].pos = v2(88.0, 66.0);
    assert!(!shown(&sim, a));
}

#[test]
fn a_dead_player_wakes_up_in_another_body() {
    let mut sim = Sim::new(5, 3, 1);
    let a = sim.join(Team::Miner).unwrap();
    sim.actors[a].alive = false;
    let b = sim.possess(a, false).unwrap();
    assert!(b != a && sim.actors[b].human && !sim.actors[a].human);
    sim.actors[b].alive = false;
    let c = sim.possess(b, true).unwrap();
    assert_eq!(sim.actors[c].team, Team::Mimic);
}

#[test]
fn a_seared_bot_breaks_off_instead_of_circling_a_miner() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 1.6);
    (sim.actors[hunter].set, sim.actors[hunter].setting) = (0.0, false);
    let spot = sim.actors[miner].pos;
    flare_beside(&mut sim, spot);
    run(&mut sim, 1.0);
    assert!(sim.actors[hunter].seared);
    sim.actors[hunter].human = false;
    run(&mut sim, 3.0);
    assert!(sim.actors[hunter].pos.dist(spot) > GRAB);
    assert!(sim.actors[hunter].glare < sim.glare_at(spot) * 0.6);
}

#[test]
fn a_remote_mimic_bot_leaves_its_hiding_spot_on_the_lift_alarm() {
    let (mut sim, miner, mimic) = stage();
    face_off(&mut sim, miner, mimic, 3.0);
    sim.actors[miner].pos = sim.actors[1].pos;
    sim.actors[mimic].human = false;
    let spot = sim.actors[mimic].pos;
    run(&mut sim, 0.5);
    assert!(sim.actors[mimic].setting);

    sim.lift = Lift::Called(LIFT_ETA);
    run(&mut sim, 1.0);
    assert!(!sim.actors[mimic].setting);
    assert!(sim.actors[mimic].pos.dist(spot) > 0.5);
}

#[test]
fn a_bot_on_the_door_sill_keeps_backing_into_the_lift() {
    let (mut sim, a, _) = stage();
    sim.lift = Lift::Open(LIFT_HOLD);
    sim.actors[a].human = false;
    sim.actors[a].pos = LIFT + v2(-1.16, 2.82);
    run(&mut sim, 2.0);
    assert!(Sim::aboard(sim.actors[a].pos));
}

#[test]
fn the_lift_leaves_with_whoever_is_free_and_aboard() {
    let (mut sim, a, _) = stage();
    load_lift(&mut sim, 0);
    assert!(sim.can_call());
    sim.lift = Lift::Called(0.1);
    run(&mut sim, 0.3);
    assert!(matches!(sim.lift, Lift::Open(_)));
    sim.actors[a].pos = LIFT;
    run(&mut sim, LIFT_HOLD + 0.5);
    assert_eq!(sim.outcome, Outcome::Escaped);
    assert!(sim.actors[a].escaped);
    assert_eq!(sim.actors.iter().filter(|a| a.escaped).count(), 1);

    // A miner inside the cage but in a hunter's arms cannot take the crew out.
    let (mut sim, a, m) = stage();
    sim.actors[a].pos = LIFT;
    sim.actors[m].pos = LIFT + v2(0.0, HAUL_GAP);
    sim.grapple(m, a, false);
    sim.lift = Lift::Open(DT);
    sim.step();
    assert_eq!(sim.outcome, Outcome::Abandoned);
    assert!(!sim.actors[a].escaped && sim.stowaway);
}

#[test]
fn ringing_creates_only_private_echoes_and_no_prey() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 4.0);
    for i in 0..hunter {
        sim.actors[i].pos = LIFT;
    }
    sim.repel(hunter, miner);
    assert_eq!(sim.actors[hunter].ringing, RINGING);
    let mut out = vec![];
    mimic_core::snapshot::write(&sim, hunter, 0, &mut out);
    assert_eq!(out[mimic_core::snapshot::FIXED_FIELDS - CONTEST - FATE - 3], sim.actors[hunter].ringing);
    mimic_core::snapshot::write(&sim, miner, 0, &mut out);
    assert_eq!(out[mimic_core::snapshot::FIXED_FIELDS - CONTEST - FATE - 3], 0.0);

    sim.actors[hunter].repelled = 0.0;
    sim.actors[hunter].vel = V2::default();
    sim.actors[hunter].stagger = 0.0;
    sim.actors[hunter].setting = true;
    sim.actors[hunter].set = 0.99;
    let before = sim.event_seq;
    let actor_count = sim.actors.len();
    run(&mut sim, 0.2);
    let echo = sim.events.iter().find(|e| e.seq > before && e.what == What::Mirage).expect("setting while ringing creates an echo");
    assert_eq!(echo.to, To::One(hunter));
    assert!(echo.a.is_finite() && echo.b.is_finite());
    assert!(sim.nav.is_free(echo.pos));
    assert!(sim.nav.clear_line(echo.pos, v2(echo.a, echo.b)));
    assert_eq!(sim.actors.len(), actor_count);
    assert_eq!(sim.prey(hunter), None);
    mimic_core::snapshot::write(&sim, hunter, before, &mut out);
    let row = [echo.seq as f32, What::Mirage as u8 as f32, echo.a, echo.b, echo.pos.x, echo.pos.z];
    assert!(out.windows(row.len()).any(|event| event == row));
    mimic_core::snapshot::write(&sim, miner, before, &mut out);
    assert!(!out.windows(row.len()).any(|event| event == row));
    press(&mut sim, hunter, btn::FIRE);
    sim.step();
    assert!(sim.actors.iter().all(|a| a.held == Held::No));
}

#[test]
fn false_echoes_require_ringing_and_sonar_can_create_them() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 4.0);
    sim.actors[hunter].set = 0.99;
    let before = sim.event_seq;
    run(&mut sim, 0.2);
    assert!(!sim.events.iter().any(|e| e.seq > before && e.what == What::Mirage));

    sim.repel(hunter, miner);
    sim.actors[hunter].vel = V2::default();
    sim.actors[hunter].stagger = 0.0;
    sim.actors[hunter].repelled = 0.0;
    sim.actors[hunter].setting = true;
    sim.actors[hunter].set = 1.0;
    let before = sim.event_seq;
    press(&mut sim, hunter, btn::ALT);
    sim.step();
    assert!(sim.events.iter().any(|e| e.seq > before && e.what == What::Mirage && e.to == To::One(hunter)));
    // The pulse crosses the mine. What it seems to find is close enough to tempt.
    assert!(sim.events.iter().any(|e| e.seq > before && e.what == What::Sonar && e.b == SONAR_RANGE));
    let here = sim.actors[hunter].pos;
    assert!(sim.events.iter().filter(|e| e.seq > before && e.what == What::Mirage).all(|e| e.pos.dist(here) <= MIRAGE_RANGE));

    press(&mut sim, hunter, 0);
    run(&mut sim, RINGING + 1.0);
    assert_eq!(sim.actors[hunter].ringing, 0.0);
    sim.actors[hunter].sonar = 0.0;
    sim.actors[hunter].setting = true;
    sim.actors[hunter].set = 1.0;
    let before = sim.event_seq;
    press(&mut sim, hunter, btn::ALT);
    sim.step();
    assert!(!sim.events.iter().any(|e| e.seq > before && e.what == What::Mirage));
}

#[test]
fn a_shell_shivers_less_and_less_and_then_never_until_it_gets_up() {
    let (mut sim, miner, hunter) = stage();
    face_off(&mut sim, miner, hunter, 4.0);
    // When it shivers, in seconds since it folded.
    let watch = |sim: &mut Sim, seconds: f32| {
        let (mut last, mut seen) = (sim.event_seq, vec![]);
        for tick in 0..(seconds / DT) as usize {
            sim.step();
            if sim.events.iter().any(|e| e.seq > last && e.what == What::Twitch && e.a == (DISGUISED + hunter) as f32) {
                seen.push(tick as f32 * DT);
            }
            last = sim.event_seq;
        }
        seen
    };
    let (mut first, mut later) = (vec![], vec![]);
    for _ in 0..12 {
        // Up and down again starts it over, however long the last wait was.
        (sim.actors[hunter].set, sim.actors[hunter].setting) = (0.0, false);
        sim.step();
        (sim.actors[hunter].set, sim.actors[hunter].setting) = (1.0, true);
        let seen = watch(&mut sim, STILL_AFTER + 0.1);
        assert!(seen[0] >= SHIVER_SOONEST - 0.1 && seen[0] <= SHIVER_MOST + 0.2, "not the moment it folds, and not never: {seen:?}");
        assert!(seen.iter().all(|&t| t < STILL_AFTER));
        for w in seen.windows(2) {
            assert!(w[1] - w[0] >= SHIVER_LEAST - 0.1);
            if w[0] < STILL_AFTER / 3.0 { first.push(w[1] - w[0]); } else { later.push(w[1] - w[0]); }
        }
        assert!(sim.actors[hunter].still());
        assert!(watch(&mut sim, 20.0).is_empty(), "and then it sits like furniture");
    }
    let mean = |v: &[f32]| v.iter().sum::<f32>() / v.len() as f32;
    assert!(later.len() > 3 && mean(&later) > mean(&first) * 1.1, "{} then {}", mean(&first), mean(&later));

    // Its own pulse still shakes it.
    sim.actors[hunter].sonar = 0.0;
    press(&mut sim, hunter, btn::ALT);
    assert_eq!(watch(&mut sim, 1.0).len(), 1);
}

/// Send a miner off to the lift and back to where they stood.
fn stroll_past(sim: &mut Sim, miner: usize) {
    let spot = sim.actors[miner].pos;
    for pos in [LIFT + v2(0.0, CREW_START), spot] {
        sim.actors[miner].pos = pos;
        run(sim, 0.3);
    }
}

#[test]
fn a_victim_learns_how_long_the_furniture_had_been_waiting() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 2.2);
    let hidden_at = sim.time;
    run(&mut sim, 0.3);
    // There when it settled, then two visits with a walk between them, and the visit that goes wrong.
    for _ in 0..3 {
        stroll_past(&mut sim, a);
    }
    // One clean lie to the miner it is about to catch.
    aim_and(&mut sim, a, btn::ALT);
    sim.step();
    for _ in 0..(sim.actors[a].job_len / DT) as usize + 2 {
        sim.actors[m].needle = 0.0;
        sim.step();
    }
    assert_eq!(sim.actors[m].stats[2], 1.0, "the needle rested in the band");

    let fate = |sim: &Sim, slot: usize| {
        let mut out = vec![];
        mimic_core::snapshot::write(sim, slot, 0, &mut out);
        let end = mimic_core::snapshot::FIXED_FIELDS - CONTEST;
        out[end - FATE..end].to_vec()
    };
    aim_and(&mut sim, a, btn::USE);
    sim.step();
    assert_eq!(sim.actors[a].job, Job::Search(DISGUISED + m));
    finish_latch(&mut sim, a);
    assert_eq!(sim.actors[a].held, Held::Grappled(m));
    let waited = sim.time - hidden_at;
    assert_eq!(fate(&sim, a)[0], -1.0, "nothing is told while a rescue could still come");
    aim_and(&mut sim, a, 0);
    run(&mut sim, tuning_eat() + 0.2);
    assert!(!sim.actors[a].alive);
    let told = fate(&sim, a);
    assert_eq!(told[0], m as f32);
    assert_eq!(told[1], CRATE as f32);
    assert_eq!(told[4], End::Opened as u8 as f32);
    assert!((told[5] - waited).abs() < 3.0 * DT, "waited {} of {waited}", told[5]);
    assert_eq!((told[6], told[7]), (2.0, 2.0));
    assert_eq!(told[8], 1.0, "it lied to the scanner");
    for other in [1, 2, m] {
        assert_eq!(fate(&sim, other)[0], -1.0, "slot {other} was told someone else's fate");
    }
}

#[test]
fn a_hunter_on_foot_leaves_no_hiding_place_behind() {
    let (mut sim, a, m) = stage();
    face_off(&mut sim, a, m, 2.0);
    sim.step();
    press(&mut sim, m, btn::SET);
    run(&mut sim, 1.0);
    let first = &sim.chronicle.hides[0];
    assert_eq!((sim.chronicle.hides.len(), first.end), (1, End::Left));
    sim.actors[a].pos = sim.actors[m].pos + v2(0.0, 1.5);
    sim.snare(m, a);
    sim.step();
    let fate = sim.chronicle.fates[a].expect("someone has them");
    assert_eq!((fate.how, fate.native, fate.waited), (End::Left, true, 0.0));
}

#[test]
fn watching_a_shift_records_its_story_without_changing_the_result() {
    let mut watched = Sim::new(33, 4, 3);
    let mut blind = Sim::new(33, 4, 3);
    while watched.outcome == Outcome::Playing {
        watched.step();
        blind.chronicle = Default::default();
        blind.step();
        assert_eq!(watched.event_seq, blind.event_seq);
        assert_eq!(watched.outcome, blind.outcome);
    }
    for (a, b) in watched.actors.iter().zip(&blind.actors) {
        assert_eq!((a.pos, a.stats, a.alive), (b.pos, b.stats, b.alive));
    }
    let story = &watched.chronicle;
    let samples = story.tracks[0].len();
    assert!(story.tracks.iter().all(|t| t.len() == samples));
    assert!((samples as f32 * FOOTPRINT - watched.time).abs() < 2.0 * FOOTPRINT);
    assert!(story.hides.iter().all(|h| h.from <= h.to && h.to <= watched.time));
    for (i, a) in watched.actors.iter().enumerate().filter(|(_, a)| a.team == Team::Miner && !a.alive) {
        let fate = story.fates[i].expect("every meal has a story");
        assert_eq!(watched.actors[fate.by].team, Team::Mimic, "{} was got by a miner", a.name);
    }
}

#[test]
fn people_who_only_stand_there_cannot_stall_a_shift() {
    // They face the doorway, and a red lamp shows them whatever waits in it.
    for seed in [9, 14, 24] {
        let mut sim = Sim::new(seed * 7919, 4, 3);
        for i in 0..2 { sim.actors[i].human = true; }
        while sim.outcome == Outcome::Playing && sim.time < 1500.0 { sim.step(); }
        assert!(sim.outcome != Outcome::Playing, "mine {seed} never ends");
    }
}
