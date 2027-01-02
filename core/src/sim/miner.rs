//! A miner takes a turn, from choosing a job to putting down a load.
use super::*;

impl Sim {
    /// What a miner is looking at, within `reach`.
    pub fn aim(&self, i: usize, reach: f32) -> Focus {
        let a = &self.actors[i];
        self.aim_at(i, reach, a.yaw, a.pitch)
    }

    pub(crate) fn aim_at(&self, i: usize, reach: f32, yaw: f32, pitch: f32) -> Focus {
        match self.sight(i, reach, false, yaw, pitch) {
            // Whoever is at a broken cradle is at its works, unless all they could do is take the cell out of it.
            Focus::Prop(h) if reach <= REACH + 0.5 => match self.works_of(h) {
                Some((s, sector)) if self.works[s].broken && self.actors[i].team == Team::Miner
                    && (self.shorted[sector] || self.map.props[h].used || !self.actors[i].cell_room()) => Focus::Station(s),
                _ => Focus::Prop(h),
            },
            other => other,
        }
    }

    /// The part of a region's cradle that can break, by the cradle's handle, and which region it is.
    fn works_of(&self, h: usize) -> Option<(usize, usize)> {
        let sector = (1..SECTORS).find(|&s| self.map.cradles[s] == h)?;
        Some((self.map.receptacle(sector)?, sector))
    }

    /// Identify the work before the miner has the right tool. A look never changes what E does.
    pub(crate) fn sighted_root(&self, i: usize) -> Option<usize> {
        let a = &self.actors[i];
        if !a.alive || a.team != Team::Miner || self.gas.spores.is_empty() { return None; }
        match self.sight(i, ROOT_SIGHT, true, a.yaw, a.pitch) {
            Focus::Root(id) => Some(id),
            _ => None,
        }
    }

    fn sight(&self, i: usize, reach: f32, inspect: bool, yaw: f32, pitch: f32) -> Focus {
        let a = &self.actors[i];
        let (o, oy) = (a.pos, a.eye());
        let flat = pitch.cos();
        let (d, dy) = (V2::facing(yaw) * flat, pitch.sin());
        let wall = self.map.cast(o, V2::facing(yaw), reach + 0.5) / flat.max(0.05);
        let mut best = (reach.min(wall + 0.3), Focus::None);
        let mut offer = |t: Option<f32>, f: Focus| {
            if let Some(t) = t.filter(|&t| t < best.0) {
                best = (t, f);
            }
        };
        // Small things get a generous target so that nobody has to pixel-hunt in the dark.
        let ball = |c: V2, cy: f32, r: f32| {
            let (to, ty) = (c - o, cy - oy);
            let t = to.dot(d) + ty * dy;
            let miss = to.dot(to) + ty * ty - t * t;
            (t > 0.0 && miss < r * r).then_some((t - r * 0.6).max(0.0))
        };
        self.map.near(o, reach + 1.5, |h, p| offer(p.solid().ray(o, oy, d, dy, 0.08), Focus::Prop(h)));
        for (j, m) in self.actors.iter().enumerate() {
            if m.hidden() {
                offer(m.disguise().solid().ray(o, oy, d, dy, 0.08), Focus::Prop(DISGUISED + j));
            }
        }
        if inspect || reach <= REACH + 0.5 {
            // A cradle stands in front of its own works.
            for (j, s) in self.map.stations.iter().enumerate().filter(|(_, s)| s.what != Station::Receptacle) {
                let hit = match s.bay() {
                    Some(bay) => bay.ray(o, oy, d, dy, 0.0),
                    None => ball(s.pos, 1.15, 0.7),
                };
                offer(hit, Focus::Station(j));
            }
            for (j, &c) in self.cores.iter().enumerate() {
                offer(ball(c, 0.25, 0.55), Focus::Core(j));
            }
            for (j, &c) in self.parts.iter().enumerate() {
                offer(ball(c, 0.25, 0.55), Focus::Kit(j));
            }
            for (j, &(c, _)) in self.heaps.iter().enumerate() {
                offer(ball(c, 0.25, 0.55), Focus::Heap(j));
            }
            for (j, t) in self.tools.iter().enumerate() {
                offer(ball(t.at, 0.25, 0.55), Focus::Tool(j));
            }
            if inspect || a.has(Kit::Drill) {
                for s in self.gas.spores.iter().filter(|s| s.stage > 0) {
                    let at = s.gas.pos;
                    let hit = ball(at, 0.25, 0.6).or_else(|| {
                        // The crown can catch the eye. The bit still needs the foot.
                        if inspect { ball(at, 0.36 * s.stage as f32, 0.45) } else { None }
                    });
                    if let Some(t) = hit && t < reach && self.sees_root(a, at) {
                        offer(Some(t), Focus::Root(s.id));
                    }
                }
            }
            // Lumps lie close by the seam they came out of. Whoever looks down at them means them.
            if !matches!(best.1, Focus::Core(_) | Focus::Kit(_) | Focus::Heap(_) | Focus::Tool(_)) {
                for (j, v) in self.map.veins.iter().enumerate().filter(|(_, v)| v.left > 0) {
                    let hit = ball(v.pos, 1.0, 0.95).filter(|&t| t < best.0);
                    if let Some(t) = hit { best = (t, Focus::Vein(j)); }
                }
            }
        }
        best.1
    }

    /// What a scanner would read: a prop in range that a hunter could be passing for.
    pub fn suspect(&self, i: usize) -> Option<usize> {
        match self.aim(i, SCAN_RANGE) {
            Focus::Prop(h) if self.prop(h).is_some_and(|p| p.copyable()) => Some(h),
            _ => None,
        }
    }

    /// The job that using this would start. `None` when there is nothing to do here right now.
    pub fn offer(&self, i: usize, focus: Focus) -> Option<Job> {
        let a = &self.actors[i];
        if a.team == Team::Mimic {
            if a.set > 0.0 || a.job != Job::None || a.grip != Grip::Open || a.reeling() {
                return None;
            }
            return match focus {
                Focus::Prop(h) if !a.seized() && self.map.props.get(h).is_some_and(|p| p.copyable() && !a.wearing(p)) => Some(Job::Morph(h)),
                Focus::Station(s) if self.can_cut(i, s) => Some(Job::Sabotage(s)),
                _ => None,
            };
        }
        // Work assumes the miner stays rooted until release. A new press must
        // not get a hold one step before the skid carries them out of reach.
        if a.shove.is_some_and(Shove::sliding) {
            return None;
        }
        match focus {
            // A disguise answers exactly as the real thing would.
            Focus::Prop(h) if h >= DISGUISED && !self.actors.get(h - DISGUISED).is_some_and(Actor::hidden) => None,
            Focus::Prop(h) => self.prop(h).filter(|p| !self.through_bars(a.pos, p.pos)).and_then(|p| {
                if p.kind != CRADLE {
                    (Self::tempting(&p) && !a.laden()).then_some(Job::Search(h))
                } else if p.used {
                    (a.cells > 0).then_some(Job::Seat(h))
                } else if self.map.sockets.contains(&h) && (self.lift != Lift::Waiting || a.cells > 0) {
                    // The winch has hold of them. And nobody with a cell to put in there means to take one out.
                    None
                } else {
                    a.cell_room().then_some(Job::Search(h))
                }
            }),
            Focus::Vein(v) => (!a.laden() && self.map.veins[v].yields(a.has(Kit::Drill)) > 0).then_some(Job::Mine(v)),
            Focus::Root(id) => (!a.laden() && a.has(Kit::Drill) && self.gas.living(id).is_some()).then_some(Job::Uproot(id)),
            Focus::Core(_) | Focus::Kit(_) | Focus::Heap(_) | Focus::Tool(_) => None,
            Focus::Station(s) => {
                let at = &self.map.stations[s];
                match at.what {
                    Station::Cart => (a.ore > 0 && self.lift == Lift::Waiting).then_some(Job::Deposit(s)),
                    Station::Lift => self.can_call().then_some(Job::CallLift(s)),
                    what if what.breaks() => self.offer_works(i, s),
                    Station::Resupply if a.fuel < FUEL_MAX - 2.0 || a.charges < self.tune().charges && self.stock() >= 1.0 || a.flares < 1 && self.awake.has(Awake::FLARES) => Some(Job::Resupply(s)),
                    _ if at.what.kit() != Kit::None && !a.carrying() => {
                        let kit = at.what.kit();
                        (a.kit == kit || self.shop.available(kit) > 0).then_some(Job::Equip(s))
                    }
                    _ => None,
                }
            }
            Focus::None => None,
        }
    }

    pub(crate) fn start(&mut self, i: usize, job: Job, len: f32) {
        let a = &mut self.actors[i];
        (a.job, a.job_t, a.job_len) = (job, 0.0, len);
    }

    /// Keep the leads out of the way of a tap, including when resuming a half-made kit.
    fn at_rack(&mut self, i: usize, using: bool, pressed: bool) -> bool {
        let a = &self.actors[i];
        if a.rack_press == 0.0 && (!pressed || !a.has(Kit::Crimper) || self.shop.kits == 0) {
            return false;
        }
        let time = std::mem::take(&mut self.actors[i].rack_press);
        let a = &self.actors[i];
        if a.job != Job::None || !a.free() || a.wait_release || a.parts || self.shop.kits == 0
            || a.input.buttons & (btn::DRAW | btn::FIRE) != 0 {
            return false;
        }
        let Some(Job::Assemble(s) | Job::Kit(s)) = self.offer(i, a.focus) else { return false };
        // If Maintenance filled the last hook, the original press already passed.
        if !using || (time > 0.0 && self.shop.kits == KIT_RACK) {
            self.begin(i, Job::Kit(s));
        } else if time < KIT_TAP && self.shop.kits < KIT_RACK {
            self.actors[i].rack_press = time + DT;
        } else {
            return false;
        }
        true
    }

    pub(super) fn step_miner(&mut self, i: usize) {
        let act = self.tune();
        let input = self.actors[i].input;
        let pressed = input.buttons & !self.actors[i].before;
        let down = |b: u32| input.buttons & b != 0;
        let hit = |b: u32| pressed & b != 0;
        {
            let a = &mut self.actors[i];
            a.yaw = input.yaw;
            a.pitch = clamp(input.pitch, -1.5, 1.5);
            a.crouch = down(btn::CROUCH) && a.free();
            if self.awake.has(Awake::SALVAGE) {
                a.sweep.charge = (a.sweep.charge + DT / SWEEP_REFILL).min(SWEEP_CHARGES as f32);
                a.boost = (a.boost - DT).max(0.0);
            }
            if !down(btn::USE) {
                a.wait_release = false;
            }
            if a.lamp {
                a.fuel -= LAMP_FUEL * DT;
                if a.fuel <= 0.0 {
                    (a.fuel, a.lamp) = (0.0, false);
                }
            }
            if hit(btn::LAMP) {
                a.lamp = !a.lamp && a.fuel > 0.0;
            }
        }
        self.actors[i].focus = self.aim(i, REACH);
        let held = self.actors[i].held;
        let rack = self.at_rack(i, down(btn::USE), hit(btn::USE));

        // Held fast. Rescue by hand and spray from a can or a pipe are handled elsewhere.
        if let Held::Grappled(m) = held {
            let pos = self.actors[i].pos;
            if pos.dist(self.actors[m].pos) > HAUL_GAP {
                self.draw_in(i, self.actors[m].pos);
            }
            let a = &mut self.actors[i];
            a.vel = V2::default();
            a.job = Job::None;
            return;
        }

        if hit(btn::DROP) {
            // What is in their hands first, then what is on their back, and the tool itself last.
            let a = &self.actors[i];
            if a.parts { self.drop_kit(i) } else if a.hauling() { self.drop_load(i) } else { self.drop_tool(i) }
        }
        if hit(btn::RALLY) {
            self.emit(What::Rally, To::All, i as f32, 0.0, self.actors[i].pos);
            self.rally(i);
        }
        if hit(btn::FLARE) && self.actors[i].flares > 0 && held == Held::No {
            let a = &mut self.actors[i];
            a.flares -= 1;
            let f = V2::facing(a.yaw);
            let flare = Flare { pos: a.pos + f * 0.3, y: a.eye() - 0.1, vel: f * (9.0 * a.pitch.cos()) + a.vel * 0.5, vy: 2.2 + 7.0 * a.pitch.sin(), left: FLARE_BURN };
            self.flares.push(flare);
            self.emit(What::FlareThrown, To::All, i as f32, 0.0, flare.pos);
        }
        let a = &self.actors[i];
        // A wheel event may arrive after a pickup. Only a deliberate R may empty
        // the miner's hands or interrupt work. Loads on harness hooks are safe.
        let cycle = hit(btn::CYCLE) && !a.laden() && a.job == Job::None && !rack
            && !down(btn::USE | btn::DROP | btn::DRAW | btn::ALT | btn::SWEEP);
        let draw = hit(btn::DRAW) || cycle && matches!(a.tool, Tool::Hands | Tool::Scanner);
        if draw && a.tool != Tool::Spray && a.job != Job::Draw && a.charges > 0 {
            self.empty_hands(i);
            self.actors[i].wait_release = down(btn::USE);
            self.actors[i].tool = Tool::Hands;
            self.start(i, Job::Draw, DRAW_SPRAY);
            self.emit(What::Draw, To::All, i as f32, 0.0, self.actors[i].pos);
        } else if hit(btn::FIRE) && a.tool == Tool::Spray && a.charges > 0 && a.job != Job::Spray {
            self.start(i, Job::Spray, SPRAY_CAST);
        } else if cycle {
            // A pick stands in for the tool when the suit has no handheld kit.
            self.actors[i].tool = if a.tool == Tool::Pick { Tool::Scanner } else { Tool::Pick };
        }

        if hit(btn::USE) && let Some(v) = self.can_pull(i) {
            self.take_hold(i, v);
        }

        let job = self.actors[i].job;
        if job == Job::None && held == Held::No && !rack {
            if hit(btn::USE) {
                self.pick_up(i);
            }
            if down(btn::USE) && !self.actors[i].wait_release {
                if let Some(job) = self.offer(i, self.actors[i].focus)
                    && (!job.at_once() || hit(btn::USE)) {
                    self.begin(i, job);
                }
            } else if hit(btn::SWEEP) && self.awake.has(Awake::SALVAGE) {
                self.sweep(i);
            } else if down(btn::ALT) && self.actors[i].fuel >= act.scan_fuel
                && let Some(h) = self.suspect(i)
                && (hit(btn::ALT) || !self.actors[i].human)
            {
                if h >= DISGUISED && self.scan_progress(h - DISGUISED) == 0.0 {
                    // Vary the side without consuming the bots' random stream.
                    let left = (self.tick / 7 + h as u32).is_multiple_of(2);
                    self.actors[h - DISGUISED].needle = if left { -BREATH_START } else { BREATH_START };
                }
                let credit = if self.actors[i].light > SCAN_LIGHT { SCAN_CREDIT } else { 0.0 };
                self.start(i, Job::Scan(h), SEARCH + (act.scan_extra - credit).max(0.0));
                self.emit(What::ScanStart, To::All, i as f32, h as f32, self.actors[i].pos);
            }
        }
        self.run_job(i, down(btn::USE), down(btn::ALT));
        if matches!(self.actors[i].held, Held::Grappled(_)) {
            self.actors[i].vel = V2::default();
            return;
        }

        // Walking.
        let (walk, sprint) = self.speeds(i);
        let a = &mut self.actors[i];
        let rooted = down(btn::HAND) || a.job.mechanism() != Focus::None || a.job.pulling();
        a.sprint = down(btn::SPRINT) && !a.crouch && input.mz > 0.3 && !a.winded && !a.burdened() && !rooted && a.job == Job::None && held == Held::No;
        // A harness is made to walk in. Running shakes it to pieces.
        let shaken = a.sprint && a.vel.len() > 2.0 && a.hauling();
        a.wear += if shaken { DT * a.loads() as f32 / HARNESS_RUN } else { 0.0 };
        let gives = shaken && a.spent();
        if a.sprint && a.vel.len() > 2.0 {
            a.fuel -= SPRINT_FUEL * DT * if a.light < DARK { 1.1 } else { 1.0 };
            if a.fuel <= 0.0 {
                (a.fuel, a.winded) = (0.0, true);
            }
        } else if a.fuel < FUEL_SPARE && !a.lamp {
            // Enough comes back on its own to run from one thing, not to skip the trip home.
            a.fuel += FUEL_BACK * DT;
        }
        if a.fuel > 8.0 {
            a.winded = false;
        }
        if gives {
            self.tear(i, KitLoss::Sprint);
        }
        // A miner can still aim, light a lamp and spray while their boots skid.
        if self.actors[i].shove.is_some() && self.skid(i) { return; }
        let a = &mut self.actors[i];
        let speed = if rooted { 0.0 } else if a.crouch { CROUCH } else if a.sprint { sprint } else { walk };
        let wish = wish(&input) * speed;
        let solids = self.solids(i);
        let a = &mut self.actors[i];
        let from = a.pos;
        (a.pos, a.vel) = walk_step(&self.map, &solids, a.pos, a.vel, wish, 13.0, Team::Miner);
        a.stride += a.pos.dist(from);
        let (stride, loud) = if a.sprint { (2.1, 1.0) } else { (1.65, 0.55) };
        if a.stride > stride {
            a.stride = 0.0;
            if !a.crouch {
                let pos = a.pos;
                self.emit(What::Footstep, To::All, i as f32, loud, pos);
            }
        }
    }

    fn begin(&mut self, i: usize, job: Job) {
        let wrench = self.actors[i].has(Kit::Wrench);
        let len = match job {
            Job::Equip(s) => {
                let bay = &self.map.stations[s];
                let a = &mut self.actors[i];
                (a.kit, a.wear) = self.shop.exchange(a.kit, a.wear, bay.what.kit());
                a.wait_release = true;
                let kit = a.kit;
                self.emit(What::Equipped, To::All, i as f32, kit as u8 as f32, bay.pos);
                return;
            }
            Job::Kit(s) => {
                let at = self.map.stations[s].pos;
                let a = &mut self.actors[i];
                a.wait_release = a.input.buttons & btn::USE != 0;
                a.tool = Tool::Hands;
                a.parts = !a.parts;
                let took = a.parts;
                if took { self.shop.kits -= 1 } else { self.shop.kits += 1 }
                self.emit(if took { What::KitTaken } else { What::KitReturned }, To::All, i as f32, self.shop.kits as f32, at);
                return;
            }
            Job::Seal(s) | Job::Fit(s) => {
                self.actors[i].tool = Tool::Hands;
                self.actors[i].work = Work::valve(s + self.seed as usize % 4, wrench);
                if wrench { SEAL * 0.5 } else { SEAL }
            }
            Job::Repair(s) | Job::Rebuild(s, _) | Job::Assemble(s) => {
                self.actors[i].tool = Tool::Hands;
                let pattern = s + self.seed as usize % 6 + self.shop.kits as usize;
                // Refurbish an intact tool with one lead. A break needs the whole panel.
                let quick = matches!(job, Job::Rebuild(..)) && !self.actors[i].spent();
                self.actors[i].work = Work::splice(pattern, quick);
                if quick { SPLICE / 3.0 } else if matches!(job, Job::Assemble(_)) { ASSEMBLE } else { SPLICE }
            }
            Job::Search(h) | Job::Seat(h) => {
                let Some(prop) = self.prop(h) else { return };
                self.actors[i].tool = Tool::Hands;
                let mut bolt = Work::latch(self.shown(h), prop.pos);
                if matches!(job, Job::Seat(_)) {
                    bolt.track.reverse();
                    bolt.hand = bolt.track[0];
                }
                self.actors[i].work = bolt;
                SEARCH
            }
            Job::Mine(_) if self.actors[i].has(Kit::Drill) => {
                self.actors[i].tool = Tool::Pick;
                self.actors[i].work = Work::default();
                DRILL
            }
            Job::Uproot(_) => {
                self.actors[i].tool = Tool::Pick;
                self.actors[i].work = Work::default();
                UPROOT_SETUP + UPROOT_STAGE
            }
            Job::Mine(v) => {
                let vein = &self.map.veins[v];
                self.actors[i].tool = Tool::Pick;
                self.actors[i].work = Work::seam(v, vein.left, vein.pos);
                MINE
            }
            Job::Resupply(_) => RESUPPLY,
            Job::Deposit(_) => DEPOSIT,
            Job::CallLift(_) => CALL_LIFT,
            _ => return,
        };
        if matches!(job, Job::Deposit(_)) {
            self.actors[i].tool = Tool::Hands;
            self.start(i, job, len);
        } else if let Focus::Station(s) = job.mechanism() && !job.splicing() && !job.turning() {
            let setting = s + self.cells_in() as usize + self.ore as usize + job.code() as usize + self.actors[i].ore as usize;
            self.actors[i].work = Work::dial(setting, !wrench);
            let mut budget = if wrench { len * 0.5 } else { len };
            if self.blackout() {
                let dial = &mut self.actors[i].work;
                budget += budget / dial.last as f32;
                dial.last += 1;
            }
            self.start(i, job, budget);
        } else {
            self.start(i, job, len);
        }
        let a = &mut self.actors[i];
        if a.head_down() && let Some((_, work, t)) = a.left.take_if(|(was, work, _)| *was == job && work.same(&a.work)) {
            (a.work, a.job_t) = (work, t);
        }
        let pos = self.actors[i].pos;
        self.emit(What::Rummage, To::All, i as f32, job.code(), pos);
    }

    /// One step towards something on boots that are not walking there by themselves.
    fn draw_in(&mut self, i: usize, to: V2) {
        let (pos, step) = (self.actors[i].pos, HAUL_SPEED * DT);
        let walls = self.solids(i).walls;
        let next = self.map.resolve(pos + (to - pos).norm() * step, WALK_RADIUS, &walls);
        // Stop at the last sound footing if the path pinches shut.
        if next.dist(pos) <= step + 1e-4 && self.map.can_stand(next, WALK_RADIUS - 1e-4, &walls) {
            self.actors[i].pos = next;
        }
    }

    fn run_job(&mut self, i: usize, using: bool, scanning: bool) {
        let job = self.actors[i].job;
        let before = self.actors[i].job_t;
        let done = {
            let a = &mut self.actors[i];
            if job == Job::None {
                return;
            }
            a.job_t += DT;
            a.job_t >= a.job_len
        };
        let t = self.actors[i].job_t;
        let pos = self.actors[i].pos;
        match job {
            Job::Pull(v) => {
                // Backing off lets go. So does whatever ended the hold. Sidestepping is part of the pull.
                let wish = wish(&Input { mx: 0.0, ..self.actors[i].input });
                let off = wish.dot((pos - self.actors[v].pos).norm()) > 0.5;
                if off || !matches!(self.actors[v].held, Held::Grappled(_)) || !self.pull_reaches(i, v) {
                    self.actors[i].job = Job::None;
                    self.actors[i].wait_release = true;
                } else {
                    self.actors[i].job_t = before;
                    if pos.dist(self.actors[v].pos) > HAUL_GAP {
                        self.draw_in(i, self.actors[v].pos);
                    }
                }
                return;
            }
            Job::Draw => {
                if done {
                    self.actors[i].tool = Tool::Spray;
                    self.actors[i].job = Job::None;
                    self.emit(What::Ready, To::All, i as f32, 0.0, pos);
                    if self.actors[i].input.buttons & btn::FIRE != 0 {
                        self.start(i, Job::Spray, SPRAY_CAST);
                    }
                }
                return;
            }
            Job::Spray => {
                if before < SPRAY_TRIGGER && t >= SPRAY_TRIGGER {
                    self.spray(i);
                }
                if done {
                    self.actors[i].job = Job::None;
                }
                return;
            }
            Job::Scan(h) => {
                let near = self.prop(h).is_some_and(|p| p.pos.dist(pos) < SCAN_RANGE + 1.5);
                if !scanning || !near || self.actors[i].fuel < self.tune().scan_fuel {
                    self.actors[i].job = Job::None;
                } else if done {
                    self.actors[i].job = Job::None;
                    self.actors[i].fuel -= self.tune().scan_fuel;
                    self.scan(i, h);
                }
                return;
            }
            _ if !using => {
                self.actors[i].job = Job::None;
                return;
            }
            _ => {}
        }
        // Another miner may have taken the contents or filled the last socket.
        let target = job.mechanism();
        if self.offer(i, target) != Some(job) {
            self.actors[i].job = Job::None;
            if job.splicing() || job.turning() {
                self.actors[i].wait_release = true;
            }
            return;
        }
        let a = &mut self.actors[i];
        let stop = a.work.stop;
        let motion = v2(a.input.mx, a.input.mz);
        let held = a.just_holding();
        if !held && a.work.last == 0 {
            // The drill came apart in their hands.
            a.job = Job::None;
            return;
        }
        let complete = held && done || !held && a.input.buttons & btn::HAND != 0 && match job {
            Job::Search(_) | Job::Seat(_) | Job::Seal(_) | Job::Fit(_) => a.work.slide(motion),
            Job::Mine(_) => a.work.chip(motion),
            _ if job.splicing() => a.work.connect(motion),
            _ => a.work.tune(motion.x),
        };
        if a.work.stop != stop {
            if matches!(job, Job::Mine(_)) {
                self.emit(What::Pick, To::All, i as f32, (stop + 1) as f32, pos);
            } else {
                self.emit(What::Ratchet, To::One(i), i as f32, (stop + 1) as f32, pos);
            }
        }
        if !matches!(job, Job::Mine(_)) && (before / 0.45) as i32 != (t / 0.45) as i32 {
            self.emit(What::Rummage, To::All, i as f32, job.code(), pos);
        }
        let a = &mut self.actors[i];
        a.left = (!complete && a.head_down()).then_some((job, a.work, a.job_t));
        if !complete {
            return;
        }
        // The last bite still pays out, even if it wears through the bit.
        if a.has(Kit::Drill) && matches!(job, Job::Mine(_) | Job::Uproot(_)) {
            self.wear_tool(i, 1.0 / DRILL_LIFE, KitLoss::Cut);
        }
        self.actors[i].job = Job::None;
        match job {
            Job::Search(h) if h >= DISGUISED => {
                // Only the last pull puts a hand inside the lid.
                self.actors[i].wait_release = true;
                self.match_tag(i, h, self.actors[h - DISGUISED].pos);
                return self.grapple(h - DISGUISED, i, true);
            }

            Job::Search(h) => self.open(i, h),
            Job::Seat(h) => self.seat(i, h),
            Job::Repair(s) => self.mend(i, s),
            Job::Seal(s) => self.seal(i, s),
            Job::Fit(s) => {
                let at = &self.map.stations[s];
                let (sector, pos) = (at.sector, at.pos);
                self.shop.collars -= 1;
                self.gas.pipes[sector].collar = true;
                self.works[s].wear = 0.0;
                self.emit(What::Collared, To::All, i as f32, sector as f32, pos);
            }
            Job::Assemble(s) => {
                self.shop.kits = (self.shop.kits + 1).min(KIT_RACK);
                self.emit(What::KitMade, To::All, i as f32, self.shop.kits as f32, self.map.stations[s].pos);
            }
            Job::Rebuild(s, kit) => {
                self.actors[i].wear = 0.0;
                self.emit(What::Rebuilt, To::All, i as f32, kit as u8 as f32, self.map.stations[s].pos);
            }
            Job::Mine(v) => {
                self.map.veins[v].left -= 1;
                // A pick takes both hands, so what it cuts lies at the foot of the seam.
                let seam = &self.map.veins[v];
                self.heap(seam.pos - V2::facing(seam.yaw) * SEAM_FOOT, 1);
                if held {
                    // The drill is quick, and the whole region knows about it.
                    self.emit(What::Pick, To::All, i as f32, BLOWS as f32, pos);
                }
                self.emit(What::Ore, To::All, i as f32, v as f32, self.map.veins[v].pos);
            }
            Job::Uproot(id) => {
                self.emit(What::Pick, To::All, i as f32, BLOWS as f32, pos);
                if self.drill_stage(i, id) > 0 && self.actors[i].has(Kit::Drill) {
                    // The bit is seated. Releasing E or losing the root ends this run.
                    self.actors[i].job = job;
                    self.actors[i].job_len += UPROOT_STAGE;
                }
                return;
            }
            Job::Resupply(s) => {
                let full = self.tune().charges;
                let limit = if self.blackout() { 1 } else { full };
                let at = &self.map.stations[s];
                let cabinet = at.what == Station::Resupply;
                let tap = &mut self.gas.pipes[at.sector].tap;
                let a = &mut self.actors[i];
                let flares = self.awake.has(Awake::FLARES) as i32;
                let cans = (full - a.charges).clamp(0, *tap as i32).min(limit);
                a.charges += cans;
                *tap -= cans as f32;
                // The rest is free, and only the cabinet has it.
                if cabinet {
                    a.fuel = FUEL_MAX;
                    a.flares = a.flares.max(flares);
                    a.fear = (a.fear - 30.0).max(0.0);
                }
                self.emit(What::Resupplied, To::All, i as f32, cans as f32, pos);
            }
            Job::Deposit(_) => {
                let n = std::mem::take(&mut self.actors[i].ore);
                self.bank(i, n);
            }
            Job::CallLift(_) if self.can_call() => {
                self.lift = Lift::Called(LIFT_ETA);
                self.emit(What::LiftCalled, To::All, i as f32, 0.0, LIFT);
            }
            _ => {}
        }
        // A new job appears as soon as the line is safe, the tool is
        // hung up or the cell changes hands. Wait for another press.
        if job.splicing() || job.turning() || matches!(target, Focus::Prop(h) if self.map.props[h].kind == CRADLE) {
            self.actors[i].wait_release = true;
            return;
        }
        // Keep the tool up while E is held across layers of rock or consecutive loads.
        if !self.actors[i].wait_release && self.actors[i].focus == target && let Some(next) = self.offer(i, target) {
            self.begin(i, next);
        }
    }

    fn open(&mut self, i: usize, h: usize) {
        let prop = &mut self.map.props[h];
        if prop.used {
            return;
        }
        prop.used = true;
        let (loot, at, kind) = (prop.loot, prop.pos, prop.kind);
        let a = &mut self.actors[i];
        // With no hook left for it, it goes on the floor beside the box.
        let taken = loot == Loot::Core && a.cell_room();
        let beside = a.pos;
        a.cells += taken as i32;
        a.fear = (a.fear - 5.0).max(0.0);
        self.emit(What::Loot, To::One(i), loot as u8 as f32, h as f32, at);
        self.match_tag(i, h, at);
        let sector = self.map.sector_at(at);
        if kind != CRADLE {
            self.salvage(i, loot, at);
        }
        if taken {
            self.emit(What::CoreTaken, To::All, i as f32, 0.0, at);
        } else if loot == Loot::Core {
            let floor = self.map.resolve(beside, 0.25, &[]);
            self.cores.push(floor);
            self.emit(What::CoreDropped, To::All, i as f32, 1.0, floor);
        }
        if h == self.map.cradles[sector] {
            self.dark[sector] = true;
            self.emit(What::Blackout, To::All, sector as f32, 0.0, at);
        }
    }

    /// Any cell fits any cradle. In a region it lights the lamps, and by the lift it goes to the winch.
    fn seat(&mut self, i: usize, h: usize) {
        let at = self.map.props[h].pos;
        let sector = self.map.sector_at(at);
        self.actors[i].cells -= 1;
        self.map.props[h].used = false;
        if sector == BASE {
            self.actors[i].stats[0] += 1.0;
            self.emit(What::CoreFed, To::All, i as f32, self.cells_in() as f32, at);
        } else {
            self.dark[sector] = false;
            self.emit(What::Relight, To::All, sector as f32, i as f32, at);
        }
    }

    fn bank(&mut self, i: usize, n: i32) {
        self.ore += n;
        self.actors[i].stats[1] += n as f32;
        self.emit(What::OreBanked, To::All, i as f32, n as f32, self.actors[i].pos);
    }


    /// Take whatever is in front of them off the floor, if there is room in their arms.
    fn pick_up(&mut self, i: usize) {
        let (focus, pos, laden, space, room) = { let a = &self.actors[i]; (a.focus, a.pos, a.laden(), a.cell_room(), a.ore_room()) };
        let (what, count) = match focus {
            Focus::Core(c) if space => {
                self.cores.swap_remove(c);
                self.actors[i].cells += 1;
                (What::CoreTaken, 0)
            }
            Focus::Kit(c) if !laden => {
                self.parts.swap_remove(c);
                self.actors[i].parts = true;
                (What::KitTaken, 0)
            }
            Focus::Heap(h) if room > 0 => {
                let took = self.heaps[h].1.min(room);
                self.heaps[h].1 -= took;
                if self.heaps[h].1 == 0 { self.heaps.swap_remove(h); }
                self.actors[i].ore += took;
                (What::OreTaken, took)
            }
            Focus::Tool(t) if self.fits(i, &self.tools[t]) => {
                self.actors[i].tool = Tool::Hands;
                return self.change_tools(i, t);
            }
            _ => return,
        };
        self.actors[i].tool = Tool::Hands;
        self.emit(what, To::All, i as f32, count as f32, pos);
    }

    /// Set whatever is in their hands on the floor. A load on a harness stays where it is.
    fn empty_hands(&mut self, i: usize) {
        self.drop_kit(i);
        if self.actors[i].burdened() { self.drop_load(i); }
    }

    pub(super) fn drop_kit(&mut self, i: usize) {
        let a = &mut self.actors[i];
        if std::mem::take(&mut a.parts) {
            let at = self.map.resolve(a.pos + V2::facing(a.yaw + 0.7) * 0.5, 0.25, &[]);
            self.parts.push(at);
            self.emit(What::KitDropped, To::All, i as f32, 0.0, at);
        }
    }

    /// Leave the tool on the floor for anybody, as worn as it is.
    fn drop_tool(&mut self, i: usize) {
        let a = &mut self.actors[i];
        if a.kit == Kit::None || a.held != Held::No || a.job != Job::None { return; }
        let (kit, wear) = (std::mem::take(&mut a.kit), std::mem::take(&mut a.wear));
        let at = self.map.resolve(a.pos + V2::facing(a.yaw) * 0.6, 0.25, &[]);
        self.tools.push(LeftTool { kit, at, wear });
        self.emit(What::ToolDropped, To::All, i as f32, kit as u8 as f32, at);
    }

    pub(super) fn drop_all(&mut self, i: usize) {
        while self.actors[i].hauling() { self.drop_load(i); }
    }

    /// Set down one load, a cell or an armful, from the arms or off the harness.
    fn drop_load(&mut self, i: usize) {
        let a = &mut self.actors[i];
        // Two of them land side by side.
        let ahead = a.pos + V2::facing(a.yaw + (a.loads() - 1).max(0) as f32) * 0.5;
        if a.ore > 0 {
            // The last armful can be a small one.
            let lumps = (a.ore - 1) % ORE_CAP + 1;
            a.ore -= lumps;
            let at = self.heap(ahead, lumps);
            self.emit(What::OreDropped, To::All, i as f32, lumps as f32, at);
        } else if a.cells > 0 {
            a.cells -= 1;
            let at = self.map.resolve(ahead, 0.25, &[]);
            self.cores.push(at);
            self.emit(What::CoreDropped, To::All, i as f32, 0.0, at);
        }
    }

    /// Put richium on the floor. It fills up a heap that is there already before it starts another beside it.
    fn heap(&mut self, at: V2, mut lumps: i32) -> V2 {
        let at = self.map.resolve(at, 0.25, &[]);
        for (pos, n) in self.heaps.iter_mut().filter(|(p, _)| p.dist(at) < HEAP_GAP) {
            let more = lumps.min(ORE_CAP - *n);
            *n += more;
            lumps -= more;
            if lumps == 0 { return *pos; }
        }
        let clear = |p: V2| self.heaps.iter().all(|h| h.0.dist(p) >= HEAP_GAP * 0.9);
        let spot = (0..8).map(|k| self.map.resolve(at + V2::facing(k as f32 * 0.785) * HEAP_GAP, 0.25, &[])).find(|&p| clear(p));
        let spot = if clear(at) { at } else { spot.unwrap_or(at) };
        self.heaps.push((spot, lumps));
        spot
    }
}
