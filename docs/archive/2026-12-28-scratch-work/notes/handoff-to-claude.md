# Miner animation handoff to Claude

24 December 2026. Worktree `~\Documents\Projects\mimic-miners`, branch `astra/miners`, HEAD `daa36ff`. **All work is local and uncommitted.** Git shows your 25 paths plus `docs/42.3.25.2-under-load.md`. Your incoming files are in [before-codex](before-codex/), listed in [files.txt](files.txt). Use those to isolate this pass. A diff against HEAD includes both passes.

The user gave me this instruction and no further direction during the pass.

> Read AGENTS.md, then .shots/handoff/to-codex.md, and take over the miner animation work described there. Work in this worktree on branch astra/miners. The open problems are the stiff, flat arm swing, the rigid spine, and the body not compensating for the weight of the backpack. When you're done, write .shots/handoff/to-claude.md as the handoff asks.

## Watch first

[Side-by-side film](miner-comparison.mp4) · [contact sheet](miner-comparison-preview.jpg) · [incoming scene](scene-before.mp4) · [revised scene](scene-after.mp4)

The left half is the incoming suit and GLB, the right half the revised ones. Both run in Chrome with the same scene clock. From 0–9 s follow the walk, turn, sprint and stops in profile. At 9 s look at the glove passing the belt from three quarters. At 13 s watch the bent elbow come back as the opposite knee rises. Both close-ups play at half speed. At 16.4 s the miner stands with a drill on the dock, then at 18.3 s holds a cell instead. The last two are stationary comparisons with the equipment set in the test bed.

For the interactive view run `npm start`, open [the test bed](http://localhost:8080/testbed.html) and pick **Crew on the move**. Watch at full speed first. At quarter speed watch the belt and the visor as the front heel takes the weight.

## Changes and reasons

- **Arms.** In `web/src/gfx/miner-steps.js` the second signal, `drive`, leads `swing` by a quarter stride. Both reverse when backing up. In `creatures.js`, `MinerBody.#swingArm` lets the shoulder blade slide on the ribs first, bends the elbow later and lets the cuff turn over last. The glove cuts in as it rises and returns wider. A hand around a handle moves less. A crouch opens both arms on the way down and leaves the left hand lower. The measured knee position in chest space gives the elbow room when a turn or sidestep interrupts a step. Work and brace targets still take precedence.
- **Spine.** The pelvis leads. The ribs turn in the other direction a little later around a joint 0.16 m above the hips. Match this point in the two frames, compress the waist on impact and open it on the in-breath. The head counters the ribs to steady the visor. `Bellows.bend` in `limb.js` now blends translation as well as rotation, including a pure shift and the first visible pose after culling.
- **Load.** `#equip` puts the actual tool on the dock before `#weigh` estimates the moment of the bottle, docked tool and load in the arms. The hips move forward and the ribs pitch down under the bottle. A drill increases the lean. A cell brings the shoulders back. A start and a stop add brief lean and knee flexion. A fixed reach suppresses free motion and bringing the cell home restores some.
- **Feet.** Start halfway through the first swing when standing square. Carry an airborne turning step through the start of the run. Shorten an interrupted travelling step to a reachable heel, allow the trailing boot to roll down, and keep weight over a boot when creeping. A stopped miner was briefly losing about 7.5 cm at the hips in one frame.
- **Art.** Yes, [the scripts](suit-art/) match `art/crew.blend`. I changed [parts.py](suit-art/parts.py) and rebuilt in isolation with Blender 5.3.1. The rehearsal blend and GLB matched the files in the worktree byte for byte. The canonical exporter also reproduced `web/assets/crew.glb` (17 models, 1,848,108 bytes). Only the flex properties changed in the exported model. The lower shell, harness and waist rubber use the same interval, 0.080–0.245 m. In `grasp.js` the spiral descends to 0.280 m, above the last partly flexible triangle at 0.2702 m. This keeps the remembered marks on a rigid surface. The original warning about `make.sh` replacing the blend still applies.
- **Tools and records.** `tools/motion.mjs` adds load cases, glove timing and separate rib and waist landmarks. `tools/strides.mjs` adds equipment views. Four new tests in `tests/crew.test.mjs` cover the glove path, load response, bending and grip band, and stops. The stance check now actually crouches. See [gait](../../docs/22.4.6.1-gait.md), [tools](../../docs/31.1-tools.md) and [the experiment](../../docs/42.3.25.2-under-load.md) linked from [the crew](../../docs/42.3.25-the-crew.md).

## What I discarded

- More sideways travel alone did little. The original sprint already crossed 42 cm along a narrow loop. Separating the outbound and return phases made the arm read from the front with 30 cm of travel. The initial version still swept the glove through a raised knee in transition. Steady strides alone missed that.
- Correcting every long step made a miner reaching across a cradle keep stepping. Use the work or cell reach to set the front boot. Reserve the short landing correction for a travelling step.
- An intermediate buffer per fold cost about 0.10 ms per suit. Writing a transformed point once to its first corner and copying to twins was cheaper. A reference comparison over 2,544,936 points found a maximum position difference of about 0.00011 mm and normal difference under 0.000001.

## Motion after

Run `node tools/motion.mjs --out=-after walk run rest pack cell carry spray creep strafe back stroll`. Use `node --import ./.shots/handoff/baseline.mjs tools/motion.mjs --out=-incoming walk run rest pack cell` for the same probe on your incoming rig. [Raw incoming readings](motion-incoming.txt) · [raw revised readings](motion-after.txt) · [walk](../motion-walk-after.png) · [run](../motion-run-after.png) · [rest](../motion-rest-after.png)

Three settled strides at 60 Hz or four seconds at rest. Angle delays are degrees of one stride. Three-part rows give pelvis, ribs and head in that order.

| Measure | Walk | Run | Rest |
| --- | ---: | ---: | ---: |
| Right glove fore-aft × across × up, cm | 77 × 29 × 41 | 72 × 30 × 55 | 10 × 1 × 4 |
| Area from above, cm² | 847 | 475 | 1 |
| Elbow range | 29° | 35° | 8° |
| Wrist range from rest | 12° | 11° | 3° |
| Yaw ranges | 22°, 18°, 5° | 22°, 23°, 7° | 0°, 4°, 1° |
| Tilt ranges | 8°, 9°, 3° | 7°, 9°, 2° | 5°, 4°, 1° |
| Nod ranges | 3.9°, 5.8°, 0.8° | 3.9°, 10.1°, 1.2° | 0°, 2.5°, 0.3° |
| Glove behind opposite ankle, fore-aft | 18° | 23° | n/a |
| Ribs behind opposite hip rotation | 32° | 32° | n/a |
| Original “belly” point at ribs off hip-to-neck line, mm | 26 | 30 | 19 |
| Waist off hip-to-neck line, mm | 38 | 45 | 27 |
| Mean pitch of ribs, negative forward | −13.4° | −19.8° | −8.6° |
| Estimated weight ahead of standing ankles, cm | 6.9 (−22 to 34) | 9.0 (−22 to 39) | 3.7 (3 to 4) |

The old 6 mm reading came from the point at 0.33 m. This is now called ribs. The added waist point at 0.16 m read 3 mm on the old rig. The glove delay was 50° walking and 54° running. The resting estimate moved from 2.2 cm behind the ankles to 3.7 cm ahead, near the 4.5 cm middle of the boot. With a drill stowed, mean pitch is −10.8° and weight +4.2 cm. Holding a cell gives +2.8° and +3.7 cm. Treat the masses as estimates, especially the 22 kg pack, 4 kg docked tool and 15 kg cell.

## Checks

- `npm test` passed all 17 suites including browser and server in 81 s. The four new regression cases failed on the incoming rig and passed here. The focused crew, morph and art run passed 36 tests. `node tools/docs.mjs --check` reported zero problems across 126 documents. `git diff --check` passed.
- Replayed the actual test bed at 1×, 0.5× and 0.25×. The two slower runs covered all six actions over 1,440 and 2,880 frames. At 60 Hz the largest single-frame changes of hip height during the walk and sprint stops went from 77 to 9 mm and 71 to 7 mm. The lower ankle peaked at 18 cm instead of 34 cm during the first quarter second of the sprint out of the turn. Checked 22 renderer strips with `node tools/strides.mjs` and the nine stills from `npm run shots -- crew gear latch relay seam tagged grapple rescue held`. The comparison film decodes fully, 1,212 frames at 60 fps.
- `node .shots/handoff/slide.mjs` with frame intervals for 30, 60 and 144 Hz gave worst planted-ball slip of 1.2, 1.8 and 1.2 mm respectively over seven motions. Zero swing touches. Lowest sampled boot vertex about 2 mm below the floor. `node .shots/handoff/stops.mjs 60` tried 55 stop phases in each of five directions, worst hip height step about 12 mm.
- `node .shots/handoff/fit.mjs` on the **best** lines, maximum penetration in mm against bottle / plate / helmet was wrench 0 / 6 / 0, harness 1 / 3 / 0 and drill and crimper 0 / 0 / 0. The small dock overlaps belong to the incoming placements.
- `node tools/visor.mjs` tested 4,488 views per mode. Far gave 4,379 clear and 109 edge, near 4,372 clear and 116 edge. Zero fold, sleeve or tendril hits. `node tools/grasp.mjs` tested 8,092 pads per case, worst miss 0.0742 mm across snare, trap, turn and brace. Brace peak overlap 4.11 mm.
- `node tools/crew.mjs --hands` on seed 39608, four miners and three mimics, found zero posed pairs under 0.34 m from 115,356 samples, 2,634 raw. All 22 strikes touched. See the cell limitation below.
- [Three alternating runs](timing-final.log) on Ryzen 9 5900X, RTX 3090, Chrome 158, 1080p medium, four seconds per scene after warm-up. Median frame times in ms for incoming → revised were chase 6.8 → 7.2, hunt 15.6 → 15.6, spray 6.5 → 7.2, lift 9.2 → 9.1. Spray was slower each time in this order. A second run with `node --import ./.shots/handoff/before-browser.mjs .shots/handoff/paired-views.mjs spray` swapped order across six pairs in two tabs of one browser. Each won three, both about 6.8 ms. Timing a walking suit plus world matrices alone gave 0.078 → 0.074 ms, 40,040 triangles in both versions.

## Open issue for a future pass

In both versions **90 of 112** cell transfer frames missed a rail by over 1 mm, up to a metre. `node .shots/handoff/takes.mjs` traces the four takes to miners 2.300–2.461 m from the cradle centre, both in the match and after visual spacing. All 50 revised hand samples with a shoulder-to-handle distance at or below 0.546 m landed within 1 mm. Both hands hold in the close cradle test. The remaining gap is the long transfer before the rails come within reach. A future pass could stage the release and catch explicitly for distant takes, using the same public timing. That decision is separate from the three gait fixes.
