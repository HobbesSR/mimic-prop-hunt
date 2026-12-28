//! Only spend spray on a visible growth. Hunters plant every
//! bud they can and turn to find a clear patch without unfolding.
use super::*;

impl Sim {
    /// The first break gets the pump's output. The last can also draw
    /// from the tank that the still tops up, even across a second break.
    pub(super) fn leak_supply(&self, at: V2) -> Option<V2> {
        let mut breaks = self.gas.line.iter().map(|&s| &self.gas.pipes[s])
            .filter(|pipe| self.works[pipe.station].broken);
        let first = breaks.next()?;
        let last = breaks.next_back().unwrap_or(first);
        [(first, EXCAVATION), (last, REFINERY)].into_iter().find_map(|(pipe, sector)| {
            if !pipe.leaking || pipe.cloud.at(Map::tile(at)) <= BURST_BITE { return None; }
            let machine = self.map.machine(sector)?;
            (!self.works[machine].broken).then_some(self.map.stations[machine].pos)
        })
    }

    pub(super) fn clear_spore(&self, i: usize, b: &Brain, me: &Actor, input: &mut Input) -> bool {
        if me.laden() || me.charges == 0
            || !matches!(me.job, Job::None | Job::Draw | Job::Spray)
            || matches!(b.goal, Goal::Flee(_) | Goal::Rescue(_) | Goal::Board) {
            return false;
        }
        for s in &self.gas.spores {
            let pos = s.gas.pos;
            let to = pos - me.pos;
            if s.stage == 0 || to.len() >= SPRAY_RANGE - 0.2 || V2::facing(me.yaw).dot(to.norm()) < 0.45
                || !self.map.sees_floor(me.pos, me.eye(), pos) {
                continue;
            }
            // Keep one for a rescue unless another miner can cover us
            // or we're defending the cabinet with stock to spare.
            if me.charges <= s.stage as i32 {
                let supplied = pos.dist(LIFT) < 12.0 && self.stock() >= 2.0;
                let covered = self.actors.iter().enumerate().any(|(j, a)| {
                    j != i && a.free_miner() && a.tool == Tool::Spray && !a.hauling()
                        && a.pos.dist(pos) < COVER_RANGE && self.map.sees(me.pos, a.pos)
                });
                if !supplied && !covered { continue; }
            }
            self.look(i, input, pos, 0.4, 5.0);
            if me.tool != Tool::Spray && me.job == Job::None {
                input.buttons |= btn::DRAW;
            } else if self.tick.is_multiple_of(2) && V2::facing(input.yaw).dot(to.norm()) > 0.96 {
                input.buttons |= btn::FIRE;
            }
            return true;
        }
        false
    }

    pub(super) fn sow(&self, i: usize, me: &Actor, input: &mut Input) -> bool {
        if me.incubation < 1.0 {
            return false;
        }
        // Always plant. A second root in a region drains nothing extra while the first is
        // stronger, but it is there when that one dies and costs the crew another spray.
        if self.plant_site(i).is_some_and(|pos| self.clock > 0.0 || self.gas.spray_at(pos) <= BURST_BITE) {
            input.buttons |= btn::FLARE;
            return true;
        }
        input.yaw += DT * 2.0;
        false
    }
}
