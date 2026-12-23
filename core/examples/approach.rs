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
            // Keep an open lane behind the hunter for an actual retreat.
            p.dist(LIFT) > 25.0 && [0.0, -3.0, -6.0].iter().all(|&z| {
                let at = p + v2(0.0, z);
                let mut clear = sim.map.sd(at) > 2.6;
                sim.map.near(at, 3.0, |_, _| clear = false);
                clear
            })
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
    hunter.native = false;
    hunter.setting = hide;
    hunter.set = if hide { 1.0 } else { 0.0 };
    assert_eq!(hunter.glare > SEAR, flare);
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
        // A committed rise finishes before there can be a snare.
        while matches!(sim.actors[HUNTER].job, Job::Spring { .. }) {
            sim.step();
        }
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

fn return_after_spray(turn_away: bool, retreat: bool) {
    let mut sim = stage(false, false);
    sim.steer(MINER, Input { buttons: btn::FIRE, ..Input::default() });
    let mut hit = None;
    let mut ready = None;
    let mut far = 0.0f32;
    let mut returns = vec![];
    for tick in 0..2400 {
        if hit == Some(sim.tick) {
            let yaw = if turn_away { std::f32::consts::PI } else { 0.0 };
            sim.steer(MINER, Input { yaw, ..Input::default() });
        }
        let toward = sim.actors[MINER].pos - sim.actors[HUNTER].pos;
        far = far.max(toward.len());
        let buttons = if tick % 2 == 0 && hit.is_some() { btn::FIRE } else { 0 };
        let backing = retreat && sim.actors[HUNTER].seized();
        let mz = if backing && toward.len() < 6.0 {
            -1.0
        } else if !backing && toward.len() > 1.5 {
            1.0
        } else {
            0.0
        };
        sim.steer(HUNTER, Input { yaw: toward.yaw(), mz, buttons, ..Input::default() });
        let before = sim.event_seq;
        sim.step();
        if let Some(start) = hit && sim.events.iter().any(|e| e.seq > before && e.what == What::Misted) {
            returns.push((sim.tick - start) as f32 * DT);
        }
        if sim.actors[HUNTER].seized() {
            hit.get_or_insert(sim.tick);
        } else if let Some(start) = hit {
            ready.get_or_insert((sim.tick - start) as f32 * DT);
        }
        if !sim.actors[MINER].free() {
            let delay = (sim.tick - hit.unwrap()) as f32 * DT;
            println!("turn away {turn_away}, retreat {retreat}: furthest {far:.1}m, ready {:.2}s, snared {delay:.2}s after spray, re-entry {returns:.2?}", ready.unwrap());
            return;
        }
    }
    assert!(hit.is_some());
    let recovery = ready.map_or("still sprayed".to_string(), |time| format!("ready {time:.2}s"));
    println!("turn away {turn_away}, retreat {retreat}: furthest {far:.1}m, {recovery}, no snare within 40s, re-entry {returns:.2?}");
}

fn flare_window() {
    // Independent trials. Switch off the flare at 3s and keep the target in reach.
    let mut grabs = String::new();
    for attack in (0..=300).step_by(15) {
        let mut sim = stage(false, false);
        let pos = sim.actors[HUNTER].pos;
        sim.steer(MINER, Input { yaw: std::f32::consts::PI, ..Input::default() });
        sim.flares.push(Flare { pos, y: 0.1, vel: V2::default(), vy: 0.0, left: FLARE_BURN });
        for tick in 0..=attack {
            if tick == 180 {
                sim.flares.clear();
            }
            let buttons = if tick == attack { btn::FIRE } else { 0 };
            sim.steer(HUNTER, Input { yaw: std::f32::consts::PI, buttons, ..Input::default() });
            sim.step();
        }
        grabs.push(if sim.actors[MINER].free() { '-' } else { 'X' });
    }
    println!("rear grab every 0.25s through 5s, flare out at 3s: {grabs}");
}

#[derive(Debug, Clone, Copy)]
enum Tactic {
    Charge,
    SetInView,
    Circle,
    CircleWatched,
}

fn challenge(tactic: Tactic) {
    let mut sim = stage(false, false);
    let centre = sim.actors[HUNTER].pos;
    sim.actors[MINER].pos = centre;
    sim.actors[HUNTER].pos = centre - v2(0.0, 1.7);
    let mut nearest = 1.7f32;
    let mut arc = 0.0f32;
    let mut ever_set = false;
    for tick in 0..240 {
        let offset = sim.actors[HUNTER].pos - centre;
        nearest = nearest.min(offset.len());
        let guard = if matches!(tactic, Tactic::CircleWatched) { offset.yaw() } else { 0.0 };
        sim.steer(MINER, Input { yaw: guard, ..Input::default() });
        let mut input = Input { yaw: (-offset).yaw(), buttons: if tick % 2 == 0 { btn::FIRE } else { 0 }, ..Input::default() };
        match tactic {
            Tactic::Charge => {
                // Keep running straight through the miner, then turn back.
                if offset.z < 0.8 {
                    input.yaw = std::f32::consts::PI;
                    input.mz = 1.0;
                }
            }
            Tactic::SetInView => {
                if tick < 60 {
                    input.buttons = if tick == 0 { btn::SET } else { 0 };
                }
            }
            Tactic::Circle | Tactic::CircleWatched => {
                arc = (arc + DT * 1.55).min(std::f32::consts::PI);
                let point = v2(arc.sin(), -arc.cos()) * 1.45;
                let dir = (point - offset).norm();
                let facing = V2::facing(input.yaw);
                input.mx = dir.dot(facing.perp());
                input.mz = dir.dot(facing);
            }
        }
        sim.steer(HUNTER, input);
        sim.step();
        ever_set |= sim.actors[HUNTER].hidden();
        if !sim.actors[MINER].free() {
            println!("{tactic:?}: snared at {:.2}s, nearest {nearest:.2}m, set {ever_set}", (tick + 1) as f32 * DT);
            return;
        }
    }
    println!("{tactic:?}: stood firm for 4s, nearest {nearest:.2}m, set {ever_set}");
}

fn backpedal() {
    for (action, mx, mz) in [("idle", 0.0, 0.0), ("into spray", 0.0, 1.0), ("left", -1.0, 0.0), ("right", 1.0, 0.0)] {
        let mut sim = stage(false, false);
        let origin = sim.actors[HUNTER].pos;
        let yaw = (sim.actors[MINER].pos - origin).yaw();
        sim.repel(HUNTER, MINER);
        sim.steer(HUNTER, Input { yaw, mx, mz, ..Input::default() });
        let start = sim.tick;
        while sim.actors[HUNTER].reeling() {
            sim.step();
        }
        let offset = sim.actors[HUNTER].pos - origin;
        let duration = (sim.tick - start) as f32 * DT;
        println!("impact {action}, {duration:.2}s: back {:.2}m, sideways {:.2}m", -offset.z, offset.x);
    }
}

fn steering_probe(sprayed: bool, forward: bool) {
    let mut sim = stage(false, false);
    let origin = sim.actors[HUNTER].pos;
    if sprayed {
        sim.repel(HUNTER, MINER);
        // Measure steering alone, once its legs obey again.
        sim.actors[HUNTER].vel = V2::default();
        sim.actors[HUNTER].stagger = 0.0;
        sim.actors[HUNTER].repelled = SPRAY_STUMBLE + SPRAY_HAZE;
    }
    sim.actors[MINER].pos = LIFT;
    sim.steer(HUNTER, Input { mz: if forward { 1.0 } else { 0.0 }, ..Input::default() });
    let mut peak = 0.0f32;
    for _ in 0..120 {
        sim.step();
        peak = peak.max((sim.actors[HUNTER].pos.x - origin.x).abs());
    }
    let offset = sim.actors[HUNTER].pos - origin;
    println!("steering sprayed {sprayed}, forward {forward}: along {:.2}m, peak sideways {peak:.2}m, final sideways {:.2}m", -offset.z, offset.x);
}

/// Count whole ticks of reaction time left after the snare in a dark passage.
fn draw_window() {
    let mut sim = stage(false, false);
    let actors = sim.actors.clone();
    assert!(actors[HUNTER].light < DARK);
    for act in 0..ACTS.len() {
        for tool in [Tool::Spray, Tool::Pick] {
            let mut latest = None;
            for delay in 0..100 {
                sim.actors.clone_from(&actors);
                sim.mists.clear();
                sim.act = act;
                sim.clock = [CLOCK, ACT2_AT, ACT3_AT][act];
                sim.actors[MINER].tool = tool;
                sim.snare(HUNTER, MINER);
                for tick in 0..100 {
                    if tick == delay {
                        sim.steer(MINER, Input { buttons: btn::DRAW | btn::FIRE, ..Input::default() });
                    }
                    sim.step();
                    if !matches!(sim.actors[MINER].held, Held::Snared(_)) {
                        break;
                    }
                }
                if sim.actors[HUNTER].repelled <= 0.0 {
                    break;
                }
                latest = Some(delay as f32 * DT);
            }
            let time = latest.map_or("none".into(), |t| format!("{t:.3}s"));
            println!("snare in dark, act {}, {tool:?}: latest response {time}", act + 1);
        }
    }
}

fn main() {
    draw_window();
    sweep(false, false);
    sweep(false, true);
    sweep(true, false);
    return_after_spray(false, false);
    return_after_spray(true, false);
    return_after_spray(true, true);
    flare_window();
    backpedal();
    steering_probe(false, true);
    steering_probe(true, true);
    steering_probe(true, false);
    for tactic in [Tactic::Charge, Tactic::SetInView, Tactic::Circle, Tactic::CircleWatched] {
        challenge(tactic);
    }
}
