// Real key presses from a hatchling's side.
import assert from 'node:assert/strict';
import { browser, me } from './page.mjs';

const { test, ready } = await browser({ ride: 4 });

test('a hatchling can copy its first shell, set and lose its eyes', async () => {
  const page = await ready('&seed=4');
  await page.click('[data-play=mimic]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.actors.get(mh.game.view.snap.slot).mimic);
  const fresh = await me(page);
  assert.equal(await page.isVisible('#hud'), true, 'the hive plays during the descent');
  assert.match(await page.textContent('#top .last-call'), /Crew lands in/);
  assert.ok(fresh.me.light < 0.6, 'nobody hatches in a searing light');
  assert.ok(fresh.native);
  assert.match(await page.textContent('#prompt span'), /Copy the/);
  const model = await page.evaluate(() => {
    const { game } = mh;
    return mh.renderer.scenery.props[game.view.snap.me.focusId];
  });
  await page.keyboard.press('Space');
  await page.waitForFunction((t) => mh.game.view.snap.time > t + 0.2, fresh.time);
  assert.equal((await me(page)).setting, false);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !mh.game.view.actors.get(mh.game.view.snap.slot).native, null, { timeout: 4000 });
  const copy = await me(page);
  assert.equal(copy.kind, model.kind);
  assert.equal(copy.tint, model.tint);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => mh.game.view.snap.me.set >= 1, null, { timeout: 6000 });
  await page.waitForFunction(() => /Set/.test(document.querySelector('#state').textContent), null, { timeout: 3000 });
  assert.equal(await page.evaluate(() => mh.renderer.post.lens.material.uniforms.uEcho.value), 1);
  const settled = await page.evaluate(() => {
    const s = mh.game.session.now;
    return { landing: s.landingIn, incubation: s.me.incubation, crew: s.actors.filter(a => !a.mimic).length };
  });
  assert.ok(settled.landing > 0, 'the first shell can settle before the lift reaches the Shaft');
  assert.equal(settled.incubation, 0);
  assert.equal(settled.crew, 0);
  await page.waitForFunction(() => !mh.game.view.snap.landingIn, null, { timeout: 20000 });
  // The bud says that something is coming, and never which key until it is ripe.
  const pod = () => page.evaluate(() => {
    const box = document.querySelector('#pod'), key = getComputedStyle(box.querySelector('kbd'));
    return { shown: !box.hidden, ripe: box.classList.contains('ripe'), key: key.display !== 'none', bright: +key.opacity > 0.5, says: box.querySelector('span').textContent };
  });
  await page.waitForFunction(() => mh.game.view.snap.me.incubation > 0.03, null, { timeout: 5000 });
  const small = await pod();
  assert.ok(small.shown && !small.ripe && !small.key, JSON.stringify(small));
  assert.match(small.says, /stirs/);
  await page.waitForFunction(() => document.querySelector('#pod').classList.contains('ripe'), null, { timeout: 40000 });
  await page.waitForTimeout(600);
  const bud = await pod();
  assert.ok(bud.shown && bud.key, JSON.stringify(bud));
  assert.equal(bud.says, bud.bright ? 'Plant it' : 'Look at clear ground', 'the key is bright only where it would work');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('#pod').hidden, null, { timeout: 6000 });
  await page.close();
});
