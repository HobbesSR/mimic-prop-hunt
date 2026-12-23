// A whole match on one side, sped up until seven minutes take a few seconds.
import assert from 'node:assert/strict';
import { browser } from './page.mjs';

export async function wholeMatch(team) {
  const { test, ready } = await browser();

  test(`a whole match as a ${team} plays through to the results`, async () => {
    const page = await ready('&seed=33');
    await page.click(`[data-play=${team}]`);
    await page.waitForFunction((t) => mh.game.mode === 'solo' && mh.game.team === t && mh.game.view, team);
    // Six steps to a drawn frame, so that seven minutes take a few seconds.
    const end = await page.evaluate(async () => {
      const { game, input } = mh;
      for (let i = 0; i < 9000 && document.querySelector('#over').hidden; i++) {
        const me = game.view.actors.get(game.view.snap.slot);
        // Wander, press things, and take another body when eaten.
        input.active = true; input.keys = new Set(['KeyW']); input.yaw += Math.sin(i * 0.013) * 0.05;
        if (i % 40 === 0) input.taps = [4, 8, 16, 32, 64, 256, 512, 128][(i / 40) % 8];
        if (!me.alive && !game.view.snap.outcome) input.onKey(i % 2 ? 'Digit1' : 'Digit2', true);
        mh.tick(0.1);
        if (i % 100 === 0) await new Promise((r) => setTimeout(r));
      }
      return { outcome: game.view.snap.outcome, title: document.querySelector('#over-title').textContent, rows: document.querySelectorAll('#over-table tr').length };
    });
    assert.ok(end.outcome > 0 && end.title && end.rows >= 9, JSON.stringify(end));
    await page.click('#swap');
    await page.waitForFunction((t) => mh.game.team !== t && mh.game.view && document.querySelector('#menu').hidden, team);
    await page.close();
  });
}
