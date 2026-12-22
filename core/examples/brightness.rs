//! How much of the mine is too bright to hide in, as the lights go.
use mimic_core::{light::*, map::*, math::*, nav::Nav, tuning::*};
use std::collections::VecDeque;

/// Shortest escape on the walking grid, ignoring hunters, miners and turns.
/// Start at every cool tile and work outward through the connected floor.
fn escape_steps(readings: &[Option<f32>], below: f32, runs: &mut Vec<usize>) {
    let mut steps = vec![usize::MAX; readings.len()];
    let mut queue = VecDeque::new();
    for (i, &light) in readings.iter().enumerate() {
        if light.is_some_and(|e| e < below) {
            steps[i] = 0;
            queue.push_back(i);
        }
    }
    while let Some(i) = queue.pop_front() {
        for j in [i - 1, i + 1, i - TX, i + TX] {
            if readings[j].is_some() && steps[j] == usize::MAX {
                steps[j] = steps[i] + 1;
                queue.push_back(j);
            }
        }
    }
    for (light, d) in readings.iter().zip(steps) {
        if light.is_some_and(|e| e > BRIGHT) {
            runs.push(d);
        }
    }
}

fn main() {
    for ambient in [1.0f32, 0.85, 0.7, 0.5, 0.3] {
        let (mut floor, mut lit, mut props, mut bright) = (0, 0, 0, 0);
        let mut by_sector = [(0, 0); SECTORS];
        let mut routes = [("dark", DARK), ("mid", (BRIGHT + DARK) / 2.0), ("shade", BRIGHT)].map(|(label, limit)| (label, limit, vec![]));
        for seed in 0..12 {
            let map = Map::new(&mut Rng::new(seed));
            let light = Light::bake(&map);
            let mut power = [ambient; CHANNELS];
            power[EMERGENCY] = 1.0;
            power[SHAFT] = 1.0;
            let nav = Nav::new(&map);
            let mut readings = vec![None; TX * TZ];
            for i in 0..TX * TZ {
                let p = v2((i % TX) as f32 * TILE, (i / TX) as f32 * TILE);
                let centre = p + v2(TILE * 0.5, TILE * 0.5);
                if nav.is_free(centre) {
                    readings[i] = Some(light.at(centre, &power));
                }
                if map.sd(p) > 0.4 {
                    floor += 1;
                    lit += (light.at(p, &power) > BRIGHT) as usize;
                }
            }
            for (_, limit, runs) in &mut routes {
                escape_steps(&readings, *limit, runs);
            }
            for p in &map.props {
                let over = light.at(p.pos, &power) > BRIGHT;
                props += 1;
                bright += over as usize;
                let s = &mut by_sector[map.sector_at(p.pos)];
                s.0 += 1;
                s.1 += over as usize;
            }
        }
        let share = by_sector.map(|(n, b)| format!("{:>3}%", 100 * b / n.max(1)));
        println!("ambient {ambient:.2}: floor {:>2}% too bright, props {:>2}%, by sector {share:?}", 100 * lit / floor, 100 * bright / props);
        for (label, _, mut runs) in routes {
            if runs.is_empty() {
                continue;
            }
            runs.sort_unstable();
            let distance = |pct: usize| {
                let steps = runs[(runs.len() * pct).div_ceil(100) - 1];
                if steps == usize::MAX { f32::INFINITY } else { steps as f32 * TILE }
            };
            println!("  to {label}: median {:.1}m, p90 {:.1}m, max {:.1}m", distance(50), distance(90), distance(100));
        }
    }
}
