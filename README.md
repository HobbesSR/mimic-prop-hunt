# Mimic Hunt

A **reverse prop hunt** in your browser. Miners need ore and power cells to escape a dying asteroid mine. Mimics can become the very things the crew has to open. Play either side with bots or friends on a local network.

[![Mimic Hunt. Miners dig for ore and collect a power cell. A mimic copies a toolbox and grabs the miner who opens it. A teammate sprays it off. Another toolbox rides the lift out with them.](media/mimic-hunt.gif)][film]

[Download The Last Pull · 34 seconds with sound · MP4, 40 MB][film]

[film]: https://github.com/HobbesSR/mimic-prop-hunt/raw/refs/heads/main/media/mimic-hunt.mp4

[Join a friend](#join-a-friend) · [Play solo or host](#play-solo-or-host) · [Learn both sides](#play-both-sides) · [Edit the mine](#edit-the-mine) · [Work on the game](#work-on-the-game)

## Join a friend

Open the address your host shares in a desktop browser on the same network. Enter the four-letter code and choose **Join**. In the lobby, pick **Join the miners** or **Join the mimics**. Joining mid-shift puts you in an available bot’s seat, on either team.

## Play solo or host

Install [Node.js](https://nodejs.org) 22 or newer and [Rust](https://rustup.rs) with rustup. Clone this repository or extract the ZIP from **Code → Download ZIP**. In the folder containing `package.json`, run

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm start
```

Open [localhost:8080](http://localhost:8080) and choose **Play as a miner** or **Play as a mimic**. Bots take the other seats.

To host, use `npm run lan` in place of `npm start`. Choose **Host a game**, share the address and code from the lobby, then press **Start**. Set `PORT` to change the port. Play with people you trust. [Network play](docs/22.5-server.md) · [Information limits](docs/15-information-rules.md#known-leak)

## Play both sides

[![Two miners in Excavation. One heads to the gold seam. The other approaches two red toolboxes beside a blue work light.](media/excavation.jpg)](media/excavation.jpg)

*Lindqvist is looking for the key to Excavation. Only one of those toolboxes was here when the lift arrived.*

Move with **WASD** and look with the mouse. Hold **Tab** for this shift’s map. The tunnels change every round. Headphones help you hear which way the footsteps went.

**Miners** · Find each region’s key in a closed container. Pull the power cell from its glowing cradle and the region goes dark. Hold **E** at a vein and aim the pick at the gold to mine richium. Hold **E** at the yellow console to load cells, bank ore and call the lift. Get inside before the gate shuts.

**Mimics** · Tap **E** facing a prop to copy it. Press **Space** to fold into it or stand up. Once set, you see sound. Wait for a miner to reach inside, or **left-click** to spring at a turned back. On your feet, tap **R** to shed your shell. You run fastest bare in the dark. Eat the crew or keep them down here until the lights die.

### The double click

| The tool wall in the Shaft | The repair bench |
| :---: | :---: |
| [![A line wrench and a green haul harness hang beside an empty drill hook.](media/wall.jpg)](media/wall.jpg) | [![A miner guides the second numbered lead into a rock drill at the repair bench.](media/splice.jpg)](media/splice.jpg) |
| Tap **E** to take a wrench for repairs or a harness for heavy loads. Swap whenever you come home. | Listen for a double click out in the mine. An amber case can send a damaged drill back here. Rebuild it and anyone can take it. |

A mimic can short a machine, locking the region’s cell and draining the clock faster. Rewire it or open an amber case in the same region. A mimic hiding as a closed container can tap **E** to make that same double click. [Tools and traps](docs/14.6-workshop.md)

### Inside the toolbox

The box on the left is listening. Select a frame to get a closer look.

| 1 · The bluff | 2 · The scan |
| :---: | :---: |
| [![The mimic hears a miner approach and steadies the needle in the green band.](media/bluff.jpg)](media/bluff.jpg) | [![Two red toolboxes. The miner’s scanner marks the one on the left clear.](media/clear.jpg)](media/clear.jpg) |
| The mimic steers with **A** or **D** and lets go in the green. | Lindqvist holds **right mouse** to scan. The display reads **Clear**. |
| **3 · The lock** | **4 · The rescue** |
| [![The lock fills the screen. One rightward pull will slide the bolt open.](media/bolt.jpg)](media/bolt.jpg) | [![A second miner sprays the unfolded mimic and frees Lindqvist.](media/save.jpg)](media/save.jpg) |
| Hold **E** and slide the bolt with the mouse or arrow keys. Release **E** now to back out. | The last pull traps Lindqvist. A teammate leaves another lock, draws spray with **R** and **left-clicks** to free them. |

Searching and mining put your spray away. Drawing it again takes a moment and drops any cell you’re carrying. Keep a partner close.

After the shift, scrub through the replay map to see every hiding place you walked past.

[Match rules](docs/14-match-rules.md) · [Miner controls](docs/14.1-miners.md) · [Mimic tactics](docs/14.2-mimics.md) · [The way out](docs/14.4-lift-and-objectives.md)

## Edit the mine

[![A Blender study of the ore cart. Orange guides mark each leg, a wireframe shows the shell unfolding, and the finished creature carries the cart on its back.](media/ore-cart.jpg)](media/ore-cart.jpg)

*A Blender study of one ore cart. The orange guides mark its leg joints. The wireframe and walking pose come from the game’s animation system.*

- Open `art/props.blend` and turn on **Overlays → Extras** to find each hip, knee and toe. The same cart supplies the disguise and the plates that move over the body from `art/mimic.blend`. [Joints](docs/22.4.2-assets.md#joints) · [Living shapes](docs/22.4.2-assets.md#living-shapes)
- Open `art/crew.blend` to fit a tool to the gloves. The miners grip the cell by its rails and aim the pick by its cutting edge. [Working hands](docs/22.4.6-miners.md)
- Open `art/level.blend` to move the lift room, machines and fittings. The seed digs the rest. Export the plan and scenery together, then check the new layout and the view back to the lift with `npm run shots -- above shaft`. [Level plan](docs/22.4.2-assets.md#level) · [Export commands](docs/22.4.2-assets.md#export)

## Work on the game

The Rust simulation in `core/` owns the mine, light, rules and bots. The same WebAssembly module runs in the browser for solo play and on the Node server in `server/` for multiplayer. The client in `web/` uses three.js, custom shaders and Web Audio. Play and tests use the committed model exports.

| Command | Result |
| --- | --- |
| `npm run dev` | Serve locally and rebuild on edits |
| `npm run build` | Build the browser files in `web/dist/` |
| `npm run shots -- bluff clear bolt save` | Build and replay the four views above in Chrome or Edge. Find them in `.shots/` |
| `npm run shots -- strike cradle pickup` | Watch the pick hit gold, then see two miners work one lock and the blue suit lift the cell |
| `npm run balance -- 200 4 3 --hive` | Play 200 headless matches and follow ambushes through to rescues or meals |
| `npm test` | Run every suite, including browser play when Chrome or Edge is installed |

Find the next design question in the [experiment journal](docs/42.3-experiments.md). For a change to the rules, update the guide and in-game help together. Run `npm run docs` for the tree.

[Features](docs/13-features.md) · [Code map](docs/22-ownership.md) · [Documentation index](docs/00-index.md) · [Verification](docs/31-verification.md) · [Playtest tools](docs/31.1-tools.md) · [Agent instructions](AGENTS.md)

## Licence

[MIT](LICENSE). The game ships three.js and parts of Rust’s standard library. Keep [their notices](THIRD-PARTY-NOTICES.txt) with any hosted build. The build copies them into `web/dist/` and Settings links to them.

The earlier Garry’s Mod version lives in `mimic_hunt/` with its own README. Garry’s Mod belongs to its owners. This is an independent project.
