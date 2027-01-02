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
mod mimic;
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
    /// Walk away from the box at this spot.
    BackOff(V2),
    Follow(usize),
    /// Go to a machine and look round it for the cradle.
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
    /// Props blocking the shorter path while we take the long way round.
    bypassed: Vec<V2>,
    /// The remembered prop sealing the passage beyond the last waypoint.
    doorway: Option<V2>,
    repath: f32,
    /// Extra footprints this walker knows about beyond the floor plan.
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
        self.bypassed.clear();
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
        // until we can check the passage or try another job.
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
        if me.team == Team::Miner && input.buttons & btn::ALT != 0 {
            self.steady_scan(i, &mut input);
        }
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
        let hunter = self.actors[i].team == Team::Mimic;
        let sneaking = hunter && b.goal != Goal::Intercept;
        let block = b.obstruction(self.time);
        if b.repath <= self.time || b.path_to.dist(to) > 1.0 {
            // Use the floor plan, recent threats and our last failed step.
            b.repath = self.time + if hunter { 2.5 } else { 5.0 } + self.rng.unit();
            b.path_to = to;
            let eyes: Vec<_> = b.recent(self.time).filter(|_| sneaking)
                .map(|(_, c)| (c.at, c.facing.unwrap_or_default())).collect();
            let avoid: Vec<V2> = if sneaking { vec![] } else { b.avoid.iter().map(|a| a.0).chain(b.about(self.time)).collect() };
            let wary = sneaking && (self.clock == 0.0 || self.actors[i].repelled > 0.0)
                && self.gas.pipes.iter().any(|p| p.cloud.level > BURST_BITE);
            let route = self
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
            b.path = route.steps;
            b.doorway = route.doorway;
            b.bypassed = route.bypassed;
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
        // In a pinch even the nearest free tile can be across a
        // corner. Back off the face until there is room to turn.
        if let Some(prop) = b.blocking_prop(pos, next) {
            dir = prop.push(pos).1;
        }
        if !hunter {
            return Some(b.step_aside(&self.map, self.time, pos, to, dir));
        }
        if b.stuck > 0.8 {
            let side = if (self.time * 0.7 + i as f32) as i32 % 2 == 0 { 1.0 } else { -1.0 };
            dir = (dir + dir.perp() * side * 1.4).norm();
        }
        Some(dir)
    }

    /// Risk a charge on a repeated block. With an empty can, only a box we
    /// have actually seen sealing the passage is worth a scan.
    fn probe_obstruction(&self, i: usize, b: &mut Brain, me: &Actor, input: &mut Input) -> bool {
        if matches!(b.goal, Goal::Rescue(_)) || me.charges == 0 && self.lift != Lift::Waiting {
            return false;
        }
        // A reading can outlast the failed step that prompted it.
        if let Job::Scan(h) = me.job {
            let Some(at) = b.at_doorway(me.pos) else { return false };
            if self.prop(h).is_none_or(|p| p.pos != at) { return false; }
            input.pitch = me.pitch;
            input.buttons |= btn::ALT;
            return true;
        }
        let Some(at) = b.obstruction(self.time) else { return false };
        if b.stuck <= BLOCK_PROBE || b.detour.is_none_or(|(_, until)| self.time < until)
            || !matches!(me.job, Job::None | Job::Draw)
        {
            return false;
        }
        let aim = (at - me.pos).norm();
        // Aim at the centre of a known box, but measure reach to its face.
        let obstacle = b.obstacles.iter().find(|prop| prop.c == at);
        let gap = obstacle.map_or_else(|| at.dist(me.pos), |prop| prop.push(me.pos).0);
        if gap >= BLOCK_REACH || V2::facing(me.yaw).dot(aim) <= 0.5 {
            return false;
        }
        if me.charges == 0 {
            let Some(prop) = obstacle else { return false };
            if b.at_doorway(me.pos) != Some(at) { return false; }
            if me.fuel >= self.tune().scan_fuel {
                self.look(i, input, at, prop.h * 0.6, 7.0);
                let Some(h) = self.suspect(i).filter(|&h| self.prop(h).is_some_and(|p| p.pos == at))
                    else { return true };
                if !self.already_read(i, h, at) {
                    input.buttons |= btn::ALT;
                    return true;
                }
            }
            // Even a clear box can block a door. Give it room, then
            // decide what is worth doing on this side with the load.
            b.avoid.push((b.path_to, self.time + BLOCK_RETRY));
            b.go(Goal::BackOff(at), self.time + FLEE_FOR);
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
        let mut near: Vec<(f32, usize)> = self.mates(by)
            .filter(|(_, a)| !a.human && !a.job.pulling())
            .map(|(j, a)| (a.pos.dist(at), j))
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

    /// Slide along the wall toward the longer clear step. A miner can feel
    /// the thud even in total darkness. Only a sighting gives a live aim.
    fn evade_wall(&self, i: usize, b: &mut Brain, input: &mut Input, threat: Option<(f32, usize)>) -> bool {
        let me = &self.actors[i];
        let at = me.pos;
        if me.head_down() || self.map.sd(at) > WALK_RADIUS + SHOVE_STEP { return false; }
        let normal = self.map.normal(at);
        let seen = threat.filter(|&(d, m)| {
            let hunter = &self.actors[m];
            d <= GRAB && !hunter.seized() && hunter.grip == Grip::Open && (hunter.pos - at).norm().dot(normal) >= WALL_FACING
        });
        let left = self.wall_time(i);
        if left > 0.0 {
            let slow = (1.0 - b.caution + me.fear / 100.0).min(1.0);
            if WALL_WINDOW - left < lerp(WALL_REACTION.0, WALL_REACTION.1, slow) { return false; }
        } else if seen.is_none() {
            return false;
        }
        let aim = seen.map_or(at + normal * GRAB, |(_, m)| self.actors[m].pos);
        self.look(i, input, aim, 1.05, 8.0);
        if !me.lamp && me.fuel > 0.0 && self.time >= b.lamp_ready { input.buttons |= btn::LAMP; }
        if me.lamp || input.buttons & btn::LAMP != 0 { b.lamp_ready = self.time + LAMP_SETTLE; }
        if seen.is_some() && me.charges > 0 && self.tick.is_multiple_of(2)
            && V2::facing(input.yaw).dot((aim - at).norm()) > 0.93 {
            input.buttons |= btn::FIRE;
        }
        let side = normal.perp();
        let room = |dir| if b.blocking_prop(at, at + dir * WALL_ESCAPE).is_some() {
            0.0
        } else {
            self.map.cast(at, dir, GRAB)
        };
        let clear = if room(side) >= room(side * -1.0) { side } else { side * -1.0 };
        Self::walk(input, (clear + normal * 0.5).norm());
        true
    }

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
        if self.awake.has(Awake::WALL_PIN) && self.evade_wall(i, b, &mut input, threat) {
            return input;
        }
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

        // E can catch a crewmate while reaching for a cell. Once the hands are
        // on somebody, follow that pull even if the time to get there runs out.
        if let Job::Pull(v) = me.job && matches!(self.actors[v].held, Held::Grappled(_)) {
            if b.goal != Goal::Rescue(v) { b.go(Goal::Rescue(v), now); }
            self.pursue(i, b, &mut input, &me);
            return input;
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
        if self.probe_obstruction(i, b, &me, &mut input) || self.cover(i, b, &me, &mut input) {
            return input;
        }

        if now > b.until || b.stuck > 4.0 || !self.still_wants(i, b) {
            // A miner can spend the whole job circling an item in reach
            // without ever planning a route or standing still.
            let missed = matches!(b.goal, Goal::Take(at) if now > b.until && me.pos.dist(at) < REACH);
            if b.pause == 0.0 && (missed || b.stuck > 4.0) {
                let at = if let Goal::Take(at) = b.goal { at } else { b.path_to };
                b.avoid.push((at, now + BLOCK_RETRY));
            }
            // A breath between jobs: people stop, look round, and decide.
            let wall = matches!(b.goal, Goal::Visit(s) if self.map.stations[s].bay().is_some());
            if !wall && b.pause == 0.0 && self.lift == Lift::Waiting && !matches!(b.goal, Goal::Survey(_) | Goal::Flee(_) | Goal::Rescue(_)) {
                let hurry = self.late();
                let lead = me.carrying() || b.lids.iter().any(|l| l.wanted(self) && l.at.dist(me.pos) < 9.0);
                b.pause = now + if hurry || lead { self.rng.range(0.45, 1.8) } else { self.rng.range(1.2, 3.5) };
            }
            if self.lift == Lift::Waiting && now < b.pause {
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
            Goal::Rescue(j) => self.actors[j].alive && matches!(self.actors[j].held, Held::Grappled(_))
                && self.can_attempt_rescue(i, j),
            Goal::Flee(p) => a.pos.dist(p) > 1.0,
            Goal::Drop => a.carrying(),
            Goal::Board => self.lift != Lift::Waiting || !self.can_call() && self.cores.is_empty(),
            // The call ends ordinary errands, even one that could still be completed.
            _ if self.lift != Lift::Waiting => false,
            Goal::BackOff(door) => a.pos.dist(door) < BLOCK_BACK,
            Goal::Survey(_) => !a.parts && a.ore == 0,
            Goal::Search(at) => b.lid(at).is_some_and(|p| a.cells > 0 && p.socket() && self.takes_cell(self.map.sector_at(at))
                || (if p.cradle() { a.cell_room() } else { !a.laden() }) && p.wanted(self)),
            // Finish the armful, whatever somebody else has started on since.
            Goal::Mine(v) => !a.laden() && self.map.veins[v].yields(a.has(Kit::Drill)) > 0 && self.to_haul(i) > self.lying() && (a.has(Kit::Drill) || self.cut_at(v) < ORE_CAP),
            Goal::Uproot(id) => !a.laden() && a.has(Kit::Drill) && self.gas.living(id).is_some(),
            Goal::Take(p) => a.cell_room() && self.cores.contains(&p)
                || !a.carrying() && self.parts.contains(&p)
                || self.tools.iter().any(|t| t.at == p && self.fits(i, t) && (t.kit != a.kit || a.spent()))
                || a.ore_room() > 0 && self.to_haul(i) > a.ore && self.heaps.iter().any(|h| h.0 == p),
            Goal::Reach(s) => {
                let region = self.map.stations[s].sector;
                let filling = a.cells > 0;
                let needed = if filling { self.takes_cell(region) } else { a.cell_room() && self.wanted_in(region, true) };
                needed && !b.lids.iter().any(|l| l.cradle() && l.socket() == filling
                    && !b.shuns(l.at, 1.0) && self.map.sector_at(l.at) == region)
            }
            Goal::Flush(at) => !a.laden() && a.charges > 0 && !b.shuns(at, 3.0),
            Goal::Visit(s) => match self.offer(i, Focus::Station(s)) {
                Some(Job::Equip(_)) => self.wants_tool(i, self.map.stations[s].what.kit()),
                // Take one to use it, or hang it up because nothing needs it.
                Some(Job::Kit(_)) => self.duty(i, b, a) == Some(b.goal),
                Some(_) => true,
                None => false,
            },
            Goal::Follow(j) => {
                let other = &self.actors[j];
                // A spare escort is for the load. Otherwise a minder who finishes a
                // repair can turn to guard the escort and leave both waiting.
                let escort = other.carrying() || b.role == Some(Role::Minder);
                other.free_miner() && (other.human || self.last_load(other)
                    || escort && self.map.sector_at(other.pos) != BASE)
            }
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
        let near = |v: &Vein| v.yields(a.has(Kit::Drill)) > 0 && v.pos.dist(a.pos) < 2.2;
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
            .filter_map(|(_, a)| self.cutting(a).map(|v| self.map.veins[v].yields(a.has(Kit::Drill)))).sum();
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
        // With an empty can, let a blocked refill wait and try another tap.
        let try_cabinet = me.charges > 0 || !b.shuns(self.map.stations[home].pos, 2.0);
        if try_cabinet && here == BASE && near < 16.0 && top_up && (!urgent || empty) {
            return Goal::Visit(home);
        }
        // Fuel only comes from the cabinet. A tap on the way there will do for a can.
        if me.charges == 0 && me.fuel >= 14.0 && !me.parts && let Some((_, s)) = self.nearest_spray(&me, b) {
            return Goal::Visit(s);
        }
        if try_cabinet && empty && !urgent && !me.parts {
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
            if let Goal::Take(at) = goal && b.shuns(at, 1.0) { return; }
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
            let machine = self.map.machine(s).filter(|&m| need_cores > 0 && self.spare(s) && self.map.stations[m].pos.dist(p) < 7.0);
            if known[s] || s == BASE || machine.is_none() && !hunt && (urgent || !self.lamps_fed(s)) { continue; }
            let recent = (b.visited[v] + SWEEP_MEMORY - self.time).max(0.0);
            let base = if machine.is_some() { 54.0 } else if hunt { 40.0 + self.hope(i, p) } else { 16.0 + early };
            let signal = if me.sweep.covers(&self.map, self.tick, p) { TAG_DETOUR } else { 0.0 };
            // The survey has already covered this ground. Look round the machine instead.
            let goal = match machine {
                Some(m) if !hunt && recent > 0.0 && signal == 0.0 => Goal::Reach(m),
                _ => Goal::Survey(v),
            };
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
                a.has(Kit::Wrench) && b.odds(self.heading(b, j), self.time, self.hive()) > BAD_ERRAND
            };
            if !escorted && me.charges > 0 && needed {
                consider(ESCORT - me.pos.dist(a.pos) * 1.15, Goal::Follow(j), self.theirs(i, b, Goal::Follow(j)), &mut rng);
            }
        }
        for (worth, j) in self.charges_of(i, b, &me) {
            consider(worth - self.map.walk(me.pos, self.actors[j].pos), Goal::Follow(j), self.theirs(i, b, Goal::Follow(j)), &mut rng);
        }
        if to_cut > 0 {
            for (v, vein) in self.map.veins.iter().enumerate().filter(|(_, v)| v.yields(me.has(Kit::Drill)) > 0) {
                let more = if me.has(Kit::Drill) { 29.0 } else { 0.0 };
                consider(41.0 + more - far(vein.pos) * 0.8, Goal::Mine(v), self.theirs(i, b, Goal::Mine(v)), &mut rng);
            }
        }
        // Whoever has the drill goes after the roots, the grown ones first.
        if me.has(Kit::Drill) {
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
        // A room can have no survey stop near its machine. Before waiting,
        // look there for the cell the plan says we can spare.
        if best.1 == Goal::Idle && need_cores > 0 && me.cell_room() {
            let region = (1..SECTORS).filter(|&s| self.spare(s))
                .min_by(|&s, &t| me.pos.dist(self.map.mouths[s]).total_cmp(&me.pos.dist(self.map.mouths[t])));
            if let Some(s) = region.and_then(|s| self.map.machine(s)) {
                return Goal::Reach(s);
            }
        }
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

    fn reach_pickup(&self, i: usize, b: &mut Brain, input: &mut Input, me: &Actor, at: V2) {
        let place = match me.focus {
            Focus::Core(c) => self.cores.get(c).copied(),
            Focus::Kit(k) => self.parts.get(k).copied(),
            Focus::Heap(h) => self.heaps.get(h).map(|h| h.0),
            Focus::Tool(t) => self.tools.get(t).map(|t| t.at),
            _ => None,
        };
        // A tool can cover the centre of the load. Lift the crosshair
        // past its edge, then hold still when the right prompt appears.
        if b.stuck > 0.4 && let Some(front) = place {
            if front == at {
                input.yaw = me.yaw;
                input.pitch = me.pitch;
            } else {
                input.pitch = me.pitch + 0.5 * DT;
            }
        }
        // The turn lands before the key press. Tap as soon as the key
        // is up again. The edge can be in view for just one step.
        if place == Some(at) && self.aim_at(i, REACH, input.yaw, input.pitch) == me.focus {
            if me.before & btn::USE == 0 {
                input.buttons |= btn::USE;
                // A floor exchange leaves the old tool in the same place.
                if matches!(me.focus, Focus::Tool(_)) { b.go(Goal::Idle, 0.0); }
            }
            return;
        }
        b.stuck += DT;
        if b.stuck > 0.4 {
            Self::walk(input, V2::facing(input.yaw).perp() * 0.55);
        }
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
            Goal::BackOff(door) => {
                // A corner may leave only one free tile on the plan.
                // Walk away, trying either shoulder if we hit a wall.
                let away = (me.pos - door).norm();
                b.progress(me.pos);
                let dir = b.step_aside(&self.map, self.time, me.pos, me.pos + away, away);
                input.yaw = turn(me.yaw, dir.yaw(), 6.0);
                Self::walk(input, dir);
                return;
            }
            Goal::Follow(j) => (self.actors[j].pos, 1.4, 2.6),
            Goal::Board => return self.board(i, b, input, me),
            Goal::Reach(s) => return self.cast_about(i, b, s, input, me),
            Goal::Drop => {
                // Once more would put down the tool as well.
                input.buttons |= if me.carrying() && self.tick.is_multiple_of(2) { btn::DROP } else { 0 };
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
            Goal::Mine(v) if matches!(self.aim_at(i, REACH, input.yaw, input.pitch), Focus::Heap(_)) => {
                // A fresh cut can put loose richium under the pick. Stay
                // on the seam if we can, otherwise lift our aim first.
                if self.aim_at(i, REACH, input.yaw, me.pitch) == Focus::Vein(v) {
                    input.pitch = me.pitch;
                    input.buttons |= btn::USE;
                } else {
                    self.look(i, input, face, me.eye(), 7.0);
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
            Goal::Take(at) => self.reach_pickup(i, b, input, me, at),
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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_called_lift_interrupts_errands_and_the_pause_between_them() {
        for lift in [Lift::Called(30.0), Lift::Open(20.0)] {
            for carrying in [false, true] {
                let mut sim = Sim::new(42, 2, 0);
                sim.lift = lift;
                sim.time = 1.0;
                let miner = &mut sim.actors[0];
                miner.cells = i32::from(carrying);
                miner.brain.go(Goal::Follow(1), 20.0);
                miner.brain.pause = 10.0;
                sim.think(0);
                assert_eq!(sim.actors[0].brain.goal, if carrying { Goal::Drop } else { Goal::Board });
            }
        }
    }

    #[test]
    fn a_called_lift_keeps_a_live_rescue_or_escape() {
        let mut sim = Sim::new(42, 2, 1);
        sim.lift = Lift::Called(30.0);
        sim.grapple(2, 1, false);
        sim.actors[0].charges = 1;
        let mut brain = Brain { goal: Goal::Rescue(1), ..Brain::default() };
        assert!(sim.still_wants(0, &brain));
        brain.goal = Goal::Flee(sim.actors[0].pos + v2(4.0, 0.0));
        assert!(sim.still_wants(0, &brain));
    }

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
    fn a_miner_replaces_a_spent_crimper_only_if_the_crew_needs_one() {
        let mut sim = Sim::new(42, 2, 1);
        let rack = sim.map.station(Station::Crimper);
        sim.actors[0].kit = Kit::Crimper;
        sim.actors[0].wear = 1.0;
        sim.actors[1].kit = Kit::Crimper;
        let b = Brain { goal: Goal::Visit(rack), ..Brain::default() };
        assert!(!sim.still_wants(0, &b));
        assert_eq!(sim.outfit(0, &sim.actors[0], &b, false), None);
        sim.actors[1].wear = 1.0;
        assert!(sim.still_wants(0, &b));
        assert_eq!(sim.outfit(0, &sim.actors[0], &b, false), Some(b.goal));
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
    fn a_miner_can_leave_a_pickup_it_cannot_reach() {
        let mut sim = Sim::new(42, 1, 1);
        let miner = &mut sim.actors[0];
        let at = miner.pos + V2::facing(miner.yaw);
        miner.kit = Kit::Harness;
        sim.heaps.push((at, 2));
        // This job started within reach, without planning a route.
        miner.brain.go(Goal::Take(at), 0.0);
        sim.step();
        assert!(sim.actors[0].brain.shuns(at, 1.0));
        let mut b = sim.actors[0].brain.clone();
        assert_ne!(sim.choose(0, &mut b), Goal::Take(at));
        sim.time += BLOCK_RETRY + DT;
        sim.think(0);
        assert!(!sim.actors[0].brain.shuns(at, 1.0));
    }

    #[test]
    fn a_loader_can_reach_past_a_wrench_at_the_seam() {
        // Shift 520379. A wrench is in front of the pile and the miner has no room to sidestep.
        let mut sim = Sim::new(13 + 520379 * 7919, 8, 4);
        for a in &mut sim.actors { a.human = true; }
        let heap = v2(81.660614, 43.24808);
        let wrench = v2(81.618744, 43.127144);
        sim.heaps.push((heap, 2));
        sim.tools.push(LeftTool { kit: Kit::Wrench, at: wrench, wear: 0.0 });
        let miner = &mut sim.actors[6];
        miner.human = false;
        miner.kit = Kit::Crimper;
        miner.wear = 1.0;
        miner.pos = v2(81.68474, 42.179916);
        miner.yaw = (heap - miner.pos).yaw();
        miner.pitch = -0.91;
        miner.brain.go(Goal::Take(heap), 26.0);
        sim.actors[6].focus = sim.aim(6, REACH);
        assert_eq!(sim.actors[6].focus, Focus::Tool(0));

        for _ in 0..240 {
            sim.step();
            assert_eq!(sim.actors[6].kit, Kit::Crimper);
            if sim.actors[6].ore > 0 { break; }
        }
        assert_eq!(sim.actors[6].ore, 2);
    }

    #[test]
    fn a_miner_reaches_around_a_tool_to_pick_up_ore() {
        let mut sim = Sim::new(42, 1, 1);
        let miner = &mut sim.actors[0];
        let forward = V2::facing(miner.yaw);
        let heap = miner.pos + forward;
        let tool = miner.pos + forward * 0.9;
        miner.kit = Kit::Harness;
        miner.pitch = -0.63;
        miner.brain.go(Goal::Take(heap), 26.0);
        sim.heaps.push((heap, 1));
        sim.tools.push(LeftTool { kit: Kit::Crimper, at: tool, wear: 0.0 });

        // The edge of the heap is in sight. The next turn puts the crimper under E.
        sim.tick = 1;
        sim.actors[0].focus = sim.aim(0, REACH);
        assert_eq!(sim.actors[0].focus, Focus::Heap(0));
        sim.step();
        assert_eq!(sim.actors[0].focus, Focus::Tool(0));
        assert_eq!(sim.actors[0].input.buttons & btn::USE, 0);
        for _ in 0..240 {
            sim.step();
            assert_eq!(sim.actors[0].kit, Kit::Harness);
            if sim.actors[0].ore > 0 { break; }
        }
        assert_eq!(sim.actors[0].ore, 1);
        assert_eq!(sim.tools[0].kit, Kit::Crimper);
    }

    #[test]
    fn a_miner_leaves_the_neighbouring_tool_when_somebody_takes_the_load() {
        let mut sim = Sim::new(42, 2, 1);
        let at = sim.actors[0].pos;
        let b = Brain { goal: Goal::Take(at), ..Brain::default() };
        sim.actors[0].kit = Kit::Harness;
        sim.tools.push(LeftTool { kit: Kit::Wrench, at: at + v2(0.1, 0.0), wear: 0.0 });
        sim.heaps.push((at, 2));
        assert!(sim.still_wants(0, &b));
        sim.heaps.clear();
        assert!(!sim.still_wants(0, &b));
    }

    #[test]
    fn a_floor_tool_pickup_finishes_the_take_goal() {
        let mut sim = Sim::new(42, 2, 1);
        let miner = &mut sim.actors[0];
        miner.kit = Kit::Crimper;
        let at = miner.pos + V2::facing(miner.yaw);
        miner.pitch = (0.25 - miner.eye()).atan2(1.0);
        sim.tools.push(LeftTool { kit: Kit::Harness, at, wear: 0.0 });
        sim.actors[0].focus = sim.aim(0, REACH);
        let miner = sim.actors[0].clone();
        assert_eq!(miner.focus, Focus::Tool(0));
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
    fn a_spare_escort_moves_on_once_the_minder_has_used_the_kit() {
        let mut sim = Sim::new(42, 3, 1);
        let pump = sim.map.stations.iter().position(|s| s.what == Station::Machine && s.sector == EXCAVATION).unwrap();
        sim.actors[0].pos = sim.map.stations[pump].pos;
        sim.actors[1].pos = sim.actors[0].pos + v2(1.0, 0.0);
        sim.actors[0].parts = true;
        let escort = Brain { goal: Goal::Follow(0), role: Some(Role::Loader), ..Brain::default() };
        assert!(sim.still_wants(1, &escort));

        // The minder turns to watch their escort. Somebody has to lead.
        sim.actors[0].parts = false;
        let minder = Brain { goal: Goal::Follow(1), role: Some(Role::Minder), ..Brain::default() };
        assert!(sim.still_wants(0, &minder));
        assert!(!sim.still_wants(1, &escort));

        // A person can still call someone along with empty hands.
        sim.actors[0].human = true;
        assert!(sim.still_wants(1, &escort));
    }

    #[test]
    fn a_driller_keeps_cutting_with_richium_at_the_foot_of_the_seam() {
        let mut sim = Sim::new(13 + 283 * 7919, 1, 0);
        let seam = 7;
        sim.quota = ORE_CAP;
        let miner = &mut sim.actors[0];
        miner.pos = v2(56.883, 67.187);
        miner.yaw = (sim.map.veins[seam].pos - miner.pos).yaw();
        miner.kit = Kit::Drill;
        miner.brain.go(Goal::Mine(seam), 10.0);
        for _ in 0..((DRILL * ORE_CAP as f32 + 1.0) / DT) as usize {
            sim.step();
            if sim.map.veins[seam].left == 0 { break; }
        }
        assert_eq!(sim.map.veins[seam].left, 0);
        assert_eq!(sim.heaps.iter().map(|h| h.1).sum::<i32>(), ORE_CAP);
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
        assert!(sim.still_wants(1, &Brain { goal: Goal::Follow(0), ..Brain::default() }));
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

    #[test]
    fn the_scanner_stays_on_the_visible_edge_of_a_locker() {
        let mut sim = Sim::new(42, 1, 2);
        sim.tick = 11; // Look for lids on the next step.
        let pos = v2(10.0, 32.0);
        let locker = pos - v2(0.0, 2.0);
        hide_as(&mut sim.actors[1], locker, LOCKER, 0.0);
        hide_as(&mut sim.actors[2], pos + v2(0.54, -1.0), VENDOR, 0.0);
        let miner = &mut sim.actors[0];
        miner.pos = pos;
        miner.yaw = 0.15;
        miner.brain.go(Goal::Search(locker), 10.0);
        miner.brain.judged = Some(true);
        sim.actors[0].focus = sim.aim(0, REACH);
        assert_eq!(sim.suspect(0), Some(DISGUISED + 1));
        // The usual turn towards the middle would hit the vending machine.
        assert_eq!(sim.aim_at(0, SCAN_RANGE, 0.0, 0.0), Focus::Prop(DISGUISED + 2));
        for _ in 0..5 {
            sim.step();
            assert_eq!(sim.actors[0].job, Job::Scan(DISGUISED + 1));
        }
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
    fn a_loader_follows_the_long_way_round_a_blocked_passage() {
        let mut sim = Sim::new(13 + 150127 * 7919, 1, 1);
        let cart = sim.map.station(Station::Cart);
        let prop = v2(53.778, 28.706);
        hide_as(&mut sim.actors[1], prop, CYLINDERS, 1.217);
        let miner = &mut sim.actors[0];
        miner.pos = v2(70.984, 32.677);
        miner.yaw = (prop - miner.pos).yaw();
        miner.ore = 2;
        miner.brain.go(Goal::Visit(cart), 40.0);

        // The detour takes the cylinders out of sight. Forgetting them
        // at that point sends the loader straight back to the passage.
        for _ in 0..(60.0 / DT) as usize {
            sim.step();
            if sim.ore == 2 { break; }
        }
        assert_eq!(sim.ore, 2);
    }

    #[test]
    fn a_hunter_backs_out_from_between_rock_and_a_folded_partner() {
        // The nearest unoccupied tile that clears the toolbox is through rock.
        let mut sim = Sim::new(13 + 520248 * 7919, 8, 4);
        for a in &mut sim.actors { a.human = true; }
        let from = v2(46.025, 39.378);
        sim.actors[8].human = false;
        sim.actors[8].pos = from;
        sim.actors[8].brain.go(Goal::Slink(v2(29.75, 36.25)), 10.0);
        hide_as(&mut sim.actors[9], v2(46.980, 39.374), TOOLBOX, -3.0335);
        for _ in 0..(4.0 / DT) as usize {
            sim.step();
            assert!(sim.actors[9].hidden());
            if sim.actors[8].pos.dist(from) > 2.0 { break; }
        }
        assert!(sim.actors[8].pos.dist(from) > 2.0, "{:?}", sim.actors[8].pos);
    }

    #[test]
    fn a_hunter_rounds_a_teammate_that_sets_across_the_route() {
        let mut sim = Sim::new(13 + 520066 * 7919, 1, 2);
        sim.actors[0].human = true;
        sim.actors[2].human = true;
        let bench = sim.map.station(Station::KitBench);
        sim.sabotage = 0.0;
        sim.actors[1].pos = v2(47.12, 30.29);
        sim.actors[1].brain.go(Goal::Cut(bench), 25.0);
        sim.step();

        hide_as(&mut sim.actors[2], v2(46.225, 29.061), CART, -2.387);
        for _ in 0..(10.0 / DT) as usize {
            sim.step();
            if sim.works[bench].broken { break; }
        }
        assert!(sim.actors[2].hidden());
        assert!(sim.works[bench].broken);
    }

    #[test]
    fn a_hunter_changes_its_ambush_when_a_partner_gets_there_first() {
        let mut sim = Sim::new(42, 1, 2);
        let spot = v2(10.0, 30.0);
        let ambush = Goal::Lurk { spot, yaw: 0.0, like: 0 };
        sim.actors[1].pos = v2(10.0, 27.0);
        sim.actors[1].brain.go(ambush, 20.0);
        sim.think(1);
        assert_eq!(sim.actors[1].brain.goal, ambush);

        hide_as(&mut sim.actors[2], spot, CRATE, 0.0);
        sim.think(1);
        assert_ne!(sim.actors[1].brain.goal, ambush);
    }

    #[test]
    fn a_hunter_knows_when_the_shortcut_reopens_behind_it() {
        let mut sim = Sim::new(42, 1, 2);
        sim.actors[1].pos = v2(10.0, 27.0);
        sim.actors[1].yaw = 0.0;
        sim.actors[1].brain.go(Goal::Slink(v2(10.0, 35.0)), 10.0);
        let step = |sim: &mut Sim| predict_wish(&sim.think(1), 1.0);
        let straight = step(&mut sim);
        hide_as(&mut sim.actors[2], v2(10.0, 30.0), CRATE, 0.0);
        assert!(step(&mut sim).dist(straight) > 0.1);
        sim.actors[2].setting = false;
        sim.actors[2].set = 0.0;
        assert!(step(&mut sim).dist(straight) < 1e-5);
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
    fn an_unseen_cradle_cannot_leave_the_crew_waiting_for_the_last_cell() {
        for (mine, region) in [
            (520021, PROCESSING), // No survey stop near the machine.
            (520007, MAINTENANCE), // The same look round misses every time.
            (520947, PROCESSING), // Neither post in front can see round the corner.
        ] {
            let mut sim = Sim::new(13 + mine * 7919, 1, 0);
            let machine = sim.map.machine(region).unwrap();
            let cell = sim.map.props[sim.map.cradles[region]].pos;
            // The ore is in. One room is lit and one lift socket is empty.
            sim.clock = ACT3_AT * 0.5;
            sim.ore = sim.quota;
            for &h in &sim.map.sockets { sim.map.props[h].used = false; }
            sim.map.props[sim.map.sockets[0]].used = true;
            for s in 1..SECTORS {
                sim.dark[s] = s != region;
                sim.map.props[sim.map.cradles[s]].used = s != region;
            }

            let mut looking = false;
            for _ in 0..(90.0 / DT) as usize {
                sim.step();
                let b = &sim.actors[0].brain;
                if !looking && b.goal == Goal::Reach(machine) {
                    assert!(b.lid(cell).is_none(), "mine {mine}: the plan only shows the machine");
                    looking = true;
                }
                if sim.can_call() { break; }
            }
            assert!(looking && sim.can_call(), "mine {mine}, {:?}", sim.actors[0].brain.goal);
        }
    }

    #[test]
    fn a_cell_carrier_rounds_the_rock_to_find_the_empty_cradle() {
        for (mine, sector, start) in [
            // Five metres through rock, a long walk by the Shaft.
            (520505, 2, v2(65.83, 37.13)),
            // In the right room, but the first turn still misses the socket.
            (520491, 4, v2(60.75, 40.75)),
        ] {
            let mut sim = Sim::new(13 + mine * 7919, 4, 3);
            for a in &mut sim.actors[1..] {
                a.human = true;
                a.pos = LIFT;
            }
            // The lift is full. The spare cell can light the machine room.
            for &h in &sim.map.sockets { sim.map.props[h].used = false; }
            let machine = sim.map.machine(sector).unwrap();
            let h = sim.map.cradles[sector];
            sim.dark[sector] = true;
            sim.map.props[h].used = true;
            let socket = sim.map.props[h].pos;
            let me = &mut sim.actors[0];
            me.pos = start;
            me.cells = 1;
            me.yaw = (sim.map.stations[machine].pos - start).yaw();
            me.brain.go(Goal::Reach(machine), 40.0);
            assert!(!sim.map.sees(start, socket));
            assert!(me.brain.lid(socket).is_none());

            let mut fitting = false;
            for _ in 0..(50.0 / DT) as usize {
                sim.step();
                fitting |= sim.actors[0].job == Job::Seat(h);
                if !sim.dark[sector] { break; }
            }
            assert!(fitting, "mine {mine}, still looking at {:?}", sim.actors[0].pos);
            assert!(!sim.dark[sector]);
            assert_eq!(sim.actors[0].cells, 0);
        }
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
    fn the_parked_ore_cart_cannot_trap_a_miner_bound_for_the_tool_rack() {
        let mut sim = Sim::new(13 + 400572 * 7919, 1, 1);
        let rack = sim.map.station(Station::Crimper);
        let to = sim.map.stations[rack].pos;
        let miner = &mut sim.actors[0];
        miner.pos = v2(47.35, 12.66);
        miner.yaw = (to - miner.pos).yaw();
        miner.brain.go(Goal::Visit(rack), 10.0);
        for _ in 0..(1.5 / DT) as usize { sim.step(); }
        let pos = sim.actors[0].pos;
        assert!(pos.x > CART_WAITS.x + 1.0, "{pos:?}");
        let parked = cart(CART_WAITS);
        assert!(sim.actors[0].brain.obstacles.contains(&parked));

        sim.lift = Lift::Called(0.0);
        sim.step();
        sim.step();
        assert!(matches!(sim.lift, Lift::Open(_)));
        assert!(!sim.actors[0].brain.obstacles.contains(&parked));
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
    fn an_empty_can_checks_the_door_once_then_moves_on_after_a_bluff() {
        let mut sim = sealed_passage();
        sim.actors[0].charges = 0;
        sim.actors[0].cells = 1;
        let start = sim.actors[0].pos;
        let mut readings = 0;
        for _ in 0..(9.0 / DT) as usize {
            let seq = sim.event_seq;
            sim.actors[5].needle = 0.0;
            sim.step();
            for event in sim.events.iter().rev().take_while(|e| e.seq > seq) {
                if event.what == What::ScanStart && event.a == 0.0 {
                    assert!(sim.time >= BLOCK_DELAY + BLOCK_STEP);
                    assert_eq!(event.b as usize, DISGUISED + 5);
                    // The route's short memory can expire before a late-act reading finishes.
                    sim.actors[0].brain.blocked = None;
                    readings += 1;
                }
            }
        }
        assert_eq!(readings, 1);
        assert_eq!(sim.actors[0].cells, 1);
        assert!(sim.cleared.iter().any(|c| c.0 == DISGUISED + 5 && c.2 == 0));
        assert!(sim.actors[0].pos.dist(start) > FLEE_MIN, "still watching the doorway");
    }

    #[test]
    fn an_empty_can_tries_another_tap_when_the_cabinet_is_cut_off() {
        let mut sim = Sim::new(42, 2, 1);
        sim.actors[0].charges = 0;
        let cabinet = sim.map.station(Station::Resupply);
        let tap = sim.gas.pipes[1].station;
        for pipe in &mut sim.gas.pipes[1..] { pipe.tap = 0.0; }
        sim.gas.pipes[1].tap = 1.0;
        let mut b = Brain::default();
        assert_eq!(sim.choose(0, &mut b), Goal::Visit(cabinet));
        b.avoid.push((sim.map.stations[cabinet].pos, BLOCK_RETRY));
        assert_eq!(sim.choose(0, &mut b), Goal::Visit(tap));
    }

    #[test]
    fn a_retreat_can_step_out_of_the_corner_behind_the_kit_bench() {
        let corner = v2(41.32, 25.64);
        let door = v2(39.54, 26.47);
        for caution in [0.25, 0.75] {
            let mut sim = Sim::new(13 + 520113 * 7919, 1, 1);
            hide_as(&mut sim.actors[1], door, CRATE, 0.0);
            let me = &mut sim.actors[0];
            me.pos = corner;
            me.yaw = (corner - door).yaw();
            me.charges = 0;
            me.brain.caution = caution;
            me.brain.go(Goal::BackOff(door), FLEE_FOR);
            for _ in 0..(FLEE_FOR / DT) as usize { sim.step(); }
            assert!(sim.actors[0].pos.dist(corner) > 1.0, "caution {caution}");
        }
    }

    #[test]
    fn a_miner_short_of_scan_fuel_can_back_away_until_the_call() {
        let mut sim = sealed_passage();
        sim.actors[0].charges = 0;
        sim.actors[0].fuel = 0.0;
        let door = sim.actors[5].pos;
        for _ in 0..(3.0 / DT) as usize {
            sim.step();
            assert_eq!(sim.actors[0].input.buttons & btn::ALT, 0);
            if sim.actors[0].brain.goal == Goal::BackOff(door) { break; }
        }
        assert_eq!(sim.actors[0].brain.goal, Goal::BackOff(door));
        sim.lift = Lift::Called(20.0);
        sim.step();
        assert_eq!(sim.actors[0].brain.goal, Goal::Board);
    }

    #[test]
    fn the_miner_checks_a_real_obstruction_until_their_own_clear_reading() {
        let mut sim = Sim::new(14, 2, 1);
        let h = sim.shop.cases[0];
        let prop = &sim.map.props[h];
        let pos = prop.front(1.0);
        let mut b = Brain {
            path: vec![pos], doorway: Some(prop.pos), obstacles: vec![prop.solid()],
            blocked: Some((prop.pos, BLOCK_MEMORY)), detour: Some((1.0, 0.0)),
            stuck: BLOCK_PROBE + DT, ..Brain::default()
        };
        let me = &mut sim.actors[0];
        me.pos = pos;
        me.charges = 0;
        me.yaw = (prop.pos - pos).yaw();
        me.pitch = (prop.solid().h * 0.6 - me.eye()).atan2(prop.pos.dist(pos));
        assert_eq!(sim.suspect(0), Some(h));

        let mut input = Input::default();
        sim.cleared.push((h, 10.0, 1));
        assert!(sim.probe_obstruction(0, &mut b, &sim.actors[0], &mut input));
        assert_eq!(input.buttons, btn::ALT);
        sim.cleared[0].2 = 0;
        b.goal = Goal::Rescue(1);
        assert!(!sim.probe_obstruction(0, &mut b, &sim.actors[0], &mut Input::default()));
        assert_eq!(b.goal, Goal::Rescue(1));
        b.goal = Goal::Idle;
        assert!(!sim.probe_obstruction(0, &mut b, &sim.actors[0], &mut Input::default()));
        assert_eq!(b.goal, Goal::BackOff(prop.pos));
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
    fn a_miner_reaching_for_a_cell_follows_the_pull_they_started() {
        let mut sim = Sim::new(42, 2, 1);
        let at = v2(10.0, 30.0);
        let cell = at + v2(0.0, 1.0);
        let miner = &mut sim.actors[0];
        miner.pos = at;
        miner.yaw = (cell - at).yaw();
        miner.pitch = -0.9;
        miner.charges = 0;
        miner.brain.go(Goal::Take(cell), 26.0);
        miner.brain.think = 1.0;
        sim.cores.push(cell);
        sim.actors[1].pos = at + v2(1.0, 0.0);
        sim.actors[2].pos = at + v2(1.6, 0.0);
        sim.grapple(2, 1, false);
        sim.tick = 1;
        sim.actors[0].focus = sim.aim(0, REACH);
        assert_eq!(sim.actors[0].focus, Focus::Core(0));

        sim.step();
        assert_eq!(sim.actors[0].job, Job::Pull(1));
        assert_eq!(sim.cores, [cell]);
        for _ in 0..15 {
            sim.step();
            let miner = &sim.actors[0];
            assert_eq!(miner.job, Job::Pull(1));
            assert_eq!(miner.brain.goal, Goal::Rescue(1));
            assert_eq!(miner.input.buttons & btn::USE, 0);
            assert!(wrap_angle(miner.yaw - sim.straight(0, 2, 1)).abs() <= PULL_ARC + 0.01);
        }

        sim.let_go(2, 0);
        sim.step();
        assert_ne!(sim.actors[0].job, Job::Pull(1));
        assert_ne!(sim.actors[0].brain.goal, Goal::Rescue(1));
    }

    #[test]
    fn a_radio_call_passes_over_somebody_already_pulling() {
        let mut sim = Sim::new(42, 4, 1);
        let at = v2(10.0, 30.0);
        sim.actors[0].pos = at;
        sim.actors[1].pos = at + v2(1.0, 0.0);
        sim.actors[2].pos = at + v2(0.0, 4.0);
        sim.actors[3].pos = at - v2(0.0, 1.0);
        sim.actors[4].pos = at + v2(1.6, 0.0);
        sim.grapple(4, 1, false);
        sim.take_hold(0, 1);
        sim.actors[0].brain.go(Goal::Rescue(1), 9.0);

        sim.rally(3);
        assert_eq!(sim.actors[0].brain.goal, Goal::Rescue(1));
        assert_eq!(sim.actors[2].brain.goal, Goal::Follow(3));
    }

    #[test]
    fn a_miner_keeps_pulling_the_same_friend_past_the_approach_deadline() {
        let mut sim = Sim::new(42, 3, 2);
        let at = v2(10.0, 30.0);
        sim.actors[0].pos = at;
        sim.actors[0].charges = 0;
        sim.actors[1].pos = at + v2(1.0, 0.0);
        sim.actors[2].pos = at - v2(0.8, 0.0);
        sim.actors[3].pos = at + v2(1.6, 0.0);
        sim.actors[4].pos = at - v2(1.4, 0.0);
        sim.grapple(3, 1, false);
        sim.grapple(4, 2, false);
        sim.take_hold(0, 1);
        sim.actors[0].brain.go(Goal::Rescue(1), 0.0);

        sim.step();
        assert_eq!(sim.actors[0].job, Job::Pull(1));
        assert_eq!(sim.actors[0].brain.goal, Goal::Rescue(1));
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
        assert!(!sim.probe_obstruction(0, &mut b, &me, &mut input));
        assert!(b.obstruction(BLOCK_MEMORY).is_none());

        // The block must still be in front of the miner and worth the risk.
        sim.time = BLOCK_STEP + DT;
        me.tool = Tool::Spray;
        me.yaw += PI;
        assert!(!sim.probe_obstruction(0, &mut b, &me, &mut input));
        me.yaw = input.yaw;
        b.goal = Goal::Rescue(1);
        assert!(!sim.probe_obstruction(0, &mut b, &me, &mut input));
        b.goal = Goal::Search(to);
        me.charges = 0;
        assert!(!sim.probe_obstruction(0, &mut b, &me, &mut input));
        let other = b.step_aside(&sim.map, sim.time, me.pos, to, dir);
        assert!(alternate.dot(other) < 0.0);

        // Even with no hunter at the guessed spot, the same push risks a shot.
        sim.time += BLOCK_STEP + DT;
        me.charges = 1;
        assert!(sim.probe_obstruction(0, &mut b, &me, &mut input));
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
    fn a_stumbling_hunter_stops_before_walking_back_into_a_leak() {
        let mut sim = Sim::new(7, 4, 3);
        let valve = sim.gas.pipes[1].station;
        sim.testbed_works(valve, true, 1.0);
        // Cover in the middle of the spray, and the last dry step on the straight way there.
        let cover = sim.nav.nearest(sim.gas.pipes[1].cloud.pos);
        let edge = (0..64).flat_map(|k| (2..40).map(move |n| (k, n as f32 * 0.25))).find_map(|(k, d)| {
            let out = V2::facing(k as f32 * PI / 32.0);
            let at = cover + out * d;
            (sim.nav.is_free(sim.nav.nearest(at)) && sim.nav.nearest(at).dist(at) < 0.3 && sim.map.sees(at, cover)
                && sim.gas.spray_at(at) <= BURST_BITE && sim.gas.spray_at(at - out * BLOCK_STEP) > BURST_BITE).then_some(at)
        }).expect("an edge to the spray");
        sim.testbed_works(valve, false, 0.0);
        let hunter = &mut sim.actors[6];
        hunter.native = false;
        hunter.pos = edge;
        hunter.yaw = (cover - edge).yaw();
        hunter.repelled = SPRAY_HAZE + SPRAY_STUMBLE;
        hunter.brain.go(Goal::Slink(cover), SPRAY_STUMBLE);

        let dry = sim.think(6);
        assert!(dry.mz > 0.0);
        sim.testbed_works(valve, true, 1.0);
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
}
