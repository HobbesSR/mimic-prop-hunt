# Fuel and stationary-miner observation

Source copied from `.shots/lit0/core` at merged revision `16419ad65e1353b8efdc6618903486f66ea289d1`. No simulation rules were modified. This native replay is deterministic for this build and can differ from WebAssembly.

```powershell
cargo build --release --manifest-path .shots/fuel-observe/core/Cargo.toml --example fuel_observe -j 4
& .shots/fuel-observe/core/target/release/examples/fuel_observe.exe 120 4 3 64000 > .shots/fuel-observe/4v3.txt
& .shots/fuel-observe/core/target/release/examples/fuel_observe.exe 120 3 3 64000 > .shots/fuel-observe/3v3.txt
```

Arguments are count, miners, mimics, first index. Seed equals index times 7919 plus 13. Four threads process matches within a roster. Run rosters sequentially. One match runs until outcome or 1200 seconds. Time is 60 ticks per second.

`MATCH` arrays report grid on and off. Columns are active miner ticks, fuel below `LAMP_LOW`, fuel zero, lamp enabled, enabled but not shining, light below `DARK`, local gas density greater than 0.4, lamp state changes, state changes less than 60 ticks after the previous change for the same miner, and stutter onset events. Active means alive and not escaped. Grid off means clock at zero. Gas density is a rough exposure measure and does not itself prove impaired sight. Stutter is separate from a lamp state change. Events can cross grid states.

`BOUT` finds an alive, free miner without a job or stagger, with an open grip and lift waiting, remaining within 0.65m of a fixed initial point for at least 600 ticks. It ends on leaving that radius or the eligibility conditions. Station is the nearest station and its distance, so a distant nearest station is not necessarily the location's cause. Input percentages cover ticks with nontrivial movement axes and any buttons. Buttons union is the bitwise OR of all input buttons observed. The goal sequence is capped at 12 changes. Candidate bouts do not establish that a bot is stuck, or why it remained in place.
