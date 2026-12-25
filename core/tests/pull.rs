//! Pulling somebody out of a hunter's arms by hand.
use mimic_core::map::LIFT;
use mimic_core::math::*;
use mimic_core::pull::Tug;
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

/// Hold the needle and the patch where a test wants them, with an even deal.
fn set(sim: &mut Sim, m: usize, needle: f32, at: f32) {
    let tug = sim.actors[m].tug.as_mut().unwrap();
    (tug.at, tug.luck, tug.len, tug.t, tug.struck) = (at, 1.0, 1.5, needle * 1.5, 0);
}

fn hold(sim: &Sim, m: usize) -> f32 {
    sim.actors[m].tug.unwrap().hold
}

#[test]
fn light_on_the_hunter_widens_the_crews_part() {
    let mut tug = Tug { hold: 1.0, swing: 1, t: 0.0, len: 1.5, at: 0.5, luck: 1.0, struck: 0 };
    let wide = |tug: &Tug, light| { let (a, b) = tug.patch(light); b - a };
    let widths: Vec<f32> = (0..=10).map(|k| wide(&tug, k as f32 / 10.0)).collect();
    assert!(widths.windows(2).all(|w| w[1] > w[0]), "{widths:?}");
    assert!(widths[0] < 0.25 && widths[10] > 0.6, "the dark is the hunter's and the light the crew's: {widths:?}");
    // Luck moves it and stretches it, and it always stays on the dial with something for each side.
    for k in 0..200 {
        (tug.at, tug.luck) = (k as f32 / 199.0, if k % 2 == 0 { LUCK_LEAST } else { LUCK_MOST });
        for light in [0.0, 0.5, 1.0] {
            let (a, b) = tug.patch(light);
            assert!(a >= SWING_REST - 1e-4 && b <= 1.0 + 1e-4 && b - a >= LIT_LEAST - 1e-4 && b - a <= LIT_MOST + 1e-4);
        }
    }
}

#[test]
fn the_middle_of_your_part_counts_most() {
    let tug = |t: f32| Tug { hold: 1.0, swing: 1, t, len: 1.0, at: 0.5, luck: 1.0, struck: 0 };
    let (from, to) = tug(0.0).patch(0.5);
    let middle = (from + to) / 2.0;
    assert!(tug(middle).read(0.5) == (true, tug(middle).read(0.5).1) && tug(middle).read(0.5).1 > 0.99);
    assert!(tug(from + 0.01).read(0.5).0 && tug(from + 0.01).read(0.5).1 < 0.1);
    assert!(!tug(from - 0.01).read(0.5).0, "the rest is the hunter's");
}

#[test]
fn a_good_heave_opens_the_grip_and_a_bad_one_closes_it() {
    let (mut sim, m, v) = stage();
    assert_eq!(sim.can_pull(0), Some(v));
    tap(&mut sim, 0);
    assert_eq!(sim.actors[0].job, Job::Pull(v));
    sim.actors[m].tug.as_mut().unwrap().hold = 0.7;
    // Into the hunter's part, then into the crew's.
    set(&mut sim, m, 0.3, 0.8);
    tap(&mut sim, 0);
    let worse = hold(&sim, m);
    assert!(worse > 0.7);
    // One go each swing, whatever is pressed.
    for _ in 0..5 { tap(&mut sim, 0); }
    assert_eq!(hold(&sim, m), worse);
    let (from, to) = { set(&mut sim, m, 0.5, 0.5); sim.actors[m].tug.unwrap().patch(sim.actors[m].exposure) };
    set(&mut sim, m, (from + to) / 2.0 - 0.02, 0.5);
    tap(&mut sim, 0);
    assert!(hold(&sim, m) < worse - 0.2);
}

#[test]
fn a_hunter_clenches_in_the_dark_part_and_burns_in_the_lit_one() {
    let (mut sim, m, _) = stage();
    tap(&mut sim, 0);
    sim.actors[m].tug.as_mut().unwrap().hold = 0.5;
    set(&mut sim, m, 0.3, 0.9);
    tap(&mut sim, m);
    let tighter = hold(&sim, m);
    assert!(tighter > 0.5);
    let (from, to) = { set(&mut sim, m, 0.5, 0.5); sim.actors[m].tug.unwrap().patch(sim.actors[m].exposure) };
    set(&mut sim, m, (from + to) / 2.0 - 0.02, 0.5);
    tap(&mut sim, m);
    assert!(hold(&sim, m) < tighter);
}

#[test]
fn whoever_wins_the_pull_gets_the_credit_and_the_hunter_is_not_sprayed() {
    let (mut sim, m, v) = stage();
    tap(&mut sim, 0);
    let (from, to) = sim.actors[m].tug.unwrap().patch(sim.actors[m].exposure);
    sim.actors[m].tug.as_mut().unwrap().hold = 0.05;
    let at = sim.actors[m].tug.unwrap().at;
    set(&mut sim, m, (from + to) / 2.0 - 0.02, at);
    sim.actors[m].tug.as_mut().unwrap().hold = 0.05;
    let from = sim.event_seq;
    tap(&mut sim, 0);
    assert_eq!((sim.actors[v].held, sim.actors[m].grip), (Held::No, Grip::Open));
    assert!(sim.actors[m].tug.is_none() && sim.actors[v].breakaway(sim.tick) > 0.0);
    assert!(sim.events.iter().any(|e| e.seq > from && e.what == What::Freed && (e.a, e.b) == (v as f32, 0.0)));
    assert_eq!(sim.actors[0].stats[2], 1.0);
    assert_eq!(sim.actors[m].repelled, 0.0);
    assert!(sim.actors[m].cooldown > 0.0);
    sim.step();
    assert_eq!(sim.actors[0].job, Job::None);
}

#[test]
fn a_hunter_eats_slowly_while_it_is_pulled_at_and_the_hold_comes_back() {
    let meal = |pulling: bool| {
        let (mut sim, m, v) = stage();
        if pulling { tap(&mut sim, 0); }
        let start = sim.time;
        while sim.actors[v].alive {
            // Neither side strikes, so only the meal can end it.
            if let Some(tug) = &mut sim.actors[m].tug { tug.hold = 1.0; }
            sim.step();
        }
        sim.time - start
    };
    assert!(meal(true) > meal(false) * 1.6);
    let (mut sim, m, _) = stage();
    tap(&mut sim, 0);
    sim.actors[m].tug.as_mut().unwrap().hold = 0.5;
    // Walk away and it lets go.
    let away = sim.actors[0].pos - sim.actors[2].pos;
    (sim.actors[0].input.yaw, sim.actors[0].input.mz) = (away.yaw(), 1.0);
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
    sim.actors[0].core = true;
    assert_eq!(sim.can_pull(0), None);
    sim.actors[0].core = false;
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
