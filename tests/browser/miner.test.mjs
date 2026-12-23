// Real key presses from a miner's side.
import assert from 'node:assert/strict';
import { TOOL } from '../../web/src/core.js';
import { browser, me } from './page.mjs';

const { test, ready } = await browser();

test('a miner can walk, look, search, draw and spray', async () => {
  const page = await ready('&seed=21');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view);
  const from = await me(page);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(([x, z]) => { const v = mh.game.view, a = v.actors.get(v.snap.slot); return Math.hypot(a.x - x, a.z - z) > 1.5; }, [from.x, from.z], { timeout: 8000 });
  await page.keyboard.up('KeyW');

  // Walk to the nearest closed container in view and open it, steering with the mouse's angles.
  await page.evaluate(() => {
    const lids = [0, 2, 3, 4, 12], { game, input } = mh, { props } = game.session.game.scenery();
    const spot = (a) => props.map((p, i) => ({ ...p, i })).filter((p) => lids.includes(p.kind) && !game.view.snap.used[p.i] && game.session.game.reach(a.x, a.z, p.x, p.z) > 0.93)
      .sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
    let target = null;
    const steer = () => {
      const a = game.view.actors.get(game.view.snap.slot);
      target ??= spot(a);
      if (target) { const d = Math.hypot(target.x - a.x, target.z - a.z); input.yaw = Math.atan2(a.x - target.x, a.z - target.z); input.pitch = -Math.atan2(1.1, d); }
      mh.target = target;
      requestAnimationFrame(steer);
    };
    steer();
  });
  await page.waitForFunction(() => mh.target, null, { timeout: 3000 });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => mh.game.view.snap.me.focus === 1 && mh.game.view.snap.me.focusId === mh.target.i, null, { timeout: 12000 });
  await page.keyboard.up('KeyW');
  assert.match(await page.textContent('#prompt span'), /^Search the/);
  await page.keyboard.down('KeyE');
  await page.waitForSelector('#work canvas', { state: 'visible' });
  const latch = (await me(page)).me.work;
  assert.equal(latch.id, await page.evaluate(() => mh.target.i));
  for (let stop = 1; stop < latch.track.length; stop++) {
    const start = latch.track[stop - 1], end = latch.track[stop];
    const key = end.x !== start.x ? (end.x > start.x ? 'ArrowRight' : 'ArrowLeft') : (end.z > start.z ? 'ArrowUp' : 'ArrowDown');
    await page.keyboard.down(key);
    await page.waitForFunction((n) => {
      const s = mh.game.view.snap;
      return s.me.work?.stop === n || s.used[mh.target.i];
    }, stop, { timeout: 6000 });
    await page.keyboard.up(key);
  }
  await page.waitForFunction(() => mh.game.view.snap.used[mh.target.i] === 1, null, { timeout: 6000 });
  await page.keyboard.up('KeyE');
  await page.waitForSelector('#work canvas', { state: 'hidden' });

  const before = await me(page);
  assert.equal(before.tool, TOOL.hands);
  await page.mouse.move(480, 270);
  await page.mouse.down();
  await page.waitForFunction((t) => mh.game.view.snap.time > t + 0.15, before.time);
  assert.equal((await me(page)).me.charges, before.me.charges);
  await page.keyboard.press('KeyR');
  await page.waitForFunction((n) => mh.game.view.snap.me.charges < n, before.me.charges, { timeout: 5000 });
  assert.equal((await me(page)).tool, TOOL.spray);
  await page.mouse.up();
  await page.keyboard.press('KeyF');
  await page.waitForFunction((on) => mh.game.view.snap.me.lamp !== on, before.me.lamp, { timeout: 5000 });
  await page.keyboard.down('Tab');
  await page.waitForSelector('#map.on');
  await page.keyboard.up('Tab');
  await page.close();
});
