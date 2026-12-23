# Mimic Hunt

Reverse prop hunt in the browser. Miners need power cores and richium to call the lift, and the mine's furniture has teeth. The lights are the clock: as they fail, the mimics get faster, bolder and harder to see.

Play alone with bots on either side, or host a game for friends.

## Run it

You need [Node](https://nodejs.org) 22 or newer and [Rust](https://rustup.rs) with the WASM target:

```
rustup target add wasm32-unknown-unknown
npm install
npm start
```

Then open http://localhost:8080. Use headphones.

| Command | What it does |
| --- | --- |
| `npm start` | Build and serve on this computer only |
| `npm run lan` | The same, open to your network. The lobby shows the address to share |
| `npm run dev` | Rebuild as files change |
| `npm test` | Every test: rules, WASM layout, server, and real play in Chrome or Edge |
| `npm run balance -- 200 4 3` | 200 bot matches of 4 miners against 3 mimics, with win rates |
| `npm run shots -- held echo` | Screenshots of set scenes into `.shots/` |

Set `PORT` to use another port.

## How it fits together

- `core/` is the whole game in Rust: the mine, the light, the rules and the bots. It compiles to one WASM module that the browser runs in solo play and the Node server runs in multiplayer.
- `art/` holds the [editable Blender models and level plan](docs/22.4.2-assets.md). The game ships their exports.
- `web/` draws the mine with three.js and custom shaders. Web Audio synthesises the sounds in the browser.
- `server/` serves the page and runs multiplayer rooms.

The documentation is numbered and hierarchical, so that you can read only the part you need. Start at [docs/00-index.md](docs/00-index.md), or run `npm run docs`. Coding agents start at [AGENTS.md](AGENTS.md).

The earlier Garry's Mod version is still in `mimic_hunt/`, with its own README. Nothing here depends on it.

## Licence

[MIT](LICENSE). The built game also contains three.js and parts of Rust's standard library, whose notices are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). If you host the game, that file goes with it: the build puts a copy in `web/dist`, and the Settings screen links to it.

Garry's Mod belongs to its owners, and this project is not affiliated with them.
