//! Only spend spray on a visible growth. Hunters plant in quiet
//! moments and can turn to find a clear patch without unfolding.
use super::*;

impl Sim {
    pub(super) fn clear_spore(&self, i: usize, b: &Brain, me: &Actor, input: &mut Input) -> bool {
        if me.core || me.charges == 0 || self.clock == 0.0 || self.lift != Lift::Waiting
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
                let supplied = pos.dist(LIFT) < 12.0 && self.stock >= 2.0;
                let covered = self.actors.iter().enumerate().any(|(j, a)| {
                    j != i && a.free_miner() && a.tool == Tool::Spray && !a.core
                        && a.pos.dist(pos) < COVER_RANGE && self.map.sees(me.pos, a.pos)
                });
                if !supplied && !covered { continue; }
            }
            self.look(i, input, pos, 0.4, 5.0);
            if me.tool != Tool::Spray && me.job == Job::None {
                input.buttons |= btn::DRAW;
            } else if self.tick % 2 == 0 && V2::facing(input.yaw).dot(to.norm()) > 0.96 {
                input.buttons |= btn::FIRE;
            }
            return true;
        }
        false
    }

    pub(super) fn sow(&self, i: usize, me: &Actor, input: &mut Input) -> bool {
        if me.incubation < 1.0 || self.clock == 0.0 || self.gas.spores.iter().any(|s| s.owner == i && s.stage > 0) {
            return false;
        }
        if let Some(site) = self.plant_site(i) {
            let sector = self.map.sector_at(site);
            // Overlap in one branch has little value. Carry the bud on.
            if self.gas.spores.iter().any(|s| s.stage > 0 && self.map.sector_at(s.gas.pos) == sector) {
                return false;
            }
            input.buttons |= btn::FLARE;
            return true;
        }
        input.yaw += DT * 2.0;
        false
    }
}
