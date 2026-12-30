# 22. Ownership

A guide to which code owns what. Open the child for the part you are changing.

| Child | Owns | Code |
| --- | --- | --- |
| [22.1](22.1-core.md) | The simulation: its parts, its step, its rules of conduct | `core/src/sim.rs`, `core/src/sim/miner.rs`, `core/src/tuning.rs`, `core/src/work.rs`, `core/src/workshop.rs`, `core/src/gas.rs`, `core/src/chronicle.rs` |
| [22.2](22.2-core-boundary.md) | WASM exports and the snapshot | `core/src/lib.rs`, `core/src/snapshot.rs`, `core/src/harm.rs`, `core/src/testbed.rs`, `web/src/core.js` |
| [22.3](22.3-client.md) | Menus, sessions, input, HUD, sound | `web/src/` |
| [22.4](22.4-rendering.md) | Everything drawn in 3D | `web/src/gfx/` |
| [22.5](22.5-server.md) | Serving the game, rooms, network play | `server/` |
| [22.6](22.6-mine-and-light.md) | The mine, its contents, its light, paths through it | `core/src/map.rs`, `core/src/light.rs`, `core/src/mesh.rs`, `core/src/nav.rs` |
| [22.7](22.7-bots.md) | Bots | `core/src/bots.rs`, `core/src/bots/` |

## Boundaries

- The core knows nothing about drawing, sockets or time of day. It is told inputs and stepped.
- Only `web/src/core.js` calls the core's exports, in the browser and in Node.
- Clients never decide an outcome. They send inputs, and predict only their own walking.
- `mimic_hunt/` is the earlier Garry's Mod version. Nothing here depends on it.

## Conventions

Metres and seconds. x is east, z is south, y is up. Yaw 0 faces north (−z), and props face +z in their own space. A step is a sixtieth of a second.
