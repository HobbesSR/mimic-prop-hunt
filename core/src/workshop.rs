//! A tool occupies one peg, one suit or one place in the repair queue.
//! The case transmitter is independent of what's inside a lid.
use crate::map::{BASE, Map, SECTORS, Station};
use crate::math::{Rng, V2};
use crate::sim::{DISGUISED, Lift, Sim, To, What};
use crate::tuning::*;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(u8)]
pub enum Kit {
    #[default]
    None,
    Wrench,
    Harness,
    Drill,
}

impl Station {
    pub fn kit(self) -> Kit {
        match self {
            Self::Wrench => Kit::Wrench,
            Self::Harness => Kit::Harness,
            Self::Drill => Kit::Drill,
            _ => Kit::None,
        }
    }
}

pub struct Workshop {
    pub rack: [u8; 3],
    /// Only damaged copies need a record. Hand out the freshest first.
    returned: [Vec<f32>; 3],
    pub broken: Vec<Kit>,
    pub unfound: u8,
    pub cases: Vec<usize>,
}

impl Workshop {
    pub fn new(map: &Map, seed: u32, crew: usize) -> Self {
        // Keep the lottery out of the match random stream. A marked lid
        // can have the key, and finding one doesn't rule out a second.
        let mut rolls = Rng::new(seed ^ 0x7483_2b0d);
        let mut cases = Vec::new();
        for s in 1..SECTORS {
            let mut boxes: Vec<usize> = map.props.iter().enumerate()
                .filter(|(_, p)| p.can_be_case() && map.sector_at(p.pos) == s)
                .map(|(h, _)| h).collect();
            rolls.shuffle(&mut boxes);
            cases.extend(boxes.into_iter().take(1 + rolls.chance(SECOND_CASE) as usize));
        }
        let copies = crew.div_ceil(CREW_PER_SET) as u8;
        Self { rack: [copies, copies, 0], returned: Default::default(), broken: vec![], unfound: copies, cases }
    }

    pub fn available(&self, kit: Kit) -> u8 {
        if kit == Kit::None { 0 } else { self.rack[kit as usize - 1] }
    }

    fn hang(&mut self, kit: Kit, wear: f32) {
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

    pub fn recover(&mut self, kit: Kit) {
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

    pub fn live_line(&self, sector: usize) -> bool {
        self.lift == Lift::Waiting && self.fault.is_none() && self.sabotage <= 0.0
            && !self.grounded[sector] && !self.dark[sector] && self.power[sector] > 0.05
    }

    pub fn can_cut(&self, i: usize, station: usize) -> bool {
        let s = &self.map.stations[station];
        let pos = self.actors[i].pos;
        s.what == Station::Machine && self.live_line(s.sector)
            && s.pos.dist(pos) < SABOTAGE_REACH && self.map.sees(pos, s.pos)
    }

    pub(crate) fn ground(&mut self, i: usize, sector: usize, at: V2) {
        self.grounded[sector] = true;
        if self.fault == Some(sector) {
            self.fault = None;
            self.sabotage = SABOTAGE_COOLDOWN;
            self.emit(What::Repaired, To::All, i as f32, sector as f32, at);
        }
    }

    pub(crate) fn salvage(&mut self, i: usize, h: usize) {
        let at = self.map.props[h].pos;
        self.ground(i, self.map.sector_at(at), at);
        let found = if self.shop.unfound > 0 {
            self.shop.unfound -= 1;
            self.shop.recover(Kit::Drill);
            Kit::Drill
        } else {
            self.stock += CASE_STOCK;
            Kit::None
        };
        self.emit(What::Salvaged, To::All, i as f32, found as u8 as f32, at);
    }
}
