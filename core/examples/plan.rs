//! Draws a seed's floor plan as text, with everything the crew works with.
//! `cargo run --release --example plan -- <seed> [miners]`
use mimic_core::map::*;
use mimic_core::sim::Sim;
use mimic_core::math::v2;

fn main() {
    let args: Vec<usize> = std::env::args().skip(1).map(|a| a.parse().unwrap()).collect();
    let sim = Sim::new(args[0] as u32, args.get(1).copied().unwrap_or(4), 1);
    let map = &sim.map;
    let mut rows = vec![vec![' '; TX / 2 * 2]; TZ / 2];
    for (z, row) in rows.iter_mut().enumerate() {
        for (x, c) in row.iter_mut().enumerate() {
            let p = v2((x as f32 + 0.5) * TILE, (z as f32 * 2.0 + 1.0) * TILE);
            if map.sd(p) > 0.0 { *c = if map.rock_at(p) > 0.5 { ',' } else { '.' }; }
        }
    }
    let mut put = |p: mimic_core::math::V2, c: char| rows[(p.z / TILE / 2.0) as usize][(p.x / TILE) as usize] = c;
    for p in &map.props { put(p.pos, if p.kind == CRADLE { if p.used { 'o' } else { 'O' } } else if KINDS[p.kind as usize].container { if p.used { 'u' } else { 'L' } } else { '-' }); }
    for v in &map.veins { put(v.pos, '*'); }
    for s in &map.stations { put(s.pos, match s.what { Station::Lift => '^', Station::Resupply => 'R', Station::Machine => 'M', Station::Bench => 'B', Station::KitBench => 'K', Station::Valve => 'v', Station::Strings => 's', Station::Cart => 'C', _ => 't' }); }
    for row in rows { println!("{}", row.into_iter().collect::<String>().trim_end()); }
    println!("scrapes {}, cross {:?}, dark {:?}", map.scrapes.len(), map.cross, sim.dark);
    for (i, s) in map.stations.iter().enumerate() { println!("{i:2} {:?} in {} at {:.2} {:.2} yaw {:.2}", s.what, s.sector, s.pos.x, s.pos.z, s.yaw); }
}
