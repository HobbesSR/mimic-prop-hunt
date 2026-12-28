// The front page shows one bluff from both sides. Its command has to go on working as the game changes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { DISGUISED, HELD, decode, loadCore } from '../web/src/core.js';
import { stage, toolbox } from '../tools/last-pull.mjs';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));

test('the toolbox scene plays through in more than one mine, and its miner is not shown the trap', () => {
  const first = stage(core), second = stage(core, { seed: first.seed + 1 });
  for (const { seed, actors, cradle, lit, script, marks, camera } of [first, second, toolbox(core)]) {
    assert.ok(marks.pulse < marks.bluff && marks.bluff < marks.clear && marks.clear < marks.bolt && marks.bolt < marks.save, `${JSON.stringify(marks)} in mine ${seed}`);
    assert.ok(camera, `mine ${seed} has somewhere to stand for the wide shot`);
    // The page plays the script again from the same start, so it has to lead to the same end.
    const game = core.newGame(seed, 4, 3), hunter = actors.at(-1).slot, miner = 3;
    for (let i = 0; i < 7; i++) game.join(i < 4 ? 0 : 1);
    if (cradle >= 0) game.cell(cradle, lit);
    game.pose({ actors, power: [] });
    const seen = () => decode(game.snapshot(miner)), body = (s) => s.actors.find((a) => a.slot === miner);
    for (let t = 0; t < marks.save; t++) {
      for (const [slot, buttons, mx, mz, yaw, pitch] of script[t]) game.input(slot, { seq: t + 1, buttons, mx, mz, yaw, pitch });
      game.step();
      if (t < 5 || t > marks.bolt || t % 7) continue;
      const s = seen();
      assert.ok(!s.actors.some((a) => a.slot === hunter), `mine ${seed} gives the hunter away at tick ${t}`);
      assert.ok(s.disguised.some((p) => p.handle === DISGUISED + hunter));
    }
    assert.equal(body(seen()).held, HELD.no);
    game.free();
  }
});
