# Working on Mimic Hunt

[Install and start the game](README.md#play-solo-or-host) first.

## Edit the mine

[![One cart in three poses. Folded, wireframe on four legs, then a living mimic.](media/ore-cart.jpg)](media/ore-cart.jpg)

- `art/props.blend` · **Overlays → Extras** reveals leg joints. The body under the cart lives in `art/mimic.blend`. [Living shapes](docs/22.4.2-assets.md#living-shapes)
- `art/crew.blend` · Fit tools to the gloves. [Working hands](docs/22.4.6-miners.md)
- `art/level.blend` · Move the lift and machines. Export plan and scenery together. [Export commands](docs/22.4.2-assets.md#export)

## Work on the game

Rust in `core/` owns the mine, light, rules and bots. Its WebAssembly runs locally for solo and in Node (`server/`) for multiplayer. The client (`web/`) uses three.js, shaders, Web Audio and committed models.

| Command | Result |
| --- | --- |
| `npm run dev` | Serve locally and rebuild on edits |
| `npm run build` | Build the browser files in `web/dist/` |
| `npm run shots -- bluff clear bolt save` | Replay the toolbox sequence in Chrome or Edge |
| `npm run balance -- 200 4 3 --hive` | Measure ambushes, rescues and meals |
| `node tools/field-guide.mjs` | Photograph the lessons after a build |
| `npm run stories -- 20 423000 4 3` | Rank bot games and print story links after a build |
| `npm test` | Run all suites. Browser play needs Chrome or Edge |

[Art bible](docs/22.4.8-art-direction.md) · [Next experiment](docs/42.3-experiments.md) · `npm run docs` lists the guides. Update the rules and in-game help together.

[Features](docs/13-features.md) · [Code map](docs/22-ownership.md) · [Documentation index](docs/00-index.md) · [Verification](docs/31-verification.md) · [Playtest tools](docs/31.1-tools.md) · [Agent instructions](AGENTS.md)
