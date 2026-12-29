# Pipe-space scratch probe

Run from the repository root in PowerShell:

```powershell
cargo run --release --manifest-path .shots/pipe-space/Cargo.toml --target-dir .shots/pipe-space/target -- 1 100 .shots/pipe-space/seeds-1-100
.shots/pipe-space/target/release/pipe-space.exe 71351 100 .shots/pipe-space/seeds-71351-71450
.shots/pipe-space/target/release/pipe-space.exe 1498 1 .shots/pipe-space/seed-1498
```

Each seed is a regular `Sim::new(seed, 4, 3)`. Each of its six actual pipe outlets is measured independently at level 1. The real `gas::distances` field uses the production 13 m field limit. This covers every tested reach, all at most 13 m. `Nav::is_free` supplies the original 0.5 m walkable cells and its 0.36 m clearance. Four-neighbor flood matches `Nav::flood`, avoiding diagonal corner cuts. Gas density uses the production smoothstep and BURST_BITE. Removing cells above the bite threshold leaves safe components. Each cell counts 0.25 m². A large component contains at least 64 cells (16 m²). `other_large_m2` sums large components excluding the largest. The program outputs shortest four-neighbor routes between the two largest original safe components, first through any walkable cells then through safe cells at the first tested reach where only one large component remains.

This is static geometry, not a match or a movement simulation. It does not establish that a mimic is physically unable to cross, account for coating, hysteresis, strafing, moving props, actors or valve supply, or estimate the likelihood and duration of a leak. Navigation clearance and grid approximations differ from continuous character collision. `other_large_m2` depends on which component is largest and is not a unique trapped population. The route endpoints are nav-valid tile centers near opposite sides of a cut. The path may cross bite-level cells at reach 13 and is fully safe at its stated reduced reach. Reach values are simulated in this scratch calculation only.

Results for 600 pipe positions in each 100-seed cohort:

| Reach (m) | Mean danger m², seeds 1–100 | Large splits, seeds 1–100 | Mean danger m², seeds 71351–71450 | Large splits, seeds 71351–71450 |
|---:|---:|---:|---:|---:|
| 13 | 102.4 | 324 | 103.2 | 335 |
| 11 | 79.1 | 257 | 79.4 | 258 |
| 10 | 68.9 | 224 | 68.9 | 226 |
| 9 | 57.6 | 197 | 57.4 | 195 |
| 8 | 48.0 | 167 | 47.6 | 171 |
| 7 | 37.1 | 126 | 36.8 | 126 |
| 6 | 28.5 | 83 | 28.3 | 94 |
| 5 | 20.9 | 54 | 20.7 | 61 |

A large split means two or more surviving safe components of at least 16 m². The examples in `*-paths.txt` specifically began with a split at 13 m and have merged into one large component at a listed lower reach. The two cohorts contain 274 and 278 such examples by reach 5. Raw seed 1498, sector 3 has 453.75 m² outside its largest safe component at 13 m and rejoins at 11 m. Opposite-side positions (49.75, 44.25) and (50.25, 44.75) connect across (49.75, 44.75), as recorded in the paths file. Raw seed 1, sector 1 has a 96 m² second component at 13 m and rejoins at 9 m.
