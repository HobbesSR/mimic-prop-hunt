// Real key presses from a hatchling's side.
import assert from 'node:assert/strict';
import { browser, me } from './page.mjs';

const { test, ready } = await browser();

test('a hatchling can copy its first shell, set and lose its eyes', async () => {
  const page = await ready('&seed=4');
  await page.click('[data-play=mimic]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.actors.get(mh.game.view.snap.slot).mimic);
  const fresh = await me(page);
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
  await page.close();
});
