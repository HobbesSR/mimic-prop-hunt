// Two browsers in one match.
import assert from 'node:assert/strict';
import { browser, me } from './page.mjs';

const { test, ready } = await browser();

test('two browsers play the same match', async () => {
  const [a, b] = await Promise.all([ready(''), ready('')]);
  let firstAim;
  b.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    if (firstAim) return;
    const packet = JSON.parse(payload);
    if (packet.t === 'input') firstAim = packet.i[0].slice(4);
  }));
  await a.click('[data-host]');
  await a.waitForSelector('#lobby:not([hidden])');
  const code = await a.textContent('#lobby-code');
  await b.fill('#code', code);
  await b.click('#join button');
  await b.waitForSelector('#lobby:not([hidden])');
  await b.click('[data-side="mimic"]');
  await a.waitForFunction(() => document.querySelectorAll('#mimics li').length === 1);
  // The guest has been waiting in the lobby. By now the browser can refuse
  // a lock until that page gets a fresh click.
  await b.evaluate(() => {
    const view = document.querySelector('#view');
    view.requestPointerLock = () => {
      delete view.requestPointerLock;
      return Promise.reject(new DOMException('Click first', 'NotAllowedError'));
    };
  });
  await a.click('#begin');
  await b.waitForFunction(() => mh.game.mode === 'net' && !!mh.game.view);
  const prompt = '#prompt.on > span';
  assert.equal(await b.evaluate(selector => document.querySelector(selector)?.textContent, prompt), 'Click to look around');
  await b.mouse.move(400, 300);
  await b.mouse.down();
  assert.equal(await b.evaluate(() => mh.input.mouse), 0, 'taking the mouse must not also grab');
  await b.mouse.up();
  await b.waitForFunction(selector => mh.input.locked && document.querySelector(selector)?.textContent !== 'Click to look around', prompt);
  for (const page of [a, b]) await page.waitForFunction(() => mh.game.mode === 'net' && mh.game.view?.snap.time > 0.5, null, { timeout: 15000 });
  const camera = await b.evaluate(() => [mh.input.yaw, mh.input.pitch]);
  assert.ok(firstAim && camera.every((x, i) => Math.abs(x - firstAim[i]) < 0.0001),
    `first copy must face the offered prop, sent ${firstAim} with camera at ${camera}`);
  const start = await me(a);
  await a.keyboard.down('KeyW');
  await a.waitForFunction(([x, z]) => { const v = mh.game.view, p = v.actors.get(v.snap.slot); return Math.hypot(p.x - x, p.z - z) > 1; }, [start.x, start.z], { timeout: 8000 });
  await a.keyboard.up('KeyW');
  await a.waitForTimeout(700);
  const moved = await me(a);
  const seen = await b.evaluate((slot) => { const p = mh.game.view.actors.get(slot); return { x: p.x, z: p.z }; }, moved.slot);
  assert.ok(Math.hypot(seen.x - moved.x, seen.z - moved.z) < 0.15, `one sees ${JSON.stringify(seen)}, the other is at ${moved.x}, ${moved.z}`);
  const light = (page) => page.evaluate(() => {
    const v = mh.game.view, p = v.actors.get(v.snap.slot), { at, told, shown } = v.harm;
    return at && {
      off: Math.max(Math.abs(at.x - p.x), Math.abs(at.z - p.z)),
      lit: told.some((n) => n > 0), drawn: shown.some((n) => n > 0),
    };
  });
  assert.equal(await light(a), null, 'a miner is told nothing about the light');
  const told = await light(b);
  assert.ok(told && told.off < 12, `the hunter has the map around it: ${JSON.stringify(told)}`);
  // The whole square can be dark. Where the server sent light it must reach the screen.
  if (told.lit) assert.ok(told.drawn, 'the light in the map is on screen');
  await Promise.all([a.close(), b.close()]);
});
