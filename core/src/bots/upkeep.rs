//! Who mends what, where the next cell goes and where to fill a can. Everything here is something
//! the whole crew is told: what is broken, what is on the rack and which regions are lit.
use super::*;
use crate::workshop::TOOLS;

impl Sim {
    /// Could a shut lid in this region still be hiding a cell?
    fn lids_left(&self, s: usize) -> bool {
        self.map.props.iter().any(|p| p.can_be_case() && self.map.sector_at(p.pos) == s)
    }

    /// Whether anybody still has a reason to work in a region, and so a use for its lamps.
    pub(super) fn work_left(&self, s: usize) -> bool {
        self.to_find() > 0 && self.lids_left(s)
            || self.ore < self.quota && self.map.veins.iter().any(|v| v.left > 0 && self.map.sector_at(v.pos) == s)
    }

    /// Whether a cell would do more good in this region's cradle than by the lift, for now.
    fn dim(&self, s: usize) -> bool {
        s != BASE && self.dark[s] && !self.cradle_broken(s) && !self.blackout() && self.clock > ACT2_AT && self.work_left(s)
    }

    /// Whether a cell in hand belongs here, and not back where it has just come from.
    pub(super) fn takes_cell(&self, s: usize) -> bool {
        let full = self.cells_in() >= self.cells_wanted();
        if s == BASE { !full } else { self.dim(s) || full && self.dark[s] && !self.cradle_broken(s) }
    }

    pub(super) fn crew(&self) -> usize {
        self.actors.iter().filter(|a| a.team == Team::Miner && a.alive).count()
    }

    /// Can we fill the crew's cans and still leave something for the next trip?
    fn short_of_spray(&self) -> bool {
        let thirst: i32 = self.actors.iter().filter(|a| a.free_miner())
            .map(|a| (self.tune().charges - a.charges).max(0)).sum();
        self.stock() < thirst as f32 + SPRAY_RESERVE
    }

    /// Whether a region can give up its cell: nobody has any more to do by its light, it gives none, or time is short.
    pub(super) fn spare(&self, s: usize) -> bool {
        s != BASE && !self.dark[s] && !self.shorted[s] && (!self.work_left(s) || !self.lamps_fed(s) || self.late())
    }

    /// Cells the lift is short of, over and above the ones already in somebody's hands.
    pub(super) fn cells_short(&self) -> i32 {
        let carried = self.actors.iter().filter(|a| a.alive && !a.escaped).map(|a| a.cells).sum::<i32>();
        self.cells_wanted() - self.cells_in() - carried
    }

    /// Where to take the cell in this miner's hands: the cradle in this room if there is work to do
    /// by its light, and otherwise the wall by the lift.
    pub(super) fn deliver(&self, i: usize, b: &mut Brain) -> Goal {
        let me = &self.actors[i];
        let taken = |at: V2| self.mates(i).any(|(_, a)| a.free_miner() && a.cells > 0 && a.pos.dist(at) < 3.0f32.min(me.pos.dist(at)));
        let here = self.map.sector_at(me.pos);
        let region = if self.dim(here) {
            here
        } else if self.takes_cell(BASE) {
            let empty = |own: bool| self.map.sockets.iter().map(|&h| &self.map.props[h]).filter(|p| p.used && (own || !taken(p.pos)))
                .min_by(|p, q| me.pos.dist(p.pos).total_cmp(&me.pos.dist(q.pos)));
            let Some(socket) = empty(false).or_else(|| empty(true)) else { return Goal::Drop };
            // Everybody knows where those are.
            if b.lid(socket.pos).is_none() { b.lids.push(Lid::known(socket)); }
            return Goal::Search(socket.pos);
        } else {
            // One too many. Light the way for somebody.
            match (1..SECTORS).filter(|&s| self.dark[s] && !self.cradle_broken(s)).min_by(|&s, &t| me.pos.dist(self.map.mouths[s]).total_cmp(&me.pos.dist(self.map.mouths[t]))) {
                Some(s) => s,
                None => return Goal::Drop,
            }
        };
        let socket = b.lids.iter().filter(|l| l.socket() && self.map.sector_at(l.at) == region && !b.shuns(l.at, 1.0))
            .min_by(|l, m| me.pos.dist(l.at).total_cmp(&me.pos.dist(m.at)));
        if let Some(lid) = socket {
            return Goal::Search(lid.at);
        }
        // Not seen it yet. It stands by the machine, which is on everybody's map.
        Goal::Reach(self.map.machine(region).unwrap())
    }

    /// Only leave a load on a long walk home with a free pair of hands in the room.
    pub(super) fn leave_it(&self, i: usize, b: &Brain) -> bool {
        let me = &self.actors[i];
        if !me.burdened() || self.late() || b.offered.is_some() || b.shuns(me.pos, 4.0) { return false; }
        self.mates(i).any(|(_, a)| {
            !a.human && a.free() && a.harnessed() && a.cell_room() && a.job == Job::None
                && a.pos.dist(me.pos) < HANDOFF && self.map.sees(a.pos, me.pos)
        }) && self.map.walk(me.pos, LIFT) > LEAVE_FAR
    }

    /// Loose loads the lift and cart still need, allowing for those already on their way.
    fn loose_loads(&self, i: usize) -> impl Iterator<Item = V2> + '_ {
        let short = self.cells_short() > 0;
        let more = self.to_haul(i) > self.actors[i].ore;
        let cells = self.cores.iter().copied().filter(move |_| short);
        let heaps = self.heaps.iter().map(|h| h.0).filter(move |_| more);
        cells.chain(heaps)
    }

    /// A load on the floor nearby is worth picking up before the next lid.
    pub(super) fn collect(&self, i: usize, b: &Brain, me: &Actor) -> Option<V2> {
        if !me.harnessed() || !me.cell_room() || self.lift != Lift::Waiting
            || !matches!(b.goal, Goal::Survey(_) | Goal::Search(_) | Goal::Mine(_) | Goal::Follow(_)) {
            return None;
        }
        self.loose_loads(i)
            .filter(|&p| me.pos.dist(p) < HANDOFF && !b.shuns(p, 1.0) && self.map.sees(me.pos, p))
            .filter(|&p| !self.mates(i).any(|(_, a)| a.free() && a.human && a.pos.dist(p) < REACH))
            .min_by(|&p, &q| me.pos.dist(p).total_cmp(&me.pos.dist(q)))
    }

    /// Something for the other hook, if there is anything on the way home.
    pub(super) fn second_load(&self, i: usize, b: &Brain) -> Option<Goal> {
        let me = &self.actors[i];
        if !me.harnessed() || !me.hauling() || me.loads() >= me.hooks() { return None; }
        let claimed = |g: Goal| self.theirs(i, b, g);
        let home = self.map.walk(me.pos, LIFT);
        let loads = self.loose_loads(i).map(|p| (p, Goal::Take(p)));
        let cradles = b.lids.iter().filter(|l| l.cradle() && l.wanted(self) && !self.wary(b, l.at)).map(|l| (l.at, Goal::Search(l.at)));
        loads.chain(cradles)
            .filter(|&(p, g)| !b.shuns(p, 2.0) && !claimed(g))
            .map(|(p, g)| (self.map.walk(me.pos, p) + self.map.walk(p, LIFT) - home, g))
            .filter(|&(extra, _)| extra < SECOND_LOAD)
            .min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, g)| g)
    }

    fn worn(&self, but: usize, kit: Kit) -> bool {
        self.actors.iter().enumerate().any(|(j, a)| j != but && a.team == Team::Miner && a.alive && !a.escaped && a.has(kit))
    }

    /// How much the crew wants a broken fixture back. Zero leaves it.
    pub(super) fn missed(&self, s: usize) -> f32 {
        let at = &self.map.stations[s];
        if !self.works[s].broken || self.lift != Lift::Waiting {
            return 0.0;
        }
        match at.what {
            Station::KitBench => 96.0,
            // Nobody misses it until there is something to put on it.
            Station::Bench => if !self.tools_down() { 40.0 } else { 88.0 },
            // While the tank covers the crew, prefer the still. A burst pipe cannot cut it off.
            Station::Machine => match at.sector {
                EXCAVATION => if self.short_of_spray() { PUMP_URGENT } else { PUMP_SPARE },
                REFINERY => if self.short_of_spray() { 84.0 } else { 62.0 },
                PROCESSING if self.quota - self.ore > 3 => 68.0,
                // They only matter while something shorts, and then a good deal.
                QUARTERS if !self.blackout() => 52.0 + SHORT_PANIC * (1.0 - self.grid),
                // It gives back the kit it costs. A small crew has nobody to spare for making them by hand.
                MAINTENANCE if self.clock > ACT3_AT => if self.crew() <= CREW_PER_SET { 75.0 } else { 60.0 },
                _ => 0.0,
            },
            // Nothing passes a broken pipe. With a full tank it can wait for something worse.
            Station::Valve if self.running(EXCAVATION) => if self.short_of_spray() { 86.0 } else { 66.0 },
            Station::Strings if !self.dark[at.sector] => 56.0,
            // The short first, and then the light, for as long as anybody has work to do by it.
            Station::Receptacle if self.shorted[at.sector] => 88.0,
            // With no whole one to spare, any other will do to hold the grid up.
            Station::Receptacle if !self.blackout() && self.cradles_whole() <= CRADLES_LEAST => 90.0,
            Station::Receptacle if !self.blackout() && !self.dark[at.sector] && self.work_left(at.sector) => 74.0,
            _ => 0.0,
        }
    }

    fn repairs<'a>(&'a self, i: usize, b: &'a Brain, me: &'a Actor) -> impl Iterator<Item = (f32, usize)> + Clone + 'a {
        (0..self.map.stations.len())
            .filter(move |&s| self.missed(s) > 0.0 && !b.shuns(self.map.stations[s].pos, 2.0) && !self.theirs(i, b, Goal::Visit(s)))
            .map(move |s| (self.missed(s) - 0.35 * self.map.walk(me.pos, self.map.stations[s].pos) - self.dread(i, b, self.map.stations[s].pos), s))
            // Wait for the place to cool down unless the kit is already in hand.
            .filter(move |(worth, _)| me.parts || *worth > ERRAND_LEAST)
    }

    fn sealed(&self, s: usize) -> bool {
        let at = &self.map.stations[s];
        at.what == Station::Valve && !self.gas.pipes[at.sector].leaking
    }

    /// At a partly stocked bench the bot has to decide between a tap and a hold.
    pub(super) fn take_for_pipe(&self, i: usize, b: &Brain, me: &Actor) -> bool {
        self.shop.kits > 0 && !self.worn(i, Kit::Wrench) && self.repairs(i, b, me).any(|(_, s)| self.sealed(s))
    }

    /// What the miner with the wrench or the crimper owes everyone else, ahead of any other work.
    pub(super) fn duty(&self, i: usize, b: &Brain, me: &Actor) -> Option<Goal> {
        // In the last act or a blackout, once one order is full the lift
        // comes first. Use a kit already in hand. Anyone can still cut a short.
        if !me.parts && self.late() && (self.ore >= self.quota || self.cells_in() >= self.cells_wanted()) {
            return None;
        }
        let taken = |g: Goal| self.theirs(i, b, g);
        let mending = !self.leave_to(i, b, Role::Mender);
        let bench = self.map.station(Station::KitBench);
        let works = !self.works[bench].broken;
        let worst = self.repairs(i, b, me);
        let bare = |s: usize| matches!(self.map.stations[s].what, Station::Bench | Station::KitBench);
        // A short wants cutting off before it wants a kit, and hands will do for that.
        let shorting = |s: usize| self.map.stations[s].what == Station::Receptacle && self.shorted[self.map.stations[s].sector];
        let pick = |kits: bool| worst.clone().filter(|&(_, s)| (bare(s) || !me.parts && shorting(s)) != kits).max_by(|a, b| a.0.total_cmp(&b.0));
        let peg = |what: Station| self.map.station(what);
        let swap = |kit: Kit, what: Station| {
            let hook = self.sound(kit).then(|| Goal::Visit(peg(what)));
            hook.or_else(|| self.tools.iter().find(|t| t.kit == kit && t.wear < 1.0 && !b.shuns(t.at, 1.0)).map(|t| Goal::Take(t.at))).filter(|&g| !taken(g))
        };

        if me.parts {
            let target = match me.working() {
                Kit::Wrench => pick(true),
                Kit::Crimper => worst.clone().filter(|&(_, s)| self.sealed(s)).max_by(|a, b| a.0.total_cmp(&b.0)),
                _ => None,
            };
            let Some((_, s)) = target else {
                // Somebody else got there first.
                return Some(if works && self.shop.kits < KIT_RACK && self.map.walk(me.pos, self.map.stations[bench].pos) < 20.0 { Goal::Visit(bench) } else { Goal::Drop });
            };
            return Some(Goal::Visit(s));
        }
        let (kits, hands) = (pick(true), pick(false));
        let wrench = hands.is_some_and(|(_, s)| !shorting(s)) || kits.is_some();
        match me.working() {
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
                if works && !taken(Goal::Visit(bench)) && self.take_for_pipe(i, b, me) {
                    return Some(Goal::Visit(bench));
                }
                let far = self.map.walk(me.pos, self.map.stations[bench].pos);
                // One from the machine will do, unless the rack is bare.
                let enough = if self.running(MAINTENANCE) { 1 } else { KIT_RACK };
                let low = self.shop.kits < enough && (far < 24.0 || self.shop.kits == 0 && (kits.is_some() || far < 45.0));
                if works && low && !taken(Goal::Visit(bench)) { return Some(Goal::Visit(bench)); }
                if mending && wrench && (self.shop.kits > 0 || kits.is_none()) && !self.worn(i, Kit::Wrench) {
                    return swap(Kit::Wrench, Station::Wrench);
                }
                None
            }
            _ => {
                let near = me.pos.dist(LIFT) < 24.0;
                if mending && wrench && near && !self.worn(i, Kit::Wrench) {
                    return swap(Kit::Wrench, Station::Wrench);
                }
                if mending && self.shop.kits == 0 && (near || kits.is_some()) && works && !self.worn(i, Kit::Crimper) {
                    return swap(Kit::Crimper, Station::Crimper);
                }
                None
            }
        }
    }

    /// Whether a tool on the floor is worth this miner's while. Whoever has the only wrench or crimper keeps it.
    pub(super) fn covets(&self, i: usize, tool: &LeftTool) -> bool {
        let heavy = matches!(tool.kit, Kit::Harness | Kit::Drill);
        // A broken one is a job for whoever has nothing better on, while there is a bench to do it at.
        let sound = tool.wear < 1.0 || self.actors[i].kit == Kit::None && !self.is_broken(Station::Bench);
        sound && self.fits(i, tool) && match self.actors[i].working() {
            Kit::None => heavy || !self.worn(i, tool.kit),
            Kit::Harness | Kit::Drill => false,
            light => heavy && self.worn(i, light),
        }
    }

    /// A tool is broken, on somebody's suit or on the wall.
    fn tools_down(&self) -> bool {
        self.actors.iter().any(|a| a.alive && !a.escaped && a.spent())
            || (0..TOOLS).any(|peg| self.shop.rack[peg] > 0 && self.shop.next_wear(peg) >= 1.0)
    }

    /// Whether the wall has one of these that works.
    fn sound(&self, kit: Kit) -> bool {
        self.shop.available(kit) > 0 && self.shop.next_wear(kit as usize - 1) < 1.0
    }

    /// Check both when choosing a hook and on the way there. A replacement
    /// must work, and one working crimper is enough for the crew.
    pub(super) fn wants_tool(&self, i: usize, kit: Kit) -> bool {
        let me = &self.actors[i];
        (kit != me.kit || me.spent() && self.sound(kit))
            && (kit != Kit::Crimper || !self.worn(i, kit))
    }

    /// Whether it is worth taking a tool off its hook: it works, or there is a bench to mend it on.
    fn worth_taking(&self, kit: Kit) -> bool {
        self.shop.next_wear(kit as usize - 1) < 1.0 || !self.is_broken(Station::Bench)
    }

    /// Take a broken tool to the bench, or a harness that is coming loose, while there is anything left to do with it.
    pub(super) fn tinker(&self, i: usize, me: &Actor, b: &Brain) -> Option<Goal> {
        let vise = self.map.find(Station::Bench)?;
        let (at, goal) = (self.map.stations[vise].pos, Goal::Visit(vise));
        let left = match me.kit {
            Kit::Harness => me.wear >= REFIT_WEAR && (self.cells_short() > 0 || self.to_haul(i) > 0),
            Kit::Drill => me.spent() && (self.to_cut(i) > 0 || self.gas.spores.iter().any(|s| s.stage > 0)),
            _ => me.spent(),
        };
        (left && !self.works[vise].broken && !b.shuns(at, 2.0) && self.map.walk(me.pos, at) < MEND_WALK * me.wear * me.wear).then_some(goal)
    }

    /// Take a tool on the way out: somebody to mend, somebody to make the kits, then whatever
    /// helps with the job in hand. Leave the last copy for a human crewmate.
    pub(super) fn outfit(&self, i: usize, me: &Actor, b: &Brain, digging: bool) -> Option<Goal> {
        let busy = |s| self.theirs(i, b, Goal::Visit(s));
        let useful = |s: usize| !b.shuns(self.map.stations[s].pos, 2.0) && !busy(s);
        let reserve = self.actors.iter().any(|a| a.alive && a.human && a.team == Team::Miner) as u8;
        let mut choices = vec![];
        if me.kit == Kit::None || me.spent() && !self.sound(me.kit) && self.is_broken(Station::Bench) {
            // The tool of the trade first, and then whatever nobody has.
            match b.role {
                Some(Role::Loader) if self.worth_taking(Kit::Harness) => choices.extend([Station::Harness, Station::Drill]),
                Some(Role::Sweeper) => choices.push(Station::Drill),
                Some(Role::Minder) if !self.running(MAINTENANCE) => choices.push(Station::Crimper),
                _ => {}
            }
            if !self.worn(i, Kit::Wrench) && !self.leave_to(i, b, Role::Mender) { choices.push(Station::Wrench); }
            if !self.running(MAINTENANCE) { choices.push(Station::Crimper); }
            choices.push(Station::Harness);
            // It cuts rock, and after that it digs out roots.
            choices.push(Station::Drill);
            // Nothing else on the wall. A second wrench is better than bare hands, until something turns up.
            if self.shop.available(Kit::Drill) + self.shop.available(Kit::Harness) == 0 { choices.push(Station::Wrench); }
        } else if me.spent() {
            // Hang it up and take one that works.
            choices.push([Station::Wrench, Station::Harness, Station::Drill, Station::Crimper][me.kit as usize - 1]);
        } else if me.kit == Kit::Crimper && self.running(MAINTENANCE) && !self.worn(i, Kit::Drill) {
            // The machine makes the kits now.
            choices.push(Station::Drill);
        } else if match me.kit {
            // Nobody hauls, and there is nothing to mend or to make. `duty` has already looked.
            Kit::Drill => !digging && self.crew() <= CREW_PER_SET && !self.actors.iter().any(|a| a.alive && !a.escaped && a.kit == Kit::Harness),
            Kit::Wrench | Kit::Crimper => !self.actors.iter().any(|a| a.alive && !a.escaped && a.kit == Kit::Harness),
            Kit::Harness | Kit::None => false,
        } {
            choices.push(Station::Harness);
        }
        // There may be only one harness. Let a person have it, but not leave it on its hook all shift.
        let choosing = self.time < AFTER_YOU && self.actors.iter().any(|a| a.alive && a.human && a.team == Team::Miner && a.kit == Kit::None);
        let kept = |w: Station| if w == Station::Harness { choosing as u8 } else { reserve };
        choices.into_iter().filter(|&w| self.wants_tool(i, w.kit()))
            .filter(|&w| self.shop.available(w.kit()) > kept(w) && self.worth_taking(w.kit()))
            .map(|w| self.map.station(w)).find(|&s| useful(s)).map(Goal::Visit)
    }

    /// The nearest place with a spray to give, and how far it is on foot.
    pub(super) fn nearest_spray(&self, me: &Actor, b: &Brain) -> Option<(f32, usize)> {
        let cabinet = self.map.station(Station::Resupply);
        self.gas.pipes.iter().enumerate()
            .filter(|(s, p)| p.tap >= 1.0 && (*s == BASE || !self.works[p.station].broken))
            .map(|(s, p)| if s == BASE { cabinet } else { p.station })
            .filter(|&s| !b.shuns(self.map.stations[s].pos, 2.0))
            .map(|s| (self.map.walk(me.pos, self.map.stations[s].pos), s))
            .min_by(|a, b| a.0.total_cmp(&b.0))
    }

    /// Look round a machine for the cradle that is somewhere beside it.
    pub(super) fn cast_about(&mut self, i: usize, b: &mut Brain, s: usize, input: &mut Input, me: &Actor) {
        let at = &self.map.stations[s];
        // Look from the room side, step back, then try both sides of the
        // machine. A corner can hide the cradle through a whole turn.
        let front = V2::facing(at.yaw) * SOCKET_VIEW;
        let centre = at.pos - front;
        let spot = match (b.sweep / LOOK_AROUND) as u32 {
            0 => centre,
            1 => centre - front,
            2 => centre + front.perp() * 2.0,
            _ => centre - front.perp() * 2.0,
        };
        let post = self.nav.nearest(spot);
        if let Some(dir) = self.route(i, b, post, TILE) {
            input.yaw = turn(me.yaw, b.travel_yaw(me.pos, dir), 6.0);
            Self::walk(input, dir);
        } else {
            b.look_around(input);
            b.stuck += DT * 0.4;
        }
    }
}
