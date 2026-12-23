// The game as a player gets it: a real browser, real key presses.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { launch } from '../tools/browser.mjs';
import { TOOL } from '../web/src/core.js';

let chrome;
try { chrome = await launch({ width: 960, height: 540 }); } catch (error) {
  if (error.code !== 'BROWSER_NOT_FOUND') throw error;
  chrome = null;
  test('browser', { skip: error.message });
}
after(() => chrome?.close());

const ready = async (search) => {
  const page = await chrome.open(search);
  await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
  return page;
};
const me = (page) => page.evaluate(() => { const v = mh.game.view, a = v.actors.get(v.snap.slot); return { ...a, me: v.snap.me, time: v.snap.time }; });

if (chrome) {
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

  test('a bite clears the scanner, turns the view once and leaves aim under mouse control', async () => {
    const page = await ready('&seed=7');
    const result = await page.evaluate(() => {
      mh.solo('miner', 7);
      const { game, input, renderer, tick } = mh;
      const view = game.session.frame(1 / 60, input);
      // Keep the two poses fixed through snare, grapple and rescue.
      const miner = view.actors.get(view.snap.slot);
      const hunter = { ...miner, slot: 4, mimic: true, kind: 0, z: miner.z + 1.5, grip: 1, partner: miner.slot };
      view.actors.set(hunter.slot, hunter);
      game.session.frame = () => view;
      input.yaw = 0;
      const trace = () => !!document.querySelector('#trace.on:not([hidden])');
      view.events = [{ what: 'scanClear', a: miner.slot, b: 1, x: hunter.x, z: hunter.z }];
      tick(1 / 60);
      const clear = trace();
      view.events = [];
      Object.assign(view.snap.me, { held: 1, heldBy: hunter.slot });
      tick(1 / 60);
      const snared = trace();
      for (let i = 1; i < 12; i++) tick(1 / 60);
      const turned = Math.cos(renderer.camera.rotation.y);
      input.yaw += 0.75;
      const aim = input.yaw;
      hunter.grip = view.snap.me.held = 2;
      for (let i = 0; i < 12; i++) tick(1 / 60);
      hunter.grip = view.snap.me.held = 0;
      tick(1 / 60);
      return { traces: [clear, snared, trace()], turned, moved: input.yaw - aim, camera: renderer.camera.rotation.y - aim };
    });
    assert.deepEqual(result.traces, [true, false, false]);
    assert.ok(result.turned < -0.97);
    assert.equal(result.moved, 0);
    assert.ok(Math.abs(result.camera) < 0.02);
    await page.close();
  });

  test('a tag on an open disguise disappears on expiry, including when a rescue still needs an outline', async () => {
    const page = await ready('&seed=7');
    const result = await page.evaluate(() => {
      mh.solo('miner', 7);
      const { game, input, renderer } = mh;
      const view = game.session.frame(1 / 60, input);
      const prop = { handle: 1004, kind: 12, used: true, tint: 2, x: 48, z: 46.4, yaw: 0.42, tag: 0 };
      view.snap.disguised = [prop];
      view.events = [];
      view.actors.delete(4);
      const crew = view.actors.get(1);
      Object.assign(crew, { x: 49.1, z: 46, held: 2, lamp: false });
      const look = { free: { x: 48, y: 1.56, z: 50.2, yaw: 0, pitch: -0.146, fov: 51 } };
      const gl = renderer.gl.getContext();
      const capture = () => {
        renderer.draw(0, view, look);
        const pixels = new Uint8Array(260 * 240 * 4);
        gl.readPixels(gl.drawingBufferWidth / 2 - 130, gl.drawingBufferHeight / 2 - 120, 260, 240,
          gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      for (let i = 0; i < 12; i++) renderer.draw(1 / 60, view, look);
      const clear = capture();
      const changes = () => capture().reduce((n, value, i) => n + (Math.abs(value - clear[i]) > 40), 0);
      prop.tag = 2;
      const tagged = changes();
      prop.tag = 0;
      const expired = changes();
      crew.held = 0;
      return { tagged, expired, freed: changes() };
    });
    assert.ok(result.tagged > 100);
    assert.equal(result.expired, 0);
    assert.ok(result.freed > 100);
    await page.close();
  });

  test('a hatchling can copy its first shell, set and lose its eyes', async () => {
    const page = await ready('&seed=4');
    await page.click('[data-play=mimic]');
    await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.actors.get(mh.game.view.snap.slot).mimic);
    const fresh = await me(page);
    assert.ok(!fresh.me.bright, 'nobody hatches where they cannot hide');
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

  test('replaying the same mine releases the previous scene', async () => {
    const page = await ready('&seed=7');
    const counts = await page.evaluate(() => {
      const { gl } = mh.renderer;
      function replay() {
        mh.solo('miner', 7);
        mh.tick(1 / 60);
        return { ...gl.info.memory };
      }
      replay(); // Warm the suit and prop caches.
      return [replay(), replay()];
    });
    await page.close();
    assert.deepEqual(counts[1], counts[0]);
  });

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
    await a.click('#begin');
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
    await Promise.all([a.close(), b.close()]);
  });

  for (const team of ['miner', 'mimic']) {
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

  test('nothing was logged as an error or a warning', () => assert.deepEqual([...new Set(chrome.problems)], []));
}
