# 31. Verification

| Child | Open it for |
| --- | --- |
| [31.1](31.1-tools.md) | Screenshots, balance runs, driving the game from a script |

## Before calling a change done

`npm test` builds the game and runs the suites side by side. The server suite follows so real-time socket input has the CPU to itself. The browser suite skips only when none of the paths in `tools/browser.mjs` exists. A startup failure fails the suite. Set `CHROME` to the path of a compatible executable if necessary.

Name suites to run only those, as in `npm test -- core docs`. If any name is unknown, the runner lists the suites and stops before building or running any of them. Any selection of `docs`, `licences` and `identity` alone skips both the build and the [wait for a place on the computer](34-forgejo-workflow.md#sharing-the-computer). For other suites, `npm test -- --built core` uses the last game build and `--no-wait` fails if all places are taken.

## While working

Run the narrowest check that would fail if the edit were wrong. For a direct `node --test` command that uses the built game, run `npm run build` first. `cargo clippy --all-targets --manifest-path core/Cargo.toml` should have nothing to say, and `core/Cargo.toml` gives the reason for each lint it leaves out.

| Changed | Read first | Quick check |
| --- | --- | --- |
| A rule in `core/src/sim.rs` or `core/src/sim/miner.rs` | Its child of [14](14-match-rules.md), [22.1](22.1-core.md) | `cargo test --release --tests --manifest-path core/Cargo.toml` |
| The shared test controls in `core/tests/common/mod.rs` | `aim_at` and `drive_job` there, and their callers in `rules.rs` and `workshop.rs` | `cargo test --release --manifest-path core/Cargo.toml --test rules --test workshop` |
| A number in `core/src/tuning.rs` | [42.1](42.1-balance.md) | `npm run balance -- 200 4 3`, before and after |
| Bots | [22.7](22.7-bots.md) | The same |
| Snapshot or exports | [22.2](22.2-core-boundary.md), [15.1](15.1-private-matches.md) | `node --test tests/core.test.mjs tests/private.test.mjs` |
| The mine or its light | [22.6](22.6-mine-and-light.md) | The rules tests, then `npm run shots -- above shaft` |
| Anything drawn | [22.4](22.4-rendering.md) | `npm run shots` with the scenes it touches, and look at them |
| Blender sources or exports | [22.4.2](22.4.2-assets.md) | Re-export, `npm run build`, then `node --test tests/art.test.mjs` |
| Mimic meshes | [22.4.1](22.4.1-morphing.md) | `node --test tests/morph.test.mjs`, then [motion probes](31.1-tools.md#shell-changes) |
| The ride down, the endings | [22.3.1](22.3.1-stages.md) | `node --test tests/stage.test.mjs`, then look at one from each side |
| Tutorials | [22.3.4](22.3.4-first-shift.md) | `node --test tests/first-shift.test.mjs tests/browser/first-shift.test.mjs`, then try the drill and its opposite |
| A look that needs a person to judge it | [31.1.3](31.1.3-test-bed.md) | Set it up as a scene in the test bed, and send the link |
| Shaders, light, levels of graphics | [22.4](22.4-rendering.md) | `node --test tests/browser/light.test.mjs tests/browser/reading.test.mjs`, then [the light and the frame time](31.1.2-picture.md) |
| Menus, HUD, input, sound | [22.3](22.3-client.md) | `node --test "tests/browser/*.test.mjs"`, or just the file in question |
| Server or netcode | [22.5](22.5-server.md) | `node --test tests/server.test.mjs` |
| A dependency | [21.1](21.1-licences.md) | `npm run notices` |
| Documents | [33](33-maintenance.md) | `node tools/docs.mjs --check` |
| Git hooks, or the wait before a test run | [34.1](34.1-worktree-setup.md#the-hooks) | `node --test tests/identity.test.mjs` |

## What the suites cover

| Suite | Covers |
| --- | --- |
| rules, rules-debug | The rules in Rust, in release and again with overflow checks |
| core | The JavaScript wrapper agrees with the WASM |
| stage | The ride hands over exactly where the match begins, and no scene changes the match |
| first-shift | Every lesson plays through from ordinary inputs. Seeking, wrong moves, retries and the two views of a trap |
| struggle | Which way to swing in a pull, and that a held view stays held |
| honours | The words on the report are true of whole matches |
| record | What the browser remembers adds up, and survives nonsense in storage |
| grounding | Props throw shadows away from their lamps, and a settled mimic throws the same one |
| pace | When a slow machine gets simpler graphics, and when it is left alone |
| score | Every scene can be played, the music in a match stays low, and the radio makes sense |
| art | Exported bounds, hinges, sockets and wall fittings against seeded walking space |
| morph | A new copy starts invisible and a closing shell recovers the prop while a second hunter wears it |
| crew | Suit spacing, foot contact, tools, shared locks, cell transfers and the sleeve at the edge of the lens |
| waymarks | A mark never depends on a prop or a hunter, a tool's marks and a broken thing's signs agree with the rules, and none covers another |
| routes | In a couple of dozen mines a miner can stand and aim at every station, seam, lid and shorted cradle |
| showcase | The scene on the front page still plays through by the ordinary controls, and its miner is never shown the trap |
| private | A miner on a server is told nothing that tells a copy from a prop, and walking among props that come into view is still predicted |
| server | Rooms, events, bad input and file serving, over real sockets |
| browser | Real key presses, two browsers in one match through a delayed report and lobby return, a whole match on each side, resource counts on replay, console warnings, a settled mimic against its prop, the light as each side reads it, and every scene of the test bed |
| licences | Every dependency is declared, and the notices are current |
| docs | Links, numbering and size, and that every name in a document still exists |
| identity | Commits and pushes in the wrong name are refused, and heavy test runs wait their turn |

No suite can say whether it is fun, frightening or audible. That is [17.3](17.3-playtests.md).
