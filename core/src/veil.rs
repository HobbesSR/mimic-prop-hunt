//! What a match on a server keeps from the browsers of the crew. See docs/15.1-private-matches.md.
//!
//! A miner may be told what somebody standing there, with a perfect memory, could have seen and heard. So a real prop
//! and a copy of it are the same row under numbers that mean nothing, sent on the same test, and a noise from behind
//! rock comes from near where it was made.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::f32::consts::{PI, TAU};

use crate::map::{Map, Prop, TILE, TX};
use crate::math::*;
use crate::sim::*;
use crate::tuning::*;

/// Shown numbers start here, out of the way of the handles that hunters are given.
const SHOWN: u32 = 2000;
/// Every whole number up to this is exact in a float.
const EXACT: u32 = 1 << 23;
/// Shell numbers are indexed by actor slot, including the miners before the hive.
const SLOTS: usize = 16;
/// Steps to either side of a pair of eyes that also count, so that nothing appears late as somebody rounds a corner.
const LEAN: f32 = 1.5;
/// A hunter's camera swings about behind it.
const SWING: f32 = 4.5;

pub struct Veil {
    secret: [u64; 2],
    numbers: Rng,
    taken: HashSet<u32>,
    /// The number of every real prop by handle, and of the shell in each slot.
    props: Vec<u32>,
    shells: [u32; SLOTS],
    /// The real props in view from each tile that somebody has stood on. None of them ever moves.
    views: RefCell<HashMap<(usize, bool), Vec<bool>>>,
    /// Events each slot has been told of.
    told: RefCell<HashMap<usize, u32>>,
}

impl Veil {
    pub fn new(secret: [u64; 2], map: &Map) -> Self {
        let mut veil = Self {
            secret, numbers: Rng::keyed(secret, 2), taken: HashSet::new(), props: vec![], shells: [0; SLOTS],
            views: RefCell::default(), told: RefCell::default(),
        };
        // Everybody knows the cradles, so they keep the handles they have.
        let fixed = map.fixed_props();
        veil.props = (0..map.props.len()).map(|h| if h < fixed { h as u32 } else { veil.fresh() }).collect();
        veil.shells = std::array::from_fn(|_| veil.fresh());
        veil
    }

    fn fresh(&mut self) -> u32 {
        loop {
            let n = SHOWN + self.numbers.next() % (EXACT - SHOWN);
            if self.taken.insert(n) { return n; }
        }
    }

    /// A hunter that settles is a prop nobody has seen before.
    pub fn renumber(&mut self, slot: usize) {
        self.shells[slot % SLOTS] = self.fresh();
    }

    pub fn shown(&self, h: usize) -> usize {
        let known = if h >= DISGUISED { self.shells.get(h - DISGUISED) } else { self.props.get(h) };
        known.map_or(h, |&n| n as usize)
    }

    /// The next number for an event that this slot is about to hear of, or the last one it had.
    pub fn count(&self, slot: usize, one_more: bool) -> u32 {
        let mut told = self.told.borrow_mut();
        let n = told.entry(slot).or_default();
        *n += one_more as u32;
        *n
    }

    /// Where a noise from behind rock seems to come from. The same place always strays the same way, so that
    /// hearing it again tells nobody more.
    fn stray(&self, map: &Map, ear: V2, at: V2) -> V2 {
        let place = ((at.x / BLUR) as i32, (at.z / BLUR) as i32);
        let near = |k: u32| {
            let roll = keyed_hash(&(self.secret, 3, place, k));
            let unit = |bits: u64| (bits & 0xffff) as f32 / 65535.0;
            at + V2::facing(unit(roll) * TAU - PI) * lerp(BLUR * 0.3, BLUR, unit(roll >> 16))
        };
        // It must not come out into the open, or it would sound as if it were in the room.
        (0..8).map(near).find(|&p| !clear(map, ear, p, 0.05)).unwrap_or(near(0))
    }
}

fn clear(map: &Map, from: V2, to: V2, short: f32) -> bool {
    let ray = to - from;
    let len = ray.len();
    len < 0.1 || map.cast(from, ray.norm(), len) >= len - short
}

/// Whether anything at a place could be in the picture for eyes near here, erring towards yes. Rock alone counts.
struct Eyes {
    from: V2,
    lean: Vec<V2>,
}

impl Eyes {
    fn at(map: &Map, p: V2, hunter: bool) -> Self {
        let step = if hunter { SWING } else { LEAN };
        let lean = (0..8).map(|k| {
            let dir = V2::facing(k as f32 * PI / 4.0);
            p + dir * (map.cast(p, dir, step + 0.2) - 0.2).max(0.0)
        }).chain([p]).collect();
        Self { from: p, lean }
    }

    fn see(&self, map: &Map, at: V2) -> bool {
        self.from.dist(at) < SHADOW || self.lean.iter().any(|&eye| {
            let side = (at - eye).norm().perp();
            [0.0, 1.0, -1.0].iter().any(|k| clear(map, eye, at + side * *k, 1.2))
        })
    }
}

/// One prop as a player is told of it: its number, kind, tint, lid, place, turn and tag.
pub type Row = [f32; 8];

/// The caller chooses the number and turn a viewer may see. Both views use the same field order.
pub(crate) fn prop_row(number: f32, p: &Prop, yaw: f32, tag: f32) -> Row {
    [number, p.kind as f32, p.tint as f32, p.used as u8 as f32, p.pos.x, p.pos.z, yaw, tag]
}

/// What one player in a private match may be told at this moment.
pub struct View<'a> {
    sim: &'a Sim,
    veil: &'a Veil,
    slot: usize,
    miner: bool,
    /// Whoever this player is looking through, and the same places on the grid that decides what is in view.
    eyes: &'a [V2],
    stands: Vec<Eyes>,
}

impl<'a> View<'a> {
    pub fn new(sim: &'a Sim, veil: &'a Veil, slot: usize, eyes: &'a [V2]) -> Self {
        let miner = sim.actors[slot].team == Team::Miner;
        // Real props and copies are judged from the same spot, or a copy could appear a step early.
        let stands = eyes.iter().map(|&p| Eyes::at(&sim.map, stand(&sim.map, p), !miner)).collect();
        Self { sim, veil, slot, miner, eyes, stands }
    }

    pub fn sees(&self, at: V2) -> bool {
        self.stands.iter().any(|eyes| eyes.see(&self.sim.map, at))
    }

    /// The name this player knows a prop by.
    pub fn name(&self, h: usize) -> f32 {
        if self.miner { self.veil.shown(h) as f32 } else { h as f32 }
    }

    /// Every prop in view, real or not, in an order that says nothing. A hunter is told of the whole hive as well.
    pub fn props(&self) -> Vec<Row> {
        let (map, fixed) = (&self.sim.map, self.sim.map.fixed_props());
        let mut views = self.veil.views.borrow_mut();
        let mut seen = vec![false; map.props.len()];
        for (at, eyes) in self.eyes.iter().zip(&self.stands) {
            let view = views.entry((Map::tile(*at), self.miner)).or_insert_with(|| map.props.iter().map(|p| eyes.see(map, p.pos)).collect());
            for (s, v) in seen.iter_mut().zip(view) { *s |= *v; }
        }
        let row = |h: usize, p: &Prop, tag: f32| prop_row(self.name(h), p, wrap_angle(p.yaw), tag);
        let mut rows: Vec<Row> = (fixed..map.props.len()).filter(|&h| seen[h]).map(|h| row(h, &map.props[h], 0.0)).collect();
        rows.extend(self.sim.actors.iter().enumerate()
            .filter(|(_, a)| a.hidden() && (!self.miner || a.tag > 0.0 || self.sees(a.pos)))
            .map(|(m, a)| row(DISGUISED + m, &a.disguise(), a.tag)));
        rows.sort_by(|a, b| a[0].total_cmp(&b[0]));
        rows
    }

    /// An event as this player hears of it, if they do. Hunters hear it as it was.
    pub fn hears(&self, e: &Event, shown: &[usize], props: &[Row]) -> Option<Event> {
        let mut e = *e;
        let whose = |a: f32| if shown.contains(&(a as usize)) { a } else { -1.0 };
        let ear = *self.eyes.iter().min_by(|a, b| a.dist(e.pos).total_cmp(&b.dist(e.pos)))?;
        if !self.miner { return Some(e); }
        match e.what {
            What::Skitter | What::SetDown | What::GetUp | What::Morph | What::Sonar | What::Seared => {
                if ear.dist(e.pos) > EARSHOT { return None; }
                e.a = whose(e.a);
                if !clear(&self.sim.map, ear, e.pos, 0.3) { e.pos = self.veil.stray(&self.sim.map, ear, e.pos); }
            }
            What::Sabotage => e.b = whose(e.b),
            What::Shoved | What::WallHit | What::Dazzled | What::WallPin => {
                if ear.dist(e.pos) > EARSHOT { return None; }
                e.b = whose(e.b);
                if !clear(&self.sim.map, ear, e.pos, 0.3) { e.pos = self.veil.stray(&self.sim.map, ear, e.pos); }
            }
            // Whom the crew doubts is their own business until they say so.
            What::ScanStart if e.a as usize != self.slot => {
                if ear.dist(e.pos) > EARSHOT { return None; }
                e.b = -1.0;
            }
            What::ScanStart | What::Loot => e.b = self.name(e.b as usize),
            What::ScanClear => e.a = self.name(e.a as usize),
            What::Twitch => {
                e.a = self.name(e.a as usize);
                if !props.iter().any(|p| p[0] == e.a) { return None; }
            }
            _ => {}
        }
        Some(e)
    }
}

/// A place to look from for everybody on this tile, clear of the rock.
fn stand(map: &Map, p: V2) -> V2 {
    let tile = Map::tile(p);
    let mut at = v2((tile % TX) as f32 + 0.5, (tile / TX) as f32 + 0.5) * TILE;
    for _ in 0..3 {
        let gap = WALK_RADIUS - map.sd(at);
        if gap > 0.0 { at += map.normal(at) * gap; }
    }
    at
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dormant::Awake;
    use crate::map::{BASE, KINDS, LIFT, Loot, Prop, TZ};
    use crate::snapshot::{FIXED_FIELDS, HEAD, write};

    const SECRET: [u64; 2] = [0x5eed_0fa1_1000_0001, 0x0dd5_0f7e_1100_0002];
    const TOOLBOX: u8 = 3;
    const SCANNER: usize = 0;
    const HUNTER: usize = 2;
    /// What a miner with no scanner is told after the seams: burst pipes, spare tools, no sonar, and their own sweep.
    const TAIL: usize = 18;

    fn shift(secret: [u64; 2]) -> Sim {
        waking(secret, Awake::PLAYED)
    }

    fn waking(secret: [u64; 2], awake: Awake) -> Sim {
        let mut sim = Sim::private(42, secret, 2, 1, awake).unwrap();
        sim.actors.iter_mut().for_each(|a| a.human = true);
        sim
    }

    fn told(sim: &Sim, slot: usize, after: u32) -> Vec<f32> {
        let mut out = vec![];
        write(sim, slot, after, &mut out);
        out
    }

    /// Fold a hunter up here, for so long that nothing shakes it.
    fn hide(sim: &mut Sim, at: V2, kind: u8, tint: u8) {
        let a = &mut sim.actors[HUNTER];
        (a.native, a.kind, a.tint, a.used, a.pos, a.body, a.set, a.setting, a.sat) = (false, kind, tint, false, at, 0.3, 1.0, true, STILL_AFTER + 1.0);
    }

    fn floor(sim: &Sim, fits: impl Fn(V2) -> bool) -> V2 {
        (0..TX * TZ).map(|i| v2((i % TX) as f32, (i / TX) as f32) * TILE).find(|&p| sim.map.sd(p) > 1.0 && fits(p)).unwrap()
    }

    /// The same moment with a real toolbox on a spot, and with a copy of it there instead.
    fn pair(awake: Awake) -> ([Sim; 2], V2) {
        let mut sims = [waking(SECRET, awake), waking(SECRET, awake)];
        let spot = floor(&sims[0], |p| {
            let mut bare = p.dist(LIFT) > 25.0;
            sims[0].map.near(p, 4.0, |_, _| bare = false);
            bare && sims[0].map.cast(p, v2(0.0, 1.0), 9.5) >= 9.5
                && sims[0].map.stations.iter().all(|s| s.pos.dist(p) > 4.0) && sims[0].map.veins.iter().all(|v| v.pos.dist(p) > 4.0)
        });
        let away = floor(&sims[0], |p| p.dist(spot) > EARSHOT + 12.0 && p.dist(LIFT) > 12.0);
        let [real, copy] = &mut sims;
        let number = copy.veil.as_ref().unwrap().shells[HUNTER];
        real.map.add_prop(Prop { kind: TOOLBOX, tint: 1, pos: spot, yaw: 0.3, loot: Loot::Empty, used: false }, &mut vec![]);
        real.veil.as_mut().unwrap().props.push(number);
        real.veil.as_mut().unwrap().shells[HUNTER] = number + 1;
        hide(real, away, TOOLBOX, 1);
        hide(copy, spot, TOOLBOX, 1);
        for sim in &mut sims {
            sim.actors[SCANNER].pos = spot + v2(0.0, 9.0);
            sim.actors[1].pos = LIFT;
        }
        (sims, spot)
    }

    #[test]
    fn a_copy_and_the_real_thing_are_told_alike_up_to_the_last_pull() {
        let (mut sims, spot) = pair(Awake::PLAYED);
        let mut seen = [0, 0];
        let (mut scanned, mut searched, mut bumped) = (false, false, false);
        for tick in 0..60 * 16 {
            for sim in &mut sims {
                let a = &sim.actors[SCANNER];
                // Up to it, a scan at arm's length, then the bolt, following the track wherever it goes.
                let to = a.work.track[(a.work.stop + 1).min(a.work.last)] - a.work.hand;
                let (buttons, mx, mz) = match tick {
                    0..=359 => (0, clamp((spot.x - a.pos.x) * 3.0, -1.0, 1.0), 1.0),
                    360..=599 => (btn::ALT, 0.0, 0.0),
                    600..=602 => (0, 0.0, 0.0),
                    _ => (btn::USE | btn::HAND, to.norm().x, to.norm().z),
                };
                sim.steer(SCANNER, Input { seq: tick, buttons, mx, mz, yaw: 0.0, pitch: if tick < 360 { -0.3 } else { -1.0 } });
                sim.actors[HUNTER].needle = 0.0;
                sim.step();
            }
            let mut views: Vec<Vec<f32>> = sims.iter().zip(&seen).map(|(sim, &after)| told(sim, SCANNER, after)).collect();
            for ((view, sim), seen) in views.iter_mut().zip(&sims).zip(&mut seen) {
                scanned |= sim.events.iter().any(|e| e.what == What::ScanClear);
                *seen = sim.event_seq;
                // Only chance decides whether a trace shivers, so that one number may differ.
                let (events, at) = (view[29] as usize, view.len() - TAIL - sim.map.veins.len() - sim.map.fixed_props().div_ceil(24));
                for row in view[at - events * 6..at].chunks_mut(6).filter(|row| row[1] == What::ScanClear as u8 as f32) { row[3] = 0.0; }
            }
            assert_eq!(views[0], views[1], "step {tick}");
            bumped |= tick < 360 && sims[0].actors[SCANNER].pos.dist(spot) < 0.8;
            let work = &sims[0].actors[SCANNER].work;
            searched |= matches!(sims[0].actors[SCANNER].job, Job::Search(_));
            if work.last > 0 && work.stop + 1 == work.last { break; }
        }
        assert!(scanned && searched && bumped, "scanned {scanned}, searched {searched}, bumped {bumped}");
        assert_eq!(sims[0].actors[SCANNER].fear, sims[1].actors[SCANNER].fear);
        assert_eq!(sims[0].actors[SCANNER].work.stop + 1, sims[0].actors[SCANNER].work.last, "it got as far as the last pull");
    }

    #[test]
    fn a_sweep_hears_a_false_tag_as_it_would_a_real_one() {
        let (mut sims, spot) = pair(Awake::SALVAGE);
        let [real, copy] = &mut sims;
        real.shop.cases = vec![real.map.props.len() - 1];
        copy.shop.cases.clear();
        (copy.actors[HUNTER].calling, copy.actors[HUNTER].concentration) = (true, CONCENTRATE);
        let mut answers = 0;
        for tick in 0..240 {
            for sim in &mut sims {
                let buttons = if tick == 60 || tick == 180 { btn::SWEEP } else { 0 };
                // Between the two readings the scanner walks past.
                sim.steer(SCANNER, Input { seq: tick, buttons, mx: 1.0, ..Input::default() });
                sim.actors[HUNTER].needle = 0.0;
                sim.step();
            }
            assert_eq!(told(&sims[0], SCANNER, 0), told(&sims[1], SCANNER, 0), "step {tick}, by the prop at {spot:?}");
            answers += (sims[0].actors[SCANNER].sweep.tick == sims[0].tick && sims[0].actors[SCANNER].sweep.bearing.is_some()) as u32;
        }
        assert_eq!(answers, 2, "both sweeps found a tag");
        assert!(sims[1].actors[HUNTER].answered > 0, "and one of them was the hunter's");

        // Even after the dial fades, compare the two private views on every pull.
        // The identical region stays on the suit until this miner opens the lid.
        for sim in &mut sims {
            sim.actors[SCANNER].pos = spot + v2(0.0, 1.0);
        }
        for tick in 240..1200 {
            for sim in &mut sims {
                let work = sim.actors[SCANNER].work;
                let to = (work.track[(work.stop + 1).min(work.last)] - work.hand).norm();
                let buttons = if tick < 240 + (READING_TIME / DT) as u32 { 0 } else { btn::USE | btn::HAND };
                sim.steer(SCANNER, Input { seq: tick, buttons, mx: to.x, mz: to.z, yaw: 0.0, pitch: -0.85 });
                sim.step();
            }
            if sims[0].map.props.last().unwrap().used { break; }
            let view = told(&sims[0], SCANNER, 0);
            assert_eq!(view, told(&sims[1], SCANNER, 0), "step {tick}");
            assert_eq!((view[HEAD + 5 + 35] as usize >> 11) & 7, sims[0].map.sector_at(spot) + 1);
        }
        assert_eq!(sims[1].actors[SCANNER].held, Held::Grappled(HUNTER));
        for (sim, trap) in sims.iter().zip([0.0, 1.0]) {
            let matches: Vec<_> = sim.events.iter().filter(|e| e.what == What::TagMatched).collect();
            assert_eq!(matches.len(), 1);
            assert_eq!((matches[0].to, matches[0].b), (To::One(SCANNER), trap));
            assert_eq!(sim.actors[SCANNER].sweep.region(&sim.map), None);
        }
    }

    #[test]
    fn nothing_tells_a_miner_of_a_hunter_out_of_sight() {
        let mut sims = [shift(SECRET), shift(SECRET)];
        let me = LIFT + v2(0.0, 5.0);
        let far = floor(&sims[0], |p| p.dist(me) > EARSHOT + 4.0);
        let farther = floor(&sims[0], |p| p.dist(me) > EARSHOT + 4.0 && p.dist(far) > 6.0);
        for (sim, at) in sims.iter_mut().zip([far, farther]) {
            sim.actors[SCANNER].pos = me;
            hide(sim, at, TOOLBOX, 1);
        }
        assert_eq!(told(&sims[0], SCANNER, 0), told(&sims[1], SCANNER, 0));
        // It gets up, walks about and calls to the others. None of that reaches the crew, not even as a gap in the numbers.
        let before = told(&sims[0], SCANNER, sims[0].event_seq);
        let from = sims[0].event_seq;
        for what in [What::GetUp, What::Skitter, What::Sonar, What::SetDown] { sims[0].emit(what, To::All, HUNTER as f32, 0.0, far); }
        sims[0].emit(What::Bluffed, To::One(HUNTER), 1.0, 0.0, far);
        assert_eq!(told(&sims[0], SCANNER, from), before);
    }

    #[test]
    fn an_exposed_hunter_shows_through_rock_until_the_tag_fades() {
        let mut sim = shift(SECRET);
        let me = LIFT + v2(0.0, 5.0);
        // Out of sight, once within the reach of a lamp and once at the other end of the mine.
        let shut = |sim: &Sim, p: V2| !Eyes::at(&sim.map, stand(&sim.map, me), false).see(&sim.map, p);
        let close = floor(&sim, |p| (SHADOW + 2.0..25.0).contains(&p.dist(me)) && shut(&sim, p));
        let far = floor(&sim, |p| p.dist(me) > EARSHOT && shut(&sim, p));
        sim.actors[SCANNER].pos = me;
        for at in [close, far] {
            sim.actors[HUNTER].pos = at;
            // On its legs it is one more actor, after the two miners.
            for (tag, actors) in [(0.0, 2.0), (1.0, 3.0), (0.0, 2.0)] {
                sim.actors[HUNTER].tag = tag;
                assert_eq!(told(&sim, SCANNER, 0)[24], actors, "roaming {:.0} m off with a tag of {tag}", at.dist(me));
            }
            // Folding up behind the rock changes how it is listed, and not whether.
            let props = told(&sim, SCANNER, 0)[25];
            hide(&mut sim, at, TOOLBOX, 1);
            for (tag, more) in [(0.0, 0.0), (1.0, 1.0)] {
                sim.actors[HUNTER].tag = tag;
                let view = told(&sim, SCANNER, 0);
                assert_eq!((view[24], view[25]), (2.0, props + more), "folded {:.0} m off with a tag of {tag}", at.dist(me));
            }
            let a = &mut sim.actors[HUNTER];
            (a.set, a.setting, a.sat) = (0.0, false, 0.0);
        }
    }

    #[test]
    fn a_noise_from_behind_rock_is_nearly_where_it_was_and_in_the_open_exactly() {
        let sim = shift(SECRET);
        let (map, veil) = (&sim.map, sim.veil.as_ref().unwrap());
        let ear = LIFT + v2(0.0, 5.0);
        let eyes = [ear];
        let view = View::new(&sim, veil, SCANNER, &eyes);
        let (mut open, mut shut) = (0, 0);
        for i in (0..TX * TZ).step_by(37) {
            let pos = v2((i % TX) as f32, (i / TX) as f32) * TILE;
            if map.sd(pos) < 0.5 { continue; }
            let e = Event { seq: 1, what: What::SetDown, to: To::All, a: HUNTER as f32, b: 0.0, pos, loss: None };
            let Some(heard) = view.hears(&e, &[], &[]) else { assert!(pos.dist(ear) > EARSHOT); continue };
            assert_eq!(heard.a, -1.0, "nobody hears which hunter it was");
            if clear(map, ear, pos, 0.3) {
                assert_eq!(heard.pos, pos);
                open += 1;
            } else {
                let off = heard.pos.dist(pos);
                assert!((0.3..=BLUR + 0.01).contains(&off), "{off} m off");
                assert_eq!(view.hears(&e, &[], &[]).unwrap().pos, heard.pos, "listening again tells no more");
                shut += 1;
            }
        }
        assert!(open > 10 && shut > 50, "{open} in the open and {shut} behind rock");
    }

    #[test]
    fn a_clear_scan_never_settles_it() {
        // Every pairing of a shiver and a calm scanner turns up over real props and copies alike.
        let (mut sims, _) = pair(Awake::PLAYED);
        let mut tally = [[0; 2]; 2];
        for (sim, tally) in sims.iter_mut().zip(&mut tally) {
            sim.actors[SCANNER].pos.z -= 6.5;
            for round in 0..60 {
                sim.rng = Rng::new(round);
                sim.events.clear();
                (sim.actors[SCANNER].fear, sim.actors[SCANNER].fuel) = (30.0, FUEL_MAX);
                for tick in 0..480 {
                    // Later acts take longer over a scan.
                    // Whoever plays the hunter holds its breath perfectly.
                    sim.actors[HUNTER].needle = 0.0;
                    let buttons = if tick < 2 { 0 } else { btn::ALT };
                    sim.steer(SCANNER, Input { seq: tick, buttons, yaw: 0.0, pitch: -0.45, ..Input::default() });
                    let fear = sim.actors[SCANNER].fear;
                    sim.step();
                    if let Some(e) = sim.events.iter().find(|e| e.what == What::ScanClear) {
                        tally[e.b as usize] += 1;
                        assert!(sim.actors[SCANNER].fear <= (fear - SCAN_CALM).max(0.0) + 0.5, "both calm the scanner");
                        break;
                    }
                }
            }
        }
        let [real, copy] = tally;
        assert_eq!((real[0] + real[1], copy[0] + copy[1]), (60, 60));
        assert!(real[1] > 5 && real[1] < 30, "an honest trace shivers now and then: {real:?}");
        assert!(copy[0] > 5 && copy[0] < 30, "and a bluff can hide it: {copy:?}");
    }

    #[test]
    fn a_browser_is_told_neither_the_furniture_nor_the_finds() {
        let sims = [shift(SECRET), shift([1, 2])];
        let boxes = |sim: &Sim| sim.map.props.iter().skip(sim.map.fixed_props()).map(|p| (p.pos.x.to_bits(), p.pos.z.to_bits())).collect::<HashSet<_>>();
        assert!(boxes(&sims[0]).is_disjoint(&boxes(&sims[1])), "the seed says nothing of where a box stands");
        assert_eq!(sims[0].map.sdf, sims[1].map.sdf, "and all there is to know of the rock");
        let sim = &sims[0];
        let outline = Sim::outline(42, &sim.map.plan(), 2, 1, Awake::PLAYED).unwrap();
        assert_eq!(outline.map.plan(), sim.map.plan());
        assert_eq!(outline.map.props.len(), sim.map.fixed_props());
        assert_eq!((&outline.map.cradles, &outline.map.sockets), (&sim.map.cradles, &sim.map.sockets));
        assert!(Sim::outline(42, &sim.map.plan()[..40], 2, 1, Awake::PLAYED).is_none(), "half a plan is no plan");
        // From the first moment, whatever a miner is told of stands where they could see it.
        let view = told(sim, SCANNER, 0);
        let props = view[25] as usize;
        assert!(props > 0 && props < sim.map.props.len() / 2, "{props} of {}", sim.map.props.len());
        assert_eq!(view[30] as usize, sim.map.fixed_props());
        assert!(view.len() > FIXED_FIELDS && HEAD > 30);
        assert!(sim.map.props.iter().any(|p| KINDS[p.kind as usize].container && sim.map.sector_at(p.pos) != BASE));
    }

    #[test]
    fn a_hunter_is_another_prop_each_time_it_folds() {
        let mut sim = shift(SECRET);
        let first = sim.shown(DISGUISED + HUNTER);
        let a = &mut sim.actors[HUNTER];
        (a.native, a.kind) = (false, TOOLBOX);
        for tick in 0..240 {
            sim.steer(HUNTER, Input { seq: tick, buttons: if tick == 1 { btn::SET } else { 0 }, ..Input::default() });
            sim.step();
        }
        assert!(sim.actors[HUNTER].hidden());
        assert_ne!(sim.shown(DISGUISED + HUNTER), first);
        let all: HashSet<usize> = (0..sim.map.props.len()).chain([DISGUISED + HUNTER]).map(|h| sim.shown(h)).collect();
        assert_eq!(all.len(), sim.map.props.len() + 1);
    }
}
