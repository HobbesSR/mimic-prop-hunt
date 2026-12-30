use mimic_core::gas::{distances, ROCK};
use mimic_core::map::*;
use mimic_core::math::*;
use mimic_core::sim::*;
use mimic_core::tuning::*;

fn shift() -> Sim {
    let mut sim = Sim::new(42, 3, 1);
    for a in &mut sim.actors { a.human = true; }
    sim
}

fn run(sim: &mut Sim, seconds: f32) {
    for _ in 0..(seconds / DT).ceil() as u32 { sim.step(); }
}

#[test]
fn gas_pays_for_the_bend_and_stops_at_solid_rock() {
    let mut map = shift().map;
    let origin = v2(4.25, 4.25);
    let across = v2(8.25, 4.25);
    let distance = |map: &Map| distances(map, origin)[Map::tile(across)];
    map.sdf.fill(1.0);
    let direct = distance(&map);
    assert_eq!(direct, 40);
    // A wall with its end inside the cloud's reach.
    for z in 0..28 { map.sdf[z * GX + 24..z * GX + 28].fill(-1.0); }
    assert!(!map.sees(origin, across));
    let around = distance(&map);
    assert!(around > direct && around < ROCK);
    for z in 28..GZ { map.sdf[z * GX + 24..z * GX + 28].fill(-1.0); }
    assert_eq!(distance(&map), ROCK);
    assert!(distances(&map, v2(f32::NAN, 2.0)).iter().all(|&d| d == ROCK));
}

#[test]
fn a_full_leak_shelters_its_valve_without_reaching_as_far_as_a_root() {
    let mut sim = shift();
    let sector = BASE;
    let station = sim.gas.pipes[sector].station;
    let origin = sim.gas.pipes[sector].cloud.pos;
    let field = distances(&sim.map, origin);
    let tile = field.iter().position(|&d| {
        let distance = d as f32 * 0.1;
        (distance - CLOUD_REACH * 0.6).abs() < TILE
    }).expect("reachable floor between the valve and the edge of a full root");
    let outside = v2((tile % TX) as f32 + 0.5, (tile / TX) as f32 + 0.5) * TILE;
    sim.testbed_works(station, true, 1.0);
    sim.gas.sprout(&sim.map, 3, origin);
    assert!(sim.gas.at(outside) > BURST_BITE, "a full root still reaches this floor");
    assert!(sim.gas.spray_at(outside) < BURST_BITE, "the leak leaves this floor free");

    sim.actors[3].pos = outside;
    sim.step();
    assert!(!sim.actors[3].in_mist && sim.actors[3].repelled == 0.0);
    sim.actors[3].pos = origin;
    sim.step();
    assert!(sim.actors[3].in_mist && sim.actors[3].repelled > 0.0, "the valve remains shelter");
}

#[test]
fn a_reeling_bot_steers_away_from_a_burst_instead_of_bouncing_against_the_wall() {
    // Match index 461335. Backing straight up here puts the hunter against
    // the wall, where the swerve crosses the same spray boundary every swing.
    let mut sim = Sim::new(3_653_311_878, 4, 3);
    for a in &mut sim.actors { a.human = true; }
    sim.testbed_works(sim.gas.pipes[5].station, true, 1.0);
    let edge = v2(48.636, 64.023);
    let hunter = &mut sim.actors[5];
    hunter.human = false;
    hunter.native = false;
    hunter.pos = edge;
    hunter.vel = v2(0.04, 1.09);
    hunter.yaw = 4.85;
    sim.step();
    assert!(sim.actors[5].reeling());

    run(&mut sim, SPRAY_REEL + DT);
    let hunter = &sim.actors[5];
    assert!(!hunter.reeling(), "no second hit while the legs run backwards");
    assert!(!hunter.in_mist);
    assert_eq!(sim.gas.spray_at(hunter.pos), 0.0, "the hunter cleared even the thin fringe");
}

fn plant(sim: &mut Sim) -> V2 {
    let hunter = &mut sim.actors[3];
    hunter.native = false;
    hunter.set = 1.0;
    hunter.setting = true;
    hunter.pos = sim.nav.nearest(LIFT + v2(0.0, 9.0));
    run(sim, INCUBATE - 0.2);
    assert_eq!(sim.plant_site(3), None);
    run(sim, 0.3);
    sow(sim)
}

fn sow(sim: &mut Sim) -> V2 {
    let planted = sim.gas.spores.len();
    let (yaw, at) = (0..32).find_map(|k| {
        let yaw = k as f32 * 0.2;
        sim.actors[3].yaw = yaw;
        sim.plant_site(3).map(|site| (yaw, site))
    }).expect("a clear patch in the Shaft");
    sim.steer(3, Input { yaw, buttons: btn::FLARE, ..Input::default() });
    sim.step();
    assert_eq!(sim.gas.spores.len(), planted + 1);
    assert!(sim.actors[3].hidden());
    assert_eq!(sim.actors[3].incubation, 0.0);
    assert_eq!(sim.gas.spores[planted].gas.pos, at);
    sim.steer(3, Input { yaw, ..Input::default() });
    at
}

#[test]
fn a_bot_plants_beside_its_own_root_with_a_miner_walking_past() {
    let mut sim = shift();
    let first = plant(&mut sim);
    let hunter = sim.actors[3].pos;
    // Somebody paces up and down in full view, so it hears them and stays folded.
    let beat = sim.nav.nearest(hunter + (LIFT - hunter).norm() * 5.0);
    let pace = |sim: &mut Sim, seconds: f32| for k in 0..(seconds / DT) as u32 {
        let yaw = (hunter - sim.actors[0].pos).yaw();
        let x = if k / 20 % 2 == 0 { 1.0 } else { -1.0 };
        sim.steer(0, Input { yaw, mx: x, ..Input::default() });
        sim.step();
    };
    sim.actors[0].pos = beat;
    sim.actors[3].human = false;
    pace(&mut sim, 1.0);
    assert!(sim.actors[3].hidden());
    assert!(sim.actors[0].pos.dist(hunter) < 9.0);
    assert_eq!(sim.gas.spores.len(), 1);
    sim.actors[3].incubation = 1.0;
    pace(&mut sim, 4.0);
    assert_eq!(sim.gas.spores.len(), 2, "a second root in the same room is still worth a spray");
    let second = sim.gas.spores[1].gas.pos;
    assert_eq!(sim.map.sector_at(first), sim.map.sector_at(second));
    assert!(sim.gas.spores[0].stage > 0 && first.dist(second) >= SPORE_GAP);
}

fn spray(sim: &mut Sim, at: V2, slot: usize) {
    let miner = &mut sim.actors[slot];
    miner.pos = at;
    let yaw = (at - sim.actors[3].pos).yaw();
    sim.steer(slot, Input { yaw, buttons: btn::FIRE, ..Input::default() });
    sim.step();
    sim.steer(slot, Input { yaw, ..Input::default() });
    run(sim, SPRAY_CAST);
}

#[test]
fn each_bud_needs_one_unbroken_hide_but_roots_survive_it() {
    let mut sim = shift();
    let first = plant(&mut sim);
    run(&mut sim, INCUBATE * 0.8);
    assert!(sim.actors[3].incubation > 0.7);
    sim.steer(3, Input { buttons: btn::SET, ..Input::default() });
    sim.step();
    assert_eq!(sim.actors[3].incubation, 0.0);
    sim.steer(3, Input::default());
    run(&mut sim, 2.0);
    assert!(!sim.actors[3].hidden());
    sim.steer(3, Input { buttons: btn::SET, ..Input::default() });
    sim.step();
    sim.steer(3, Input::default());
    run(&mut sim, INCUBATE * 0.7);
    assert!(sim.actors[3].hidden());
    assert!(sim.actors[3].incubation < 0.71);
    assert!(sim.plant_site(3).is_none());
    run(&mut sim, INCUBATE * 0.5);
    let second = sow(&mut sim);
    assert!(second.dist(first) >= SPORE_GAP);
    run(&mut sim, INCUBATE + 0.2);
    assert_eq!(sim.actors[3].incubation, 1.0);
    sim.repel(3, 0);
    assert_eq!(sim.actors[3].incubation, 0.0, "spray spoils a ripe bud too");
    assert!(sim.plant_site(3).is_none());
    assert_eq!(sim.gas.spores.len(), 2);
    assert!(sim.gas.spores.iter().all(|s| s.stage > 0 && s.owner == 3));
    assert_eq!(sim.gas.spores[0].stage, 3);
}

#[test]
fn one_squeeze_per_stage_then_regrowth_unless_the_root_is_gone() {
    let mut sim = shift();
    run(&mut sim, 1.0);
    assert_eq!(sim.actors[3].incubation, 0.0, "no incubation bare");
    let at = plant(&mut sim);
    let count = |sim: &Sim| distances(&sim.map, at).iter().enumerate()
        .filter(|(i, _)| sim.gas.spores[0].gas.at(*i) > 0.0).count();
    let mut tiles = 0;
    run(&mut sim, CLOUD_CLEAR);
    for stage in 1..=3 {
        if stage > 1 { run(&mut sim, SPORE_GROW); }
        assert_eq!(sim.gas.spores[0].stage, stage);
        assert!((sim.gas.at(at) - SPORE_LEVEL[stage]).abs() < 0.001);
        let size = count(&sim);
        assert!(size > tiles);
        tiles = size;
    }
    spray(&mut sim, at, 0);
    run(&mut sim, MIST_LIFE);
    assert_eq!(sim.gas.spores[0].stage, 2, "lingering mist cannot spend a charge twice");
    assert!(count(&sim) < tiles);
    run(&mut sim, SPORE_GROW + SPORE_REST);
    assert_eq!(sim.gas.spores[0].stage, 3, "a surviving root grows back");
    spray(&mut sim, at, 0);
    spray(&mut sim, at, 1);
    spray(&mut sim, at, 1);
    assert_eq!(sim.gas.spores[0].stage, 0);
    assert!(sim.gas.spores[0].gas.level > 0.0, "the last fumes need to clear");
    run(&mut sim, SPORE_GROW + SPORE_REST);
    assert!(sim.gas.spores.is_empty());
    assert_eq!(sim.actors[0].charges + sim.actors[1].charges, 0);
}

#[test]
fn planting_and_prospective_aim_never_identify_a_prop_to_the_crew() {
    let mut sim = shift();
    let at = plant(&mut sim);
    let e = sim.events.iter().find(|e| e.what == What::Planted).unwrap();
    assert_eq!((e.a, e.b, e.pos), (0.0, 0.0, at));
    run(&mut sim, INCUBATE + 0.2);
    let view = |sim: &Sim, slot| {
        let mut buf = vec![];
        mimic_core::snapshot::write(sim, slot, sim.event_seq, &mut buf);
        buf
    };
    let miner = view(&sim, 0);
    let owner = view(&sim, 3);
    sim.actors[3].incubation = 0.0;
    sim.gas.spores[0].owner = usize::MAX;
    assert_eq!(miner, view(&sim, 0));
    assert_ne!(owner, view(&sim, 3));
}

#[test]
fn a_dead_grid_leaves_the_crew_in_the_dark_with_the_same_work_to_do() {
    let mut sim = shift();
    let s = (1..SECTORS).find(|&s| !sim.dark[s]).unwrap();
    sim.testbed_break(sim.map.receptacle(s).unwrap());
    run(&mut sim, SHORT_OUT + 1.0);
    assert!((0..SECTORS).all(|s| !sim.lamps_fed(s)));
    for (channel, power) in sim.power.into_iter().enumerate() {
        let expected = if channel == mimic_core::light::EMERGENCY { 1.0 } else { 0.0 };
        assert_eq!(power, expected, "lamp circuit {channel} after a short");
    }
    run(&mut sim, LIFT_ETA + 5.0);
    assert_eq!((sim.lift, sim.outcome), (Lift::Waiting, Outcome::Playing), "nothing comes down for them");
    // A machine needs no grid, and lights nothing.
    let machine = sim.map.machine(REFINERY).unwrap();
    sim.testbed_works(machine, false, 0.0);
    sim.gas.pipes[BASE].tap = 0.0;
    run(&mut sim, 1.0);
    assert!(sim.stock() > 0.0 && !sim.lamps_fed(REFINERY));
}

#[test]
fn the_dark_makes_hunters_worse_by_the_minute_and_light_still_holds_them() {
    let mut sim = shift();
    assert_eq!(sim.might(0.0), 0.0, "a grid that is up gives them nothing");
    let lit = sim.speeds(3).0;
    sim.grid = 0.0;
    run(&mut sim, 1.0);
    let (first, pace) = (sim.might(0.0), sim.speeds(3).0);
    assert!(first > 0.0 && pace > lit);
    run(&mut sim, 60.0);
    assert!(sim.might(0.0) > first);
    assert_eq!(sim.might(1.0), 0.0, "none of it helps one standing in a light");
}
