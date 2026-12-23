# Mimic Hunt

The lift needs a power cell from every region of the mine, and each one takes the lights with it. You’ve found a closed cart, your partner is watching the tunnel, and the scan came back clear. **Do you reach in?**

[![An ore cart unfolds into a living mimic beside a power cell and settles back onto its wheels.](media/mimic-hunt.gif)](media/mimic-hunt.mp4)

[Watch the 25-second trailer with sound](media/mimic-hunt.mp4) · [How to play](docs/14-match-rules.md) · [Latest playtest](docs/42.3-experiments.md)

Mimic Hunt is a reverse prop hunt for the browser. Play either side solo with bots or bring friends. Passages change each shift. The lights dim as time runs out.

## Start a shift

Install [Node.js](https://nodejs.org) 22 or newer and [Rust](https://rustup.rs) with rustup. From the repository root, run

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm start
```

Open [localhost:8080](http://localhost:8080) in a desktop browser. Use a keyboard and mouse. Headphones help you hear which way the footsteps went.

- **Miner** · Hold E to work a lock, steer the pick or operate a station. Press R afterwards to draw your spray. A jet can pull a partner out of a mimic’s jaws. Move while the green bar lasts.
- **Mimic** · Face a prop and tap E to copy it. Press Space in the shade to settle. Listen. Let a miner reach in and only a teammate can save them. If they turn away, left click to lunge.

For a game with friends on the same network, run `npm run lan` in place of `npm start`. Choose **Host a game**. Share the lobby address and four-letter code. Friends enter the code and choose **Join**. Bots fill the open seats. The host starts the round. Set `PORT` to change the port. Play with people you trust. [Network play](docs/22.5-server.md) · [Information limits](docs/15-information-rules.md#known-leak)

## Work on the game

The Rust simulation in `core/` owns the mine, light, rules and bots. The same WebAssembly module runs in the browser for solo play and on the Node server in `server/` for multiplayer. The client in `web/` uses three.js, custom shaders and Web Audio. The playable build loads the exported models. The editable Blender sources and level plan live in `art/`. [Art workflow](docs/22.4.2-assets.md)

| Command | Result |
| --- | --- |
| `npm run dev` | Serve locally and rebuild on edits |
| `npm run build` | Build the browser files in `web/dist/` |
| `npm test` | Run the suites, including real play in Chrome or Edge when installed |
| `npm run balance -- 200 4 3 --hive` | Play 200 headless matches and follow ambushes through to rescues or meals |
| `npm run shots -- held echo` | Inspect both sides of a hunt in `.shots/` |

Find the next design question in the [experiment journal](docs/42.3-experiments.md). Use `npm run docs` to see the tree. [Documentation index](docs/00-index.md) · [Verification](docs/31-verification.md) · [Playtest tools](docs/31.1-tools.md) · [Agent instructions](AGENTS.md)

## Licence

[MIT](LICENSE). The game ships three.js and parts of Rust’s standard library. Keep [their notices](THIRD-PARTY-NOTICES.txt) with any hosted build. The build copies them into `web/dist/` and Settings links to them.

The earlier Garry’s Mod version lives in `mimic_hunt/` with its own README. Garry’s Mod belongs to its owners. This is an independent project.
