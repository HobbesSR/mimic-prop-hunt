// The ride down, alone and with company.
import assert from 'node:assert/strict';
import { BTN, DESCENT_STEPS, JOB } from '../../web/src/core.js';
import { browser, me } from './page.mjs';

// The server's clock runs while both tabs build the mine under load.
const { test, ready } = await browser({ ride: 4 });

test('the ride down can be skipped alone, and the first thing pressed in it is forgotten', async () => {
  const page = await ready('&seed=7');
  await page.click('[data-play=miner]');
  await page.waitForSelector('body.staged #stage-title.on');
  assert.equal(await page.isVisible('#hud'), false);
  assert.match(await page.textContent('#stage-title b'), /\w+/);
  // The view is staged, so ask the match itself where the player is.
  const start = await page.evaluate(() => {
    const s = mh.game.session.now, a = s.actors.find((o) => o.slot === s.slot);
    return { x: a.x, z: a.z, time: s.time, tick: s.tick };
  });
  assert.equal(start.tick, DESCENT_STEPS, 'the hive got its whole descent before the skip');
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(500);
  assert.equal((await me(page)).time, start.time, 'the match waits');
  await page.keyboard.press('Space');
  await page.waitForSelector('body:not(.staged)');
  await page.waitForFunction(t => mh.game.view.snap.time > t + 0.3, start.time);
  assert.equal(await page.isVisible('#hud'), true);
  const now = await me(page);
  assert.ok(Math.hypot(now.x - start.x, now.z - start.z) < 0.05, 'the miner starts where the match put them');
  assert.equal(now.me.job, JOB.none);
  // The miner already has spray drawn. Check what reached the match, even on the first step.
  const sentDraw = draw => mh.game.session.inputLog.inputs.some(i => i.buttons & draw);
  assert.equal(await page.evaluate(sentDraw, BTN.draw), false, 'the tap on the way down was forgotten');
  await page.keyboard.press('KeyR');
  await page.waitForFunction(sentDraw, BTN.draw);
  await page.close();
});

test('two players come down together and each lands with a fresh server view', async () => {
  const [a, b] = await Promise.all([ready(''), ready('')]);
  await a.click('[data-host]');
  await a.waitForSelector('#lobby:not([hidden])');
  await b.fill('#code', await a.textContent('#lobby-code'));
  await b.click('#join button');
  await b.waitForSelector('#lobby:not([hidden])');
  await Promise.all([
    a.waitForSelector('body.staged'),
    b.waitForSelector('body.staged'),
    a.click('#begin'),
  ]);
  assert.equal(await a.isVisible('#stage-skip'), false, 'nobody can leave the others in the lift');
  // Check each passenger's clock on landing. Waiting for the other tab
  // before sampling can add a rendering stall to the age of a packet.
  await Promise.all([a, b].map(page => page.waitForFunction(() => {
    const { mode, session, stage, view } = mh.game;
    if (mode !== 'net' || stage || !view || view.snap.landingIn > 0) return false;
    return performance.now() / 1000 - session.offset - session.now.time < 0.3;
  }, null, { timeout: 9000 })));
  const start = await me(a);
  await a.keyboard.down('KeyW');
  await a.waitForFunction(([x, z]) => { const v = mh.game.view, p = v.actors.get(v.snap.slot); return Math.hypot(p.x - x, p.z - z) > 1; }, [start.x, start.z], { timeout: 5000 });
  await a.keyboard.up('KeyW');
  await Promise.all([a.close(), b.close()]);
});
