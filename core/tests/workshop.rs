use mimic_core::map::*;
use mimic_core::math::*;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use mimic_core::workshop::Kit;

fn stage(crew: usize) -> Sim {
    let mut sim = Sim::new(42, crew, 1);
    for actor in &mut sim.actors { actor.human = true; }
    sim
}

fn station(sim: &Sim, what: Station) -> usize {
    sim.map.stations.iter().position(|s| s.what == what).unwrap()
}

fn aim_at(sim: &mut Sim, i: usize, target: Focus) -> Input {
    let (at, pitches) = match target {
        Focus::Station(s) => (sim.map.stations[s].pos, [-0.36, -0.36]),
        Focus::Prop(h) => (sim.map.props[h].pos, [-0.74, -0.45]),
        Focus::Vein(v) => (sim.map.veins[v].pos, [-0.4, -0.4]),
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

fn work_at(sim: &mut Sim, i: usize, target: Focus) {
    let aim = aim_at(sim, i, target);
    sim.steer(i, aim);
    sim.step();
    let mut begun = false;
    let ore = sim.actors[i].ore;
    for _ in 0..900 {
        let a = &sim.actors[i];
        if begun && a.job == Job::None { break; }
        // Holding E across two layers starts the second cut immediately.
        if matches!(target, Focus::Vein(_)) && a.ore != ore {
            sim.steer(i, aim);
            sim.step();
            break;
        }
        begun |= a.job != Job::None;
        let notch = a.work.track.get(a.work.stop + 1).copied().unwrap_or_default();
        let motion = match a.job {
            Job::Search(_) | Job::Seat(_) | Job::Mine(_) => (notch - a.work.hand).norm(),
            job if job.splicing() || job.turning() => (notch - a.work.hand).norm(),
            Job::None => V2::default(),
            _ => v2(if (a.work.hand.x - notch.x).abs() > notch.z { (notch.x - a.work.hand.x).signum() } else { 0.0 }, 0.0),
        };
        sim.steer(i, Input { buttons: btn::USE | if a.job == Job::None { 0 } else { btn::HAND }, mx: motion.x, mz: motion.z, ..aim });
        sim.step();
    }
    assert!(begun, "nothing started at {target:?}");
    assert_eq!(sim.actors[i].job, Job::None, "job did not finish at {target:?}");
    sim.steer(i, aim);
    sim.step();
}

/// Wear something out on the spot, as gas would.
fn eat_through(sim: &mut Sim, s: usize) {
    sim.works[s].wear = 0.9999;
    let pos = sim.map.stations[s].pos;
    let front = pos + V2::facing(sim.map.stations[s].yaw) * 1.6;
    bloom(sim, front);
    for _ in 0..12 { sim.step(); }
    sim.gas.spores.clear();
}

/// A full root, with its gas already spread.
fn bloom(sim: &mut Sim, at: V2) {
    let hunter = sim.actors.len() - 1;
    let (keep, spot) = (sim.actors[hunter].pos, sim.nav.nearest(at));
    sim.gas.sprout(&sim.map, hunter, spot);
    sim.actors[hunter].pos = keep;
}

fn machine(sim: &Sim, sector: usize) -> usize {
    sim.map.machine(sector).unwrap()
}

fn equip(sim: &mut Sim, i: usize, what: Station) {
    let target = Focus::Station(station(sim, what));
    let aim = aim_at(sim, i, target);
    sim.steer(i, aim);
    sim.step();
    sim.steer(i, Input { buttons: btn::USE, ..aim });
    sim.step();
    sim.steer(i, aim);
    sim.step();
}

#[test]
fn stock_scales_and_equipment_can_be_swapped_and_returned() {
    for crew in 1..=8 {
        let sim = stage(crew);
        let copies = crew.div_ceil(CREW_PER_SET) as u8;
        assert_eq!(sim.shop.rack, [copies, copies, 0, copies], "drills are out in the mine");
        assert_eq!(sim.drills_hidden(), copies as usize);
        assert_eq!(sim.shop.kits, KIT_START);
    }
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Wrench);
    assert_eq!(sim.actors[0].kit, Kit::Wrench);
    assert_eq!(sim.shop.rack, [0, 1, 0, 1]);
    equip(&mut sim, 0, Station::Crimper);
    assert_eq!(sim.actors[0].kit, Kit::Crimper);
    assert_eq!(sim.shop.rack, [1, 1, 0, 0]);
    equip(&mut sim, 0, Station::Crimper);
    assert_eq!(sim.actors[0].kit, Kit::None);
    assert_eq!(sim.shop.rack, [1, 1, 0, 1]);
}

#[test]
fn every_shift_deals_the_same_finds_and_no_lid_is_empty() {
    for crew in [1, 4, 8] {
        let mut dealt = vec![];
        for seed in 0..12 {
            let sim = Sim::new(seed, crew, 1);
            let lids: Vec<_> = sim.map.props.iter().enumerate().filter(|(_, p)| p.can_be_case()).collect();
            assert_eq!(lids.len(), LIDS * (SECTORS - 1));
            let mut finds: Vec<_> = lids.iter().map(|(_, p)| p.loot as u8).collect();
            finds.sort_unstable();
            assert!(!finds.contains(&(Loot::Empty as u8)));
            assert_eq!(finds.iter().filter(|&&f| f == Loot::Core as u8).count(), SPARE_CELLS);
            // A cell and a drill call for help. Anything else is a surprise.
            for (h, p) in lids {
                assert_eq!(sim.shop.cases.contains(&h), matches!(p.loot, Loot::Core | Loot::Drill));
            }
            dealt.push(finds);
        }
        dealt.dedup();
        assert_eq!(dealt.len(), 1, "{crew} miners");
    }
}

#[test]
fn two_miners_competing_for_last_copy_cannot_duplicate_it() {
    let mut sim = stage(3);
    let target = Focus::Station(station(&sim, Station::Wrench));
    let first = aim_at(&mut sim, 0, target);
    let second = aim_at(&mut sim, 1, target);
    sim.steer(0, Input { buttons: btn::USE, ..first });
    sim.steer(1, Input { buttons: btn::USE, ..second });
    sim.step();
    assert_eq!(sim.actors.iter().filter(|a| a.kit == Kit::Wrench).count(), 1);
    assert_eq!(sim.shop.available(Kit::Wrench), 0);
    assert_eq!(sim.offer(1, target), None);
}

#[test]
fn putting_a_worn_tool_back_does_not_clean_it() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Crimper);
    sim.actors[0].wear = 0.7;
    equip(&mut sim, 0, Station::Harness);
    assert_eq!(sim.actors[0].wear, 0.0);
    let peg = Kit::Crimper as usize - 1;
    assert_eq!(sim.shop.next_wear(peg), 0.7);
    equip(&mut sim, 1, Station::Crimper);
    assert_eq!(sim.actors[1].wear, 0.7);
    assert_eq!(sim.shop.next_wear(peg), 0.0);
}

#[test]
fn gas_eats_every_tool_but_the_wrench_and_any_hands_mend_them() {
    let mut sim = stage(4);
    let tools = [Station::Wrench, Station::Harness, Station::Drill, Station::Crimper];
    sim.shop.rack = [1; 4];
    for (i, what) in tools.into_iter().enumerate() { equip(&mut sim, i, what); }
    let pos = sim.nav.nearest(LIFT + v2(0.0, 9.0));
    bloom(&mut sim, pos);
    for a in &mut sim.actors[..4] {
        a.pos = pos;
        a.wear = 0.9999;
    }
    for _ in 0..12 { sim.step(); }
    assert_eq!(sim.shop.broken, [Kit::Harness, Kit::Drill, Kit::Crimper]);
    assert!(sim.actors[..4].iter().all(|a| a.alive));
    assert_eq!(sim.actors[0].kit, Kit::Wrench, "whatever else is broken, the wrench starts the way back");
    sim.gas.spores.clear();
    // Bare hands, at a bench that works.
    let bench = station(&sim, Station::Bench);
    assert_eq!(sim.actors[1].kit, Kit::None);
    for _ in 0..3 { work_at(&mut sim, 1, Focus::Station(bench)); }
    assert_eq!(sim.shop.rack, [0, 1, 1, 1]);
    assert!(sim.shop.broken.is_empty());
}

#[test]
fn a_burst_dries_the_line_shelters_the_crew_and_takes_two_visits() {
    for wrench in [false, true] {
        let mut sim = stage(3);
        sim.dark[EXCAVATION] = false;
        let line = sim.gas.line;
        for _ in 0..(SECTORS as f32 * TAP_HOLD / PUMP_RATE / DT) as usize { sim.step(); }
        assert!(line[..SECTORS - 1].iter().all(|&s| sim.gas.pipes[s].tap >= TAP_HOLD - 0.001), "every tap on the way is full");
        assert!(sim.stock() > 0.0);
        // Halfway along. The pump end keeps its spray, the lift end loses it.
        let (s, up, down) = (line[2], line[1], line[3]);
        let valve = sim.gas.pipes[s].station;
        eat_through(&mut sim, valve);
        assert!(sim.works[valve].broken && sim.gas.pipes[s].leaking);
        sim.actors[0].pos = LIFT;
        for _ in 0..(TAP_HOLD * 3.0 / LEAK_RATE / DT) as usize { sim.step(); }
        assert_eq!(sim.gas.pipes[up].tap, TAP_HOLD);
        assert!(sim.gas.pipes[down].tap < TAP_HOLD, "the leak drains the tap below it");
        assert!(sim.gas.spray_at(sim.gas.pipes[s].cloud.pos) > 0.9 && sim.gas.at(sim.gas.pipes[s].cloud.pos) == 0.0, "spray, not gas");

        // Anybody can shut it, and a wrench does so in half the turns.
        if wrench { sim.actors[0].kit = Kit::Wrench; }
        let target = Focus::Station(valve);
        assert_eq!(sim.offer(0, target), Some(Job::Seal(valve)));
        let aim = aim_at(&mut sim, 0, target);
        sim.steer(0, Input { buttons: btn::USE, ..aim });
        for _ in 0..60 { sim.step(); }
        assert_eq!(sim.actors[0].work.last, if wrench { 2 } else { 4 });
        work_at(&mut sim, 0, target);
        assert!(!sim.gas.pipes[s].leaking && sim.works[valve].broken);
        for _ in 0..(CLOUD_CLEAR / DT) as usize + 2 { sim.step(); }
        assert_eq!(sim.gas.spray_at(sim.gas.pipes[s].cloud.pos), 0.0);
        let left = sim.gas.pipes[down].tap;
        for _ in 0..600 { sim.step(); }
        assert_eq!(sim.gas.pipes[down].tap, left, "shut, but still in two pieces");

        // The line runs again after the wrench and a kit.
        assert_eq!(sim.offer(1, target), None);
        sim.actors[1].kit = Kit::Wrench;
        assert_eq!(sim.offer(1, target), None);
        sim.actors[1].parts = true;
        work_at(&mut sim, 1, target);
        assert!(!sim.works[valve].broken && !sim.actors[1].parts);
        for _ in 0..600 { sim.step(); }
        assert!(sim.gas.pipes[down].tap > left);
    }
}

#[test]
fn spray_from_a_burst_drives_hunters_off_and_knocks_a_root_back() {
    let mut sim = stage(3);
    let (hunter, s) = (3, EXCAVATION);
    sim.dark[s] = false;
    sim.gas.pipes[s].tap = TAP_HOLD;
    let valve = sim.gas.pipes[s].station;
    let at = sim.nav.nearest(sim.gas.pipes[s].cloud.pos);
    bloom(&mut sim, at);
    sim.works[valve].wear = 0.9999;
    for _ in 0..(BURST_FILL / DT) as usize { sim.step(); }
    assert!(sim.gas.pipes[s].leaking);
    assert_eq!(sim.gas.spores[0].stage, 1, "knocked back, and no further");
    let repelled = sim.actors[hunter].repelled;
    sim.actors[hunter].pos = at;
    for _ in 0..30 { sim.step(); }
    assert!(repelled == 0.0 && sim.actors[hunter].repelled > 0.0);
    // Cut off from the pump it runs dry, and the shelter is gone.
    sim.dark[s] = true;
    for _ in 0..((SECTORS as f32 + 8.0) / LEAK_RATE / DT) as usize + (CLOUD_CLEAR / DT) as usize { sim.step(); }
    assert_eq!(sim.gas.spray_at(at), 0.0);
}

#[test]
fn a_collar_goes_on_a_whole_pipe_and_gas_never_wears_it_again() {
    let mut sim = stage(3);
    let (s, valve) = (EXCAVATION, sim.gas.pipes[EXCAVATION].station);
    let target = Focus::Station(valve);
    assert_eq!(sim.offer(0, target), None);
    sim.shop.collars = 1;
    assert_eq!(sim.offer(0, target), Some(Job::Fit(valve)));
    work_at(&mut sim, 0, target);
    assert!(sim.gas.pipes[s].collar && sim.shop.collars == 0);
    eat_through(&mut sim, valve);
    assert!(!sim.works[valve].broken);
}

#[test]
fn a_tap_along_the_line_fills_a_can() {
    let mut sim = stage(3);
    let valve = sim.gas.pipes[EXCAVATION].station;
    sim.actors[0].charges = 0;
    assert_eq!(sim.offer(0, Focus::Station(valve)), None, "nothing in it yet");
    sim.gas.pipes[EXCAVATION].tap = TAP_HOLD;
    work_at(&mut sim, 0, Focus::Station(valve));
    assert_eq!((sim.actors[0].charges, sim.gas.pipes[EXCAVATION].tap), (1, 0.0));
}

#[test]
fn only_the_crimper_makes_a_kit_and_only_the_wrench_uses_one() {
    let mut sim = stage(3);
    let bench = station(&sim, Station::KitBench);
    let at = Focus::Station(bench);
    sim.shop.kits = 0;
    for kit in [Kit::None, Kit::Wrench, Kit::Harness, Kit::Drill] {
        sim.actors[0].kit = kit;
        assert_eq!(sim.offer(0, at), None);
    }
    sim.actors[0].kit = Kit::Crimper;
    for made in 1..=KIT_RACK {
        assert_eq!(sim.offer(0, at), Some(Job::Assemble(bench)));
        work_at(&mut sim, 0, at);
        assert_eq!(sim.shop.kits, made, "it goes on the rack");
    }
    assert!(matches!(sim.offer(0, at), Some(Job::Kit(_))), "a full rack has no room for another");

    // Anybody can carry one, in both hands.
    equip(&mut sim, 1, Station::KitBench);
    assert!(sim.actors[1].parts && sim.shop.kits == KIT_RACK - 1);
    let machine = machine(&sim, (1..SECTORS).find(|&s| !sim.dark[s]).unwrap());
    eat_through(&mut sim, machine);
    let target = Focus::Station(machine);
    assert_eq!(sim.offer(1, target), None, "a kit without the wrench");
    sim.actors[2].kit = Kit::Wrench;
    assert_eq!(sim.offer(2, target), None, "the wrench without a kit");
    // Reaching for the can lets go of the kit, and the next hands can pick it up.
    let yaw = sim.actors[1].yaw;
    sim.actors[1].pos = LIFT + v2(0.0, 6.0);
    sim.steer(1, Input { yaw, buttons: btn::DRAW, ..Input::default() });
    for _ in 0..30 { sim.step(); }
    assert!(!sim.actors[1].parts);
    assert_eq!(sim.parts.len(), 1);
    sim.parts.clear();
    sim.actors[2].parts = true;
    work_at(&mut sim, 2, target);
    assert!(!sim.actors[2].parts && !sim.works[machine].broken);
}

#[test]
fn no_way_back_from_a_broken_bench_needs_a_kit_or_anything_but_the_wrench() {
    let mut sim = stage(3);
    let (vise, bench) = (station(&sim, Station::Bench), station(&sim, Station::KitBench));
    for s in [vise, bench] { eat_through(&mut sim, s); }
    assert!(sim.works[vise].broken && sim.works[bench].broken);
    sim.shop.snap(Kit::Crimper);
    (sim.shop.rack, sim.shop.kits) = ([1, 0, 0, 0], 0);
    assert_eq!(sim.offer(0, Focus::Station(vise)), None);
    equip(&mut sim, 0, Station::Wrench);
    for s in [vise, bench] {
        assert_eq!(sim.offer(0, Focus::Station(s)), Some(Job::Repair(s)));
        work_at(&mut sim, 0, Focus::Station(s));
        assert!(!sim.works[s].broken);
    }
    work_at(&mut sim, 1, Focus::Station(vise));
    equip(&mut sim, 1, Station::Crimper);
    work_at(&mut sim, 1, Focus::Station(bench));
    assert_eq!(sim.shop.kits, 1);
}

#[test]
fn a_job_pauses_with_its_machine_and_picks_up_where_it_stopped() {
    let mut sim = stage(3);
    let s = EXCAVATION;
    sim.dark[s] = false;
    let m = machine(&sim, s);
    work_at(&mut sim, 0, Focus::Station(m));
    for _ in 0..(20.0 / DT) as usize { sim.step(); }
    let left = sim.left[s];
    assert!((left - (JOB_SECONDS - 20.0)).abs() < 0.5, "{left}");
    eat_through(&mut sim, m);
    let left = sim.left[s];
    for _ in 0..600 { sim.step(); }
    assert_eq!(sim.left[s], left);
    (sim.actors[0].kit, sim.actors[0].parts) = (Kit::Wrench, true);
    work_at(&mut sim, 0, Focus::Station(m));
    // Its cell can go as well, and the work is still there when one comes back.
    sim.dark[s] = true;
    let left = sim.left[s];
    for _ in 0..600 { sim.step(); }
    assert_eq!(sim.left[s], left);
    sim.dark[s] = false;
    for _ in 0..(left / DT) as usize + 2 { sim.step(); }
    assert!(sim.ran[s]);
}

#[test]
fn catching_the_emergency_car_spends_the_time_already_used_in_the_dark() {
    let mut sim = stage(3);
    sim.clock = DT;
    let desk = Focus::Station(station(&sim, Station::Lift));
    sim.lift_cores = LIFT_CORES;
    sim.ore = sim.quota;
    sim.step();
    assert_eq!(sim.gas.descent, Some(sim.eta()));
    assert!(sim.power.iter().all(|&p| p == 0.0));
    for _ in 0..60 { sim.step(); }
    let left = sim.gas.descent.unwrap();
    work_at(&mut sim, 0, desk);
    assert!(matches!(sim.lift, Lift::Called(t) if t > 0.0 && t < left));
    assert_eq!(sim.gas.descent, None);
    for _ in 0..(left / DT) as usize + 1 { sim.step(); }
    assert!(matches!(sim.lift, Lift::Open(_)));
}

#[test]
fn servicing_the_winch_never_shortens_the_chance_to_catch_the_car() {
    let mut sim = stage(3);
    sim.clock = DT;
    sim.ran[MAINTENANCE] = true;
    sim.lift_cores = LIFT_CORES;
    sim.ore = sim.quota;
    sim.step();
    assert_eq!(sim.gas.descent, Some(LIFT_ETA));
    let desk = Focus::Station(station(&sim, Station::Lift));
    work_at(&mut sim, 0, desk);
    assert!(matches!(sim.lift, Lift::Called(t) if t > 0.0 && t <= sim.eta()));
}

#[test]
fn a_found_tool_fits_empty_hands_or_goes_up_on_the_wall() {
    let mut sim = stage(3);
    let find = |sim: &Sim, loot: Loot| sim.map.props.iter().position(|p| p.loot == loot && !p.used).unwrap();
    let drill = find(&sim, Loot::Drill);
    work_at(&mut sim, 0, Focus::Prop(drill));
    assert_eq!((sim.actors[0].kit, sim.shop.rack[Kit::Drill as usize - 1]), (Kit::Drill, 0));
    let wrench = find(&sim, Loot::Wrench);
    work_at(&mut sim, 0, Focus::Prop(wrench));
    assert_eq!((sim.actors[0].kit, sim.shop.rack[Kit::Wrench as usize - 1]), (Kit::Drill, 2));
    let collar = find(&sim, Loot::Collar);
    work_at(&mut sim, 0, Focus::Prop(collar));
    assert_eq!(sim.shop.collars, 1);
    let cell = find(&sim, Loot::Core);
    work_at(&mut sim, 0, Focus::Prop(cell));
    assert!(sim.actors[0].core);
}

#[test]
fn harness_negates_load_and_drill_respects_capacity() {
    let mut sim = stage(3);
    let unloaded = sim.speeds(0);
    sim.actors[0].ore = ORE_CAP;
    sim.actors[0].core = true;
    assert!(sim.speeds(0).0 < unloaded.0);
    sim.actors[0].kit = Kit::Harness;
    assert_eq!(sim.speeds(0), unloaded);
    sim.actors[0].core = false;
    sim.actors[0].kit = Kit::Drill;
    let vein = sim.map.veins.iter().position(|v| v.left >= DRILL_YIELD).unwrap();
    let left = sim.map.veins[vein].left;
    sim.actors[0].ore = 0;
    work_at(&mut sim, 0, Focus::Vein(vein));
    assert_eq!(sim.actors[0].ore, DRILL_YIELD);
    assert_eq!(sim.map.veins[vein].left, left - DRILL_YIELD);
    let vein = sim.map.veins.iter().position(|v| v.left >= DRILL_YIELD).unwrap();
    let left = sim.map.veins[vein].left;
    sim.actors[0].ore = ORE_CAP - 1;
    work_at(&mut sim, 0, Focus::Vein(vein));
    assert_eq!(sim.actors[0].ore, ORE_CAP);
    assert_eq!(sim.map.veins[vein].left, left - 1);
    assert_eq!(sim.offer(0, Focus::Vein(vein)), None);
}

#[test]
fn a_dead_miners_tool_is_back_on_its_peg_as_worn_as_it_was() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Crimper);
    sim.actors[0].wear = 0.6;
    sim.actors[0].parts = true;
    let mimic = 3;
    sim.grapple(mimic, 0, false);
    sim.actors[mimic].grip = Grip::Grapple { victim: 0, t: 1.0, len: 1.0 };
    sim.step();
    assert!(!sim.actors[0].alive);
    assert_eq!(sim.actors[0].kit, Kit::None);
    assert!(sim.shop.broken.is_empty());
    assert_eq!(sim.shop.available(Kit::Crimper), 1);
    assert_eq!(sim.shop.next_wear(Kit::Crimper as usize - 1), 0.6);
    assert_eq!(sim.parts.len(), 1, "what was in its hands lies where it fell");
}

#[test]
fn claws_stop_a_machine_or_a_bench_and_then_need_time() {
    let mut sim = stage(3);
    let mimic = 3;
    let s = (1..SECTORS).find(|&s| !sim.dark[s]).unwrap();
    let (m, bench) = (machine(&sim, s), station(&sim, Station::KitBench));
    let cut = |sim: &mut Sim, target: usize| {
        let aim = aim_at(sim, mimic, Focus::Station(target));
        sim.steer(mimic, Input { buttons: btn::USE, ..aim });
        for _ in 0..((SABOTAGE_HOLD / DT) as usize + 3) { sim.step(); }
        sim.steer(mimic, Input::default());
        sim.step();
    };
    assert!(!sim.can_cut(mimic, m), "not in the first moments");
    sim.sabotage = 0.0;
    cut(&mut sim, m);
    assert!(sim.works[m].broken && !sim.running(s));
    let clock = sim.clock;
    sim.step();
    assert_eq!(sim.gas.drain.faults, FAULT_DRAIN);
    assert!((clock - sim.clock - DT * (1.0 + FAULT_DRAIN)).abs() < 0.0001);
    assert_eq!(sim.offer(mimic, Focus::Station(bench)), None);
    assert!(sim.sabotage > SABOTAGE_COOLDOWN - 1.0);
    sim.sabotage = 0.0;
    cut(&mut sim, bench);
    assert!(sim.works[bench].broken);
    // A second machine can go down while the first waits.
    let other = (1..SECTORS).find(|&o| o != s && !sim.dark[o]).unwrap();
    sim.sabotage = 0.0;
    let second = machine(&sim, other);
    cut(&mut sim, second);
    assert_eq!(sim.gas.drain.faults, 2.0 * FAULT_DRAIN);
    // Pipes are for the roots.
    let valve = sim.gas.pipes[s].station;
    sim.sabotage = 0.0;
    sim.actors[mimic].pos = sim.map.stations[valve].pos;
    assert!(!sim.can_cut(mimic, valve));
}

#[test]
fn wrench_reduces_splice_and_dial_work() {
    let mut plain = stage(3);
    let mut equipped = stage(3);
    equipped.actors[0].kit = Kit::Wrench;
    for sim in [&mut plain, &mut equipped] {
        sim.shop.snap(Kit::Drill);
        let bench = station(sim, Station::Bench);
        let aim = aim_at(sim, 0, Focus::Station(bench));
        sim.steer(0, Input { buttons: btn::USE, ..aim });
        sim.step();
    }
    assert_eq!(plain.actors[0].work.last, 3);
    assert_eq!(equipped.actors[0].work.last, 1);
    assert!(equipped.actors[0].job_len < plain.actors[0].job_len);
    for sim in [&mut plain, &mut equipped] {
        sim.actors[0].job = Job::None;
        sim.steer(0, Input::default());
        sim.step();
        let machine = sim.map.stations.iter().position(|s| s.what == Station::Machine && !sim.dark[s.sector]).unwrap();
        let aim = aim_at(sim, 0, Focus::Station(machine));
        sim.steer(0, Input { buttons: btn::USE, ..aim });
        sim.step();
        assert!(matches!(sim.actors[0].job, Job::Operate(_)));
    }
    assert_eq!(plain.actors[0].work.last, 2);
    assert_eq!(equipped.actors[0].work.last, 1);
    assert!(equipped.actors[0].job_len < plain.actors[0].job_len);
}

#[test]
fn a_bot_releases_the_bench_between_identical_repairs() {
    let mut sim = stage(3);
    let bench = station(&sim, Station::Bench);
    sim.shop.snap(Kit::Drill);
    sim.shop.snap(Kit::Drill);
    sim.actors[0].pos = sim.map.stations[bench].pos - v2(4.0, 0.0);
    sim.actors[0].human = false;
    for _ in 0..1200 {
        sim.step();
        if sim.shop.broken.is_empty() { break; }
    }
    assert_eq!(sim.shop.available(Kit::Drill), 2);
    assert!(sim.shop.broken.is_empty());
}

#[test]
fn simultaneous_bench_workers_only_rebuild_the_item_in_the_vise() {
    let mut sim = stage(3);
    sim.shop.snap(Kit::Drill);
    sim.shop.snap(Kit::Drill);
    let target = Focus::Station(station(&sim, Station::Bench));
    let a = aim_at(&mut sim, 0, target);
    let b = aim_at(&mut sim, 1, target);
    for (i, aim) in [(0, a), (1, b)] {
        sim.steer(i, Input { buttons: btn::USE, ..aim });
    }
    sim.step();
    assert_eq!(sim.actors[0].job, Job::Rebuild(station(&sim, Station::Bench), Kit::Drill));
    assert_eq!(sim.actors[1].job, sim.actors[0].job);
    for _ in 0..900 {
        for (i, aim) in [(0, a), (1, b)] {
            let actor = &sim.actors[i];
            let target = actor.work.track.get(actor.work.stop + 1).copied().unwrap_or_default();
            let pull = (target - actor.work.hand).norm();
            sim.steer(i, Input { buttons: btn::USE | btn::HAND, mx: pull.x, mz: pull.z, ..aim });
        }
        sim.step();
        if sim.shop.broken.len() < 2 { break; }
    }
    sim.step();
    assert_eq!(sim.shop.broken, vec![Kit::Drill]);
    assert_eq!(sim.shop.available(Kit::Drill), 1);
    assert!(sim.actors.iter().all(|actor| !matches!(actor.job, Job::Rebuild(_, _))));
}

fn shut_lid(sim: &mut Sim, hunter: usize, h: usize) {
    let p = &sim.map.props[h];
    let a = &mut sim.actors[hunter];
    a.native = false;
    a.kind = p.kind;
    a.tint = p.tint;
    a.body = p.yaw;
    a.used = false;
    a.pos = p.pos;
    a.setting = true;
    a.set = 1.0;
}

#[test]
fn exchanging_transmitters_cannot_change_a_miners_snapshot() {
    let mut sim = stage(3);
    let h = sim.shop.cases[0];
    let at = sim.map.props[h].pos;
    // Keep both props in place and change only which one is broadcasting.
    shut_lid(&mut sim, 3, h);
    sim.actors[0].pos = at + v2(1.5, 0.0);
    assert!(sim.can_signal(3));
    let mut genuine = vec![];
    mimic_core::snapshot::write(&sim, 0, 0, &mut genuine);
    assert!(genuine[83] > 0.0);
    sim.shop.cases.remove(0);
    sim.actors[3].calling = true;
    let mut fake = vec![];
    mimic_core::snapshot::write(&sim, 0, 0, &mut fake);
    assert_eq!(genuine, fake);
    assert!(sim.hears_call(sim.actors[0].pos, DISGUISED + 3));
    assert!(!sim.hears_call(at + v2(CASE_RANGE + 0.1, 0.0), DISGUISED + 3));
}

#[test]
fn only_a_shut_loot_container_calls_and_sonar_or_standing_silences_it() {
    let mut sim = stage(3);
    let h = sim.shop.cases[0];
    shut_lid(&mut sim, 3, h);
    let press = |sim: &mut Sim, buttons| {
        sim.steer(3, Input { buttons, ..Input::default() });
        sim.step();
        sim.steer(3, Input::default());
        sim.step();
    };
    press(&mut sim, btn::USE);
    assert!(sim.calling(DISGUISED + 3));
    press(&mut sim, btn::ALT);
    assert!(!sim.actors[3].calling);
    press(&mut sim, btn::USE);
    assert!(sim.actors[3].calling);
    press(&mut sim, btn::SET);
    assert!(!sim.actors[3].calling);
    shut_lid(&mut sim, 3, h);
    sim.actors[3].used = true;
    assert!(!sim.can_signal(3));
    sim.actors[3].used = false;
    sim.actors[3].pos = LIFT;
    assert!(!sim.can_signal(3));
    let cradle = sim.map.cradles[1];
    shut_lid(&mut sim, 3, cradle);
    assert!(!sim.can_signal(3));
}

#[test]
fn cutting_the_string_lights_darkens_the_diggings_and_leaves_the_pump_running() {
    let mut sim = stage(3);
    let s = EXCAVATION;
    let board = station(&sim, Station::Strings);
    assert!(sim.map.stations[board].sector == s && sim.map.stations[board].pos.dist(sim.map.stations[machine(&sim, s)].pos) > 0.5 * CLOUD_REACH);
    // Nothing in the cable, so nothing to gain by cutting it.
    sim.sabotage = 0.0;
    assert!(!sim.live(board));
    sim.dark[s] = false;
    for _ in 0..180 { sim.step(); }
    sim.sabotage = 0.0;
    assert!(sim.power[s] > 0.8 && sim.live(board));
    eat_through(&mut sim, board);
    assert!(sim.works[board].broken && !sim.live(board));
    for _ in 0..180 { sim.step(); }
    assert!(sim.power[s] < 0.01 && sim.running(s));
    // It takes the wrench and a kit, like anything else outside the Shaft.
    sim.actors[0].kit = Kit::Wrench;
    let target = Focus::Station(board);
    assert_eq!(sim.offer(0, target), None);
    sim.actors[0].parts = true;
    work_at(&mut sim, 0, target);
    assert!(!sim.works[board].broken && !sim.actors[0].parts);
    for _ in 0..180 { sim.step(); }
    assert!(sim.power[s] > 0.8);
}
