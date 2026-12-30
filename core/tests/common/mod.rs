use mimic_core::math::{V2, v2};
use mimic_core::sim::{Focus, Input, Job, Sim, btn};
use mimic_core::tuning::{REACH, WALK_RADIUS};

/// Find a clear place to stand where the miner's own sight picks out the target.
pub(super) fn aim_at(sim: &mut Sim, i: usize, target: Focus) -> Input {
    let (at, pitches) = match target {
        Focus::Station(s) => (sim.map.stations[s].pos, [-0.36, -0.36]),
        Focus::Prop(h) => (sim.map.props[h].pos, [-0.74, -0.45]),
        Focus::Vein(v) => (sim.map.veins[v].pos, [-0.4, -0.4]),
        Focus::Tool(t) => (sim.tools[t].at, [-0.86, -0.7]),
        _ => unreachable!(),
    };
    let mut aim = Input::default();
    let found = (0..64).any(|k| {
        let p = at + V2::facing((k / 2) as f32 * 0.196) * 1.3;
        (aim.yaw, aim.pitch) = ((at - p).yaw(), pitches[k % 2]);
        let a = &mut sim.actors[i];
        (a.pos, a.yaw, a.pitch) = (p, aim.yaw, aim.pitch);
        sim.map.resolve(p, WALK_RADIUS, &[]).dist(p) < 0.01 && sim.aim(i, REACH) == target
    });
    assert!(found, "no room to aim at {target:?}");
    aim
}

/// Leave the last controls held. The caller checks completion and releases with the returned aim.
pub(super) fn drive_job(sim: &mut Sim, i: usize, target: Focus) -> Input {
    let aim = aim_at(sim, i, target);
    sim.steer(i, aim);
    sim.step();
    let mut begun = false;
    for _ in 0..900 {
        let a = &sim.actors[i];
        if begun && a.job == Job::None {
            break;
        }
        begun |= a.job != Job::None;
        let notch = a.work.track.get(a.work.stop + 1).copied().unwrap_or_default();
        let motion = match a.job {
            Job::Search(_) | Job::Seat(_) | Job::Mine(_) => (notch - a.work.hand).norm(),
            job if job.splicing() || job.turning() => (notch - a.work.hand).norm(),
            Job::None => V2::default(),
            // On a dial, steer sideways and hold still once inside the band.
            _ if (a.work.hand.x - notch.x).abs() > notch.z => v2((notch.x - a.work.hand.x).signum(), 0.0),
            _ => V2::default(),
        };
        let buttons = btn::USE | if a.job == Job::None { 0 } else { btn::HAND };
        sim.steer(i, Input { buttons, mx: motion.x, mz: motion.z, ..aim });
        sim.step();
    }
    assert!(begun, "nothing started at {target:?}");
    aim
}
