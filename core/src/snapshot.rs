//! What one player is told, as a flat run of floats. The browser reads it straight out of WASM
//! memory in solo play and off the socket in multiplayer. web/src/core.js decodes it; change both.
//!
//! While the match is live, a miner sees a set mimic only as one more prop.

use crate::chronicle::write_fate;
use crate::gas::spray_reaches;
use crate::map::*;
use crate::math::V2;
use crate::sim::*;
use crate::tuning::*;
use crate::veil::{Row, View, prop_row};
use crate::workshop::TOOLS;

/// The match header, called HEAD in web/src/core.js.
pub const HEAD: usize = 94;
/// A contest over somebody caught, the last of the fields that are always there.
pub const CONTEST: usize = 7;
/// Header and viewer (HEAD and SELF), up to the optional close-up of a task.
pub const FIXED_FIELDS: usize = HEAD + 54 + CONTEST;

pub fn write(sim: &Sim, slot: usize, after: u32, out: &mut Vec<f32>) {
    out.clear();
    let me = &sim.actors[slot];
    let hive = me.team == Team::Mimic;
    let work = match me.job.mechanism() {
        target @ (Focus::Prop(id) | Focus::Vein(id) | Focus::Station(id)) if !me.just_holding() => Some((target, id)),
        _ => None,
    };
    let over = sim.outcome != Outcome::Playing;

    // A dead miner keeps their own view as well as those of the living crew.
    let eyes: Vec<V2> = if hive || me.alive {
        vec![me.pos]
    } else {
        sim.actors.iter().filter(|a| a.team == Team::Miner && a.alive).map(|a| a.pos).chain([me.pos]).collect()
    };
    // What a private match lets them know. Nothing is private once it is over.
    let view = sim.veil.as_ref().filter(|_| !over).map(|veil| View::new(sim, veil, slot, &eyes));
    let name = |h: usize| view.as_ref().map_or(h as f32, |view| view.name(h));
    let near = |p: V2| eyes.iter().any(|e| e.dist(p) < 30.0) && view.as_ref().is_none_or(|view| view.sees(p));
    let shown: Vec<usize> = (0..sim.actors.len())
        .filter(|&j| {
            let a = &sim.actors[j];
            if sim.descending() { return a.team == me.team; }
            // An exposed hunter has its outline drawn through rock, on its legs or folded up.
            hive || over || a.team == Team::Miner || !a.hidden() && a.alive && (near(a.pos) || a.tag > 0.0 || a.victim().is_some())
        })
        .collect();
    // A browser that builds the mine for itself has the real props already. In a private match it has only the
    // cradles, and the rest come in one list with the copies.
    let fixed = if sim.veil.is_some() { sim.map.fixed_props() } else { sim.map.props.len() };
    let props: Vec<Row> = if sim.descending() && !hive {
        Vec::new()
    } else if let Some(view) = &view {
        view.props()
    } else {
        let row = |h: usize, p: &Prop, tag: f32| prop_row(h as f32, p, p.yaw, tag);
        let copies = sim.actors.iter().enumerate().filter(|(_, a)| a.hidden()).map(|(m, a)| row(DISGUISED + m, &a.disguise(), a.tag));
        (fixed..sim.map.props.len()).map(|h| row(h, &sim.map.props[h], 0.0)).chain(copies).collect()
    };
    // A reading fades with its prop out of view, or losing one would say that a hunter had got up.
    let known = |h: usize| view.is_none() || h < fixed || props.iter().any(|p| p[0] == name(h));
    let cleared: Vec<_> = sim.cleared.iter().filter(|c| c.2 == slot && known(c.0)).collect();
    let events: Vec<Event> = sim
        .events
        .iter()
        .filter(|e| e.seq > after)
        .filter(|e| match e.to {
            To::All => true,
            To::Mimics => hive,
            To::One(j) => j == slot,
        })
        .filter_map(|e| view.as_ref().map_or(Some(*e), |view| view.hears(e, &shown, &props)))
        // A gap in the numbers would say that somebody else had been told something.
        .map(|e| Event { seq: sim.veil.as_ref().map_or(e.seq, |veil| veil.count(slot, true)), ..e })
        .collect();
    let (lift, lift_t) = match sim.lift {
        Lift::Waiting => {
            let left = sim.winch_left();
            (0.0, if sim.outcome == Outcome::Playing && left <= LAST_CALL { left } else { 0.0 })
        }
        Lift::Called(t) => (1.0, t),
        Lift::Open(t) => (2.0, t),
        Lift::Gone => (3.0, 0.0),
    };

    out.extend_from_slice(&[
        sim.tick as f32,
        sim.time,
        sim.outcome as u8 as f32,
        sim.act as f32,
        sim.clock,
        sim.ambient,
        sim.cells_in() as f32,
        sim.cells_wanted() as f32,
        sim.ore as f32,
        sim.quota as f32,
        lift,
        lift_t,
        slot as f32,
        me.input.seq as f32,
        sim.sabotage,
        flag(sim.stowaway),
    ]);
    out.extend_from_slice(&sim.power);
    out.extend_from_slice(&[
        shown.len() as f32,
        props.len() as f32,
        sim.cores.len() as f32,
        sim.flares.len() as f32,
        cleared.len() as f32,
        events.len() as f32,
        fixed as f32,
        sim.map.veins.len() as f32,
        LIFT_ETA,
        flag(sim.can_call()),
        sim.veil.as_ref().map_or(sim.event_seq, |veil| veil.count(slot, false)) as f32,
        work.map_or(0.0, |_| (me.work.last + 1) as f32),
        sim.mists.len() as f32,
        sim.stock().floor(),
    ]);
    // By region: its cell and machine, then its length of the spray line.
    let works = |s: Option<usize>| s.map_or(Default::default(), |s| sim.works[s]);
    out.extend((0..SECTORS).map(|s| {
        let pipe = &sim.gas.pipes[s];
        let flags = [
            !sim.dark[s], works(sim.map.machine(s)).broken,
            pipe.leaking, sim.works[pipe.station].broken, pipe.collar, works(sim.map.strings(s)).broken,
            sim.cradle_broken(s), sim.shorted[s],
        ];
        flags.iter().enumerate().map(|(k, &b)| (b as u32) << k).sum::<u32>() as f32
    }));
    // How far the press is through its hopper, and every other machine through what it is making.
    out.extend((0..SECTORS).map(|s| if s == PROCESSING { sim.pressed as f32 / PRESS_ORE as f32 } else { sim.made[s] }));
    out.extend((0..SECTORS).map(|s| works(sim.map.machine(s)).wear));
    out.extend((0..SECTORS).map(|s| works(Some(sim.gas.pipes[s].station)).wear));
    out.extend((0..SECTORS).map(|s| sim.gas.pipes[s].tap));
    out.extend(sim.shop.rack.map(|n| n as f32));
    out.extend((0..TOOLS).map(|peg| sim.shop.next_wear(peg)));
    let clouds = sim.gas.pipes.iter().filter(|p| p.cloud.level > 0.0).count() + sim.gas.spores.len();
    let (vise, press) = (works(sim.map.find(Station::Bench)), works(sim.map.find(Station::KitBench)));
    out.extend_from_slice(&[
        sim.landing_in(),
        0.0, // Spare. Broken tools waited at the bench before they stayed on the suit.
        sim.hidden_away(Loot::Drill) as f32,
        sim.shop.kits as f32,
        sim.shop.collars as f32,
        flag(vise.broken) + 2.0 * flag(press.broken),
        sim.parts.len() as f32,
        0.0, // Spare. It counted the rows of a rule that has gone.
        sim.grid,
        sim.shorted.iter().filter(|s| **s).count() as f32,
        sim.to_find() as f32,
        clouds as f32,
        CLOUD_REACH,
        vise.wear,
        press.wear,
        sim.heaps.len() as f32,
        sim.hidden_away(Loot::Harness) as f32,
        sim.tools.len() as f32,
    ]);
    debug_assert_eq!(out.len(), HEAD);

    // The viewer.
    let site = sim.plant_site(slot);
    out.extend_from_slice(&[
        me.wear, sim.gas.at(me.pos), me.incubation, site.map_or(-1.0, |p| p.x), site.map_or(-1.0, |p| p.z),
    ]);
    let (focus, id) = match me.focus {
        Focus::None => (0.0, -1.0),
        Focus::Prop(h) => (1.0, name(h)),
        Focus::Vein(v) => (2.0, v as f32),
        Focus::Station(s) => (3.0, s as f32),
        Focus::Core(c) => (4.0, c as f32),
        Focus::Kit(c) => (5.0, c as f32),
        Focus::Heap(c) => (6.0, c as f32),
        // How many have been planted is the hive's business.
        Focus::Root(id) => (7.0, sim.gas.spores.iter().position(|s| s.id == id).map_or(-1.0, |k| k as f32)),
        Focus::Tool(t) => (8.0, t as f32),
    };
    let miner = !hive && me.alive;
    let offer = if let Some(v) = sim.can_pull(slot) { Job::Pull(v).code() } else if me.alive { sim.offer(slot, me.focus).map_or(0.0, Job::code) } else { 0.0 };
    let scan = if miner && me.fuel >= sim.tune().scan_fuel { sim.suspect(slot) } else { None }.map_or(-1.0, name);
    let (walk, sprint) = sim.speeds(slot);
    let (held, by, squeeze) = held_by(sim, me);
    let (grip, squeeze_own, _) = grip_on(me);
    let contact = if hive { sim.contact(slot) } else { Contact::default() };
    // A hunter only learns what a click would do, never the guard's slot or lamp.
    let pounce = contact.front.filter(|_| contact.prey.is_none() && me.cooldown <= 0.0)
        .map_or(0, |v| sim.pounce_result(slot, v) as u32);
    let wall = if miner { (sim.wall_time(slot) / WALL_WINDOW * 255.0).ceil() as u32 } else { 0 };
    let no_room = hive && !me.native && !me.setting && me.grip == Grip::Open && !me.seized() && !me.job.changing() && sim.fold_site(slot).is_none();
    let breakaway = if miner && me.free() {
        me.breakaway(sim.tick)
    } else if hive && me.grip == Grip::Open && me.cooldown <= 0.0 && contact.prey.is_none() {
        contact.breakaway
    } else {
        0.0
    };
    out.extend_from_slice(&[
        me.fuel,
        me.charges as f32,
        me.flares as f32,
        me.fear,
        me.ore as f32,
        // How many cells, a repair kit, whether the hands are full of any of it, and whether a harness is taking the weight.
        (me.cells as u32 | (me.parts as u32) << 2 | (me.laden() as u32) << 3 | (me.harnessed() as u32) << 4) as f32,
        me.job.code(),
        progress(sim, me),
        focus,
        id,
        offer,
        if hive { me.glare } else { me.light },
        flag(me.seen),
        me.set,
        flag(me.setting),
        me.blend,
        me.sonar / sim.tune().sonar_cooldown,
        me.cooldown,
        me.repelled / REPELLED,
        me.tag,
        me.needle,
        sim.scan_progress(slot),
        walk,
        sprint,
        held,
        by,
        squeeze,
        grip,
        squeeze_own,
        flag(me.winded),
        me.stagger,
        contact.prey.map_or(-1.0, |v| v as f32),
        scan,
        flag(me.lamp),
        sim.tune().charges as f32,
        flag(me.reeling()) + 2.0 * flag(contact.guarded) + 4.0 * flag(sim.guarding(slot))
            + 8.0 * flag(me.seized()) + 16.0 * flag(me.in_mist) + 32.0 * flag(no_room)
            + 64.0 * flag(sim.can_signal(slot)) + 128.0 * flag(me.calling)
            + 256.0 * flag(me.fuel < LAMP_LOW) + 512.0 * flag(me.fuel < FUEL_SPARE)
            + 1024.0 * flag(me.still())
            + 2048.0 * me.sweep.region(&sim.map).map_or(0.0, |s| (s + 1) as f32)
            + ((pounce << 14) | (wall << 16)) as f32,
        sim.latch_progress(slot).unwrap_or(-1.0),
        me.ringing,
        breakaway,
        daze(me.repelled),
    ]);
    // What got you is yours to know once it has. Until then it would give the hunter away.
    write_fate(sim.chronicle.fates.get(slot).copied().flatten().filter(|_| !hive && !me.alive), out);
    write_contest(sim, slot, out);
    debug_assert_eq!(out.len(), FIXED_FIELDS);

    if let Some((target, id)) = work {
        let w = &me.work;
        let id = if matches!(target, Focus::Prop(_)) { name(id) } else { id as f32 };
        out.extend_from_slice(&[id, w.stop as f32, w.hand.x, w.hand.z]);
        if me.job.splicing() || matches!(me.job, Job::Mine(_)) {
            out.extend_from_slice(&[PICK_RADIUS, w.bite / PICK_BITE]);
        } else {
            out.extend_from_slice(&[w.track[0].x, w.track[0].z]);
        }
        for p in &w.track[1..=w.last] {
            out.extend_from_slice(&[p.x, p.z]);
        }
    }

    for &j in &shown {
        let a = &sim.actors[j];
        // A miner's tool, a repair kit, a torn harness and a second cell, in the bits a hunter uses for its body and
        // for a new skin. Rotate the three hatchling bodies between matches without drawing from
        // the gameplay RNG.
        let variant = if a.team == Team::Mimic { sim.strain(j) as u32 } else { equipment(a) };
        // Only the surface actually growing on a visible actor. Never send
        // a target handle or the prop the hunter is looking at before a copy.
        let growing = if let Job::Morph(h) = a.job {
            let p = &sim.map.props[h];
            (p.kind as u32 + 1) | ((p.tint as u32) << 5) | ((p.used as u32) << 7)
        } else {
            0
        };
        // Aim at the hunter, even when the miner in its grip is closer.
        let rescue = me.free_miner() && match a.held {
            Held::Grappled(m) | Held::Snared(m) => spray_reaches(&sim.map, me.pos, V2::facing(me.yaw), sim.actors[m].pos),
            Held::No => false,
        };
        // A lamp that has stuttered is out for everyone who looks at it, its wearer too.
        let bits = [a.crouch, a.sprint, sim.shining(a), a.cells > 0, a.seen, a.repelled > 0.0, a.reeling(), a.setting, a.escaped, a.seared];
        let flags = bits.iter().enumerate().map(|(k, &b)| (b as u32) << k).sum::<u32>()
            | ((a.tool as u32) << 10)
            | ((a.native as u32) << 12)
            | (variant << 13)
            | (growing << 15)
            | ((rescue as u32) << 23);
        let (grip, squeeze, prey) = grip_on(a);
        let (held, by, _) = held_by(sim, a);
        // Two catches can be within reach. The helper keeps the one they took hold of.
        let partner = match a.job {
            Job::Pull(v) => v as f32,
            _ if grip > 0.0 => prey,
            _ => by,
        };
        // A hunter's own tally would tell the crew how many of their clear scans were lies.
        let stats = if view.is_some() && !hive && a.team == Team::Mimic { [0.0; 4] } else { a.stats };
        out.extend_from_slice(&[
            j as f32,
            flag(a.team == Team::Mimic),
            flag(a.alive),
            flag(a.human),
            a.name as f32,
            a.pos.x,
            a.pos.z,
            a.vel.x,
            a.vel.z,
            a.yaw,
            a.pitch,
            flags as f32,
            a.job.code(),
            progress(sim, a),
            a.kind as f32,
            a.tint as f32,
            flag(a.used),
            a.body,
            a.set,
            grip,
            squeeze,
            partner,
            a.tag,
            held,
            a.ore as f32,
            stats[0],
            stats[1],
            stats[2],
            stats[3],
            a.exposure,
        ]);
    }
    out.extend(props.iter().flatten());
    for c in sim.cores.iter().chain(&sim.parts) {
        out.extend_from_slice(&[c.x, c.z]);
    }
    for (c, lumps) in &sim.heaps {
        out.extend_from_slice(&[c.x, c.z, *lumps as f32]);
    }
    for t in &sim.tools {
        out.extend_from_slice(&[t.at.x, t.at.z, t.kit as u8 as f32, t.wear]);
    }
    for f in &sim.flares {
        out.extend_from_slice(&[f.pos.x, f.y, f.pos.z, f.left, f.strength()]);
    }
    for m in &sim.mists {
        out.extend_from_slice(&[m.pos.x, m.pos.z, m.radius(), m.age / MIST_LIFE]);
    }
    for (h, until, _) in cleared {
        out.extend_from_slice(&[name(*h), until - sim.time]);
    }
    for p in sim.gas.pipes.iter().filter(|p| p.cloud.level > 0.0) {
        let c = &p.cloud;
        out.extend_from_slice(&[0.0, c.pos.x, c.pos.z, c.level, p.station as f32, flag(p.leaking)]);
    }
    let sighted = sim.sighted_root(slot);
    for s in &sim.gas.spores {
        // Only the hunter who planted it can tell which is theirs.
        let lined_up = miner && sim.spore_in_reach(me, s);
        let buds = s.stage as f32 + 4.0 * flag(s.owner == slot) + 8.0 * flag(lined_up)
            + 16.0 * flag(sighted == Some(s.id)) + 32.0 * flag(me.job == Job::Uproot(s.id));
        let growth = if s.stage + 1 == SPORE_LEVEL.len() { 1.0 } else { (s.age / SPORE_GROW).max(0.0) };
        out.extend_from_slice(&[1.0, s.gas.pos.x, s.gas.pos.z, s.gas.level, buds, growth]);
    }
    for e in events {
        out.extend_from_slice(&[e.seq as f32, e.what as u8 as f32, e.a, e.b, e.pos.x, e.pos.z]);
    }
    // Which props are open, 24 to a float: every one of those integers is exact.
    for chunk in sim.map.props[..fixed].chunks(24) {
        let bits: u32 = chunk.iter().enumerate().map(|(k, p)| (p.used as u32) << k).sum();
        out.push(bits as f32);
    }
    out.extend(sim.map.veins.iter().map(|v| v.left as f32));
    // Older recordings end at the veins and use CLOUD_REACH for both gases.
    out.extend_from_slice(&[BURST_REACH, BURST_BITE]);
    out.extend_from_slice(&[sim.hidden_away(Loot::Wrench) as f32, sim.hidden_away(Loot::Crimper) as f32]);
    let prints = sim.sonar_prints(slot);
    let count = out.len();
    out.push(0.0);
    for (p, life) in prints.clone() {
        out[count] += 1.0;
        out.extend_from_slice(&[p.pos.x, p.pos.z, p.yaw, flag(p.crouch), life]);
    }
    sim.write_recovery(slot, out);
    // Keep the version 46 rows intact. Each return has one matching pose at the end.
    for (p, _) in prints {
        out.push(p.hit as f32);
        out.extend_from_slice(&p.pose);
    }
}

fn equipment(a: &Actor) -> u32 {
    a.kit as u32 | (a.parts as u32) << 3 | (a.spent() as u32) << 4 | ((a.cells > 1) as u32) << 5
}

/// The same public suit bits as an actor, without a slot, a name or a target.
pub(crate) fn sonar_pose(sim: &Sim, a: &Actor) -> [f32; 8] {
    let flags = (a.sprint as u32) << 1 | ((a.cells > 0) as u32) << 3 | (a.tool as u32) << 10 | equipment(a) << 13;
    [a.vel.x, a.vel.z, a.pitch, flags as f32, a.job.code(), progress(sim, a), held_by(sim, a).0, a.ore as f32]
}

fn flag(b: bool) -> f32 {
    b as u8 as f32
}

/// The struggle as each of its three parties sees it, right being more: how tight the hold is, how many pull,
/// the middle of the weak side and how far it reaches, how far this player has swung, where the crew pull, and the yaw that is straight.
fn write_contest(sim: &Sim, slot: usize, out: &mut Vec<f32>) {
    let Some((m, v, tug)) = sim.contest(slot).and_then(|m| Some((m, sim.actors[m].victim()?, sim.actors[m].tug?))) else {
        out.push(-1.0);
        out.extend([0.0; CONTEST - 1]);
        return;
    };
    let side = sim.mirror(slot, m, v);
    let lean = if slot == m { tug.twist } else if slot == v { 0.0 } else { sim.lean(slot, m, v) };
    let pull = sim.pulled_to(m, v) * side;
    out.extend_from_slice(&[tug.hold, sim.pullers(v) as f32, tug.centre() * side, tug.half(sim.actors[m].exposure), lean, pull, sim.straight(slot, m, v)]);
}

fn progress(sim: &Sim, a: &Actor) -> f32 {
    match a.job {
        Job::None => 0.0,
        Job::Spring { .. } => 1.0 - a.set,
        Job::Uproot(id) => {
            // job_len marks the next cut. Other miners can help, and a bud can still bloom.
            let later = sim.gas.living(id).map_or(0, |s| s.stage - 1);
            (a.job_t / (a.job_len + later as f32 * UPROOT_STAGE)).min(1.0)
        }
        _ if a.just_holding() => (a.job_t / a.job_len.max(0.01)).min(1.0),
        Job::Search(_) | Job::Seat(_) => a.work.stop as f32 / a.work.last as f32,
        job if job.turning() => a.work.latch_progress(),
        job if job.splicing() || matches!(job, Job::Mine(_)) => (a.work.stop as f32 + a.work.bite / PICK_BITE) / a.work.last as f32,
        job if matches!(job.mechanism(), Focus::Station(_)) => (a.work.stop as f32 + a.work.hand.z) / a.work.last as f32,
        _ => (a.job_t / a.job_len.max(0.01)).min(1.0),
    }
}

fn grip_on(a: &Actor) -> (f32, f32, f32) {
    match a.grip {
        Grip::Open => (0.0, 0.0, -1.0),
        Grip::Snare { victim, t, len } => (1.0, t / len, victim as f32),
        Grip::Grapple { victim, t, len } => (2.0, t / len, victim as f32),
        Grip::Digest(t) => (3.0, 1.0 - t / DIGEST, -1.0),
    }
}

fn held_by(sim: &Sim, a: &Actor) -> (f32, f32, f32) {
    match a.held {
        Held::No => (0.0, -1.0, 0.0),
        Held::Snared(m) => (1.0, m as f32, grip_on(&sim.actors[m]).1),
        Held::Grappled(m) => (2.0, m as f32, grip_on(&sim.actors[m]).1),
    }
}

/// The scenery tables. In a server match the browser builds these from the seed and plan.
pub fn props(map: &Map) -> Vec<f32> {
    map.props.iter().flat_map(|p| [p.kind as f32, p.tint as f32, p.pos.x, p.pos.z, p.yaw]).collect()
}
pub fn stations(map: &Map) -> Vec<f32> {
    map.stations.iter().flat_map(|s| [s.what as u8 as f32, s.pos.x, s.pos.z, s.yaw, s.sector as f32]).collect()
}
pub fn veins(map: &Map) -> Vec<f32> {
    map.veins.iter().flat_map(|v| [v.pos.x, v.pos.z, v.yaw]).collect()
}
pub fn lamps(map: &Map) -> Vec<f32> {
    map.lamps.iter().flat_map(|l| [l.pos.x, l.y, l.pos.z, l.sector as f32, map.ceiling_at(l.pos), l.power, l.span.x, l.span.z]).collect()
}
pub fn doors(map: &Map) -> Vec<f32> {
    map.doors.iter().flat_map(|d| [d.0, d.1, d.2, flag(d.3)]).collect()
}
