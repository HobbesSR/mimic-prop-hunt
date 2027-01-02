use mimic_core::dormant::Awake;
use mimic_core::map::{TILE, TX, TZ};
use mimic_core::math::{V2, v2};
use mimic_core::sim::{DT, Flare, Focus, Held, Input, Job, Sim, What, btn};
use mimic_core::tuning::{DRILL, FLARE_BURN, REACH, SHOVE_RECOVERY, SHOVE_STEPS, SPRAY_CAST, WALL_ESCAPE, WALL_WINDOW};
use mimic_core::workshop::Kit;

/// The standard shift as it was before the wall pin joined it.
const BEFORE: Awake = Awake(Awake::PLAYED.0 & !Awake::WALL_PIN.0);

const VICTIM: usize = 0;
const HUNTER: usize = 2;
const OTHER: usize = 3;

fn stage(wall: bool, enabled: bool) -> (Sim, V2) {
    let rules = if enabled { Awake::PLAYED } else { BEFORE };
    let mut sim = Sim::waking(42, 2, 2, rules);
    sim.dark.fill(true);
    sim.power.fill(0.0);
    sim.feed.fill(0.0);
    for actor in &mut sim.actors {
        actor.human = true;
        actor.alive = false;
        actor.lamp = false;
    }
    let (at, axis) = (0..TX * TZ)
        .flat_map(|i| {
            let p = v2((i % TX) as f32 * TILE, (i / TX) as f32 * TILE);
            (0..16).map(move |k| (p, V2::facing(k as f32 * std::f32::consts::TAU / 16.0)))
        })
        .find(|&(p, axis)| {
            let distance = sim.map.cast(p, axis, 3.0);
            let mut clear = sim.map.sd(p) > 0.8 && sim.map.sd(p - axis * 1.4) > 0.8;
            sim.map.near(p, 4.0, |_, _| clear = false);
            clear
                && sim.map.stations.iter().all(|s| s.pos.dist(p) > 5.0)
                && if wall {
                    (0.9..1.05).contains(&distance) && sim.map.normal(p + axis * (distance - 0.35)).dot(axis) < -0.8
                } else {
                    distance >= 3.0
                }
        })
        .expect("a clear test position");
    for (slot, pos, yaw) in [(VICTIM, at, (-axis).yaw()), (HUNTER, at - axis * 1.4, axis.yaw())] {
        let actor = &mut sim.actors[slot];
        actor.alive = true;
        actor.pos = pos;
        actor.yaw = yaw;
        actor.fuel = 100.0;
        sim.steer(slot, Input { yaw, ..Input::default() });
    }
    (sim, axis)
}

fn fire(sim: &mut Sim, hunter: usize, axis: V2, buttons: u32) {
    sim.steer(hunter, Input { yaw: axis.yaw(), buttons, ..Input::default() });
    sim.step();
}

fn run(sim: &mut Sim, seconds: f32) {
    for _ in 0..(seconds / DT).ceil() as usize {
        sim.step();
    }
}

fn hit_wall(sim: &mut Sim, axis: V2) {
    fire(sim, HUNTER, axis, btn::FIRE);
    assert!(sim.events.iter().any(|e| e.what == What::Shoved));
    run(sim, SHOVE_STEPS as f32 * DT + DT);
    assert!(
        sim.wall_time(VICTIM) > 0.0,
        "the skid must reach rock, position {:?}, distance {}, events {:?}",
        sim.actors[VICTIM].pos,
        sim.map.sd(sim.actors[VICTIM].pos),
        sim.events.iter().map(|e| e.what).collect::<Vec<_>>()
    );
}

#[test]
fn disabled_rule_preserves_the_frontal_guard() {
    let (mut sim, axis) = stage(true, false);
    fire(&mut sim, HUNTER, axis, btn::FIRE);
    assert_eq!(sim.actors[VICTIM].held, Held::No);
    assert!(!sim.events.iter().any(|e| e.what == What::Shoved || e.what == What::WallPin));
}

#[test]
fn rock_needs_two_fresh_strikes_and_a_pin_is_a_normal_grapple() {
    let (mut sim, axis) = stage(true, true);
    hit_wall(&mut sim, axis);
    run(&mut sim, SHOVE_RECOVERY + 0.1);
    assert_eq!(sim.actors[VICTIM].held, Held::No, "holding fire cannot strike twice");
    fire(&mut sim, HUNTER, axis, 0);
    fire(&mut sim, HUNTER, axis, btn::FIRE);
    assert_eq!(sim.actors[VICTIM].held, Held::Grappled(HUNTER));
    assert!(sim.events.iter().any(|e| e.what == What::WallPin));
    let rescuer_pos = sim.actors[HUNTER].pos - axis * 1.5;
    let rescuer = &mut sim.actors[1];
    rescuer.alive = true;
    rescuer.pos = rescuer_pos;
    sim.steer(1, Input { yaw: axis.yaw(), buttons: btn::FIRE, ..Input::default() });
    run(&mut sim, SPRAY_CAST + 0.1);
    assert_eq!(sim.actors[VICTIM].held, Held::No);
}

#[test]
fn open_floor_skids_without_making_a_wall_pin() {
    let (mut sim, axis) = stage(false, true);
    let start = sim.actors[VICTIM].pos;
    fire(&mut sim, HUNTER, axis, btn::FIRE);
    run(&mut sim, SHOVE_STEPS as f32 * DT + DT);
    assert!(sim.actors[VICTIM].pos.dist(start) > 0.5);
    assert_eq!(sim.wall_time(VICTIM), 0.0);
    assert!(!sim.events.iter().any(|e| e.what == What::WallHit));
}

#[test]
fn a_shove_knocks_the_drill_off_the_seam_until_a_fresh_press() {
    for wall in [false, true] {
        let (mut sim, axis) = stage(wall, true);
        let yaw = (-axis).yaw() + 0.4;
        let seam = sim.actors[VICTIM].pos + V2::facing(yaw) * if wall { 1.2 } else { 1.8 };
        sim.map.veins[0].pos = seam;
        let lumps = sim.map.veins[0].left;
        sim.actors[VICTIM].kit = Kit::Drill;
        let work = Input { yaw, pitch: -0.4, buttons: btn::USE, ..Input::default() };
        sim.steer(VICTIM, work);
        sim.step();
        assert_eq!(sim.actors[VICTIM].job, Job::Mine(0));

        fire(&mut sim, HUNTER, axis, btn::FIRE);
        assert!(sim.events.iter().any(|e| e.what == What::Shoved));
        assert_eq!(sim.actors[VICTIM].job, Job::None);
        if !wall {
            // Release straight away and try again before the seam leaves reach.
            sim.steer(VICTIM, Input { buttons: 0, ..work });
            sim.step();
            sim.steer(VICTIM, work);
            sim.step();
            assert_eq!(sim.actors[VICTIM].focus, Focus::Vein(0));
            assert_eq!(sim.actors[VICTIM].job, Job::None);
        }
        run(&mut sim, DRILL + SHOVE_STEPS as f32 * DT);
        assert_eq!(sim.map.veins[0].left, lumps);
        assert_eq!(sim.actors[VICTIM].job, Job::None);
        if wall {
            assert_eq!(sim.actors[VICTIM].focus, Focus::Vein(0));
            sim.steer(VICTIM, Input { buttons: 0, ..work });
            sim.step();
            sim.steer(VICTIM, work);
            sim.step();
            assert_eq!(sim.actors[VICTIM].job, Job::Mine(0));
        } else {
            assert!(sim.actors[VICTIM].pos.dist(seam) > REACH);
        }
    }
}

#[test]
fn recovery_is_shared_and_wall_window_expires_or_clears_on_movement() {
    let (mut sim, axis) = stage(true, true);
    hit_wall(&mut sim, axis);
    let hunter = sim.actors[HUNTER].clone();
    sim.actors[OTHER] = hunter;
    sim.actors[OTHER].pos = sim.actors[OTHER].pos - axis * 0.1;
    fire(&mut sim, OTHER, axis, btn::FIRE);
    assert_eq!(sim.actors[VICTIM].held, Held::No);
    assert_eq!(sim.events.iter().filter(|e| e.what == What::Shoved).count(), 1);
    let at = sim.actors[VICTIM].pos;
    sim.actors[VICTIM].pos = at + v2(-axis.z, axis.x) * (WALL_ESCAPE + 0.1);
    assert_eq!(sim.wall_time(VICTIM), 0.0);
    sim.actors[VICTIM].pos = at;
    run(&mut sim, WALL_WINDOW + DT);
    assert_eq!(sim.wall_time(VICTIM), 0.0);
}

#[test]
fn a_lamp_swung_up_on_the_attack_step_rejects_the_pounce() {
    let (mut sim, axis) = stage(false, true);
    sim.steer(VICTIM, Input { yaw: (-axis).yaw(), pitch: -0.35, buttons: btn::LAMP, ..Input::default() });
    fire(&mut sim, HUNTER, axis, btn::FIRE);
    assert_eq!(sim.actors[VICTIM].held, Held::No);
    assert!(
        sim.events.iter().any(|e| e.what == What::Dazzled),
        "lamp {}, light {:?}, events {:?}",
        sim.actors[VICTIM].lamp,
        sim.pounce_light(HUNTER),
        sim.events.iter().map(|e| e.what).collect::<Vec<_>>()
    );
}

#[test]
fn spray_interrupts_a_skid() {
    let (mut sim, axis) = stage(true, true);
    sim.actors[1].alive = true;
    sim.actors[1].pos = sim.actors[HUNTER].pos - axis * 1.5;
    sim.steer(1, Input { yaw: axis.yaw(), buttons: btn::FIRE, ..Input::default() });

    fire(&mut sim, HUNTER, axis, btn::FIRE);
    run(&mut sim, 0.25);
    assert!(sim.events.iter().any(|e| e.what == What::Shoved));
    assert!(sim.events.iter().any(|e| e.what == What::Spray));
    assert_eq!(sim.wall_time(VICTIM), 0.0);
    assert!(!sim.events.iter().any(|e| e.what == What::WallHit));
}

#[test]
fn bright_stationary_light_rejects_a_frontal_strike() {
    let (mut sim, axis) = stage(false, true);
    let pos = sim.actors[HUNTER].pos;
    for _ in 0..4 {
        sim.flares.push(Flare { pos, y: 0.05, vel: V2::default(), vy: 0.0, left: FLARE_BURN });
    }
    fire(&mut sim, HUNTER, axis, btn::FIRE);
    assert!(sim.events.iter().any(|e| e.what == What::Dazzled));
    assert_eq!(sim.actors[VICTIM].held, Held::No);
}

/// Floor with rock close by on at least half the compass and a way in from the front.
fn corners(sim: &Sim) -> Vec<V2> {
    let mut found: Vec<V2> = vec![];
    for i in 0..TX * TZ {
        let p = v2(((i % TX) as f32 + 0.5) * TILE, ((i / TX) as f32 + 0.5) * TILE);
        if !(0.36..0.6).contains(&sim.map.sd(p)) || found.iter().any(|q| q.dist(p) < 8.0) { continue; }
        let rock: Vec<f32> = (0..16).map(|k| sim.map.cast(p, V2::facing(k as f32 * std::f32::consts::TAU / 16.0), 4.0)).collect();
        let mut clear = true;
        sim.map.near(p, 1.2, |_, _| clear = false);
        if clear && rock.iter().filter(|&&d| d < 1.3).count() >= 8 && rock.iter().any(|&d| d > 3.5) { found.push(p); }
    }
    found
}

/// The last miner backs into a corner, dry and with the lamp off, and keeps turning to face the hunter.
#[test]
fn a_miner_without_a_light_cannot_hold_a_dark_corner() {
    let caught = |seed: u32, at: V2, rules: Awake| {
        let mut sim = Sim::waking(seed, 1, 1, rules);
        sim.actors[0].human = true;
        sim.actors[0].pos = at;
        sim.actors[0].charges = 0;
        sim.actors[1].pos = sim.nav.nearest(at + V2::facing(2.1) * 4.0);
        for tick in 0..(60.0 / DT) as u32 {
            let yaw = (sim.actors[1].pos - sim.actors[0].pos).yaw();
            sim.steer(0, Input { seq: tick, yaw, ..Input::default() });
            sim.step();
            if sim.actors[0].held != Held::No { return true; }
        }
        false
    };
    let places: Vec<_> = [7, 42].into_iter()
        .flat_map(|seed| corners(&Sim::new(seed, 1, 1)).into_iter().step_by(4).map(move |at| (seed, at))).collect();
    assert!(places.iter().all(|&(seed, at)| !caught(seed, at, BEFORE)), "a guard alone used to be enough");
    // A hunter can wander off or find the lights on. Those it does press must not be safe.
    let pinned = places.iter().filter(|&&(seed, at)| caught(seed, at, Awake::PLAYED)).count();
    assert!(pinned >= 3, "only {pinned} of {} corners", places.len());
}
