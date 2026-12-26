//! Survey the opening, sightlines and walking routes without drawing a match.
use mimic_core::map::*;
use mimic_core::math::*;
use mimic_core::sim::{Focus, Sim, Team};
use mimic_core::tuning::*;
use std::collections::{BTreeMap, BTreeSet, HashSet, VecDeque};

fn centre(i: usize) -> V2 {
    v2((i % TX) as f32 * TILE + TILE / 2.0, (i / TX) as f32 * TILE + TILE / 2.0)
}

fn flood(free: &[bool], origin: usize, sealed: Option<Door>) -> Vec<usize> {
    let mut dist = vec![usize::MAX; TX * TZ];
    let mut queue = VecDeque::from([origin]);
    dist[origin] = 0;
    while let Some(i) = queue.pop_front() {
        let x = i % TX;
        let z = i / TX;
        for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            let (nx, nz) = (x as isize + dx, z as isize + dz);
            if nx < 0 || nz < 0 || nx >= TX as isize || nz >= TZ as isize {
                continue;
            }
            let j = nz as usize * TX + nx as usize;
            let blocked = sealed.is_some_and(|(sx, sz, _, along_x)| {
                let p = centre(j);
                if along_x { (p.x - sx).abs() < TILE && (p.z - sz).abs() < 5.0 } else { (p.z - sz).abs() < TILE && (p.x - sx).abs() < 5.0 }
            });
            if free[j] && !blocked && dist[j] == usize::MAX {
                dist[j] = dist[i] + 1;
                queue.push_back(j);
            }
        }
    }
    dist
}

/// The frame between each region and the trunk.
fn mouths(map: &Map) -> Vec<(usize, Door)> {
    (1..SECTORS)
        .map(|s| {
            let at = |d: &&Door| v2(d.0, d.1).dist(map.mouths[s]);
            (s, *map.doors.iter().skip(1).min_by(|a, b| at(a).total_cmp(&at(b))).unwrap())
        })
        .collect()
}

fn main() -> std::process::ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let parse = |i: usize, default: usize| args.get(i).map_or(Some(default), |s| s.parse().ok());
    let (Some(count), Some(start)) = (parse(0, 24), parse(1, 0)) else {
        eprintln!("usage: routes count [start_index]");
        return std::process::ExitCode::from(2);
    };
    if args.len() > 2 || count == 0 || start.checked_add(count - 1).is_none_or(|n| n > ((u32::MAX - 13) / 7919) as usize) {
        eprintln!("invalid count or seed range");
        return std::process::ExitCode::from(2);
    }
    let mut masks = HashSet::new();
    let mut sector_min = [f32::INFINITY; SECTORS];
    let mut sector_max = [0.0f32; SECTORS];
    let mut sight = [0usize; 4];
    let mut failures = 0usize;
    let mut examples = Vec::new();
    let mut totals = [0usize; 6];
    let mut core_distances = Vec::new();
    let mut actionable = [0usize; 3];
    let mut lost = [0usize; 3];
    let mut detours = Vec::new();
    let mut lost_examples = Vec::new();
    let (mut clear, mut copies, mut room) = (0, 0, 0);
    let (mut shapes, mut lids) = (BTreeMap::new(), [(usize::MAX, 0usize, 0usize); SECTORS]);
    for index in start..start + count {
        let mut sim = Sim::new(index as u32 * 7919 + 13, 4, 3);
        let map = &sim.map;
        let nav = &sim.nav;
        masks.insert((0..TX * TZ).map(|i| map.sd(centre(i)) > 0.0).collect::<Vec<_>>());
        let free: Vec<bool> = (0..TX * TZ).map(|i| nav.is_free(centre(i))).collect();
        let origin = Map::tile(nav.nearest(LIFT + v2(0.0, 5.0)));
        let dist = flood(&free, origin, None);
        let detour_fields: Vec<_> = mouths(map).iter().map(|&(_, exit)| flood(&free, origin, Some(exit))).collect();
        let mut record_failure = |message: String| {
            failures += 1;
            if examples.len() < 20 {
                examples.push(message);
            }
        };
        // Walk every open border between regions. The mine may only join where its plan says so.
        let joined: BTreeSet<(usize, usize)> = (0..TX * TZ)
            .filter(|&i| free[i])
            .flat_map(|i| [i + 1, i + TX].into_iter().filter(|&j| free[j]).map(move |j| (i, j)))
            .map(|(i, j)| (map.sector_at(centre(i)), map.sector_at(centre(j))))
            .filter(|(a, b)| a != b)
            .map(|(a, b)| (a.min(b), a.max(b)))
            .collect();
        let planned: BTreeSet<(usize, usize)> =
            (1..SECTORS).map(|s| (BASE, s)).chain(map.cross.iter().copied()).collect();
        if joined != planned {
            record_failure(format!("index {index} joins {joined:?}, planned {planned:?}"));
        }
        // Regions that can still be reached with their own mouth on the trunk shut.
        let open = mouths(map).iter().zip(&detour_fields).filter(|((s, _), field)| (0..TX * TZ).any(|i| map.sector_at(centre(i)) == *s && map.deep[i] == 3 && field[i] != usize::MAX)).count();
        *shapes.entry((map.cross.len(), open)).or_insert(0usize) += 1;
        for (s, lid) in lids.iter_mut().enumerate() {
            let n = map.props.iter().filter(|p| p.kind != CRADLE && p.tempting() && map.sector_at(p.pos) == s).count();
            *lid = (lid.0.min(n), lid.1 + n, lid.2.max(n));
        }
        for (slot, actor) in sim.actors.iter().enumerate() {
            let ahead = V2::facing(actor.yaw);
            if actor.team == Team::Miner {
                let open = (0..=8).all(|step| {
                    let p = actor.pos + ahead * (CLEAR_RUN * step as f32 / 8.0);
                    map.resolve(p, WALK_RADIUS, &map.cage).dist(p) < 0.001
                });
                if open {
                    clear += 1;
                } else {
                    record_failure(format!("index {index} miner {slot} obstructed at the lift"));
                }
            } else {
                copies += usize::from(matches!(actor.focus, Focus::Prop(_)));
                room += usize::from(map.sees(actor.pos, actor.pos - ahead * HATCH_ROOM));
            }
        }
        for sector in 0..SECTORS {
            let mut sum = 0usize;
            let mut tiles = 0usize;
            for i in 0..TX * TZ {
                if map.sector[i] as usize == sector && dist[i] != usize::MAX {
                    sum += dist[i];
                    tiles += 1;
                }
            }
            if tiles == 0 {
                record_failure(format!("index {index} sector {sector} has no reachable tiles"));
            } else {
                let mean = sum as f32 * TILE / tiles as f32;
                sector_min[sector] = sector_min[sector].min(mean);
                sector_max[sector] = sector_max[sector].max(mean);
            }
        }
        for z in (0..TZ).step_by(4) {
            for x in (0..TX).step_by(4) {
                let i = z * TX + x;
                if !free[i] {
                    continue;
                }
                for angle in 0..8 {
                    let a = angle as f32 * std::f32::consts::PI / 4.0;
                    let d = map.cast(centre(i), v2(a.cos(), a.sin()), 24.0);
                    let bucket = if d < 4.0 {
                        0
                    } else if d < 8.0 {
                        1
                    } else if d < 16.0 {
                        2
                    } else {
                        3
                    };
                    sight[bucket] += 1;
                }
            }
        }
        let targets: Vec<_> = map
            .stations
            .iter()
            .enumerate()
            .map(|(i, s)| (0, "station", s.pos, Focus::Station(i), 1.15))
            .chain(map.veins.iter().enumerate().map(|(i, v)| (1, "vein", v.pos, Focus::Vein(i), 1.0)))
            .chain(
                map.props
                    .iter()
                    .enumerate()
                    .filter(|(_, p)| p.tempting() || p.kind == CRADLE)
                    .map(|(i, p)| (2, "core", p.pos, Focus::Prop(i), p.solid().h * 0.5)),
            )
            .collect();
        for (kind, label, p, expected, height) in targets {
            totals[kind * 2 + 1] += 1;
            // Whole, a cradle is only a cradle. Its works are there to be reached once it shorts.
            let works = match expected {
                Focus::Station(s) if sim.map.stations[s].what == Station::Receptacle => Some((s, sim.map.stations[s].sector)),
                _ => None,
            };
            if let Some((s, sector)) = works { (sim.works[s].broken, sim.shorted[sector]) = (true, true); }
            // The fresh miner's hands are free. After the opening survey, walk
            // their eye through the candidate tiles and use the real focus test.
            let aimed: Vec<_> = (0..TX * TZ).filter(|&i| {
                if !free[i] || centre(i).dist(p) >= REACH || !sim.map.sees(centre(i), p) {
                    return false;
                }
                let actor = &mut sim.actors[0];
                actor.pos = centre(i);
                let delta = p - actor.pos;
                actor.yaw = delta.yaw();
                actor.pitch = (height - actor.eye()).atan2(delta.len());
                sim.aim(0, REACH) == expected
            }).collect();
            if let Some((s, sector)) = works { (sim.works[s].broken, sim.shorted[sector]) = (false, false); }
            if !aimed.is_empty() {
                actionable[kind] += 1;
            } else {
                record_failure(format!("index {index} {label} {expected:?} has no aim at ({:.1}, {:.1})", p.x, p.z));
            }
            // Use the same stance for focus and reachability. A closer tile
            // can be on the wrong side of a prop or a blocked doorway.
            let nearest = |field: &[usize]| aimed.iter().map(|&i| field[i]).min().filter(|&d| d != usize::MAX);
            if let Some(base) = nearest(&dist) {
                for (exit, field) in detour_fields.iter().enumerate() {
                    match nearest(field) {
                        Some(steps) => detours.push((steps - base) as f32 * TILE),
                        None => {
                            lost[kind] += 1;
                            if lost_examples.len() < 12 {
                                lost_examples.push(format!("index {index} mouth {exit} {label} at ({:.1}, {:.1})", p.x, p.z));
                            }
                        }
                    }
                }
                totals[kind * 2] += 1;
                if kind == 2 {
                    core_distances.push(base as f32 * TILE);
                }
            } else {
                record_failure(format!("index {index} {label} {expected:?} has no reachable aiming stance at ({:.1}, {:.1})", p.x, p.z));
            }
        }
    }
    println!("{count} seeds from index {start}, distinct rock floor masks {}", masks.len());
    println!("crew clear {clear}/{}, first models {copies}/{}, rear sight {room}/{}", count * 4, count * 3, count * 3);
    for sector in 0..SECTORS {
        if sector_min[sector].is_finite() {
            println!("sector {sector} mean reachable tile distance from lift {:.1}-{:.1}m (four-way)", sector_min[sector], sector_max[sector]);
        } else {
            println!("sector {sector} has no reachable tiles in any seed");
        }
    }
    println!("links between regions, regions with a second way in: seeds");
    for ((links, open), n) in &shapes {
        println!("  {links}, {open}: {n}");
    }
    for (s, (least, sum, most)) in lids.iter().enumerate() {
        println!("sector {s} closed containers {least}-{most}, mean {:.1}", *sum as f32 / count as f32);
    }
    println!("rock sight rays <4 / 4-8 / 8-16 / 16-24m: {sight:?}");
    println!("reachable stations {}/{}, veins {}/{}, core containers {}/{}", totals[0], totals[1], totals[2], totals[3], totals[4], totals[5]);
    println!("actionable stations {}/{}, veins {}/{}, core containers {}/{}", actionable[0], totals[1], actionable[1], totals[3], actionable[2], totals[5]);
    if !core_distances.is_empty() {
        core_distances.sort_by(f32::total_cmp);
        let mean = core_distances.iter().sum::<f32>() / core_distances.len() as f32;
        let p95 = core_distances[(core_distances.len() * 95).div_ceil(100) - 1];
        println!("core interaction path distance mean {mean:.1}m, p95 {p95:.1}m");
    }
    detours.sort_by(f32::total_cmp);
    println!("each region's mouth sealed in turn: lost station/vein/core approaches {lost:?}");
    if !detours.is_empty() {
        println!(
            "extra distance median {:.1}m, p95 {:.1}m, max {:.1}m ({} reachable cases)",
            detours[(detours.len() - 1) / 2],
            detours[(detours.len() * 95).div_ceil(100) - 1],
            detours[detours.len() - 1],
            detours.len()
        );
    }
    for example in lost_examples {
        println!("  {example}");
    }
    println!("failures: {failures}");
    for failure in examples {
        println!("  {failure}");
    }
    std::process::ExitCode::from(u8::from(failures > 0))
}
