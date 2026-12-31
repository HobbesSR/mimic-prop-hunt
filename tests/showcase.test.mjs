// The front page shows one bluff from both sides. Its command has to go on working as the game changes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { DISGUISED, HELD, decode, loadCore } from '../web/src/core.js';
import { sweepLabel } from '../web/src/workshop.js';
import { stage, toolbox } from '../tools/last-pull.mjs';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));

test('the toolbox scene plays through in more than one mine, and its miner is not shown the trap', () => {
  const first = stage(core), second = stage(core, { seed: first.seed + 1 });
  const hero = toolbox(core);
  assert.ok(hero.marks.sweep < hero.marks.pulse);
  for (const { seed, actors, cradle, lit, script, marks, camera } of [first, second, hero]) {
    assert.ok(marks.pulse < marks.bluff && marks.bluff < marks.clear && marks.clear < marks.bolt && marks.bolt < marks.save, `${JSON.stringify(marks)} in mine ${seed}`);
    assert.ok(camera, `mine ${seed} has somewhere to stand for the wide shot`);
    // The page plays the script again from the same start, so it has to lead to the same end.
    const game = core.newGame(seed, 4, 3), hunter = actors.at(-1).slot, miner = 3, rescuer = 0;
    for (let i = 0; i < 7; i++) game.join(i < 4 ? 0 : 1);
    if (cradle >= 0) game.cell(cradle, lit);
    game.pose({ actors, power: [] });
    const copy = DISGUISED + hunter;
    let seen = 0, caught = false, saved = false;
    for (let t = 0; t < marks.save; t++) {
      for (const [slot, buttons, mx, mz, yaw, pitch] of script[t]) game.input(slot, { seq: t + 1, buttons, mx, mz, yaw, pitch });
      game.step();
      const tick = t + 1, s = decode(game.snapshot(miner, seen));
      const body = s.actors.find((a) => a.slot === miner);
      seen = s.eventSeq;
      if (tick <= marks.bolt) {
        assert.ok(!s.actors.some((a) => a.slot === hunter), `mine ${seed} gives the hunter away at tick ${tick}`);
        assert.ok(s.disguised.some((p) => p.handle === copy), `the toolbox is there at tick ${tick}`);
      }
      if (tick === marks.sweep) {
        assert.equal(s.me.sweep.tick, tick);
        assert.equal(sweepLabel(s.me.sweep, body.yaw), 'Gear tag · Ahead');
        assert.equal(decode(game.snapshot(hunter)).me.lure.tick, tick);
      }
      if (tick === marks.bluff) {
        const { me } = decode(game.snapshot(hunter));
        assert.ok(me.scanned && Math.abs(me.needle) < 1);
      }
      if (tick === marks.clear) assert.ok(s.cleared.some((p) => p.handle === copy));
      if (tick === marks.bolt) {
        assert.equal(s.me.work?.id, copy);
        assert.equal(s.me.work.stop, s.me.work.track.length - 2);
      }
      if (body.held === HELD.grappled) caught = true;
      if (caught && s.events.some((e) => e.what === 'freed' && e.a === miner && e.b === rescuer)) saved = true;
      if (tick === marks.save) assert.equal(body.held, HELD.no);
    }
    assert.ok(saved, `the friend freed the trapped miner in mine ${seed}`);
    game.free();
  }
});
