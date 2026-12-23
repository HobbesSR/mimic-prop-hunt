//! Follow a grab from the hunter's choice of approach through rescue or a meal.
use super::{Hunter, Match};
use mimic_core::sim::*;
use mimic_core::math::V2;
use mimic_core::tuning::WALK_RADIUS;

#[derive(Default)]
pub(super) struct Hive {
    acts: [Time; 3],
    grabs: Vec<Grab>,
    last_jet: Option<(u32, usize)>,
    targets: usize,
    multi_hits: usize,
    springs: usize,
    turned: usize,
    latches: usize,
}

#[derive(Default)]
struct Time {
    alive: u64,
    set: u64,
    roaming: u64,
    bare: u64,
    planted: u64,
    sheds: u64,
}

#[derive(Default, PartialEq)]
enum Approach {
    Lid,
    Set,
    #[default]
    Roaming,
}

#[derive(Default)]
struct Grab {
    tick: u32,
    miner: usize,
    hunter: usize,
    act: usize,
    approach: Approach,
    partner: bool,
    tight: bool,
    saved: bool,
    eaten: bool,
    freed: Option<u32>,
    follow_up: Option<u32>,
    samples: u32,
    clearance: Option<(f32, u32)>,
    separation: Option<(f32, u32)>,
    bystander: Option<(f32, u32, usize)>,
}

fn ready(actor: &Actor) -> bool {
    actor.grip == Grip::Open && !actor.job.changing() && !matches!(actor.job, Job::Spring { .. }) && !actor.seized() && actor.cooldown <= 0.0
}

impl Hive {
    pub(super) fn sample_pins(&mut self, sim: &Sim) {
        for (miner, actor) in sim.actors.iter().enumerate() {
            let Held::Grappled(hunter) = actor.held else { continue };
            let mut clearance = sim.map.sd(actor.pos);
            sim.map.near(actor.pos, 1.6, |_, prop| {
                clearance = clearance.min(prop.solid().push(actor.pos).0);
            });
            for other in sim.actors.iter().filter(|a| a.hidden()) {
                clearance = clearance.min(other.disguise().solid().push(actor.pos).0);
            }
            let bystander = sim.actors.iter().enumerate()
                .filter(|(_, a)| a.team == Team::Miner && a.alive && !a.escaped && a.free())
                .map(|(slot, a)| (a.pos.dist(sim.actors[hunter].pos), slot))
                .min_by(|a, b| a.0.total_cmp(&b.0));
            let grab = self.latest(miner);
            grab.samples += 1;
            if let Some((distance, slot)) = bystander
                && grab.bystander.is_none_or(|(best, _, _)| distance < best)
            {
                grab.bystander = Some((distance, sim.tick, slot));
            }
            if grab.clearance.is_none_or(|(best, _)| clearance < best) {
                grab.clearance = Some((clearance, sim.tick));
            }
            if grab.samples > 90 {
                let distance = actor.pos.dist(sim.actors[hunter].pos);
                if grab.separation.is_none_or(|(best, _)| distance > best) {
                    grab.separation = Some((distance, sim.tick));
                }
            }
        }
    }

    pub(super) fn sample(&mut self, act: usize, hunter: &Actor) {
        if hunter.alive {
            let time = &mut self.acts[act];
            time.alive += 1;
            time.bare += hunter.native as u64;
            time.planted += hunter.job.changing() as u64;
            if hunter.hidden() {
                time.set += 1;
            } else if ready(hunter) {
                time.roaming += 1;
            }
        }
    }

    pub(super) fn after_step(&mut self, sim: &Sim, before: &[Hunter], miners: usize) {
        for miner in &sim.actors[..miners] {
            if matches!(miner.job, Job::Search(h) if h >= DISGUISED) && miner.job_t <= DT {
                self.latches += 1;
            }
        }
        for (actor, was) in sim.actors.iter().zip(before).skip(miners) {
            let Some(target) = was.spring else { continue };
            if actor.job != Job::None || actor.grip != Grip::Open || actor.seized() {
                continue;
            }
            let v = &sim.actors[target];
            if v.alive && v.free() && V2::facing(v.yaw).dot(actor.pos - v.pos) >= 0.0 {
                self.turned += 1;
            }
        }
    }

    pub(super) fn observe(&mut self, sim: &Sim, event: &Event, before: &[Hunter]) {
        let (a, b) = (event.a as usize, event.b as usize);
        match event.what {
            What::Morph if b == 1 => self.acts[sim.act].sheds += 1,
            What::GetUp if b == 1 => self.springs += 1,
            What::Snare => self.start(sim, a, b, if before[b].spring.is_some() { Approach::Set } else { Approach::Roaming }),
            What::Grapple if b >= 100 => self.start(sim, a, b - 100, Approach::Lid),
            What::Grapple => self.latest(a).tight = true,
            What::Eaten => self.latest(a).eaten = true,
            What::Freed => {
                let grab = self.latest(a);
                grab.freed = Some(sim.tick);
                grab.saved = a != b;
            }
            What::Repelled => {
                // One spray can hit several hunters, with release events in between.
                if self.last_jet.replace((sim.tick, b)) != Some((sim.tick, b)) {
                    self.targets = 0;
                }
                self.targets += 1;
                self.multi_hits += (self.targets == 2) as usize;
            }
            _ => {}
        }
    }

    fn latest(&mut self, miner: usize) -> &mut Grab {
        self.grabs.iter_mut().rev().find(|g| g.miner == miner).expect("grip outcome without a start")
    }

    fn start(&mut self, sim: &Sim, miner: usize, hunter: usize, approach: Approach) {
        let follow_up = self.grabs.iter().rev()
            .find(|g| g.miner == miner)
            .filter(|g| g.hunter != hunter)
            .and_then(|g| g.freed)
            .map(|tick| sim.tick - tick);
        let victim = sim.actors[miner].pos;
        let partner = sim.actors.iter().enumerate().any(|(slot, a)| {
            slot != hunter && a.team == Team::Mimic && a.alive && (ready(a) || a.victim().is_some())
                && a.pos.dist(victim) <= 5.0 && sim.map.sees(a.pos, victim)
        });
        self.grabs.push(Grab {
            tick: sim.tick,
            act: sim.act,
            miner,
            hunter,
            partner,
            follow_up,
            tight: approach == Approach::Lid,
            approach,
            ..Default::default()
        });
    }
}

fn outcomes<'a>(group: impl Iterator<Item = &'a Grab> + Clone) -> String {
    let total = group.clone().count();
    let held = group.clone().filter(|g| g.tight).count();
    let saves = group.clone().filter(|g| g.saved).count();
    let meals = group.filter(|g| g.eaten).count();
    format!("{total} starts, {held} tight, {saves} teammate saves, {meals} eaten")
}

pub(super) fn report(all: &[Match], miners: usize, mimics: usize) {
    let grabs = all.iter().flat_map(|m| &m.hive.grabs);
    for act in 0..3 {
        let seconds = |f: fn(&Time) -> u64| all.iter().map(|m| f(&m.hive.acts[act])).sum::<u64>() as f64 * DT as f64;
        let hides = all.iter().flat_map(|m| &m.hides).filter(|h| h.act == act);
        let waits = hides.clone().count();
        let quiet = hides.filter(|h| !h.contact).count();
        let attacks = grabs.clone().filter(|g| g.act == act);
        println!(
            "act {} hunter-seconds {:.1} alive, {:.1} set, {:.1} ready roaming, quiet hides {quiet}/{waits}",
            act + 1, seconds(|t| t.alive), seconds(|t| t.set), seconds(|t| t.roaming)
        );
        let sheds = all.iter().map(|m| m.hive.acts[act].sheds).sum::<u64>();
        println!("  shapes: {:.1} s bare, {:.1} s planted, {sheds} sheds", seconds(|t| t.bare), seconds(|t| t.planted));
        println!("  lids: {}", outcomes(attacks.clone().filter(|g| g.approach == Approach::Lid)));
        println!("  set lunges: {}", outcomes(attacks.clone().filter(|g| g.approach == Approach::Set)));
        println!("  roaming: {}", outcomes(attacks.filter(|g| g.approach == Approach::Roaming)));
    }
    let springs = all.iter().map(|m| m.hive.springs).sum::<usize>();
    let turned = all.iter().map(|m| m.hive.turned).sum::<usize>();
    let latches = all.iter().map(|m| m.hive.latches).sum::<usize>();
    let caught = grabs.clone().filter(|g| g.approach == Approach::Set).count();
    println!("cover: {springs} springs, {caught} snares, {turned} misses facing the hunter, {latches} false lock starts");
    println!("without partner: {}", outcomes(grabs.clone().filter(|g| !g.partner)));
    println!("with partner: {}", outcomes(grabs.clone().filter(|g| g.partner)));
    let follow = grabs.clone().filter(|g| g.follow_up.is_some_and(|gap| gap as f32 * DT <= 2.0));
    let fast = follow.clone().filter_map(|g| g.follow_up).filter(|&gap| gap as f32 * DT <= 0.5).count();
    let hits: usize = all.iter().map(|m| m.hive.multi_hits).sum();
    let freed = grabs.clone().filter(|g| g.freed.is_some()).count();
    println!("jets hitting multiple hunters {hits}, releases {freed}, new hunter within 2s: {}, within 0.5s {fast}", outcomes(follow));
    let handoffs = all.iter().flat_map(|m| {
        m.hive.grabs.iter().filter_map(|g| Some((g.follow_up?, m.seed, g)))
    });
    if let Some((gap, seed, g)) = handoffs.min_by_key(|(gap, _, _)| *gap) {
        println!("fastest handoff {gap} ticks: node tools/replay.mjs {seed} {miners} {mimics} {} {} {}", g.tick, g.miner, g.hunter);
    }
    let sampled = grabs.clone().filter_map(|g| g.clearance.map(|(d, _)| d));
    let count = sampled.clone().count();
    let short = sampled.clone().filter(|&d| d < WALK_RADIUS - 0.001).count();
    let inside = sampled.filter(|&d| d < 0.0).count();
    let pins = all.iter().flat_map(|m| m.hive.grabs.iter().map(move |g| (m.seed, g)));
    let worst = pins.clone().filter_map(|(seed, g)| {
        g.clearance.map(|(d, tick)| (d, tick, seed, g))
    }).min_by(|a, b| a.0.total_cmp(&b.0));
    let shortfall = worst.map_or(0.0, |(d, _, _, _)| (WALK_RADIUS - d).max(0.0) * 1000.0);
    println!("pinned clearance: {count} sampled grapples, {short} short by >1 mm, {inside} centre inside, biggest shortfall {shortfall:.1} mm");
    if let Some((d, tick, seed, g)) = worst.filter(|(d, _, _, _)| *d < WALK_RADIUS - 0.001) {
        println!("worst clearance {d:.3} m: node tools/replay.mjs {seed} {miners} {mimics} {tick} {} {}", g.miner, g.hunter);
    }
    let crowded = grabs.clone().filter_map(|g| g.bystander.map(|(d, _, _)| d));
    let near = crowded.clone().filter(|&d| d < 0.6).count();
    let very_near = crowded.filter(|&d| d < 0.3).count();
    println!("pinned hunter crowding: {count} sampled grapples, {near} under 0.6 m, {very_near} under 0.3 m");
    let closest = pins.clone().filter_map(|(seed, g)| {
        g.bystander.map(|(d, tick, slot)| (d, tick, slot, seed, g.hunter))
    }).min_by(|a, b| a.0.total_cmp(&b.0));
    if let Some((d, tick, slot, seed, hunter)) = closest.filter(|(d, _, _, _, _)| *d < 0.6) {
        println!("closest bystander {d:.3} m: node tools/replay.mjs {seed} {miners} {mimics} {tick} {slot} {hunter}");
    }
    let longest = pins.filter_map(|(seed, g)| {
        g.separation.map(|(d, tick)| (d, tick, seed, g))
    }).max_by(|a, b| a.0.total_cmp(&b.0));
    if let Some((d, tick, seed, g)) = longest {
        println!("largest separation after 90 pinned ticks {d:.3} m: node tools/replay.mjs {seed} {miners} {mimics} {tick} {} {}", g.miner, g.hunter);
    }
}
