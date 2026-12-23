// The ride down, alone and with company.
import assert from 'node:assert/strict';
import { browser, me } from './page.mjs';

const { test, ready } = await browser({ ride: 1.6 });

test('the ride down can be skipped alone, and the first thing pressed in it is forgotten', async () => {
  const page = await ready('&seed=7');
  await page.click('[data-play=miner]');
  await page.waitForSelector('body.staged #stage-title.on');
  assert.equal(await page.isVisible('#hud'), false);
  assert.match(await page.textContent('#stage-title b'), /\w+/);
  // The view is staged, so ask the match itself where the player is.
  const start = await page.evaluate(() => { const s = mh.game.session.now, a = s.actors.find((o) => o.slot === s.slot); return { x: a.x, z: a.z, time: s.time }; });
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(500);
  assert.equal((await me(page)).time, start.time, 'the match waits');
  await page.keyboard.press('Space');
  await page.waitForSelector('body:not(.staged)');
  await page.waitForFunction(() => mh.game.view.snap.time > 0.3);
  assert.equal(await page.isVisible('#hud'), true);
  const now = await me(page);
  assert.ok(Math.hypot(now.x - start.x, now.z - start.z) < 0.05 && now.me.job === 0, 'the draw pressed on the way down did nothing');
  await page.close();
});

test('two players come down together and are in step when the gate opens', async () => {
  const [a, b] = await Promise.all([ready(''), ready('')]);
  await a.click('[data-host]');
  await a.waitForSelector('#lobby:not([hidden])');
  await b.fill('#code', await a.textContent('#lobby-code'));
  await b.click('#join button');
  await b.waitForSelector('#lobby:not([hidden])');
  await a.click('#begin');
  await Promise.all([a, b].map((page) => page.waitForSelector('body.staged')));
  assert.equal(await a.isVisible('#stage-skip'), false, 'nobody can leave the others in the lift');
  await Promise.all([a, b].map((page) => page.waitForFunction(() => mh.game.mode === 'net' && !mh.game.stage && mh.game.view?.snap.time > 0.4, null, { timeout: 9000 })));
  // A clock still set to the wait would play everything back late.
  const late = await a.evaluate(() => performance.now() / 1000 - mh.game.session.offset - mh.game.session.now.time);
  assert.ok(late < 0.3, `${late} s behind the newest snapshot`);
  const start = await me(a);
  await a.keyboard.down('KeyW');
  await a.waitForFunction(([x, z]) => { const v = mh.game.view, p = v.actors.get(v.snap.slot); return Math.hypot(p.x - x, p.z - z) > 1; }, [start.x, start.z], { timeout: 5000 });
  await a.keyboard.up('KeyW');
  await Promise.all([a.close(), b.close()]);
});
