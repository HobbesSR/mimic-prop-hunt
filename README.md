# Mimic Hunt

The scanner says the toolbox is **Clear**. Your partner steps back and raises the spray anyway.

**A reverse prop hunt in your browser.** The miners need what’s inside. A mimic can *be* the box. Play either side with bots or friends on a local network. Every shift digs a different mine.

[![A mimic copies a toolbox and catches a miner. A teammate sprays it off. They fill the cart and the sockets, call the lift and ride up with an extra toolbox.](media/mimic-hunt.gif)][film]

[Download The Last Pull · 34 seconds with sound, filmed on an earlier build · MP4, 40 MB][film]

[film]: https://github.com/HobbesSR/mimic-prop-hunt/raw/refs/heads/main/media/mimic-hunt.mp4

Mimic Hunt is a multiplayer team game that pits miners against shape-changing mimics at the bottom of an asteroid mine filled with rare and valuable richium. The crew’s corporate overlords expect their full quota of ore, and nobody may call the lift until it is met. To make matters worse, the lift’s energy cells are depleted, and the crew must scavenge more from the mine’s facilities and containers. Those same cells keep the lights on, so pulling one from its cradle leaves part of the mine in the dark.

Richium is not all that has been unearthed. Alien creatures occupy the mine, and they can morph into other objects, including the very containers that hold the tools and cells the miners need. In the light they are slow, and a watchful miner can hold one off. In the dark they are swift and far more dangerous. A careless miner may end up in a mimic’s clutches, with only moments for a crewmate to come to the rescue.

While disguised, mimics plant spores that grow over time and fill the area with a caustic fog, breaking equipment and eating away at the power grid. Miners must balance repairing, mining and searching, all while avoiding being eaten.

The miners aren’t completely defenseless. A gas pumped up from the deep happens to repel mimics. Loaded into a dust sprayer, it disorients them, drives them off, frees a captured friend and clears spores. But the pump starts out broken, and one burst pipe dries up everything beyond it. Keep the gas flowing, or the mine falls into disrepair and, eventually, darkness.

[Play solo or host](#play-solo-or-host) · [Join a friend](#join-a-friend) · [Watch a shift](#watch-a-shift) · [Work on the game](#work-on-the-game)

## One miner has to get out

[![Seat blue cells and load gold ore. Steady the call box needle in green, then board the lift.](media/first-order.png)](media/first-order.png)

Your first visit to **How to play** or **Tutorials** opens **The shift**. Play a picture or turn the page.

Learn the way home first. Yellow signs lead back to the **Shaft**. Hold **Tab** for the map. Fill both gauges to call the lift. The klaxon brings company. Save a burst for the gate.

| Power cells → sockets | Richium → cart |
| --- | --- |
| ![A blue cell lights a cradle on the wall.](web/assets/guide-cell.webp) | ![A seam of gold crystals in the rock.](web/assets/guide-ore.webp) |
| Hold **E** and slide the cell out. The region goes dark. **F** lights your lamp. Boxes on the gauge? Search lids with **amber catches** for more cells. | Hold **E** and guide the pick over each crystal. Look down and tap **E** to take the ore. |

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

**As a mimic**, tap **E** to copy a prop. Shut its lid with **F**. Press **Space** to fold, then listen. Wait for the last pull or spring at a turned back with **left click**. A second hunter can take the rescuer. Stop every rider to win. Stow away with a free miner and the crew still wins.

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

To host, use `npm run lan` in place of `npm start`. Choose **Host a game**, share the address and code from the lobby, then press **Start**. Set `PORT` to change the port. Play with people you trust. [Network play](docs/22.5-server.md) · [Information limits](docs/15.1-private-matches.md)

## Work on the game

The mine, the suits and the creatures are Blender files, and the rules are Rust. [Edit the mine or the code](CONTRIBUTING.md)

## Licence

[MIT](LICENSE). Keep [third-party notices](THIRD-PARTY-NOTICES.txt) with any hosted build. The build copies them into `web/dist/` and Settings links to them.
