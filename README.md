# Mimic Hunt

The scanner says the toolbox is clear. Your partner takes a step back and raises the spray anyway.

**A reverse prop hunt in your browser.** The miners need what’s inside. A mimic can *be* the box. Play either side with bots or friends on a local network. Every shift digs a different mine.

[![Mimic Hunt. Miners dig for ore and collect a power cell. A mimic copies a toolbox and grabs the miner who opens it. A teammate sprays it off. Another toolbox rides the lift out with them.](media/mimic-hunt.gif)][film]

[Download The Last Pull · 34 seconds with sound, filmed on an earlier build · MP4, 40 MB][film]

[film]: https://github.com/HobbesSR/mimic-prop-hunt/raw/refs/heads/main/media/mimic-hunt.mp4

[Play solo or host](#play-solo-or-host) · [Join a friend](#join-a-friend) · [Watch a shift](#watch-a-shift) · [Work on the game](#work-on-the-game)

## One miner has to get out

[![Fill the sockets with blue cells and the cart with gold ore. Both unlock the call box. Steady the needle in green, then board the lift.](media/first-order.png)](media/first-order.png)

**Learn the way home first.** The lift is in the Shaft. Follow the yellow signs back or hold **Tab** for the map. The gauge counts **power cells** for the wall and **richium** for the cart. Fill both, call the cage and keep somebody alive long enough to ride it up.

| Find a cell | Cut richium |
| --- | --- |
| Take a blue cell from a lit cradle. That room goes dark. Switch on your lamp with **F**. The little boxes on the gauge mean some cells are still under lids. | Follow a seam sign. Hold **E** and guide the pick onto gold. Look down and tap **E** to take the ore. Draw spray and you’ll drop it. |

Go in pairs. One carries. One watches.

**First shift → Miners** takes you from your first lid to the ride out. Each scene waits for you. Choose **Try it** to take over. **Workshop** and **Mimics** show how to keep the mine alive or tear it apart.

## Inside the toolbox

[![A miner in the dark of the Refinery. The headlamp falls on the nearer of two red toolboxes that stand side by side.](media/twins.jpg)](media/twins.jpg)

**Which one do you open?** A scan costs fuel and takes at least as long as a practised search. You keep your eyes up. The hunter gets to lie.

| 1 · Inside the box | 2 · Outside the box |
| :---: | :---: |
| [![In the purple of its own sonar, the mimic faces two miners and steadies a needle in the green band.](media/bluff.jpg)](media/bluff.jpg) | [![A headlamp picks a red toolbox out of the dark. The miner’s scanner marks it clear.](media/clear.jpg)](media/clear.jpg) |
| The mimic steers into green with **A** or **D** and lets go. | Lindqvist holds **right mouse**. The scanner reads **Clear**. |
| **3 · The last pull** | **4 · The rescue** |
| [![The lock fills the screen. One leftward pull will slide the bolt open.](media/bolt.jpg)](media/bolt.jpg) | [![By headlamp, a second miner sprays the unfolded mimic and frees Lindqvist.](media/save.jpg)](media/save.jpg) |
| Hold **E** and slide the bolt. Lost sight of your partner? Let go. The bolt will wait. | The lid opens. Arms close around Lindqvist. Their partner drew spray with **R**. One **left click** breaks the grip. |

**As a miner**, face an approaching hunter to spoil its lunge. At the lock your eyes are down. Even a head-on attack can catch you. Out of spray? Tap **E** beside a pinned friend and pull with the swing.

**As a mimic**, tap **E** to copy a useful prop. Leave room for your legs. Shut an open lid with **F**. Press **Space** to fold, then listen. Wait for the last pull or spring at a turned back with **left click**. A second hunter can take the rescuer. Stop every rider to win.

## What changes on the next trip

- **Another drill?** Every ordinary case pays out. Tools and pipe collars come with fuel or, if the tin won’t fit, a flare to throw with **G**. A harness frees your hands.
- **Low on spray?** Hold **Tab**. Trace the pipe from the pump to the first red ring. Match its number to the door and the orange wheel. Shut the leak with free hands, then mend it with a wrench and kit. The Refinery still feeds the tank directly.
- **The hunter is still here.** A folded mimic grows a bud. Press **G** to plant it. Its gas eats machinery. Spray a root once per stage or point the rock drill at its foot and hold **E**. The bigger it grows, the longer you stand there.

In **How to play**, flip the picture, look up a mark in **Signs** or open **Full rules**. **Watch & practise** stops at each decision. Step back or press **H** for a tip. [Miner controls](docs/14.1-miners.md) · [Mimic tactics](docs/14.2-mimics.md) · [The way out](docs/14.4-lift-and-objectives.md)

## Watch a shift

In **Shift stories → Two clear scans**, pause as **Vance** checks the toolbox. Switch to **Hush**. See how the hunter fights to keep the trace flat. Now watch **Okafor**. There’s one burst left in that can.

Your own report has **Highlights** on the map. Jump to the ambushes and saves or follow the **Whole shift**. After solo play, pick a chapter or a **hiding place** and choose **Watch in 3D**. See who walked past.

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

[![An ore cart in Blender. Orange guides mark its joints. A wireframe unfolds into a creature wearing the cart.](media/ore-cart.jpg)](media/ore-cart.jpg)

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
