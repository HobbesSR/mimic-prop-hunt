mod common;

use common::aim_at;
use mimic_core::dormant::Awake;
use mimic_core::map::*;
use mimic_core::math::*;
use mimic_core::sim::*;
use mimic_core::tuning::*;
use mimic_core::workshop::{Kit, Workshop};

fn stage(crew: usize) -> Sim {
    waking(crew, Awake::PLAYED)
}

/// Dormant rules keep their tests, so that they still work on the day somebody wants them back.
fn waking(crew: usize, awake: Awake) -> Sim {
    let mut sim = Sim::waking(42, crew, 1, awake);
    for actor in &mut sim.actors { actor.human = true; }
    sim
}

fn station(sim: &Sim, what: Station) -> usize {
    sim.map.stations.iter().position(|s| s.what == what).unwrap()
}

fn work_at(sim: &mut Sim, i: usize, target: Focus) {
    let aim = common::drive_job(sim, i, target);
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

/// Put a region's machine right without the walk.
fn mended(sim: &mut Sim, sector: usize) -> usize {
    let m = machine(sim, sector);
    sim.testbed_works(m, false, 0.0);
    m
}

fn equip(sim: &mut Sim, i: usize, what: Station) {
    // Nobody is issued a harness or a drill. Say that somebody has found one and brought it home.
    if matches!(what, Station::Harness | Station::Drill) && sim.actors[i].kit != what.kit() && sim.shop.available(what.kit()) == 0 {
        sim.shop.rack[what.kit() as usize - 1] += 1;
    }
    tap(sim, i, Focus::Station(station(sim, what)));
}

fn tap(sim: &mut Sim, i: usize, target: Focus) {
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
        let heavy = crew.div_ceil(CREW_PER_HEAVY) as u8;
        assert_eq!(sim.shop.rack, [copies, 0, 0, copies], "the last shift never hung up the rest");
        for tool in [Loot::Drill, Loot::Harness] { assert_eq!(sim.hidden_away(tool), (heavy + LEFT_OUT) as usize); }
        for tool in [Loot::Wrench, Loot::Crimper] { assert_eq!(sim.hidden_away(tool), SPARE_PAIRS); }
        assert_eq!(sim.shop.kits, KIT_START);
        let full = waking(crew, Awake::FULL_WALL);
        assert_eq!(full.shop.rack, [copies, heavy, heavy, copies]);
        for tool in [Loot::Drill, Loot::Harness, Loot::Wrench, Loot::Crimper] { assert_eq!(full.hidden_away(tool), 1); }
    }
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Wrench);
    assert_eq!(sim.actors[0].kit, Kit::Wrench);
    assert_eq!(sim.shop.rack, [0, 0, 0, 1]);
    equip(&mut sim, 0, Station::Crimper);
    assert_eq!(sim.actors[0].kit, Kit::Crimper);
    assert_eq!(sim.shop.rack, [1, 0, 0, 0]);
    equip(&mut sim, 0, Station::Crimper);
    assert_eq!(sim.actors[0].kit, Kit::None);
    assert_eq!(sim.shop.rack, [1, 0, 0, 1]);
}

#[test]
fn a_find_for_the_crew_pays_the_searcher_once_too() {
    for (loot, fuel, awake, flares, paid) in [
        (Loot::Collar, FUEL_MAX, Awake::PLAYED, 0, None),
        (Loot::Collar, FUEL_MAX - 5.0, Awake::PLAYED, 0, Some(5.0)),
        (Loot::Drill, FUEL_MAX - CACHE_FUEL, Awake::PLAYED, 0, Some(CACHE_FUEL)),
        (Loot::Core, FUEL_MAX, Awake::PLAYED, 0, None),
        (Loot::Collar, FUEL_MAX, Awake::FLARES.with_defaults(), 1, Some(0.0)),
    ] {
        let mut sim = stage(3);
        sim.awake = awake;
        let lid = sim.map.props.iter().position(|p| p.can_be_case() && p.loot == loot).unwrap();
        sim.actors[0].kit = Kit::Wrench;
        sim.actors[0].fuel = fuel;
        work_at(&mut sim, 0, Focus::Prop(lid));
        assert_eq!(sim.actors[0].fuel, FUEL_MAX);
        assert_eq!(sim.actors[0].flares, flares);
        assert_eq!(sim.actors[1].flares, 0);
        assert_eq!(sim.offer(0, Focus::Prop(lid)), None);
        assert_eq!(sim.shop.collars, u8::from(loot == Loot::Collar));
        assert_eq!(sim.tools.len(), usize::from(loot == Loot::Drill));
        let receipts: Vec<_> = sim.events.iter().filter(|e| e.what == What::Provisioned).map(|e| (e.to, e.b)).collect();
        assert_eq!(receipts, paid.map(|fuel| (To::One(0), fuel)).into_iter().collect::<Vec<_>>());
    }
}

#[test]
fn every_shift_deals_the_same_crew_finds_and_no_lid_is_empty() {
    for crew in [1, 4, 8] {
        let mut dealt = vec![];
        for seed in 0..12 {
            let sim = Sim::new(seed, crew, 1);
            let lids: Vec<_> = sim.map.props.iter().enumerate().filter(|(_, p)| p.can_be_case()).collect();
            assert_eq!(lids.len(), LIDS * (SECTORS - 1) + 2 * SPARE_PAIRS + sim.hidden_away(Loot::Boost));
            let mut finds: Vec<_> = lids.iter().map(|(_, p)| p.loot as u8).collect();
            finds.sort_unstable();
            assert!(!finds.contains(&(Loot::Empty as u8)));
            assert_eq!(finds.iter().filter(|&&f| f == Loot::Core as u8).count(), sim.to_find() as usize + SPARE_CELLS);
            // A cell and a drill call for help. Anything else is a surprise.
            for (h, p) in lids {
                assert_eq!(sim.shop.cases.contains(&h), matches!(p.loot, Loot::Core | Loot::Drill));
            }
            finds.retain(|&f| f != Loot::Boost as u8);
            dealt.push(finds);
        }
        dealt.dedup();
        assert_eq!(dealt.len(), 1, "{crew} miners");
    }
}

#[test]
fn the_further_in_a_box_stands_the_better_what_it_holds() {
    let (mut tools, mut tools_dug, mut cells, mut cells_in, mut near, mut near_cells) = (0, 0, 0, 0, 0, 0);
    for seed in 0..60 {
        let sim = Sim::new(seed, 4, 3);
        for p in sim.map.props.iter().filter(|p| p.can_be_case()) {
            let rung = sim.map.rung(p.front(0.5));
            let tool = matches!(p.loot, Loot::Drill | Loot::Wrench | Loot::Crimper | Loot::Harness);
            assert!(!tool || rung > 1, "seed {seed}: a tool in a first room");
            tools += tool as i32;
            tools_dug += (tool && rung == 3) as i32;
            cells += (p.loot == Loot::Core) as i32;
            cells_in += (p.loot == Loot::Core && rung > 1) as i32;
            near += (rung == 1) as i32;
            near_cells += (rung == 1 && p.loot == Loot::Core) as i32;
        }
        // Somebody always missed one, so that a first room is still worth a look.
        assert!(sim.map.props.iter().any(|p| p.can_be_case() && p.loot == Loot::Core && sim.map.rung(p.front(0.5)) == 1), "seed {seed}");
    }
    assert!(tools_dug * 10 > tools * 7, "{tools_dug} of {tools} tools lie in small workings");
    assert!(cells_in * 10 > cells * 7, "{cells_in} of {cells} cells lie past the first rooms");
    assert!(near_cells * 2 < near, "{near_cells} of {near} boxes in first rooms hold a cell");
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
fn gas_eats_every_tool_but_the_wrench_and_each_wearer_mends_their_own() {
    let mut sim = waking(4, Awake::TOOL_WEAR);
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
    for (a, kit) in sim.actors[1..4].iter().zip([Kit::Harness, Kit::Drill, Kit::Crimper]) {
        assert!(a.kit == kit && a.spent() && a.working() == Kit::None, "{kit:?} stays on their suit and does nothing");
    }
    let losses: Vec<_> = sim.events.iter().filter(|e| e.what == What::KitLost).map(|e| e.loss).collect();
    assert_eq!(losses, [Some(KitLoss::Gas); 3]);
    assert!(sim.actors[..4].iter().all(|a| a.alive));
    assert_eq!(sim.actors[0].kit, Kit::Wrench, "whatever else is broken, the wrench starts the way back");
    sim.gas.spores.clear();
    let (bench, press) = (station(&sim, Station::Bench), station(&sim, Station::KitBench));
    sim.shop.kits = 0;
    assert_eq!(sim.offer(3, Focus::Station(press)), None, "a broken crimper makes nothing");
    assert_eq!(sim.offer(0, Focus::Station(bench)), None, "nobody mends what another wears");
    for i in 1..4 {
        let kit = sim.actors[i].kit;
        work_at(&mut sim, i, Focus::Station(bench));
        assert!(sim.actors[i].has(kit) && sim.actors[i].wear == 0.0);
    }
    assert_eq!(sim.offer(3, Focus::Station(press)), Some(Job::Assemble(press)));
}

/// Down the trunk and back to the start each second, with whatever they have on.
fn pace_about(sim: &mut Sim, i: usize, buttons: u32, seconds: f32) {
    for t in 0..(seconds / DT) as usize {
        if t % 60 == 0 { sim.actors[i].pos = LIFT + v2(0.0, 7.0); }
        sim.actors[i].fuel = 90.0;
        sim.steer(i, Input { buttons, mz: 1.0, yaw: std::f32::consts::PI, ..Input::default() });
        sim.step();
    }
}

#[test]
fn a_harness_takes_two_loads_and_leaves_the_hands_free() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Harness);
    let (walk, sprint) = sim.speeds(0);
    // A cell from its cradle, and then another, with nothing in the hands.
    let full: Vec<usize> = (1..SECTORS).map(|s| sim.map.cradles[s]).filter(|&h| !sim.map.props[h].used).take(3).collect();
    for &h in &full[..2] { work_at(&mut sim, 0, Focus::Prop(h)); }
    let a = &sim.actors[0];
    assert!((a.cells, a.loads()) == (2, HOOKS) && a.hauling() && !a.laden() && !a.burdened());
    assert_eq!(sim.speeds(0), (walk, sprint), "it takes the weight");
    assert_eq!(sim.offer(0, Focus::Prop(full[2])), None, "both hooks are full");
    // The hands still open a lid. What does not fit goes on the floor.
    let lid = sim.map.props.iter().position(|p| p.loot == Loot::Core && !p.used && p.kind != CRADLE).unwrap();
    work_at(&mut sim, 0, Focus::Prop(lid));
    assert_eq!((sim.actors[0].cells, sim.cores.len()), (2, 1));
    // Nor does drawing a spray cost them anything.
    let aim = Input::default();
    sim.steer(0, aim);
    sim.step();
    sim.steer(0, Input { buttons: btn::DRAW, ..aim });
    sim.step();
    sim.steer(0, aim);
    for _ in 0..90 { sim.step(); }
    assert_eq!((sim.actors[0].tool, sim.actors[0].cells), (Tool::Spray, 2));
    // Q sets them down one at a time.
    for left in [1, 0] {
        sim.steer(0, Input { buttons: btn::DROP, ..aim });
        sim.step();
        sim.steer(0, aim);
        sim.step();
        assert_eq!(sim.actors[0].cells, left);
    }
    let cells = &sim.cores;
    assert!(cells.len() == 3 && cells[1].dist(cells[2]) > 0.2, "side by side");
    // An armful goes on a hook just as well, and into the cart from there without the cell getting in the way.
    (sim.actors[0].cells, sim.actors[0].ore) = (1, 0);
    assert_eq!(sim.actors[0].ore_room(), ORE_CAP);
    sim.actors[0].ore = ORE_CAP;
    let cart = station(&sim, Station::Cart);
    assert_eq!(sim.offer(0, Focus::Station(cart)), Some(Job::Deposit(cart)));
    work_at(&mut sim, 0, Focus::Station(cart));
    assert_eq!((sim.ore, sim.actors[0].ore, sim.actors[0].cells), (ORE_CAP, 0, 1));
    // A repair kit still takes both hands.
    sim.actors[0].parts = true;
    assert!(sim.actors[0].laden() && sim.actors[0].ore_room() == 0 && !sim.actors[0].cell_room());
}

#[test]
fn running_with_a_load_shakes_a_harness_apart_and_walking_does_not() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Harness);
    pace_about(&mut sim, 0, btn::SPRINT, 5.0);
    assert_eq!(sim.actors[0].wear, 0.0, "there is nothing on it");
    sim.actors[0].cells = 1;
    pace_about(&mut sim, 0, 0, 5.0);
    assert_eq!(sim.actors[0].wear, 0.0, "it is made for walking");
    pace_about(&mut sim, 0, btn::SPRINT, 5.0);
    let one = sim.actors[0].wear;
    assert!(one > 0.1 && one < 5.5 / HARNESS_RUN, "{one}");
    sim.actors[0].wear = 0.0;
    sim.actors[0].ore = ORE_CAP;
    pace_about(&mut sim, 0, btn::SPRINT, 5.0);
    assert!((sim.actors[0].wear - 2.0 * one).abs() < 0.02, "two loads shake it twice as hard");
    // It gives, and both of them fall.
    pace_about(&mut sim, 0, btn::SPRINT, HARNESS_RUN * 0.5);
    let a = &sim.actors[0];
    assert!(a.spent() && !a.hauling() && a.kit == Kit::Harness);
    assert!(sim.events.iter().any(|e| e.loss == Some(KitLoss::Sprint)));
    assert_eq!((sim.cores.len(), sim.heaps.len()), (1, 1));
    // From here on it is only something to wear.
    sim.actors[0].cells = 1;
    assert!(sim.actors[0].laden() && !sim.actors[0].cell_room() && sim.speeds(0).0 < WALK * 0.6);
}

#[test]
fn whoever_is_caught_in_a_harness_has_it_torn_and_the_bench_puts_it_back() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Harness);
    let bench = Focus::Station(station(&sim, Station::Bench));
    assert_eq!(sim.offer(0, bench), None, "nothing wrong with it");
    // Shaken about, it needs one lead. Anybody can do it.
    sim.actors[0].wear = REFIT_WEAR;
    (sim.actors[0].cells, sim.actors[0].ore) = (1, 3);
    let aim = aim_at(&mut sim, 0, bench);
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    let quick = sim.actors[0].work.last;
    assert!(quick > 0, "both hooks can stay full while tightening the harness");
    sim.steer(0, aim);
    sim.step();
    let hunter = (3..sim.actors.len()).next().unwrap();
    sim.snare(hunter, 0);
    assert!(sim.actors[0].harnessed() && sim.actors[0].hauling(), "a loose hold is not enough");
    sim.grapple(hunter, 0, false);
    let a = &sim.actors[0];
    assert!(a.spent() && !a.hauling());
    assert!(sim.events.iter().any(|e| e.loss == Some(KitLoss::Pin)));
    assert_eq!((sim.cores.len(), sim.heaps[0].1), (1, 3));
    sim.actors[0].held = Held::No;
    sim.actors[hunter].grip = Grip::Open;
    sim.actors[hunter].pos = LIFT;
    let aim = aim_at(&mut sim, 0, bench);
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert!(sim.actors[0].work.last > quick, "in pieces it needs them all");
    work_at(&mut sim, 0, bench);
    assert!(sim.actors[0].harnessed() && sim.actors[0].wear == 0.0);
    // Claws have nothing to get hold of on a steel vise.
    sim.sabotage = 0.0;
    assert!(!sim.live(station(&sim, Station::Bench)) && sim.live(station(&sim, Station::KitBench)));
    // One from under a lid is as good as new.
    let lid = sim.map.props.iter().position(|p| p.loot == Loot::Harness).unwrap();
    work_at(&mut sim, 1, Focus::Prop(lid));
    assert!(sim.actors[1].harnessed());
}

#[test]
fn a_full_socket_by_the_lift_gives_nothing_to_somebody_with_a_cell_to_put_in() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Harness);
    let open: Vec<usize> = sim.map.sockets.iter().copied().filter(|&h| sim.map.props[h].used).take(2).collect();
    sim.actors[0].cells = 2;
    work_at(&mut sim, 0, Focus::Prop(open[0]));
    assert_eq!((sim.actors[0].cells, sim.map.props[open[0]].used), (1, false));
    assert_eq!(sim.offer(0, Focus::Prop(open[0])), None);
    work_at(&mut sim, 0, Focus::Prop(open[1]));
    assert_eq!(sim.actors[0].cells, 0);
    assert_eq!(sim.offer(0, Focus::Prop(open[0])), Some(Job::Search(open[0])), "and then they can change their mind");
}

#[test]
fn a_burst_dries_the_line_shelters_the_crew_and_takes_two_visits() {
    for wrench in [false, true] {
        let mut sim = stage(3);
        mended(&mut sim, EXCAVATION);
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
        assert_eq!(sim.actors[0].work.last, if wrench { 3 } else { 6 });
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
    // Well clear of the pipe until it has burst.
    sim.actors[hunter].pos = sim.nav.nearest(LIFT + v2(0.0, 9.0));
    let pump = mended(&mut sim, s);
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
    sim.testbed_works(pump, true, 0.0);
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
fn only_the_crimper_makes_a_kit_and_only_the_wrench_mends_a_machine() {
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
    let before = sim.event_seq;
    tap(&mut sim, 1, at);
    assert!(!sim.actors[1].parts && sim.shop.kits == KIT_RACK);
    assert!(sim.events.iter().any(|e| e.seq > before && e.what == What::KitReturned && e.a == 1.0));
    assert!(!sim.events.iter().any(|e| e.seq > before && e.what == What::KitMade));
    tap(&mut sim, 1, at);
    let machine = mended(&mut sim, REFINERY);
    eat_through(&mut sim, machine);
    assert!(sim.works[machine].broken);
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
    let mut sim = waking(3, Awake::TOOL_WEAR);
    let (vise, bench) = (station(&sim, Station::Bench), station(&sim, Station::KitBench));
    for s in [vise, bench] { eat_through(&mut sim, s); }
    assert!(sim.works[vise].broken && sim.works[bench].broken);
    (sim.shop.rack, sim.shop.kits) = ([1, 0, 0, 0], 0);
    (sim.actors[1].kit, sim.actors[1].wear) = (Kit::Crimper, 1.0);
    assert_eq!(sim.offer(0, Focus::Station(vise)), None);
    equip(&mut sim, 0, Station::Wrench);
    for s in [vise, bench] {
        assert_eq!(sim.offer(0, Focus::Station(s)), Some(Job::Repair(s)));
        work_at(&mut sim, 0, Focus::Station(s));
        assert!(!sim.works[s].broken);
    }
    work_at(&mut sim, 1, Focus::Station(vise));
    work_at(&mut sim, 1, Focus::Station(bench));
    assert_eq!(sim.shop.kits, 1);
}

#[test]
fn a_broken_machine_keeps_its_place_and_picks_up_where_it_stopped() {
    let mut sim = stage(3);
    let m = mended(&mut sim, PROCESSING);
    for _ in 0..(PRESS_EVERY * 0.5 / DT) as usize { sim.step(); }
    let made = sim.made[PROCESSING];
    assert!((made - 0.5).abs() < 0.05, "{made}");
    eat_through(&mut sim, m);
    let made = sim.made[PROCESSING];
    for _ in 0..600 { sim.step(); }
    assert_eq!((sim.made[PROCESSING], sim.ore), (made, 0));
    (sim.actors[0].kit, sim.actors[0].parts) = (Kit::Wrench, true);
    work_at(&mut sim, 0, Focus::Station(m));
    for _ in 0..(PRESS_EVERY * 0.6 / DT) as usize { sim.step(); }
    assert_eq!(sim.ore, 1);
}

#[test]
fn a_lift_called_in_the_dark_takes_as_long_as_any_other() {
    let mut sim = stage(3);
    sim.grid = 0.0;
    let call = Focus::Station(station(&sim, Station::Lift));
    for h in sim.map.sockets.clone() { sim.testbed_cell(h, true); }
    sim.ore = sim.quota;
    for _ in 0..600 { sim.step(); }
    assert!(sim.blackout() && sim.lift == Lift::Waiting);
    work_at(&mut sim, 0, call);
    assert!(matches!(sim.lift, Lift::Called(t) if t > LIFT_ETA - 1.0));
    for _ in 0..(LIFT_ETA / DT) as usize + 5 { sim.step(); }
    assert!(matches!(sim.lift, Lift::Open(_)));
}

#[test]
fn spare_workshop_tools_have_their_own_lids_and_leave_the_wall_stock_intact() {
    for (find, worn) in [(Loot::Wrench, Kit::None), (Loot::Crimper, Kit::Drill)] {
        let mut sim = stage(3);
        let rack = sim.shop.rack;
        let lid = sim.map.props.iter().position(|p| p.can_be_case() && p.loot == find).unwrap();
        sim.actors[0].kit = worn;
        work_at(&mut sim, 0, Focus::Prop(lid));
        assert_eq!(sim.shop.rack, rack);
        assert_eq!(sim.hidden_away(find), SPARE_PAIRS - 1);
        assert_eq!(sim.offer(0, Focus::Prop(lid)), None);
        if worn == Kit::None {
            assert_eq!(sim.actors[0].kit, find.kit());
            assert!(sim.tools.is_empty());
        } else {
            assert_eq!(sim.actors[0].kit, worn);
            assert_eq!(sim.tools[0].kit, find.kit());
            tap(&mut sim, 1, Focus::Tool(0));
            assert_eq!(sim.actors[1].kit, find.kit());
        }
    }
}

#[test]
fn a_found_tool_goes_on_a_bare_suit_or_waits_on_the_floor() {
    let mut sim = stage(3);
    let find = |sim: &Sim, loot: Loot| sim.map.props.iter().position(|p| p.loot == loot && !p.used).unwrap();
    let drill = find(&sim, Loot::Drill);
    work_at(&mut sim, 0, Focus::Prop(drill));
    assert_eq!((sim.actors[0].kit, sim.tools.len()), (Kit::Drill, 0));
    let harness = find(&sim, Loot::Harness);
    work_at(&mut sim, 0, Focus::Prop(harness));
    let left = sim.tools[0];
    assert_eq!((sim.actors[0].kit, left.kit, sim.shop.rack), (Kit::Drill, Kit::Harness, [1, 0, 0, 1]), "nothing crosses the mine by itself");
    assert!(left.at.dist(sim.map.props[harness].pos) < 2.5 && sim.map.sd(left.at) > 0.2);
    // Changing leaves the old one in its place, as worn as it was. Full hands can't.
    sim.actors[0].wear = 0.4;
    sim.actors[0].parts = true;
    tap(&mut sim, 0, Focus::Tool(0));
    assert_eq!(sim.actors[0].kit, Kit::Drill);
    sim.actors[0].parts = false;
    tap(&mut sim, 0, Focus::Tool(0));
    assert_eq!((sim.actors[0].kit, sim.actors[0].wear), (Kit::Harness, 0.0));
    assert_eq!((sim.tools[0].kit, sim.tools[0].wear, sim.tools[0].at), (Kit::Drill, 0.4, left.at));
    // A bare suit clears the floor, and another of the same is no use to anybody.
    tap(&mut sim, 1, Focus::Tool(0));
    assert_eq!((sim.actors[1].kit, sim.tools.len()), (Kit::Drill, 0));
    sim.testbed_tool(left.at, Kit::Drill);
    tap(&mut sim, 1, Focus::Tool(0));
    assert_eq!((sim.actors[1].wear, sim.tools.len(), sim.tools[0].wear), (0.0, 1, 0.4), "but a sounder one is");
    let collar = find(&sim, Loot::Collar);
    work_at(&mut sim, 0, Focus::Prop(collar));
    assert_eq!(sim.shop.collars, 1);
    let cell = find(&sim, Loot::Core);
    work_at(&mut sim, 0, Focus::Prop(cell));
    assert!(sim.actors[0].cells > 0);
}

#[test]
fn a_bot_picks_up_a_better_tool_but_never_leaves_the_crew_without_a_wrench() {
    for (kit, takes) in [(Kit::None, true), (Kit::Wrench, false)] {
        let mut sim = Sim::new(42, 3, 1);
        sim.actors[3].alive = false;
        for (i, kit) in [(1, if kit == Kit::None { Kit::Wrench } else { Kit::None }), (2, Kit::Crimper)] {
            (sim.actors[i].human, sim.actors[i].kit) = (true, kit);
        }
        sim.actors[0].kit = kit;
        let floor = sim.nav.nearest(sim.actors[0].pos + v2(0.0, 4.0));
        sim.testbed_tool(floor, Kit::Drill);
        for _ in 0..60 * 20 { sim.step(); if sim.actors[0].kit == Kit::Drill { break; } }
        assert_eq!(sim.actors[0].kit == Kit::Drill, takes, "{kit:?}");
    }
}

#[test]
fn an_armful_weighs_what_a_cell_does_and_a_drill_cuts_one_in_a_breath() {
    let mut sim = stage(3);
    let unloaded = sim.speeds(0);
    sim.actors[0].cells = 1;
    let with_cell = sim.speeds(0);
    (sim.actors[0].cells, sim.actors[0].ore) = (0, 2);
    let halfway = sim.speeds(0);
    sim.actors[0].ore = ORE_CAP;
    assert!((sim.speeds(0).0 - with_cell.0).abs() < 1e-4 && with_cell.0 < halfway.0 && halfway.0 < unloaded.0);
    sim.actors[0].kit = Kit::Harness;
    assert_eq!(sim.speeds(0), unloaded);
    sim.actors[0].ore = 0;
    sim.actors[0].kit = Kit::Drill;
    // Nothing to aim. Hold on, and a lump comes out for every bite until the seam is dry.
    let vein = 0;
    let aim = aim_at(&mut sim, 0, Focus::Vein(vein));
    sim.steer(0, aim);
    sim.step();
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    for _ in 0..(DRILL * ORE_CAP as f32 / DT) as usize + 8 { sim.step(); }
    assert_eq!(sim.map.veins[vein].left, 0);
    assert_eq!(sim.actors[0].wear, ORE_CAP as f32 / DRILL_LIFE);
    assert_eq!(sim.heaps.iter().map(|h| h.1).collect::<Vec<_>>(), [ORE_CAP], "one seam, one armful");
    assert_eq!(sim.offer(0, Focus::Vein(vein)), None);
}

#[test]
fn the_last_cut_pays_out_once_and_leaves_a_broken_drill_on_the_suit() {
    let mut sim = stage(3);
    equip(&mut sim, 0, Station::Drill);
    let aim = aim_at(&mut sim, 0, Focus::Vein(0));
    let holding = Input { buttons: btn::USE, ..aim };
    sim.steer(0, holding);
    for _ in 0..(DRILL / DT / 2.0) as usize { sim.step(); }
    sim.steer(0, aim);
    sim.step();
    assert_eq!(sim.actors[0].wear, 0.0, "letting go before the cut costs nothing");
    sim.actors[0].wear = 1.0 - 1.0 / DRILL_LIFE;
    sim.steer(0, holding);
    for _ in 0..(DRILL * 2.0 / DT) as usize { sim.step(); }
    assert_eq!(sim.map.veins[0].left, ORE_CAP - 1);
    assert_eq!(sim.heaps[0].1, 1);
    assert_eq!((sim.actors[0].kit, sim.actors[0].job), (Kit::Drill, Job::None));
    assert!(sim.actors[0].spent());
    assert!(sim.events.iter().any(|e| e.what == What::KitLost && e.loss == Some(KitLoss::Cut)));
    let bench = station(&sim, Station::Bench);
    work_at(&mut sim, 0, Focus::Station(bench));
    assert!(sim.actors[0].has(Kit::Drill));
    assert_eq!(sim.actors[0].wear, 0.0);
}

#[test]
fn a_pick_gets_the_loose_lumps_and_leaves_the_rest_for_the_drill() {
    let mut sim = stage(3);
    let seam = Focus::Vein(0);
    // One long go at it, until nothing more comes.
    work_at(&mut sim, 0, seam);
    assert_eq!(sim.actors[0].ore, 0, "the lumps land on the floor");
    assert_eq!(sim.heaps.iter().map(|h| h.1).sum::<i32>(), LOOSE);
    assert_eq!(sim.map.veins[0].left, ORE_CAP - LOOSE);
    assert_eq!(sim.offer(0, seam), None, "the rest is too deep");
    sim.actors[0].kit = Kit::Drill;
    assert_eq!(sim.offer(0, seam), Some(Job::Mine(0)));
}

/// A grown root on open floor, with a miner looking down at it from arm's length.
fn at_a_root(sim: &mut Sim) -> (usize, Input) {
    let spot = (0..sim.map.veins.len()).map(|v| sim.nav.nearest(sim.map.veins[v].pos + V2::facing(sim.map.veins[v].yaw) * -3.0))
        .find(|&p| sim.map.sd(p) > 1.6 && sim.map.sees(p, p + v2(0.0, 1.3))).expect("open floor");
    bloom(sim, spot);
    let (id, at) = (sim.gas.spores[0].id, sim.gas.spores[0].gas.pos);
    let mut aim = Input::default();
    let found = (0..96).any(|k| {
        let p = at + V2::facing((k / 3) as f32 * 0.196) * 1.2;
        (aim.yaw, aim.pitch) = ((at - p).yaw(), [-0.9, -0.75, -0.6][k % 3]);
        let a = &mut sim.actors[0];
        (a.pos, a.yaw, a.pitch, a.kit) = (p, aim.yaw, aim.pitch, Kit::Drill);
        sim.aim(0, REACH) == Focus::Root(id)
    });
    assert!(found, "no way to look at the root");
    (id, aim)
}

#[test]
fn the_drill_grinds_a_stage_at_a_time_without_a_spray() {
    let mut sim = stage(3);
    let (id, aim) = at_a_root(&mut sim);
    let sprays = sim.actors[0].charges;
    assert_eq!(sim.offer(0, Focus::Root(id)), Some(Job::Uproot(id)));
    sim.actors[0].kit = Kit::Wrench;
    assert_eq!(sim.offer(0, Focus::Root(id)), None);
    sim.actors[0].kit = Kit::Drill;
    sim.steer(0, aim);
    sim.step();
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert!(matches!(sim.actors[0].job, Job::Uproot(_)) && !sim.actors[0].head_down());
    let mut ticks = 1;
    for remaining in (0..3).rev() {
        let when = UPROOT_SETUP + (3 - remaining) as f32 * UPROOT_STAGE;
        while ticks as f32 * DT < when - DT {
            assert_eq!(sim.gas.living(id).unwrap().stage, remaining + 1);
            sim.step();
            ticks += 1;
        }
        for _ in 0..2 { sim.step(); ticks += 1; }
        assert_eq!(sim.gas.living(id).map_or(0, |s| s.stage), remaining);
    }
    assert!(sim.gas.living(id).is_none());
    assert_eq!(sim.actors[0].charges, sprays);
}

#[test]
fn a_worn_bit_can_finish_one_root_stage_without_starting_the_next() {
    let mut sim = stage(3);
    let (id, aim) = at_a_root(&mut sim);
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    for _ in 0..((UPROOT_SETUP + UPROOT_STAGE) / DT) as usize - 4 { sim.step(); }
    assert_eq!(sim.gas.living(id).unwrap().stage, 3);
    sim.actors[0].wear = 1.0 - 1.0 / DRILL_LIFE;
    for _ in 0..(UPROOT_STAGE / DT) as usize + 10 { sim.step(); }
    assert_eq!(sim.gas.living(id).unwrap().stage, 2);
    assert!(sim.actors[0].spent());
    assert_eq!(sim.offer(0, Focus::Root(id)), None, "a broken bit cuts nothing");
    assert!(sim.events.iter().any(|e| e.what == What::KitLost && e.loss == Some(KitLoss::Cut)));
    assert_eq!(sim.actors[0].job, Job::None);
}

#[test]
fn lifting_the_bit_keeps_the_cut_but_costs_another_setup() {
    let mut sim = stage(3);
    let (id, aim) = at_a_root(&mut sim);
    sim.steer(0, aim);
    sim.step();
    let drill = Input { buttons: btn::USE, ..aim };
    sim.steer(0, drill);
    for _ in 0..((UPROOT_SETUP + UPROOT_STAGE) / DT) as usize + 3 { sim.step(); }
    sim.steer(0, aim);
    sim.step();
    assert_eq!(sim.actors[0].job, Job::None);
    assert_eq!(sim.gas.living(id).unwrap().stage, 2);
    sim.steer(0, drill);
    for _ in 0..(UPROOT_STAGE / DT) as usize + 3 { sim.step(); }
    assert_eq!(sim.gas.living(id).unwrap().stage, 2);
    for _ in 0..((UPROOT_SETUP + UPROOT_STAGE) / DT) as usize { sim.step(); }
    assert!(sim.gas.living(id).is_none());
}

#[test]
fn a_miner_at_a_lock_can_be_taken_from_the_front_but_not_one_with_the_drill() {
    for (kit, job, taken) in [(Kit::None, Job::Mine(0), true), (Kit::Drill, Job::Mine(0), false), (Kit::None, Job::None, false)] {
        let mut sim = stage(3);
        let aim = aim_at(&mut sim, 0, Focus::Vein(0));
        let mimic = 3;
        let a = &mut sim.actors[0];
        (a.kit, a.job, a.job_len) = (kit, job, 9.0);
        let at = a.pos;
        // Off to one side, but well within what they would see if they looked up.
        let front = (0..40).map(|k| at + V2::facing(aim.yaw + 0.03 * k as f32 - 0.6) * 1.0)
            .find(|&p| sim.map.sd(p) > 0.3 && sim.map.sees(p, at)).expect("room in front");
        let m = &mut sim.actors[mimic];
        (m.pos, m.yaw, m.set, m.native) = (front, (at - front).yaw(), 0.0, true);
        let contact = sim.contact(mimic);
        assert_eq!((contact.prey == Some(0), contact.guarded), (taken, !taken), "{kit:?} {job:?}");
    }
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
    assert_eq!(sim.shop.available(Kit::Crimper), 1);
    assert_eq!(sim.shop.next_wear(Kit::Crimper as usize - 1), 0.6);
    assert_eq!(sim.parts.len(), 1, "what was in its hands lies where it fell");
}

#[test]
fn claws_wreck_a_bench_and_then_need_time_and_only_gas_gets_into_a_machine() {
    let mut sim = waking(3, Awake::TOOL_WEAR);
    let mimic = 3;
    let s = REFINERY;
    let m = mended(&mut sim, s);
    let (vise, bench) = (station(&sim, Station::Bench), station(&sim, Station::KitBench));
    let cut = |sim: &mut Sim, target: usize| {
        let aim = aim_at(sim, mimic, Focus::Station(target));
        sim.steer(mimic, Input { buttons: btn::USE, ..aim });
        for _ in 0..((SABOTAGE_HOLD / DT) as usize + 3) { sim.step(); }
        sim.steer(mimic, Input::default());
        sim.step();
    };
    cut(&mut sim, bench);
    assert!(!sim.works[bench].broken, "not in the first moments");
    sim.sabotage = 0.0;
    cut(&mut sim, bench);
    assert!(sim.works[bench].broken && sim.sabotage > SABOTAGE_COOLDOWN - 1.0);
    assert_eq!(sim.offer(mimic, Focus::Station(vise)), None);
    sim.sabotage = 0.0;
    sim.actors[mimic].pos = sim.map.stations[m].pos;
    assert!(!sim.can_cut(mimic, m));
    eat_through(&mut sim, m);
    assert!(!sim.running(s));
    // Pipes are for the roots.
    let valve = sim.gas.pipes[s].station;
    sim.sabotage = 0.0;
    sim.actors[mimic].pos = sim.map.stations[valve].pos;
    assert!(!sim.can_cut(mimic, valve));
}

#[test]
fn an_intact_tool_takes_one_lead_and_a_broken_one_takes_the_whole_panel() {
    for kit in [Kit::Drill, Kit::Crimper, Kit::Harness] {
        let mut sim = stage(3);
        let bench = Focus::Station(station(&sim, Station::Bench));
        let stock = sim.shop.kits;
        for (wear, leads) in [(REFIT_WEAR, 1), (1.0, 4)] {
            (sim.actors[0].kit, sim.actors[0].wear) = (kit, wear);
            let aim = aim_at(&mut sim, 0, bench);
            sim.steer(0, Input { buttons: btn::USE, ..aim });
            sim.step();
            assert!(matches!(sim.actors[0].job, Job::Rebuild(..)), "{kit:?} at {wear}");
            assert_eq!(sim.actors[0].work.last, leads);
            work_at(&mut sim, 0, bench);
            assert_eq!((sim.actors[0].kit, sim.actors[0].wear), (kit, 0.0));
            assert_eq!(sim.shop.kits, stock);
            assert_eq!(sim.offer(0, bench), None);
        }
    }
}

#[test]
fn a_break_during_refurbishment_needs_a_fresh_hold_and_the_full_panel() {
    let mut sim = stage(3);
    let bench = Focus::Station(station(&sim, Station::Bench));
    (sim.actors[0].kit, sim.actors[0].wear) = (Kit::Drill, 0.9999);
    let aim = aim_at(&mut sim, 0, bench);
    let hold = Input { buttons: btn::USE, ..aim };
    sim.steer(0, hold);
    sim.step();
    assert_eq!(sim.actors[0].work.last, 1);
    let at = sim.actors[0].pos;
    bloom(&mut sim, at);
    for _ in 0..12 { sim.step(); }
    assert!(sim.actors[0].spent());
    assert_eq!(sim.actors[0].job, Job::None);
    sim.steer(0, aim);
    sim.step();
    sim.steer(0, hold);
    sim.step();
    assert_eq!(sim.actors[0].work.last, 4);
}

#[test]
fn wrench_reduces_dial_work() {
    let mut plain = waking(3, Awake::TOOL_WEAR);
    let mut equipped = waking(3, Awake::TOOL_WEAR);
    equipped.actors[0].kit = Kit::Wrench;
    for sim in [&mut plain, &mut equipped] {
        sim.actors[0].job = Job::None;
        sim.steer(0, Input::default());
        sim.step();
        sim.actors[0].fuel = 10.0;
        let cabinet = station(sim, Station::Resupply);
        let aim = aim_at(sim, 0, Focus::Station(cabinet));
        sim.steer(0, Input { buttons: btn::USE, ..aim });
        sim.step();
        assert!(matches!(sim.actors[0].job, Job::Resupply(_)));
    }
    assert_eq!(plain.actors[0].work.last, 2);
    assert_eq!(equipped.actors[0].work.last, 1);
    assert!(equipped.actors[0].job_len < plain.actors[0].job_len);
}

#[test]
fn the_bench_needs_free_hands_and_a_worn_tool_on_your_own_suit() {
    let mut sim = waking(3, Awake::TOOL_WEAR);
    let vise = station(&sim, Station::Bench);
    for kit in [Kit::None, Kit::Wrench, Kit::Drill, Kit::Crimper, Kit::Harness] {
        let wearable = !matches!(kit, Kit::None | Kit::Wrench);
        for wear in [REFIT_WEAR - 0.01, REFIT_WEAR, 0.9, 1.0] {
            (sim.actors[0].kit, sim.actors[0].wear) = (kit, wear);
            let expected = (wearable && wear >= REFIT_WEAR).then_some(Job::Rebuild(vise, kit));
            assert_eq!(sim.offer(0, Focus::Station(vise)), expected, "{kit:?} at {wear}");
            sim.actors[0].parts = true;
            assert_eq!(sim.offer(0, Focus::Station(vise)), None);
            sim.actors[0].parts = false;
        }
    }
}

#[test]
fn a_tool_set_down_keeps_its_wear_and_anybody_can_take_it() {
    let mut sim = waking(3, Awake::TOOL_WEAR);
    let tap = |sim: &mut Sim, i: usize| {
        for buttons in [btn::DROP, 0] {
            let input = Input { buttons, ..sim.actors[i].input };
            sim.steer(i, input);
            sim.step();
        }
    };
    (sim.actors[0].kit, sim.actors[0].wear, sim.actors[0].cells) = (Kit::Harness, 0.5, 1);
    tap(&mut sim, 0);
    assert!(sim.actors[0].harnessed() && sim.actors[0].cells == 0, "the load goes first");
    for (kit, wear) in [(Kit::Harness, 0.5), (Kit::Drill, 1.0)] {
        (sim.actors[0].kit, sim.actors[0].wear) = (kit, wear);
        sim.tools.clear();
        sim.actors[0].job = Job::Draw;
        sim.actors[0].job_len = 9.0;
        tap(&mut sim, 0);
        assert_eq!(sim.actors[0].kit, kit, "not in the middle of something");
        sim.actors[0].job = Job::None;
        tap(&mut sim, 0);
        assert_eq!((sim.actors[0].kit, sim.actors[0].wear), (Kit::None, 0.0));
        assert_eq!(sim.tools.iter().map(|t| (t.kit, t.wear)).collect::<Vec<_>>(), [(kit, wear)]);
        assert!(sim.events.iter().any(|e| e.what == What::ToolDropped));
        tap(&mut sim, 0);
        assert_eq!(sim.tools.len(), 1, "there is nothing left to put down");
    }
    // Somebody else picks it up and mends it.
    sim.actors[1].kit = Kit::None;
    let aim = aim_at(&mut sim, 1, Focus::Tool(0));
    sim.steer(1, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert!(sim.actors[1].kit == Kit::Drill && sim.actors[1].spent() && sim.tools.is_empty());
    let vise = station(&sim, Station::Bench);
    work_at(&mut sim, 1, Focus::Station(vise));
    assert!(sim.actors[1].has(Kit::Drill));
}

#[test]
fn a_bot_takes_its_broken_drill_to_the_bench_and_keeps_it() {
    let mut sim = waking(3, Awake::TOOL_WEAR);
    let bench = station(&sim, Station::Bench);
    let at = &sim.map.stations[bench];
    sim.actors[0].pos = sim.nav.nearest(at.pos - V2::facing(at.yaw) * 3.0);
    (sim.actors[0].human, sim.actors[0].kit, sim.actors[0].wear) = (false, Kit::Drill, 1.0);
    for _ in 0..1200 {
        sim.step();
        if sim.actors[0].wear < 1.0 { break; }
    }
    assert!(sim.actors[0].has(Kit::Drill) && sim.tools.is_empty());
}

#[test]
fn repair_tools_cover_each_broken_fixture() {
    let mut sim = waking(3, Awake::ALL);
    let fixtures: Vec<_> = sim.map.stations.iter().enumerate()
        .filter(|(_, at)| at.what.breaks()).map(|(s, at)| (s, at.what)).collect();
    for (s, what) in fixtures {
        sim.testbed_works(s, true, 0.0);
        let bench = matches!(what, Station::Bench | Station::KitBench);
        for kit in [Kit::Wrench, Kit::Crimper] {
            for parts in [false, true] {
                (sim.actors[0].kit, sim.actors[0].parts) = (kit, parts);
                let allowed = (kit == Kit::Wrench || what == Station::Valve) && (parts != bench);
                assert_eq!(sim.offer(0, Focus::Station(s)) == Some(Job::Repair(s)), allowed,
                    "fixture {what:?}, tool {kit:?}, parts {parts}");
            }
        }
        sim.testbed_works(s, false, 0.0);
    }

    // Even during the wait in the dark the crew can still mend the pump.
    sim.lift = Lift::Called(LIFT_ETA);
    sim.grid = 0.0;
    let pump = machine(&sim, EXCAVATION);
    sim.testbed_break(pump);
    (sim.actors[0].kit, sim.actors[0].parts) = (Kit::Wrench, true);
    work_at(&mut sim, 0, Focus::Station(pump));
    assert!(sim.running(EXCAVATION) && !sim.actors[0].parts);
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

fn button(sim: &mut Sim, slot: usize, buttons: u32) {
    sim.steer(slot, Input { buttons, ..Input::default() });
    sim.step();
    sim.steer(slot, Input::default());
    sim.step();
}

#[test]
fn a_real_return_and_an_imitation_give_the_miner_identical_snapshots() {
    let reading = |copy| {
        let mut sim = waking(3, Awake::SALVAGE);
        let h = sim.shop.cases[0];
        shut_lid(&mut sim, 3, h);
        sim.actors[0].pos = sim.map.props[h].front(1.4);
        sim.shop.cases.truncate(1);
        if copy {
            sim.shop.cases.clear();
            sim.actors[3].calling = true;
            sim.actors[3].concentration = CONCENTRATE;
        }
        button(&mut sim, 0, btn::SWEEP);
        let sweep = sim.actors[0].sweep;
        assert!(sweep.bearing.is_some());
        assert_eq!(sweep.source, Some(if copy { DISGUISED + 3 } else { h }));
        assert_eq!(sim.actors[3].answered > 0, copy);
        assert!(!sim.events.iter().any(|e| e.what == What::TagAnswered));
        let answers: Vec<_> = sim.chronicle.beats.iter().filter(|e| e.what == What::TagAnswered).map(|e| (e.a, e.b)).collect();
        assert_eq!(answers, if copy { vec![(0.0, 3.0)] } else { vec![] });
        assert_eq!(sim.actors[0].fuel, FUEL_MAX);
        let mut snapshot = vec![];
        mimic_core::snapshot::write(&sim, 0, 0, &mut snapshot);
        snapshot
    };
    assert_eq!(reading(false), reading(true));
}

#[test]
fn a_quiet_lid_does_not_claim_the_last_tag_and_a_new_sweep_replaces_it() {
    let mut sim = stage(3);
    let first = sim.shop.cases.iter().copied().find(|&h| sim.map.props[h].loot == Loot::Drill).unwrap();
    let second = sim.shop.cases.iter().copied().find(|&h| h != first).unwrap();
    let quiet = sim.map.props.iter().enumerate().find(|(h, p)| !p.used && p.loot == Loot::Collar
        && !sim.shop.cases.contains(h)).unwrap().0;
    sim.actors[0].pos = sim.map.props[first].front(1.3);
    button(&mut sim, 0, btn::SWEEP);
    assert_eq!(sim.actors[0].sweep.source, Some(first));
    work_at(&mut sim, 0, Focus::Prop(quiet));
    assert!(sim.map.props[quiet].used);
    sim.actors[0].pos = sim.map.props[second].front(1.3);
    button(&mut sim, 0, btn::SWEEP);
    assert_eq!(sim.actors[0].sweep.source, Some(second));
    work_at(&mut sim, 0, Focus::Prop(first));
    assert!(!sim.events.iter().any(|e| e.what == What::TagMatched));
    work_at(&mut sim, 0, Focus::Prop(second));
    assert_eq!(sim.events.iter().filter(|e| e.what == What::TagMatched).count(), 1);
}

#[test]
fn a_sweep_is_a_single_paid_reading_from_the_place_the_key_was_pressed() {
    let mut sim = waking(3, Awake::SALVAGE);
    let h = sim.shop.cases[0];
    sim.shop.cases.truncate(1);
    let at = sim.map.props[h].pos;
    sim.actors[0].pos = at + v2(0.0, 3.0);
    sim.steer(0, Input { buttons: btn::SWEEP, ..Input::default() });
    sim.step();
    let first = sim.actors[0].sweep;
    assert_eq!(first.bearing, Some(0));
    assert_eq!(first.charge, (SWEEP_CHARGES - 1) as f32);
    sim.actors[0].pos = at + v2(3.0, 0.0);
    for _ in 0..5 { sim.step(); }
    assert_eq!(sim.actors[0].sweep.tick, first.tick);
    assert_eq!(sim.actors[0].sweep.bearing, first.bearing, "no tracking as the miner moves");
    sim.steer(0, Input::default());
    sim.step();
    sim.actors[0].pos = at + v2(3.0, 0.0);
    button(&mut sim, 0, btn::SWEEP);
    let second = sim.actors[0].sweep;
    assert_eq!(second.bearing, Some(2));
    assert!(second.charge < 1.0);
    button(&mut sim, 0, btn::SWEEP);
    assert_eq!(sim.actors[0].sweep.tick, second.tick);
    for _ in 0..(SWEEP_REFILL / DT).ceil() as usize { sim.step(); }
    sim.actors[0].pos = at + v2(TAG_RANGE + 1.0, 0.0);
    button(&mut sim, 0, btn::SWEEP);
    assert!(sim.actors[0].sweep.tick > second.tick);
    assert!(sim.actors[0].sweep.bearing.is_none() && sim.actors[0].sweep.charge < 1.0);
}

#[test]
fn recovery_tags_wrap_all_eight_bearings_and_send_radians() {
    use std::f32::consts::FRAC_PI_4;
    let mut sim = waking(3, Awake::SALVAGE);
    sim.shop.cases.truncate(1);
    let tag = sim.map.props[sim.shop.cases[0]].pos;
    for sector in 0..8 {
        let angle = f32::from(sector) * FRAC_PI_4;
        sim.actors[0].pos = tag - V2::facing(angle) * 2.0;
        sim.actors[0].sweep.charge = 1.0;
        button(&mut sim, 0, btn::SWEEP);
        assert_eq!(sim.actors[0].sweep.bearing, Some(sector));
        let mut snapshot = vec![];
        mimic_core::snapshot::write(&sim, 0, 0, &mut snapshot);
        // A miner's private sweep ends with the bearing, origin, range and three servo fields.
        assert_eq!(snapshot[snapshot.len() - 7], angle);
    }
}

#[test]
fn a_workshop_with_no_spare_lids_skips_the_extra_cartridges() {
    let mut sim = stage(3);
    for prop in &mut sim.map.props { prop.used = false; }
    Workshop::deal(&mut sim.map, &sim.nav, Rng::new(42), 3, 1, Awake::SALVAGE);
    assert!(!sim.map.props.iter().any(|p| p.loot == Loot::Boost));
}

#[test]
fn a_lure_needs_concentration_and_only_the_tag_that_answered_gets_a_reply() {
    let mut sim = waking(3, Awake::SALVAGE);
    let h = sim.shop.cases[0];
    shut_lid(&mut sim, 3, h);
    sim.actors[0].pos = sim.map.props[h].front(1.5);
    sim.shop.cases.clear();
    button(&mut sim, 3, btn::USE);
    assert!(sim.actors[3].calling && !sim.calling(DISGUISED + 3));
    button(&mut sim, 0, btn::SWEEP);
    assert!(sim.actors[0].sweep.bearing.is_none());
    assert_eq!(sim.actors[3].answered, 0);
    for _ in 0..(CONCENTRATE / DT).ceil() as usize { sim.step(); }
    assert!(sim.calling(DISGUISED + 3));
    button(&mut sim, 0, btn::SWEEP);
    assert_eq!(sim.actors[3].answered, sim.actors[0].sweep.tick);
    assert_eq!(sim.actors[0].sweep.source, Some(DISGUISED + 3));
    button(&mut sim, 3, btn::ALT);
    assert_eq!(sim.actors[3].concentration, 0.0);
    assert!(!sim.actors[3].calling);
    button(&mut sim, 3, btn::USE);
    assert!(!sim.calling(DISGUISED + 3));
    button(&mut sim, 3, btn::SET);
    assert_eq!(sim.actors[3].concentration, 0.0);
}

#[test]
fn extra_lids_are_reachable_and_keep_every_crew_find_in_place() {
    for crew in [1, 4, 8] {
        for seed in 0..12 {
            let previous = Sim::waking(seed, crew, 1, Awake(Awake::TOOL_WEAR.0 | Awake::SHUT_LIDS.0));
            let ordinary = Sim::new(seed, crew, 1);
            assert_eq!(previous.shop.cases, ordinary.shop.cases);
            assert_eq!(previous.map.props.len(), ordinary.map.props.len());
            let mut personal = [0; SECTORS];
            for (old, new) in previous.map.props.iter().zip(&ordinary.map.props) {
                assert_eq!((old.kind, old.pos), (new.kind, new.pos));
                if old.used == new.used {
                    assert_eq!(old.loot, new.loot);
                    continue;
                }
                assert!(old.used && new.can_be_case() && new.loot == Loot::Boost);
                assert_ne!(ordinary.map.sector_at(new.pos), BASE);
                let front = new.front(0.6);
                let stand = ordinary.nav.nearest(front);
                assert!(ordinary.nav.is_free(stand) && stand.dist(front) < 0.8 && ordinary.map.sees(stand, new.pos));
                personal[ordinary.map.sector_at(new.pos)] += 1;
            }
            assert!(personal.iter().all(|&n| n <= EXTRA_LIDS));
            let added = personal.iter().sum::<usize>();
            assert!(added > 0);
            assert_eq!(ordinary.hidden_away(Loot::Boost), added);
        }
    }
}

#[test]
fn a_personal_cache_pays_only_the_first_to_finish_and_expires() {
    let mut sim = waking(3, Awake::SALVAGE);
    let lid = sim.map.props.iter().position(|p| p.loot == Loot::Boost).unwrap();
    let target = Focus::Prop(lid);
    let walk = sim.speeds(0).0;
    let aims = [aim_at(&mut sim, 0, target), aim_at(&mut sim, 1, target)];
    for (i, aim) in aims.iter().enumerate() {
        sim.actors[i].sweep.charge = 0.0;
        sim.steer(i, Input { buttons: btn::USE, ..*aim });
    }
    sim.step();
    assert!(sim.actors[..2].iter().all(|a| a.job == Job::Search(lid)));
    for _ in 0..600 {
        for (i, aim) in aims.iter().enumerate() {
            let work = sim.actors[i].work;
            let motion = (work.track[work.stop + 1] - work.hand).norm();
            sim.steer(i, Input { buttons: btn::USE | btn::HAND, mx: motion.x, mz: motion.z, ..*aim });
        }
        sim.step();
        if sim.map.props[lid].used { break; }
    }
    let a = &sim.actors[0];
    assert!(a.boost > 0.0 && a.fuel == FUEL_MAX && !a.carrying() && sim.speeds(0).0 > walk);
    assert!(a.sweep.charge >= 1.0 && sim.actors[1].sweep.charge < 1.0);
    assert_eq!(sim.actors[1].boost, 0.0);
    assert_eq!(sim.speeds(1).0, walk);
    let receipts: Vec<_> = sim.events.iter().filter(|e| e.what == What::Loot).map(|e| e.to).collect();
    assert_eq!(receipts, [To::One(0)]);
    assert!(!sim.events.iter().any(|e| e.what == What::Salvaged));
    assert_eq!(sim.offer(0, target), None);
    for i in 0..2 { sim.steer(i, Input::default()); }
    for _ in 0..(SERVO_TIME / DT).ceil() as usize + 1 { sim.step(); }
    assert_eq!(sim.actors[0].boost, 0.0);
    assert_eq!(sim.speeds(0).0, walk);
}

#[test]
fn a_bot_and_its_late_joiner_share_the_seats_cache_state() {
    let mut sim = waking(3, Awake::SALVAGE);
    let lid = sim.map.props.iter().position(|p| p.loot == Loot::Boost).unwrap();
    let target = Focus::Prop(lid);
    sim.actors[0].sweep.charge = 0.0;
    let aim = aim_at(&mut sim, 0, target);
    sim.steer(0, aim);
    sim.step();
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert_eq!(sim.actors[0].job, Job::Search(lid));
    sim.steer(0, aim);
    sim.step();
    assert_eq!(sim.actors[0].job, Job::None);
    assert!(!sim.map.props[lid].used);
    assert_eq!(sim.actors[0].boost, 0.0);
    assert!(sim.actors[0].sweep.charge < 1.0);
    assert!(!sim.events.iter().any(|e| e.what == What::Loot));

    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert_eq!(sim.actors[0].job, Job::Search(lid));
    sim.leave(0);
    for _ in 0..900 {
        sim.step();
        if sim.map.props[lid].used { break; }
    }
    assert!(sim.map.props[lid].used, "the bot completed the search");
    assert!(sim.actors[0].boost > 0.0 && sim.actors[0].sweep.charge >= 1.0);
    let receipts: Vec<_> = sim.events.iter().filter(|e| e.what == What::Loot).map(|e| e.to).collect();
    assert_eq!(receipts, [To::One(0)]);
    let boost = sim.actors[0].boost;
    let charge = sim.actors[0].sweep.charge;
    assert_eq!(sim.join(Team::Miner), Some(0));
    assert_eq!((sim.actors[0].boost, sim.actors[0].sweep.charge), (boost, charge));
    assert_eq!(sim.offer(0, target), None);
    assert!(sim.actors[1..3].iter().all(|a| a.boost == 0.0));

    // The late arrival can still earn a fresh cartridge on the same suit.
    let next = sim.map.props.iter().position(|p| p.loot == Loot::Boost && !p.used).unwrap();
    work_at(&mut sim, 0, Focus::Prop(next));
    assert_eq!(sim.actors[0].boost, SERVO_TIME - DT);
    assert_eq!(sim.actors[0].sweep.charge, SWEEP_CHARGES as f32);
    assert!(sim.actors[1..3].iter().all(|a| a.boost == 0.0));
    let receipts: Vec<_> = sim.events.iter().filter(|e| e.what == What::Loot).map(|e| e.to).collect();
    assert_eq!(receipts, [To::One(0), To::One(0)]);
    assert_eq!(sim.offer(0, Focus::Prop(next)), None);
}

#[test]
fn only_a_shut_loot_container_fakes_a_tag_and_sonar_or_standing_stops_it() {
    let mut sim = waking(3, Awake::SALVAGE);
    let h = sim.shop.cases[0];
    shut_lid(&mut sim, 3, h);
    let press = |sim: &mut Sim, buttons| {
        sim.steer(3, Input { buttons, ..Input::default() });
        sim.step();
        sim.steer(3, Input::default());
        sim.step();
    };
    press(&mut sim, btn::USE);
    assert!(sim.actors[3].calling);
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
fn cutting_the_string_lights_darkens_the_diggings_and_leaves_the_pump_alone() {
    let mut sim = waking(3, Awake::LIGHT_BOARD);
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
    assert!(sim.power[s] < 0.01);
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

#[test]
fn nobody_runs_with_a_cell_or_richium_without_the_harness() {
    let mut sim = stage(3);
    let (walk, sprint) = sim.speeds(0);
    let go = |sim: &mut Sim| {
        // Down the trunk, with nothing in the way.
        (sim.actors[0].pos, sim.actors[0].fuel) = (LIFT + v2(0.0, 7.0), 50.0);
        sim.steer(0, Input { buttons: btn::SPRINT, mz: 1.0, ..Input::default() });
        for _ in 0..90 { sim.step(); }
        (sim.actors[0].sprint, sim.actors[0].fuel < 50.0)
    };
    // A repair kit slows a runner, and no more than that.
    sim.actors[0].parts = true;
    assert!(sim.speeds(0).1 > walk && sim.speeds(0).1 < sprint);
    sim.actors[0].parts = false;
    sim.actors[0].cells = 1;
    let (slow, flat_out) = sim.speeds(0);
    assert!(slow < walk && flat_out == slow);
    assert_eq!(go(&mut sim), (false, false), "it costs them no fuel to try");
    (sim.actors[0].cells, sim.actors[0].ore) = (0, 1);
    assert_eq!(go(&mut sim), (false, false), "one lump takes both hands as well");
    sim.actors[0].kit = Kit::Harness;
    assert_eq!(sim.speeds(0), (walk, sprint));
    assert_eq!(go(&mut sim), (true, true));
}

#[test]
fn the_kit_maker_gives_back_the_kit_it_cost() {
    let mut sim = stage(3);
    let maker = machine(&sim, MAINTENANCE);
    sim.shop.kits = 0;
    (sim.actors[0].kit, sim.actors[0].parts) = (Kit::Wrench, true);
    work_at(&mut sim, 0, Focus::Station(maker));
    sim.step();
    assert!(!sim.actors[0].parts && sim.running(MAINTENANCE));
    assert_eq!(sim.shop.kits, 1);
    for _ in 0..(LATHE_EVERY / DT) as usize - 5 { sim.step(); }
    assert_eq!(sim.shop.kits, 1);
    for _ in 0..(LATHE_EVERY / DT) as usize * 3 { sim.step(); }
    assert_eq!(sim.shop.kits, KIT_RACK);
}

#[test]
fn ordinary_shifts_wake_only_the_standard_rules() {
    assert_eq!(Awake::PLAYED.0, Awake::SALVAGE.0 | Awake::TOOL_WEAR.0 | Awake::SHUT_LIDS.0 | Awake::WALL_PIN.0);
    for seed in 0..12 {
        let sim = Sim::new(seed, 4, 3);
        assert_eq!(sim.awake, Awake::PLAYED);
        assert!(sim.hidden_away(Loot::Boost) > 0);
        assert!(sim.map.stations.iter().all(|s| s.what != Station::Strings));
        assert!(sim.map.props.iter().all(|p| p.loot != Loot::Can));
        assert!(sim.actors.iter().all(|a| a.flares == 0));
    }
    let mut sim = stage(3);
    let cabinet = station(&sim, Station::Resupply);
    for i in 0..3 { equip(&mut sim, i, [Station::Crimper, Station::Harness, Station::Wrench][i]); }
    sim.gas.pipes[BASE].tap = 0.0;
    sim.actors[0].fuel = FUEL_MAX;
    assert_eq!(sim.offer(0, Focus::Station(cabinet)), None, "nothing in it that they need");
    sim.actors[0].fuel = 20.0;
    work_at(&mut sim, 0, Focus::Station(cabinet));
    assert!(sim.actors[0].fuel > 90.0 && sim.actors[0].flares == 0);
    let pos = sim.nav.nearest(LIFT + v2(0.0, 9.0));
    bloom(&mut sim, pos);
    for a in &mut sim.actors[..3] { a.pos = pos; }
    for _ in 0..600 { sim.step(); }
    assert!(sim.actors[0].wear > 0.0 && sim.actors[1].wear > 0.0);
    assert_eq!(sim.actors[2].wear, 0.0, "the wrench survives gas");
    assert!(sim.actors[..3].iter().all(|a| a.kit != Kit::None) && sim.actors[..3].iter().all(|a| !a.spent()));
}

#[test]
fn waking_a_rule_changes_nothing_else_about_the_mine() {
    for seed in 0..6 {
        let (asleep, awake) = (Sim::new(seed, 4, 3), Sim::waking(seed, 4, 3, Awake::ALL));
        let at = |sim: &Sim| sim.map.props.iter()
            .map(|p| (p.kind, p.tint, p.pos.x.to_bits(), p.pos.z.to_bits(), p.yaw.to_bits())).collect::<Vec<_>>();
        assert_eq!(at(&asleep), at(&awake));
        let hung = |sim: &Sim| sim.map.stations.iter().filter(|s| Awake::PLAYED.hangs(s.what))
            .map(|s| (s.what, s.sector, s.pos.x.to_bits(), s.pos.z.to_bits(), s.yaw.to_bits())).collect::<Vec<_>>();
        assert_eq!(hung(&asleep), hung(&awake));
        assert_eq!(awake.map.stations.len(), asleep.map.stations.len() + 1);
        assert!(awake.map.props.iter().any(|p| p.loot == Loot::Can) && awake.actors[0].flares == 2);
    }
    assert_eq!(Awake::named("flares,light-board"), Ok(Awake(Awake::FLARES.0 | Awake::LIGHT_BOARD.0)));
    assert!(Awake::named("flare").is_err());
}

#[test]
fn crimper_taps_for_a_kit_and_mends_a_sealed_pipe() {
    let mut sim = stage(3);
    let bench = station(&sim, Station::KitBench);
    let valve = sim.gas.pipes[EXCAVATION].station;
    let target = Focus::Station(valve);
    sim.actors[0].kit = Kit::Crimper;
    sim.shop.kits = 1;
    tap(&mut sim, 0, Focus::Station(bench));
    assert!(sim.actors[0].parts);
    assert_eq!(sim.shop.kits, 0);
    sim.testbed_works(valve, true, 0.0);
    sim.gas.pipes[EXCAVATION].leaking = false;
    assert_eq!(sim.offer(0, target), Some(Job::Repair(valve)));
    work_at(&mut sim, 0, target);
    assert!(!sim.works[valve].broken && !sim.actors[0].parts);
}

#[test]
fn crimper_tap_survives_a_rack_filled_during_the_press() {
    let mut sim = stage(3);
    mended(&mut sim, MAINTENANCE);
    sim.made[MAINTENANCE] = 1.0 - 1.5 * DT / LATHE_EVERY;
    let bench = station(&sim, Station::KitBench);
    let aim = aim_at(&mut sim, 0, Focus::Station(bench));
    sim.actors[0].kit = Kit::Crimper;
    sim.shop.kits = KIT_RACK - 1;
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert!(!sim.actors[0].parts);
    assert_eq!(sim.shop.kits, KIT_RACK - 1);
    sim.step();
    assert!(sim.actors[0].parts, "take the kit as Maintenance fills the last hook");
    sim.step();
    sim.steer(0, aim);
    sim.step();
    assert!(sim.actors[0].parts, "holding and releasing must not put it back");
    assert_eq!(sim.shop.kits, KIT_RACK - 1);
}

#[test]
fn crimper_can_take_a_kit_after_setting_aside_a_partial_assembly() {
    let mut sim = stage(3);
    let bench = station(&sim, Station::KitBench);
    let target = Focus::Station(bench);
    sim.actors[0].kit = Kit::Crimper;
    let aim = aim_at(&mut sim, 0, target);
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    assert_eq!(sim.actors[0].job, Job::None, "a tap leaves the panel closed");
    for _ in 0..(KIT_TAP / DT) as usize + 3 { sim.step(); }
    assert_eq!(sim.actors[0].job, Job::Assemble(bench));
    sim.steer(0, aim);
    sim.step();
    assert!(!sim.actors[0].parts);
    tap(&mut sim, 0, target);
    assert!(sim.actors[0].parts);
    assert_eq!(sim.shop.kits, KIT_START - 1);
}

#[test]
fn crimper_pipe_repair_cancel_and_competing_completion_preserve_kits() {
    let mut sim = stage(3);
    let valve = sim.gas.pipes[EXCAVATION].station;
    let target = Focus::Station(valve);
    sim.testbed_works(valve, true, 0.0);
    sim.gas.pipes[EXCAVATION].leaking = false;
    sim.actors[0].kit = Kit::Crimper;
    assert_eq!(sim.offer(0, target), None);
    sim.actors[0].parts = true;
    let machine = sim.map.machine(REFINERY).unwrap();
    sim.testbed_works(machine, true, 0.0);
    assert_eq!(sim.offer(0, Focus::Station(machine)), None);
    let aim = aim_at(&mut sim, 0, target);
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    sim.steer(0, aim);
    sim.step();
    assert!(sim.actors[0].parts && sim.works[valve].broken);
    sim.steer(0, Input { buttons: btn::USE, ..aim });
    sim.step();
    sim.testbed_works(valve, false, 0.0);
    sim.step();
    assert!(sim.actors[0].parts);
}
