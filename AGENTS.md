# Mimic Hunt: instructions for agents

A reverse prop hunt in the browser: Rust compiled to WebAssembly, three.js, and a small Node server.

## Start here

1. Check `git status`, and leave changes you did not make alone. Before editing, be in your own worktree on your own branch ([34](docs/34-forgejo-workflow.md#who-works-where)).
2. Find your task in [docs/00-index.md](docs/00-index.md) and read only what it names. The documents are numbered and hierarchical so that you can load little. `npm run docs -- 14.2` prints one, and `npm run docs -- 22.2#snapshot-layout` prints one section.
3. Search the large source files for a name. Do not read them whole.

## Repository and autonomous work

- Follow [34](docs/34-forgejo-workflow.md). Use the `forgejo` remote and the Forgejo tools, on `corey/mimic-prop-hunt`. Only the owner merges, and only the owner pushes to GitHub.
- Commit your own work under your own agent account, on a `<prefix>/<topic>` branch from fresh `forgejo/main`. Never commit as the owner, and never pass `--no-verify`.
- For autonomous design and polish sessions, follow [32](docs/32-autonomous-playtesting.md) on a `<prefix>/playtest` branch. The user authorizes independent design decisions without human feedback for this work. Resume from Git and the [experiment journal](docs/42.3-experiments.md).

## Always true

- Clients never decide outcomes, and a miner's screen never reveals a disguise ([15](docs/15-information-rules.md)).
- A seed replays exactly ([22.1](docs/22.1-core.md#rules-of-conduct)).
- The Rust and JavaScript sides of the snapshot change together ([22.2](docs/22.2-core-boundary.md#changing-it)).
- Numbers worth tuning live in `core/src/tuning.rs`, and documents name them without repeating the value.
- When a rule changes, its document and the how-to-play text in `web/index.html` change with it.
- Before adding a dependency, or any art, sound or code from elsewhere, read [21.1](docs/21.1-licences.md).
- `mimic_hunt/` is the retired Garry's Mod version, and `docs/archive/` is history. Neither describes this game.

## Commands

| Command | Does |
| --- | --- |
| `npm start` | Build and play at http://localhost:8080, or on the port in your worktree's `.env.local` |
| `npm test` | Every suite in about three minutes, with the server tests last. Run it before calling a change done |
| `npm run docs` | The documentation tree, with sizes |

Quicker checks for each area are in [31](docs/31-verification.md#while-working).
