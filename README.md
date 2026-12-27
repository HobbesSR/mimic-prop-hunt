# Mimic Hunt

The scanner says the toolbox is **Clear**. Your partner steps back and raises the spray anyway.

**A reverse prop hunt in your browser.** The miners need what’s inside. A mimic can *be* the box. Play either side with bots or friends on a local network. Every shift digs a different mine.

[![A mimic copies a toolbox and catches a miner. A teammate sprays it off. They fill the cart and the sockets, call the lift and ride up with an extra toolbox.](media/mimic-hunt.gif)][film]

[Download The Last Pull · 34 seconds with sound, filmed on an earlier build · MP4, 40 MB][film]

[film]: https://github.com/HobbesSR/mimic-prop-hunt/raw/refs/heads/main/media/mimic-hunt.mp4

[Play solo or host](#play-solo-or-host) · [Join a friend](#join-a-friend) · [Watch a shift](#watch-a-shift) · [Work on the game](#work-on-the-game)

## One miner has to get out

[![Seat blue cells and load gold ore. Steady the call box needle in green, then board the lift.](media/first-order.png)](media/first-order.png)

Learn the way home first. Yellow signs lead back to the **Shaft**. Hold **Tab** for the map. Fill both gauges to call the lift. The klaxon brings company. Save a burst for the gate.

| Power cells → sockets | Richium → cart |
| --- | --- |
| ![A blue cell lights a cradle on the wall.](web/assets/guide-cell.webp) | ![A seam of gold crystals in the rock.](web/assets/guide-ore.webp) |
| Hold **E** and slide the cell out. The room goes dark. **F** lights your lamp. Boxes on the gauge mean more cells are hidden under lids. | Hold **E** and guide the pick over each crystal. Look down and tap **E** to take the ore. |

**Go in pairs.** One carries. One draws spray with **R**. With both hands full, drawing spray drops your load.

In **Tutorials → Miners**, watch a job, then choose **Try it**. The film waits at each step. Turn on **Continuous** to watch straight through. **Workshop** and **Mimics** show how to keep the mine alive or tear it apart.

## Inside the toolbox

[![Lindqvist’s headlamp picks out one of two orange toolboxes in the Refinery.](media/twins.jpg)](media/twins.jpg)

**Which one do you open?** A scan costs fuel and takes at least as long as a practised search. You keep your eyes up. The hunter gets to lie.

| 1 · Inside the box | 2 · Outside the box |
| :---: | :---: |
| [![Sonar shows two miners. The mimic steadies the needle in green.](media/bluff.jpg)](media/bluff.jpg) | [![The scanner gives the nearer toolbox a green tick.](media/clear.jpg)](media/clear.jpg) |
| The mimic steers with **A** or **D** and lets go in green. | Lindqvist holds **right mouse**. The scanner reads **Clear**. |
| **3 · The last pull** | **4 · The rescue** |
| [![One leftward pull will slide the bolt open.](media/bolt.jpg)](media/bolt.jpg) | [![A partner fires green spray at the hunter wrapped around Lindqvist.](media/save.jpg)](media/save.jpg) |
| Hold **E** and slide the bolt with the mouse. Lost sight of your partner? Release **E** to look up. The bolt waits. | The toolbox opens its arms. One **left click** from the lookout breaks the grip. |

**As a miner**, face an approaching hunter to spoil its lunge. At a lock your eyes are down. Even a head-on attack can catch you. Out of spray? Tap **E** beside a pinned friend and pull with the swing.

**As a mimic**, tap **E** to copy a prop. Shut its lid with **F**. Press **Space** to fold, then listen. Wait for the last pull or spring at a turned back with **left click**. A second hunter can take the rescuer. Stop every rider to win. Stow away with a miner and the crew still wins.

## What changes on the next trip

| Another tool? | Low on spray? | A spore took root |
| --- | --- | --- |
| ![A harness and a spare flare.](web/assets/guide-find.webp) | ![An orange wheel on the spray line.](web/assets/guide-leak.webp) | ![A purple crown, three drops and a drill.](web/assets/guide-crown.webp) |
| Every real case pays. A harness frees your hands. Tools and pipe collars come with fuel or, if the tin won’t fit, a flare to throw with **G**. | Hold **Tab**. Trace the pipe to the first red ring. Match its number to the wheel. Shut the leak, then mend it with a wrench and kit. The Refinery still feeds the tank directly. | A folded mimic plants a bud with **G**. Its gas eats machinery. Spray once per stage or aim the rock drill at its foot and hold **E**. Older roots take longer. |

In **How to play**, flip the picture, look up a mark in **Signs** or open **Full rules**. **Watch & practise** stops at each decision. Step back or press **H** for a tip. [Miner controls](docs/14.1-miners.md) · [Mimic tactics](docs/14.2-mimics.md) · [The way out](docs/14.4-lift-and-objectives.md)

## Watch a shift

In **Shift stories → Two clear scans**, pause as **Vance** checks the toolbox. Switch to **Hush**. See how the hunter fights to keep the trace flat. Now watch **Okafor**. There’s one burst left in that can.

Your report opens on the **Whole shift**. Follow the trails to see where the crew split up. Choose **Highlights** to jump to an ambush or a rescue. After solo play, pick a chapter or a **hiding place** and choose **Watch in 3D** to see who walked past.

## Join a friend

On the same network, open the host’s address in a desktop browser. Enter the four-letter code, choose **Join** and pick a side. Mid-shift, take an available bot’s seat.

## Play solo or host

Install [Node.js](https://nodejs.org) 22 or newer and [Rust](https://rustup.rs) with rustup. Clone this repository or extract the ZIP from **Code → Download ZIP**. In the folder containing `package.json`, run

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm start
```

Open [localhost:8080](http://localhost:8080). Pick a side. Bots fill the other seats.

To host, use `npm run lan` in place of `npm start`. Choose **Host a game**, share the address and code from the lobby, then press **Start**. Set `PORT` to change the port. Play with people you trust. [Network play](docs/22.5-server.md) · [Information limits](docs/15-information-rules.md#known-leak)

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

## Licence

[MIT](LICENSE). Keep [third-party notices](THIRD-PARTY-NOTICES.txt) with any hosted build. The build copies them into `web/dist/` and Settings links to them.
