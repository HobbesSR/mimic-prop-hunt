# Crimper study

## Comparison

`comparison.png` uses the current `tools/render_objects.py` studio, same three-quarter view and framing, on dark and light. Large view is 160 px, with 44 and 24 px samples from the same 256 px render. `original.webp`, `grips.webp`, `jaws.webp` and `combined.webp` are transparent originals. This is a studio comparison, not a live-room or mounted-game capture. The dark original grips disappear. Chalk grips restore the whole V on dark, but lose contrast on light. Opening the movable copper jaw improves the large silhouette only slightly. At 24 px the jaws remain ambiguous and the crimper is too small to explain an action. The best tested direction is chalk grips, retaining the dark caps as stops, with further design needed for a clearly opposing pair of jaws.

## Exact reproducible experiment

`render.py` copies the miniature script and reads `art/mine.blend` as shipped. Run from repository root with Blender 5.3.1, once per variant:

```
blender -b --disable-autoexec --python-exit-code 1 --python .shots/crimper-study/render.py -- original
blender -b --disable-autoexec --python-exit-code 1 --python .shots/crimper-study/render.py -- grips
blender -b --disable-autoexec --python-exit-code 1 --python .shots/crimper-study/render.py -- jaws
blender -b --disable-autoexec --python-exit-code 1 --python .shots/crimper-study/render.py -- combined
python .shots/crimper-study/sheet.py
```

The grips variant swaps only `Left grip` and `Right grip` to existing `Workshop / Chalk enamel` on copied objects. It leaves the steel caps and all root, grip and working-point empties alone. The jaw experiment rotates only `Closing jaw` 0.38 radians about Blender local Y at (0, 0, 0.35). This is a visual test, not a mechanically validated jaw pose. The moved jaw is still a rounded copper lump and its relationship to the fixed jaw remains unclear. Avoid adopting this rotation without redesigning the contact surfaces and checking for collisions.

For a source change, apply the grip material in `art/mine.blend`, export using `tools/export_models.py`, regenerate `item-crimper.webp` using `tools/render_objects.py -- crimper`, and inspect in the actual game on dark and light. Preserve asset `kit.4`, `Crimper right grip` (`handle`) and `Crimper jaw working point` (`tip`). Test the first-person grip, wall, floor, teammate and guide. Check contrast beside orange wrench and amber drill at play distance. A lighter rubber material may communicate grip better than enamel, but was not tested.

## Source mapping and limitations

`art/miniatures.json` maps `crimper` to mine `kit.4`. `web/src/gfx/workshop.js` scales that geometry to 0.7 and scales the `handle` and `tip` metadata with it. `web/src/gfx/kit.js` mounts it in first person. `web/src/gfx/creatures.js` positions it on a miner. `web/src/gfx/renderer.js` also mounts the same model. `web/src/glyphs.js` draws the independent 16-unit sign, whose rounded head currently suggests a ring. `web/src/palette.js` assigns chalk, `web/src/workshop.js` associates the tool with that sign, and `web/src/illustrations.js` places the miniature and sign in teaching sequences.

The sign needs its own 16 px study showing two opposed jaw faces and an open gap, matched to a revised physical head. A static head alone does not communicate making a kit. The existing sequence crimper → kit should include a close view of the jaw squeezing the workpiece for a language-independent verb, checked against the actual interaction. No revised sign, jaw contact geometry, live mounting or action shot was validated in this study. The wrench and drill were not included in the sheet. No tracked files were changed by this study.
