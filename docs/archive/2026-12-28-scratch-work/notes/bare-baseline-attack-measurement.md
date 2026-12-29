# Archived attack measurement

The `core` directory is a git archive of commit 4219a09. `src/sim.rs` has measurement-only instrumentation. `AttackTrace` records the state at the exact snare or counterfeit search start and adds a vector to `Sim`. It does not emit events or draw random numbers. The original `bare_baseline` harness still runs with this instrumentation.

From this directory run `cargo run --release --example bare_attacks`. The harness uses 120 raw seeds `13 + 7919*i` for `i=0..119` and 4 miner / 3 mimic bots. Counts are attack, resulting grapple, resulting eaten. Categories overlap, with facing determined by the same half-plane as `contact`. A trap begins immediately when counterfeit search is started. Scan starts, detected completions and false clears use emitted events. Attacks are linked to subsequent outcomes per hunter.

The fields are read at the exact attack call. In a trap, tool is read before `begin` sets hands, and job is the existing job before search begins. Hunting, scanning, drawing, firing and tool categories may overlap. Spray equipped does not imply charges remain. This harness captures no failed attack attempts or completed real-prop searches.
