// Two browsers in one match.
import assert from 'node:assert/strict';
import { browser, me } from './page.mjs';

const { test, ready, room } = await browser();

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
  await finishShift(a, b, room(code));
  await Promise.all([a.close(), b.close()]);
});

// Let the host reach the end of the scene before the report packet, and leave the other tab in
// the background through the whole ending. The room and the two sockets run normally.
async function finishShift(host, hunter, room) {
  await host.evaluate(() => {
    const { net, session } = mh.game;
    const hear = net.onmessage;
    net.onmessage = (event) => {
      hear(event);
      if (!session.now?.outcome) return;
      net.onmessage = hear;
      for (let i = 0; i < 34; i++) mh.tick(0.1);
      window.beforeReport = document.querySelector('#over-record').textContent;
    };
  });
  await hunter.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(resolve);
    window.requestAnimationFrame = () => 0;
  }));

  // Advance the same mine to its outcome. Hold the lobby until both sides of the test are ready.
  room.rooms.linger = 120;
  const { game } = room;
  for (let i = 0; i < 60000 && !game.report(); i++) game.step();
  assert.ok(game.report());
  await host.waitForSelector('#over:not([hidden])');
  assert.equal(await host.evaluate(() => window.beforeReport), '', 'wait for the honours before recording a shift');
  assert.match(await host.textContent('#over-record'), /^Shift 1,/);
  assert.equal(await host.locator('.report.untold').count(), 0);
  await host.click('#again');
  await host.waitForSelector('#lobby:not([hidden])');
  assert.ok(await host.isDisabled('#begin'));
  assert.ok(await host.isDisabled('[data-side=mimic]'));

  room.stop();
  room.lobby();
  await host.waitForSelector('#begin:enabled');
  await hunter.waitForFunction(() => !document.querySelector('[data-side=miner]').disabled, null, { polling: 50 });
  const result = await hunter.evaluate(() => {
    for (let i = 0; i < 34; i++) mh.tick(0.1);
    return { mode: mh.game.mode, hidden: document.querySelector('#over').hidden, record: document.querySelector('#over-record').textContent };
  });
  assert.equal(result.mode, 'net');
  assert.equal(result.hidden, false, 'the report can still be read after the lobby opens');
  assert.match(result.record, /^Shift 1,/);
}
