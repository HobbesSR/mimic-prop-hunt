//! The light on the floor round a hunter, as that hunter would feel it. Its screen colours the dark
//! from this, so the picture is the rule itself and not the page's guess at it.
//!
//! Nothing here belongs to the match. It only reads the simulation, so a replay is the same whether
//! anyone was looking or not.

use crate::light::CHANNELS;
use crate::map::*;
use crate::math::*;
use crate::sim::*;
use crate::tuning::GLARE;

/// Tiles along each side of the square that a hunter is told about.
pub const SIDE: usize = 48;
/// Marks the message, where a snapshot has its version and a report its own mark.
pub const MARK: f32 = -2.0;
/// A tile is told again once it is this far from what was last said, out of 255.
const NEWS: u8 = 4;
/// The lamps are read again once any region's power has moved this far.
const SLACK: f32 = 0.01;

#[derive(Default)]
pub struct Harm {
    /// Where to stand for each tile's reading, worked out once. `None` deep in the rock.
    spots: Vec<Option<V2>>,
    /// The lamps on each tile, and the reading they belong to. Shared by the whole hive.
    lamps: Vec<f32>,
    read: Vec<u32>,
    reading: u32,
    power: [f32; CHANNELS],
    /// What each slot has been told so far, over the whole mine.
    told: Vec<Vec<u8>>,
}

impl Harm {
    /// Write what has changed for one hunter since it was last told, or everything if `whole`.
    /// Writes nothing for anyone who is not a hunter on its legs.
    ///
    /// The layout is `MARK`, the square's first tile in x and z, 1 for a whole map, a spare byte,
    /// then runs: the first tile's index as two bytes, a length, and that many readings out of 255.
    pub fn write(&mut self, sim: &Sim, slot: usize, whole: bool, out: &mut Vec<u8>) {
        out.clear();
        let Some(a) = sim.actors.get(slot) else { return };
        if a.team != Team::Mimic || !a.alive || a.set >= 1.0 || sim.outcome != Outcome::Playing {
            return;
        }
        if self.spots.is_empty() {
            self.spots = (0..TX * TZ).map(|i| spot(&sim.map, i)).collect();
            (self.lamps, self.read, self.reading) = (vec![0.0; TX * TZ], vec![0; TX * TZ], 1);
            self.power = sim.power;
        }
        if self.power.iter().zip(&sim.power).any(|(was, now)| (was - now).abs() > SLACK) {
            (self.power, self.reading) = (sim.power, self.reading + 1);
        }
        if self.told.len() < sim.actors.len() {
            self.told.resize(sim.actors.len(), vec![]);
        }
        let mut told = std::mem::take(&mut self.told[slot]);
        let whole = whole || told.is_empty();
        if whole {
            told = vec![0; TX * TZ];
        }
        let first = |x: f32, n: usize| ((x / TILE) as usize).saturating_sub(SIDE / 2).min(n - SIDE);
        let (x0, z0) = (first(a.pos.x, TX), first(a.pos.z, TZ));
        out.extend_from_slice(&MARK.to_le_bytes());
        out.extend_from_slice(&[x0 as u8, z0 as u8, whole as u8, 0]);
        for z in z0..z0 + SIDE {
            // Where the length of the open run is, and how many tiles it has repeated for nothing.
            let (mut run, mut idle) = (None::<usize>, 0);
            for i in z * TX + x0..z * TX + x0 + SIDE {
                let now = (self.at(sim, i) * 255.0 + 0.5) as u8;
                if now.abs_diff(told[i]) >= NEWS {
                    told[i] = now;
                    idle = 0;
                    if run.is_none() {
                        out.extend_from_slice(&(i as u16).to_le_bytes());
                        out.push(0);
                        run = Some(out.len() - 1);
                    }
                } else {
                    // Starting another run costs as much as repeating three tiles.
                    idle += 1;
                }
                let Some(length) = run else { continue };
                if idle > 3 {
                    out.truncate(out.len() + 1 - idle);
                    out[length] -= idle as u8 - 1;
                    run = None;
                    continue;
                }
                out.push(told[i]);
                out[length] += 1;
            }
        }
        self.told[slot] = told;
    }

    /// `Sim::glare_at` for a tile.
    fn at(&mut self, sim: &Sim, i: usize) -> f32 {
        let Some(p) = self.spots[i] else { return 0.0 };
        if self.read[i] != self.reading {
            (self.read[i], self.lamps[i]) = (self.reading, sim.lamps_over(p));
        }
        1.0 - (-GLARE * (self.lamps[i] + sim.flares_over(p) + sim.crew_over(p))).exp()
    }
}

/// The middle of a tile. One in the rock stands in front of it, for the wall face that shows it.
fn spot(map: &Map, i: usize) -> Option<V2> {
    let p = v2(((i % TX) as f32 + 0.5) * TILE, ((i / TX) as f32 + 0.5) * TILE);
    match map.sd(p) {
        d if d < -1.0 => None,
        d if d < 0.3 => Some(p + map.normal(p) * (0.3 - d)),
        _ => Some(p),
    }
}
