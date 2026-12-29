# Handoff to Codex: miner animation

Worktree: `~\Documents\Projects\mimic-miners`, branch `astra/miners`, made from `astra/playtest` at daa36ff. Read `AGENTS.md` first; it applies in full.

## What the user asked for

The original request, in a fresh worktree: "just update the miner animations and models. The rigging just doesn't feel right. The tools on the back compete with the gas canister backpack. Turning looks awkward. Running and walking seems stiff and the balance doesn't look right. So do the arms. Joints look bad."

After seeing my first version: "Definitely the animation still feels off. The arms swing stiffly in a plane. The torso seems too rigid, like the person inside the suit has a fused spine. I think the backpack makes the animation look wrong because the body isn't compensating for that backward torque."

That second message is the open work. None of it is fixed yet. I had only built a way to measure it when the user decided to hand over to you.

## State of the tree

- Nothing is committed: 25 files are changed or new, all mine. I asked the user whether to commit and have had no answer.
- `.shots/handoff/before-codex/` holds a copy of those 25 files as you receive them, and `files.txt` lists them. `.shots/` is ignored by Git.
- All 17 suites of `npm test` passed. After that I removed one unused name from `miner-steps.js` (crew, morph and test bed suites rerun, passing) and added `tools/motion.mjs`, which no document mentions yet.

What the first version did: a new suit model with rubber joints, one low air bottle under a dock for the worn tool, a stepping system with foot roll, hips that turn apart from the look, and a shared two-bone solver. `docs/22.4.6.1-gait.md` describes all of it.

## The three faults, measured

`node tools/motion.mjs [--out=-suffix] [walk run rest creep strafe back]` needs no build and takes about 3 seconds. It prints numbers and draws joint paths from the side, front and above into `.shots/motion-<move><suffix>.png`. The "before" pictures are beside this file.

| | Walk | Run | Rest |
| --- | --- | --- | --- |
| Wrist range | 0° | 0° | 0° |
| Elbow range | 21° | 18° | 0° |
| Area the hand's path encloses, from above | 101 cm² | 56 cm² | 1 cm² |
| Ribs' delay behind the opposite of the hips | 0° | 0° | n/a |
| Belly off the straight line from hips to neck | 6 mm | 6 mm | 6 mm |
| Mean pitch of the ribs (negative leans forward) | -8.1° | -15.8° | 0.1° |
| Weight ahead of the standing ankles, mean | 6.0 cm | 9.4 cm | -2.2 cm |

- **Arms.** In `MinerBody.#work` the swing drives only the shoulder's X rotation and the elbow. The sideways angles barely change, the wrist is pinned to `arm.rest`, the shoulder never moves on the chest, and left and right are exact mirrors.
- **Spine.** `this.chest` is one block from belt to collar. It turns about the hip joint, exactly against the pelvis and with no delay.
- **Pack.** Nothing in the pose accounts for it. Standing, the weight falls 2.2 cm behind the ankles. A boot reaches 19 cm ahead of the ankle and 10 cm behind, so the middle of the foot is about 4.5 cm ahead.

The masses in `motion.mjs` (22 kg of pack, about 125 kg in all) are my guesses. Trust the direction of the balance figure more than its size.

## Ideas I had not tried

Take or leave these.

- `steps.swing` and `steps.sway` are a quarter of a stride apart while walking, so mixing the two gives any part an exact delay without a filter.
- Split the spine by giving `chest` a position as well as a rotation, with a belly joint between it and the pelvis. `Bellows.bend` in `limb.js` only handles a rotation about one pivot, so it would need an offset too, and `flex` on `Torso / Shell` would let the lower ribs bend.
- Lean from the balance itself, so that the pack, a worn tool, a carried cell, a start and a stop all come from one rule.

## Where things are

- `web/src/gfx/creatures.js`: `MinerBody`. `update` poses hips, pelvis and chest, `#weigh` holds the springs, `#work` the arms, `skin` the rubber, `STOW` the worn tools.
- `web/src/gfx/miner-steps.js`: boots, hip heading, and the beat (`swing`, `sway`, `bob`).
- `web/src/gfx/limb.js`: `solve`, `hinge`, `Bellows`.

Things that depend on the chest or torso:

- Arm targets for work, carrying and bracing are solved in the chest's space (`miner-work.js`, `cell.js`, `pressure.js`). `free` fades idle motion out while hands are busy.
- A hunter's arm grips the torso at the height set in `holds` in `grasp.js`. Marks are kept in the torso's frame, so that band must stay on a part that does not bend. I moved it from 0.17 to 0.3 for this reason.
- `captureSuit` in `catch.js` lists torso, pelvis, head in that order, and `tests/morph.test.mjs` repeats the list. A new body part has to join both.
- First-person sleeves use the unbent copies in `body.sleeves`.
- `renderer.js` passes `seen: false` for suits out of view, which skips `skin`.

## Changing the model

`art/crew.blend` is the source the game's documents name, but I generated its new parts with scripts. They are in `suit-art/`: `parts.py` has the shapes, `suit.py` the helpers. `sh .shots/handoff/suit-art/make.sh` from Git Bash rebuilds the blend and exports the GLB, and gave an identical GLB when I tested it. **It replaces `art/crew.blend`**, so either keep to the scripts or edit in Blender and stop using them. `see.sh` draws the assembled suit into `.shots/whole.png`.

## Checks

- `npm test` before calling it done. It took about 85 seconds here.
- `node .shots/handoff/slide.mjs [seconds per frame]`: foot slip, floor contact and hip jumps. Slip was under 2 mm at 30, 60 and 144 Hz.
- `node .shots/handoff/fit.mjs`: whether worn tools cut into the bottle, back or helmet. Its "now" placements are the old ones; the "best" lines are what `STOW` uses.
- `node tools/strides.mjs [move ...]`: frames from the real renderer. Run `npm run build` first.
- `node tools/grasp.mjs`, `node tools/visor.mjs`, `node tools/crew.mjs --hands`: grips, visor and hands. The last reports 90 of 112 cell-lifting frames over 1 mm, up to a metre. The committed version does too, so it is not from this work.
- Frame time: `tools/frames.mjs` varies by a millisecond or more between runs, so alternate builds when comparing. The first version costs a hunter's view roughly 0.5 ms more than daa36ff.

The user judges motion in the test bed: `npm start`, then http://localhost:8080/testbed.html, scene "Crew on the move". It has a slow-motion dial.

## Handing back

Please write `.shots/handoff/to-claude.md` with what you changed and why, what you tried and dropped, the `motion.mjs` numbers after, which checks you ran with their results, anything unfinished, and anything the user told you. Say whether you committed, and whether the art scripts still match `art/crew.blend`.
