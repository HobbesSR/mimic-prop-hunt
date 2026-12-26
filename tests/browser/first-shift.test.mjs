import assert from 'node:assert/strict';
import { browser } from './page.mjs';

const { test, ready } = await browser();

test('scrubbing past the rescue releases the tendrils and leaves the checklist alone', async () => {
  const page = await ready('&seed=1');
  await page.click('#home [data-open=how]');
  await page.click('#how [data-drills]');
  await page.click('#drills [data-film-for=retreat]');
  const [grip, shed] = await page.evaluate(() => {
    const frames = mh.coach.film.frames;
    return [frames.findLastIndex(f => f.view.snap.me.grip), frames.findIndex(f => f.view.snap.me.job && f.look.free)];
  });
  assert.ok(grip > 0 && shed > grip);
  const attached = () => page.evaluate(() => {
    const { slot } = mh.game.view.snap;
    return mh.renderer.bodies.get(String(slot)).grasp.skin.mesh.visible;
  });
  for (const at of [grip, shed, grip]) {
    await page.fill('#film-time', String(at));
    await page.waitForFunction(i => mh.game.view.snap === mh.coach.film.frames[i].view.snap, at);
    assert.equal(await attached(), at === grip);
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('#drills:not([hidden])');
  assert.equal(await page.evaluate(() => localStorage.getItem('mimic-first-shift')), null);
  await page.close();
});

test('a film leads to a practised drill without recording a shift', async () => {
  const page = await ready('&seed=7');
  await page.click('#first-shift');
  await page.click('#drills [data-film-for="short"]');
  await page.waitForFunction(() => document.body.classList.contains('watching') && Number(document.querySelector('#film-time').max) > 0);

  await page.click('[data-film="play"]');
  await page.waitForFunction(() => document.querySelector('[data-film="play"]').textContent === 'Play');
  const end = await page.getAttribute('#film-time', 'max');
  await page.fill('#film-time', end);
  assert.equal(await page.inputValue('#film-time'), end);
  await page.click('[data-film="back"]');
  await page.waitForFunction(max => Number(document.querySelector('#film-time').value) < Number(max), end);
  assert.equal(await page.textContent('[data-film="play"]'), 'Play');
  const beforePlay = Number(await page.inputValue('#film-time'));
  await page.click('[data-film="play"]');
  await page.waitForFunction(frame => Number(document.querySelector('#film-time').value) > frame, beforePlay);
  await page.click('[data-film="play"]');
  await page.waitForFunction(() => document.querySelector('[data-film="play"]').textContent === 'Play');

  await page.click('#try');
  await page.waitForFunction(() => document.body.classList.contains('training') && !document.body.classList.contains('watching'));
  await page.evaluate(() => { globalThis.firstAttempt = mh.game.session; });
  await page.keyboard.press('Backspace');
  await page.waitForFunction(() => mh.game.session !== globalThis.firstAttempt && mh.game.session.lesson?.id === 'short' && mh.game.session.index === 0);
  await page.keyboard.down('e');
  try {
    await page.waitForSelector('#debrief:not([hidden])', { timeout: 30000 });
  } finally {
    await page.keyboard.up('e');
  }
  assert.equal(await page.textContent('#verdict'), 'Drill complete');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mimic-first-shift'))), ['short']);
  assert.equal(await page.evaluate(() => localStorage.getItem('mimic-hunt-record')), null);

  await page.click('#debrief [data-drills]');
  assert.equal(await page.locator('#drills [data-film-for="short"]').evaluate(el => el.classList.contains('passed')), true);
  await page.click('#drills [data-quit]');
  assert.equal(await page.isVisible('#record'), false);
  await page.click('#home [data-play="miner"]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view);
  assert.equal(await page.evaluate(() => document.body.classList.contains('training') || document.body.classList.contains('watching')), false);
  assert.equal(await page.isVisible('#coach'), false);
  await page.close();
});

test('a pull that lands turns the catch from amber to green, and both edges light up', async () => {
  const page = await ready('&seed=7');
  await page.evaluate(() => { const e = document.createElement('button'); e.dataset.practise = 'haul'; document.querySelector('#menu').append(e); e.click(); });
  await page.waitForFunction(() => mh.game.mode === 'practice' && mh.game.view?.snap.me.offer === 23);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => mh.game.view.snap.me.contest);
  /** Swings to the weak side, or well away from it, until the picture has settled. */
  const swing = (off, done) => page.evaluate(([off, done]) => new Promise((resolve) => {
    const timer = setInterval(() => {
      const c = mh.game.view.snap.me.contest, { purchase, post } = mh.renderer;
      if (c) mh.input.yaw = c.base - Math.max(-1, Math.min(1, c.side + (c.side > 0 ? -off : off))) * 0.55;
      if (c && !(done ? purchase.on > 0.9 : purchase.on < 0.1)) return;
      clearInterval(timer);
      requestAnimationFrame(() => resolve({ ink: post.lens.material.uniforms.uPull.value.toArray(), well: +document.querySelector('#tug').style.getPropertyValue('--well') }));
    }, 8);
  }), [off, done]);
  const wrong = await swing(1.1, false), right = await swing(0, true);
  assert.ok(wrong.ink[0] > wrong.ink[1] && wrong.ink[3] > 0.4 && wrong.well < 0.1, JSON.stringify(wrong));
  assert.ok(right.ink[1] > right.ink[0] && right.ink[3] > wrong.ink[3] && right.well > 0.3, JSON.stringify(right));
  await page.close();
});
