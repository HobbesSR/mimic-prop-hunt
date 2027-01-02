//! Where a hunter waits, which sounds it follows and when it strikes.
use super::*;

impl Brain {
    fn ambush_taken(&self, spot: V2) -> bool {
        self.obstacles.iter().any(|p| p.push(spot).0 < WALK_RADIUS)
    }
}

impl Sim {
    /// The hive can see its partners even through rock. A folded one
    /// blocks the way until it stands up.
    fn notice_partners(&self, i: usize, b: &mut Brain, pos: V2) {
        // The grid and shortcuts allow for a miner's steps. Give the
        // wider hunter room to clear a partner on either side.
        let cover = self.folded_shells(i).map(|mut shell| {
            shell.hx += HUNTER_RADIUS - WALK_RADIUS;
            shell.hz += HUNTER_RADIUS - WALK_RADIUS;
            shell
        });
        if cover.clone().eq(b.obstacles.iter().copied()) { return; }
        b.obstacles.clear();
        b.obstacles.extend(cover);
        if b.doorway.is_some() || !b.bypassed.is_empty()
            || b.path.get(b.at).is_some_and(|&p| b.blocking_prop(pos, p).is_some())
        {
            b.repath = 0.0;
        }
    }

    pub(super) fn think_mimic(&mut self, i: usize, b: &mut Brain) -> Input {
        let now = self.time;
        let me = self.actors[i].clone();
        let mut input = Input { yaw: me.yaw, ..Input::default() };
        if !me.setting { self.notice_partners(i, b, me.pos); }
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
                    b.shade = self.spray_cover(b, &me);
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
                let to = self.spray_cover(b, &me).unwrap_or_else(|| self.refuge(b, me.pos));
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
            if self.prey(i).is_none() { b.passer = None; }
            if !me.setting && me.set <= 0.0 && me.job == Job::None && self.flank(i, b, &mut input, &me) {
                return input;
            }
            b.react = 0.0;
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
            if watcher > nerve * (1.0 + 0.5 * me.glare) && me.set <= 0.0 && self.tick.is_multiple_of(2) && self.can_hide_here(i) {
                input.buttons |= btn::SET;
                b.patience = now + self.rng.range(3.0, 7.0);
                return input;
            }
        }

        let taken = matches!(b.goal, Goal::Lurk { spot, .. } if b.ambush_taken(spot));
        if !called && (taken || now > b.until || b.stuck > 3.5 || b.goal == Goal::Idle) {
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
                    && me.pos.dist(at.pos) < SABOTAGE_REACH && self.can_hide_here(i) {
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
                            // A new neighbour can block the spot or give the game away.
                            if !self.can_hide_here(i) {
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

    fn spray_cover(&self, b: &Brain, me: &Actor) -> Option<V2> {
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
        self.find_shade(b, from, crew.unwrap_or(mist))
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
            b.shade = self.find_shade(b, me.pos, at);
            b.stuck = 0.0;
            b.repath = 0.0;
        }
        let Some(to) = b.shade else { return false };
        Self::walk(input, (to - me.pos).norm());
        true
    }

    /// Prefer a short, clear run into darkness, ideally around a corner.
    fn find_shade(&self, b: &Brain, from: V2, threat: V2) -> Option<V2> {
        let start = self.nav.nearest(from);
        let mut best = (f32::MAX, None);
        for step in 0..16 {
            let dir = V2::facing(step as f32 * PI / 8.0);
            for distance in [GRAB, GRAB * 2.0, GRAB * 3.0] {
                let p = from + dir * distance;
                if b.blocking_prop(from, p).is_some() || !self.nav.clear_line(start, p) {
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
    fn flank(&mut self, i: usize, b: &mut Brain, input: &mut Input, me: &Actor) -> bool {
        let Some((v, _)) = self.closest_heard(b, me.pos, GRAB) else { return false };
        let miner = &self.actors[v];
        let to = miner.pos - me.pos;
        if !miner.free() || !miner.alive || to.len() >= GRAB || !self.hunter_sees(me, miner) {
            return false;
        }
        self.look(i, input, miner.pos, 1.0, 9.0);
        let front = V2::facing(miner.yaw);
        if front.dot(to) > 0.0 || miner.head_down() {
            b.react = 0.0;
            return true;
        }
        if self.awake.has(Awake::WALL_PIN) && self.herd(i, v, b, input, me) {
            return true;
        }
        b.react = 0.0;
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

    /// Move round a visible guard until the next step points into rock. Commit
    /// in the shade. A lamp swung up during the wind-up can still beat us.
    fn herd(&mut self, i: usize, v: usize, b: &mut Brain, input: &mut Input, me: &Actor) -> bool {
        let at = self.actors[v].pos;
        let to = (at - me.pos).norm();
        let normal = self.map.normal(at);
        if self.map.sd(at) > HERD_RANGE || normal.dot(to) > 0.0 || b.react == 0.0 && self.pounce_light(i).stops() {
            return false;
        }
        let line_up = at + normal * FLANK_RADIUS - me.pos;
        if line_up.len() > HUNTER_RADIUS { Self::walk(input, line_up.norm()); }
        // Line up the second click during recovery, just as a player can.
        if normal.dot(to) <= -WALL_FACING && self.wants_to_strike(b, me)
            && me.cooldown <= 0.0 && self.tick.is_multiple_of(2) && self.contact(i).front == Some(v) {
            input.buttons |= btn::FIRE;
            b.react = 0.0;
        }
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
        if can_wait && (!me.seen || burned) && !me.seized() && self.can_hide_here(i) {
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
        if self.descending() || self.tick % 10 != i as u32 % 10 {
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

    /// The final fit can carry the shell over the lip of a working.
    fn can_hide_here(&self, i: usize) -> bool {
        self.fold_site(i).is_some_and(|at| !self.has_lid(i) || !self.crowded_working(i, at))
    }

    /// Open lids still count. A hive mate folding here can already be the extra box.
    fn crowded_working(&self, i: usize, spot: V2) -> bool {
        let Some((at, radius)) = self.map.working_at(spot) else { return false };
        let mut boxes = self.actors.iter().enumerate().filter(|&(j, a)| {
            j != i && (a.setting || a.hidden()) && self.has_lid(j) && a.pos.dist(at) < radius
        }).count();
        self.map.near(at, radius, |_, p| {
            if p.copyable() && KINDS[p.kind as usize].container { boxes += 1; }
        });
        boxes >= AMBUSH_LIDS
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
            if crowded || b.ambush_taken(spot) { continue; }
            let tile = self.nav.nearest(spot);
            if !self.nav.is_free(tile) || tile.dist(spot) > 0.6 {
                continue;
            }
            // A partner sealed the passage. Try an ambush on this side
            // before asking for another route to the same room.
            if b.doorway.is_some() && (!self.nav.clear_line(me.pos, tile) || b.blocking_prop(me.pos, spot).is_some()) {
                continue;
            }
            if k.container && self.crowded_working(i, spot) { continue; }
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

    /// The older deal at this seed put two matching desks beside a locker.
    fn three_boxes() -> (Sim, V2, f32, [usize; 3]) {
        let sim = Sim::waking(2_106_467, 4, 3, Awake::SALVAGE);
        for &(at, r) in &sim.map.scrapes {
            let radius = r + 0.7;
            let boxes: Vec<_> = sim.map.props.iter().enumerate()
                .filter(|(_, p)| p.can_be_case() && p.pos.dist(at) < radius)
                .map(|(h, _)| h).collect();
            if let Ok(group) = boxes.try_into() { return (sim, at, radius, group); }
        }
        panic!("expected a small working with three shut lids");
    }

    #[test]
    fn a_hunter_picks_an_ambush_without_making_a_fourth_box() {
        let (mut sim, at, radius, _) = three_boxes();
        sim.step();
        let Goal::Lurk { spot, like, .. } = sim.actors[5].brain.goal else { panic!("expected an ambush"); };
        assert!(spot.dist(at) >= radius || !KINDS[sim.map.props[like].kind as usize].container);
    }

    #[test]
    fn an_open_box_and_a_folding_partner_both_count_as_cover() {
        let (mut sim, at, _, [first, second, _]) = three_boxes();
        sim.map.props[first].used = true;
        assert!(sim.crowded_working(5, at));

        // The two remaining boxes leave room for one more, even beside a cradle.
        sim.map.props[second].kind = CRADLE;
        assert!(!sim.crowded_working(5, at));
        let mate = &mut sim.actors[6];
        (mate.pos, mate.native, mate.kind) = (at, false, CRATE);
        assert!(!sim.crowded_working(5, at));
        sim.actors[6].setting = true;
        sim.actors[6].set = 0.4;
        assert!(sim.crowded_working(5, at));
        sim.actors[6].set = 1.0;
        assert!(sim.crowded_working(5, at));
        assert!(!sim.crowded_working(6, at));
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
