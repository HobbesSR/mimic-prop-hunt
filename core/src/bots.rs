//! Bots for both sides. They steer through the same `Input` a person does and play by what they
//! could know: a miner bot treats a disguised mimic as the prop it looks like, and a mimic bot
//! works from what it saw while roaming and what it has heard since.

use crate::dormant::Awake;
use crate::map::*;
use crate::math::*;
use crate::pull::swing_to;
use crate::sim::*;
use crate::tuning::*;
use crate::workshop::{Kit, LeftTool};
use std::f32::consts::PI;

mod gas;
mod hunch;
mod roles;
mod search;
mod upkeep;
use hunch::Hunch;
use roles::Mate;
pub use roles::{Role, ROLES};
use search::Lid;

#[derive(Clone, Copy, Debug)]
struct Contact {
    at: V2,
    when: f32,
    facing: Option<V2>,
    working: bool,
    hauling: bool,
    laden: bool,
    head_down: bool,
    bright: Option<bool>,
    dark: Option<bool>,
}

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Goal {
    #[default]
    Idle,
    // Miners.
    Survey(usize),
    Search(V2),
    Mine(usize),
    /// Drill out the spore with this number.
    Uproot(usize),
    Take(V2),
    Visit(usize),
    Rescue(usize),
    Flee(V2),
    Follow(usize),
    /// Go to a machine and look round it for something.
    Reach(usize),
    /// Scan what stands about where a hunter ought to be.
    Flush(V2),
    /// Put down whatever is in both hands.
    Drop,
    Board,
    // Mimics.
    Lurk { spot: V2, yaw: f32, like: usize },
    Cut(usize),
    Wait,
    Hunt(usize),
    Slink(V2),
    Intercept,
}

#[derive(Clone, Debug, Default)]
pub struct Brain {
    pub goal: Goal,
    until: f32,
    path: Vec<V2>,
    at: usize,
    path_to: V2,
    /// The remembered prop sealing the passage beyond the last waypoint.
    doorway: Option<V2>,
    repath: f32,
    /// Nearby prop footprints seen since the floor plan was drawn.
    obstacles: Vec<Obb>,
    react: f32,
    lamp_ready: f32,
    /// Earliest time to try running again from a dead end.
    flee_again: f32,
    /// 0 is reckless, 1 scans everything.
    caution: f32,
    /// Where I just set a load down for a harness. If I have to take it back, carry it.
    offered: Option<V2>,
    /// Places to keep away from for a while, and props already judged.
    avoid: Vec<(V2, f32)>,
    judged: Option<bool>,
    /// Where a miner thinks the hunters are.
    pub hunches: Vec<Hunch>,
    /// What a miner looks after for the crew, and when to think about it again. The others are never told.
    pub role: Option<Role>,
    review: f32,
    crew: usize,
    /// When it last found no place left in each role.
    gone: [Option<f32>; ROLES.len()],
    /// What it has made of the others.
    mates: Vec<Mate>,
    /// What it reckons each of the crew will do next, itself included.
    plan: Vec<Option<Goal>>,
    /// When it may next ask somebody to come along.
    asked: f32,
    /// Until when it has its head up from its work, and at what.
    pub glance: (f32, V2),
    /// Who has come into this hunter's reach, what they were doing, and whether it means to spring at them for it.
    passer: Option<(usize, usize, bool)>,
    lids: Vec<Lid>,
    visited: Vec<f32>,
    sweep: f32,
    /// Keep a hand free for somebody turning a lock, then resume the walk.
    guard: Option<usize>,
    last: V2,
    stuck: f32,
    /// A step that didn't go through, and when to try that spot again.
    blocked: Option<(V2, f32)>,
    /// Commit to the other shoulder after running into cover.
    detour: Option<(f32, f32)>,
    /// A short dash to shade interrupts the hunt without erasing the plan.
    shade: Option<V2>,
    think: f32,
    patience: f32,
    pause: f32,
    ping: f32,
    /// Where a mimic last heard or saw each miner, and when.
    heard: Vec<Option<Contact>>,
    /// When it last read a contest it is in, where it means to swing and how far round it is.
    swing: (f32, f32, f32),
}

impl Brain {
    /// For the native match observer. A sentry has a goal even while standing still.
    pub fn idle(&self) -> bool {
        self.goal == Goal::Idle
    }

    /// The fixture a bot is on its way to, for the same tools.
    pub fn goal_station(&self) -> Option<usize> {
        if let Goal::Visit(s) | Goal::Reach(s) | Goal::Cut(s) = self.goal { Some(s) } else { None }
    }

    pub fn new(rng: &mut Rng) -> Brain {
        Brain { caution: rng.range(0.15, 0.85), patience: rng.range(10.0, 25.0), ..Brain::default() }
    }
    fn go(&mut self, goal: Goal, until: f32) {
        self.goal = goal;
        self.sweep = 0.0;
        self.judged = None;
        self.until = until;
        self.path.clear();
        self.doorway = None;
        self.detour = None;
        self.repath = 0.0;
        self.stuck = 0.0;
    }
    fn shuns(&self, p: V2, r: f32) -> bool {
        self.avoid.iter().any(|a| a.0.dist(p) < r)
    }
    fn recent(&self, now: f32) -> impl Iterator<Item = (usize, Contact)> + '_ {
        self.heard.iter().enumerate().filter_map(move |(i, h)| {
            h.filter(|c| c.when > now - TRACK_FOR).map(|c| (i, c))
        })
    }

    fn obstruction(&self, now: f32) -> Option<V2> {
        self.blocked.filter(|&(_, until)| until > now).map(|(at, _)| at)
    }

    fn clear_obstruction(&mut self) {
        self.blocked = None;
        self.stuck = 0.0;
        self.detour = None;
    }

    fn blocking_prop(&self, from: V2, to: V2) -> Option<&Obb> {
        self.obstacles.iter().find(|prop| prop.blocks_walk(from, to, WALK_RADIUS))
    }

    fn at_doorway(&self, pos: V2) -> Option<V2> {
        self.doorway.filter(|_| self.at + 1 == self.path.len() && pos.dist(self.path[self.at]) < TILE * 0.5)
    }

    fn travel_yaw(&self, pos: V2, dir: V2) -> f32 {
        self.at_doorway(pos).map_or(dir, |at| at - pos).yaw()
    }

    /// Try the other shoulder on each retry. When the route ends at a
    /// known box, use its position. Otherwise guess from the failed step.
    fn step_aside(&mut self, map: &Map, now: f32, pos: V2, to: V2, dir: V2) -> V2 {
        let doorway = self.at_doorway(pos);
        if self.stuck > BLOCK_DELAY && self.detour.is_none_or(|(_, until)| now >= until) {
            let side = match self.detour {
                Some((last, _)) => -last,
                None if self.caution < 0.5 => 1.0,
                None => -1.0,
            };
            self.repath = now + BLOCK_STEP;
            self.detour = Some((side, self.repath));
            self.blocked = Some((doorway.unwrap_or(pos + dir * 0.7), now + BLOCK_MEMORY));
        }
        // The search already tried both sides. Hold here facing the box
        // while waiting to try again or risk a charge.
        if doorway.is_some() { return V2::default(); }
        if let Some((side, until)) = self.detour && now < until {
            let forward = (to - pos).norm();
            for shoulder in [side, -side] {
                let back = (forward.perp() * shoulder - forward * 0.38).norm();
                let step = pos + back * TILE;
                // Allow the current step to slide along rock. Switch
                // shoulders only if there is room on the other side.
                if self.blocking_prop(pos, step).is_none()
                    && (shoulder == side || map.can_stand(step, WALK_RADIUS, &[]))
                {
                    self.detour = Some((shoulder, until));
                    return back;
                }
            }
        }
        dir
    }

    fn progress(&mut self, pos: V2) {
        if self.last.dist(pos) > 0.6 {
            (self.last, self.stuck) = (pos, 0.0);
        } else {
            self.stuck += DT;
        }
    }
}

/// Meet the ordinary routes here before boarding or after leaving the lift.
const LIFT_APPROACH: V2 = v2(LIFT.x, LIFT.z + (LIFT_HALF + 1.3));

fn turn(from: f32, to: f32, rate: f32) -> f32 {
    from + clamp(wrap_angle(to - from), -rate * DT, rate * DT)
}

impl Sim {
    pub(crate) fn think(&mut self, i: usize) -> Input {
        let mut b = std::mem::take(&mut self.actors[i].brain);
        let now = self.time;
        b.avoid.retain(|a| a.1 > now);
        let mut input = match self.actors[i].team {
            Team::Miner => self.think_miner(i, &mut b),
            Team::Mimic => self.think_mimic(i, &mut b),
        };
        let me = &self.actors[i];
        // The next tool can arrive in the vise before we leave the bench.
        // Lift the hand even when the destination and job are identical.
        if me.wait_release {
            input.buttons &= !btn::USE;
        }
        if me.team == Team::Miner && me.tool != Tool::Spray && me.charges > 0 {
            // Cautious miners check the can while looking around. Everyone prepares for a rescue.
            let cautious = b.caution >= DRAW_CAUTION || me.fear > FEAR_HEARTBEAT;
            let checking = cautious && b.pause > now && b.pause - now < b.caution * DRAW_AHEAD;
            let preparing = checking || matches!(b.goal, Goal::Rescue(_) | Goal::Flee(_) | Goal::Board)
                || b.odds(me.pos, now, self.hive()) > DRAW_ODDS;
            let idle = me.free() && me.job == Job::None && input.buttons & (btn::USE | btn::ALT) == 0;
            if input.buttons & btn::FIRE != 0 || preparing && idle && !me.laden() {
                input.buttons |= btn::DRAW;
            }
        }
        // R needs a fresh press if the draw was interrupted.
        if me.team == Team::Miner && me.before & btn::DRAW != 0 {
            input.buttons &= !btn::DRAW;
        }
        if me.team == Team::Miner && now >= b.lamp_ready && self.wants_lamp(me, &b) != me.lamp {
            input.buttons |= btn::LAMP;
            b.lamp_ready = now + LAMP_SETTLE;
        }
        if input.buttons & btn::USE != 0 {
            Self::operate(&self.actors[i], &mut input);
        }
        self.actors[i].brain = b;
        input
    }

    /// Light costs the fuel they run on, so they burn it in the dark, and on a hunter in reach of it.
    fn wants_lamp(&self, me: &Actor, b: &Brain) -> bool {
        let need = if me.lamp { 0.45 } else { 0.28 };
        // Keep enough to run on, unless something is there to be seen or held off.
        let danger = !me.free() || matches!(b.goal, Goal::Flee(_) | Goal::Rescue(_));
        // Refill past the flicker band before switching back on.
        let reserve = match (me.lamp, danger) {
            (true, true) => 1.0,
            (false, false) => LAMP_LOW,
            _ => self.tune().scan_fuel,
        };
        me.light < need && me.fuel > reserve
    }

    /// Drive the same handle as a player, allowing time to read each turn.
    fn operate(me: &Actor, input: &mut Input) {
        if me.job.mechanism() == Focus::None || me.just_holding() {
            return;
        }
        input.buttons |= btn::HAND;
        let work = &me.work;
        let due = me.job_len * (work.stop + 1) as f32 / work.last as f32;
        let target = work.track[work.stop + 1];
        if me.job.turning() || matches!(me.job, Job::Search(_) | Job::Seat(_)) {
            // The first step engages the lock before the mechanism is visible.
            let motion = (target - work.hand) * (1.0 / ((DT + due - me.job_t).max(DT) * HAND_SPEED));
            input.mx = clamp(motion.x, -1.0, 1.0);
            input.mz = clamp(motion.z, -1.0, 1.0);
            return;
        }
        // Allow time to read each new target before committing to a full-speed stroke.
        let (delta, margin, speed, dwell) = if me.job.splicing() || matches!(me.job, Job::Mine(_)) {
            (target - work.hand, PICK_RADIUS, PICK_SPEED, PICK_BITE)
        } else {
            (v2(target.x - work.hand.x, 0.0), target.z, DIAL_SPEED, DIAL_STEADY)
        };
        let travel = ((delta.len() - margin) / (speed * DT)).ceil() as usize;
        let settle = (dwell / DT).ceil() as usize;
        // Project with the job clock's own step, including its floating point rounding.
        let finish = (0..travel + settle).fold(me.job_t, |t, _| t + DT);
        if travel > 0 && finish >= due {
            let motion = delta.norm();
            input.mx = motion.x;
            input.mz = motion.z;
        }
    }

    /// The direction to walk to reach a place, or `None` once within `stop` of it.
    fn route(&mut self, i: usize, b: &mut Brain, to: V2, stop: f32) -> Option<V2> {
        let pos = self.actors[i].pos;
        // The floor plan treats the whole lift as solid. Head for the
        // opening even when a friend seems close across the mesh.
        if let Goal::Rescue(j) = b.goal && matches!(self.lift, Lift::Open(_))
            && Self::aboard(pos) && !Self::aboard(to) && !self.pull_reaches(i, j)
        {
            return Some((LIFT_APPROACH - pos).norm());
        }
        if pos.dist(to) < stop {
            return None;
        }
        let sneaking = self.actors[i].team == Team::Mimic && b.goal != Goal::Intercept;
        let block = b.obstruction(self.time);
        if b.repath <= self.time || b.path_to.dist(to) > 1.0 {
            // Use the floor plan, recent threats and our last failed step.
            b.repath = self.time + if self.actors[i].team == Team::Mimic { 2.5 } else { 5.0 } + self.rng.unit();
            b.path_to = to;
            let eyes: Vec<_> = b.recent(self.time).filter(|_| sneaking)
                .map(|(_, c)| (c.at, c.facing.unwrap_or_default())).collect();
            let avoid: Vec<V2> = if sneaking { vec![] } else { b.avoid.iter().map(|a| a.0).chain(b.about(self.time)).collect() };
            let wary = sneaking && (self.clock == 0.0 || self.actors[i].repelled > 0.0)
                && self.gas.pipes.iter().any(|p| p.cloud.level > BURST_BITE);
            (b.path, b.doorway) = self
                .nav
                .path_around(pos, to, &b.obstacles, |p| {
                    let watched: f32 = eyes
                        .iter()
                        .map(|&(at, f)| {
                            let d = p - at;
                            let l = d.len();
                            if l < 13.0 && d.norm().dot(f) > 0.3 { 3.0 } else if l < 5.0 { 1.5 } else { 0.0 }
                        })
                        .sum();
                    let glare = if sneaking { GLARE_COST * self.light.share(p, &self.power) } else { 0.0 };
                    let spray = if wary && self.gas.spray_at(p) > BURST_BITE * 0.5 { LEAK_COST } else { 0.0 };
                    let barrier = if block.is_some_and(|at| at.dist(p) < BLOCK_RADIUS) { BLOCK_COST } else { 0.0 };
                    watched + glare + spray + barrier + if avoid.iter().any(|a| a.dist(p) < 3.0) { 5.0 } else { 0.0 }
                })
                .unwrap_or_default();
            b.at = 0;
            if b.path.is_empty() {
                // No way there. Searching again every step would flood the whole map each time.
                b.stuck += 10.0;
            }
        }
        // A shortcut can cross a box even when every waypoint clears it.
        let wide = block.is_some_and(|at| at.dist(pos) <= BLOCK_WIDE);
        while b.at + 1 < b.path.len() {
            let next = b.path[b.at + 1];
            let shortcut = !wide && (!sneaking || pos.dist(next) < STALK_AHEAD);
            let advance = pos.dist(b.path[b.at]) < 0.45 || shortcut && self.nav.clear_line(pos, next);
            if !advance || b.blocking_prop(pos, next).is_some() { break; }
            b.at += 1;
        }
        // Check for a blocked route before choosing which way to step.
        b.progress(pos);
        let direct = b.at + 1 >= b.path.len() && b.blocking_prop(pos, to).is_none() && self.nav.clear_line(pos, to);
        let next = if direct {
            // A round miner can sometimes pass where no tile centre fits.
            b.doorway = None;
            to
        } else {
            b.path.get(b.at).copied().unwrap_or(to)
        };
        let mut dir = (next - pos).norm();
        if self.actors[i].team == Team::Miner {
            // In a pinch even the nearest free tile can be across a
            // corner. Back off the face until there is room to turn.
            if let Some(prop) = b.blocking_prop(pos, next) {
                dir = prop.push(pos).1;
            }
            return Some(b.step_aside(&self.map, self.time, pos, to, dir));
        }
        if b.stuck > 0.8 {
            let side = if (self.time * 0.7 + i as f32) as i32 % 2 == 0 { 1.0 } else { -1.0 };
            dir = (dir + dir.perp() * side * 1.4).norm();
        }
        Some(dir)
    }

    /// If we pushed into the same spot twice, risk a charge there. Drawing
    /// still costs whatever was in our hands and a solid box can waste the shot.
    fn spray_obstruction(&self, i: usize, b: &mut Brain, me: &Actor, input: &mut Input) -> bool {
        let Some(at) = b.obstruction(self.time) else { return false };
        if b.stuck <= BLOCK_PROBE || b.detour.is_none_or(|(_, until)| self.time < until)
            || me.charges == 0 || !matches!(me.job, Job::None | Job::Draw) || matches!(b.goal, Goal::Rescue(_))
        {
            return false;
        }
        let aim = (at - me.pos).norm();
        // Aim at the centre of a known box, but measure reach to its face.
        let gap = b.obstacles.iter().find(|prop| prop.c == at)
            .map_or_else(|| at.dist(me.pos), |prop| prop.push(me.pos).0);
        if gap >= BLOCK_REACH || V2::facing(me.yaw).dot(aim) <= 0.5 {
            return false;
        }
        self.look(i, input, at, 0.75, 7.0);
        if me.tool != Tool::Spray {
            if me.job == Job::None { input.buttons |= btn::DRAW; }
        } else if self.tick.is_multiple_of(2) && V2::facing(input.yaw).dot(aim) > 0.94 {
            input.buttons |= btn::FIRE;
            b.clear_obstruction();
        }
        true
    }

    /// Input that walks along `dir` while looking wherever `input.yaw` says.
    fn walk(input: &mut Input, dir: V2) {
        let f = V2::facing(input.yaw);
        input.mz = dir.dot(f);
        input.mx = dir.dot(v2(-f.z, f.x));
    }

    /// Close the gap while keeping the spray aimed at the action.
    fn close_in(&mut self, i: usize, b: &mut Brain, input: &mut Input, at: V2, stop: f32) {
        if let Some(dir) = self.route(i, b, at, stop) {
            Self::walk(input, dir);
        }
    }

    fn look(&self, i: usize, input: &mut Input, at: V2, y: f32, rate: f32) {
        let a = &self.actors[i];
        let to = at - a.pos;
        input.yaw = turn(a.yaw, to.yaw(), rate);
        let pitch = (y - a.eye()).atan2(to.len().max(0.3));
        input.pitch = a.pitch + clamp(pitch - a.pitch, -4.0 * DT, 4.0 * DT);
    }

    pub(crate) fn rally(&mut self, by: usize) {
        let at = self.actors[by].pos;
        let mut near: Vec<(f32, usize)> = (0..self.actors.len())
            .filter(|&j| j != by && self.actors[j].team == Team::Miner && self.actors[j].alive && !self.actors[j].human)
            .map(|j| (self.actors[j].pos.dist(at), j))
            .collect();
        near.sort_by(|a, b| a.0.total_cmp(&b.0));
        // A bot asks for one friend, out of whoever has their hands free.
        let bot = !self.actors[by].human;
        if bot { near.retain(|&(d, j)| d < RALLY_BOTS && self.actors[j].free_miner() && !self.actors[j].laden()); }
        for &(_, j) in near.iter().take(if bot { 1 } else { 2 }) {
            let until = self.time + 22.0;
            self.actors[j].brain.go(Goal::Follow(by), until);
        }
    }

    // ---- Miners ----

    fn think_miner(&mut self, i: usize, b: &mut Brain) -> Input {
        let now = self.time;
        let me = self.actors[i].clone();
        let mut input = Input { yaw: me.yaw, pitch: me.pitch * 0.9, ..Input::default() };
        if !me.head_down() {
            self.notice_obstacles(b, &me);
        }
        if b.offered.is_some_and(|p| p.dist(me.pos) >= HANDOFF) {
            b.offered = None;
        }
        // Buttons a bot presses are released on alternate ticks so that each one is a fresh press.
        let pulse = self.tick.is_multiple_of(2);

        match me.held {
            Held::Snared(m) | Held::Grappled(m) => {
                self.look(i, &mut input, self.actors[m].pos, 0.8, 9.0);
                if b.react == 0.0 {
                    // Panic is slower than practice.
                    b.react = now + self.rng.range(0.55, 1.5) + me.fear * 0.004;
                }
                if now > b.react && pulse {
                    input.buttons |= btn::FIRE;
                }
                return input;
            }
            Held::No => b.react = 0.0,
        }

        let reading = me.sweep.tick > 0 && me.sweep.tick + 1 == self.tick;
        if self.lift == Lift::Waiting && matches!(me.job, Job::None | Job::Draw | Job::Scan(_))
            && (reading || self.tick % 12 == i as u32 % 12) {
            self.notice_lids(b, &me);
            if reading && me.sweep.bearing.is_some() && matches!(b.goal, Goal::Survey(_)) {
                b.until = 0.0;
            }
        }

        if self.tick % CREW_LOOK == i as u32 % CREW_LOOK { self.watch_crew(i, b, &me); }
        b.settle(me.pos);
        // A mimic with its legs out, in plain view.
        let threat = (0..self.actors.len())
            .filter(|&m| {
                let o = &self.actors[m];
                o.team == Team::Mimic && (o.set < 0.5 || o.tag > 0.0) && self.miner_sees(i, m)
            })
            .map(|m| (me.pos.dist(self.actors[m].pos), m))
            .min_by(|a, b| a.0.total_cmp(&b.0));
        if let Some((d, m)) = threat {
            let o = &self.actors[m];
            let (at, repelled, busy) = (o.pos, o.repelled > 0.0, o.victim().is_some());
            b.sign(at, now, 1.0, false);
            if d < SPRAY_RANGE - 0.3 && me.charges > 0 && !repelled {
                self.look(i, &mut input, at, 0.7, 8.0);
                if V2::facing(input.yaw).dot((at - me.pos).norm()) > 0.93 && pulse && self.rng.chance(0.12) {
                    input.buttons |= btn::FIRE;
                }
                if busy {
                    self.close_in(i, b, &mut input, at, 0.0);
                } else {
                    // Keep facing the hunter and back along a box at our heels.
                    let mut away = (me.pos - at).norm();
                    if let Some(prop) = b.blocking_prop(me.pos, me.pos + away * TILE) {
                        let along = prop.push(me.pos).1.perp();
                        away = along * along.dot(away).signum();
                    }
                    Self::walk(&mut input, away * 0.8);
                }
                return input;
            }
            // Too far to spray, too close to turn your back on.
            if d > 3.5 && d < 8.0 && !busy && self.wants_flare(&me, at) {
                self.look(i, &mut input, at, 0.9, 8.0);
                if V2::facing(input.yaw).dot((at - me.pos).norm()) > 0.95 && pulse && self.rng.chance(0.06) {
                    input.buttons |= btn::FLARE;
                }
            }
            // If the pair both run, the hunter can turn them back down
            // the same passage forever. Let the minder clear the way.
            if let Goal::Follow(j) = b.goal && !busy && !repelled && me.charges > 0 && me.cells == 0
                && d < 7.0 && self.actors[j].pos.dist(at) < 7.0 {
                self.look(i, &mut input, at, 0.8, 8.0);
                self.close_in(i, b, &mut input, at, 0.0);
                input.buttons |= btn::DRAW;
                return input;
            }
            // Couriers and a crew racing the clock take the gap when
            // a hunter is visibly backing out of a cloud.
            let committed = me.carrying() || self.late();
            if now >= b.flee_again && d < 7.0 && !busy && !(committed && o.reeling())
                && !matches!(b.goal, Goal::Flee(_) | Goal::Rescue(_) | Goal::Board)
            {
                let away = (me.pos - at).norm();
                let mut best = (f32::MIN, me.pos);
                for _ in 0..12 {
                    let t = self.rng.range(-1.3, 1.3);
                    let dir = v2(away.x * t.cos() - away.z * t.sin(), away.x * t.sin() + away.z * t.cos());
                    let run = self.map.cast(me.pos, dir, 13.0) - 0.8;
                    let p = me.pos + dir * run.max(0.0);
                    let score = p.dist(at) + self.light_at(p) * 4.0;
                    if self.nav.is_free(p) && score > best.0 {
                        best = (score, p);
                    }
                }
                if me.pos.dist(best.1) > FLEE_MIN {
                    b.go(Goal::Flee(best.1), now + FLEE_FOR);
                } else {
                    // Don't abandon the job every tick for the same dead end.
                    b.flee_again = now + FLEE_FOR;
                }
            }
        }

        // Someone is being eaten. Nothing else matters with something to spray, or near enough to use both hands.
        if !matches!(b.goal, Goal::Rescue(_)) && b.think <= now {
            let range = if me.charges > 0 { RESCUE_RANGE } else { PULL_RANGE };
            let caught = (0..self.actors.len())
                .filter(|&j| j != i && self.actors[j].alive && matches!(self.actors[j].held, Held::Grappled(_)))
                .map(|j| (me.pos.dist(self.actors[j].pos), j))
                .filter(|(d, j)| *d < range && self.can_attempt_rescue(i, *j))
                .min_by(|a, b| a.0.total_cmp(&b.0));
            if let Some((d, j)) = caught {
                // Two on the way are enough, unless they have further to come than this one.
                let at = self.actors[j].pos;
                let helpers = self.mates(i).filter(|&(k, a)| k != j && a.free_miner() && a.pos.dist(at) < d && self.nearing(b, k, at)).count();
                // It takes a moment to place a scream, and not everyone runs toward it.
                if helpers < 2 && self.rng.chance(0.75) {
                    b.go(Goal::Rescue(j), now + 9.0);
                }
            }
            b.think = now + 0.5;
        }

        // Something moved behind them while they had their head down. Nothing is lost by looking but the time.
        if now < b.glance.0 {
            self.look(i, &mut input, b.glance.1, 1.2, 9.0);
            return input;
        }
        if me.head_down() && now > b.glance.0 + LOOK_AGAIN && let Some((at, close)) = b.just_heard(me.pos, now) {
            let up = self.rng.chance(LOOK_UP * (0.5 + b.caution) * close);
            b.glance = (now + if up { LOOK_FOR } else { -0.6 * LOOK_AGAIN }, at);
        }
        if threat.is_none() && self.clear_spore(i, b, &me, &mut input) {
            return input;
        }
        if self.spray_obstruction(i, b, &me, &mut input) || self.cover(i, b, &me, &mut input) {
            return input;
        }

        if now > b.until || b.stuck > 4.0 || !self.still_wants(i, b) {
            if b.stuck > 4.0 {
                b.avoid.push((b.path_to, now + 20.0));
            }
            // A breath between jobs: people stop, look round, and decide.
            let wall = matches!(b.goal, Goal::Visit(s) if self.map.stations[s].bay().is_some());
            if !wall && b.pause == 0.0 && self.lift == Lift::Waiting && !matches!(b.goal, Goal::Survey(_) | Goal::Flee(_) | Goal::Rescue(_)) {
                let hurry = self.late();
                let lead = me.carrying() || b.lids.iter().any(|l| l.wanted(self) && l.at.dist(me.pos) < 9.0);
                b.pause = now + if hurry || lead { self.rng.range(0.45, 1.8) } else { self.rng.range(1.2, 3.5) };
            }
            if now < b.pause {
                input.yaw = turn(me.yaw, me.yaw + (now * 1.3 + i as f32 * 2.1).sin(), 1.8);
                return input;
            }
            b.pause = 0.0;
            self.take_role(i, b, &me);
            // Choose the repair with the plan that sent me for the kit.
            // A fresh plan rules me out because both hands are full.
            let collected = me.parts && (matches!(b.goal, Goal::Take(_))
                || b.goal == Goal::Visit(self.map.station(Station::KitBench)));
            if !collected { b.plan = self.share_out(i, b); }
            let goal = self.choose(i, b);
            let limit = match goal {
                Goal::Board if self.lift == Lift::Waiting => 5.0,
                Goal::Drop => 1.0,
                // A load does not go to the wrong place because the walk was a long one.
                _ if me.carrying() => 40.0,
                Goal::Board => 200.0,
                _ => 26.0,
            };
            b.go(goal, now + limit);
        }
        if me.job == Job::None && self.tick % 24 == i as u32 {
            if matches!(b.goal, Goal::Survey(_) | Goal::Search(_)) { b.plan = self.share_out(i, b); }
            self.glance(i, b, &me);
        }
        self.pursue(i, b, &mut input, &me);
        // Take another fix from a new stretch of tunnel, not on every step.
        if self.awake.has(Awake::SALVAGE) && matches!(b.goal, Goal::Survey(_) | Goal::Search(_))
            && me.job == Job::None && !me.carrying() && input.buttons & (btn::USE | btn::ALT) == 0
            && me.sweep.charge >= 1.0 && me.sweep.left(self.tick) == 0.0 && me.pos.dist(LIFT) >= FIRST_SWEEP
            && (me.sweep.tick == 0 || me.pos.dist(me.sweep.origin) >= NEXT_SWEEP) {
            input.buttons |= btn::SWEEP;
        }
        // Both hands are full, and something was waiting there last time. Say so on the radio.
        if me.parts && b.asked <= now && let Goal::Visit(s) = b.goal {
            let at = self.map.stations[s].pos;
            let alone = !self.mates(i).any(|(_, a)| a.free_miner() && a.pos.dist(me.pos) < 9.0);
            if alone && me.pos.dist(at) > SIGN_NEAR && b.odds(at, now, self.hive()) > BAD_ERRAND {
                input.buttons |= btn::RALLY;
                b.asked = now + ASK_AGAIN;
            }
        }
        input
    }

    /// A reading can turn a miner's head round a bend. Estimate the extra
    /// walk before committing.
    fn detour(&self, i: usize, b: &Brain, me: &Actor) -> Option<V2> {
        let final_stop = match b.goal {
            Goal::Survey(v) => self.nav.survey[v],
            Goal::Search(at) if !b.lid(at)?.swept => at,
            Goal::Mine(v) => self.map.veins[v].pos,
            Goal::Visit(s) if self.map.stations[s].what == Station::Machine && !me.parts => self.map.stations[s].pos,
            _ => return None,
        };
        if me.carrying() { return None; }
        let direct = self.map.walk(me.pos, final_stop);
        let limit = LEAD_DETOUR * (1.0 - 0.7 * b.caution);
        b.lids.iter().filter(|p| p.swept && p.at.dist(me.pos) <= LEAD_RANGE).filter_map(|p| {
            if !p.wanted(self) { return None; }
            if self.wary(b, p.at) || self.theirs(i, b, Goal::Search(p.at)) { return None; }
            let first = self.map.walk(me.pos, p.at);
            let extra = first + self.map.walk(p.at, final_stop) - direct;
            (first <= direct + limit && extra <= limit).then_some((p.at, first))
        }).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(at, _)| at)
    }

    /// A nearby lid beats an empty stretch of floor. Both kinds of case
    /// arrive through the same observations.
    fn glance(&mut self, i: usize, b: &mut Brain, me: &Actor) {
        if let Some(at) = self.collect(i, b, me) {
            b.go(Goal::Take(at), self.time + 26.0);
            return;
        }
        if let Some(at) = self.detour(i, b, me) {
            b.go(Goal::Search(at), self.time + 26.0);
            return;
        }
        let limit = match b.goal {
            Goal::Search(at) if b.lid(at).is_some_and(|l| !l.swept) => (me.pos.dist(at) - 0.8).min(8.0),
            Goal::Survey(_) => LOOK_RANGE,
            _ => return,
        };
        if me.cells > 0 {
            return;
        }
        let next = b.lids.iter()
            .filter(|p| p.wanted(self) && me.pos.dist(p.at) < limit && !self.wary(b, p.at) && !self.theirs(i, b, Goal::Search(p.at)))
            .filter(|p| self.in_view(me, p.at))
            .min_by(|a, b| me.pos.dist(a.at).total_cmp(&me.pos.dist(b.at)));
        if let Some(p) = next && (matches!(b.goal, Goal::Survey(_)) || self.rng.chance(0.8)) {
            b.go(Goal::Search(p.at), self.time + 26.0);
        }
    }

    /// Worth reaching into for the crew's sake: a shut lid, or a cell that its region can spare.
    /// Everyone knows which jobs are done, so the hive can reason the same way.
    fn wanted(&self, p: &Prop) -> bool {
        Self::tempting(p) && self.lid_wanted(p.pos, p.kind == CRADLE)
    }

    fn lid_wanted(&self, at: V2, cradle: bool) -> bool {
        self.wanted_in(self.map.sector_at(at), cradle)
    }

    fn wanted_in(&self, s: usize, cradle: bool) -> bool {
        if cradle { self.spare(s) && self.cells_short() > 0 } else { s != BASE && self.lift == Lift::Waiting && (self.to_find() > 0 || self.clock > ACT3_AT * 0.5 && !self.blackout()) }
    }

    /// The place a miner is on the way to work at, for the tools that watch them.
    pub fn bound_for(&self, a: &Actor) -> Option<V2> {
        let to = self.errand(a);
        (to != a.pos && a.pos.dist(to) > 6.0).then_some(to)
    }

    /// Where a miner's present job will take them.
    fn errand(&self, a: &Actor) -> V2 {
        self.place(a.brain.goal).unwrap_or(a.pos)
    }

    /// Where a piece of work is, if it stays in one place.
    fn place(&self, goal: Goal) -> Option<V2> {
        Some(match goal {
            Goal::Survey(v) => self.nav.survey[v],
            Goal::Search(at) | Goal::Take(at) | Goal::Flush(at) => at,
            Goal::Mine(v) => self.map.veins[v].pos,
            Goal::Uproot(id) => self.gas.living(id)?.gas.pos,
            Goal::Visit(s) | Goal::Reach(s) => self.map.stations[s].pos,
            _ => return None,
        })
    }

    fn still_wants(&self, i: usize, b: &Brain) -> bool {
        let a = &self.actors[i];
        match b.goal {
            Goal::Survey(_) => !a.parts && a.ore == 0 && self.lift == Lift::Waiting,
            Goal::Search(at) => b.lid(at).is_some_and(|p| a.cells > 0 && p.socket() && self.takes_cell(self.map.sector_at(at))
                || (if p.cradle() { a.cell_room() } else { !a.laden() }) && p.wanted(self)),
            // Finish the armful, whatever somebody else has started on since.
            Goal::Mine(v) => !a.laden() && self.map.veins[v].yields(a.kit == Kit::Drill) > 0 && self.to_haul(i) > self.lying() && (a.kit == Kit::Drill || self.cut_at(v) < ORE_CAP),
            Goal::Uproot(id) => !a.laden() && a.kit == Kit::Drill && self.gas.living(id).is_some(),
            Goal::Take(p) => a.cell_room() && self.cores.iter().any(|c| c.dist(p) < 0.5)
                || !a.carrying() && self.parts.iter().any(|c| c.dist(p) < 0.5)
                || self.tools.iter().any(|t| t.at.dist(p) < 0.5 && self.fits(i, t) && t.kit != a.kit)
                || a.ore_room() > 0 && self.to_haul(i) > a.ore && self.heaps.iter().any(|h| h.0.dist(p) < 0.5),
            Goal::Reach(s) => {
                let region = self.map.stations[s].sector;
                a.cells > 0 && self.takes_cell(region) && !b.lids.iter().any(|l| l.socket() && !b.shuns(l.at, 1.0) && self.map.sector_at(l.at) == region)
            }
            Goal::Flush(at) => !a.laden() && a.charges > 0 && !b.shuns(at, 3.0),
            Goal::Drop => a.carrying(),
            Goal::Visit(s) => match self.offer(i, Focus::Station(s)) {
                // One crimper is enough for anybody, and two of them reaching for it is a race.
                Some(Job::Equip(_)) => (self.map.stations[s].what.kit() != a.kit
                    || a.torn() && self.shop.available(Kit::Harness) > 0 && self.shop.next_wear(Kit::Harness as usize - 1) < 1.0)
                    && !(self.map.stations[s].what == Station::Crimper && self.worn(i, Kit::Crimper)),
                // Take one to use it, or hang it up because nothing needs it.
                Some(Job::Kit(_)) => self.duty(i, b, a) == Some(b.goal),
                Some(_) => true,
                None => false,
            },
            Goal::Rescue(j) => self.actors[j].alive && matches!(self.actors[j].held, Held::Grappled(_))
                && self.can_attempt_rescue(i, j),
            Goal::Flee(p) => a.pos.dist(p) > 1.0,
            Goal::Follow(j) => {
                let other = &self.actors[j];
                other.free_miner() && (other.human || self.last_load(other) || self.map.sector_at(other.pos) != BASE)
            }
            Goal::Board => self.lift != Lift::Waiting || !self.can_call() && self.cores.is_empty(),
            _ => false,
        }
    }

    /// A crewmate bringing or gathering cargo the lift still needs.
    fn last_load(&self, a: &Actor) -> bool {
        self.lift == Lift::Waiting && (self.takes_cell(BASE) && a.cells > 0
            || self.ore < self.quota && (a.ore > 0 || self.cutting(a).is_some() || self.heaps.iter().any(|h| h.0.dist(a.pos) < 2.5)))
    }

    /// The seam somebody is standing at.
    fn cutting(&self, a: &Actor) -> Option<usize> {
        let near = |v: &Vein| v.yields(a.kit == Kit::Drill) > 0 && v.pos.dist(a.pos) < 2.2;
        (a.free_miner() && !a.laden()).then(|| self.map.veins.iter().position(near)).flatten()
    }

    /// Lumps lying at the foot of a seam.
    fn cut_at(&self, v: usize) -> i32 {
        let foot = self.map.veins[v].pos;
        self.heaps.iter().filter(|h| h.0.dist(foot) < SEAM_FOOT + HEAP_GAP * 0.5).map(|h| h.1).sum()
    }

    /// Richium still to get to the cart, over and above what the others have in their arms.
    fn to_haul(&self, i: usize) -> i32 {
        let carried: i32 = self.actors.iter().enumerate().filter(|(j, a)| *j != i && a.alive && !a.escaped).map(|(_, a)| a.ore).sum();
        self.quota - self.ore - carried
    }

    fn lying(&self) -> i32 {
        self.heaps.iter().map(|h| h.1).sum()
    }

    /// Richium still to cut, over and above what lies on the floor, what the others are at work on and what the
    /// press is about to send.
    fn to_cut(&self, i: usize) -> i32 {
        let coming: i32 = self.actors.iter().enumerate()
            .filter(|(j, _)| *j != i)
            .filter_map(|(_, a)| self.cutting(a).map(|v| self.map.veins[v].yields(a.kit == Kit::Drill))).sum();
        let press = if self.running(PROCESSING) { (PRESS_ORE - self.pressed).min((PRESS_WAIT / PRESS_EVERY) as i32) } else { 0 };
        self.to_haul(i) - self.lying() - coming - press
    }

    /// Time is short, or there are no lamps left to work by.
    fn late(&self) -> bool {
        self.clock <= ACT3_AT || self.blackout()
    }

    /// Pick what to do next: a plain score for each thing worth doing, less how far away it is.
    fn choose(&mut self, i: usize, b: &mut Brain) -> Goal {
        let me = self.actors[i].clone();
        if self.lift != Lift::Waiting {
            return if me.laden() { Goal::Drop } else { Goal::Board };
        }
        let (lift, cart) = (self.map.station(Station::Lift), self.map.station(Station::Cart));
        if let Some(goal) = self.second_load(i, b) {
            return goal;
        }
        if self.leave_it(i, b) {
            b.offered = Some(me.pos);
            return Goal::Drop;
        }
        if me.cells > 0 {
            return self.deliver(i, b);
        }
        if self.can_call() {
            return if me.laden() { Goal::Drop } else { Goal::Visit(lift) };
        }
        let full = self.tune().charges;
        let urgent = self.late();
        let (to_cut, to_haul) = (self.to_cut(i), self.to_haul(i));
        let need_cores = self.cells_short();
        let here = self.map.sector_at(me.pos);
        if me.ore > 0 {
            // Fill both arms if there is more a few steps away.
            let more = self.heaps.iter().filter(|h| me.ore_room() > 0 && to_haul > me.ore && !b.shuns(h.0, 1.0))
                .map(|h| (self.map.walk(me.pos, h.0), h.0)).filter(|h| h.0 < 6.0).min_by(|a, b| a.0.total_cmp(&b.0));
            return if to_haul <= 0 { Goal::Drop } else { more.map_or(Goal::Visit(cart), |h| Goal::Take(h.1)) };
        }
        let home = self.map.station(Station::Resupply);
        let stocked = self.stock() >= 1.0;
        // The trunk counts as Shaft all the way to the face. Only turn
        // back for a top-up here if the cabinet is close.
        let near = me.pos.dist(self.map.stations[home].pos);
        let top_up = me.fuel < 70.0 || me.charges < full && stocked;
        let empty = me.charges == 0 && stocked || me.fuel < 14.0 || me.fuel < 45.0 && me.charges < 2 && stocked;
        if here == BASE && near < 16.0 && top_up && (!urgent || empty) {
            return Goal::Visit(home);
        }
        // Fuel only comes from the cabinet. A tap on the way there will do for a can.
        if me.charges == 0 && me.fuel >= 14.0 && !me.parts && let Some((_, s)) = self.nearest_spray(&me) {
            return Goal::Visit(s);
        }
        if empty && !urgent && !me.parts {
            return Goal::Visit(home);
        }
        if !urgent && !me.parts && let Some(goal) = self.tinker(i, &me, b) {
            return goal;
        }
        if let Some(goal) = self.duty(i, b, &me) {
            return goal;
        }
        if here == BASE && near < 20.0 && !urgent && let Some(goal) = self.outfit(i, &me, b, to_cut > 0) {
            return goal;
        }

        b.visited.resize(self.nav.survey.len(), -1000.0);
        let b = &*b;
        let mut best = (f32::MIN, Goal::Idle);
        let mut consider = |score: f32, goal: Goal, taken: bool, rng: &mut Rng| {
            let score = score + rng.range(0.0, 5.0) + self.own_work(b, goal) - if taken { 45.0 } else { 0.0 };
            if score > best.0 {
                best = (score, goal);
            }
        };
        // A branch is a long way from help, so go where somebody else is going. Two is company.
        let crew: Vec<V2> = self.mates(i).filter(|(_, a)| a.free_miner()).map(|(j, _)| self.heading(b, j)).collect();
        let far = |p: V2| {
            let near = crew.iter().map(|c| c.dist(p)).fold(COMPANY_RANGE, f32::min);
            let crowd = crew.iter().filter(|c| c.dist(p) < COMPANY_RANGE).count().saturating_sub(1) as f32;
            self.map.walk(me.pos, p) - COMPANY * (1.0 - near / COMPANY_RANGE)
                + crowd * CROWD
                + if b.shuns(p, 4.5) { 30.0 } else { 0.0 } + self.dread(i, b, p)
        };
        // Clear the far end first, and work back towards the lift.
        let order = |s: usize| (self.map.mouths[s].z - LIFT.z) / 50.0 * FAR_FIRST;
        let mut rng = self.rng.clone();
        // Whoever has a harness should be the one to fetch it. The rest leave it where it lies if they can.
        let hauler = self.actors.iter().enumerate().any(|(j, a)| j != i && a.free_miner() && a.harnessed());
        let haul = if me.harnessed() { HAULER } else if hauler { -LEAVE_IT } else { 0.0 };
        if need_cores > 0 {
            for &c in &self.cores {
                consider(62.0 + haul - far(c), Goal::Take(c), self.theirs(i, b, Goal::Take(c)), &mut rng);
            }
        }
        let mut known = [false; SECTORS];
        // What a lid might hold is worth more the longer there is to use it.
        let early = 12.0 * self.clock / CLOCK;
        // The lift is short of a cell that nobody has seen. Somewhere there is a lid with one in it.
        let hunt = self.to_find() > 0;
        for p in &b.lids {
            if !p.wanted(self) { continue; }
            let s = self.map.sector_at(p.at);
            let base = if p.cradle() {
                64.0 + haul + order(s)
            } else {
                (if hunt { 60.0 } else { 36.0 + early }) + self.hope(i, p.at) + if p.swept { 8.0 } else { 0.0 } - if !self.lamps_fed(s) { 8.0 } else { 0.0 }
            };
            let goal = Goal::Search(p.at);
            let taken = self.theirs(i, b, goal);
            known[s] |= !taken && !self.wary(b, p.at);
            consider(base - far(p.at), goal, taken, &mut rng);
        }
        for (v, &p) in self.nav.survey.iter().enumerate() {
            let s = self.map.sector_at(p);
            // Find the cell in a region that can spare it, or somewhere with lids nobody has seen.
            let machine = self.map.machine(s).map(|m| self.map.stations[m].pos);
            let cell = need_cores > 0 && self.spare(s) && machine.is_some_and(|m| m.dist(p) < 7.0);
            if known[s] || s == BASE || !cell && !hunt && (urgent || !self.lamps_fed(s)) { continue; }
            let recent = (b.visited[v] + SWEEP_MEMORY - self.time).max(0.0);
            let goal = Goal::Survey(v);
            let base = if cell { 54.0 } else if hunt { 40.0 + self.hope(i, p) } else { 16.0 + early };
            let signal = if me.sweep.covers(self.tick, p) { TAG_DETOUR } else { 0.0 };
            consider(base + signal - recent - far(p), goal, self.theirs(i, b, goal), &mut rng);
        }
        if to_haul > 0 {
            for &(p, lumps) in &self.heaps {
                let worth = HEAP_WORTH + 2.0 * lumps as f32 + haul;
                consider(worth - far(p) * 0.8, Goal::Take(p), self.theirs(i, b, Goal::Take(p)), &mut rng);
            }
        }
        for t in self.tools.iter().filter(|t| self.covets(i, t)) {
            consider(TOOL_WORTH - far(t.at), Goal::Take(t.at), self.theirs(i, b, Goal::Take(t.at)), &mut rng);
        }
        // Nobody should carry a load home alone, or a kit to where something was waiting last time.
        for (j, a) in self.actors.iter().enumerate().filter(|(j, a)| *j != i && a.laden() && a.free_miner()) {
            let escorted = self.actors.iter().enumerate().any(|(k, o)| k != i && k != j && o.free_miner() && o.pos.dist(a.pos) < 9.0);
            let needed = if a.hauling() { self.map.sector_at(a.pos) != BASE } else {
                a.kit == Kit::Wrench && b.odds(self.heading(b, j), self.time, self.hive()) > BAD_ERRAND
            };
            if !escorted && me.charges > 0 && needed {
                consider(ESCORT - me.pos.dist(a.pos) * 1.15, Goal::Follow(j), self.theirs(i, b, Goal::Follow(j)), &mut rng);
            }
        }
        for (worth, j) in self.charges_of(i, b, &me) {
            consider(worth - self.map.walk(me.pos, self.actors[j].pos), Goal::Follow(j), self.theirs(i, b, Goal::Follow(j)), &mut rng);
        }
        if to_cut > 0 {
            for (v, vein) in self.map.veins.iter().enumerate().filter(|(_, v)| v.yields(me.kit == Kit::Drill) > 0) {
                let more = if me.kit == Kit::Drill { 29.0 } else { 0.0 };
                consider(41.0 + more - far(vein.pos) * 0.8, Goal::Mine(v), self.theirs(i, b, Goal::Mine(v)), &mut rng);
            }
        }
        // Whoever has the drill goes after the roots, the grown ones first.
        if me.kit == Kit::Drill {
            for s in self.gas.spores.iter().filter(|s| s.stage > 0 && s.seen) {
                let goal = Goal::Uproot(s.id);
                consider(ROOT_WORTH + ROOT_STAGE * s.stage as f32 - far(s.gas.pos) * 0.8, goal, self.theirs(i, b, goal), &mut rng);
            }
        }
        // Go and see whether there is a hunter where there ought to be one.
        if let Some((worth, at)) = self.quarry(b, &me) {
            consider(worth - self.map.walk(me.pos, at), Goal::Flush(at), false, &mut rng);
        }
        // Cut off a short before it takes every lamp in the mine. The worse it gets, the further anybody will come.
        for sector in (1..SECTORS).filter(|&s| self.shorted[s]) {
            let Some(s) = self.map.receptacle(sector).filter(|&s| self.offer(i, Focus::Station(s)).is_some()) else { continue };
            let goal = Goal::Visit(s);
            consider(SHORT_WORTH + SHORT_PANIC * (1.0 - self.grid) - far(self.map.stations[s].pos), goal, self.theirs(i, b, goal), &mut rng);
        }
        // Stop the crew's spray running away, put a collar on, or fill up in passing.
        for pipe in &self.gas.pipes {
            let goal = Goal::Visit(pipe.station);
            let base = match self.offer(i, Focus::Station(pipe.station)) {
                Some(Job::Seal(_)) => 62.0,
                Some(Job::Fit(_)) => 40.0,
                Some(Job::Resupply(_)) => 42.0,
                _ => continue,
            };
            consider(base - far(self.map.stations[pipe.station].pos), goal, self.theirs(i, b, goal), &mut rng);
        }
        self.rng = rng;
        if best.1 != Goal::Idle || need_cores > 0 || to_cut > 0 {
            return best.1;
        }

        // All the work has an owner. Cover one of them, including in
        // the long central passage. Spare hands cover the return route.
        if me.charges > 0 {
            let partner = self.actors.iter().enumerate()
                .filter(|(j, a)| *j != i && a.free_miner() && self.last_load(a) && !self.theirs(i, b, Goal::Follow(*j)))
                .min_by(|(_, a), (_, c)| me.pos.dist(a.pos).total_cmp(&me.pos.dist(c.pos)));
            if let Some((j, _)) = partner {
                return Goal::Follow(j);
            }
        }
        Goal::Board
    }

    fn pursue(&mut self, i: usize, b: &mut Brain, input: &mut Input, me: &Actor) {
        let now = self.time;
        let (target, y, stop) = match b.goal {
            Goal::Survey(v) => (self.nav.survey[v], 1.4, 1.0),
            Goal::Search(at) => match b.lid(at) {
                Some(lid) => lid.approach(),
                None => return,
            },
            Goal::Mine(v) => (self.map.veins[v].pos, 1.0, 1.35),
            Goal::Uproot(id) => match self.gas.living(id) {
                Some(s) => (s.gas.pos, 0.25, 1.3),
                None => return,
            },
            Goal::Take(p) => (p, 0.25, 1.2),
            Goal::Flush(p) => (p, 0.7, 4.0),
            Goal::Visit(s) if self.map.stations[s].what == Station::Valve => {
                let valve = &self.map.stations[s];
                // The pipe can be in reach from the side even when the
                // route to the tile in front runs into a trolley.
                if me.focus == Focus::Station(s) || me.job.mechanism() == Focus::Station(s) {
                    self.look(i, input, valve.pos, 1.18, 7.0);
                    input.buttons |= btn::USE;
                    return;
                }
                (valve.pos - V2::facing(valve.yaw) * 1.25, 1.18, 0.5)
            }
            Goal::Visit(s) if self.map.stations[s].what == Station::Receptacle => (self.map.stations[s].pos - V2::facing(self.map.stations[s].yaw) * 0.95, 0.85, 0.7),
            Goal::Visit(s) if self.map.stations[s].what == Station::Cart => (self.map.stations[s].pos, 0.8, 1.35),
            Goal::Visit(s) if self.map.stations[s].bay().is_some() => (self.map.stations[s].pos - V2::facing(self.map.stations[s].yaw) * 1.3, 1.35, 0.55),
            Goal::Visit(s) => (self.map.stations[s].pos, 1.15, 1.35),
            Goal::Rescue(j) => (self.actors[j].pos, 0.8, PULL_REACH),
            Goal::Flee(p) => (p, 1.4, 0.6),
            Goal::Follow(j) => (self.actors[j].pos, 1.4, 2.6),
            Goal::Board => return self.board(i, b, input, me),
            Goal::Reach(s) => return self.cast_about(i, b, s, input, me),
            Goal::Drop => {
                input.buttons |= if self.tick.is_multiple_of(2) { btn::DROP } else { 0 };
                return;
            }
            _ => return,
        };
        // What to look at once there, as opposed to where to stand.
        let face = match b.goal {
            Goal::Search(at) => at,
            Goal::Visit(s) => self.map.stations[s].pos,
            _ => target,
        };
        // Light the box and read the scanner while closing the last few metres.
        // Once the lid is in reach, scan or open it even if the path
        // to its front is blocked. A copy gets the same treatment.
        let in_hand = matches!(b.goal, Goal::Search(_))
            && matches!(me.focus, Focus::Prop(h) if self.prop(h).is_some_and(|p| p.pos == face))
            && matches!(self.offer(i, me.focus), Some(Job::Search(_) | Job::Seat(_)));
        let inspecting = in_hand || matches!(b.goal, Goal::Search(_))
            && me.pos.dist(face) <= SCAN_RANGE && self.map.sees(me.pos, face);
        if inspecting {
            self.look(i, input, face, y, 7.0);
            self.inspect(i, b, me, face, input);
            if in_hand {
                if input.buttons & btn::ALT == 0 {
                    input.buttons |= btn::USE;
                }
                return;
            }
        }
        if let Some(dir) = self.route(i, b, target, stop) {
            if !inspecting || b.at_doorway(me.pos).is_some() {
                input.yaw = turn(me.yaw, b.travel_yaw(me.pos, dir) + (now * 0.9 + i as f32 * 2.0).sin() * 0.22, 6.0);
            }
            Self::walk(input, dir);
            let far = me.pos.dist(target) > 14.0;
            let urgent = matches!(b.goal, Goal::Rescue(_) | Goal::Flee(_)) || self.blackout() && me.fuel > 8.0;
            // One more run would finish the harness, so walk the last loads home.
            let nurse = me.hauling() && me.wear > NURSE;
            if urgent || far && !nurse && me.fuel > if me.carrying() { 8.0 } else { 55.0 } {
                input.buttons |= btn::SPRINT;
            }
            return;
        }
        if !inspecting && !matches!(b.goal, Goal::Survey(_)) { self.look(i, input, face, y, 7.0); }
        match b.goal {
            Goal::Rescue(j) => {
                if let Held::Grappled(m) | Held::Snared(m) = self.actors[j].held {
                    let at = self.actors[m].pos;
                    self.look(i, input, at, 0.8, 9.0);
                    let to = at - me.pos;
                    if me.charges == 0 {
                        self.haul(i, b, me, j, m, input);
                    } else if to.len() > SPRAY_RANGE - 0.7 {
                        self.close_in(i, b, input, at, 0.0);
                    } else if V2::facing(input.yaw).dot(to.norm()) > 0.92 && self.tick.is_multiple_of(2) {
                        input.buttons |= btn::FIRE;
                    }
                }
            }
            Goal::Survey(v) => self.survey(b, v, input),
            Goal::Flush(at) => self.flush(i, b, at, input, me),
            Goal::Search(at) => {
                if !inspecting { self.inspect(i, b, me, at, input); }
                if input.buttons & btn::ALT != 0 { return; }
                b.stuck += DT;
                if b.stuck > 1.0 {
                    Self::walk(input, (face - me.pos).norm() * 0.5);
                }
            }
            Goal::Mine(_) | Goal::Uproot(_) => input.buttons |= btn::USE,
            Goal::Visit(s) if (self.map.stations[s].bay().is_some() || self.map.stations[s].what == Station::Receptacle) && me.focus != Focus::Station(s) => b.stuck += DT,
            Goal::Visit(s) => {
                // A press during a draw is lost. Tap the rack or peg
                // with free hands, but keep holding for longer jobs.
                let tap = self.offer(i, Focus::Station(s)).is_some_and(|job| {
                    job.at_once() || matches!(job, Job::Assemble(_)) && self.take_for_pipe(i, b, me)
                });
                if !tap || me.job == Job::None && me.before & btn::USE == 0 {
                    input.buttons |= btn::USE;
                }
            }
            Goal::Take(_) if matches!(me.focus, Focus::Core(_) | Focus::Kit(_) | Focus::Heap(_) | Focus::Tool(_)) => {
                if self.tick.is_multiple_of(2) {
                    input.buttons |= btn::USE;
                    // A floor exchange leaves the old tool in the same place.
                    // Replan after this attempt instead of taking it straight back.
                    if matches!(me.focus, Focus::Tool(_)) {
                        b.go(Goal::Idle, 0.0);
                    }
                }
            }
            Goal::Take(_) => {
                // The cell may be tucked behind a prop. Find a sightline
                // instead of repeatedly rattling the nearest lock.
                b.stuck += DT;
                if b.stuck > 0.4 {
                    Self::walk(input, V2::facing(input.yaw).perp() * 0.55);
                }
            }
            _ => {}
        }
    }

    /// Nothing to spray. Light the hunter up, get hold of them and swing the way they give.
    fn haul(&mut self, i: usize, b: &mut Brain, me: &Actor, v: usize, m: usize, input: &mut Input) {
        let at = self.actors[m].pos;
        if me.pos.dist(at) < 6.0 && self.wants_flare(me, at) && self.rng.chance(0.08) {
            input.buttons |= btn::FLARE;
        }
        if me.laden() {
            input.buttons |= if self.tick.is_multiple_of(2) { btn::DROP } else { 0 };
        } else if me.job.pulling() {
            input.yaw = self.swing(i, b, m, v);
        } else if self.can_pull(i) == Some(v) {
            input.buttons |= if self.tick.is_multiple_of(2) { btn::USE } else { 0 };
        } else {
            self.close_in(i, b, input, self.actors[v].pos, 0.0);
        }
    }

    /// Look every so often, as a person would, and swing towards what that look said.
    fn swing(&mut self, i: usize, b: &mut Brain, m: usize, v: usize) -> f32 {
        let (Some(tug), now) = (self.actors[m].tug, self.time) else { return self.actors[i].yaw };
        if now > b.swing.0 {
            // A hunter that has shaken them off keeps going, and one that cannot get further round turns back.
            let clear = tug.centre() - self.pulled_to(m, v);
            let caught = clear.abs() < tug.half(self.actors[m].exposure);
            let to = if i != m { tug.centre() * self.mirror(i, m, v) }
                else if caught && tug.twist.abs() > 0.5 { -tug.twist.signum() } else { clear.signum() };
            b.swing = (now + BOT_READ * self.rng.range(0.8, 1.3), to + self.rng.range(-BOT_SWAY, BOT_SWAY), self.lean(i, m, v));
        }
        let step = BOT_LEAN * DT;
        b.swing.2 = clamp(b.swing.2 + clamp(b.swing.1 - b.swing.2, -step, step), -1.0, 1.0);
        swing_to(self.straight(i, m, v), b.swing.2)
    }

    /// A flare is worth throwing where it is dim and nothing is burning yet.
    fn wants_flare(&self, me: &Actor, at: V2) -> bool {
        me.flares > 0 && self.light_at(at) < 0.4 && self.flares.iter().all(|f| f.pos.dist(at) > 7.0)
    }

    /// Meet the last load in the trunk. Leave its centre clear and
    /// fall back with the carrier as they approach the lift.
    fn guard_post(&self, i: usize, angle: f32) -> V2 {
        if self.lift == Lift::Waiting {
            let far = self.actors.iter()
                .filter(|a| a.free_miner() && self.last_load(a))
                .map(|a| {
                    let s = self.map.sector_at(a.pos);
                    if s == BASE { a.pos.z } else { self.map.mouths[s].z }
                })
                .fold(LIFT.z, f32::max);
            if far > self.map.mouths[BASE].z {
                let side = if i.is_multiple_of(2) { -1.0 } else { 1.0 };
                let depth = 0.45 + 0.1 * (i % 3) as f32;
                return LIFT + v2(side, (far - LIFT.z) * depth);
            }
        }
        LIFT + v2(angle.sin(), angle.cos().abs()) * 4.6
    }

    /// A rider who leaves needs a partner to hold the lift, and time for
    /// a trip through the gate and back. Budget at a walk to allow for the pull.
    fn can_attempt_rescue(&self, i: usize, j: usize) -> bool {
        let Lift::Open(left) = self.lift else { return true };
        let pos = self.actors[i].pos;
        let friend = self.actors[j].pos;
        if !Self::aboard(pos) || Self::aboard(friend) || self.pull_reaches(i, j) { return true; }

        // A crowd can't all get through the gate at once. Leave the
        // approach to the two nearest hands.
        let distance = pos.dist(friend);
        let ahead = self.mates(i).filter(|(_, a)| a.free_miner() && a.pos.dist(friend) < distance);
        if ahead.take(2).count() == 2 { return false; }

        let gate = LIFT + v2(0.0, LIFT_HALF);
        let round_trip = pos.dist(gate) + 2.0 * gate.dist(friend);
        left * WALK > round_trip && self.mates(i).any(|(_, a)| a.free_miner() && Self::aboard(a.pos))
    }

    fn board(&mut self, i: usize, b: &mut Brain, input: &mut Input, me: &Actor) {
        let door = LIFT_APPROACH;
        if matches!(self.lift, Lift::Open(_)) {
            // Once aligned, back all the way in. A circle around the approach point
            // can send miners at either edge of the doorway back out mid-step.
            let aligned = (me.pos.x - LIFT.x).abs() < LIFT_HALF - 0.5 && (LIFT.z..door.z + 1.4).contains(&me.pos.z);
            if Self::aboard(me.pos) || aligned {
                let (x, z) = BOARD_PLACES[i];
                let to = LIFT + v2(x, z) - me.pos;
                self.look(i, input, door + v2(0.0, 3.0), 1.2, 5.0);
                if to.len() > 0.3 {
                    Self::walk(input, to.norm());
                }
                return;
            }
            if let Some(dir) = self.route(i, b, door, 0.6) {
                input.yaw = turn(me.yaw, b.travel_yaw(me.pos, dir), 7.0);
                Self::walk(input, dir);
                input.buttons |= btn::SPRINT;
            }
            return;
        }
        let a = i as f32 * 1.7;
        let hold = self.guard_post(i, a);
        if me.charges < self.tune().charges && self.stock() >= 1.0 && me.pos.dist(LIFT) < 12.0 {
            let s = self.map.station(Station::Resupply);
            let at = self.map.stations[s].pos;
            if let Some(dir) = self.route(i, b, at, 1.35) {
                input.yaw = turn(me.yaw, b.travel_yaw(me.pos, dir), 7.0);
                Self::walk(input, dir);
            } else {
                self.look(i, input, at, 1.15, 7.0);
                input.buttons |= btn::USE;
            }
        } else if let Some(dir) = self.route(i, b, hold, 0.9) {
            input.yaw = turn(me.yaw, b.travel_yaw(me.pos, dir), 7.0);
            Self::walk(input, dir);
            input.buttons |= btn::SPRINT;
        } else {
            // Backs to the shaft, watching the dark. A flare on the approach keeps the furniture honest.
            let out = me.pos + (me.pos - LIFT).norm() * 5.0;
            if self.lift != Lift::Waiting && self.wants_flare(me, out) && self.rng.chance(0.02) {
                input.buttons |= btn::FLARE;
            }
            self.look(i, input, out + v2((self.time * 0.8 + a).sin(), 0.0) * 4.0, 1.2, 3.0);
        }
    }

    // ---- Mimics ----

    fn think_mimic(&mut self, i: usize, b: &mut Brain) -> Input {
        let now = self.time;
        let me = self.actors[i].clone();
        let mut input = Input { yaw: me.yaw, ..Input::default() };
        if me.grip != Grip::Open || me.reeling() {
            b.go(Goal::Idle, 0.0);
            if me.tug.is_some() && let Some(v) = me.victim() {
                input.yaw = self.swing(i, b, i, v);
            }
            if me.stagger > 0.0 {
                b.shade = None;
            } else if me.reeling() {
                b.progress(me.pos);
                if b.shade.is_none_or(|p| p.dist(me.pos) < 0.6) || b.stuck > 0.8 {
                    b.shade = self.spray_cover(&me);
                    b.stuck = 0.0;
                }
                // The legs only go backwards, so it has to aim its back at shelter, and it aims badly.
                if let Some(to) = b.shade {
                    input.yaw = turn(me.yaw, (me.pos - to).yaw(), REPEL_TURN);
                } else {
                    self.back_out(&me, &mut input);
                }
            }
            return input;
        }
        self.listen(i, b, &me);
        if matches!(me.job, Job::Sabotage(_)) {
            input.buttons |= btn::USE;
            return input;
        }
        if me.job.changing() || matches!(me.job, Job::Spring { .. }) || self.latch_progress(i).is_some() {
            return input;
        }
        let hidden = me.set >= 1.0;

        let floodlit = me.exposure > SOOTHE && self.glare_here(me.pos) > SEAR;
        if (floodlit || me.seared && b.shade.is_some()) && !me.setting && !me.seized() {
            b.react = 0.0;
            if self.cool_off(b, &mut input, &me) {
                return input;
            }
        } else {
            b.shade = None;
        }

        if me.seized() {
            if !matches!(b.goal, Goal::Slink(_)) {
                // First get a few steps clear of the cloud. A distant shelter
                // can put the first bend of the route back through the spray.
                let to = self.spray_cover(&me).unwrap_or_else(|| self.refuge(b, me.pos));
                b.go(Goal::Slink(to), now + 9.0);
            }
        } else if let Some(v) = self.prey(i).filter(|&v| self.worth_a_spring(i, b, &me, v)) {
            if self.wants_to_strike(b, &me) {
                self.look(i, &mut input, self.actors[v].pos, 1.0, 30.0);
                input.yaw = (self.actors[v].pos - me.pos).yaw();
                if me.cooldown <= 0.0 && self.tick.is_multiple_of(2) {
                    input.buttons |= btn::FIRE;
                }
                return input;
            }
        } else {
            b.react = 0.0;
            if self.prey(i).is_none() { b.passer = None; }
            if !me.setting && me.set <= 0.0 && me.job == Job::None && self.flank(i, b, &mut input, &me) {
                return input;
            }
        }

        if self.tick % 60 == i as u32 && self.shed_for_trip(b, &me) {
            input.buttons |= btn::DRAW;
            return input;
        }
        let called = self.lift != Lift::Waiting;
        if called && !me.setting && b.goal == Goal::Intercept && self.tick % 30 == i as u32
            && matches!(self.lift, Lift::Called(t) if t > LAST_RUSH) && let Some(cut) = self.mischief(&me) {
            // There is still a grid to bring down before they get away.
            b.go(cut, now + 20.0);
        }
        if called && !me.seized() && !matches!(b.goal, Goal::Cut(s) if self.live(s) && now < b.until) {
            self.intercept(i, b, &mut input, &me);
            return input;
        }

        // Whoever stares at a box can keep it a box, but not once the hive has come out for them.
        let pinned = me.seen && !self.prowling();
        if me.setting {
            // Sitting still is the whole job, until it stops paying.
            let near = self.closest_heard(b, me.pos, 9.0);
            let repair = now < b.until && self.at_wreck(me.pos) && self.can_signal(i);
            if me.answered == self.tick {
                b.patience = b.patience.max(now + WAIT_FOR_BOOTS);
            }
            if near.is_some_and(|(_, c)| self.clock > 0.0 || self.gas.spray_at(c.at) <= BURST_BITE) || repair {
                b.patience = b.patience.max(now + 7.0);
            } else if self.tick.is_multiple_of(30) && self.closest_heard(b, me.pos, 16.0).is_none() && !self.worth_waiting(me.pos) {
                // This room has been picked clean. Nobody is coming back to it.
                b.patience = b.patience.min(now + 5.0);
            }
            if hidden && self.sow(i, &me, &mut input) {
                return input;
            }
            if hidden && !pinned && !repair && !self.baiting(i, &me) && self.tick % 60 == i as u32
                && let Some(hunt) = self.stalk(i, b, me.pos)
            {
                b.go(hunt, now + 11.0);
                input.buttons |= btn::SET;
                return input;
            }
            // A short draws the repair crew. Sound like a source of parts
            // even if they've reached the room, and let them come to us.
            if !me.calling && self.can_signal(i) && (near.is_none() || repair) && self.tick % 60 == i as u32 {
                input.buttons |= btn::USE;
            } else if hidden && !me.calling && now > b.ping && near.is_none() && self.rng.chance(0.002) {
                b.ping = now + 14.0;
                input.buttons |= btn::ALT;
            }
            let exposed = me.tag > 0.0 && self.scan_progress(i) == 0.0;
            if now > b.patience && !pinned || exposed && now > b.react {
                input.buttons |= btn::SET;
                b.go(Goal::Idle, 0.0);
            }
            return input;
        }
        let patrolling = self.clock == 0.0 && matches!(b.goal, Goal::Slink(_));
        if (matches!(b.goal, Goal::Lurk { .. }) || patrolling) && self.tick % 60 == i as u32 && !me.seized()
            && let Some(hunt) = self.stalk(i, b, me.pos)
        {
            b.go(hunt, now + 11.0);
        }

        // Caught walking: freeze if it might pass for scenery, otherwise get out of sight.
        if pinned && !me.native && !me.seized() && me.tag <= 0.0 {
            let watcher = b.recent(now).map(|(_, c)| c.at.dist(me.pos)).fold(99.0, f32::min);
            let nerve = if matches!(b.goal, Goal::Hunt(_)) { 3.6 } else { 7.0 };
            // Under a light it takes longer to fold, so it has to start from further off.
            if watcher > nerve * (1.0 + 0.5 * me.glare) && me.set <= 0.0 && self.tick.is_multiple_of(2) && self.fold_site(i).is_some() {
                input.buttons |= btn::SET;
                b.patience = now + self.rng.range(3.0, 7.0);
                return input;
            }
        }

        if !called && (now > b.until || b.stuck > 3.5 || b.goal == Goal::Idle) {
            let goal = self.plot(i, b, &me);
            let limit = match goal {
                Goal::Hunt(_) => 11.0,
                Goal::Slink(_) => 12.0,
                _ => 32.0,
            };
            b.go(goal, now + limit);
        }
        match b.goal {
            Goal::Cut(s) => {
                let at = &self.map.stations[s];
                if self.works[s].broken && !me.seen && !me.native && !me.seized()
                    && me.tag <= 0.0 && me.disguise().can_be_case()
                    && me.pos.dist(at.pos) < SABOTAGE_REACH && self.fold_site(i).is_some() {
                    input.buttons |= btn::SET;
                    b.go(Goal::Wait, now + 20.0);
                    b.patience = now + 12.0;
                } else if !self.live(s) || me.seized() || me.tag > 0.0 {
                    b.go(Goal::Idle, 0.0);
                } else if self.can_cut(i, s) {
                    self.look(i, &mut input, at.pos, 1.15, 9.0);
                    if me.focus == Focus::Station(s) && me.before & btn::USE == 0 {
                        input.buttons |= btn::USE;
                    }
                } else if let Some(dir) = self.route(i, b, at.pos, 0.9) {
                    input.yaw = turn(me.yaw, dir.yaw(), 8.0);
                    Self::walk(&mut input, dir);
                }
            }
            Goal::Lurk { spot, yaw, like } => {
                if let Some(dir) = self.route(i, b, spot, 0.3) {
                    input.yaw = turn(me.yaw, dir.yaw(), 8.0);
                    Self::walk(&mut input, dir);
                    // Close to the quarry, it creeps.
                    if self.closest_heard(b, me.pos, 7.0).is_some() {
                        input.buttons |= btn::CROUCH;
                    }
                } else {
                    let prop = self.map.props[like].clone();
                    if !me.wearing(&prop) && me.job == Job::None {
                        input.yaw = (prop.pos - me.pos).yaw();
                        input.buttons |= if self.tick.is_multiple_of(2) { btn::USE } else { 0 };
                        b.until = b.until.min(now + 3.0);
                    } else if me.job == Job::None {
                        input.yaw = turn(me.yaw, yaw - PI, 9.0);
                        if wrap_angle(me.body - yaw).abs() < 0.08 && self.tick.is_multiple_of(2) {
                            // If someone else took this spot, leave the crowd and try again.
                            if self.fold_site(i).is_none() {
                                b.go(Goal::Slink(self.refuge(b, me.pos)), now + 3.0);
                                return input;
                            }
                            // Nobody reaches into a box that has been emptied. Nobody looks twice at one either.
                            let trapper = self.nature(i).spring == [0.0; 3];
                            if !me.used && self.has_lid(i) && !trapper && self.rng.chance(0.25) {
                                input.buttons |= btn::LAMP;
                                return input;
                            }
                            input.buttons |= btn::SET;
                            // Rooms nobody has searched yet are worth a long wait, while the lights still allow one.
                            b.patience = now + self.rng.range(20.0, 45.0) * [1.0, 0.75, 0.5][self.act] * self.nature(i).wait;
                            if self.clock == 0.0 { b.patience = b.patience.max(now + INCUBATE + 3.0); }
                            b.goal = Goal::Wait;
                        }
                    }
                }
            }
            Goal::Wait => b.goal = Goal::Idle,
            Goal::Hunt(v) => {
                let reach = if self.prowling() { 60.0 } else { 22.0 };
                let target = b.heard[v].filter(|c| c.when > now - TRACK_FOR && c.at.dist(me.pos) <= reach);
                if let Some(c) = target {
                    if let Some(dir) = self.route(i, b, c.at, 1.2) {
                        input.yaw = turn(me.yaw, dir.yaw(), 8.0);
                        Self::walk(&mut input, dir);
                        // They will not see it. They might hear it.
                        if c.working && c.at.dist(me.pos) < CREEP_UP { input.buttons |= btn::CROUCH; }
                    } else if now > c.when + 0.5 {
                        b.heard[v] = None;
                        b.go(Goal::Idle, 0.0);
                    }
                } else {
                    b.go(Goal::Idle, 0.0);
                }
            }
            Goal::Slink(to) => match self.route(i, b, to, 0.8) {
                // Stop short of the spray while stumbling. Once we can hunt,
                // give up on shelter across the leak and pick a new goal.
                Some(dir) if me.repelled > 0.0 && !me.in_mist
                    && self.gas.spray_at(me.pos + dir * BLOCK_STEP) > BURST_BITE => {
                    if !me.seized() { b.go(Goal::Idle, 0.0); }
                }
                Some(dir) => {
                    input.yaw = turn(me.yaw, dir.yaw(), 8.0);
                    Self::walk(&mut input, dir);
                }
                None => b.go(Goal::Idle, 0.0),
            },
            _ => {}
        }
        input
    }

    /// Only for a long relocation. Estimate how much time running bare saves
    /// along the planned bends, including lamps on the way and the stop.
    fn shed_for_trip(&self, b: &Brain, me: &Actor) -> bool {
        if me.native || me.seen || me.set > 0.0 || me.tag > 0.0 || me.seized() || me.job != Job::None {
            return false;
        }
        match b.goal {
            Goal::Lurk { like, .. } if !me.wearing(&self.map.props[like]) => {}
            Goal::Intercept => {}
            _ => return false,
        }
        if self.closest_heard(b, me.pos, LIFT_RUNNER).is_some() {
            return false;
        }
        let mut cost = MORPH * (1.0 + LIGHT_SHAPE * me.glare);
        let mut from = me.pos;
        for &to in b.path.iter().skip(b.at) {
            let glare = self.lamps_on((from + to) * 0.5);
            let bare = self.pace(true, (glare * BARE_GLARE).min(1.0));
            let copy = self.pace(false, glare);
            cost += from.dist(to) * (1.0 / bare - 1.0 / copy);
            from = to;
        }
        cost < 0.0
    }

    /// A leak has no jet to face. If we back into a wall in the mist, turn
    /// and strafe until the way behind opens. Keep going through the faint
    /// fringe so a swerve across the edge can't reverse the turn.
    fn back_out(&self, me: &Actor, input: &mut Input) {
        let turning = me.input.mx.abs() == 1.0;
        if !me.in_mist && !turning { return; }
        let facing = V2::facing(me.yaw);
        if self.nav.is_free(me.pos - facing * BLOCK_STEP) || self.gas.spray_at(me.pos) == 0.0 { return; }

        let side = facing.perp() * BLOCK_STEP;
        let clear = |p| self.nav.is_free(p) && self.gas.spray_at(p) <= BURST_BITE;
        input.mx = if turning {
            me.input.mx
        } else if !clear(me.pos + side) && clear(me.pos - side) {
            -1.0
        } else {
            1.0
        };
        input.yaw += input.mx * REPEL_TURN * DT;
    }

    fn spray_cover(&self, me: &Actor) -> Option<V2> {
        let from = me.pos;
        let mist = self.mists.iter()
            .map(|mist| mist.pos)
            .filter(|&at| at.dist(from) < REPEL_CLEARANCE && self.map.sees(from, at))
            .min_by(|a, b| from.dist(*a).total_cmp(&from.dist(*b)))?;
        // When the jet landed behind us, turning to face it can put us back at the miner's boots.
        let crew = self.actors.iter()
            .filter(|a| a.free_miner() && a.pos.dist(from) < REPEL_CLEARANCE && self.hunter_sees(me, a))
            .map(|a| a.pos)
            .min_by(|a, b| from.dist(*a).total_cmp(&from.dist(*b)));
        self.find_shade(from, crew.unwrap_or(mist))
    }

    /// When light catches bare skin on the attack, back out facing the last sound.
    /// Crossing a lit passage alone is no reason to turn around.
    fn cool_off(&self, b: &mut Brain, input: &mut Input, me: &Actor) -> bool {
        let near = self.closest_heard(b, me.pos, REPEL_CLEARANCE).map(|(_, c)| c.at);
        if b.shade.is_none() && near.is_none() {
            return false;
        }
        if let Some(at) = near {
            input.yaw = turn(me.yaw, (at - me.pos).yaw(), 9.0);
        }
        let arrived = b.shade.is_none_or(|p| p.dist(me.pos) < 0.4);
        // Rest only where the skin can settle, or it waits for ever.
        if arrived && me.glare < SOOTHE && near.is_none_or(|p| p.dist(me.pos) > GRAB) {
            return true;
        }
        b.progress(me.pos);
        if arrived || b.stuck > 0.6 {
            // A dash can end on the wrong side of a pool of light. Once clear
            // of the threat, let the planned route carry us out of the room.
            let Some(at) = near else {
                b.shade = None;
                b.repath = 0.0;
                return false;
            };
            if b.shade.is_none() && !b.shuns(me.pos, GRAB) {
                b.avoid.push((me.pos, self.time + FLARE_HOT));
            }
            b.shade = self.find_shade(me.pos, at);
            b.stuck = 0.0;
            b.repath = 0.0;
        }
        let Some(to) = b.shade else { return false };
        Self::walk(input, (to - me.pos).norm());
        true
    }

    /// Prefer a short, clear run into darkness, ideally around a corner.
    fn find_shade(&self, from: V2, threat: V2) -> Option<V2> {
        let start = self.nav.nearest(from);
        let mut best = (f32::MAX, None);
        for step in 0..16 {
            let dir = V2::facing(step as f32 * PI / 8.0);
            for distance in [GRAB, GRAB * 2.0, GRAB * 3.0] {
                let p = from + dir * distance;
                if !self.nav.clear_line(start, p) {
                    break;
                }
                let mut cost = distance + self.glare_at(p) * 12.0;
                cost += (REPEL_CLEARANCE - threat.dist(p)).max(0.0) * 3.0;
                cost += (threat - from).norm().dot(dir) * 1.5;
                if !self.map.sees(threat, p) {
                    cost -= 3.0;
                }
                if cost < best.0 {
                    best = (cost, Some(p));
                }
            }
        }
        best.1
    }

    /// Aim at the miner while skirting the nearer shoulder. Split a head-on rush.
    fn flank(&self, i: usize, b: &mut Brain, input: &mut Input, me: &Actor) -> bool {
        let Some((v, _)) = self.closest_heard(b, me.pos, GRAB) else { return false };
        let miner = &self.actors[v];
        let to = miner.pos - me.pos;
        if !miner.free() || !miner.alive || to.len() >= GRAB || !self.hunter_sees(me, miner) {
            return false;
        }
        self.look(i, input, miner.pos, 1.0, 9.0);
        let front = V2::facing(miner.yaw);
        if front.dot(to) > 0.0 || miner.head_down() {
            return true;
        }
        let forward = to.norm();
        let offset = front.perp().dot(forward);
        let mut side = if let Some((dir, _)) = b.detour.filter(|&(_, until)| until > self.time) {
            dir
        } else if offset.abs() > 0.15 {
            offset.signum()
        } else if b.caution < 0.5 {
            1.0
        } else {
            -1.0
        };
        b.progress(me.pos);
        if b.stuck > 0.55 {
            side = -side;
            b.detour = Some((side, self.time + 2.0));
            b.stuck = 0.0;
        }
        let step = forward.perp() * side + forward * (to.len() - FLANK_RADIUS);
        Self::walk(input, step.norm());
        true
    }

    /// The alarm tells the entire hive where the miners have to go.
    fn intercept(&mut self, i: usize, b: &mut Brain, input: &mut Input, me: &Actor) {
        let patient = b.caution > 0.5;
        if b.goal != Goal::Intercept {
            b.go(Goal::Intercept, self.time + LIFT_STALK);
        }
        // Lie in ambush while the grid holds. Once that goes, so does every reason to wait.
        let waiting = !self.blackout() && matches!(self.lift, Lift::Called(t) if t > LAST_RUSH);
        let gate = LIFT + v2(0.0, LIFT_HALF + 1.0);
        let near = me.pos.dist(gate) < if patient { LIFT_OUTER } else { LIFT_INNER };
        let heard = self.closest_heard(b, me.pos, LIFT_PURSUIT).map(|(_, c)| c.at);
        // Hide on a runner's route. A scan or the lift's arrival flushes the ambush.
        let runner = heard.is_some_and(|at| me.pos.dist(at) < LIFT_RUNNER);
        // Even a bold hunter will let the flare burn down before trying that lane again.
        let burned = me.tag <= 0.0 && b.shuns(me.pos, LIFT_RUNNER);
        let ambush = (patient || self.time < b.until) && (near || runner);
        let can_wait = !me.native && waiting && (burned || ambush);
        if can_wait && me.hidden() && self.sow(i, me, input) {
            return;
        }
        if me.setting {
            if (!can_wait || me.tag > 0.0) && self.tick.is_multiple_of(2) {
                input.buttons |= btn::SET;
            }
            return;
        }
        if waiting && me.tag > 0.0 && !me.seen {
            // Lying low lets the tag wear off before the next approach.
            input.yaw = turn(me.yaw, (gate - me.pos).yaw(), 8.0);
            return;
        }
        if can_wait && (!me.seen || burned) && !me.seized() && self.fold_site(i).is_some() {
            if self.tick.is_multiple_of(2) {
                input.buttons |= btn::SET;
            }
            return;
        }
        let fallback = if waiting && patient {
            self.map.stations[self.map.station(Station::Resupply)].pos
        } else {
            gate
        };
        let target = heard.filter(|at| at.dist(gate) < LIFT_PURSUIT).unwrap_or(fallback);
        if let Some(dir) = self.route(i, b, target, 0.9) {
            input.yaw = turn(me.yaw, dir.yaw(), 8.0);
            Self::walk(input, dir);
        }
    }

    fn hunter_sees(&self, me: &Actor, a: &Actor) -> bool {
        let range = if a.light > 0.15 || self.shining(a) || me.exposure < SOOTHE { 18.0 } else { 6.0 };
        me.set < 0.5 && me.pos.dist(a.pos) < range && self.map.sees(me.pos, a.pos)
    }

    /// Update where a mimic believes the miners are: sight while roaming, sound always.
    fn listen(&self, i: usize, b: &mut Brain, me: &Actor) {
        b.heard.resize(self.actors.len(), None);
        if self.tick % 10 != i as u32 % 10 {
            return;
        }
        for (j, a) in self.actors.iter().enumerate() {
            if a.team != Team::Miner || !a.alive || a.escaped {
                b.heard[j] = None;
                continue;
            }
            let d = a.pos.dist(me.pos);
            let speed = a.vel.len();
            let loud = if a.crouch { 0.0 } else if speed > 3.6 { 26.0 } else if speed > 1.0 { 17.0 } else { 0.0 };
            let loud = match a.job {
                Job::None => loud,
                Job::Draw => f32::max(loud, DRAW_HEARING),
                _ => f32::max(loud, 26.0),
            };
            let loud = if a.fear > FEAR_HEARTBEAT { f32::max(loud, 9.0) } else { loud };
            let visible = self.hunter_sees(me, a);
            if d < loud || visible {
                // Footsteps give a direction of travel. Only an actual
                // sighting lets the hunter tell which way a miner is facing.
                let facing = if visible {
                    Some(V2::facing(a.yaw))
                } else {
                    b.heard[j].filter(|c| self.time - c.when < 0.6 && c.at.dist(a.pos) > 0.15)
                        .map(|c| (a.pos - c.at).norm())
                };
                let working = a.job.mechanism() != Focus::None || matches!(a.job, Job::Scan(_));
                let hauling = visible && a.hauling();
                let laden = visible && a.laden();
                let head_down = a.head_down();
                let bright = visible.then(|| self.lamps_on(a.pos) >= SEAR);
                let dark = visible.then(|| self.light_at(a.pos) < DARK);
                b.heard[j] = Some(Contact { at: a.pos, when: self.time, facing, working, hauling, laden, head_down, bright, dark });
            }
        }
    }

    fn closest_heard(&self, b: &Brain, from: V2, within: f32) -> Option<(usize, Contact)> {
        b.recent(self.time)
            .filter(|(_, c)| c.at.dist(from) < within)
            .min_by(|(_, a), (_, b)| a.at.dist(from).total_cmp(&b.at.dist(from)))
    }

    /// The shell has been listening for these footsteps. Begin the rise
    /// while the runner's back is close. On foot it takes longer to react.
    fn wants_to_strike(&mut self, b: &mut Brain, me: &Actor) -> bool {
        if b.react == 0.0 {
            let delay = if me.hidden() { self.rng.range(SPRING_REACTION.0, SPRING_REACTION.1) } else { self.rng.range(0.12, 0.45) };
            b.react = self.time + delay;
        }
        self.time >= b.react
    }

    /// How this body hunts when nobody is playing it.
    fn nature(&self, i: usize) -> &'static Nature {
        &NATURES[self.strain(i)]
    }

    /// A patient box waits for a hand on the lid. Once time runs out, even it follows a sound.
    fn baiting(&self, i: usize, me: &Actor) -> bool {
        self.clock > 0.0 && self.nature(i).spring == [0.0; 3] && me.hidden() && me.disguise().tempting()
    }

    /// From cover it can afford to choose. Out in the open, or once the lift is on its way, it takes what it can get.
    fn worth_a_spring(&mut self, i: usize, b: &mut Brain, me: &Actor, v: usize) -> bool {
        if !me.hidden() || self.lift != Lift::Waiting {
            return true;
        }
        let contact = b.heard.get(v).copied().flatten().filter(|c| c.when > self.time - TRACK_FOR);
        let doing = if contact.is_some_and(|c| c.head_down) { 0 } else if contact.is_some_and(|c| c.laden) { 1 } else { 2 };
        if b.passer.is_none_or(|p| (p.0, p.1) != (v, doing)) {
            let odds = self.nature(i).spring[doing];
            b.passer = Some((v, doing, self.rng.chance(odds)));
        }
        b.passer.is_some_and(|p| p.2)
    }

    /// Something to open in this room, or something of the crew's to break or to mend.
    fn worth_waiting(&self, p: V2) -> bool {
        self.map.props.iter().any(|q| q.pos.dist(p) < 8.0 && Self::tempting(q))
            || self.map.stations.iter().any(|s| s.what.breaks() && s.pos.dist(p) < 8.0)
    }

    /// Close to something broken that a wrench will have to come to.
    fn at_wreck(&self, p: V2) -> bool {
        self.map.stations.iter().zip(&self.works).any(|(s, w)| w.broken && s.pos.dist(p) < 9.0)
    }

    /// Somewhere to lick its wounds, away from the last footsteps.
    fn refuge(&mut self, b: &Brain, from: V2) -> V2 {
        let mut best = (f32::MIN, from);
        for _ in 0..24 {
            let (t, r) = (self.rng.range(0.0, 6.28), self.rng.range(8.0, 20.0));
            let p = self.nav.nearest(from + v2(t.sin(), t.cos()) * r);
            if self.map.sd(p) < 0.4 {
                continue;
            }
            let mut score = -self.light.at(p, &self.power) * 4.0;
            for (_, c) in b.recent(self.time) {
                score += c.at.dist(p).min(16.0) * 0.4 - if self.map.sees(c.at, p) { 6.0 } else { 0.0 };
            }
            if score > best.0 {
                best = (score, p);
            }
        }
        best.1
    }

    /// Someone close, alone or busy, and looking the other way? Go and get them.
    fn stalk(&mut self, i: usize, b: &Brain, from: V2) -> Option<Goal> {
        if self.prowling() {
            let (v, c) = self.closest_heard(b, from, 60.0)?;
            if self.clock == 0.0 && self.gas.spray_at(c.at) > BURST_BITE {
                return None;
            }
            let taken = self.actors.iter().any(|a| a.victim() == Some(v));
            return (!taken && c.bright != Some(true) && self.rng.chance(0.6)).then_some(Goal::Hunt(v));
        }
        let nature = self.nature(i);
        let near = [10.0, 13.0, 18.0][self.act];
        // A chaser that can see a load will go further for it than for anybody nearer.
        let load = b.recent(self.time).filter(|_| nature.stalk[1] > 0.0)
            .find(|(_, c)| c.hauling && c.at.dist(from) < near * SCENT);
        let (v, c) = load.or_else(|| self.closest_heard(b, from, near))?;
        let alone = !b.recent(self.time).any(|(j, other)| j != v && other.at.dist(c.at) < 6.0);
        // With their head down it makes no odds which way they face.
        let turned = c.working || c.facing.is_none_or(|f| f.dot((from - c.at).norm()) < 0.3);
        let nerve = [0.3, 0.45, 0.7][self.act] * nature.stalk[!c.working as usize]
            * if c.working && c.dark == Some(true) { DARK_NERVE } else { 1.0 } * if alone { 1.0 } else { 0.5 };
        let taken = self.actors.iter().any(|a| a.victim() == Some(v));
        (!taken && turned && c.bright != Some(true) && self.rng.chance(nerve)).then_some(Goal::Hunt(v))
    }

    /// With nothing lit there is nothing to hide from, and nobody lies in wait for ever. The hive comes for the crew.
    fn prowling(&self) -> bool {
        (self.blackout() || self.clock == 0.0) && self.lift == Lift::Waiting
    }

    /// When the mine goes quiet in overtime, work outwards through the blind
    /// corners. Count a failed trip too, so one blocked stop never traps a scout.
    fn patrol(&self, b: &mut Brain, from: V2) -> Goal {
        let gate = LIFT + v2(0.0, LIFT_HALF + 1.0);
        let stops = self.nav.survey.iter().copied().chain([gate]);
        b.visited.resize(self.nav.survey.len() + 1, 0.0);
        let mut next = (f32::INFINITY, self.nav.survey.len(), gate);
        for (v, p) in stops.enumerate() {
            if (from.dist(p) < SWEEP_GAP && self.map.sees(from, p))
                || self.actors.iter().any(|a| matches!(a.brain.goal, Goal::Slink(q) if q.dist(p) < SWEEP_GAP))
            {
                b.visited[v] = self.time;
                continue;
            }
            let cost = b.visited[v] + self.map.walk(from, p) / HUNTER_PACE;
            if cost < next.0 { next = (cost, v, p); }
        }
        b.visited[next.1] = self.time;
        Goal::Slink(next.2)
    }

    /// Something worth breaking within a walk. One saboteur leaves the rest of the hive free to ambush.
    fn mischief(&self, me: &Actor) -> Option<Goal> {
        if self.actors.iter().any(|a| matches!(a.brain.goal, Goal::Cut(_))) {
            return None;
        }
        // The string lights keep the whole hive out of the diggings. A bench is only a nuisance.
        let cost = |s: usize| {
            let at = &self.map.stations[s];
            let bait = if at.what == Station::Strings { 0.0 } else { 10.0 };
            self.map.walk(me.pos, at.pos) + bait
        };
        (0..self.map.stations.len()).filter(|&s| self.live(s)).map(|s| (cost(s), s)).min_by(|a, b| a.0.total_cmp(&b.0))
            .filter(|t| t.0 < 36.0).map(|t| Goal::Cut(t.1))
    }

    /// Choose the next ambush: a gap beside a real prop, near something a miner will want.
    fn plot(&mut self, i: usize, b: &mut Brain, me: &Actor) -> Goal {
        // Look up the supply at the last sound. A direct rush through the
        // green cloud just sends the hunter backwards again.
        let supply = if self.clock == 0.0 {
            b.heard.iter().flatten().filter(|c| self.time - c.when < SWEEP_MEMORY)
                .find_map(|c| self.leak_supply(c.at))
        } else { None };
        if !me.seized() && me.tag <= 0.0 {
            if let Some(hunt) = self.stalk(i, b, me.pos) {
                return hunt;
            }
            if supply.is_none() && self.clock == 0.0 && b.recent(self.time).next().is_none() {
                return self.patrol(b, me.pos);
            }
            // Nobody to be heard. They all have to come back to the lift.
            if supply.is_none() && self.prowling() && self.rng.chance(0.5) && me.pos.dist(LIFT) > 14.0 {
                let t = self.rng.range(-1.2, 1.2);
                return Goal::Slink(self.nav.nearest(LIFT + v2(t.sin(), t.cos()) * 9.0));
            }
            if let Some(cut) = self.mischief(me) {
                return cut;
            }
        }
        let heard = |j: usize| b.heard[j].filter(|c| c.when > self.time - 25.0).map(|c| c.at);
        let mut miners: Vec<V2> = (0..self.actors.len()).filter_map(heard).collect();
        // Half the time, score ambush sites against recent human contacts alone if there are any.
        let people: Vec<V2> = (0..self.actors.len()).filter(|&j| self.actors[j].human).filter_map(heard).collect();
        if !people.is_empty() && self.rng.chance(0.5) {
            miners = people;
        }
        let nature = self.nature(i);
        let mut best = (f32::MIN, Goal::Idle);
        let bait: Vec<V2> = self.map.props.iter().filter(|p| self.wanted(p)).map(|p| p.pos).collect();
        let cells: Vec<V2> = self.map.props.iter().filter(|p| p.kind == CRADLE && self.wanted(p)).map(|p| p.pos).collect();
        for _ in 0..120 {
            let like = self.rng.below(self.map.props.len());
            let p = self.map.props[like].clone();
            if !p.copyable() { continue; }
            let k = &KINDS[p.kind as usize];
            let side = v2(p.yaw.cos(), -p.yaw.sin()) * if self.rng.chance(0.5) { 1.0 } else { -1.0 };
            let spot = p.pos + side * (k.hx * 2.0 + self.rng.range(0.08, 0.3));
            let crowded = {
                let mut hit = self.map.sd(spot) < k.hz + 0.02;
                self.map.near(spot, 2.0, |_, o| hit |= o.solid().push(spot).0 < 0.4);
                hit
            };
            if crowded || !self.nav.is_free(self.nav.nearest(spot)) || self.nav.nearest(spot).dist(spot) > 0.6 {
                continue;
            }
            // A broken valve draws repair crews. Wait outside the spray.
            if self.gas.spray_at(spot) > BURST_BITE { continue; }
            // Bait: things worth opening, and the places people stand while busy.
            let mut score = if Self::tempting(&p) { nature.lid } else { 0.0 };
            // Somebody has to come and mend this. Anything whole can be worn out by a root beside it.
            let mut busy = 0.0;
            for (s, at) in self.map.stations.iter().enumerate().filter(|(_, at)| at.what.breaks()) {
                let d = at.pos.dist(spot);
                busy += if self.works[s].broken { (9.0 - d).max(0.0) * 0.7 } else { (8.0 - d).max(0.0) * 0.6 };
            }
            // A room still worth searching is a room someone will come to.
            score += bait.iter().filter(|q| q.dist(spot) < 7.0).count().min(6) as f32 * nature.room;
            // Somebody will stand with their back to the room while they pull this one out.
            busy += if cells.iter().any(|c| c.dist(spot) < 3.5) { 6.0 } else { 0.0 };
            for v in self.map.veins.iter().filter(|v| v.left > 0) {
                busy += (3.5 - v.pos.dist(spot)).max(0.0) * 2.0;
            }
            score += busy * nature.work;
            // Somebody has to come back for these.
            for h in &self.heaps {
                score += (6.0 - h.0.dist(spot)).max(0.0) * 1.5;
            }
            for (j, o) in self.actors.iter().enumerate() {
                if j != i && o.team == Team::Mimic {
                    score -= (10.0 - o.pos.dist(spot)).max(0.0);
                }
            }
            score -= me.pos.dist(spot) * 0.28;
            // A shell is safe under a lamp. Getting into one there, and out again, is slow.
            score -= self.lamps_on(spot) * 5.0;
            if let Some(d) = miners.iter().map(|m| m.dist(spot)).min_by(f32::total_cmp) {
                score += 12.0 - (d - 9.0).abs() * 0.6;
                // Be the next lid they come to, not the last.
                let sooner = miners.iter().map(|m| bait.iter().filter(|q| q.dist(*m) < m.dist(spot)).count()).min().unwrap_or(0);
                score -= sooner.min(8) as f32 * 2.0;
                if miners.iter().any(|&m| m.dist(spot) < 14.0 && self.map.sees(m, spot)) {
                    score -= 7.0;
                }
            }
            if let Some(source) = supply {
                score += (CLOUD_REACH - spot.dist(source)).max(0.0) * STARVE_LEAK;
            }
            if score > best.0 {
                best = (score, Goal::Lurk { spot, yaw: p.yaw, like });
            }
        }
        if best.1 == Goal::Idle { Goal::Slink(self.refuge(b, me.pos)) } else { best.1 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rider_goes_out_through_the_gate_to_help_a_friend() {
        let gate = LIFT + v2(0.0, LIFT_HALF);
        let side = LIFT - v2(LIFT_HALF, 0.0);
        for (rider, friend, hunter) in [
            (LIFT - v2(1.5, 1.4), gate + v2(0.0, 3.0), gate + v2(0.0, 3.6)),
            (side + v2(0.8, 0.0), side - v2(0.8, 0.0), side - v2(1.7, 0.0)),
        ] {
            let mut sim = Sim::new(42, 3, 1);
            for (slot, a) in sim.actors.iter_mut().enumerate() {
                a.human = slot != 0;
                a.charges = 0;
            }
            sim.actors[0].pos = rider;
            sim.actors[1].pos = LIFT + v2(1.5, 0.3);
            sim.actors[2].pos = friend;
            sim.actors[3].pos = hunter;
            sim.grapple(3, 2, false);
            sim.lift = Lift::Open(LIFT_HOLD);
            sim.actors[0].brain.go(Goal::Rescue(2), 9.0);
            let mut crossed = false;
            for _ in 0..(4.0 / DT) as usize {
                sim.step();
                crossed |= sim.actors[0].pos.z > gate.z;
                if sim.actors[0].job == Job::Pull(2) { break; }
            }
            assert!(crossed);
            assert_eq!(sim.actors[0].job, Job::Pull(2));
        }
    }

    #[test]
    fn a_rider_checks_the_clock_and_who_will_stay_behind() {
        let mut sim = Sim::new(42, 4, 1);
        let gate = LIFT + v2(0.0, LIFT_HALF);
        sim.actors[0].pos = LIFT;
        sim.actors[1].pos = gate + v2(0.0, 1.0);
        sim.actors[2].pos = gate + v2(0.0, 6.0);
        sim.actors[3].pos = gate + v2(12.0, 0.0);
        sim.grapple(4, 2, false);
        sim.lift = Lift::Open(LIFT_HOLD);
        assert!(!sim.can_attempt_rescue(0, 2), "the last rider should stay");
        sim.actors[1].pos = LIFT + v2(1.4, 0.5);
        assert!(sim.can_attempt_rescue(0, 2));
        sim.actors[3].pos = gate + v2(0.0, 3.0);
        assert!(!sim.can_attempt_rescue(0, 2), "two closer miners can go");
        sim.actors[3].pos = gate + v2(12.0, 0.0);
        sim.lift = Lift::Open(1.0);
        assert!(!sim.can_attempt_rescue(0, 2), "too late to make it back");
        sim.actors[0].pos = gate - v2(0.0, 0.4);
        sim.actors[2].pos = gate + v2(0.0, 0.4);
        assert!(sim.can_attempt_rescue(0, 2), "a friend is already within arm's reach");
    }

    #[test]
    fn a_full_crew_backs_into_the_cage_with_room_for_every_rider() {
        let mut sim = Sim::new(42, 8, 1);
        sim.actors[8].human = true; // Leave the hunter at its starting point.
        sim.lift = Lift::Open(LIFT_HOLD);
        let walls: Vec<_> = sim.map.lift_walls(true).collect();
        for &(x, z) in &BOARD_PLACES {
            let mark = LIFT + v2(x, z);
            assert!(Sim::aboard(mark) && sim.map.can_stand(mark, WALK_RADIUS, &walls));
        }
        for (i, a) in sim.actors[..8].iter_mut().enumerate() {
            a.pos = LIFT + v2((i % 4) as f32 - 1.5, LIFT_HALF + 0.8 + (i / 4) as f32);
        }
        let mut backed_in = [false; 8];
        for _ in 0..(LIFT_HOLD / DT).ceil() as usize + 1 {
            sim.step();
            for (i, a) in sim.actors[..8].iter().enumerate() {
                backed_in[i] |= Sim::aboard(a.pos) && a.vel.z < 0.0 && V2::facing(a.yaw).dot(a.vel) < 0.0;
            }
            if sim.outcome != Outcome::Playing { break; }
        }
        for (i, a) in sim.actors[..8].iter().enumerate() {
            assert!(a.escaped, "miner {i} missed the lift");
            assert!(backed_in[i], "miner {i} never backed into the cage");
            assert!(V2::facing(a.yaw).z > 0.0, "miner {i} turned away from the door");
            for (j, other) in sim.actors[..i].iter().enumerate() {
                assert!(a.pos.dist(other.pos) >= 2.0 * WALK_RADIUS, "miners {i} and {j} share a spot");
            }
        }
    }

    #[test]
    fn a_miner_offers_a_load_once_then_carries_it_if_they_get_it_back() {
        let mut sim = Sim::new(42, 2, 1);
        let at = *sim.nav.survey.iter().find(|&&p| sim.map.walk(p, LIFT) > LEAVE_FAR
            && sim.map.sees(p, p + v2(0.0, 1.5))).unwrap();
        let mut b = Brain { goal: Goal::Take(at), ..Brain::default() };
        sim.actors[0].pos = at;
        sim.actors[0].ore = ORE_CAP;
        sim.actors[1].kit = Kit::Harness;
        let cart = Goal::Visit(sim.map.station(Station::Cart));
        assert_eq!(sim.choose(0, &mut b), cart, "the harness is still at the lift");
        sim.actors[1].pos = at + v2(0.0, 1.5);
        sim.actors[1].parts = true;
        assert_eq!(sim.choose(0, &mut b), cart, "the wearer's hands are full");
        sim.actors[1].parts = false;
        assert_eq!(sim.choose(0, &mut b), Goal::Drop);
        // Nobody came. Same load in hand again, the first hook is still nearby.
        assert_eq!(sim.choose(0, &mut b), cart);
    }

    #[test]
    fn the_escort_uses_a_spare_hook_but_leaves_a_players_pickup_alone() {
        let mut sim = Sim::new(42, 2, 1);
        let at = sim.actors[0].pos;
        sim.actors[1].kit = Kit::Harness;
        sim.actors[1].cells = 1;
        sim.actors[1].pos = at + v2(0.0, 1.5);
        let wearer = sim.actors[1].clone();
        let mut b = Brain { goal: Goal::Follow(0), ..Brain::default() };
        sim.heaps.push((at, ORE_CAP));
        sim.actors[0].human = true;
        sim.glance(1, &mut b, &wearer);
        assert_eq!(b.goal, Goal::Follow(0));
        sim.actors[0].human = false;
        sim.glance(1, &mut b, &wearer);
        assert_eq!(b.goal, Goal::Take(at));
    }

    #[test]
    fn crimper_with_kit_selects_a_sealed_pipe() {
        let mut sim = Sim::new(42, 1, 1);
        let valve = sim.gas.pipes[EXCAVATION].station;
        sim.testbed_works(sim.map.machine(EXCAVATION).unwrap(), false, 0.0);
        sim.testbed_works(valve, true, 0.0);
        sim.gas.pipes[EXCAVATION].leaking = false;
        sim.actors[0].kit = Kit::Crimper;
        sim.actors[0].parts = true;
        let b = Brain::default();
        assert_eq!(sim.duty(0, &b, &sim.actors[0]), Some(Goal::Visit(valve)));
    }

    #[test]
    fn a_floor_tool_pickup_finishes_the_take_goal() {
        let mut sim = Sim::new(42, 2, 1);
        let mut miner = sim.actors[0].clone();
        miner.kit = Kit::Crimper;
        miner.focus = Focus::Tool(0);
        let at = miner.pos;
        sim.tools.push(LeftTool { kit: Kit::Harness, at, wear: 0.0 });
        sim.tick = 2;
        let mut b = Brain { goal: Goal::Take(at), ..Brain::default() };
        let mut input = Input::default();
        sim.pursue(0, &mut b, &mut input, &miner);
        assert_ne!(input.buttons & btn::USE, 0);
        assert_eq!(b.goal, Goal::Idle);
    }

    #[test]
    fn a_torn_harness_is_not_rehung_without_a_sound_replacement() {
        let mut sim = Sim::new(42, 1, 1);
        let peg = sim.map.station(Station::Harness);
        sim.actors[0].kit = Kit::Harness;
        sim.actors[0].wear = 1.0;
        sim.shop.rack[Kit::Harness as usize - 1] = 0;
        sim.shop.hang(Kit::Harness, 1.0);
        let b = Brain { goal: Goal::Visit(peg), ..Brain::default() };
        assert!(!sim.still_wants(0, &b));
        sim.shop.hang(Kit::Harness, 0.0);
        assert!(sim.still_wants(0, &b));
    }

    #[test]
    fn a_trapper_lets_everybody_by_and_a_stalker_waits_for_a_head_to_go_down() {
        let mut sim = Sim::new(42, 4, 3);
        let bodies: Vec<usize> = (4..7).map(|i| sim.strain(i)).collect();
        assert!((0..3).all(|s| bodies.contains(&s)), "one of each");
        for i in 4..7 {
            let m = &mut sim.actors[i];
            (m.native, m.set, m.setting, m.kind, m.used) = (false, 1.0, true, CRATE, false);
            let me = sim.actors[i].clone();
            let takes = |sim: &mut Sim, job: Job| {
                (sim.actors[0].job, sim.actors[0].tool) = (job, Tool::Hands);
                let mut listener = me.clone();
                listener.pos = sim.actors[0].pos + v2(0.0, 1.0);
                sim.tick = i as u32;
                let mut brain = Brain::default();
                sim.listen(i, &mut brain, &listener);
                sim.worth_a_spring(i, &mut brain, &me, 0)
            };
            match sim.strain(i) {
                0 => assert!(sim.baiting(i, &me) && !takes(&mut sim, Job::Mine(0)) && !takes(&mut sim, Job::None)),
                2 => assert!(!sim.baiting(i, &me) && takes(&mut sim, Job::Mine(0)) && !takes(&mut sim, Job::None)),
                _ => assert!((0..40).any(|_| takes(&mut sim, Job::None))),
            }
        }
        // Once the lift is on its way nobody can afford to wait.
        sim.lift = Lift::Called(20.0);
        for i in 4..7 {
            let me = sim.actors[i].clone();
            assert!(sim.worth_a_spring(i, &mut Brain::default(), &me, 0));
        }
    }

    #[test]
    fn a_wrench_can_take_a_kit_after_drawing_spray_and_keep_the_job() {
        let mut sim = Sim::new(42, 2, 1);
        let bench = sim.map.station(Station::KitBench);
        let pump = sim.map.stations.iter().position(|s| s.what == Station::Machine && s.sector == EXCAVATION).unwrap();
        sim.works.fill(Default::default());
        sim.works[pump].broken = true;
        sim.shop.kits = 1;
        sim.ore = sim.quota;
        sim.actors[1].human = true;
        sim.actors[2].human = true;

        let rack = &sim.map.stations[bench];
        let miner = &mut sim.actors[0];
        miner.kit = Kit::Wrench;
        miner.pos = rack.pos - V2::facing(rack.yaw) * 1.1;
        miner.yaw = rack.yaw;
        miner.pitch = -0.36;
        miner.brain.go(Goal::Visit(bench), 10.0);
        sim.start(0, Job::Draw, DRAW_SPRAY);
        for _ in 0..60 {
            sim.step();
            if sim.actors[0].parts { break; }
        }
        assert!(sim.actors[0].parts);

        // Only the pump needs a kit. Free hands elsewhere in the crew
        // must not cause the wrench to put it straight back on the rack.
        for _ in 0..15 { sim.step(); }
        assert!(sim.actors[0].parts);
        assert_eq!(sim.actors[0].brain.goal, Goal::Visit(pump));
    }

    #[test]
    fn the_last_load_can_wait_for_a_kit_in_hand_but_not_a_new_errand() {
        let mut sim = Sim::new(42, 3, 1);
        let bench = sim.map.station(Station::KitBench);
        for work in &mut sim.works { work.broken = false; }
        let mut me = sim.actors[0].clone();
        me.kit = Kit::Wrench;
        me.pos = sim.map.stations[bench].pos;
        sim.works[bench].broken = true;
        let b = Brain::default();
        let duty = |s: &Sim, a: &Actor| s.duty(0, &b, a);
        sim.ore = sim.quota;
        assert_eq!(duty(&sim, &me), Some(Goal::Visit(bench)));
        sim.clock = ACT3_AT;
        assert_eq!(duty(&sim, &me), None);
        sim.ore -= 1;
        assert_eq!(duty(&sim, &me), Some(Goal::Visit(bench)));
        for &h in &sim.map.sockets { sim.map.props[h].used = false; }
        assert_eq!(duty(&sim, &me), None);

        // Finishing a kit needs a machine. The kit bench itself takes bare hands.
        let pump = sim.map.stations.iter().position(|s| s.what == Station::Machine && s.sector == EXCAVATION).unwrap();
        sim.works[pump].broken = true;
        me.parts = true;
        assert_eq!(duty(&sim, &me), Some(Goal::Visit(pump)));
    }

    #[test]
    fn one_miner_escorts_the_last_load_while_another_watches_the_route() {
        let mut sim = Sim::new(42, 3, 1);
        sim.dark.fill(true);
        // Nobody stops at the wall for a tool.
        sim.shop.rack.fill(0);
        for h in sim.map.sockets.clone() { sim.map.props[h].used = false; }
        sim.ore = sim.quota - 2;
        let deep = (0..sim.map.veins.len()).max_by(|&a, &b| sim.map.veins[a].pos.z.total_cmp(&sim.map.veins[b].pos.z)).unwrap();
        // Nobody asks them. They are standing at a seam with a pick.
        sim.actors[0].pos = sim.map.veins[deep].pos;
        sim.actors[0].job = Job::Mine(deep);
        // What only a drill gets does not count: nobody here has one.
        sim.map.veins[deep].left = ORE_CAP - LOOSE + 1;
        let mut b = Brain::default();
        assert!(matches!(sim.choose(1, &mut b), Goal::Mine(_)));

        sim.map.veins[deep].left = ORE_CAP - LOOSE + 2;
        assert_eq!(sim.choose(1, &mut b), Goal::Follow(0));
        sim.actors[1].pos = sim.actors[0].pos + v2(1.0, 0.0);
        assert_eq!(sim.choose(2, &mut b), Goal::Board);
        let post = sim.guard_post(2, 0.0);
        assert!(post.z > sim.map.mouths[BASE].z && post.z < sim.actors[0].pos.z);

        b.goal = Goal::Board;
        (sim.actors[0].ore, sim.actors[0].job) = (2, Job::None);
        assert!(sim.still_wants(2, &b));
        sim.actors[0].ore = 0;
        sim.ore = sim.quota;
        assert!(!sim.still_wants(2, &b));
        assert_eq!(sim.choose(2, &mut b), Goal::Visit(sim.map.station(Station::Lift)));
    }

    #[test]
    fn a_lamp_with_a_thin_reserve_stays_off_until_recharged_or_threatened() {
        let sim = Sim::new(8, 1, 1);
        let mut miner = sim.actors[0].clone();
        let mut b = Brain::default();
        miner.light = 0.0;
        miner.fuel = LAMP_LOW;
        assert!(!sim.wants_lamp(&miner, &b));
        miner.fuel = LAMP_LOW + 1.0;
        assert!(sim.wants_lamp(&miner, &b));
        miner.fuel = LAMP_LOW - 1.0;
        assert!(!sim.wants_lamp(&miner, &b));
        miner.lamp = true;
        assert!(sim.wants_lamp(&miner, &b));
        miner.lamp = false;
        b.goal = Goal::Flee(LIFT);
        assert!(sim.wants_lamp(&miner, &b));
    }

    fn hide_as(hunter: &mut Actor, pos: V2, kind: u8, yaw: f32) {
        hunter.human = true;
        hunter.pos = pos;
        hunter.body = yaw;
        hunter.kind = kind;
        hunter.native = false;
        hunter.setting = true;
        hunter.set = 1.0;
    }

    fn crossing_a_passage(miners: usize, kind: u8, yaw: f32) -> (Sim, V2) {
        let mut sim = Sim::new(42, miners, 1);
        let to = v2(10.0, 35.0);
        let miner = &mut sim.actors[0];
        miner.pos = v2(10.0, 27.0);
        miner.yaw = (to - miner.pos).yaw();
        miner.charges = 0;
        miner.brain.go(Goal::Flee(to), 10.0);
        assert!(sim.nav.clear_line(miner.pos, to));
        hide_as(&mut sim.actors[miners], v2(10.0, 30.0), kind, yaw);
        (sim, to)
    }

    #[test]
    fn a_miner_rounds_a_prop_that_settles_across_an_existing_route() {
        for (kind, yaw) in [(CRATE, 0.0), (VENDOR, 0.6)] {
            let (mut sim, to) = crossing_a_passage(1, kind, yaw);
            // The miner has already picked a straight run when the legs tuck in.
            sim.actors[1].set = 0.9999;
            sim.step();
            assert!(sim.actors[1].hidden());
            let shell = sim.actors[1].disguise().solid();
            let miner = &sim.actors[0];
            assert_eq!(miner.brain.path_to, to);
            assert!(sim.in_view(miner, shell.c));
            for _ in 0..(3.0 / DT) as usize {
                sim.step();
                let miner = &sim.actors[0];
                assert!(shell.push(miner.pos).0 > WALK_RADIUS, "ran into {kind} at {:?}", miner.pos);
                assert!(miner.brain.blocked.is_none());
                if miner.pos.dist(to) < 1.0 { break; }
            }
            assert!(sim.actors[0].pos.dist(to) < 1.0);
        }
    }

    #[test]
    fn only_seeing_the_floor_change_alters_a_miners_route() {
        let (mut sim, to) = crossing_a_passage(1, VENDOR, 0.0);
        let walk = |sim: &mut Sim| {
            let input = sim.think(0);
            let facing = V2::facing(input.yaw);
            facing * input.mz + facing.perp() * input.mx
        };
        let straight = (to - sim.actors[0].pos).norm();
        sim.actors[0].yaw = (-straight).yaw();
        assert!(walk(&mut sim).dist(straight) < 1e-5);
        sim.actors[0].yaw = straight.yaw();
        let around = walk(&mut sim);
        assert!(around.x.abs() > 0.1);

        // The miner turns away before the prop gets up.
        sim.actors[0].yaw = (-straight).yaw();
        sim.actors[1].set = 0.0;
        assert!(walk(&mut sim).dist(around) < 1e-5);
        sim.actors[0].yaw = straight.yaw();
        assert!(walk(&mut sim).dist(straight) < 1e-5);
    }

    #[test]
    fn a_miner_notices_props_while_looking_round_between_jobs() {
        let (mut sim, to) = crossing_a_passage(1, VENDOR, 0.0);
        sim.tick = 1;
        sim.nav.survey[0] = sim.actors[0].pos;
        sim.actors[0].brain.go(Goal::Survey(0), 10.0);
        let input = sim.think(0);
        assert_eq!((input.mx, input.mz), (0.0, 0.0));
        assert!(sim.actors[0].brain.sweep > 0.0);
        assert_eq!(sim.actors[0].brain.obstacles, [sim.actors[1].disguise().solid()]);

        // The box gets up while the miner is working. Only looking up
        // from the mechanism should clear the remembered footprint.
        sim.actors[1].set = 0.0;
        sim.actors[0].job = Job::Search(0);
        sim.actors[0].brain.glance = (1.0, to);
        assert!(sim.actors[0].head_down());
        sim.think(0);
        assert_eq!(sim.actors[0].brain.obstacles.len(), 1);
        sim.actors[0].job = Job::None;
        sim.think(0);
        assert!(sim.actors[0].brain.obstacles.is_empty());
    }

    #[test]
    fn a_tall_prop_screens_changes_behind_it() {
        let (mut sim, _) = crossing_a_passage(1, LOCKER, 0.0);
        let behind = v2(10.0, 31.0);
        let miner = &sim.actors[0];
        assert!(sim.in_view(miner, sim.actors[1].pos));
        assert!(!sim.in_view(miner, behind));
        sim.actors[1].set = 0.0;
        assert!(sim.in_view(&sim.actors[0], behind));
    }

    #[test]
    fn a_miner_close_to_a_turn_still_has_to_clear_the_corner() {
        let (mut sim, _) = crossing_a_passage(1, CRATE, 0.0);
        let pos = v2(9.0, 29.6);
        sim.actors[0].pos = pos;
        sim.actors[1].pos = v2(10.0, 30.2);
        let turn = v2(9.25, 29.25);
        let to = v2(9.75, 29.25);
        let mut b = Brain {
            obstacles: vec![sim.actors[1].disguise().solid()],
            path: vec![turn, to],
            path_to: to,
            repath: 5.0,
            ..Brain::default()
        };
        assert_eq!(sim.route(0, &mut b, to, 0.1), Some((turn - pos).norm()));

        // The miner's round footprint clears the corner from here even
        // though a box inflated by the walking radius would clip the line.
        let closer = v2(9.1, 29.4);
        sim.actors[0].pos = closer;
        assert_eq!(sim.route(0, &mut b, to, 0.1), Some((to - closer).norm()));

        // The miner can also clear the corner from the end of a partial
        // grid route when there is room for a direct step.
        b.path = vec![closer];
        b.at = 0;
        b.doorway = Some(sim.actors[1].pos);
        assert_eq!(sim.route(0, &mut b, to, 0.1), Some((to - closer).norm()));
    }

    #[test]
    fn a_miner_between_a_cart_and_rock_makes_room_for_the_first_step() {
        // The nearest walkable tile is across the corner of the cart.
        let mut sim = Sim::new(13 + 284097 * 7919, 3, 3);
        let pos = v2(59.77, 25.59);
        let to = v2(38.34, 13.6);
        sim.actors[1].pos = pos;
        sim.actors[1].charges = 0;
        sim.actors[1].brain.go(Goal::Flee(to), 10.0);
        hide_as(&mut sim.actors[5], v2(59.53, 26.68), CART, -1.597);
        let shell = sim.actors[5].disguise().solid();
        for _ in 0..(3.0 / DT) as usize {
            sim.step();
            assert!(sim.actors[5].hidden());
            assert!(shell.push(sim.actors[1].pos).0 > WALK_RADIUS);
            if pos.dist(sim.actors[1].pos) > 2.0 { break; }
        }
        assert!(pos.dist(sim.actors[1].pos) > 2.0, "{:?}", sim.actors[1].pos);
    }

    fn sealed_passage() -> Sim {
        let mut sim = Sim::new(13 + 376829 * 7919, 4, 3);
        let end = v2(21.75, 56.75);
        let door = v2(21.79, 55.62);
        let to = v2(21.75, 53.25);
        let miner = &mut sim.actors[0];
        miner.pos = end - v2(0.0, 0.05);
        miner.yaw = (door - miner.pos).yaw();
        miner.charges = 1;
        miner.brain.go(Goal::Flee(to), 10.0);
        hide_as(&mut sim.actors[5], door, CRATE, -0.562);
        sim
    }

    #[test]
    fn a_miner_faces_the_box_sealing_the_door_and_risks_a_charge() {
        let mut sim = sealed_passage();
        let door = sim.actors[5].pos;
        let start = sim.actors[0].pos;
        for _ in 0..(3.0 / DT) as usize {
            sim.step();
            let miner = &sim.actors[0];
            if sim.actors[5].repelled > 0.0 { break; }
            let facing = V2::facing(miner.yaw);
            assert!(facing.dot((door - miner.pos).norm()) > 0.9, "turned away at {}", sim.tick);
            assert_eq!(miner.pos, start);
            if sim.time > BLOCK_DELAY + 2.0 * DT && sim.time < BLOCK_DELAY + BLOCK_STEP {
                assert_eq!(miner.brain.obstruction(sim.time), Some(door));
                assert_eq!(miner.charges, 1);
            }
        }
        assert!(sim.actors[5].repelled > 0.0);
        assert_eq!(sim.actors[0].charges, 0);
    }

    #[test]
    fn a_door_opening_during_the_wait_cancels_the_probe() {
        let mut sim = sealed_passage();
        sim.actors[0].pos.z += 3.0;
        let door = sim.actors[5].pos;
        for _ in 0..(3.0 / DT) as usize {
            sim.step();
            if let Some((_, until)) = sim.actors[0].brain.detour && sim.time + DT >= until { break; }
        }
        assert_eq!(sim.actors[0].brain.obstruction(sim.time), Some(door));
        sim.actors[5].alive = false;
        sim.step();
        assert!(sim.actors[0].brain.obstruction(sim.time).is_none());
        for _ in 0..(1.0 / DT) as usize { sim.step(); }
        assert!(sim.actors[0].pos.z < door.z);
        assert_eq!(sim.actors[0].charges, 1);
    }

    #[test]
    fn a_guard_rounds_the_box_between_them_and_a_busy_partner() {
        let (mut sim, _) = crossing_a_passage(2, CRATE, 0.0);
        sim.actors[0].charges = 1;
        sim.actors[0].brain.go(Goal::Idle, 0.0);
        sim.actors[1].pos = v2(10.0, 32.0);
        sim.actors[1].job = Job::Mine(0);
        let input = sim.think(0);
        assert_eq!(sim.actors[0].brain.guard, Some(1));
        let facing = V2::facing(input.yaw);
        let dir = facing * input.mz + facing.perp() * input.mx;
        assert!(dir.x.abs() > 0.1);
    }

    #[test]
    fn a_rescuer_aims_at_the_attacker_while_rounding_a_box() {
        let mut sim = Sim::new(42, 2, 2);
        let miner = &mut sim.actors[0];
        miner.pos = v2(10.0, 28.5);
        miner.yaw = v2(0.0, 1.0).yaw();
        miner.charges = 1;
        sim.actors[1].pos = v2(10.0, 31.0);
        hide_as(&mut sim.actors[2], v2(10.0, 30.0), CRATE, 0.0);
        sim.actors[3].pos = v2(10.0, 31.5);
        sim.actors[3].light = 1.0;
        sim.grapple(3, 1, false);
        assert!(sim.miner_sees(0, 3));
        let input = sim.think(0);
        assert!(V2::facing(input.yaw).z > 0.99);
        assert!(input.mx.abs() > 0.1);
    }

    #[test]
    fn an_empty_handed_rescuer_keeps_clear_until_they_can_pull() {
        let mut sim = Sim::new(42, 2, 2);
        let miner = &mut sim.actors[0];
        miner.pos = v2(10.0, 29.1);
        miner.yaw = v2(0.0, 1.0).yaw();
        miner.charges = 0;
        // The last charge has left the can, but the squeeze is still finishing.
        miner.tool = Tool::Spray;
        miner.job = Job::Spray;
        miner.job_len = SPRAY_CAST;
        miner.job_t = SPRAY_TRIGGER + DT;
        miner.brain.go(Goal::Rescue(1), 9.0);
        sim.actors[1].pos = v2(10.0, 30.9);
        hide_as(&mut sim.actors[2], v2(10.0, 30.0), CRATE, 0.0);
        sim.actors[3].pos = v2(10.0, 31.5);
        sim.grapple(3, 1, false);
        assert!(sim.pull_reaches(0, 1));
        assert_eq!(sim.can_pull(0), None);
        let input = sim.think(0);
        assert!(input.mx.abs() > 0.1);
        sim.actors[0].job = Job::None;
        assert_ne!(sim.think(0).buttons & btn::USE, 0);
    }

    #[test]
    fn a_miner_backing_away_from_an_attacker_turns_along_a_box() {
        let mut sim = Sim::new(42, 1, 2);
        sim.actors[0].pos = v2(10.0, 29.0);
        sim.actors[0].yaw = v2(0.0, -1.0).yaw();
        sim.actors[0].charges = 1;
        hide_as(&mut sim.actors[1], v2(10.0, 30.0), CRATE, 0.0);
        sim.actors[2].pos = v2(10.0, 27.0);
        sim.actors[2].light = 1.0;
        let input = sim.think(0);
        assert!(V2::facing(input.yaw).z < -0.99);
        assert!(input.mx.abs() > 0.5);
    }

    #[test]
    fn a_missed_step_sends_a_miner_around_cover_before_spending_a_charge() {
        let mut sim = Sim::new(7, 1, 1);
        let mut me = sim.actors[0].clone();
        let dir = V2::facing(me.yaw);
        let to = me.pos + dir * 5.0;
        let mut b = Brain { stuck: BLOCK_DELAY + DT, ..Brain::default() };
        let mut input = Input { yaw: me.yaw, ..Input::default() };
        let side = b.step_aside(&sim.map, 0.0, me.pos, to, dir);
        assert!(side.dot(dir) < 0.0);
        assert_eq!(b.step_aside(&sim.map, DT, me.pos, to, dir), side);
        // A second box can be in the way of the sidestep itself.
        b.obstacles.push(Obb::new(me.pos + side * 0.95, 0.34, 0.34, 0.0, 1.0));
        let alternate = b.step_aside(&sim.map, DT, me.pos, to, dir);
        assert!(alternate.dot(side) < 0.0 && alternate.dot(dir) < 0.0);
        b.obstacles.push(Obb::new(me.pos + alternate * 0.95, 0.34, 0.34, 0.0, 1.0));
        assert_eq!(b.step_aside(&sim.map, DT, me.pos, to, dir), dir);
        b.obstacles.clear();
        assert_eq!(b.step_aside(&sim.map, 2.0 * DT, me.pos, to, dir), alternate);
        assert!(!sim.spray_obstruction(0, &mut b, &me, &mut input));
        assert!(b.obstruction(BLOCK_MEMORY).is_none());

        // The block must still be in front of the miner and worth the risk.
        sim.time = BLOCK_STEP + DT;
        me.tool = Tool::Spray;
        me.yaw += PI;
        assert!(!sim.spray_obstruction(0, &mut b, &me, &mut input));
        me.yaw = input.yaw;
        b.goal = Goal::Rescue(1);
        assert!(!sim.spray_obstruction(0, &mut b, &me, &mut input));
        b.goal = Goal::Search(to);
        me.charges = 0;
        assert!(!sim.spray_obstruction(0, &mut b, &me, &mut input));
        let other = b.step_aside(&sim.map, sim.time, me.pos, to, dir);
        assert!(alternate.dot(other) < 0.0);

        // Even with no hunter at the guessed spot, the same push risks a shot.
        sim.time += BLOCK_STEP + DT;
        me.charges = 1;
        assert!(sim.spray_obstruction(0, &mut b, &me, &mut input));
        assert_ne!(input.buttons & btn::FIRE, 0);
        assert!(b.obstruction(sim.time).is_none());
    }

    #[test]
    fn a_miner_releases_draw_before_retrying_an_interrupted_draw() {
        let mut sim = Sim::new(7, 1, 1);
        sim.time = BLOCK_STEP + DT;
        let me = &mut sim.actors[0];
        me.tool = Tool::Hands;
        me.before = btn::DRAW;
        me.brain.stuck = BLOCK_DELAY + DT;
        let dir = V2::facing(me.yaw);
        me.brain.step_aside(&sim.map, 0.0, me.pos, me.pos + dir * 5.0, dir);
        let released = sim.think(0).buttons;
        assert_eq!(released & btn::DRAW, 0);
        sim.actors[0].before = released;
        assert_ne!(sim.think(0).buttons & btn::DRAW, 0);
    }

    #[test]
    fn even_a_patient_crate_can_follow_footsteps_in_overtime() {
        let mut sim = Sim::new(42, 4, 3);
        let i = (4..7).find(|&i| sim.strain(i) == 0).unwrap();
        sim.actors[0].vel = v2(0.0, 2.0);
        sim.actors[i].pos = sim.actors[0].pos + v2(0.0, 6.0);
        let me = &mut sim.actors[i];
        (me.native, me.set, me.setting, me.kind, me.used) = (false, 1.0, true, CRATE, false);
        sim.tick = i as u32;
        sim.rng = Rng::new(3);
        assert!(sim.baiting(i, &sim.actors[i]));
        assert_eq!(sim.think(i).buttons & btn::SET, 0);
        assert!(sim.actors[i].brain.heard[0].is_some());

        sim.clock = 0.0;
        sim.rng = Rng::new(3);
        assert!(!sim.baiting(i, &sim.actors[i]));
        assert_ne!(sim.think(i).buttons & btn::SET, 0);
        assert_eq!(sim.actors[i].brain.goal, Goal::Hunt(0));
    }

    #[test]
    fn a_quiet_miner_can_leave_the_last_sound_behind() {
        let mut sim = Sim::new(7, 1, 1);
        let mut hunter = sim.actors[1].clone();
        hunter.pos = LIFT + v2(0.0, 5.0);
        hunter.set = 1.0;
        let mut b = Brain::default();
        sim.tick = 1;
        sim.actors[0].job = Job::Mine(0);
        sim.listen(1, &mut b, &hunter);
        let sound = b.heard[0].unwrap();
        assert!(sound.working && sound.facing.is_none());
        assert!(!sound.hauling && !sound.laden && sound.bright.is_none() && sound.dark.is_none());

        let miner = &mut sim.actors[0];
        miner.job = Job::None;
        miner.charges = 0;
        miner.pos = LIFT + v2(0.0, 16.0);
        miner.yaw += PI;
        sim.time += 1.0;
        sim.tick += 60;
        sim.listen(1, &mut b, &hunter);
        let (_, last) = sim.closest_heard(&b, hunter.pos, 20.0).unwrap();
        assert_eq!(last.at, sound.at);
        assert_eq!(last.when, sound.when);
        assert!(last.working && last.facing.is_none());
        sim.time += TRACK_FOR;
        assert!(sim.closest_heard(&b, hunter.pos, 20.0).is_none());
    }

    #[test]
    fn an_unheard_survivor_does_not_choose_the_hunters_patrol() {
        let mut sim = Sim::new(42, 1, 1);
        sim.clock = 0.0;
        sim.time = CLOCK;
        let hunter = sim.actors[1].clone();
        let first = sim.plot(1, &mut Brain::default(), &hunter);
        let Goal::Slink(stop) = first else { panic!("expected a patrol") };
        sim.actors[0].pos = stop;
        let mut b = Brain::default();
        assert_eq!(sim.plot(1, &mut b, &hunter), first);
        assert_ne!(sim.plot(1, &mut b, &hunter), first, "move on after a blocked trip");
    }

    #[test]
    fn a_stumbling_hunter_stops_before_walking_back_into_a_leak() {
        // Index 497339. This bend is on the route to cover south of the valve.
        let mut sim = Sim::new(3_938_427_554, 4, 3);
        let hunter = &mut sim.actors[6];
        hunter.native = false;
        hunter.pos = v2(58.13, 50.77);
        hunter.yaw = 13.61;
        hunter.repelled = SPRAY_HAZE + SPRAY_STUMBLE;
        hunter.brain.go(Goal::Slink(v2(59.33, 61.22)), SPRAY_STUMBLE);

        let dry = sim.think(6);
        assert!(dry.mz > 0.0);
        sim.testbed_works(sim.gas.pipes[1].station, true, 1.0);
        let wet = sim.think(6);
        assert_eq!((wet.mx, wet.mz), (0.0, 0.0));
        sim.actors[6].repelled = SPRAY_HAZE;
        sim.think(6);
        assert!(sim.actors[6].brain.idle(), "reconsider the route after recovering");
    }

    #[test]
    fn a_second_leak_can_have_its_own_supply() {
        let mut sim = Sim::new(42, 1, 1);
        let pump = sim.map.machine(EXCAVATION).unwrap();
        let still = sim.map.machine(REFINERY).unwrap();
        sim.works[pump].broken = false;
        sim.works[still].broken = false;
        let [first, _, middle, _, _, last] = sim.gas.line;
        for s in [first, middle, last] {
            let p = &mut sim.gas.pipes[s];
            sim.works[p.station].broken = true;
            p.leaking = true;
            p.cloud.hang(&sim.map, 1.0);
        }
        let source = |s: usize| sim.leak_supply(sim.gas.pipes[s].cloud.pos);
        assert_eq!(source(first), Some(sim.map.stations[pump].pos));
        assert_eq!(source(middle), None);
        assert_eq!(source(last), Some(sim.map.stations[still].pos));
    }

    #[test]
    fn stalking_uses_observations_instead_of_live_miner_state() {
        let mut sim = Sim::new(7, 1, 1);
        let from = LIFT + v2(0.0, 5.0);
        let contact = Contact {
            at: LIFT, when: 0.0, facing: None, working: true,
            hauling: false, laden: false, head_down: false, bright: Some(true), dark: Some(false),
        };
        let mut b = Brain { heard: vec![Some(contact)], ..Brain::default() };
        sim.time = 1.0;
        assert!(sim.stalk(1, &b, from).is_none());
        b.heard[0].as_mut().unwrap().bright = None;
        assert!((0..100).any(|_| sim.stalk(1, &b, from).is_some()));
    }

    #[test]
    fn a_hidden_hunter_uses_the_last_work_sound_for_its_spring() {
        let mut sim = Sim::new(42, 4, 3);
        let i = (4..7).find(|&i| sim.strain(i) == 2).unwrap();
        let mut me = sim.actors[i].clone();
        (me.native, me.set, me.setting) = (false, 1.0, true);
        let contact = Contact {
            at: LIFT, when: 0.0, facing: None, working: false,
            hauling: false, laden: false, head_down: false, bright: None, dark: None,
        };
        let mut b = Brain { heard: vec![Some(contact)], ..Brain::default() };
        sim.time = 1.0;
        sim.actors[0].job = Job::Mine(0);
        assert!(!sim.worth_a_spring(i, &mut b, &me, 0));
        b.heard[0].as_mut().unwrap().head_down = true;
        assert!(sim.worth_a_spring(i, &mut b, &me, 0));
    }

    #[test]
    fn a_sound_does_not_reveal_a_new_load() {
        let mut sim = Sim::new(42, 4, 3);
        let i = (4..7).find(|&i| sim.strain(i) == 1).unwrap();
        let from = LIFT;
        let contact = Contact {
            at: from + v2(0.0, 11.0), when: 0.0, facing: Some(v2(0.0, 1.0)), working: true,
            hauling: false, laden: false, head_down: true, bright: None, dark: None,
        };
        let mut b = Brain { heard: vec![Some(contact)], ..Brain::default() };
        sim.time = 1.0;
        for seed in 1..=40 {
            sim.rng = Rng::new(seed);
            let rng = sim.rng.clone();
            sim.actors[0].ore = 0;
            let before = sim.stalk(i, &b, from);
            assert_eq!(before, None);
            sim.rng = rng;
            sim.actors[0].ore = 1;
            assert_eq!(sim.stalk(i, &b, from), before);
        }
        // A load the hunter actually saw puts this miner in reach.
        b.heard[0].as_mut().unwrap().hauling = true;
        sim.rng = Rng::new(3);
        assert_eq!(sim.stalk(i, &b, from), Some(Goal::Hunt(0)));
    }

    #[test]
    fn a_hunter_rests_only_where_its_skin_can_settle() {
        let sim = Sim::new(7, 1, 1);
        let mut hunter = sim.actors[1].clone();
        (hunter.seared, hunter.exposure) = (true, 1.0);
        let mut plan = Brain { shade: Some(hunter.pos), ..Brain::default() };
        let mut input = Input::default();
        hunter.glare = SOOTHE - 0.05;
        assert!(sim.cool_off(&mut plan, &mut input, &hunter), "stay here to recover");
        hunter.glare = SOOTHE + 0.05;
        assert!(!sim.cool_off(&mut plan, &mut input, &hunter), "resume the route");
        assert!(plan.shade.is_none());
    }
}
