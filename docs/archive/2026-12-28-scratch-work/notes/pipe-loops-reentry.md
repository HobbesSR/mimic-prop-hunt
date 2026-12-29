# Pipe re-entry audit

The scratch `balance.rs` and `balance/` are a copy of the balance harness instrumented for this audit. Build it against the chosen, already-built native core library. This command uses the checkpoint-77 library from the audit, and writes the executable only here.

```powershell
rustc --edition=2024 -C opt-level=3 -C panic=abort --extern mimic_core=core/target/release/build/mimic-core/0fc445d0be3593e7/out/libmimic_core.rlib -L dependency=core/target/release/deps .shots/pipe-loops/reentry/balance.rs -o .shots/pipe-loops/reentry/balance.exe
python .shots/pipe-loops/reentry/run.py
python .shots/pipe-loops/reentry/analyze.py > .shots/pipe-loops/reentry/analysis.txt
```

`run.py` replaces the two raw hit logs. Save them elsewhere in this ignored directory before rerunning if a comparison needs them. It runs 180 indices from 461200, then 240 from 497250, 4v3 with `--gas` and at most four native workers. The harness uses the existing balance index-to-seed conversion and bot simulation. Instrumented run IDs reset after any pre-step non-reeling tick, matching `balance/gas.rs`. Raw records include pre-step goals, outlet candidates at each event position, and each hit's run ID. Analysis clusters consecutive runs of a hunter when each new first hit and preceding last hit share the cluster outlet and are at most 30 simulated seconds apart. It reports goals just before first hits of re-entry runs and excludes the first run of each cluster. Core API or balance harness changes may require updating the scratch copy before linking a later library.
