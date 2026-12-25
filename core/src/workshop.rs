//! Tools, repair kits, and everything in the mine that breaks and is mended with them.
//! A tool occupies one peg, one suit or one place in the repair queue.
use crate::dormant::Awake;
use crate::map::{BASE, Loot, MAINTENANCE, Map, PROCESSING, QUARTERS, REFINERY, Station};
use crate::math::{Rng, V2};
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

pub struct Workshop {
    pub rack: [u8; TOOLS],
    /// Only worn copies need a record. Hand out the freshest first.
    returned: [Vec<f32>; TOOLS],
    pub broken: Vec<Kit>,
    /// Repair kits on the rack, and collars that nobody has fitted yet.
    pub kits: u8,
    pub collars: u8,
    /// Lids with a transmitter in them: the ones that hold a cell or a drill.
    pub cases: Vec<usize>,
}

impl Workshop {
    /// Deal the finds out among the shut lids. Every shift deals the same set, so luck decides
    /// where things are and never whether they exist.
    pub fn deal(map: &mut Map, seed: u32, crew: usize, cells: usize, awake: Awake) -> Self {
        // Keep the lottery out of the match random stream.
        let mut rolls = Rng::new(seed ^ 0x7483_2b0d);
        let copies = crew.div_ceil(CREW_PER_SET);
        let mut lids: Vec<usize> = (0..map.props.len()).filter(|&h| map.props[h].can_be_case()).collect();
        rolls.shuffle(&mut lids);
        let mut finds = vec![Loot::Core; cells];
        finds.extend(std::iter::repeat_n(Loot::Drill, copies));
        finds.extend([Loot::Wrench, Loot::Crimper, Loot::Harness]);
        while finds.len() < lids.len() {
            finds.push(if awake.has(Awake::SPARE_CANS) && finds.len().is_multiple_of(2) { Loot::Can } else { Loot::Collar });
        }
        let mut cases = vec![];
        for (h, find) in lids.into_iter().zip(finds) {
            map.props[h].loot = find;
            if matches!(find, Loot::Core | Loot::Drill) {
                cases.push(h);
            }
        }
        cases.sort_unstable();
        let n = copies as u8;
        Self { rack: [n, crew.div_ceil(CREW_PER_HARNESS) as u8, 0, n], returned: Default::default(), broken: vec![], kits: KIT_START, collars: 0, cases }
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

    /// A tool that gas has eaten through goes to the bench.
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
    /// A shut container can imitate a field case anywhere one could really be.
    pub fn can_signal(&self, slot: usize) -> bool {
        let a = &self.actors[slot];
        a.hidden() && a.disguise().can_be_case() && self.map.sector_at(a.pos) != BASE
    }

    pub fn calling(&self, h: usize) -> bool {
        if h >= DISGUISED {
            self.actors.get(h - DISGUISED).is_some_and(|a| a.hidden() && a.calling)
        } else {
            self.shop.cases.contains(&h) && !self.map.props[h].used
        }
    }

    pub fn hears_call(&self, at: V2, h: usize) -> bool {
        self.calling(h) && self.prop(h).is_some_and(|p| p.pos.dist(at) <= CASE_RANGE)
    }

    /// Audible signals for a listener. The two kinds have the same range
    /// and an identical position on the map, even round a corner.
    pub fn calls_at(&self, pos: V2) -> impl Iterator<Item = usize> + '_ {
        self.shop.cases.iter().copied()
            .chain((0..self.actors.len()).map(|i| DISGUISED + i))
            .filter(move |&h| self.hears_call(pos, h))
    }

    // ---- What breaks ----

    pub fn is_broken(&self, what: Station) -> bool {
        self.works[self.map.station(what)].broken
    }

    /// Whether a region's machine is whole, which is all it needs. It wants no cell and no grid.
    pub fn running(&self, sector: usize) -> bool {
        self.map.machine(sector).is_some_and(|s| !self.works[s].broken)
    }

    /// Whether a region's lamps have power: the grid is up, there is a cell in its cradle, and any strings of its own are whole.
    pub fn lamps_fed(&self, sector: usize) -> bool {
        self.clock > 0.0 && !self.dark[sector] && self.map.strings(sector).is_none_or(|s| !self.works[s].broken)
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
                // It stopped with a kit all but made.
                if what == Station::Machine && sector == MAINTENANCE {
                    self.made[sector] = 1.0;
                }
            }
        }
        self.emit(What::Repaired, To::All, i as f32, station as f32, pos);
    }

    /// What a miner could do at a fixture that breaks. Only a wrench mends one, and only the two
    /// benches can be mended without a kit, or nobody could ever make the next.
    pub(crate) fn offer_works(&self, i: usize, s: usize) -> Option<Job> {
        let (a, at) = (&self.actors[i], &self.map.stations[s]);
        let bench = matches!(at.what, Station::Bench | Station::KitBench);
        if self.works[s].broken {
            if at.what == Station::Valve && self.gas.pipes[at.sector].leaking {
                return (!a.burdened()).then_some(Job::Seal(s));
            }
            let ready = a.kit == Kit::Wrench && if bench { !a.laden() } else { a.parts };
            return ready.then_some(Job::Repair(s));
        }
        match at.what {
            Station::Bench if a.kit == Kit::Harness && a.wear >= HARNESS_SLACK && !a.laden() => Some(Job::Rebuild(s, Kit::Harness)),
            Station::Bench if !a.laden() => self.shop.broken.first().map(|&kit| Job::Rebuild(s, kit)),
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

    /// Whatever was in a lid: into empty hands if it fits them, or up on the wall for the crew.
    pub(crate) fn salvage(&mut self, i: usize, loot: Loot, at: V2) {
        // The last shift packed its other harness away because it had come apart.
        let wear = if loot == Loot::Harness { 1.0 } else { 0.0 };
        match loot {
            Loot::Empty | Loot::Core => {}
            Loot::Collar => self.shop.collars += 1,
            Loot::Can => {
                let full = self.tune().charges;
                if self.actors[i].charges < full { self.actors[i].charges = full } else { self.gas.pipes[BASE].tap += 1.0 }
            }
            _ if self.actors[i].kit == Kit::None => {
                (self.actors[i].kit, self.actors[i].wear) = (loot.kit(), wear);
            }
            _ => self.shop.hang(loot.kit(), wear),
        }
        self.emit(What::Salvaged, To::All, i as f32, loot as u8 as f32, at);
    }

    /// How many drills are still out there under a lid. Every shift hides the same number.
    pub fn drills_hidden(&self) -> usize {
        self.map.props.iter().filter(|p| p.loot == Loot::Drill && !p.used).count()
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
