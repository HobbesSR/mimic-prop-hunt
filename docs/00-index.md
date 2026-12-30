# 00. Documentation index

Written for agents first. A fresh session should reach the one or two documents its task needs without loading the rest.

## How to drill down

1. Find your task below and open only what it names.
2. If that document is a guide, it lists its children. Open the one that fits.
3. Stop when you can do the task. A link is a route, not a reading list.

`npm run docs` prints this tree with the size of each document. `npm run docs -- 14.2` prints one document, and `npm run docs -- 22.2#snapshot-layout` prints one section.

## Start from the task

| Task | Read |
| --- | --- |
| Change a rule or a number | The child of [14](14-match-rules.md) that owns it, then [42.1](42.1-balance.md) |
| Change what a player can see or hear | [15](15-information-rules.md) |
| Change how it looks | [22.4](22.4-rendering.md) |
| Design a prop, sign, illustration or shot | [Art bible](22.4.8-art-direction.md) |
| Cut a story, find a bot shift or change the report | [22.3.2](22.3.2-the-report.md) |
| Edit models, joints, surfaces or the level plan in Blender | [22.4.2](22.4.2-assets.md) |
| Change menus, HUD, input or sound | [22.3](22.3-client.md) |
| Change the field guide, tutorial films or practice drills | [22.3.4](22.3.4-first-shift.md) |
| Change the mine, props, loot or lamps | [22.6](22.6-mine-and-light.md) |
| Change the bots | [22.7](22.7-bots.md) |
| Change multiplayer | [22.5](22.5-server.md) |
| Add an export, or a field to the snapshot | [22.2](22.2-core-boundary.md) |
| Add a dependency, or publish a build | [21.1](21.1-licences.md) |
| Choose what to build next | [13](13-features.md), then [17.3](17.3-playtests.md) |
| Start or resume autonomous design and playtesting | [32](32-autonomous-playtesting.md), then [42.3](42.3-experiments.md) |
| Look into a VR version | [17.4](17.4-vr.md) |
| Have the designer judge a look | [31.1.3](31.1.3-test-bed.md) |
| Decide which checks to run | [31](31-verification.md) |
| Take part in a foundation pass | [33.1](33.1-foundation-pass.md), then the ledger issue on Forgejo |
| Look up what an earlier foundation pass found | [42.4](42.4-foundation.md) |
| Write something down | [33](33-maintenance.md) |
| Start a branch, open a pull request or hand work over | [34](34-forgejo-workflow.md) |
| Review a pull request | [34.2](34.2-reviewing.md) |

## Numbering

Like the Dewey decimal system: the first digit is the area, the second a document, and each decimal a more specific child. `14.2` is a child of `14`. Numbers are names, so `14.10` follows `14.9`, and a number is never reused.

| Range | Area |
| --- | --- |
| 1x | Product: what the game is and must do |
| 2x | Engineering: how it is built |
| 3x | Process: how work is checked and recorded |
| 4x | Evidence: what was measured |

## Documents

| Document | Holds |
| --- | --- |
| [11](11-product-intent.md) | The idea, and the tensions every rule serves |
| [13](13-features.md) | What has been asked for, and whether it exists |
| [14](14-match-rules.md) | The rules, by topic (guide) |
| [15](15-information-rules.md) | What each side may know |
| [17](17-decisions.md) | The designer's own words, and open questions (guide) |
| [21](21-stack.md) | What it is built with, and why |
| [22](22-ownership.md) | Which code owns what (guide) |
| [31](31-verification.md) | Checks by changed area, and the tools |
| [32](32-autonomous-playtesting.md) | Autonomous design brief, experiment loop and checkpoints |
| [33](33-maintenance.md) | Where a fact belongs, and how to split a document |
| [34](34-forgejo-workflow.md) | Who works where, branches, pull requests and sharing the computer (guide) |
| [42](42-measurements.md) | Balance, performance and experiments (guide) |

`archive/` holds superseded documents. Never treat them as current.
