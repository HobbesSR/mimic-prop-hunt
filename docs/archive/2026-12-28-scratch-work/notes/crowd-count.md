# Crowd baseline at 01c7320

The `core` directory is an isolated copy captured before production edits. `src/main.rs` is a native observer with no changes to simulation rules. `holds.csv` contains one row per contiguous `Held::Grappled(hunter)` period, including unfinished holds at match termination. Roster order is miners, mimics, then zero-based miner and hunter actor slots. Every index 0 through 299 is run per roster, raw seed `index * 7919 + 13`, all seats use bot defaults, maximum 72,000 ticks. The results contain 1,500 matches and 10,858 holds.

Distances are signed metres from the pinned miner centre to the closest currently hidden disguise footprint and to the minimum of map wall SDF and nearby real prop footprints. Negative means the centre is inside. Prop lookup uses a 3 m centre radius, so map-clearance values far from cover can omit a more distant prop. Threshold results below 0.5 m are within that search bound. The value 999 denotes no hidden shell. Hidden and map minima may occur on different ticks. The recorded start is the first post-step grapple sample. End is the last sampled held tick. Sampling occurs once after each sim step and excludes snared-only periods.

The start/fold/move flags indicate a hidden shell below the specified threshold on the first grapple sample, a shell first becoming hidden below the threshold on a subsequent sample, and a miner crossing the threshold while held against an already hidden shell, respectively. Flags can overlap. Movement uses the current shell footprint at both miner positions and thus describes sampled movement, not every possible intermediate collision. The observer does not track cage walls as map cover.

| Miners / mimics | Holds | Hidden <0.30 | Hidden <0.01 | Map <0.30 | Map <0.01 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3 / 3 | 1563 | 1 | 0 | 0 | 0 |
| 4 / 2 | 1432 | 0 | 0 | 0 | 0 |
| 4 / 3 | 1991 | 0 | 0 | 0 | 0 |
| 5 / 4 | 2921 | 1 | 1 | 1 | 1 |
| 6 / 4 | 2951 | 0 | 0 | 0 | 0 |

Both hidden-shell cases below 0.30 were new folds during a hold. No holds started below 0.30 from a hidden shell, and no sampled movement crossings occurred at that threshold. Across all holds, 452 began within 0.35 m of map cover and 1,297 reached that distance, with walking radius 0.34 m. At 0.30 and 0.01 m the sole map case was 5 / 4 index 79.

- 5 / 4 index 79, raw 625614, miner 4 held by 6 at ticks 15171–15641. Shell slot 5 reached -0.01036 m at 15340. Real prop 1 reached -0.01049 m at 15378.
- 3 / 3 index 137, raw 1084916, miner 0 held by 4 at ticks 8720–9186. Newly hidden slot 3 reached 0.27438 m at tick 9120.
- 6 / 4 index 148, raw 1172025, miner 3 held by 6 at ticks 7814–7935. Wall clearance 0.31981 m at tick 7830, hidden slot 8 at 0.34000 m at the same tick.
- 6 / 4 index 67, raw 530586, miner 5 held by 6 at ticks 5558–6019. Wall clearance 0.33070 m at tick 5578.
- 5 / 4 index 53, raw 419720, miner 3 held by 5 at ticks 7901–8239. Shell slot 8 reached 0.30116 m at tick 8134.

From repository root, rerun this frozen baseline in PowerShell:

```powershell
cargo build --release --manifest-path .shots/crowd-count/Cargo.toml
.shots/crowd-count/target/release/crowd-count.exe 300 | Out-File -Encoding utf8 .shots/crowd-count/rerun.csv
```

To compare a later revision, preserve this baseline and copy `Cargo.toml` and `src` into another directory, then copy that revision's `core` under it. Build and run the new manifest the same way. A smaller first argument runs indices 0 through N-1. Result order reflects worker scheduling, so sort by roster, index, start and miner for row comparison.
