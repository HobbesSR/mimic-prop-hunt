# Mimic Hunt

A **reverse prop hunt** in your browser. Miners need ore and power cells to escape a dying asteroid mine. Mimics can become the very things the crew has to open. Play either side with bots or friends on a local network.

[![Mimic Hunt. Miners dig for ore and collect a power cell. A mimic copies a toolbox and grabs the miner who opens it. A teammate sprays it off. Another toolbox rides the lift out with them.](media/mimic-hunt.gif)][film]

[Download The Last Pull · 34 seconds with sound · MP4, 40 MB][film]

[film]: https://github.com/HobbesSR/mimic-prop-hunt/raw/refs/heads/main/media/mimic-hunt.mp4

[Join a friend](#join-a-friend) · [Play solo or host](#play-solo-or-host) · [Learn both sides](#play-both-sides) · [Edit the mine](#edit-the-mine) · [Work on the game](#work-on-the-game)

## Join a friend

On the same network, open the host’s address in a desktop browser. Enter the four-letter code, choose **Join** and pick a side. Mid-shift, take an available bot’s seat.

## Play solo or host

Install [Node.js](https://nodejs.org) 22 or newer and [Rust](https://rustup.rs) with rustup. Clone this repository or extract the ZIP from **Code → Download ZIP**. In the folder containing `package.json`, run

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm start
```

Open [localhost:8080](http://localhost:8080) and choose **Play as a miner** or **Play as a mimic**. Bots take the other seats.

New to the mine? Choose **First shift**. Watch a short scene, drag back to the moment that matters and choose **Try it**. Rescue a miner, then take the hunter’s side and steer through the spray.

To host, use `npm run lan` in place of `npm start`. Choose **Host a game**, share the address and code from the lobby, then press **Start**. Set `PORT` to change the port. Play with people you trust. [Network play](docs/22.5-server.md) · [Information limits](docs/15-information-rules.md#known-leak)

## Play both sides

[![Two miners in Excavation. One heads to the gold seam. The other approaches two red toolboxes beside a blue work light.](media/excavation.jpg)](media/excavation.jpg)

*Lindqvist is looking for a spare power cell. Only one of those toolboxes was here when the lift arrived.*

**WASD** moves, the mouse looks and **Tab** shows the map. The tunnels change every shift. Listen for footsteps.

**Miners** · Carry power cells into the deep and start the machines the lift is waiting for. When they’re done, pull the cells and the rooms go dark. Hold **E** and aim at gold to mine richium. Load the cells, bank ore and call the lift at the yellow console. Get aboard.

**Mimics** · Tap **E** to copy a prop. **Space** folds you in or lets you stand. While set you see sound. Let them reach inside, or **left-click** to spring at a turned back. Tap **R** standing to shed your shell and run bare.

### What breaks

| The tool wall in the Shaft | A repair kit in the making |
| :---: | :---: |
| [![Six bays: a kit bench, a white crimper, an orange line wrench, a green haul harness, an empty drill hook and a repair bench.](media/wall.jpg)](media/wall.jpg) | [![A gloved hand carries the first of three numbered leads across the kit bench.](media/splice.jpg)](media/splice.jpg) |
| Tap **E** to take a tool. The wrench mends, the crimper makes repair kits, the harness hauls and the drill digs. | Only the crimper can make a kit. Carry it to whatever broke, with both hands full and a friend watching. |

Every shut box holds something that lasts: a cell, a drill, another tool or a collar for a pipe. The lift needs some of those cells. A double click means a cell or a drill, or a mimic making the same call. [Tools and finds](docs/14.6-workshop.md)

### Lose the grid

A folded mimic grows a spore. Aim at the floor and press **G**. Its amber fog eats machines, pipes and tools. Each spray kills one stage.

The spray comes up a pipe from the pump in the deep. A burst pours it out in a green cloud that drives mimics off, for as long as it lasts.

When the grid fails, every lamp dies and hunters get stronger by the minute. [The dead grid](docs/14.7-gas.md)

### Inside the toolbox

An amber case calls from a dark room. This one is listening. Select a frame to get a closer look.

| 1 · The bluff | 2 · The scan |
| :---: | :---: |
| [![The mimic hears a miner approach and steadies the needle in the green band.](media/bluff.jpg)](media/bluff.jpg) | [![A headlamp picks an amber case out of the dark. The miner’s scanner marks it clear.](media/clear.jpg)](media/clear.jpg) |
| The mimic steers with **A** or **D** and lets go in the green. | Lindqvist holds **right mouse** to scan. The display reads **Clear**. |
| **3 · The lock** | **4 · The rescue** |
| [![The lock fills the screen. One rightward pull will slide the bolt open.](media/bolt.jpg)](media/bolt.jpg) | [![By the light of a flare, a second miner sprays the unfolded mimic and frees Lindqvist.](media/save.jpg)](media/save.jpg) |
| Hold **E** and slide the bolt with the mouse or arrow keys. Release **E** now to back out. | The last pull traps Lindqvist. A teammate throws a flare with **G**, draws spray with **R** and **left-clicks** to free them. |

Searching and mining put your spray away. Drawing it again takes a moment and drops any cell you’re carrying. Keep a partner close.

After the shift, scrub through the replay map to see every hiding place you walked past.

[Match rules](docs/14-match-rules.md) · [Miner controls](docs/14.1-miners.md) · [Mimic tactics](docs/14.2-mimics.md) · [The way out](docs/14.4-lift-and-objectives.md)

## Edit the mine

[![A Blender study of the ore cart. Orange guides mark each leg, a wireframe shows the shell unfolding, and the finished creature carries the cart on its back.](media/ore-cart.jpg)](media/ore-cart.jpg)

*A Blender study of one ore cart. The orange guides mark its leg joints. The wireframe and walking pose come from the game’s animation system.*

- `art/props.blend` · **Overlays → Extras** reveals joints. The cart clothes the body from `art/mimic.blend`. [Joints](docs/22.4.2-assets.md#joints) · [Living shapes](docs/22.4.2-assets.md#living-shapes)
- `art/crew.blend` · Fit tools to the gloves. [Working hands](docs/22.4.6-miners.md)
- `art/level.blend` · Move the lift and machines. Export both plan and scenery. Check `npm run shots -- above shaft`. [Level plan](docs/22.4.2-assets.md#level) · [Export commands](docs/22.4.2-assets.md#export)

## Work on the game

Rust in `core/` owns the mine, light, rules and bots. Its WebAssembly runs locally for solo and in Node (`server/`) for multiplayer. The client (`web/`) uses three.js, shaders, Web Audio and committed models.

| Command | Result |
| --- | --- |
| `npm run dev` | Serve locally and rebuild on edits |
| `npm run build` | Build the browser files in `web/dist/` |
| `npm run shots -- bluff clear bolt save` | Build and replay the four views above in Chrome or Edge. Find them in `.shots/` |
| `npm run shots -- broken mend burst` | See a machine break down, hold the panel that mends it and stand in the mist from a burst pipe |
| `npm run balance -- 200 4 3 --hive` | Play 200 headless matches and follow ambushes through to rescues or meals |
| `npm test` | Run every suite, including browser play when Chrome or Edge is installed |

[Next experiment](docs/42.3-experiments.md) · `npm run docs` lists the guides. Update the rules and in-game help together.

[Features](docs/13-features.md) · [Code map](docs/22-ownership.md) · [Documentation index](docs/00-index.md) · [Verification](docs/31-verification.md) · [Playtest tools](docs/31.1-tools.md) · [Agent instructions](AGENTS.md)

## Licence

[MIT](LICENSE). The game ships three.js and parts of Rust’s standard library. Keep [their notices](THIRD-PARTY-NOTICES.txt) with any hosted build. The build copies them into `web/dist/` and Settings links to them.

The earlier Garry’s Mod version lives in `mimic_hunt/` with its own README. Garry’s Mod belongs to its owners. This is an independent project.
