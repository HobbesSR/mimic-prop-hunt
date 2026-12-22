//! How much of the mine is too bright to hide in, as the lights go.
use mimic_core::{light::*, map::*, math::*, tuning::*};

fn main() {
    for ambient in [1.0f32, 0.85, 0.7, 0.5, 0.3] {
        let (mut floor, mut lit, mut props, mut bright) = (0, 0, 0, 0);
        let mut by_sector = [(0, 0); SECTORS];
        for seed in 0..12 {
            let map = Map::new(&mut Rng::new(seed));
            let light = Light::bake(&map);
            let mut power = [ambient; CHANNELS];
            power[EMERGENCY] = 1.0;
            power[SHAFT] = 1.0;
            for i in 0..TX * TZ {
                let p = v2((i % TX) as f32 * TILE, (i / TX) as f32 * TILE);
                if map.sd(p) > 0.4 {
                    floor += 1;
                    lit += (light.at(p, &power) > BRIGHT) as usize;
                }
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
    }
}
