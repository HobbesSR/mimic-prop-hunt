//! A controlled encounter without bot decisions. The mine, target and attacker's aim stay fixed.
use mimic_core::map::*;
use mimic_core::math::*;
use mimic_core::sim::*;
use mimic_core::tuning::*;

const MINER: usize = 0;
const HUNTER: usize = 1;

fn stage(flare: bool, hide: bool) -> Sim {
    let mut sim = Sim::new(42, 1, 1);
    sim.dark.fill(true);
    let at = (0..TX * TZ)
        .map(|i| v2((i % TX) as f32 * TILE, (i / TX) as f32 * TILE))
        .find(|&p| {
            let mut clear = sim.map.sd(p) > 2.6 && p.dist(LIFT) > 25.0;
            sim.map.near(p, 4.0, |_, _| clear = false);
            clear
        })
        .expect("an open stretch of floor");
    for a in &mut sim.actors {
        a.human = true;
    }
    sim.actors[MINER].pos = at + v2(0.0, 1.7);
    sim.actors[HUNTER].pos = at;
    if flare {
        sim.flares.push(Flare { pos: at, y: 0.1, vel: V2::default(), vy: 0.0, left: FLARE_BURN });
    }
    for _ in 0..60 {
        sim.step();
    }
    let hunter = &mut sim.actors[HUNTER];
    hunter.kind = CRATE;
    hunter.setting = hide;
    hunter.set = if hide { 1.0 } else { 0.0 };
    assert_eq!(hunter.light > BRIGHT, flare);
    sim
}

fn sweep(flare: bool, hide: bool) {
    let mut sim = stage(flare, hide);
    let actors = sim.actors.clone();
    let mut front = 0;
    let mut rear = 0;
    for degree in 0..360 {
        // Half-degree offsets keep the two side boundaries unambiguous.
        let yaw = (degree as f32 + 0.5).to_radians();
        sim.actors.clone_from(&actors);
        sim.steer(MINER, Input { yaw, ..Input::default() });
        sim.steer(HUNTER, Input { yaw: std::f32::consts::PI, buttons: btn::FIRE, ..Input::default() });
        sim.step();
        if matches!(sim.actors[MINER].held, Held::Snared(_)) {
            if yaw.cos() > 0.0 {
                front += 1;
            } else {
                rear += 1;
            }
        }
    }
    println!("hidden {hide}, flare {flare}: frontal {front}/180, rear {rear}/180");
}

fn return_after_spray(turn_away: bool) {
    let mut sim = stage(false, false);
    sim.steer(MINER, Input { buttons: btn::FIRE, ..Input::default() });
    let mut hit = None;
    for tick in 0..900 {
        if hit == Some(sim.tick) {
            let yaw = if turn_away { std::f32::consts::PI } else { 0.0 };
            sim.steer(MINER, Input { yaw, ..Input::default() });
        }
        let toward = sim.actors[MINER].pos - sim.actors[HUNTER].pos;
        let buttons = if tick % 2 == 0 && hit.is_some() { btn::FIRE } else { 0 };
        let mz = if toward.len() > 1.5 { 1.0 } else { 0.0 };
        sim.steer(HUNTER, Input { yaw: toward.yaw(), mz, buttons, ..Input::default() });
        sim.step();
        if sim.actors[HUNTER].repelled > 0.0 {
            hit.get_or_insert(sim.tick);
        }
        if !sim.actors[MINER].free() {
            let delay = (sim.tick - hit.unwrap()) as f32 * DT;
            println!("turn away {turn_away}: snared {delay:.2}s after spray");
            return;
        }
    }
    assert!(hit.is_some());
    println!("turn away {turn_away}: no snare within 15s");
}

fn main() {
    sweep(false, false);
    sweep(false, true);
    sweep(true, false);
    return_after_spray(false);
    return_after_spray(true);
}
