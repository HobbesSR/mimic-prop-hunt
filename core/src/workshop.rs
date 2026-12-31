//! Tools, repair kits, and everything in the mine that breaks and is mended with them.
//! A tool hangs on a peg, sits under a lid, lies on the floor, rides on a suit or waits in the repair queue.
use crate::dormant::Awake;
use crate::map::{BASE, Loot, MAINTENANCE, Map, PROCESSING, QUARTERS, REFINERY, SECTORS, Station};
use crate::math::{Rng, V2};
use crate::nav::Nav;
use crate::sim::{DISGUISED, DT, Job, Lift, Sim, To, What};
use crate::tuning::*;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(u8)]
pub enum Kit {
    #[default]
    None,
    /// Mends whatever else breaks, and never breaks itself.
    Wrench,
    Harness,
    Drill,
    /// The only tool that makes repair kits.
    Crimper,
}

pub const TOOLS: usize = 4;

impl Station {
    pub fn kit(self) -> Kit {
        match self {
            Self::Wrench => Kit::Wrench,
            Self::Harness => Kit::Harness,
            Self::Drill => Kit::Drill,
            Self::Crimper => Kit::Crimper,
            _ => Kit::None,
        }
    }
}

impl Loot {
    pub fn kit(self) -> Kit {
        match self {
            Self::Wrench => Kit::Wrench,
            Self::Harness => Kit::Harness,
            Self::Drill => Kit::Drill,
            Self::Crimper => Kit::Crimper,
            _ => Kit::None,
        }
    }
}

/// How close one fixture is to breaking, from 0 to 1, and whether it has.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Works {
    pub wear: f32,
    pub broken: bool,
}

/// A tool on the floor. Nothing brings it home but somebody's hands.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LeftTool {
    pub kit: Kit,
    pub at: V2,
    pub wear: f32,
}

pub struct Workshop {
    pub rack: [u8; TOOLS],
    /// Only worn copies need a record. Hand out the freshest first.
    returned: [Vec<f32>; TOOLS],
    pub broken: Vec<Kit>,
    /// Repair kits on the rack, and collars that nobody has fitted yet.
    pub kits: u8,
    pub collars: u8,
    /// Lids whose gear the last crew tagged: the ones that hold a cell or a drill.
    pub cases: Vec<usize>,
}

impl Workshop {
    /// Deal the finds out among the shut lids. Every shift deals the same set, so luck decides which box
    /// has what and never whether it exists. How far in a box stands says what to hope for: tools where
    /// somebody was digging, cells in the back rooms, and one cell that was missed near the trunk.
    pub fn deal(map: &mut Map, nav: &Nav, mut rolls: Rng, crew: usize, cells: usize, awake: Awake) -> Self {
        // Shut a couple more lids for the wall spares. Even a full crew keeps all its cells,
        // heavy tools and collars. Favour the rooms where somebody left a job unfinished.
        let mut spare: Vec<_> = map.spare_lids(nav).collect();
        rolls.shuffle(&mut spare);
        spare.sort_by_cached_key(|&h| std::cmp::Reverse(map.rung(map.props[h].front(0.5))));
        let reserved = spare.len().min(2 * SPARE_PAIRS);
        let (tool_lids, bonus_lids) = spare.split_at_mut(reserved);
        for &h in tool_lids.iter() { map.props[h].used = false; }
        let mut lids: Vec<usize> = (0..map.props.len()).filter(|&h| map.props[h].can_be_case()).collect();
        rolls.shuffle(&mut lids);
        let rungs: Vec<usize> = lids.iter().map(|&h| map.rung(map.props[h].front(0.5))).collect();
        let mut finds = vec![None; lids.len()];
        // The first box still shut in the first of these rooms that has one.
        let mut put = |find: Loot, rooms: [usize; 3]| {
            if let Some(k) = rooms.iter().find_map(|&r| (0..lids.len()).find(|&k| rungs[k] == r && finds[k].is_none())) { finds[k] = Some(find); }
        };
        let (light, heavy) = (crew.div_ceil(CREW_PER_SET) as u8, crew.div_ceil(CREW_PER_HEAVY) as u8);
        // The last shift signed these out and never brought them back.
        let hung = if awake.has(Awake::FULL_WALL) { heavy } else { 0 };
        for _ in hung..heavy + LEFT_OUT {
            for tool in [Loot::Drill, Loot::Harness] { put(tool, [3, 2, 1]); }
        }
        for _ in 0..SPARE_PAIRS {
            for tool in [Loot::Wrench, Loot::Crimper] { put(tool, [3, 2, 1]); }
        }
        for k in 0..cells { put(Loot::Core, if k == 0 { [1, 2, 3] } else { [2, 3, 1] }); }
        for k in 0..lids.len() { put(if awake.has(Awake::SPARE_CANS) && k.is_multiple_of(2) { Loot::Can } else { Loot::Collar }, [1, 2, 3]); }
        let mut cases = vec![];
        for (h, find) in lids.iter().copied().zip(finds.into_iter().flatten()) {
            map.props[h].loot = find;
            if matches!(find, Loot::Core | Loot::Drill) {
                cases.push(h);
            }
        }
        cases.sort_unstable();
        // Deal the extra lids last so older recordings keep the same tools and cells.
        if awake.has(Awake::SALVAGE) {
            rolls.shuffle(bonus_lids);
            let mut personal = [0; SECTORS];
            for &h in bonus_lids.iter() {
                let sector = map.sector_at(map.props[h].pos);
                if personal[sector] == BOOSTS_PER_SECTOR { continue; }
                personal[sector] += 1;
                map.props[h].used = false;
                map.props[h].loot = Loot::Boost;
            }
        }
        Self { rack: [light, hung, hung, light], returned: Default::default(), broken: vec![], kits: KIT_START, collars: 0, cases }
    }

    pub fn available(&self, kit: Kit) -> u8 {
        if kit == Kit::None { 0 } else { self.rack[kit as usize - 1] }
    }

    pub(crate) fn hang(&mut self, kit: Kit, wear: f32) {
        if kit != Kit::None {
            let peg = kit as usize - 1;
            self.rack[peg] += 1;
            if wear > 0.0 {
                self.returned[peg].push(wear);
                self.returned[peg].sort_by(|a, b| b.total_cmp(a));
            }
        }
    }

    pub fn next_wear(&self, peg: usize) -> f32 {
        let tools = &self.returned[peg];
        if tools.len() < self.rack[peg] as usize { 0.0 } else { tools.last().copied().unwrap_or_default() }
    }

    pub fn exchange(&mut self, worn: Kit, wear: f32, bay: Kit) -> (Kit, f32) {
        self.hang(worn, wear);
        if worn == bay {
            return (Kit::None, 0.0);
        }
        let peg = bay as usize - 1;
        let next = self.next_wear(peg);
        if next > 0.0 { self.returned[peg].pop(); }
        self.rack[peg] -= 1;
        (bay, next)
    }

    /// A worn-out tool goes to the bench.
    pub fn snap(&mut self, kit: Kit) {
        if kit != Kit::None {
            self.broken.push(kit);
        }
    }

    pub fn rebuild(&mut self) -> Kit {
        let kit = self.broken.remove(0);
        self.hang(kit, 0.0);
        kit
    }
}

impl Sim {
    /// Corrosion and drilling share the same wear, including any left by the last owner.
    pub(crate) fn wear_tool(&mut self, i: usize, amount: f32) {
        let a = &mut self.actors[i];
        if !self.awake.has(Awake::TOOL_WEAR) || matches!(a.kit, Kit::None | Kit::Wrench) || a.torn() { return; }
        a.wear += amount;
        if a.wear < 1.0 { return; }
        if a.kit == Kit::Harness {
            return self.tear(i);
        }
        // A held drill must not switch to a pick or start another stage when the bit goes.
        if matches!(a.job, Job::Mine(_) | Job::Uproot(_)) && a.kit == Kit::Drill {
            a.job = Job::None;
            a.wait_release = true;
        }
        let kit = std::mem::take(&mut a.kit);
        a.wear = 0.0;
        let at = a.pos;
        self.shop.snap(kit);
        self.emit(What::KitLost, To::All, i as f32, kit as u8 as f32, at);
    }

    /// A shut container can imitate a gear tag anywhere one could really be.
    pub fn can_signal(&self, slot: usize) -> bool {
        let a = &self.actors[slot];
        self.awake.has(Awake::SALVAGE) && a.hidden() && a.disguise().can_be_case() && self.map.sector_at(a.pos) != BASE
    }

    /// Whether a sweep could get an answer from this prop, real or not.
    pub fn calling(&self, h: usize) -> bool {
        if h >= DISGUISED {
            self.actors.get(h - DISGUISED).is_some_and(|a| a.hidden() && a.calling && a.concentration >= CONCENTRATE)
        } else {
            self.awake.has(Awake::SALVAGE) && self.shop.cases.contains(&h) && !self.map.props[h].used
        }
    }

    pub(crate) fn signals(&self) -> impl Iterator<Item = usize> + '_ {
        self.shop.cases.iter().copied()
            .chain((0..self.actors.len()).map(|i| DISGUISED + i))
    }

    // ---- What breaks ----

    pub fn is_broken(&self, what: Station) -> bool {
        self.works[self.map.station(what)].broken
    }

    /// Whether a region's machine is whole, which is all it needs. It wants no cell and no grid.
    pub fn running(&self, sector: usize) -> bool {
        self.map.machine(sector).is_some_and(|s| !self.works[s].broken)
    }

    /// Whether a region's receptacle has been eaten through. The Shaft's never is.
    pub fn cradle_broken(&self, sector: usize) -> bool {
        self.map.receptacle(sector).is_some_and(|s| self.works[s].broken)
    }

    /// How many receptacles gas has left whole. An empty one still counts: it holds the grid up without lighting anything.
    pub fn cradles_whole(&self) -> usize {
        (0..SECTORS).filter(|&s| self.map.receptacle(s).is_some() && !self.cradle_broken(s)).count()
    }

    /// Whether a region's lamps have power: the grid is up, there is a cell in a whole cradle, and any strings of its own are whole.
    pub fn lamps_fed(&self, sector: usize) -> bool {
        !self.blackout() && !self.dark[sector] && !self.cradle_broken(sector) && self.map.strings(sector).is_none_or(|s| !self.works[s].broken)
    }

    /// Whether claws would do anything here. Only gas gets into a machine or a pipe, and the repair bench is a steel vise.
    pub fn live(&self, station: usize) -> bool {
        let at = &self.map.stations[station];
        self.sabotage <= 0.0 && match at.what {
            Station::KitBench => !self.works[station].broken,
            // Nobody gains by cutting a cable with nothing in it.
            Station::Strings => self.lamps_fed(at.sector),
            _ => false,
        }
    }

    pub fn can_cut(&self, i: usize, station: usize) -> bool {
        let at = self.map.stations[station].pos;
        let pos = self.actors[i].pos;
        self.live(station) && at.dist(pos) < SABOTAGE_REACH && self.map.sees(pos, at)
    }

    /// `by` is the hunter who tore it open, or `None` when gas got there first.
    pub(crate) fn wreck(&mut self, station: usize, by: Option<usize>) {
        if std::mem::replace(&mut self.works[station], Works { wear: 1.0, broken: true }).broken {
            return;
        }
        let (what, pos, sector) = {
            let s = &self.map.stations[station];
            (s.what, s.pos, s.sector)
        };
        if what == Station::Valve {
            self.gas.pipes[sector].leaking = true;
            self.emit(What::Rupture, To::All, sector as f32, 0.0, pos);
        } else if what == Station::Receptacle {
            // With the grid down there is nothing left for it to drag on.
            if !self.blackout() {
                self.shorted[sector] = true;
                self.emit(What::Shorted, To::All, sector as f32, 0.0, pos);
            }
        } else {
            self.emit(What::Sabotage, To::All, station as f32, by.map_or(-1.0, |i| i as f32), pos);
        }
        if by.is_some() {
            self.sabotage = SABOTAGE_COOLDOWN;
        }
    }

    /// Everything but the two benches also uses up the kit in the miner's hands.
    pub(crate) fn mend(&mut self, i: usize, station: usize) {
        self.works[station] = Works::default();
        let (pos, sector) = (self.map.stations[station].pos, self.map.stations[station].sector);
        match self.map.stations[station].what {
            Station::Bench | Station::KitBench => {}
            what => {
                self.actors[i].parts = false;
                if what == Station::Valve {
                    self.gas.pipes[sector].leaking = false;
                }
                if what == Station::Receptacle {
                    self.shorted[sector] = false;
                }
                // It stopped with a kit all but made.
                if what == Station::Machine && sector == MAINTENANCE {
                    self.made[sector] = 1.0;
                }
            }
        }
        self.emit(What::Repaired, To::All, i as f32, station as f32, pos);
    }

    /// What a miner could do at a fixture that breaks. Only the two
    /// benches can be mended without a kit, or nobody could ever make the next.
    pub(crate) fn offer_works(&self, i: usize, s: usize) -> Option<Job> {
        let (a, at) = (&self.actors[i], &self.map.stations[s]);
        let bench = matches!(at.what, Station::Bench | Station::KitBench);
        if self.works[s].broken {
            if at.what == Station::Valve && self.gas.pipes[at.sector].leaking {
                return (!a.burdened()).then_some(Job::Seal(s));
            }
            if at.what == Station::Receptacle && self.shorted[at.sector] {
                return (!a.burdened()).then_some(Job::Seal(s));
            }
            let tool = a.kit == Kit::Wrench || at.what == Station::Valve && a.kit == Kit::Crimper;
            let ready = tool && if bench { !a.laden() } else { a.parts };
            return ready.then_some(Job::Repair(s));
        }
        match at.what {
            Station::Bench if a.kit == Kit::Harness && a.wear >= HARNESS_SLACK && !a.laden() => Some(Job::Rebuild(s, Kit::Harness)),
            Station::Bench if a.kit != Kit::Crimper && !a.laden() => self.shop.broken.first().map(|&kit| Job::Rebuild(s, kit)),
            // Hang a kit back up, make another while there is a hook for it, or take one away.
            Station::KitBench if a.parts => (self.shop.kits < KIT_RACK).then_some(Job::Kit(s)),
            Station::KitBench if a.burdened() => None,
            Station::KitBench if a.kit == Kit::Crimper && self.shop.kits < KIT_RACK => Some(Job::Assemble(s)),
            Station::KitBench => (self.shop.kits > 0).then_some(Job::Kit(s)),
            Station::Valve if a.laden() => None,
            Station::Valve if self.shop.collars > 0 && !self.gas.pipes[at.sector].collar => Some(Job::Fit(s)),
            Station::Valve => (a.charges < self.tune().charges && self.gas.pipes[at.sector].tap >= 1.0).then_some(Job::Resupply(s)),
            _ => None,
        }
    }

    /// Whatever was in a lid. A tool goes on a suit that has none, or on the floor for whoever wants to change.
    pub(crate) fn salvage(&mut self, i: usize, loot: Loot, at: V2) {
        match loot {
            Loot::Boost => {
                let a = &mut self.actors[i];
                a.boost = SERVO_TIME;
                a.sweep.charge = (a.sweep.charge + 1.0).min(SWEEP_CHARGES as f32);
                // The private Loot receipt already went to the opener.
                return;
            }
            Loot::Empty | Loot::Core => {}
            Loot::Collar => self.shop.collars += 1,
            Loot::Can => {
                let full = self.tune().charges;
                if self.actors[i].charges < full { self.actors[i].charges = full } else { self.gas.pipes[BASE].tap += 1.0 }
            }
            _ if self.actors[i].kit == Kit::None => {
                (self.actors[i].kit, self.actors[i].wear) = (loot.kit(), 0.0);
            }
            _ => {
                let a = &self.actors[i];
                let floor = self.map.resolve(a.pos + V2::facing(a.yaw) * 0.45, 0.25, &[]);
                self.tools.push(LeftTool { kit: loot.kit(), at: floor, wear: 0.0 });
            }
        }
        self.emit(What::Salvaged, To::All, i as f32, loot as u8 as f32, at);
        // A tool you cannot wear or a collar for the crew still pays the searcher.
        // No roll here. A box has one prize and the finder's share, once.
        if !matches!(loot, Loot::Core | Loot::Can | Loot::Empty) {
            let a = &mut self.actors[i];
            let fuel = if a.fuel + CACHE_FUEL <= FUEL_MAX { CACHE_FUEL } else { 0.0 };
            if fuel > 0.0 { a.fuel += fuel } else { a.flares += 1 }
            self.emit(What::Provisioned, To::One(i), i as f32, fuel, at);
        }
    }

    /// How many copies of this find remain under shut lids.
    pub fn hidden_away(&self, tool: Loot) -> usize {
        self.map.props.iter().filter(|p| p.loot == tool && !p.used).count()
    }

    /// Whether this miner could put a tool on now: hands and hooks empty, and not another of what they wear unless it is sounder.
    pub(crate) fn fits(&self, i: usize, tool: &LeftTool) -> bool {
        let a = &self.actors[i];
        !a.carrying() && (a.kit != tool.kit || tool.wear < a.wear)
    }

    /// Put on a tool from the floor, and leave the old one in its place.
    pub(crate) fn change_tools(&mut self, i: usize, t: usize) {
        let LeftTool { kit, at, wear } = self.tools[t];
        let a = &mut self.actors[i];
        let old = LeftTool { kit: a.kit, at, wear: a.wear };
        (a.kit, a.wear) = (kit, wear);
        if old.kit == Kit::None { self.tools.swap_remove(t); } else { self.tools[t] = old; }
        self.emit(What::Equipped, To::All, i as f32, kit as u8 as f32, at);
    }

    /// Every machine that is whole does its one thing for the crew, and goes on doing it. The pump is in `gas.rs`.
    pub(crate) fn run_machines(&mut self) {
        for sector in PROCESSING..=QUARTERS {
            if !self.running(sector) { continue; }
            let every = match sector {
                PROCESSING if self.pressed < PRESS_ORE && self.lift == Lift::Waiting => PRESS_EVERY,
                MAINTENANCE if self.shop.kits < KIT_RACK && !self.is_broken(Station::KitBench) => LATHE_EVERY,
                REFINERY => {
                    let tank = &mut self.gas.pipes[BASE];
                    tank.tap = (tank.tap + STILL_RATE * DT).min(tank.holds.max(tank.tap));
                    continue;
                }
                // The dynamo in Quarters: see `run_clock`.
                _ => continue,
            };
            self.made[sector] += DT / every;
            if self.made[sector] < 1.0 { continue; }
            self.made[sector] = 0.0;
            let at = self.map.stations[self.map.machine(sector).unwrap()].pos;
            if sector == PROCESSING {
                self.pressed += 1;
                self.ore += 1;
            } else {
                self.shop.kits += 1;
            }
            self.emit(What::Made, To::All, -1.0, sector as f32, at);
        }
    }
}
