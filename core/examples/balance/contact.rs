//! When a hide has been disturbed. `balance` and `probe` both ask here, so that their quiet hides are the same ones.
use mimic_core::sim::Sim;

/// Whether anybody is dealing with this hidden hunter at the end of a step: scanning it, working its bolt, or close
/// enough to be caught or to hold it off.
pub fn touched(sim: &Sim, hunter: usize) -> bool {
    let near = sim.contact(hunter);
    sim.scan_progress(hunter) > 0.0 || sim.latch_progress(hunter).is_some() || near.prey.is_some() || near.guarded
}
