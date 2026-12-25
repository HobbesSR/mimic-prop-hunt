//! Who mends what, where the next cell goes and where to fill a can. Everything here is something
//! the whole crew is told: what is broken, what is on the rack and which regions are lit.
use super::*;

impl Sim {
    /// A job the lift is waiting on has stopped with a cell in it.
    pub(super) fn stalled(&self) -> bool {
        self.lift == Lift::Waiting && (1..SECTORS).any(|s| {
            self.needed[s] && !self.ran[s] && self.map.machine(s).is_some_and(|m| self.works[m].broken)
        })
    }

    /// Regions with a job to do and no cell to do it with.
    fn starved(&self, s: usize) -> bool {
        self.needed[s] && !self.ran[s] && self.dark[s]
    }

    /// Whether a cell in hand belongs here, and not back where it has just come from.
    pub(super) fn takes_cell(&self, s: usize) -> bool {
        self.starved(s) || self.lift_cores >= LIFT_CORES
    }

    /// Sprays it would take to fill every can.
    fn thirst(&self) -> f32 {
        self.actors.iter().filter(|a| a.free_miner()).map(|a| (self.tune().charges - a.charges).max(0)).sum::<i32>() as f32
    }

    /// Whether a region can give up its cell. The pump keeps its own until the lift wants nothing
    /// else and there is enough in the tank to fill every can, or until the grid is nearly gone.
    pub(super) fn spare(&self, s: usize) -> bool {
        if s == BASE || self.dark[s] || self.needed[s] && !self.ran[s] {
            return false;
        }
        let carried = self.actors.iter().filter(|a| a.free_miner() && a.core).count() as i32;
        s != EXCAVATION || self.clock < ACT3_AT || self.lift_cores + carried >= LIFT_CORES - 1 && self.stock() >= self.thirst()
    }

    /// Cells still to be found, over and above the ones already in somebody's hands.
    pub(super) fn cells_short(&self) -> i32 {
        let starved = (1..SECTORS).filter(|&s| self.starved(s)).count() as i32;
        let carried = self.actors.iter().filter(|a| a.alive && !a.escaped && a.core).count() as i32;
        starved + LIFT_CORES - self.lift_cores - carried
    }

    /// Where to take the cell in this miner's hands. A job comes before the lift, or there would
    /// be nothing left to do it with.
    pub(super) fn deliver(&self, i: usize, b: &mut Brain) -> Goal {
        let me = &self.actors[i];
        let bound = |s: usize| self.actors.iter().enumerate().any(|(j, a)| {
            j != i && a.free_miner() && a.core && self.map.sector_at(self.errand(a)) == s
        });
        let job = (1..SECTORS).filter(|&s| self.starved(s) && !bound(s))
            .min_by(|&s, &t| self.map.walk(me.pos, self.map.mouths[s]).total_cmp(&self.map.walk(me.pos, self.map.mouths[t])));
        let region = match job {
            Some(s) => s,
            None if self.lift_cores < LIFT_CORES => return Goal::Visit(self.map.station(Station::Lift)),
            // One too many. Light the way for somebody.
            None => match (1..SECTORS).filter(|&s| self.dark[s]).min_by(|&s, &t| me.pos.dist(self.map.mouths[s]).total_cmp(&me.pos.dist(self.map.mouths[t]))) {
                Some(s) => s,
                None => return Goal::Drop,
            },
        };
        let socket = b.lids.iter().filter(|l| l.socket() && self.map.sector_at(l.at) == region && !b.shuns(l.at, 1.0))
            .min_by(|l, m| me.pos.dist(l.at).total_cmp(&me.pos.dist(m.at)));
        if let Some(lid) = socket {
            return Goal::Search(lid.at);
        }
        // Not seen it yet. It stands by the machine, which is on everybody's map.
        Goal::Reach(self.map.machine(region).unwrap())
    }

    fn worn(&self, but: usize, kit: Kit) -> bool {
        self.actors.iter().enumerate().any(|(j, a)| j != but && a.team == Team::Miner && a.alive && !a.escaped && a.kit == kit)
    }

    /// How much the crew wants a broken fixture back. Zero leaves it.
    fn missed(&self, s: usize) -> f32 {
        let at = &self.map.stations[s];
        if !self.works[s].broken || self.lift != Lift::Waiting {
            return 0.0;
        }
        match at.what {
            Station::KitBench => 96.0,
            Station::Bench => if self.shop.broken.is_empty() { 58.0 } else { 80.0 },
            Station::Machine if self.needed[at.sector] && !self.ran[at.sector] => 94.0,
            // Light to work by.
            Station::Machine => if self.dark[at.sector] || self.spare(at.sector) { 0.0 } else if at.sector == EXCAVATION { 88.0 } else { 62.0 },
            // Nothing passes a broken pipe. With a full tank it can wait for something worse.
            Station::Valve if self.running(EXCAVATION) => if self.stock() < self.thirst() + 4.0 { 86.0 } else { 66.0 },
            Station::Strings if self.running(at.sector) => 56.0,
            _ => 0.0,
        }
    }

    /// What the miner with the wrench or the crimper owes everyone else, ahead of any other work.
    pub(super) fn duty(&self, i: usize, b: &Brain, me: &Actor) -> Option<Goal> {
        let taken = |g: Goal| self.actors.iter().enumerate().any(|(j, a)| j != i && a.free_miner() && a.brain.goal == g);
        let bench = self.map.station(Station::KitBench);
        let works = !self.works[bench].broken && !self.dark[BASE];
        let worst = (0..self.map.stations.len())
            .filter(|&s| self.missed(s) > 0.0 && !b.shuns(self.map.stations[s].pos, 2.0) && !taken(Goal::Visit(s)))
            .map(|s| (self.missed(s) - 0.35 * self.map.walk(me.pos, self.map.stations[s].pos), s));
        let bare = |s: usize| matches!(self.map.stations[s].what, Station::Bench | Station::KitBench);
        let pick = |kits: bool| worst.clone().filter(|&(_, s)| bare(s) != kits).max_by(|a, b| a.0.total_cmp(&b.0));
        let peg = |what: Station| self.map.station(what);
        let swap = |kit: Kit, what: Station| (self.shop.available(kit) > 0 && !self.dark[BASE] && !taken(Goal::Visit(peg(what)))).then(|| Goal::Visit(peg(what)));

        if me.parts {
            let Some((_, s)) = pick(true).filter(|_| me.kit == Kit::Wrench) else {
                // Somebody else got there first.
                return Some(if works && self.shop.kits < KIT_RACK && me.pos.dist(LIFT) < 20.0 { Goal::Visit(bench) } else { Goal::Drop });
            };
            return Some(Goal::Visit(s));
        }
        let (kits, hands) = (pick(true), pick(false));
        match me.kit {
            Kit::Wrench => {
                if let Some((_, s)) = hands { return Some(Goal::Visit(s)); }
                kits?;
                let loose = self.parts.iter().copied().filter(|&p| !taken(Goal::Take(p)) && !b.shuns(p, 1.0))
                    .min_by(|p, q| self.map.walk(me.pos, *p).total_cmp(&self.map.walk(me.pos, *q)));
                let rack = (works && self.shop.kits > 0).then(|| self.map.stations[bench].pos);
                match (loose, rack) {
                    (Some(p), Some(q)) if self.map.walk(me.pos, p) < self.map.walk(me.pos, q) => Some(Goal::Take(p)),
                    (_, Some(_)) => Some(Goal::Visit(bench)),
                    (Some(p), None) => Some(Goal::Take(p)),
                    // Nobody left to make one, so change places with them.
                    (None, None) if works && !self.worn(i, Kit::Crimper) => swap(Kit::Crimper, Station::Crimper),
                    _ => None,
                }
            }
            Kit::Crimper => {
                let far = self.map.walk(me.pos, self.map.stations[bench].pos);
                let low = self.shop.kits < KIT_RACK && (far < 24.0 || self.shop.kits == 0 && (kits.is_some() || far < 45.0));
                if works && low && !taken(Goal::Visit(bench)) { return Some(Goal::Visit(bench)); }
                if (hands.is_some() || kits.is_some() && self.shop.kits > 0) && !self.worn(i, Kit::Wrench) {
                    return swap(Kit::Wrench, Station::Wrench);
                }
                None
            }
            _ => {
                let near = me.pos.dist(LIFT) < 24.0;
                if (hands.is_some() || kits.is_some()) && (near || self.stalled()) && !self.worn(i, Kit::Wrench) {
                    return swap(Kit::Wrench, Station::Wrench);
                }
                if self.shop.kits == 0 && (near || kits.is_some()) && works && !self.worn(i, Kit::Crimper) {
                    return swap(Kit::Crimper, Station::Crimper);
                }
                None
            }
        }
    }

    /// Take a tool on the way out: somebody to mend, somebody to make the kits, then whatever
    /// helps with the job in hand. Leave the last copy for a human crewmate.
    pub(super) fn outfit(&self, i: usize, me: &Actor, b: &Brain, digging: bool) -> Option<Goal> {
        if self.dark[BASE] { return None; }
        let busy = |s| self.actors.iter().any(|a| a.free_miner() && a.brain.goal == Goal::Visit(s));
        let useful = |s: usize| !b.shuns(self.map.stations[s].pos, 2.0) && !busy(s);
        let vise = self.map.station(Station::Bench);
        if !self.works[vise].broken && !self.shop.broken.is_empty() && useful(vise) {
            return Some(Goal::Visit(vise));
        }
        let reserve = self.actors.iter().any(|a| a.alive && a.human && a.team == Team::Miner) as u8;
        let mut choices = vec![];
        if me.kit == Kit::None {
            if !self.worn(i, Kit::Wrench) { choices.push(Station::Wrench); }
            if !self.worn(i, Kit::Crimper) { choices.push(Station::Crimper); }
            choices.push(if digging { Station::Drill } else { Station::Harness });
            choices.push(Station::Harness);
        } else if me.kit == Kit::Drill && !digging {
            choices.push(Station::Harness);
        }
        choices.into_iter().filter(|w| self.shop.available(w.kit()) > reserve)
            .map(|w| self.map.station(w)).find(|&s| useful(s)).map(Goal::Visit)
    }

    /// The nearest place with a spray to give, and how far it is on foot.
    pub(super) fn nearest_spray(&self, me: &Actor) -> Option<(f32, usize)> {
        let cabinet = self.map.station(Station::Resupply);
        self.gas.pipes.iter().enumerate()
            .filter(|(s, p)| p.tap >= 1.0 && if *s == BASE { !self.dark[BASE] } else { !self.works[p.station].broken })
            .map(|(s, p)| if s == BASE { cabinet } else { p.station })
            .map(|s| (self.map.walk(me.pos, self.map.stations[s].pos), s))
            .min_by(|a, b| a.0.total_cmp(&b.0))
    }

    /// Stand by a machine that the lift is waiting on, back to the wall, watching the room.
    pub(super) fn guard(&mut self, i: usize, b: &mut Brain, s: usize, input: &mut Input, me: &Actor) {
        let at = &self.map.stations[s];
        let front = at.pos + V2::facing(at.yaw) * 1.6;
        let post = self.nav.nearest(front);
        if let Some(dir) = self.route(i, b, post, 1.2) {
            input.yaw = turn(me.yaw, dir.yaw(), 6.0);
            Self::walk(input, dir);
        } else {
            // A cell in hand needs its socket, and that can be on either side.
            let rate = if me.core { 2.4 } else { 0.6 };
            if me.core {
                input.yaw = turn(me.yaw, me.yaw + 1.0, rate);
                b.stuck += DT * 0.4;
                return;
            }
            let yaw = me.yaw + (self.time * 0.6 + i as f32).sin() * 0.9;
            input.yaw = turn(me.yaw, yaw, 1.6);
        }
    }
}
