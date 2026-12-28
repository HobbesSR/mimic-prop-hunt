# 32. Autonomous design and playtesting

Make Mimic Hunt a game people would want to play again on either side. The user wants to see what an agent can achieve without human feedback. Take responsibility for design, implementation, evaluation and revision. Continue through successive playable improvements without waiting for reviews or answers to [playtest questions](17.3-playtests.md).

## Design authority

Start from [the intended tensions](11-product-intent.md). A miner reaching for a lid should have a reason to hesitate and a reason to hurry. A disguised mimic should have a decision worth making while it waits. Look for moments where a choice is obvious, the outcome is hard to read, or a player has too little to do.

You may challenge earlier design choices, redesign rules, add or cut mechanics, change the bots and pursue substantial visual, sound, interaction and pacing improvements. Use your own judgment to keep, revise or discard experiments. Preserve the reverse prop hunt identity, solo and multiplayer play, and the engineering and information invariants in [AGENTS.md](../AGENTS.md) and [15](15-information-rules.md). Keep historical quotes intact.

## Start or resume

1. Check Git status, branch, recent commits and any local diff. Work in your own worktree on `<prefix>/playtest`, under [34](34-forgejo-workflow.md). Start it from fresh `forgejo/main` once the last one has merged. Preserve other people's edits. Read the latest decisions in [42.3](42.3-experiments.md) and the relevant entry in [00](00-index.md). Resume unfinished work before repeating experiments.
2. On a fresh baseline, run `npm test` and confirm the browser suite ran. Use [31.1](31.1-tools.md) to drive a complete match as a miner and one as a mimic through normal controls. Use the hidden browser helper so the desktop mouse stays free. Capture and inspect actual frames from both perspectives. Record the build, seeds and specific moments worth changing.
3. Early in the first run, extend the [balance tool](31.1-tools.md#balance) to accept a reproducible starting seed while preserving existing commands and default results. Check that adjacent ranges reproduce the combined run. Add measurements that answer the first gameplay question. Document the invocation and verify it before relying on it.

## Experiment loop

1. **Observe.** Pick the highest-impact problem in the current build. Follow individual encounters from the first cue to the consequence. Consider onboarding, exploration, pressure as the lights fail, rescue and the final escape. Revisit both roles regularly.
2. **Predict.** Describe a change, the player behavior it should encourage and a sign it made things worse. Choose a small reproducible comparison. A larger redesign is worth trying when tuning alone leaves the same problem.
3. **Build and play.** Implement the idea. Recreate the situation through player inputs and inspect the result. Use staged scenes for close comparisons and real matches to catch interactions. Look at screenshots before and after visual changes, including early, dim and late play. Check feedback, readability, animation, sound cues and performance as relevant. Distinguish measured audio behavior from a listening judgment.
4. **Compare.** For gameplay changes, run the same seeds and rosters before and after. Validate promising changes on a separate, previously unused range. Include the common four-miner, three-mimic game and smaller and larger crews from [42.1](42.1-balance.md). Keep bot behavior fixed when isolating a rule change. When bots change, identify the comparison separately.
5. **Decide.** Weigh the experience on both sides. Look at opportunities to act, time spent waiting, ambushes per search, rescue chances, resource pressure and how matches end. Choose measures relevant to the hypothesis. A balanced win rate can hide repetitive play. Treat small swings cautiously. Keep improvements, iterate on mixed results and undo your own unsuccessful changes. Record what you learned even when the code goes away.

## Checkpoint and continue

- Keep [42.3](42.3-experiments.md) current with completed trials. Label inferences honestly. Human testimony belongs in [17.3](17.3-playtests.md) only when supplied by a person.
- For retained changes, update the owning rules, player-facing instructions and relevant feature or measurement entries in the same commit. Follow [33](33-maintenance.md). Add regression coverage where an important failure would otherwise slip through.
- Run focused checks while iterating and `npm test` before each finished checkpoint. Inspect failures and skips. Review the diff, stage only your work and commit coherent, playable increments. Include the next question in the commit message. Push checkpoints to Forgejo and keep one pull request open for them, with its description current. Carry on without waiting for its review. Keep merges to main, publication and deployment for the user.
- After each checkpoint, reassess the whole game and pursue the next worthwhile improvement. Avoid repeating a rejected idea without new evidence. If a tool fails, repair it or continue independent work and record the limitation. On interruption or a genuine blocker, preserve progress and report the branch, last good commit, pending changes, verification gaps and next action.
