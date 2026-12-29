# Scratch work from the December worktrees

Rescued on 28 December 2026 from the ignored `.shots/` folders of four checkouts: `mimic-prop-hunt`, `mimic-living`, `mimic-audio` and `mimic-miners`. Sessions left probes, trial builds and notes there that Git never saw. The journal has the [decisions](../../42.3-experiments.md). This is the working behind them.

Nothing here is maintained. The scripts expect the revision they were written against, and most will need changes to run today. Look in [31.1](../../31.1-tools.md) for a current tool first.

| Here | Holds |
| --- | --- |
| [notes](notes/) | Twelve notes and handoffs, readable as they are |
| [CATALOG.txt](CATALOG.txt) | Every file in the archive, with its date and first comment. Search this |
| `scratch.tar.xz` | 1,053 files: scripts, trial copies of the core, and two [Blender files](#blender-files) no script recreates |

List or extract from this folder. The first path segment is the checkout a file came from. Most scripts import from `../tools` and `../web`, so put one back in `.shots/` to run it.

```sh
tar -tJf scratch.tar.xz
tar -xJf scratch.tar.xz mimic-living/skate.mjs
```

## Notes

These are copies. Each is also in the archive, beside the scripts it talks about.

| Note | Holds |
| --- | --- |
| [session-notes](notes/session-notes.md) | The running log of the living mimics trial, with checkpoints, seeds and ticks. Unedited shorthand |
| [graphics-plan-review](notes/graphics-plan-review.md) | Whether brighter or warmer ground misleads a mimic about where it is safe |
| [handoff-to-codex](notes/handoff-to-codex.md), [handoff-to-claude](notes/handoff-to-claude.md) | The miner animation faults, measured, and what the second pass changed |
| [bare-baseline-attack-measurement](notes/bare-baseline-attack-measurement.md), [bare-trunk](notes/bare-trunk.md) | How bot attacks were counted and followed through to a meal, and how to instrument another revision |
| [crowd-count](notes/crowd-count.md) | How close a held miner comes to hidden shells and walls, over 1,500 matches |
| [fuel-observe](notes/fuel-observe.md) | Lamp fuel, flicker and miners who stand still |
| [pipe-space](notes/pipe-space.md), [pipe-loops-reentry](notes/pipe-loops-reentry.md) | Room around the spray pipe outlets, and an audit of going back in |
| [hands-review](notes/hands-review.md), [crimper-study](notes/crimper-study.md) | What the work panels show without words, and the crimper's outline on dark and light |

## Scripts worth finding again

| In the archive | For |
| --- | --- |
| `mimic-living/encounter.mjs` | Replaying named encounters by seed and tick |
| `mimic-living/skate.mjs`, `pivot-probe.mjs` | Feet that slide |
| `mimic-living/solid-arms.mjs`, `plate-measure.mjs` | Arms through props, and gaps along a shell's plates |
| `mimic-living/metal-study.mjs`, `riding-view.mjs`, `paint-meter.mjs` | How much of a shell or creature shows in the picture |
| `mimic-living/route51.mjs`, `eq-routes.mjs`, `score-more.mjs` | The brightness comparison in the graphics review |
| `mimic-miners/fit.mjs`, `slide.mjs`, `handoff/lift-probe.mjs` | A miner's knees, boots and ride in the lift |
| `mimic-audio/mix-check.mjs`, `lift-check.mjs`, `lift-listen.mjs` | Sound levels, and the lift's sounds |
| `mimic-prop-hunt/tut/audit.mjs` | The drills across eight window sizes |
| `mimic-prop-hunt/p-model.py` and its `p-` siblings | Variants of the mine's Blender library |
| `mimic-prop-hunt/steering/`, `leak/`, `boarding-counts/`, `r-study/` | Bot trials, as changed copies of the core |
| `mimic-miners/balance/prototypes.patch` | Bot and tuning prototypes from 24 December |

## Blender files

These two are nearly two thirds of the archive's size.

| In the archive | Holds |
| --- | --- |
| `mimic-miners/handoff/before-codex/art/crew.blend` | The crew library after the first pass on the miners, as handed to Codex for [the second](notes/handoff-to-codex.md) |
| `mimic-prop-hunt/wakemesh.blend` | The props library with a first Wake shape on its shells, minutes before [521707b](https://github.com/HobbesSR/mimic-prop-hunt/commit/521707b) bent each disguise around its lattice |

## Left out

Pictures, films, builds and anything Git already had. Measurement output is left out too, apart from a few small files beside the note that cites them. Links in the notes to pictures and films no longer lead anywhere. In the text files, paths into a home folder are shortened to `~`, and nothing else in the wording was changed. The Blender files still hold the path of the folder they were saved from, as those in `art/` do.
