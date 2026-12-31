//! Native side of tools/replay.mjs. A length-prefixed snapshot per slot, in tick order.
use mimic_core::dormant::Awake;
use mimic_core::sim::{Outcome, Sim};
use mimic_core::snapshot;
use std::io::{self, Write};

fn main() -> io::Result<()> {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let awake = if args.len() >= 2 && args[args.len() - 2] == "--wake" {
        let names = args.pop().unwrap();
        args.pop();
        Awake::named(&names).map_err(io::Error::other)?
    } else {
        Awake::PLAYED
    };
    let args: Result<Vec<u32>, _> = args.iter().map(|s| s.parse()).collect();
    let Ok([seed, miners @ 1..=8, mimics @ 1..=4, target @ 1..=72000, slots @ ..]) = args.as_deref() else {
        return Err(io::Error::other("use node tools/replay.mjs with the index, roster, tick and slots"));
    };
    if slots.is_empty() || slots.iter().any(|&s| s >= miners + mimics) {
        return Err(io::Error::other("expected at least one slot in the roster"));
    }
    let mut sim = Sim::waking(*seed, *miners as usize, *mimics as usize, awake.with_defaults());
    let start = target.saturating_sub(60);
    while sim.tick < start && sim.outcome == Outcome::Playing {
        sim.step();
    }
    let mut stdout = io::BufWriter::new(io::stdout().lock());
    let mut data = Vec::new();
    let mut after = sim.event_seq;
    loop {
        for &slot in slots {
            snapshot::write(&sim, slot as usize, after, &mut data);
            stdout.write_all(&(data.len() as u32).to_le_bytes())?;
            for value in &data {
                stdout.write_all(&value.to_le_bytes())?;
            }
        }
        if sim.tick >= *target || sim.outcome != Outcome::Playing {
            break;
        }
        after = sim.event_seq;
        sim.step();
    }
    stdout.flush()
}
