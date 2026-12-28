# 21. Stack

| Child | Open it for |
| --- | --- |
| [21.1](21.1-licences.md) | What we owe the software we use, and adding a dependency |

## What it is built with

| Part | Choice | Why |
| --- | --- | --- |
| Simulation | Rust, compiled to one WASM module, with no crates | One set of rules for solo play, the server and the tests |
| Boundary | Plain exported functions over flat floats, no wasm-bindgen | No generated glue. The same module loads in the browser and in Node |
| Drawing | three.js with hand-written GLSL 3 shaders | It handles WebGL state. The look is ours |
| [Art](22.4.2-assets.md) | Blender for editing. GLB and SVG for the browser | Play, tests and hosting use the committed exports |
| Sound | Web Audio, synthesised and [recorded](21.1-licences.md) | The recordings are our own, and the game still plays if one fails to load |
| Server | Node and `ws` | It runs the same WASM |
| Bundler | `esbuild` | Fast, and nothing to configure |
| Browser tests | `playwright-core` driving an installed Chrome or Edge | No browser download |

The structure (one Rust core shared by browser and server) is borrowed from a sibling project, astra_test. The code copied from it is the documentation tool, the push hook and the wait before a test run. `tools/docs.mjs`, `tools/git-hooks/pre-push.mjs` and `tools/machine-lock.mjs` each say so.

## Versions

`package.json` needs Node 22 or newer. Rust needs edition 2024 and the `wasm32-unknown-unknown` target. `package-lock.json` and `core/Cargo.lock` are committed.
