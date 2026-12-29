# Review of the Mimic Hunt graphics plan

Start step 1 on `astra/playtest` after incorporating [main at eb390ef](https://github.com/HobbesSR/mimic-prop-hunt/commit/eb390ef). That brings in the new miner meshes and fixes a field of view inherited from the menu. Compare against that build as well as the scratch baseline at dbac06c.

## One change to the art direction

Give miners the proposed corner shading first. For mimics, keep the warm light treatment and leave the extra ambient occlusion off the floor. Keep the shared contact under props and copies. Try a lighter touch on the walls once the floor reads well.

In the scratch build, replay `lab-read2.mjs` on seed **51**, sample **28** (zero based), slot **5**, tick **8719**, at Quarters. Toggle only the `ao` flag. The patch along the right wall at (49.22, 25.94) has more glare than the nearer floor at (48.60, 29.11), 0.394 against 0.240. The prototype makes it both darker and cooler. Removing that flag reverses both cues. Across all 76 qualifying pairs in this view, 13 misled on both cues with AO, zero without.

[Prototype](route51-proto.png) · [AO off](route51-AOoff.png) · [Side by side](wall51.jpg)

## What repeated

Chrome, 1280 × 720 medium, room lamps only. Ran 7, 21, 33, 39608, 182150, 117 and 40–51. Of 178 sampled views, 117 had pairs with a glare gap of at least 0.15. Matched the coordinates and lamp values across treatments. Each pair counts once in this table.

| Wrong ranking of floor spots | Original | Mimic prototype | Mimic prototype with AO off |
| --- | ---: | ---: | ---: |
| Brightness, 20,267 pairs | 7.4% | 8.2% | 7.4% |
| Warmth, same pairs | 18.5% | 7.2% | 7.1% |
| Warmth, 240 equal-distance pairs | 24.2% | 14.6% | 13.3% |

When each qualifying view counts equally, warmth errors went from 18.2% to 8.7% with either prototype. Only seven views had qualifying equal-distance choices on opposite sides of the aim. Stage some actual forks. These are pixel rankings. Check the risk a player perceives in grayscale and with reduced colour discrimination.

Scratch evidence lives beside this note. Run `node .shots/route51.mjs` from the living-mimics checkout to repeat the comparison while the prototype exists. The aggregate checks use `eq-routes.mjs`, `eq-more.mjs` and `eq-AOoff.mjs`, then `score-more.mjs` and `score-AOoff.mjs`. They depend on the temporary lab build.

## Checks to bring forward

- Keep the visibility range consistent across quality levels, including Low. Try 80% world resolution with full-size interface text. Step down after sustained missed frames. Respect manual choices.
- Time whole frames through a chase, the lift and a spray cloud on integrated graphics. Report median, p95 and p99. The 3090 comparison supports trying the changes. It cannot establish a 60 fps laptop target.
- Compare a settled mimic with its prop at the same pose through a power cut. Watch for a directional shadow left behind by a lamp that went out. Share wear by prop type.
- Use the correct light rule for each role. Miner fear reads room lighting and flares at a point. Mimic glare samples lamps over the body and includes flares and moving headlamps. Test a passing beam, a flare, a blackout and a harmless blue cell separately.
- Compute derivatives before the material branches. Use `1.0 - smoothstep(0.30, 0.50, x)` for the dampness mask. [GLSL derivatives](https://docs.gl/el3/dFdx) · [GLSL smoothstep](https://docs.gl/el3/smoothstep)
