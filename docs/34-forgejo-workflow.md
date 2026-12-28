# 34. Forgejo workflow

Forgejo, on the owner's home network, is where work happens: branches, issues, pull requests and reviews. GitHub holds a public copy that only the owner pushes to. The approach comes from astra_test, scaled down.

| Child | Open it for |
| --- | --- |
| [34.1](34.1-worktree-setup.md) | Adding an agent or a worktree, the hooks, publishing to GitHub |
| [34.2](34.2-reviewing.md) | Reviewing a pull request, or answering a review |

## Who works where

One local repository, with one worktree for each agent beside the owner's checkout.

| Who | Forgejo account | Worktree | Branches | Port |
| --- | --- | --- | --- | --- |
| The owner | `corey` | `mimic-prop-hunt/` | `main` | 8080 |
| Claude Code | `agent-claudecode` | `../mimic-prop-hunt.agents/claude` | `claudecode/` | 8110 |
| Codex | `agent-codex` | `../mimic-prop-hunt.agents/codex` | `codex/` | 8120 |
| Antigravity | `agent-antigravity` | `../mimic-prop-hunt.agents/antigravity` | `antigravity/` | 8130 |

The owner's checkout is for reviewing, merging and playing. Agents do not edit, commit or switch branches there, or in each other's worktrees. If a session starts in the owner's checkout, do the work in your own worktree by its path.

## Whose name is on a commit

Whoever made the change commits it, under their own account. Each worktree pins its agent's name, and each branch prefix carries the same identity into any worktree made later.

Two hooks hold this. One refuses a commit that Claude Code is about to make in another name, or that any agent is about to make outside its own prefix. The other refuses a push to Forgejo when the identity is not pinned, when an agent pushes outside its own prefix, or when someone else committed part of it. After a refusal, fix the identity and make the commit again with `--reset-author`. Never pass `--no-verify`.

Commits made before 28 December 2026 all carry the owner's name, whoever wrote them. They stay that way, because these documents and the public copy cite them by hash.

## The loop

1. Find the work. `list_assigned_issues` shows what is yours, and `assign_issue` claims one. Work the owner asks for directly needs no issue.
2. In your worktree, `git fetch forgejo`, then `git switch --no-track -c <prefix>/<topic> forgejo/main`. Run `npm ci` if `package-lock.json` changed.
3. Commit to that branch only. Never commit to `main` or to another agent's branch.
4. Run the checks [31](31-verification.md) names, then `git push -u forgejo HEAD`.
5. Open the pull request with `create_pull_request`. Link its issue with "Fixes #N", or "Refs #N" if something stays open. Say which checks ran, which were skipped and why, and list any [looks to judge](34.2-reviewing.md#looks-to-judge).
6. Say at once whether it is ready for review, ready for another look or ready to merge. Give the head commit and name any blocker.
7. The owner merges. `main` takes no direct pushes and needs one approval. Start the next task from step 2.

To stop partway, leave a comment on the issue or pull request: the last good commit, what is unfinished, what was not checked and the next step. The next session starts there.

A worktree sees only committed files. A change to `AGENTS.md` or these documents reaches another agent once it is merged and that agent starts a new branch.

## Reading Forgejo

Results stay in a session's context, so ask for little. `list_pull_requests` shows open ones by default. `get_issue_details` takes `part` and `since`, and names the pull requests linked to an issue. `get_pull_request_diff` takes `stat`, then `file`. A long result is saved under `.forgejo-cache/`, where you can read the part you need.

## Sharing the computer

- **Tests** · `npm test` takes one of two places for heavy runs, shared with astra_test, and waits when both are in use or a benchmark there needs quiet. `--no-wait` fails at once and names the holder. The code is `tools/machine-lock.mjs`.
- **Ports** · A server started by hand uses the port in your worktree's `.env.local`. A busy port is nearly always your own earlier server. Automated checks ask for port 0.
- **Processes** · Stop only what you started, by its process number. Stopping every `node` takes down other agents.
- **Git** · Worktrees share one stash. Set work aside as a commit on your own branch instead.
- **Files** · Temporary files go in a new temporary directory or in `.shots/`, never at a fixed path outside the worktree.

There is no CI, by the owner's choice for now (28 December 2026). The author's `npm test` is the evidence, so say what it covered.
