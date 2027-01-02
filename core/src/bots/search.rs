//! What a miner can remember. There are no prop handles here. A worker
//! can try a handle only when the simulation puts that lid under the cursor.
use super::*;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Lid {
    pub at: V2,
    kind: u8,
    front: V2,
    /// In both the wedge and the region of the miner's own last sweep.
    pub swept: bool,
    /// Nothing left in it. Only an empty cradle is still worth remembering.
    open: bool,
}

impl Lid {
    /// Something everybody knows the place of.
    pub fn known(p: &Prop) -> Self {
        Lid { at: p.pos, kind: p.kind, front: p.front(0.6), swept: false, open: p.used }
    }

    pub fn cradle(self) -> bool {
        self.kind == CRADLE
    }

    /// Somewhere to put a cell.
    pub fn socket(self) -> bool {
        self.open
    }

    pub fn approach(self) -> (V2, f32, f32) {
        (self.front, KINDS[self.kind as usize].h * 0.6, 0.45)
    }

    pub fn wanted(self, sim: &Sim) -> bool {
        !self.open && sim.lid_wanted(self.at, self.cradle())
    }
}

impl Brain {
    pub(super) fn look_around(&mut self, input: &mut Input) {
        self.sweep += DT;
        input.yaw = wrap_angle(input.yaw + 2.0 * PI * DT / LOOK_AROUND);
    }

    pub(super) fn lid(&self, at: V2) -> Option<Lid> {
        self.lids.iter().copied().find(|p| p.at == at)
    }
}

impl Sim {
    pub(super) fn in_view(&self, me: &Actor, at: V2) -> bool {
        let offset = at - me.pos;
        let d = offset.len();
        if d > LOOK_RANGE || d > 1.4 && offset.norm().dot(V2::facing(me.yaw)) < 0.36 {
            return false;
        }
        if d > 4.0 && (!self.shining(me) || d > LAMP_SIGHT) && self.light_at(at) < 0.08 {
            return false;
        }
        // Look at the near face. A tall locker can screen its own centre.
        let props = self.actors.iter().filter(|a| a.hidden() && a.pos != at).map(Actor::disguise);
        self.map.sees_past(me.pos, at - offset.norm() * d.min(0.45), props) && self.gas.clear_sight(me.pos, at)
    }

    /// The plan already includes the mine's furniture. Remember the shape
    /// of extra props, including ones with no lid, while passing them.
    pub(super) fn notice_obstacles(&self, b: &mut Brain, me: &Actor) {
        let before = b.obstacles.len();
        let trolley = cart(CART_WAITS);
        let parked = matches!(self.lift, Lift::Waiting | Lift::Called(_));
        b.obstacles.retain(|prop| {
            let near = me.pos.dist(prop.c) <= LOOK_RANGE;
            if *prop == trolley { return parked && near; }
            // A detour can take us out of sight of the very prop that forced it.
            if !near { return b.bypassed.contains(&prop.c); }
            if !self.in_view(me, prop.c) { return true; }
            self.actors.iter().any(|a| a.pos == prop.c && a.hidden() && a.disguise().solid() == *prop)
        });
        let kept = b.obstacles.len();
        // A clear doorway cancels the shot before the next routing decision.
        if kept != before && b.doorway.is_some_and(|at| !b.obstacles.iter().any(|p| p.c == at)) {
            b.doorway = None;
            b.clear_obstruction();
        }
        for a in self.actors.iter().filter(|a| a.hidden()) {
            if !b.obstacles.iter().any(|p| p.c == a.pos) && self.in_view(me, a.pos) {
                b.obstacles.push(a.disguise().solid());
            }
        }
        // The cart rolls into the lift. Up close, route round the end
        // that sticks out past the fixture on the floor plan.
        if parked && trolley.push(me.pos).0 <= WALK_RADIUS + WALK * DT && !b.obstacles.contains(&trolley) {
            b.obstacles.push(trolley);
        }
        if kept != before || kept != b.obstacles.len() {
            b.repath = 0.0;
        }
    }

    pub(super) fn notice_lids(&self, b: &mut Brain, me: &Actor) {
        // Replace observations in sight. Keep a remembered target round a
        // bend until the miner returns, even if it got up and walked away.
        let known: Vec<V2> = b.lids.iter().filter(|l| self.in_view(me, l.at)).map(|l| l.at).collect();
        b.lids.retain(|lid| !self.in_view(me, lid.at));
        let mut see = |p: &Prop| {
            if (p.tempting() || p.kind == CRADLE) && self.in_view(me, p.pos) {
                b.lids.push(Lid::known(p));
            }
        };
        self.map.near(me.pos, LOOK_RANGE, |_, p| see(p));
        for a in self.actors.iter().filter(|a| a.hidden() && a.tag <= 0.0) {
            see(&a.disguise());
        }
        // A sweep may make a familiar lid tempting. It never supplies one through a wall.
        if self.awake.has(Awake::SALVAGE) {
            for lid in &mut b.lids {
                lid.swept = !lid.cradle() && me.sweep.covers(&self.map, self.tick, lid.at);
            }
        }
        // An exposed hunter is outlined through walls. A real box and a
        // copy have identical priority, even under a tie and a seeded roll.
        for hunter in self.actors.iter().filter(|a| a.tag > 0.0) {
            b.lids.retain(|lid| lid.at != hunter.pos);
        }
        // There was a box here. Boxes do not walk.
        for at in known {
            let stands = self.map.props.iter().any(|p| p.pos == at) || self.actors.iter().any(|a| a.hidden() && a.pos == at);
            if !stands { b.sign(at, self.time, BOX_GONE, false); }
        }
        b.lids.sort_unstable_by(|a, b| a.at.x.total_cmp(&b.at.x).then(a.at.z.total_cmp(&b.at.z)));
    }

    /// The same gamble for a real lid and a disguise. A second lid
    /// in the wedge, or a hunter seen here moments ago, makes it worth fuel.
    fn scan_chance(&self, i: usize, b: &Brain, lid: Lid) -> f32 {
        let me = &self.actors[i];
        let sector = self.map.sector_at(lid.at);
        let crowded = b.lids.iter().any(|p| p.at != lid.at && self.map.sector_at(p.at) == sector
            && lid.swept && p.swept);
        let odds = b.odds(lid.at, self.time, self.hive()) - SIGN_USUAL * self.hive() as f32;
        let cover = self.actors.iter().enumerate().any(|(j, a)| {
            j != i && a.free_miner() && a.pos.dist(lid.at) < SPRAY_RANGE && self.map.sees(a.pos, lid.at)
        });
        let mut chance = 0.10 + 0.56 * b.caution + me.fear * 0.002;
        if lid.swept { chance += 0.10; }
        if crowded { chance += 0.22; }
        chance += SCAN_HUNCH * odds;
        if me.light < 0.4 { chance += 0.12; }
        if self.clock < ACT3_AT * 0.5 || self.blackout() { chance -= 0.18; }
        chance + if cover { -0.16 } else { 0.05 }
    }

    /// The scan starts after turning, and a lid in hand stays in use by
    /// keeping it in focus. Its near corner can be all that's visible.
    pub(super) fn steady_scan(&self, i: usize, input: &mut Input) {
        let me = &self.actors[i];
        if (input.yaw, input.pitch) == (me.yaw, me.pitch) { return; }
        let target = match me.job {
            Job::None => self.suspect(i),
            Job::Scan(h) if me.focus == Focus::Prop(h) => Some(h),
            _ => None,
        };
        if let Some(h) = target && self.aim_at(i, SCAN_RANGE, input.yaw, input.pitch) != Focus::Prop(h) {
            (input.yaw, input.pitch) = (me.yaw, me.pitch);
        }
    }

    pub(super) fn already_read(&self, i: usize, h: usize, at: V2) -> bool {
        self.cleared.iter().any(|c| c.0 == h && c.2 == i) || self.actors.iter().any(|a| a.tag > 0.0 && a.pos == at)
    }

    pub(super) fn inspect(&mut self, i: usize, b: &mut Brain, me: &Actor, at: V2, input: &mut Input) {
        if matches!(me.job, Job::Scan(_)) {
            input.buttons |= btn::ALT;
            return;
        }
        if me.job != Job::None || b.judged == Some(false) || me.fuel < self.tune().scan_fuel + 10.0 {
            return;
        }
        let Some(h) = self.suspect(i) else { return };
        if !self.prop(h).is_some_and(|p| p.pos == at) { return; }
        if self.already_read(i, h, at) {
            b.judged = Some(false);
            return;
        }
        if b.judged.is_none() && let Some(lid) = b.lid(at) {
            let chance = self.scan_chance(i, b, lid);
            b.judged = Some(self.rng.chance(chance));
        }
        if b.judged == Some(true) {
            input.buttons |= btn::ALT;
        }
    }

    /// A partner's visor is full of lockwork. Stay within a spray until
    /// they finish. Only one guard should abandon a route for this.
    pub(super) fn cover(&mut self, i: usize, b: &mut Brain, me: &Actor, input: &mut Input) -> bool {
        if me.laden() || me.charges == 0 || !matches!(me.job, Job::None | Job::Draw)
            || matches!(b.goal, Goal::Rescue(_) | Goal::Flee(_) | Goal::Board) {
            b.guard = None;
            return false;
        }
        let exposed = |a: &Actor| a.free_miner() && (a.job.turning() || a.job.splicing() || matches!(a.job, Job::Search(_) | Job::Mine(_)))
            && a.pos.dist(me.pos) < COVER_RANGE;
        if self.tick % 12 == i as u32 % 12 {
            b.guard = self.actors.iter().enumerate()
                .filter(|(j, a)| *j != i && exposed(a) && self.map.sees(me.pos, a.pos))
                // One can out beside them is enough.
                .filter(|(j, a)| !self.mates(i).any(|(k, o)| k != *j && o.free_miner() && o.tool == Tool::Spray && o.pos.dist(a.pos) < me.pos.dist(a.pos).min(COVER_RANGE)))
                .min_by(|(_, a), (_, o)| a.pos.dist(me.pos).total_cmp(&o.pos.dist(me.pos)))
                .map(|(j, _)| j);
        }
        let Some(j) = b.guard else { return false };
        let partner = &self.actors[j];
        if !exposed(partner) {
            b.guard = None;
            return false;
        }
        b.until += DT;
        let hands = partner.pos + V2::facing(partner.yaw) * 0.8;
        // A lid can be the danger. At anything else it comes from behind them.
        let watch_back = b.role == Some(Role::Minder) && !matches!(partner.job, Job::Search(_));
        let stop = if watch_back { 1.6 } else { 1.3 };
        if watch_back && me.pos.dist(partner.pos) <= stop {
            input.yaw = turn(me.yaw, partner.yaw + PI + (self.time * 1.1 + i as f32).sin() * 1.3, 5.0);
        } else {
            self.look(i, input, hands, 1.0, 7.0);
            self.close_in(i, b, input, partner.pos, stop);
        }
        if me.tool != Tool::Spray {
            input.buttons |= btn::DRAW;
        }
        true
    }

    /// Look round a room for lids, or for the cell or socket they came for. Continue the sweep without a long job pause.
    pub(super) fn survey(&self, b: &mut Brain, v: usize, input: &mut Input) {
        b.look_around(input);
        if b.sweep >= LOOK_AROUND {
            let from = self.nav.survey[v];
            for (i, &p) in self.nav.survey.iter().enumerate() {
                if from.dist(p) < SWEEP_GAP * 1.5 && self.map.sees(from, p) {
                    b.visited[i] = self.time;
                }
            }
            b.until = self.time;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_miner_can_use_a_lid_from_the_side_after_deciding_whether_to_scan() {
        let mut sim = Sim::new(14, 1, 1);
        let h = sim.shop.cases[0];
        let p = &sim.map.props[h];
        let at = p.pos;
        let mut me = sim.actors[0].clone();
        me.pos = p.front(0.6) + V2::facing(p.yaw).perp() * 0.75;
        me.yaw = (at - me.pos).yaw();
        me.pitch = -0.45;
        sim.actors[0] = me.clone();
        me.focus = sim.aim(0, REACH);
        assert_eq!(me.focus, Focus::Prop(h));
        let mut b = Brain::default();
        sim.notice_lids(&mut b, &me);
        b.go(Goal::Search(at), 10.0);
        for scan in [true, false] {
            b.judged = Some(scan);
            let mut input = Input::default();
            sim.pursue(0, &mut b, &mut input, &me);
            assert_eq!(input.buttons, if scan { btn::ALT } else { btn::USE });
            assert_eq!((input.mx, input.mz), (0.0, 0.0));
        }
    }

    #[test]
    fn a_sweep_favours_only_remembered_lids_in_its_region_and_bearing() {
        let mut sim = Sim::waking(14, 4, 1, Awake::SALVAGE);
        sim.tick = 1;
        sim.shop.cases.truncate(1);
        let case = sim.map.props[sim.shop.cases[0]].clone();
        let region = sim.map.sector_at(case.pos);

        // Two remembered lids lie on the same bearing behind the miner.
        // Only one is in the region on the plan. Neither sent the signal.
        let back = (LIFT - case.pos).norm();
        let near = case.pos + back * 6.0;
        let far = case.pos + back * 3.0;
        sim.map.sector[Map::tile(near)] = ((region + 1) % SECTORS) as u8;
        sim.map.sector[Map::tile(far)] = region as u8;
        sim.actors[0].pos = case.pos + back * 10.0;
        sim.actors[0].yaw = back.yaw();
        sim.sweep(0);
        let mut b = Brain::default();
        for at in [near, far] {
            b.lids.push(Lid { at, ..Lid::known(&case) });
        }
        sim.notice_lids(&mut b, &sim.actors[0]);
        assert!(b.lid(case.pos).is_none());
        assert!(b.lid(far).unwrap().swept);
        assert!(!b.lid(near).unwrap().swept);
    }

    #[test]
    fn a_case_and_a_copy_leave_the_same_memory() {
        let mut sim = Sim::waking(14, 4, 1, Awake::SALVAGE);
        sim.tick = 1;
        sim.shop.cases.truncate(1);
        let h = sim.shop.cases[0];
        let p = sim.map.props[h].clone();
        let mut me = sim.actors[0].clone();
        me.pos = p.front(1.1);
        me.yaw = (p.pos - me.pos).yaw();
        sim.actors[0].pos = me.pos;
        sim.sweep(0);
        me.sweep = sim.actors[0].sweep;
        assert_eq!(me.sweep.source, Some(h));
        let mut real = Brain::default();
        sim.notice_lids(&mut real, &me);
        let target = real.lid(p.pos).unwrap();
        assert!(target.swept);

        sim.map.props[h].used = true;
        let hunter = &mut sim.actors[4];
        hunter.pos = p.pos;
        hunter.kind = p.kind;
        hunter.body = p.yaw;
        hunter.native = false;
        hunter.set = 1.0;
        hunter.calling = true;
        hunter.concentration = CONCENTRATE;
        sim.sweep(0);
        me.sweep = sim.actors[0].sweep;
        assert_eq!(me.sweep.source, Some(DISGUISED + 4));
        let mut copy = Brain::default();
        sim.notice_lids(&mut copy, &me);
        assert_eq!(real.lids, copy.lids);
        assert_eq!(sim.scan_chance(0, &real, target), sim.scan_chance(0, &copy, copy.lid(p.pos).unwrap()));

        // The reading fades. A miner facing away must go back to discover
        // that the lid itself is gone too.
        me.pos = p.front(1.6);
        me.yaw = (me.pos - p.pos).yaw();
        sim.actors[4].set = 0.0;
        sim.tick += (READING_TIME / DT).ceil() as u32 + 1;
        sim.notice_lids(&mut copy, &me);
        assert!(!copy.lid(p.pos).unwrap().swept);
        me.pos = p.front(1.1);
        me.yaw = (p.pos - me.pos).yaw();
        sim.notice_lids(&mut copy, &me);
        assert!(copy.lid(p.pos).is_none());
    }
}
