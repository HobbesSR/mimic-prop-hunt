//! What happened this shift: everyone's footprints, every hiding place, and how each miner was
//! caught. The report at the end and the words over a death both come from here.
//!
//! It watches a match and never touches one. Nothing here may draw from the RNG or change an actor.

use crate::map::*;
use crate::math::*;
use crate::sim::*;

/// Seconds between footprints on the report's map.
pub const FOOTPRINT: f32 = 0.5;
/// A miner who comes this close to a disguise, and then gets this far away again, walked past it.
const PASSING: f32 = 2.6;
const PASSED: f32 = 3.8;
pub const MAX_MINERS: usize = 8;

/// How a hiding spell finished, or how a hunter came at its victim.
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum End {
    /// Still set when the shift ended.
    Waiting = 0,
    /// Got up again. For a catch, it came on foot.
    Left = 1,
    /// Lunged out of the disguise.
    Sprang = 2,
    /// A miner reached into it.
    Opened = 3,
    /// A jet or mist took the disguise away.
    Stripped = 4,
}

/// One spell as a prop.
#[derive(Clone, Debug)]
pub struct Hide {
    pub slot: usize,
    pub prop: Prop,
    pub from: f32,
    pub to: f32,
    pub end: End,
    /// Scans it lied to, and a bit for each miner who was lied to.
    pub fooled: u32,
    pub trusted: u16,
    /// How often each miner walked past.
    pub passes: [u8; MAX_MINERS],
    /// Miners beside it now, and those who were already there when it settled.
    near: u16,
    already: u16,
}

/// What got a miner, told to that miner alone until the shift is over.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Fate {
    pub by: usize,
    pub kind: u8,
    pub used: bool,
    pub native: bool,
    pub how: End,
    pub waited: f32,
    /// Times anyone walked past it there, and how many of those were the victim.
    pub passes: u32,
    pub yours: u32,
    /// The victim scanned it, and it read clear.
    pub lied: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct Beat {
    pub time: f32,
    pub what: What,
    pub a: f32,
    pub b: f32,
    pub pos: V2,
}

/// x, z and what the actor was doing: -1 not here yet, 0 on their feet, 1 working or set,
/// 2 carrying a core or holding a miner, 3 caught or coated in spray, 4 gone.
type Step = [f32; 3];

#[derive(Clone, Debug, Default)]
pub struct Chronicle {
    pub tracks: Vec<Vec<Step>>,
    pub hides: Vec<Hide>,
    pub fates: Vec<Option<Fate>>,
    pub beats: Vec<Beat>,
    /// The hiding spell each actor is in the middle of.
    open: Vec<Option<usize>>,
    seen: u32,
    /// Hunters that have crossed a living miner's sight line, even in disguise.
    sighted: u16,
}

impl Chronicle {
    /// Look over the step that just finished.
    pub fn observe(&mut self, sim: &Sim) {
        let n = sim.actors.len();
        self.fates.resize(n, None);
        self.open.resize(n, None);
        let mut ends = [End::Left; 16];
        let heard = std::mem::replace(&mut self.seen, sim.event_seq);
        for e in sim.events.iter().filter(|e| e.seq > heard) {
            self.hear(e, sim.time, &mut ends);
        }
        for (i, a) in sim.actors.iter().enumerate() {
            if a.team == Team::Mimic && a.alive && self.sighted & (1 << i) == 0
                && let Some((j, _)) = sim.actors.iter().enumerate().find(|(j, m)| !m.escaped && sim.miner_sees(*j, i))
            {
                self.sighted |= 1 << i;
                self.beats.push(Beat { time: sim.time, what: What::FirstSight, a: i as f32, b: j as f32, pos: a.pos });
            }
            // Only the finished report can pair the two private readings. Never emit a live event.
            if a.sweep.tick == sim.tick && let Some(h) = a.sweep.source && h >= DISGUISED {
                self.beats.push(Beat {
                    time: sim.time, what: What::TagAnswered, a: i as f32, b: (h - DISGUISED) as f32, pos: a.sweep.origin,
                });
            }
            // A lid worked while folded starts the wait again.
            if a.hidden() && let Some(h) = self.open[i] && self.hides[h].prop.used != a.used {
                self.hides[h].end = End::Left;
                self.open[i] = None;
            }
            match (self.open[i], a.hidden()) {
                (None, true) => {
                    self.open[i] = Some(self.hides.len());
                    let already = Self::beside(sim, a.pos, PASSED);
                    self.hides.push(Hide {
                        slot: i,
                        prop: a.disguise(),
                        from: sim.time,
                        to: sim.time,
                        end: End::Waiting,
                        fooled: 0,
                        trusted: 0,
                        passes: [0; MAX_MINERS],
                        near: 0,
                        already,
                    });
                }
                (Some(h), true) => {
                    self.hides[h].to = sim.time;
                    // Nobody covers a metre in a tenth of a second.
                    if sim.tick.is_multiple_of(6) {
                        self.hides[h].watch(sim);
                    }
                }
                // Keep the opening for attribution but stop its clock at
                // the last disguised tick. A missed spring closes it too.
                (Some(_), false) if matches!(a.job, Job::Spring { .. }) => {}
                (Some(h), false) => {
                    self.hides[h].end = ends[i];
                    self.open[i] = None;
                }
                (None, false) => {}
            }
        }
        if sim.time >= self.tracks.iter().map(Vec::len).max().unwrap_or(0) as f32 * FOOTPRINT {
            self.tread(sim);
        }
    }

    fn hear(&mut self, e: &Event, time: f32, ends: &mut [End; 16]) {
        let (a, b) = (e.a as usize, e.b as usize);
        let mut b_told = e.b;
        match e.what {
            What::Snare => {
                ends[b] = End::Sprang;
                self.fates[a] = Some(self.fate(a, b, End::Sprang));
            }
            // A hundred on the hunter's slot marks a hand in the lid.
            What::Grapple if b >= 100 => {
                ends[b - 100] = End::Opened;
                self.fates[a] = Some(self.fate(a, b - 100, End::Opened));
            }
            What::Repelled | What::Misted => ends[a] = End::Stripped,
            What::Loot if a == Loot::Boost as usize => {
                if let To::One(opener) = e.to {
                    self.beats.push(Beat { time, what: What::Salvaged, a: opener as f32, b: e.a, pos: e.pos });
                }
            }

            What::Bluffed => {
                let To::One(m) = e.to else { return };
                b_told = m as f32;
                if let Some(h) = self.open[m] {
                    self.hides[h].fooled += 1;
                    self.hides[h].trusted |= 1 << a;
                }
            }
            _ => {}
        }
        let told = matches!(
            e.what,
            What::CoreFed | What::OreBanked | What::Grapple | What::Eaten | What::Freed | What::ScanMimic | What::Bluffed
                | What::KitLost | What::Rebuilt
                | What::Blackout | What::Sabotage | What::Relight | What::Act | What::LiftCalled | What::LiftHere | What::LiftGone
        );
        if told {
            self.beats.push(Beat { time, what: e.what, a: e.a, b: b_told, pos: e.pos });
        }
    }

    fn fate(&self, victim: usize, by: usize, how: End) -> Fate {
        let on_foot = Fate { by, kind: 0, used: false, native: true, how: End::Left, waited: 0.0, passes: 0, yours: 0, lied: false };
        let Some(h) = self.open[by].map(|h| &self.hides[h]) else { return on_foot };
        Fate {
            kind: h.prop.kind,
            used: h.prop.used,
            native: false,
            how,
            waited: h.to - h.from,
            passes: h.passes.iter().map(|&p| p as u32).sum(),
            yours: h.passes.get(victim).map_or(0, |&p| p as u32),
            lied: h.trusted & (1 << victim) != 0,
            ..on_foot
        }
    }

    /// The miners on their feet within `range` with nothing but air between, as bits.
    fn beside(sim: &Sim, pos: V2, range: f32) -> u16 {
        let here = |a: &Actor| a.team == Team::Miner && a.alive && !a.escaped && a.free() && a.pos.dist(pos) < range;
        sim.actors.iter().take(MAX_MINERS).enumerate().filter(|(_, a)| here(a) && sim.map.sees(pos, a.pos)).map(|(i, _)| 1 << i).sum()
    }

    fn tread(&mut self, sim: &Sim) {
        let before = self.tracks.first().map_or(0, Vec::len);
        self.tracks.resize_with(sim.actors.len(), || vec![[0.0, 0.0, -1.0]; before]);
        for (track, a) in self.tracks.iter_mut().zip(&sim.actors) {
            let doing = if !a.alive || a.escaped {
                4.0
            } else if a.team == Team::Mimic {
                if a.repelled > 0.0 { 3.0 } else if a.victim().is_some() { 2.0 } else { a.hidden() as u8 as f32 }
            } else if !a.free() {
                3.0
            } else if a.cells > 0 {
                2.0
            } else {
                (a.job.mechanism() != Focus::None) as u8 as f32
            };
            track.push([a.pos.x, a.pos.z, doing]);
        }
    }

    /// A flat run of floats for web/src/report.js, starting with a number no snapshot starts with.
    pub fn write(&self, sim: &Sim, out: &mut Vec<f32>) {
        let samples = self.tracks.first().map_or(0, Vec::len);
        out.clear();
        out.extend_from_slice(&[-1.0, FOOTPRINT, sim.time, self.tracks.len() as f32, samples as f32, self.hides.len() as f32, self.beats.len() as f32]);
        out.extend(self.tracks.iter().flatten().flatten());
        for (i, a) in sim.actors.iter().enumerate().take(self.tracks.len()) {
            write_fate(self.fates.get(i).copied().flatten().filter(|_| !a.alive), out);
        }
        for h in &self.hides {
            let p = &h.prop;
            out.extend_from_slice(&[h.slot as f32, p.kind as f32, p.tint as f32, p.used as u8 as f32, p.pos.x, p.pos.z, p.yaw]);
            out.extend_from_slice(&[h.from, h.to, h.end as u8 as f32, h.fooled as f32, h.trusted as f32]);
            out.extend(h.passes.iter().map(|&p| p as f32));
        }
        for b in &self.beats {
            out.extend_from_slice(&[b.time, b.what as u8 as f32, b.a, b.b, b.pos.x, b.pos.z]);
        }
    }
}

impl Hide {
    fn watch(&mut self, sim: &Sim) {
        let (close, around) = (Chronicle::beside(sim, self.prop.pos, PASSING), Chronicle::beside(sim, self.prop.pos, PASSED));
        let gone = self.near & !around;
        for (i, passes) in self.passes.iter_mut().enumerate() {
            *passes = passes.saturating_add((gone >> i & 1) as u8);
        }
        self.already &= around;
        self.near = self.near & around | close & !self.already;
    }
}

/// Nine floats. The killer's slot comes first, and -1 there means there is nothing to tell.
pub fn write_fate(fate: Option<Fate>, out: &mut Vec<f32>) {
    let Some(f) = fate else {
        out.extend_from_slice(&[-1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]);
        return;
    };
    let flag = |b: bool| b as u8 as f32;
    out.extend_from_slice(&[f.by as f32, f.kind as f32, flag(f.used), flag(f.native), f.how as u8 as f32, f.waited, f.passes as f32, f.yours as f32, flag(f.lied)]);
}
