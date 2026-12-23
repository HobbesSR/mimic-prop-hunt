//! Follow a grab from the hunter's choice of approach through rescue or a meal.
use super::{Hunter, Match};
use mimic_core::sim::*;

#[derive(Default)]
pub(super) struct Hive {
    acts: [Time; 3],
    grabs: Vec<Grab>,
    last_jet: Option<(u32, usize)>,
    targets: usize,
    multi_hits: usize,
}

#[derive(Default)]
struct Time {
    alive: u64,
    set: u64,
    roaming: u64,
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
}

fn ready(actor: &Actor) -> bool {
    actor.grip == Grip::Open && !actor.burning() && actor.stagger <= 0.0 && actor.cooldown <= 0.0
}

impl Hive {
    pub(super) fn sample(&mut self, act: usize, hunter: &Actor) {
        if hunter.alive {
            let time = &mut self.acts[act];
            time.alive += 1;
            if hunter.hidden() {
                time.set += 1;
            } else if ready(hunter) {
                time.roaming += 1;
            }
        }
    }

    pub(super) fn observe(&mut self, sim: &Sim, event: &Event, before: &[Hunter]) {
        let (a, b) = (event.a as usize, event.b as usize);
        match event.what {
            What::Snare => self.start(sim, a, b, if before[b].hidden { Approach::Set } else { Approach::Roaming }),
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
        println!("  lids: {}", outcomes(attacks.clone().filter(|g| g.approach == Approach::Lid)));
        println!("  set lunges: {}", outcomes(attacks.clone().filter(|g| g.approach == Approach::Set)));
        println!("  roaming: {}", outcomes(attacks.filter(|g| g.approach == Approach::Roaming)));
    }
    println!("without partner: {}", outcomes(grabs.clone().filter(|g| !g.partner)));
    println!("with partner: {}", outcomes(grabs.clone().filter(|g| g.partner)));
    let follow = grabs.clone().filter(|g| g.follow_up.is_some_and(|gap| gap as f32 * DT <= 2.0));
    let fast = follow.clone().filter_map(|g| g.follow_up).filter(|&gap| gap as f32 * DT <= 0.5).count();
    let hits: usize = all.iter().map(|m| m.hive.multi_hits).sum();
    let freed = grabs.filter(|g| g.freed.is_some()).count();
    println!("jets hitting multiple hunters {hits}, releases {freed}, new hunter within 2s: {}, within 0.5s {fast}", outcomes(follow));
    let handoffs = all.iter().flat_map(|m| {
        m.hive.grabs.iter().filter_map(|g| Some((g.follow_up?, m.seed, g)))
    });
    if let Some((gap, seed, g)) = handoffs.min_by_key(|(gap, _, _)| *gap) {
        println!("fastest handoff {gap} ticks: node tools/replay.mjs {seed} {miners} {mimics} {} {} {}", g.tick, g.miner, g.hunter);
    }
}
