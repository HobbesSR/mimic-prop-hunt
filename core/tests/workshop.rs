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
            Job::Search(_) | Job::Seat(_) | Job::Mine(_) | Job::Repair(_) | Job::Rebuild(_, _) | Job::Seal(_) => (notch - a.work.hand).norm(),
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
        assert_eq!(sim.shop.rack, [copies, copies, 0]);
        assert_eq!(sim.shop.unfound, copies);
    }
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Wrench);
    assert_eq!(sim.actors[0].kit, Kit::Wrench);
    assert_eq!(sim.shop.rack, [0, 1, 0]);
    equip(&mut sim, 0, Station::Harness);
    assert_eq!(sim.actors[0].kit, Kit::Harness);
    assert_eq!(sim.shop.rack, [1, 0, 0]);
    equip(&mut sim, 0, Station::Harness);
    assert_eq!(sim.actors[0].kit, Kit::None);
    assert_eq!(sim.shop.rack, [1, 1, 0]);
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
    equip(&mut sim, 0, Station::Wrench);
    sim.actors[0].wear = 0.7;
    equip(&mut sim, 0, Station::Harness);
    assert_eq!(sim.actors[0].wear, 0.0);
    assert_eq!(sim.shop.next_wear(0), 0.7);
    equip(&mut sim, 1, Station::Wrench);
    assert_eq!(sim.actors[1].wear, 0.7);
    assert_eq!(sim.shop.next_wear(0), 0.0);
}

#[test]
fn even_the_last_broken_wrench_can_be_rebuilt_by_hand_in_the_dark() {
    let mut sim = stage(3);
    let bench = Focus::Station(station(&sim, Station::Bench));
    let first = sim.shop.cases[0];
    work_at(&mut sim, 0, Focus::Prop(first));
    work_at(&mut sim, 0, bench);
    let tools = [Station::Wrench, Station::Harness, Station::Drill];
    for (i, what) in tools.into_iter().enumerate() {
        equip(&mut sim, i, what);
    }
    let valve = sim.gas.pipes[EXCAVATION].station;
    let mouth = &sim.map.stations[valve];
    let pos = mouth.pos - V2::facing(mouth.yaw) * 1.25;
    for a in &mut sim.actors[..3] {
        a.pos = pos;
        a.wear = 0.9999;
    }
    sim.clock = DT;
    for _ in 0..12 { sim.step(); }
    assert_eq!(sim.clock, 0.0);
    assert_eq!(sim.shop.rack, [0; 3]);
    assert_eq!(sim.shop.broken, [Kit::Wrench, Kit::Harness, Kit::Drill]);
    assert!(sim.actors[..3].iter().all(|a| a.alive && a.kit == Kit::None && a.wear == 0.0));
    for _ in tools { work_at(&mut sim, 0, bench); }
    assert_eq!(sim.shop.rack, [1; 3]);
    assert!(sim.shop.broken.is_empty());
    equip(&mut sim, 0, Station::Wrench);
    assert_eq!(sim.actors[0].kit, Kit::Wrench);
    assert_eq!(sim.actors[0].wear, 0.0);
}

#[test]
fn valves_use_real_quarter_turns_and_stop_the_pressure() {
    for wrench in [false, true] {
        let mut sim = stage(3);
        if wrench { equip(&mut sim, 0, Station::Wrench); }
        for _ in 0..(PIPE_FILL / DT) as usize + 2 { sim.step(); }
        let sector = EXCAVATION;
        let valve = sim.gas.pipes[sector].station;
        let target = Focus::Station(valve);
        assert_eq!(sim.offer(0, target), Some(Job::Seal(valve)));
        let aim = aim_at(&mut sim, 0, target);
        sim.steer(0, Input { buttons: btn::USE, ..aim });
        for _ in 0..60 { sim.step(); }
        assert_eq!(sim.actors[0].job, Job::Seal(valve));
        assert_eq!(sim.actors[0].work.last, if wrench { 2 } else { 4 });
        assert_eq!(sim.actors[0].work.stop, 0);
        work_at(&mut sim, 0, target);
        assert!(sim.gas.pipes[sector].sealed);
        assert_eq!(sim.actors[0].charges, sim.tune().charges + 1);
        assert_eq!(sim.offer(1, target), None);
        assert!(sim.gas.pipes[sector].gas.level > 0.0);
        for _ in 0..(CLOUD_CLEAR / DT) as usize + 2 { sim.step(); }
        assert_eq!(sim.gas.pipes[sector].gas.level, 0.0);
        assert_eq!(sim.gas.drain.pipes, 0.0);
    }
}

#[test]
fn a_dead_line_can_be_sealed_by_hand_but_has_no_pressure_to_spare() {
    let mut sim = stage(3);
    sim.clock = DT;
    sim.step();
    let valve = sim.gas.pipes[EXCAVATION].station;
    let charges = sim.actors[0].charges;
    work_at(&mut sim, 0, Focus::Station(valve));
    assert!(sim.gas.pipes[EXCAVATION].sealed);
    assert_eq!(sim.actors[0].charges, charges);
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
fn cases_salvage_drill_then_stock_and_ground_their_sector() {
    let mut sim = stage(3);
    let cases = sim.shop.cases.clone();
    assert!(cases.len() >= 2);
    let first = cases[0];
    let sector = sim.map.sector_at(sim.map.props[first].pos);
    sim.fault = Some(sector);
    let stock = sim.stock;
    work_at(&mut sim, 0, Focus::Prop(first));
    assert!(sim.grounded[sector]);
    assert_eq!(sim.fault, None);
    assert!(!sim.live_line(sector));
    assert_eq!(sim.shop.unfound, 0);
    assert_eq!(sim.shop.broken, vec![Kit::Drill]);
    assert_eq!(sim.stock, stock);
    let bench = station(&sim, Station::Bench);
    work_at(&mut sim, 0, Focus::Station(bench));
    assert!(sim.shop.broken.is_empty());
    assert_eq!(sim.shop.available(Kit::Drill), 1);
    work_at(&mut sim, 0, Focus::Prop(cases[1]));
    assert_eq!(sim.stock, stock + CASE_STOCK);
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
fn eaten_tools_enter_repair_queue_and_can_be_rebuilt() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Wrench);
    let mimic = 3;
    sim.actors[mimic].grip = Grip::Grapple { victim: 0, t: 1.0, len: 1.0 };
    sim.actors[0].held = Held::Grappled(mimic);
    sim.step();
    assert!(!sim.actors[0].alive);
    assert_eq!(sim.actors[0].kit, Kit::None);
    assert_eq!(sim.shop.available(Kit::Wrench), 0);
    assert_eq!(sim.shop.broken, vec![Kit::Wrench]);
    let bench = station(&sim, Station::Bench);
    work_at(&mut sim, 1, Focus::Station(bench));
    assert!(sim.shop.broken.is_empty());
    assert_eq!(sim.shop.available(Kit::Wrench), 1);
}

#[test]
fn fault_interlocks_real_and_disguised_cradles_and_repairs_permanently() {
    let mut sim = stage(3);
    let mimic = 3;
    let sector = 1;
    let cradle = sim.map.cradles[sector];
    let machine = sim.map.stations.iter().position(|s| s.what == Station::Machine && s.sector == sector).unwrap();
    sim.keys[sector] = true;
    let p = sim.map.props[cradle].pos;
    let hunter = &mut sim.actors[mimic];
    (hunter.pos, hunter.kind, hunter.native, hunter.setting, hunter.set, hunter.used) = (p, CRADLE, false, true, 1.0, false);
    let fake = Focus::Prop(DISGUISED + mimic);
    let real = Focus::Prop(cradle);
    assert!(matches!(sim.offer(0, real), Some(Job::Search(_))));
    assert!(matches!(sim.offer(0, fake), Some(Job::Search(_))));
    sim.sabotage = 0.0;
    let aim = aim_at(&mut sim, mimic, Focus::Station(machine));
    sim.actors[mimic].setting = false;
    sim.actors[mimic].set = 0.0;
    sim.steer(mimic, Input { buttons: btn::USE, ..aim });
    for _ in 0..((SABOTAGE_HOLD / DT) as usize + 3) { sim.step(); }
    assert_eq!(sim.fault, Some(sector));
    sim.actors[mimic].pos = p;
    sim.actors[mimic].setting = true;
    sim.actors[mimic].set = 1.0;
    sim.steer(mimic, Input::default());
    assert_eq!(sim.offer(0, real), None);
    assert_eq!(sim.offer(0, fake), None);
    let clock = sim.clock;
    sim.step();
    assert_eq!(sim.gas.drain.fault, FAULT_DRAIN);
    assert!((clock - sim.clock - DT * (1.0 + FAULT_DRAIN + sim.gas.drain.pipes)).abs() < 0.0001);
    sim.actors[mimic].pos = LIFT;
    work_at(&mut sim, 0, Focus::Station(machine));
    assert_eq!(sim.fault, None);
    assert!(sim.grounded[sector]);
    sim.sabotage = 0.0;
    sim.actors[mimic].pos = sim.map.stations[machine].pos;
    assert!(!sim.can_cut(mimic, machine));
    assert!(matches!(sim.offer(0, real), Some(Job::Search(_))));
}

#[test]
fn wrench_reduces_splice_and_dial_work() {
    let mut plain = stage(3);
    let mut equipped = stage(3);
    equipped.actors[0].kit = Kit::Wrench;
    for sim in [&mut plain, &mut equipped] {
        sim.shop.recover(Kit::Drill);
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
    sim.shop.recover(Kit::Drill);
    sim.shop.recover(Kit::Drill);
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
    sim.shop.recover(Kit::Drill);
    sim.shop.recover(Kit::Drill);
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
    assert!(genuine[51] > 0.0);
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
