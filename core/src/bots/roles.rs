//! Who looks after what, and who a miner thinks is looking after the rest.
//!
//! Each role has a few places, and taking one is like taking a key off a hook: a miner who finds none
//! left knows that somebody has it, and is never told who. They guess from arrows on the plan, tools
//! beside names and the feed. Only work and loads in view or within three metres count towards a guess.
//! A person takes no key, but the crew watches them and fits in around them.
use super::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    /// Keeps the machines, the pipes and the rack going.
    Mender,
    /// Finds, cuts and carries what the lift asks for.
    Loader,
    /// Digs out roots, and goes to look where a hunter ought to be.
    Sweeper,
    /// Walks beside a load, and stands behind whoever has their head down.
    Minder,
}

pub const ROLES: [Role; 4] = [Role::Mender, Role::Loader, Role::Sweeper, Role::Minder];

/// What one miner has made of another.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Mate {
    /// How much each role has shown lately, on top of the tool they wear.
    shown: [f32; ROLES.len()],
    /// Where their arrow was a moment ago.
    was: Option<V2>,
}

impl Brain {
    pub(crate) fn forget_role(&mut self) {
        self.role = None;
        self.review = 0.0;
    }
}

impl Sim {
    /// How many can have a role at once, for a crew of this many. One or two do everything between them.
    pub fn places(&self, role: Role) -> usize {
        let n = self.crew();
        if n < ROLE_CREW { return 0; }
        match role {
            Role::Mender => 1 + (n > 4) as usize,
            Role::Loader => n / 2 + 1,
            Role::Sweeper | Role::Minder => 1,
        }
    }

    /// Take a place if there is one. This is all that anybody is told.
    fn free_place(&self, i: usize, role: Role) -> bool {
        self.actors.iter().enumerate()
            .filter(|(j, a)| *j != i && a.team == Team::Miner && a.alive && !a.escaped && a.brain.role == Some(role)).count() < self.places(role)
    }

    pub(super) fn mates(&self, i: usize) -> impl Iterator<Item = (usize, &Actor)> {
        self.actors.iter().enumerate().filter(move |(j, a)| *j != i && a.team == Team::Miner && a.alive && !a.escaped)
    }

    /// Which role somebody's work belongs to, if it can be told by looking at them.
    fn looks_like(&self, a: &Actor) -> Option<Role> {
        match a.job {
            Job::Repair(_) | Job::Rebuild(..) | Job::Assemble(_) | Job::Kit(_) | Job::Fit(_) | Job::Seal(_) => Some(Role::Mender),
            Job::Search(_) | Job::Mine(_) | Job::Seat(_) | Job::Deposit(_) => Some(Role::Loader),
            Job::Uproot(_) | Job::Scan(_) => Some(Role::Sweeper),
            _ if a.parts => Some(Role::Mender),
            _ if a.hauling() => Some(Role::Loader),
            _ => None,
        }
    }

    /// Track arrows on the plan and watch for work nearby.
    pub(super) fn watch_crew(&self, i: usize, b: &mut Brain, me: &Actor) {
        const STEP: f32 = CREW_LOOK as f32 * DT;
        let seen = |a: &Actor| a.pos.dist(me.pos) < 3.0 || self.in_view(me, a.pos);
        b.mates.resize(self.actors.len(), Mate::default());
        for (j, a) in self.mates(i) {
            let mate = &mut b.mates[j];
            let was = mate.was.unwrap_or(a.pos);
            mate.was = Some(was + (a.pos - was) * (STEP / ARROW_TRAIL));
            for s in &mut mate.shown { *s *= 1.0 - STEP / ROLE_FADES; }
            // Two arrows together tell us neither who is busy nor who is keeping watch.
            if !seen(a) { continue; }
            if let Some(role) = self.looks_like(a) {
                let s = &mut mate.shown[role as usize];
                *s = (*s + STEP * ROLE_SHOWS).min(ROLE_SURE);
            } else if a.free_miner() && self.mates(j).any(|(k, other)| {
                k != i && other.pos.dist(a.pos) < 5.0 && other.pos.dist(LIFT) > 12.0
                    && seen(other) && self.looks_like(other).is_some()
            }) {
                let s = &mut mate.shown[Role::Minder as usize];
                *s = (*s + STEP * ROLE_SHOWS * 0.5).min(ROLE_SURE);
            }
        }
    }

    /// The feed names whoever did it, on every screen in the crew.
    pub(crate) fn credit(&mut self, what: What, a: f32, b: f32) {
        let (who, role) = match what {
            What::Repaired | What::Rebuilt | What::KitMade | What::KitReturned | What::Collared | What::Sealed | What::CutOff => (a, Role::Mender),
            What::CoreFed | What::OreBanked if b > 0.0 => (a, Role::Loader),
            What::SporeHit => (a, Role::Sweeper),
            What::Freed if a != b => (b, Role::Minder),
            _ => return,
        };
        let who = who as usize;
        for (i, o) in self.actors.iter_mut().enumerate() {
            if o.team == Team::Miner && i != who && let Some(m) = o.brain.mates.get_mut(who) {
                let s = &mut m.shown[role as usize];
                *s = (*s + ROLE_NEWS).min(ROLE_SURE);
            }
        }
    }

    /// How likely this miner thinks it is that another has each role.
    pub fn guess(&self, b: &Brain, j: usize) -> [f32; ROLES.len()] {
        let a = &self.actors[j];
        let worn = match a.working() {
            Kit::Wrench => [2.0, 0.0, 0.0, 0.0],
            Kit::Crimper => [1.0, 0.0, 0.0, 0.6],
            Kit::Harness => [0.0, 1.2, 0.0, 0.0],
            Kit::Drill => [0.0, 0.6, 1.0, 0.0],
            Kit::None => [0.0, 0.3, 0.0, 0.0],
        };
        let shown = b.mates.get(j).map_or([0.0; ROLES.len()], |m| m.shown);
        let mut p = [0.0; ROLES.len()];
        for r in 0..ROLES.len() {
            // Nobody else has the only key if this one is holding it. A person never took one.
            let mine = b.role == Some(ROLES[r]) && self.places(ROLES[r]) == 1 && !a.human;
            // It was gone when they reached for it, so somebody has it.
            let gone = b.gone[r].is_some_and(|t| self.time - t < ROLE_TERM);
            p[r] = if mine { 0.0 } else { (worn[r] + shown[r] + if gone { ROLE_GONE } else { 0.0 }).exp() };
        }
        let all: f32 = p.iter().sum();
        p.map(|q| q / all)
    }

    /// How many of the others this miner thinks have a role between them.
    pub(super) fn covered(&self, i: usize, b: &Brain, role: Role) -> f32 {
        self.mates(i).map(|(j, _)| self.guess(b, j)[role as usize]).sum()
    }

    /// Whether to leave a kind of work to somebody else. An empty hook says that somebody has it. A person takes no
    /// key, so whether one of them has it is a guess.
    pub(super) fn leave_to(&self, i: usize, b: &Brain, role: Role) -> bool {
        b.role.is_some_and(|r| r != role) && (!self.free_place(i, role) || self.covered(i, b, role) > ROLE_TRUST)
    }

    /// How much there is for a role to do, from nothing to about one. All of it is public, except the
    /// hunters, who are only ever where this miner thinks they are.
    fn call_for(&self, i: usize, b: &Brain, role: Role) -> f32 {
        let going = self.lift == Lift::Waiting;
        match role {
            Role::Mender => {
                let worst = (0..self.map.stations.len()).map(|s| self.missed(s)).fold(0.0, f32::max);
                if going { 0.35 + worst / 130.0 } else { 0.0 }
            }
            Role::Loader => if going && (self.cells_short() > 0 || self.to_haul(i) > 0) { 1.0 } else { 0.1 },
            Role::Sweeper => {
                let roots: f32 = self.gas.spores.iter().filter(|s| s.seen).map(|s| s.stage as f32).sum();
                (0.25 + 0.12 * roots + 0.2 * b.about(self.time).count() as f32).min(1.1)
            }
            Role::Minder => {
                let loads = self.mates(i).any(|(_, a)| a.hauling() && self.map.sector_at(a.pos) != BASE);
                let dark = (0..SECTORS).filter(|&s| !self.lamps_fed(s)).count() as f32 / SECTORS as f32;
                0.3 + if loads { 0.25 } else { 0.0 } + 0.35 * dark
            }
        }
    }

    /// Reconsider the work at intervals and whenever the size of the crew changes.
    pub(super) fn take_role(&mut self, i: usize, b: &mut Brain, me: &Actor) {
        let crew = self.crew();
        if crew < ROLE_CREW { return b.forget_role(); }
        if self.time < b.review && b.crew == crew { return; }
        b.crew = crew;
        b.review = self.time + ROLE_TERM * self.rng.range(0.7, 1.3);
        let mut wants: Vec<(f32, Role)> = ROLES.iter().map(|&role| {
            let places = self.places(role) as f32;
            let open = clamp(1.0 - self.covered(i, b, role) / places, 0.1, 1.0);
            let tool = match (role, me.working()) {
                (Role::Mender, Kit::Wrench) | (Role::Loader, Kit::Harness) | (Role::Sweeper, Kit::Drill) => 0.3,
                (Role::Mender, Kit::Crimper) | (Role::Loader, Kit::Drill) => 0.1,
                _ => 0.0,
            };
            let temper = match role {
                Role::Mender | Role::Loader => 0.0,
                Role::Sweeper => 0.25 * (0.5 - b.caution),
                Role::Minder => 0.25 * (b.caution - 0.5),
            };
            let kept = if b.role == Some(role) { ROLE_KEPT } else { 0.0 };
            (self.call_for(i, b, role) * open + tool + temper + kept + self.rng.range(0.0, 0.15), role)
        }).collect();
        wants.sort_by(|a, b| b.0.total_cmp(&a.0));
        for (_, role) in wants {
            if self.free_place(i, role) {
                (b.role, b.gone[role as usize]) = (Some(role), None);
                return;
            }
            b.gone[role as usize] = Some(self.time);
        }
        b.role = None;
    }

    /// Whether another is on the way to a place, judging by their arrow. From 0 to 1.
    fn closing(&self, b: &Brain, j: usize, at: V2) -> f32 {
        let a = &self.actors[j];
        let Some(was) = b.mates.get(j).and_then(|m| m.was) else { return 0.0 };
        let moved = a.pos.dist(was);
        if moved < 0.8 { return 0.0; }
        clamp((self.map.walk(was, at) - self.map.walk(a.pos, at)) / moved, 0.0, 1.0)
    }

    /// Whether another is walking up to a place, or there already.
    pub(super) fn nearing(&self, b: &Brain, j: usize, at: V2) -> bool {
        self.actors[j].pos.dist(at) < 2.5 || self.closing(b, j, at) > 0.6
    }

    /// Where another will be shortly if they keep on.
    pub(super) fn heading(&self, b: &Brain, j: usize) -> V2 {
        let a = &self.actors[j];
        let was = b.mates.get(j).and_then(|m| m.was).unwrap_or(a.pos);
        let (way, on) = ((a.pos - was).norm(), a.pos.dist(was) * 3.0);
        a.pos + way * on.min(self.map.cast(a.pos, way, on))
    }

    /// Anybody who has played a few shifts looks for cells in the back rooms, and for a tool that never came back
    /// at the far end, where somebody was digging.
    pub(super) fn hope(&self, i: usize, at: V2) -> f32 {
        let deep = match self.map.rung(at) {
            3 => self.to_find() > 0 || self.actors[i].working() == Kit::None && [Loot::Harness, Loot::Drill].iter().any(|&t| self.hidden_away(t) > 0),
            rung => rung >= 2 && self.to_find() > 0,
        };
        if deep { DEEPER } else { 0.0 }
    }

    /// Everything this miner knows of that wants doing, and what it is worth to the crew.
    fn chores(&self, i: usize, b: &Brain) -> Vec<(Goal, V2, f32)> {
        let mut all = vec![];
        if self.lift != Lift::Waiting { return all; }
        if self.cells_short() > 0 { all.extend(self.cores.iter().map(|&c| (Goal::Take(c), c, 62.0))); }
        // Whether a lid is worth lifting is the same for every one in a region.
        let worth: [[bool; 2]; SECTORS] = std::array::from_fn(|s| [false, true].map(|cradle| self.wanted_in(s, cradle)));
        all.extend(b.lids.iter().filter(|l| !l.socket() && worth[self.map.sector_at(l.at)][l.cradle() as usize]).map(|l| (Goal::Search(l.at), l.at, if l.cradle() { 64.0 } else { 42.0 + self.hope(i, l.at) })));
        if self.to_haul(i) > 0 {
            all.extend(self.heaps.iter().map(|&(p, n)| (Goal::Take(p), p, HEAP_WORTH + 2.0 * n as f32)));
            if self.to_haul(i) > self.lying() {
                all.extend(self.map.veins.iter().enumerate().filter(|(_, v)| v.yields(false) > 0).map(|(k, v)| (Goal::Mine(k), v.pos, 45.0)));
            }
        }
        all.extend(self.gas.spores.iter().filter(|s| s.stage > 0 && s.seen).map(|s| (Goal::Uproot(s.id), s.gas.pos, 50.0)));
        all.extend((0..self.map.stations.len()).filter(|&s| self.missed(s) > 0.0)
            .map(|s| (Goal::Visit(s), self.map.stations[s].pos, self.missed(s) - 15.0)));
        all
    }

    /// Put yourself in their place. Share the work out over the whole crew, this miner included, by who is nearest, whose
    /// sort of thing it is and which way they are walking. Everybody does this sum from nearly the same facts, so they
    /// mostly come to the same answer without a word. Where they know different things, they get in each other's way.
    pub(super) fn share_out(&self, i: usize, b: &Brain) -> Vec<Option<Goal>> {
        let mut plan = vec![None; self.actors.len()];
        let hands: Vec<(usize, [f32; ROLES.len()])> = self.actors.iter().enumerate()
            .filter(|(_, a)| a.free_miner() && !a.laden())
            .map(|(j, _)| (j, if j != i { self.guess(b, j) } else { ROLES.map(|r| if b.role.is_none_or(|own| own == r) { 1.0 } else { 0.0 }) })).collect();
        let mut pairs = vec![];
        for (goal, at, worth) in self.chores(i, b) {
            let sort = self.role_for(goal);
            for (j, guess) in &hands {
                let a = &self.actors[*j];
                if matches!(goal, Goal::Uproot(_)) && !a.has(Kit::Drill) { continue; }
                let on = if a.pos.dist(at) < 2.5 { AT_IT } else if *j == i { if b.goal == goal { HEADED } else { 0.0 } } else { HEADED * self.closing(b, *j, at) };
                let fits = sort.map_or(0.5, |r| guess[r as usize]);
                pairs.push((worth + THEIR_SORT * fits + on - self.map.walk(a.pos, at), *j, goal));
            }
        }
        pairs.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut gone: Vec<Goal> = vec![];
        for (_, j, goal) in pairs {
            if plan[j].is_none() && !gone.contains(&goal) {
                plan[j] = Some(goal);
                gone.push(goal);
            }
        }
        plan
    }

    /// Whether somebody else looks likely to see to this: it falls to them, or they are nearly there.
    pub(super) fn theirs(&self, i: usize, b: &Brain, goal: Goal) -> bool {
        let me = &self.actors[i];
        if let Goal::Follow(k) = goal {
            return self.mates(i).any(|(j, a)| j != k && a.free_miner() && !a.laden() && a.pos.dist(self.actors[k].pos) < 6.0);
        }
        // There is room for everybody at these.
        if matches!(goal, Goal::Visit(s) if matches!(self.map.stations[s].what, Station::Lift | Station::Cart | Station::Resupply)) { return false; }
        // The pegs hang side by side. Watch for a hand on one or a miner stopping to look at it.
        if let Goal::Visit(s) = goal && self.map.stations[s].bay().is_some() {
            return self.mates(i).any(|(_, a)| a.job == Job::Equip(s) || a.focus == Focus::Station(s) && a.vel.len() < 0.5);
        }
        if b.plan.iter().enumerate().any(|(j, g)| j != i && *g == Some(goal)) { return true; }
        let Some(at) = self.place(goal) else { return false };
        self.mates(i).filter(|(_, a)| a.free_miner()).any(|(j, a)| {
            let d = a.pos.dist(at);
            d < me.pos.dist(at) && (d < 2.0 || d < 8.0 && self.closing(b, j, at) > 0.7)
        })
    }

    /// Whose sort of work this is.
    pub fn role_for(&self, goal: Goal) -> Option<Role> {
        Some(match goal {
            Goal::Visit(s) => match self.map.stations[s].what {
                Station::Lift | Station::Cart => Role::Loader,
                Station::Resupply | Station::Harness | Station::Drill => return None,
                _ => Role::Mender,
            },
            Goal::Survey(_) | Goal::Search(_) | Goal::Mine(_) | Goal::Take(_) | Goal::Reach(_) => Role::Loader,
            Goal::Uproot(_) | Goal::Flush(_) => Role::Sweeper,
            Goal::Follow(_) => Role::Minder,
            _ => return None,
        })
    }

    /// How much more a miner wants to do their own sort of work than somebody else's.
    pub(super) fn own_work(&self, b: &Brain, goal: Goal) -> f32 {
        match (b.role, self.role_for(goal)) {
            (Some(mine), Some(r)) if mine == r => ROLE_PULL,
            _ => 0.0,
        }
    }

    /// Who a minder might stand by, and how much they look as if they need it.
    pub(super) fn charges_of(&self, i: usize, b: &Brain, me: &Actor) -> Vec<(f32, usize)> {
        if b.role != Some(Role::Minder) || me.charges == 0 || me.laden() { return vec![]; }
        self.mates(i).filter(|(_, a)| a.free_miner() && self.map.sector_at(a.pos) != BASE).map(|(j, a)| {
            let risk = a.hauling() as i32 as f32 + if !self.lamps_fed(self.map.sector_at(a.pos)) { 1.0 } else { 0.0 } + b.odds(a.pos, self.time, self.hive());
            (MIND + MIND_RISK * risk, j)
        }).collect()
    }

    /// Where this miner thinks there is a hunter worth going to look for.
    pub(super) fn quarry(&self, b: &Brain, me: &Actor) -> Option<(f32, V2)> {
        if b.role != Some(Role::Sweeper) || me.charges < 2 || me.laden() || me.fuel < self.tune().scan_fuel * 2.0 + 10.0 { return None; }
        b.lairs(self.time).filter(|&(_, at)| !b.shuns(at, 3.0) && self.map.walk(me.pos, at) < FLUSH_FAR)
            .map(|(sure, at)| (FLUSH * sure, at)).max_by(|a, b| a.0.total_cmp(&b.0))
    }

    /// Go over what stands where a hunter ought to be. Nothing else in the mine tells furniture from hunters.
    pub(super) fn flush(&self, i: usize, b: &mut Brain, at: V2, input: &mut Input, me: &Actor) {
        if matches!(me.job, Job::Scan(_)) {
            input.buttons |= btn::ALT;
            return;
        }
        let mut near: Option<(f32, V2, f32)> = None;
        let mut look = |h: usize, p: &Prop| {
            let d = p.pos.dist(at);
            let known = self.cleared.iter().any(|c| c.0 == h && c.2 == i);
            if d < FLUSH_ROOM && p.copyable() && !known && me.pos.dist(p.pos) < SCAN_RANGE && self.map.sees(me.pos, p.pos + (me.pos - p.pos).norm() * 0.45)
                && near.is_none_or(|n| d < n.0) {
                near = Some((d, p.pos, KINDS[p.kind as usize].h * 0.6));
            }
        };
        self.map.near(at, FLUSH_ROOM, |h, p| look(h, p));
        for (m, a) in self.actors.iter().enumerate().filter(|(_, a)| a.hidden() && a.tag <= 0.0) { look(DISGUISED + m, &a.disguise()); }
        match near {
            Some((_, p, y)) if me.fuel > self.tune().scan_fuel + 5.0 => {
                self.look(i, input, p, y, 7.0);
                if me.job == Job::None && self.suspect(i).and_then(|h| self.prop(h)).is_some_and(|q| q.pos == p) {
                    input.buttons |= btn::ALT;
                } else {
                    b.stuck += DT;
                }
            }
            _ => {
                b.avoid.push((at, self.time + ROLE_TERM));
                b.until = self.time;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Four miners, well apart, who have not looked at each other yet.
    fn crew() -> Sim {
        let mut sim = Sim::new(42, 4, 3);
        for (k, s) in [PROCESSING, REFINERY, MAINTENANCE, QUARTERS].into_iter().enumerate() {
            sim.actors[k].pos = sim.map.mouths[s];
            sim.actors[k].kit = Kit::None;
        }
        sim
    }

    fn look(sim: &Sim, i: usize, b: &mut Brain, seconds: f32) {
        for _ in 0..(seconds / (CREW_LOOK as f32 * DT)) as usize { sim.watch_crew(i, b, &sim.actors[i]); }
    }

    #[test]
    fn a_role_has_so_many_places_and_whoever_finds_none_is_not_told_who_has_them() {
        let mut sim = crew();
        sim.actors[2].brain.role = Some(Role::Mender);
        assert!(!sim.free_place(0, Role::Mender) && sim.free_place(0, Role::Minder));
        // The mender dies, and the key is back on its hook.
        sim.actors[2].alive = false;
        assert!(sim.free_place(0, Role::Mender));
        sim.actors[2].alive = true;

        // It makes no odds to anybody's guess which of the three it is.
        let mut b = Brain { role: Some(Role::Loader), ..Brain::default() };
        b.gone[Role::Mender as usize] = Some(sim.time);
        let before: Vec<_> = (1..4).map(|j| sim.guess(&b, j)).collect();
        (sim.actors[2].brain.role, sim.actors[3].brain.role) = (None, Some(Role::Mender));
        sim.actors[1].brain.goal = Goal::Visit(sim.map.station(Station::KitBench));
        assert_eq!(before, (1..4).map(|j| sim.guess(&b, j)).collect::<Vec<_>>());
        assert!(before.windows(2).all(|w| w[0] == w[1]) && sim.leave_to(0, &b, Role::Mender));
    }

    #[test]
    fn taking_over_the_only_mender_returns_the_key() {
        let mut sim = crew();
        sim.actors[0].brain.role = Some(Role::Mender);
        assert!(!sim.free_place(1, Role::Mender));
        assert_eq!(sim.join(Team::Miner), Some(0));
        assert!(sim.free_place(1, Role::Mender));
        assert_eq!(sim.actors[0].brain.role, None);
    }

    #[test]
    fn what_somebody_does_gives_their_role_away_to_whoever_sees_it() {
        let mut sim = crew();
        let bench = sim.map.station(Station::KitBench);
        sim.actors[1].job = Job::Assemble(bench);
        let mender = |sim: &Sim, b: &Brain| sim.guess(b, 1)[Role::Mender as usize];
        let (mut near, mut far) = (Brain::default(), Brain::default());
        // One stands beside them, and the other is a region away.
        sim.actors[0].pos = sim.actors[1].pos + v2(1.0, 0.0);
        look(&sim, 0, &mut near, 5.0);
        look(&sim, 2, &mut far, 5.0);
        assert!(mender(&sim, &near) > 0.6 && mender(&sim, &far) < 0.3);
        // A wrench shows beside the name from anywhere.
        sim.actors[1].kit = Kit::Wrench;
        assert!(mender(&sim, &far) > 0.6);
    }

    #[test]
    fn a_minder_guess_needs_both_mates_in_sight_or_nearby() {
        let mut sim = crew();
        let vein = &sim.map.veins[0];
        let work = vein.pos - V2::facing(vein.yaw) * 1.3;
        sim.actors[1].pos = work;
        sim.actors[2].pos = work + v2(1.5, 0.0);
        for (at, yaw, both) in [
            (LIFT, 0.0, false),                       // Just the arrows on the plan.
            (work + v2(0.0, 2.8), PI, false),         // Only the worker is close.
            (work + v2(1.5, 2.8), PI, false),         // Only the other miner is close.
            (work + v2(0.75, 2.0), PI, true),         // Both close, behind us.
            (work + v2(0.0, 3.6), PI, false),         // Beyond three metres.
            (work + v2(0.0, 3.6), 0.0, true),         // Turn to face them.
        ] {
            sim.actors[0].pos = at;
            sim.actors[0].yaw = yaw;
            let mut minder = |job, cells| {
                sim.actors[1].job = job;
                sim.actors[1].cells = cells;
                let mut b = Brain::default();
                look(&sim, 0, &mut b, 5.0);
                sim.guess(&b, 2)[Role::Minder as usize]
            };
            let idle = minder(Job::None, 0);
            for guess in [minder(Job::Mine(0), 0), minder(Job::None, 1)] {
                if both { assert!(guess > idle, "watching from {at:?}"); }
                else { assert_eq!(guess, idle, "watching from {at:?}"); }
            }
        }
    }

    #[test]
    fn the_feed_tells_everybody_who_did_it() {
        let mut sim = crew();
        for i in 0..4 {
            let mut b = std::mem::take(&mut sim.actors[i].brain);
            look(&sim, i, &mut b, 1.0);
            sim.actors[i].brain = b;
        }
        let guess = |sim: &Sim| sim.guess(&sim.actors[3].brain, 1)[Role::Sweeper as usize];
        let before = guess(&sim);
        sim.emit(What::SporeHit, To::All, 1.0, 1.0, LIFT);
        assert!(guess(&sim) > before + 0.1);
    }

    #[test]
    fn a_person_takes_no_key_but_the_crew_makes_room_for_what_they_do() {
        let mut sim = crew();
        (sim.actors[1].human, sim.actors[1].kit) = (true, Kit::Wrench);
        sim.actors[1].job = Job::Repair(sim.map.station(Station::KitBench));
        sim.actors[0].pos = sim.actors[1].pos + v2(1.0, 0.0);
        let mut b = Brain { role: Some(Role::Loader), ..Brain::default() };
        look(&sim, 0, &mut b, 6.0);
        assert!(sim.free_place(0, Role::Mender), "nobody has the key");
        assert!(sim.leave_to(0, &b, Role::Mender), "but somebody is at it");
    }

    #[test]
    fn two_who_never_speak_do_not_go_for_the_same_thing() {
        let mut sim = crew();
        sim.time = 60.0;
        for i in 0..4 { sim.actors[i].brain.role = Some(Role::Loader); }
        sim.actors.truncate(2);
        // A cell at each of their feet.
        sim.cores = vec![sim.actors[0].pos + v2(1.0, 0.0), sim.actors[1].pos + v2(1.0, 0.0)];
        let cores = sim.cores.clone();
        for i in 0..2 {
            let mut b = Brain { role: Some(Role::Loader), ..Brain::default() };
            b.plan = sim.share_out(i, &b);
            assert_eq!(b.plan[..2], [Some(Goal::Take(cores[0])), Some(Goal::Take(cores[1]))]);
            assert!(sim.theirs(i, &b, Goal::Take(cores[1 - i])) && !sim.theirs(i, &b, Goal::Take(cores[i])));
        }
    }
}
