// Everything around a match: the rules, the settings, and what is remembered from the last shift.
import assert from 'node:assert/strict';
import { browser } from './page.mjs';

const { test, ready } = await browser();

test('the rules show one side at a time, and settings reach the camera and last', async () => {
  const page = await ready('&seed=7');
  const showing = () => page.evaluate(() => ['miner', 'mimic'].filter((s) => document.querySelector(`#how-${s}`).checkVisibility()));
  await page.click('#home [data-open=how]');
  await page.click('#brief-skip');
  assert.deepEqual(await showing(), ['miner']);
  await page.click('[data-guide=mimic]');
  assert.deepEqual(await showing(), ['mimic']);
  assert.equal(await page.getAttribute('[data-guide=mimic]', 'aria-selected'), 'true');
  await page.click('#how [data-open=home]');

  await page.click('#home [data-open=settings]');
  await page.fill('#fov', '90');
  await page.selectOption('#invert', 'on');
  const { fov, up } = await page.evaluate(() => {
    mh.solo('miner', 7);
    for (let i = 0; i < 90; i++) mh.tick(1 / 60);
    const { input } = mh, was = input.pitch;
    input.active = true;
    document.dispatchEvent(new MouseEvent('mousemove', { movementY: 40, bubbles: true }));
    return { fov: mh.renderer.camera.fov, up: input.pitch - was };
  });
  assert.ok(Math.abs(fov - 90) < 1, `${fov}`);
  assert.ok(up > 0, 'pulling the mouse back looks up');
  await page.reload();
  await page.waitForFunction(() => globalThis.mh?.game.view);
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#fov').value, document.querySelector('#invert').value, mh.renderer.fov, mh.input.invert]), ['90', 'on', 90, true]);
  await page.close();
});

test('only the game’s own setting stills the camera, whatever the system says about motion', async () => {
  const page = await ready('&seed=7');
  const now = () => page.evaluate(() => [mh.renderer.calm, document.body.classList.contains('calm'), mh.settings.ride]);
  const again = async () => { await page.reload(); await page.waitForFunction(() => globalThis.mh?.game.view); };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // An old save can have a skipped ride and no motion setting of its own.
  await page.evaluate(() => localStorage.setItem('mimic-hunt', JSON.stringify({ fov: 80, ride: false })));
  await again();
  assert.deepEqual(await now(), [false, false, true]);
  assert.equal(await page.evaluate(() => mh.renderer.fov), 80, 'the rest is kept');
  await page.click('#home [data-open=settings]');
  await page.selectOption('#calm', 'on');
  await page.selectOption('#ride', 'off');
  assert.deepEqual(await now(), [true, true, false]);
  // The browser harness sets ride on each page load. Read the game's own save first.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mimic-hunt')));
  assert.deepEqual([saved.calm, saved.ride, saved.fov], [true, false, 80]);
  await again();
  assert.deepEqual(await now(), [true, true, false], 'a choice of your own lasts');
  await page.close();
});

test('a shift goes on the record, and the way back leads to the same mine', async () => {
  // A fresh game here would lead to mine 7. Only the record can lead back to 12.
  const page = await ready('&seed=7');
  assert.equal(await page.isVisible('#record'), false, 'nothing to say before the first shift');
  await page.evaluate(() => {
    mh.solo('mimic', 12);
    const { session } = mh.game;
    for (let i = 0; i < 72000 && !session.now.outcome; i++) { session.events.length = 0; session.step(mh.input.sample()); }
    for (let i = 0; i < 600 && document.querySelector('#over').hidden; i++) mh.tick(1 / 30);
  });
  assert.match(await page.textContent('#over-record'), /^Shift 1, Pale Hill Level\./);
  await page.click('#over [data-quit]');
  assert.match(await page.textContent('#record'), /in 1 shift\./);
  await page.reload();
  await page.waitForFunction(() => globalThis.mh?.game.view);
  assert.equal(await page.textContent('#record li button'), 'Pale Hill Level');
  await page.click('#record li button');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view);
  assert.deepEqual(await page.evaluate(() => [mh.game.session.game.seed, mh.game.team]), [12, 'mimic']);
  await page.close();
});

test('the dead see what caught them, then follow the living, and a click moves on', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(() => {
    mh.solo('miner', 7);
    const { game, renderer, tick } = mh, view = game.session.frame(1 / 60, mh.input), me = view.actors.get(view.snap.slot);
    const hunter = { ...me, slot: 4, mimic: true, native: true, kind: 0, name: 0, x: me.x, z: me.z + 1.2, alive: true };
    view.actors.set(4, hunter);
    view.events = [];
    me.alive = false;
    view.snap.me.fate = { by: 4, kind: 2, used: false, native: false, how: 2, waited: 72, passes: 3, yours: 2, lied: false };
    game.session.frame = () => view;
    const run = (seconds) => { for (let i = 0; i < seconds * 60; i++) tick(1 / 60); };
    const text = (id) => document.querySelector(id).textContent, away = (a) => Math.hypot(renderer.camera.position.x - a.x, renderer.camera.position.z - a.z);
    run(2);
    const first = { note: text('#after-note'), hunter: away(hunter), watch: text('#after-watch') };
    run(5);
    const one = { who: game.watch.who, near: away(view.actors.get(game.watch.who)), watch: text('#after-watch') };
    document.querySelector('#view').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    run(2);
    const two = { who: game.watch.who, near: away(view.actors.get(game.watch.who)) };
    // The match ends without them, and there are no lift scenes to cut to.
    view.snap.outcome = 1;
    run(1);
    return { first, one, two, end: { near: away(view.actors.get(two.who)), offers: document.querySelector('#after .keys').checkVisibility(), note: document.querySelector('#after').className } };
  });
  assert.match(seen.first.note, / had been a locker for 1:12\. You had walked past it twice\./);
  assert.equal(seen.first.watch, '');
  assert.ok(seen.first.hunter < 3.2);
  assert.match(seen.one.watch, /^Watching /);
  assert.ok(seen.one.near < 3.2 && seen.two.near < 3.2, JSON.stringify(seen));
  assert.notEqual(seen.one.who, seen.two.who);
  assert.ok(seen.end.near < 3.2 && !seen.end.offers && /\bon\b/.test(seen.end.note), JSON.stringify(seen.end));
  await page.close();
});
