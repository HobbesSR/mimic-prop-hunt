//! Pulling somebody out of a hunter's arms by hand.
use mimic_core::map::{LIFT, LIFT_HALF};
use mimic_core::math::*;
use mimic_core::pull::*;
use mimic_core::sim::*;
use mimic_core::tuning::*;

const AT: V2 = V2 { x: LIFT.x, z: LIFT.z + 6.0 };

/// Three miners with empty cans, the last in the arms of a hunter, and the first two beside them.
fn stage() -> (Sim, usize, usize) {
    let mut sim = Sim::new(7919 + 13, 3, 1);
    let (m, v) = (3, 2);
    for a in &mut sim.actors { (a.human, a.charges) = (true, 0); }
    sim.actors[m].pos = AT;
    sim.actors[v].pos = AT + v2(0.0, HAUL_GAP);
    sim.actors[0].pos = AT + v2(0.4, HAUL_GAP + 0.9);
    sim.actors[1].pos = AT + v2(-0.9, HAUL_GAP + 0.6);
    sim.grapple(m, v, false);
    (sim, m, v)
}

fn tap(sim: &mut Sim, i: usize) {
    sim.actors[i].input.buttons = 0;
    sim.step();
    sim.actors[i].input.buttons = btn::USE;
    sim.step();
    sim.actors[i].input.buttons = 0;
}

/// Hold the weak side where a test wants it, as the hunter sees it, with an even deal.
fn set(sim: &mut Sim, m: usize, at: f32) {
    let tug = sim.actors[m].tug.as_mut().unwrap();
    (tug.at, tug.to, tug.luck, tug.deal, tug.t, tug.twist) = (at, at, 1.0, 1.0, 9.0, 0.0);
}

/// Swing this player so far to the hunter's right.
fn swing(sim: &mut Sim, i: usize, to: f32) {
    let (m, v) = (3, 2);
    sim.actors[i].input.yaw = swing_to(sim.straight(i, m, v), to * sim.mirror(i, m, v));
}

fn hold(sim: &Sim, m: usize) -> f32 {
    sim.actors[m].tug.unwrap().hold
}

fn tug(at: f32, twist: f32) -> Tug {
    Tug { hold: 1.0, at, to: at, luck: 1.0, deal: 1.0, t: 9.0, beat: 9.0, twist, base: 0.0 }
}

#[test]
fn light_on_the_hunter_widens_the_weak_side() {
    let widths: Vec<f32> = (0..=10).map(|k| tug(0.0, 0.0).half(k as f32 / 10.0)).collect();
    assert!(widths.windows(2).all(|w| w[1] > w[0]), "{widths:?}");
    assert!(widths[0] < 0.25 && widths[10] > 0.6, "the dark is the hunter's and the light the crew's: {widths:?}");
    // Luck stretches it, and there is always something for each side.
    for luck in [LUCK_LEAST, LUCK_MOST] {
        for light in [0.0, 0.5, 1.0] {
            assert!((GIVE_LEAST..=GIVE_MOST).contains(&Tug { luck, ..tug(0.0, 0.0) }.half(light)));
        }
    }
}

#[test]
fn a_pull_counts_most_in_the_middle_and_a_wrench_moves_it() {
    let t = tug(0.3, 0.0);
    assert!(t.read(0.3, 0.5) > 0.99);
    assert!((0.0..0.1).contains(&t.read(0.3 + t.half(0.5) * 0.95, 0.5)) && t.read(0.3 + t.half(0.5) * 1.05, 0.5) < 0.0);
    assert!(tug(0.3, -1.0).centre() < 0.3 - 0.9 * TWIST, "the hunter drags it off");
    assert!(tug(0.9, 1.0).centre() <= 1.0 && tug(-0.9, -1.0).centre() >= -1.0, "and never out of reach");
}

#[test]
fn hands_need_the_open_gate_but_spray_passes_through_the_mesh() {
    for side in [v2(-1.0, 0.0), v2(0.0, 1.0)] {
        let (mut sim, m, v) = stage();
        let panel = LIFT + side * LIFT_HALF;
        sim.actors[0].pos = panel - side * 0.8;
        sim.actors[v].pos = panel + side * 0.8;
        sim.actors[m].pos = sim.actors[v].pos + side * HAUL_GAP;
        sim.actors[m].input.yaw = (side * -1.0).yaw();
        assert_eq!(sim.can_pull(0), None, "closed cage");

        sim.lift = Lift::Open(LIFT_HOLD);
        if side.z > 0.0 {
            assert_eq!(sim.can_pull(0), Some(v));
            tap(&mut sim, 0);
            assert_eq!(sim.actors[0].job, Job::Pull(v));
        } else {
            assert_eq!(sim.can_pull(0), None, "side wall");
            sim.actors[0].charges = 1;
            sim.steer(0, Input { buttons: btn::FIRE, yaw: side.yaw(), ..Input::default() });
            for _ in 0..(0.3 / DT) as usize { sim.step(); }
            assert!(sim.actors[v].free() && sim.actors[m].repelled > 0.0);
        }
    }
}

#[test]
fn pulling_the_way_they_give_opens_the_arms_and_the_other_way_shuts_them() {
    let (mut sim, m, v) = stage();
    assert_eq!(sim.can_pull(0), Some(v));
    tap(&mut sim, 0);
    assert_eq!(sim.actors[0].job, Job::Pull(v));
    let after = |sim: &mut Sim, to: f32| {
        sim.actors[m].tug.as_mut().unwrap().hold = 0.6;
        for _ in 0..30 { set(sim, m, 0.7); swing(sim, 0, to); sim.step(); }
        hold(sim, m)
    };
    assert!(after(&mut sim, 0.7) < 0.5);
    assert!(after(&mut sim, -0.7) > 0.6);
    // Turning right round is no more than leaning as far as you can.
    sim.actors[0].input.yaw += 2.0;
    sim.step();
    assert!(sim.lean(0, m, v).abs() <= 1.0);
}

#[test]
fn everybody_sees_the_same_side_give_from_where_they_stand() {
    let (mut sim, m, v) = stage();
    tap(&mut sim, 0);
    set(&mut sim, m, 0.6);
    // The puller and the victim both face the hunter, so its right is their left.
    assert_eq!([m, 0, v].map(|i| sim.mirror(i, m, v)), [1.0, -1.0, -1.0]);
    // Somebody who looks the way the victim is being dragged is pulling the right way.
    let axis = (sim.actors[v].pos - sim.actors[m].pos).norm();
    let dragged = sim.actors[v].pos + v2(-axis.z, axis.x) * 0.3;
    sim.actors[0].input.yaw = (dragged - sim.actors[0].pos).yaw();
    sim.step();
    let lean = sim.lean(0, m, v) * sim.mirror(0, m, v);
    assert!(lean > 0.2, "{lean}");
}

#[test]
fn a_hunter_wrenches_its_catch_away_from_the_pull() {
    let (mut sim, m, _) = stage();
    tap(&mut sim, 0);
    let after = |sim: &mut Sim, to: f32| {
        set(sim, m, 0.0);
        sim.actors[m].tug.as_mut().unwrap().hold = 0.6;
        for _ in 0..60 { swing(sim, 0, 0.6); swing(sim, m, to); sim.step(); sim.actors[m].tug.as_mut().unwrap().t = 9.0; }
        hold(sim, m)
    };
    let (away, along) = (after(&mut sim, -1.0), after(&mut sim, 1.0));
    assert!(away > 0.6 && along < 0.5, "{away} and {along}");
}

#[test]
fn whoever_wins_the_pull_gets_the_credit_and_the_hunter_is_not_sprayed() {
    for (pullers, winner) in [(1, 0), (2, 0), (2, 1)] {
        let (mut sim, m, v) = stage();
        for i in 0..pullers { tap(&mut sim, i); }
        set(&mut sim, m, 0.5);
        // Only the winner is dead centre on the deciding step.
        for i in 0..pullers {
            assert_eq!(sim.actors[i].job, Job::Pull(v));
            swing(&mut sim, i, if i == winner { 0.5 } else { 0.4 });
        }
        sim.actors[m].tug.as_mut().unwrap().hold = 0.001;
        let from = sim.event_seq;
        sim.step();
        assert_eq!((sim.actors[v].held, sim.actors[m].grip), (Held::No, Grip::Open));
        assert!(sim.actors[m].tug.is_none() && sim.actors[v].breakaway(sim.tick) > 0.0);
        let freed = sim.events.iter().find(|e| e.seq > from && e.what == What::Freed).unwrap();
        assert_eq!((freed.a, freed.b), (v as f32, winner as f32));
        assert_eq!(sim.actors[winner].stats[2], 1.0);
        assert_eq!(sim.actors[1 - winner].stats[2], 0.0);
        assert_eq!(sim.actors[m].repelled, 0.0);
        assert!(sim.actors[m].cooldown > 0.0);
        sim.step();
        assert!(sim.actors[..pullers].iter().all(|a| a.job == Job::None));
    }
}

#[test]
fn a_hunter_eats_slowly_while_it_is_pulled_at_and_the_hold_comes_back() {
    let meal = |pulling: bool| {
        let (mut sim, m, v) = stage();
        if pulling { tap(&mut sim, 0); }
        let start = sim.time;
        while sim.actors[v].alive {
            // Nothing opens the arms, so only the meal can end it.
            if let Some(tug) = &mut sim.actors[m].tug { tug.hold = 1.0; }
            sim.step();
        }
        sim.time - start
    };
    assert!(meal(true) > meal(false) * 1.6);
    let (mut sim, m, _) = stage();
    tap(&mut sim, 0);
    sim.actors[m].tug.as_mut().unwrap().hold = 0.5;
    // Sidestepping is not letting go. Backing off is.
    swing(&mut sim, 0, 1.0);
    for mx in [-1.0, 1.0] { sim.actors[0].input.mx = mx; sim.step(); }
    assert!(sim.actors[0].job.pulling());
    sim.actors[m].tug.as_mut().unwrap().hold = 0.5;
    (sim.actors[0].input.mx, sim.actors[0].input.mz) = (0.0, -1.0);
    sim.step();
    sim.step();
    assert_eq!(sim.actors[0].job, Job::None);
    assert!(hold(&sim, m) > 0.5);
    for _ in 0..(2.5 / DT) as usize { sim.actors[0].input.mz = 0.0; sim.step(); }
    assert!(sim.actors[m].tug.is_none(), "it has them fast again");
}

#[test]
fn it_takes_both_hands_and_somebody_who_is_pinned() {
    let (mut sim, _, v) = stage();
    sim.actors[0].cells = 1;
    assert_eq!(sim.can_pull(0), None);
    sim.actors[0].cells = 0;
    sim.actors[0].pos = AT + v2(0.0, HAUL_GAP + PULL_REACH + 0.3);
    assert_eq!(sim.can_pull(0), None);
    assert_eq!(sim.can_pull(1), Some(v));
    assert_eq!(sim.can_pull(v), None);
    // A second pair of hands joins the same contest.
    let (mut sim, m, v) = stage();
    tap(&mut sim, 0);
    tap(&mut sim, 1);
    assert_eq!((sim.pullers(v), sim.contest(0), sim.contest(1), sim.contest(v)), (2, Some(m), Some(m), Some(m)));
}

#[test]
fn snapshots_name_the_victim_the_helper_actually_pulls() {
    let mut sim = Sim::new(7932, 4, 2);
    let (helper, other, victim, bystander, hunter, other_hunter) = (0, 1, 2, 3, 4, 5);
    for a in &mut sim.actors { (a.human, a.charges) = (true, 0); }
    sim.actors[hunter].pos = AT;
    sim.actors[victim].pos = AT + v2(0.0, HAUL_GAP);
    sim.actors[helper].pos = AT + v2(0.4, HAUL_GAP + 0.9);
    sim.actors[bystander].pos = AT + v2(-0.9, HAUL_GAP + 0.6);
    sim.grapple(hunter, victim, false);
    tap(&mut sim, helper);
    assert_eq!(sim.actors[helper].job, Job::Pull(victim));

    sim.actors[other].pos = sim.actors[helper].pos + v2(0.1, 0.0);
    sim.actors[other_hunter].pos = sim.actors[other].pos + v2(0.0, -HAUL_GAP);
    sim.grapple(other_hunter, other, false);
    assert!(sim.actors[helper].pos.dist(sim.actors[other].pos) < sim.actors[helper].pos.dist(sim.actors[victim].pos));

    let partner = |sim: &Sim, viewer: usize, actor: usize| {
        let mut out = vec![];
        mimic_core::snapshot::write(sim, viewer, 0, &mut out);
        let (rows, _) = out[mimic_core::snapshot::FIXED_FIELDS..].as_chunks::<30>();
        let actors = &rows[..out[24] as usize];
        actors.iter().find(|row| row[0] == actor as f32).unwrap()[21]
    };
    for viewer in [helper, bystander] {
        assert_eq!(partner(&sim, viewer, helper), victim as f32);
        assert_eq!(partner(&sim, viewer, victim), hunter as f32);
        assert_eq!(partner(&sim, viewer, hunter), victim as f32);
        assert_eq!(partner(&sim, viewer, other), other_hunter as f32);
    }
    sim.actors[helper].pos = AT + v2(0.0, HAUL_GAP + PULL_REACH + 1.0);
    sim.step();
    sim.step();
    assert_eq!(sim.actors[helper].job, Job::None);
    assert_eq!(partner(&sim, bystander, helper), -1.0);
}

#[test]
fn the_light_decides_most_pulls_between_bots() {
    // The same people, the same places and the same hands. Only the light on the hunter differs.
    let won = |light: f32| {
        (0..30).filter(|k| {
            let (mut sim, m, v) = stage();
            sim.rng = Rng::new(k * 7919 + 5);
            for i in [0, m] { sim.actors[i].human = false; }
            while sim.actors[v].alive {
                sim.actors[m].exposure = light;
                if sim.actors[v].held == Held::No { return true; }
                sim.step();
            }
            false
        }).count()
    };
    let (dark, lit) = (won(0.0), won(0.8));
    assert!(dark < 12 && lit > 24, "{dark} in the dark and {lit} in the light, of 30");
}
