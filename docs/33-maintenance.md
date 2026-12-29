# 33. Maintaining these documents

The aim: a session with no memory of this project loads an index and one or two small documents, then does its task well. Every rule here serves that. The approach comes from astra_test, scaled down.

## Where a fact belongs

State each fact once. If another document owns it, link to that.

| The fact is | It goes in |
| --- | --- |
| A rule of play | The child of [14](14-match-rules.md) that owns the topic |
| A number a playtest might move | `core/src/tuning.rs`. Documents name the constant and never its value |
| Who may know what | [15](15-information-rules.md) |
| A feature, or a change in its status | [13](13-features.md) |
| Something the designer said that settles a question | A child of [17](17-decisions.md), word for word with its date, then the rule it settles |
| How a part of the code works, or a trap in it | The child of [22](22-ownership.md) for that part |
| Something only one function needs to know | A comment beside it, not here |
| A dependency | [21.1](21.1-licences.md) |
| A measurement | A child of [42](42-measurements.md), with its workload, machine and limits |
| A completed experiment, including a rejected idea | [42.3](42.3-experiments.md), with the evidence and decision |
| Work in progress | Nowhere here. Commit messages, and [issues and pull requests](34-forgejo-workflow.md), hold it |

When a rule changes, change its document in the same commit.

## Writing for a fresh reader

- Open with what the document owns, so a reader who took a wrong turn can leave at once.
- Give anything worth linking its own heading.
- Say why, where the reason is not obvious. A rule without its reason gets undone.
- Point into code by a name to search for, not by line number.
- Status words mean what they say. "Not built" is a fact, not an apology.

## Entry points

The root README serves players, hosts and contributors. Show the current game, how to start a shift, how to invite friends and where to find the next design question. Give contributors the architecture, build and verification paths. Link to the detailed guides. Keep captures outside the playable build and replace them when the game they show changes substantially.

For a [foundation pass](42.4-foundation.md), name the stable revision, freeze the rules, and use one ledger for scope, decisions, evidence and open findings. Cover code health, ownership, documentation and provenance, performance, entry points and verification. Record the cost of a proposed change and what evidence would justify it. Take gameplay experiments back to [32](32-autonomous-playtesting.md).

## Splitting

A document over 8,000 characters fails the check. Split sooner if a task keeps loading parts it does not need.

1. Give the new child the next unused decimal under its parent. Numbers are never reused or reordered.
2. Name it `<number>-<topic>.md` in `docs/`, with the number in its first heading, and link back to the parent.
3. List it in the parent with when to open it. Leave the parent as a guide.
4. Do not split by size alone. A child should answer a question on its own.

A new top-level document also goes in [00](00-index.md), and in its task table if a task leads there.

## The archive

Superseded documents move to `docs/archive/<date>-<topic>/` with their wording unchanged and a `README.md` saying what replaced them. Current documents do not cite the archive as a source.

Notes and scripts worth keeping from a worktree go there too, before the worktree is removed. `.shots/` is ignored by Git, so anything left in it is lost. List the archive in [42.3](42.3-experiments.md#scratch-work), to show where the work came from and not as a source.

## What is checked

`node tools/docs.mjs --check` runs in `npm test`. It checks links and headings, numbering, that parents and children link to each other, and size. It also checks that every file, function and constant named in code style still exists.
