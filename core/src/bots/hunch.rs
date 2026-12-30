//! Where a miner thinks the hunters are, from what it saw, heard and was told.
//!
//! It is only ever a belief. A frightened miner hears legs that are not there and sees honest
//! furniture move, and both leave the same mark as the real thing. How long a sign stays good is
//! measured, not guessed: `cargo run --release --example signs`.
use super::*;

/// A place a miner has reason to think a hunter was.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hunch {
    pub at: V2,
    when: f32,
    /// How much the sign was worth, or nothing once that hunter has turned up elsewhere. The place is remembered either way.
    sure: f32,
    /// It was seen or heard settling there, so it will be there for longer.
    sits: bool,
}

impl Hunch {
    /// How much likelier than elsewhere a hunter is to come back here.
    fn haunt(&self, now: f32) -> f32 {
        HAUNT * (-(now - self.when) / HAUNT_FADES).exp()
    }

    /// The odds that the one it was about has not left yet.
    fn fresh(&self, now: f32) -> f32 {
        let fades = if self.sits { SIGN_SITS } else { SIGN_MOVES };
        self.sure * (-(now - self.when) / fades).exp()
    }
}

impl Brain {
    /// Something says there is a hunter here. If one it already knew of could have come this far, it is that one.
    pub(super) fn sign(&mut self, at: V2, now: f32, sure: f32, sits: bool) {
        let fresh = Hunch { at, when: now, sure, sits };
        let reach = |h: &Hunch| h.at.dist(at) - SIGN_BLUR - HUNTER_PACE * (now - h.when);
        let same = self.hunches.iter().enumerate()
            .filter(|(_, h)| h.fresh(now) > 0.1 && reach(h) <= 0.0)
            .min_by(|(_, a), (_, b)| a.at.dist(at).total_cmp(&b.at.dist(at))).map(|(k, _)| k);
        if let Some(k) = same { self.hunches[k].sure = 0.0; }
        if let Some(h) = self.hunches.iter_mut().find(|h| h.at.dist(at) < SIGN_BLUR) {
            *h = fresh;
        } else {
            if self.hunches.len() >= HUNCHES {
                let worth = |h: &Hunch| h.fresh(now) + h.haunt(now);
                let old = (0..HUNCHES).min_by(|&a, &b| worth(&self.hunches[a]).total_cmp(&worth(&self.hunches[b]))).unwrap();
                self.hunches.swap_remove(old);
            }
            self.hunches.push(fresh);
        }
    }

    /// A noise close by in the last moment, and how close, from a half to one.
    pub(super) fn just_heard(&self, from: V2, now: f32) -> Option<(V2, f32)> {
        self.hunches.iter().filter(|h| now - h.when < 0.12 && h.at.dist(from) < LOOK_NEAR && h.sure > 0.5)
            .map(|h| (h.at, 1.0 - 0.5 * h.at.dist(from) / LOOK_NEAR)).max_by(|a, b| a.1.total_cmp(&b.1))
    }

    /// A scan came back clear, or a lid was only a lid. It says something about this spot and little about the room.
    fn relax(&mut self, at: V2) {
        for h in self.hunches.iter_mut().filter(|h| h.at.dist(at) < 1.5) { h.sure *= 0.4; }
    }

    /// Standing about where one ought to be, and nothing happens.
    pub(super) fn settle(&mut self, at: V2) {
        for h in self.hunches.iter_mut().filter(|h| h.at.dist(at) < SIGN_NEAR * 0.6) { h.when -= DT * NOTHING_THERE; }
    }

    /// Where one is more likely than not to be this moment, for picking a way round.
    pub(super) fn about(&self, now: f32) -> impl Iterator<Item = V2> + '_ {
        self.hunches.iter().filter(move |h| h.fresh(now) > 0.5).map(|h| h.at)
    }

    /// Places where one is probably sitting, and how sure that is.
    pub(super) fn lairs(&self, now: f32) -> impl Iterator<Item = (f32, V2)> + '_ {
        self.hunches.iter().filter(|h| h.sits).map(move |h| (h.fresh(now), h.at)).filter(|h| h.0 > 0.25)
    }

    /// The odds of a hunter within `SIGN_NEAR` of a place, from 0 to 1, for a hive of this many.
    pub fn odds(&self, p: V2, now: f32, hive: usize) -> f32 {
        // One that is known to be elsewhere is not here.
        let elsewhere: f32 = self.hunches.iter().filter(|h| h.at.dist(p) > SIGN_NEAR * 1.5).map(|h| h.fresh(now)).sum();
        let usual = SIGN_USUAL * (hive as f32 - elsewhere).max(0.0);
        // Each hunter is a separate reason to worry. Ten old memories of one room are not.
        let (mut clear, mut haunt) = (1.0 - usual, 0.0f32);
        for h in &self.hunches {
            let near = clamp(1.5 - h.at.dist(p) / SIGN_NEAR, 0.0, 1.0);
            clear *= 1.0 - h.fresh(now) * near;
            haunt = haunt.max(h.haunt(now) * near);
        }
        1.0 - clear * (1.0 - haunt)
    }
}

impl Sim {
    /// Every miner in earshot takes note, and so does the whole crew when a friend goes down.
    pub(crate) fn overhear(&mut self, what: What, to: To, b: f32, pos: V2) {
        const CREW: f32 = f32::INFINITY;
        let (range, sure, sits) = match what {
            // Real legs and a frightened miner's sound alike, and so do real shivers and imagined ones.
            What::Skitter | What::Phantom => (14.0, 0.9, false),
            What::Twitch => (CREW, 0.7, true),
            What::SetDown => (12.0, 1.0, true),
            What::GetUp => (14.0, 1.0, false),
            What::Morph => (9.0, 1.0, false),
            What::Sonar => (14.0, 1.0, true),
            What::Planted => (12.0, 1.0, true),
            What::Snare | What::Repelled => (16.0, 1.0, false),
            What::Sabotage if b >= 0.0 => (CREW, 1.0, false),
            What::Grapple | What::Freed | What::Eaten | What::ScanMimic => (CREW, 1.0, false),
            What::ScanClear | What::Loot => (CREW, 0.0, false),
            _ => return,
        };
        let now = self.time;
        for (i, a) in self.actors.iter_mut().enumerate() {
            let told = match to { To::All => true, To::One(j) => i == j, To::Mimics => false };
            if a.team != Team::Miner || !a.alive || !told || a.pos.dist(pos) > range { continue; }
            if sure > 0.0 { a.brain.sign(pos, now, sure, sits) } else { a.brain.relax(pos) }
        }
    }

    pub fn hive(&self) -> usize {
        self.actors.iter().filter(|a| a.team == Team::Mimic && a.alive).count()
    }

    /// How much worse than usual a place looks to this miner, in metres they would walk to be spared it.
    /// Company takes most of the edge off, and an empty can puts it back.
    pub(super) fn dread(&self, i: usize, b: &Brain, p: V2) -> f32 {
        let me = &self.actors[i];
        let hive = self.hive();
        let worse = b.odds(p, self.time, hive) - SIGN_USUAL * hive as f32;
        let company = self.actors.iter().enumerate().any(|(j, a)| {
            j != i && a.free_miner() && (a.pos.dist(me.pos) < 6.0 || self.heading(b, j).dist(p) < COMPANY_RANGE)
        });
        DREAD * worse * (0.6 + 0.8 * b.caution) * if company { 0.35 } else { 1.0 } * if me.charges == 0 { 1.4 } else { 1.0 }
    }

    /// Too likely to put a hand in, for somebody of this temper.
    pub(super) fn wary(&self, b: &Brain, p: V2) -> bool {
        b.shuns(p, 4.5) || b.odds(p, self.time, self.hive()) > WARY_MOST - (WARY_MOST - WARY_LEAST) * b.caution
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A crew of two and a hive of two, with everybody apart and nothing on anybody's mind.
    fn quiet() -> Sim {
        let mut sim = Sim::new(14, 2, 2);
        let far = sim.map.mouths[EXCAVATION];
        sim.actors[1].pos = far;
        sim
    }

    #[test]
    fn a_sign_worries_a_miner_and_wears_off_without_being_forgotten() {
        let mut b = Brain::default();
        let (at, far) = (v2(10.0, 10.0), v2(60.0, 10.0));
        let usual = b.odds(at, 0.0, 3);
        b.sign(at, 0.0, 1.0, false);
        let odds = |t: f32| b.odds(at, t, 3);
        assert!(odds(0.0) > 0.9 && odds(10.0) < odds(0.0) && odds(60.0) < odds(10.0));
        assert!(odds(60.0) > usual * 1.5, "a place where somebody was caught stays a bad place");
        assert!(b.odds(far, 0.0, 3) < usual, "a hunter that is here is not over there");
        assert_eq!(b.odds(far, 0.0, 1), 0.0);
    }

    #[test]
    fn one_hunter_on_the_move_is_not_two() {
        let mut b = Brain::default();
        let (from, to) = (v2(10.0, 10.0), v2(40.0, 10.0));
        b.sign(from, 0.0, 1.0, true);
        let mut two = b.clone();
        b.sign(to, 30.0 / HUNTER_PACE, 1.0, true);
        two.sign(to, 1.0, 1.0, true);
        assert!(b.odds(from, 8.0, 2) < 0.4, "it walked");
        assert!(two.odds(from, 8.0, 2) > 0.6, "nothing covers that ground in a second");
    }

    #[test]
    fn an_imagined_hunter_is_as_good_as_a_real_one() {
        let after = |what: What, to: To, a: usize| {
            let mut sim = quiet();
            let at = sim.actors[0].pos + v2(4.0, 0.0);
            sim.emit(what, to, a as f32, 0.0, at);
            sim.actors[0].brain.hunches.clone()
        };
        let legs = after(What::Skitter, To::All, 2);
        assert_eq!(legs.len(), 1);
        assert_eq!(legs, after(What::Phantom, To::One(0), 0));
        // The event says which prop shivered, and the mind it reaches is never told.
        let (honest, real) = (after(What::Twitch, To::One(0), 0), after(What::Twitch, To::One(0), DISGUISED + 2));
        assert_eq!((honest.len(), &honest), (1, &real));
    }

    #[test]
    fn what_one_miner_hears_the_others_do_not_know() {
        let mut sim = quiet();
        let at = sim.actors[0].pos + v2(4.0, 0.0);
        sim.emit(What::SetDown, To::All, 2.0, 0.0, at);
        assert_eq!((sim.actors[0].brain.hunches.len(), sim.actors[1].brain.hunches.len()), (1, 0));
        // A catch is on everybody's screen.
        sim.emit(What::Grapple, To::All, 0.0, 2.0, at);
        assert_eq!(sim.actors[1].brain.hunches.len(), 1);
        // What only the hive is told stays with the hive.
        let mut sim = quiet();
        sim.emit(What::SetDown, To::Mimics, 2.0, 0.0, at);
        assert!(sim.actors[0].brain.hunches.is_empty());
    }

    #[test]
    fn a_box_that_has_gone_was_never_a_box() {
        let mut sim = quiet();
        let p = sim.map.props[sim.shop.cases[0]].clone();
        sim.map.props[sim.shop.cases[0]].used = true;
        let hunter = &mut sim.actors[2];
        (hunter.pos, hunter.kind, hunter.body, hunter.native, hunter.set) = (p.pos + v2(0.01, 0.0), p.kind, p.yaw, false, 1.0);
        let mut me = sim.actors[0].clone();
        me.pos = p.front(1.1);
        me.yaw = (p.pos - me.pos).yaw();
        let mut b = Brain::default();
        sim.notice_lids(&mut b, &me);
        assert!(b.hunches.is_empty(), "a copy tells nobody anything by standing there");
        sim.actors[2].pos = sim.map.mouths[QUARTERS];
        sim.notice_lids(&mut b, &me);
        assert_eq!(b.hunches.len(), 1);
    }
}
