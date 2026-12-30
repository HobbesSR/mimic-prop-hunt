// The test bed: every scene in more than one mine, and hands that need no mouse button.
import assert from 'node:assert/strict';
import { TICK } from '../../web/src/core.js';
import { browser } from './page.mjs';

const { test, bed } = await browser();
let shared;
/** One page for them all. Every test sets the scene it wants. */
const open = () => (shared ??= bed());
const state = (page) => page.evaluate(() => {
  const { eye, stage, held } = tb.bench;
  return { eye: { yaw: eye.yaw, pitch: eye.pitch }, orbit: { ...eye.orbit }, held: held?.name ?? null, stuck: tb.hands.stuck, things: stage.things.map(({ name, x, z, yaw }) => ({ name, x, z, yaw })) };
});
const start = (page, id, more = {}) => page.evaluate(([id, more]) => { tb.start(tb.SCENES.find((s) => s.id === id), more); }, [id, more]);
const frames = (page, n = 3) => page.evaluate((n) => new Promise((done) => { const go = () => (n-- ? requestAnimationFrame(go) : done()); go(); }), n);
/** Where a thing's middle is on screen. */
const spot = (page, i) => page.evaluate((i) => { const { stage, renderer } = tb.bench, t = stage.things[i]; return renderer.project(t.x, stage.tall(t) / 2, t.z); }, i);

test('sonar keeps the moving boot, bent glove and load from the contact frame', async () => {
  const page = await open();
  const seen = await page.evaluate(() => {
    tb.start(tb.SCENES.find(s => s.id === 'sonar'), { seed: 7 });
    const { stage, renderer } = tb.bench, miner = stage.things[1];
    const prints = renderer.sonarPrints;
    for (let i = 0; i < 90 && !prints.scene.children.some(s => s.visible); i++) tb.draw(1 / 60);
    const frozen = prints.scene.children.find(s => s.visible);
    const body = renderer.bodies.get(String(miner.slot)), load = body.core.geometry;
    const local = body.root.matrixWorld.clone().invert();
    const relative = part => local.clone().multiply(part.matrixWorld);
    const glove = body.arms[0].hand, boot = body.legs[0].boot;
    const copy = part => frozen.children.find(c => c.matrix.equals(relative(part)));
    const foot = copy(boot), hand = copy(glove), cell = copy(body.core);
    const before = foot.matrix.clone(), grip = hand.geometry.attributes.position.array.slice();
    const matches = () => hand.geometry.attributes.position.array.every((v, i) => v === grip[i]);
    const contact = body.steps.moving && body.core.visible && cell.geometry === load
      && hand.geometry !== glove.geometry && glove.geometry.attributes.position.array.every((v, i) => v === grip[i]);
    miner.core = false;
    miner.crouch = true;
    for (let i = 0; i < 16; i++) tb.draw(1 / 60);
    const moved = !body.core.visible && !before.equals(body.root.matrixWorld.clone().invert().multiply(boot.matrixWorld));
    const still = frozen.visible && foot.matrix.equals(before) && matches() && cell.parent === frozen;
    // A cut into an old return has no matching live load to borrow.
    prints.clear();
    tb.draw(0);
    const recovered = frozen.visible && frozen.children.some(c => c.geometry === load);
    return { contact, moved, still, recovered };
  });
  assert.deepEqual(seen, { contact: true, moved: true, still: true, recovered: true });
});

test('every scene shows something and has clear ground in three mines', async () => {
  const page = await open();
  const seen = await page.evaluate(() => {
    const { bench } = tb, gl = bench.renderer.gl.getContext(), out = [];
    for (const seed of [7, 21, 303]) for (const scene of tb.SCENES) {
      tb.start(scene, { seed });
      for (let i = 0; i < 4; i++) tb.draw(1 / 60);
      const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let light = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 45) light++;
      const ground = bench.stage.things.map(({ name, x, z }) => ({
        name, distance: bench.stage.wall(x, z), reach: bench.stage.game.reach(x, z, x + 0.12, z),
      }));
      out.push({ id: scene.id, seed, light: light / pixels.length * 4, ground });
    }
    return out;
  });
  for (const { id, seed, light, ground } of seen) {
    // By sound alone there is little to see before the first pulse, and by one lamp only what it points at.
    assert.ok(light > ({ sonar: 0.001, gleam: 0.001, blackout: 0.06, lamp: 0.06, cradle: 0.06, spinners: 0.06, spring: 0.06 }[id] ?? 0.15), `${id} in mine ${seed} shows something: ${light}`);
    assert.ok(ground.length, `${id} in mine ${seed} has things to check`);
    for (const { name, distance, reach } of ground) {
      assert.ok(Number.isFinite(distance) && distance > 0, `${name} in ${id} in mine ${seed} clears the rock by ${distance}`);
      assert.equal(reach, 1, `${name} in ${id} in mine ${seed} has a clear step east`);
    }
  }
});

test('Shift turns, Ctrl moves and both together go closer, with no button pressed', async () => {
  const page = await open();
  for (const [id, view] of [['shadows', 'orbit'], ['blackout', 'eye']]) {
    await start(page, id);
    await page.mouse.move(300, 250);
    await frames(page);
    const from = await state(page);
    await page.mouse.move(360, 270);
    assert.deepEqual((await state(page))[view], from[view], 'nothing happens without a key');
    await page.keyboard.down('Shift');
    await page.mouse.move(420, 290, { steps: 3 });
    await page.keyboard.up('Shift');
    const turned = await state(page);
    assert.ok(turned[view].yaw < from[view].yaw - 0.1 && turned[view].pitch < from[view].pitch - 0.03, `${id} turned`);
    await page.keyboard.down('Control');
    await page.mouse.move(420, 230, { steps: 3 });
    await page.keyboard.up('Control');
    await frames(page, 25);
    const moved = await state(page), place = (s) => (view === 'eye' ? s.things[0] : s.orbit);
    assert.ok(Math.hypot(place(moved).x - place(turned).x, place(moved).z - place(turned).z) > 0.2, `${id} moved`);
    assert.equal(moved[view].yaw, turned[view].yaw);
  }
  // Keys strafe across the view, whichever way it faces, and stop when let go.
  for (const [id, view] of [['shadows', 'orbit'], ['blackout', 'eye']]) {
    await start(page, id);
    const from = await state(page), place = (s) => (view === 'eye' ? s.things[0] : s.orbit), { yaw } = from[view];
    await page.keyboard.down('d');
    await frames(page, 25);
    await page.keyboard.up('d');
    await frames(page, 25);
    const to = await state(page), [dx, dz] = [place(to).x - place(from).x, place(to).z - place(from).z];
    const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    assert.ok(right > 0.3 && right > 0.9 * Math.hypot(dx, dz), `${id} strafed right: ${dx}, ${dz}`);
    await frames(page, 5);
    assert.deepEqual(place(await state(page)), place(to), 'and stopped');
  }
  await start(page, 'shadows');
  const { dist } = (await state(page)).orbit;
  await page.keyboard.down('Control');
  await page.keyboard.down('Shift');
  await page.mouse.move(420, 180, { steps: 2 });
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
  const nearer = (await state(page)).orbit.dist;
  assert.ok(nearer < dist * 0.9, 'up goes closer');
  // A pinch comes as a scroll with Ctrl, and must not enlarge the page.
  const kept = await page.evaluate(() => {
    const e = new WheelEvent('wheel', { deltaY: 20, ctrlKey: true, bubbles: true, cancelable: true });
    document.querySelector('#view').dispatchEvent(e);
    return e.defaultPrevented;
  });
  assert.ok(kept);
  assert.ok((await state(page)).orbit.dist > nearer);
});

test('Space drags what is under the pointer, held or tapped, and presses the panel', async () => {
  const page = await open();
  await start(page, 'props');
  await frames(page, 30);
  const crates = 10, at = await spot(page, crates);
  const from = (await state(page)).things[crates];
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down('Space');
  assert.equal((await state(page)).held, from.name);
  await page.mouse.move(at.x + 50, at.y + 30, { steps: 4 });
  await page.waitForTimeout(320);
  await page.keyboard.up('Space');
  const put = await state(page);
  assert.equal(put.held, null, 'letting go puts it down');
  assert.ok(put.things[crates].x > from.x + 0.3 && put.things[crates].z > from.z + 0.1, 'it followed the pointer');
  assert.equal(put.orbit.yaw, 0, 'and the camera did not');

  // For a trackpad that goes dead while a key is held.
  const now = await spot(page, crates);
  await page.mouse.move(now.x, now.y);
  await page.keyboard.press('Space');
  assert.ok((await state(page)).stuck, 'a tap keeps hold');
  await page.keyboard.down('Shift');
  await page.mouse.move(now.x + 40, now.y, { steps: 3 });
  await page.keyboard.up('Shift');
  assert.ok((await state(page)).things[crates].yaw > 0.3, 'Shift turns what is held');
  await page.mouse.move(now.x - 60, now.y, { steps: 3 });
  await page.keyboard.press('Space');
  const down = await state(page);
  assert.ok(!down.stuck && down.held === null, 'another tap puts it down');
  assert.ok(down.things[crates].x < put.things[crates].x - 0.3);

  // On nothing at all it takes hold of the view.
  await page.mouse.move(40, 60);
  await page.keyboard.down('Space');
  await page.mouse.move(140, 60, { steps: 3 });
  await page.keyboard.up('Space');
  assert.ok((await state(page)).orbit.yaw < -0.3);

  const slider = page.locator('[data-dial="lamps"]');
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2);
  await page.keyboard.press('Space');
  const lamps = await page.evaluate(() => tb.bench.values.lamps);
  assert.ok(lamps > 0.15 && lamps < 0.35, `a slider goes to the pointer: ${lamps}`);
  const button = page.locator('#scenes button', { hasText: 'Sonar' });
  await button.scrollIntoViewIfNeeded();
  const next = await button.boundingBox();
  await page.mouse.move(next.x + 10, next.y + 10);
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => tb.bench.scene.id), 'sonar');
});

test('the klaxon scene calls the lift, can be heard, and leaves the rest of the test bed silent', async () => {
  const page = await open();
  await start(page, 'props');
  const press = async (box, text) => { const b = page.locator(`${box} button`, { hasText: text }); await b.scrollIntoViewIfNeeded(); const at = await b.boundingBox(); await page.mouse.move(at.x + 8, at.y + 8); await page.keyboard.press('Space'); };
  await press('#scenes', 'The klaxon');
  await page.waitForFunction(() => tb.audio.ctx?.state === 'running' && tb.audio.clips.has('klaxon') && tb.audio.clips.has('hoist') && tb.audio.clips.has('landing'));
  await page.evaluate(() => {
    const { audio } = tb, begin = AudioBufferSourceNode.prototype.start;
    globalThis.heard = [];
    AudioBufferSourceNode.prototype.start = function (...args) { for (const [name, clip] of audio.clips) if (this.buffer === clip) heard.push(name); return begin.apply(this, args); };
  });
  const count = (name) => page.evaluate((name) => heard.filter((h) => h === name).length, name);
  await page.waitForFunction(() => heard.includes('skitter'));
  assert.equal(await count('klaxon'), 0, 'nobody has called');
  await press('#switches', 'Call the lift');
  await page.waitForFunction(() => tb.bench.values.ride > 0.2);
  assert.equal(await count('klaxon'), 1);
  // The slider jumps along the ride, past the second blast and then to just before it lands.
  const jump = (to) => page.evaluate((to) => { const e = document.querySelector('[data-dial=ride]'); e.value = to; e.dispatchEvent(new Event('input')); }, to);
  await jump(7.8);
  await page.waitForFunction(() => tb.bench.values.ride > 8.2);
  assert.equal(await count('klaxon'), 2);
  await jump(39.5);
  await page.waitForFunction(() => tb.bench.values.ride > 40.2);
  assert.deepEqual([await count('klaxon'), await count('hoist'), await count('landing')], [2, 1, 1]);
  assert.match(await page.evaluate(() => document.querySelector('#top').getAttribute('aria-label')), /\d/);
  await jump(45.9);
  await page.waitForFunction(() => !tb.bench.values.calling && tb.bench.values.ride === 0 && document.querySelector('[data-switch=calling]').getAttribute('aria-pressed') === 'false');
  await start(page, 'klaxon');
  await frames(page, 5);
  assert.equal(await page.evaluate(() => tb.bench.values.calling), false, 'starting again does not call it');
  await start(page, 'props');
  await page.waitForFunction(() => tb.audio.ctx.state === 'suspended');
});

test('a spring behind a miner at a lock follows the rules, from the side and at the moment its order says', async () => {
  const page = await open();
  const seen = await page.evaluate(() => {
    const scene = tb.SCENES.find((s) => s.id === 'spring'), out = [];
    /** Play a round by hand: work the bolt, and `react` so many steps after the crack, or never. */
    const round = (trial, react, look = 0) => {
      trial.begin();
      const { round } = trial, { x, z, yaw, pitch } = trial.cast[0];
      let passed = null, split = null;
      for (let n = 0; !round.over && n < 1500; n++) {
        const w = round.now.me.work, to = w?.track[w.stop + 1], far = to ? Math.hypot(to.x - w.x, to.z - w.z) || 1 : 1;
        if (passed === null && w?.stop >= round.plan.pull) passed = round.tick + 1;
        const since = round.crack === null ? -1 : round.tick - round.crack, off = since >= react;
        const turned = off ? Math.min(2.2, (since - react) * 0.25) * (round.plan.side === 'left' ? 1 : -1) : 0;
        round.step({ buttons: off ? 0 : 4 | 1024, mx: to && !off ? (to.x - w.x) / far : 0, mz: to && !off ? (to.z - w.z) / far : 0, yaw: yaw + turned + look, pitch });
        if (round.crack === round.tick) {
          // Read the sound's position relative to the miner, independently of the order of the shells.
          split = round.now.events.filter((e) => e.what === 'getUp').map((e) =>
            (e.x - x) * Math.cos(yaw) - (e.z - z) * Math.sin(yaw) < 0 ? 'left' : 'right');
        }
      }
      const kept = { spoilt: round.spoilt, plan: round.plan, crack: round.crack, passed, split, ...(round.spoilt ? {} : round.result) };
      trial.settle();
      return kept;
    };
    for (const seed of [7, 21, 303]) for (const idle of [false, true]) {
      tb.start(scene, { seed, values: { idle } });
      const { trial } = tb.bench;
      trial.deal(tb.bench.values);
      const quick = round(trial, 10), slow = round(trial, Infinity);
      trial.results.length = 0;
      const again = round(trial, 10);
      // Play the same hands and timing once more from the other shoulder.
      trial.results.length = 0;
      trial.plans[0] = { ...quick.plan, side: quick.plan.side === 'left' ? 'right' : 'left' };
      out.push({ seed, idle, quick, slow, again, opposite: round(trial, 10) });
    }
    const { trial } = tb.bench;
    trial.results.length = 0;
    const spoilt = round(trial, 10, 1.5), kept = trial.results.length;
    const sides = Array.from({ length: 20 }, (_, i) => { trial.deal({ order: i + 1, idle: false, unlit: true }); return trial.plans.map((p) => p.side[0]).join(''); });
    return { out, spoilt, kept, sides };
  });
  for (const { seed, idle, quick, slow, again, opposite } of seen.out) {
    const which = `mine ${seed}, ${idle ? 'idle' : 'at the lock'}: ${JSON.stringify([quick, slow])}`;
    assert.equal(quick.working, !idle, which);
    assert.deepEqual([quick.way, quick.end], [quick.plan.side, 'blocked'], which);
    assert.deepEqual([slow.way, slow.end], [null, 'caught'], which);
    for (const result of [quick, slow, opposite]) {
      assert.ok(Number.isFinite(result.landed), `spring lands: ${which}`);
      assert.deepEqual(result.split, [result.plan.side], which);
      assert.ok(idle || Number.isInteger(result.passed), `lock reached planned stop: ${which}`);
      const due = idle ? Math.ceil(result.plan.wait / TICK) : result.passed + Math.ceil(result.plan.lag / TICK);
      // Fire is pressed on odd steps and released on even ones.
      const firstFire = due % 2 ? due : due + 1;
      assert.equal(result.crack, firstFire, `spring follows the planned moment: ${which}`);
    }
    assert.ok(Math.abs(quick.landed - slow.landed) < 0.06, which);
    assert.ok(Math.abs(quick.landed - opposite.landed) < 0.06, `matched sides land together: ${which}`);
    assert.deepEqual(again, quick, 'the same hands get the same round again');
  }
  assert.match(seen.spoilt.spoilt, /looked round/);
  assert.equal(seen.kept, 0, 'and it is played again');
  assert.ok(new Set(seen.sides).size > 15 && seen.sides.every((s) => /^(?=(.*l){3})(?=(.*r){3}).{8}$/.test(s)), seen.sides.join(' '));
});

test('Space begins a round with the game’s own hands, and letting go of the mouse leaves it unplayed', async () => {
  const page = await open();
  await start(page, 'spring');
  await page.mouse.move(300, 420);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => tb.bench.trial.round);
  await page.keyboard.down('e');
  await page.waitForFunction(() => document.querySelector('#hud').classList.contains('working'));
  assert.ok(await page.evaluate(() => document.querySelector('#work canvas').getBoundingClientRect().width > 300 && document.querySelector('#card').hidden));
  await page.keyboard.press('r');
  assert.ok(await page.evaluate(() => !!tb.bench.trial.round), 'R is the spray here, and does not start the scene again');
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForFunction(() => !tb.bench.trial.round && !document.querySelector('#card').hidden);
  await page.keyboard.up('e');
  assert.deepEqual(await page.evaluate(() => [tb.bench.trial.results.length, tb.input.active, document.querySelector('#hud').className]), [0, false, 'miner']);
});

test('between rounds Space begins the next one wherever the pointer was left, and held keys move nobody', async () => {
  const page = await open();
  await start(page, 'spring');
  /** End the round as if nobody had turned, with whatever keys are down still down. */
  const finish = () => page.evaluate(() => {
    const { trial } = tb.bench, { round } = trial, { yaw, pitch } = trial.cast[0];
    for (let n = 0; !round.over && n < 1500; n++) {
      const w = round.now.me.work, to = w?.track[w.stop + 1], far = to ? Math.hypot(to.x - w.x, to.z - w.z) || 1 : 1;
      round.step({ buttons: 4 | 1024, mx: to ? (to.x - w.x) / far : 0, mz: to ? (to.z - w.z) / far : 0, yaw, pitch });
    }
  });
  const played = (n) => page.waitForFunction((n) => !tb.bench.trial.round && tb.bench.trial.results.length === n, n);
  const at = (n) => page.waitForFunction((n) => tb.bench.trial.round && tb.bench.trial.results.length === n, n);
  await page.mouse.move(300, 420);
  await page.keyboard.press('Space');
  await at(0);
  await finish();
  await played(1);
  // Where the button will be the next time the mouse is free.
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForFunction(() => !document.querySelector('#notes').hidden);
  const box = await page.locator('#notes').boundingBox();
  await start(page, 'spring');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Space');
  await at(0);
  await page.keyboard.down('e');
  await page.keyboard.down('d');
  await finish();
  await played(1);
  const placed = () => page.evaluate(() => { const { stage, eye } = tb.bench; return [stage.me.x, stage.me.z, eye.orbit.x, eye.orbit.y, eye.orbit.z, tb.hands.held, tb.hands.down.size]; });
  const before = await placed();
  assert.deepEqual(before.slice(-2), [null, 0], 'the test bed took none of the keys for its own');
  await frames(page, 20);
  assert.deepEqual(await placed(), before, 'nobody walks off with the keys still down');
  assert.ok(await page.evaluate(() => tb.input.locked && document.querySelector('#notes').hidden));
  await page.keyboard.up('e');
  await page.keyboard.up('d');
  await page.keyboard.press('Space');
  await at(1);
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForFunction(() => !tb.bench.trial.round && !document.querySelector('#notes').hidden);
  // Everything else about the test bed's hands works as before.
  await page.keyboard.press('r');
  assert.equal(await page.evaluate(() => tb.bench.trial.results.length), 0, 'R starts the scene again once the mouse is free');
});

test('the very first sound with a place in the mine already comes from a side', async () => {
  const page = await bed(), left = await page.evaluate(async () => {
    tb.start(tb.SCENES.find((s) => s.id === 'spring'), { seed: 7 });
    const { audio, bench } = tb;
    audio.start();
    await audio.ctx.resume();
    const { ctx } = audio, high = ctx.createBiquadFilter(), split = ctx.createChannelSplitter(2);
    const ears = [0, 1].map((i) => { const a = ctx.createAnalyser(); a.fftSize = 1024; split.connect(a, i); return a; });
    Object.assign(high, { type: 'highpass' }).frequency.value = 1500;
    audio.master.connect(high).connect(split);
    await new Promise((done) => setTimeout(done, 1500));
    const { x, z } = bench.stage.things[1], sums = [0, 0], from = performance.now();
    audio.play({ what: 'getUp', a: 8, b: 1, x, z }, 0, false);
    while (performance.now() - from < 300) {
      await new Promise(requestAnimationFrame);
      ears.forEach((a, i) => { const d = new Float32Array(1024); a.getFloatTimeDomainData(d); sums[i] += d.reduce((s, v) => s + v * v, 0); });
    }
    return 10 * Math.log10(sums[0] / sums[1]);
  });
  await page.close();
  assert.ok(left > 4, `${left} dB louder in the left ear`);
});

test('a link brings back the same view, and dials left behind go back to the game’s own', async () => {
  const page = await open();
  await start(page, 'hurt', { region: 2, seed: 21 });
  await page.evaluate(() => { const { bench } = tb; bench.values.lamps = 0.3; bench.eye.turn(200, 40); bench.stage.place(bench.stage.things[1], bench.stage.me.x, bench.stage.me.z); tb.draw(0.016); });
  const was = await state(page), url = await page.evaluate(() => tb.link());
  await page.goto(url);
  await page.reload();
  await page.waitForFunction(() => globalThis.tb?.bench.view);
  const now = await state(page), near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.02, `${what}: ${a} and ${b}`);
  assert.deepEqual(await page.evaluate(() => [tb.bench.scene.id, tb.bench.region, tb.bench.stage.seed, tb.bench.values.lamps]), ['hurt', 2, 21, 0.3]);
  near(now.eye.yaw, was.eye.yaw, 'yaw');
  now.things.forEach((t, i) => { near(t.x, was.things[i].x, t.name); near(t.z, was.things[i].z, t.name); });

  const turned = () => page.evaluate(() => { tb.draw(0.016); const { shared, renderer } = tb.bench; return [...shared.uTry.value.toArray(), renderer.mood]; });
  await start(page, 'shadows', { values: { shadows: 0.4, gloom: 0.2 } });
  assert.deepEqual(await turned(), [0.4, 1, 1, 0.2]);
  await start(page, 'gleam', { values: { gleam: 0.3 } });
  assert.deepEqual(await turned(), [1, 1, 0.3, 1]);
  await start(page, 'bodies');
  assert.deepEqual(await turned(), [1, 1, 1, 1]);
});

test('a damaged link leaves the scene, eye, quality and dials alone, and the next link works', async () => {
  const page = await open();
  await start(page, 'shadows', { seed: 7, values: { shadows: 0.4 } });
  const changed = await page.evaluate(async () => {
    const { bench } = tb, { stage, eye } = bench, quality = bench.renderer.quality, before = tb.link();
    const follow = (state) => new Promise((done) => {
      addEventListener('hashchange', () => requestAnimationFrame(() => done()), { once: true });
      location.hash = encodeURIComponent(JSON.stringify(state));
    });
    const next = { scene: 'shadows', seed: 21, level: 'low', values: { shadows: 0.7 } };
    for (const bad of [
      { things: [null] }, { things: [[1, 2]] }, { things: [[1, 2, 'north']] },
      { values: { shadows: 'test' } }, { values: { shadows: null } }, { values: { shadows: 2 } },
      { scene: 'blackout', values: { headlamps: 1 } }, { scene: 'bodies', values: { shell: 0.5 } },
      { seed: -1 }, { region: 0 }, { level: 'medum' }, { view: 'constructor' },
      { yaw: null }, { pitch: [] }, { orbit: { x: 'east' } }, { orbit: { dist: 0 } },
    ]) {
      await follow({ ...next, ...bad });
      if (bench.stage !== stage || bench.eye !== eye || bench.renderer.quality !== quality || tb.link() !== before) return bad;
    }
    // Older links can leave out the positions, most dials and part of the camera.
    await follow({ ...next, orbit: { yaw: 9 } });
    return null;
  });
  assert.equal(changed, null);
  await frames(page);
  assert.deepEqual(await page.evaluate(() => {
    const { stage, eye, level, values } = tb.bench;
    return [eye.stage === stage, stage.seed, level, values.shadows, values.gloom, eye.orbit.yaw];
  }), [true, 21, 'low', 0.7, 1, 9]);
});

test('a damaged initial link opens the first scene with its normal settings', async () => {
  const page = await open();
  await page.evaluate(() => {
    const bad = { scene: 'shadows', seed: 21, level: 'high', values: { shadows: 'test' } };
    history.replaceState(null, '', '#' + encodeURIComponent(JSON.stringify(bad)));
  });
  await page.reload();
  await page.waitForFunction(() => globalThis.tb?.bench.view);
  await frames(page);
  assert.deepEqual(await page.evaluate(() => {
    const { scene, stage, eye, level, values } = tb.bench;
    return [scene.id, stage.seed, eye.stage === stage, level, values.shadows];
  }), ['shadows', 7, true, 'medium', 1]);
  // Sonar can be copied before the first pulse sets its interval.
  await page.evaluate(() => { location.hash = encodeURIComponent(JSON.stringify({ scene: 'sonar', values: { gap: null } })); });
  await page.waitForFunction(() => tb.bench.scene.id === 'sonar');
  await frames(page);
});

test('whoever moves throws a shadow like the prop they wear, which goes out with the lamp and which no hunter sees', async () => {
  const page = await open();
  const seen = await page.evaluate(() => {
    const { bench } = tb, { renderer } = bench, gl = renderer.gl.getContext(), wide = gl.drawingBufferWidth, high = gl.drawingBufferHeight;
    tb.start(tb.SCENES.find((s) => s.id === 'shadows'), { seed: 7 });
    const { stage, eye, region } = bench, { ground, casting } = renderer;
    // Clear floor beside one good lamp that does most of the work.
    let best = { v: 0 };
    for (const l of ground.lamps) if (l.sector === region) for (let a = 0; a < 6.28; a += 0.4) {
      const x = l.x + Math.cos(a) * 2.2, z = l.z + Math.sin(a) * 2.2, v = (ground.over(x, z)[0]?.share ?? 0) * l.power * (stage.room(x, z) > 1.4);
      if (v > best.v) best = { v, x, z, away: { x: Math.cos(a), z: Math.sin(a) } };
    }
    const { x, z, away } = best;
    /** How much floor is shaded, in square metres, and how far that lies on the side away from the lamp. */
    const moving = () => {
      if (!bench.shared.uCast.value.z) return { area: 0, off: 0 };
      const n = casting.soft.width, px = new Uint8Array(n * n * 2), { x: cx, y: cz } = bench.shared.uCast.value;
      renderer.gl.readRenderTargetPixels(casting.soft, 0, 0, n, n, px);
      let [sum, off] = [0, 0];
      for (let i = 0; i < n * n; i++) {
        const v = px[2 * i], dx = cx + ((i % n + 0.5) / n - 0.5) * 24 - x, dz = cz + ((Math.floor(i / n) + 0.5) / n - 0.5) * 24 - z;
        if (Math.hypot(dx, dz) < 4) { sum += v; off += v * (dx * away.x + dz * away.z); }
      }
      return { area: sum / 255 * (24 / n) ** 2, off: off / (sum || 1) };
    };
    const settled = () => {
      let sum = 0;
      for (let j = -40; j < 40; j++) for (let i = -40; i < 40; i++) { const at = 4 * ((Math.round(z * 10) + j) * 960 + Math.round(x * 10) + i) + 1; sum += ground.data[at] - ground.still[at]; }
      return sum / 255 * 0.01;
    };
    const watch = (watcher, body, lamps = 1) => {
      stage.things = [watcher, body];
      Object.assign(bench.values, { lamps, shadows: 1 });
      const orbit = { x, z, y: 0.4, yaw: 0.4, pitch: -0.8, dist: 5 };
      Object.assign(eye.orbit, orbit); Object.assign(eye.shown, orbit);
      const shoot = (shadows) => {
        bench.values.shadows = shadows;
        let r = 1;
        Math.random = () => (r = (r * 16807) % 2147483647) / 2147483647;
        renderer.time = 10;
        // No time passes, so nobody moves between the two pictures.
        tb.draw(0);
        const px = new Uint8Array(wide * high * 4);
        gl.readPixels(0, 0, wide, high, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
      };
      for (let i = 0; i < 40; i++) tb.draw(1 / 30);
      const [on, none] = [shoot(1), shoot(0)];
      let dark = 0;
      for (let i = 0; i < on.length; i += 4) if (none[i] + none[i + 1] + none[i + 2] - on[i] - on[i + 1] - on[i + 2] > 24) dark++;
      return { ...moving(), dark: dark / (wide * high) };
    };
    const far = { x: x + 14, z }, miner = () => stage.miner(far, { lamp: false }), hunter = () => stage.mimic(far, { native: true });
    const crate = (set) => stage.mimic({ x, z }, { kind: 1, set, yaw: 0.4 }), walker = () => stage.miner({ x, z }, { lamp: false, yaw: 0.4 });
    const out = { nobody: watch(miner(), stage.miner({ x: x + 13, z })), miner: watch(miner(), walker()), legs: watch(miner(), crate(0)), closing: watch(miner(), crate(0.98)) };
    watch(miner(), crate(1));
    out.settled = settled();
    // The emergency lamps go too, as they throw shadows of their own.
    out.blackout = watch(miner(), walker(), 0);
    out.hunter = watch(hunter(), walker());
    return out;
  });
  const { nobody, miner, legs, closing, settled, blackout, hunter } = seen, text = JSON.stringify(seen);
  for (const s of [miner, legs, closing]) {
    assert.ok(s.area > nobody.area + 0.12 && s.dark > 0.002, `each darkens the floor: ${text}`);
    assert.ok(s.off > 0.1, `on the side away from the lamp: ${text}`);
  }
  assert.ok(Math.abs(closing.area - nobody.area - settled) < 0.35 * settled, `closing up does not change the shadow: ${text}`);
  assert.ok(blackout.area < 0.05, `it goes out with the lamp: ${text}`);
  assert.equal(hunter.dark, 0, `a hunter is promised no shade: ${text}`);
});

test('the red lamps over the gate are dead until the lift is called, and then turn and light the dark', async () => {
  const page = await open();
  const look = (values, seconds = 1.5) => page.evaluate(([values, seconds]) => {
    tb.start(tb.SCENES.find((s) => s.id === 'spinners'), { values: { fog: 0, passers: false, headlamps: false, ...values } });
    const { renderer } = tb.bench, gl = renderer.gl.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, pixels = new Uint8Array(w * h * 4);
    let red = 0, turned = [];
    for (let i = 0; i < seconds * 60; i++) {
      tb.draw(1 / 60);
      if (i % 15) continue;
      turned.push(renderer.spinners.turned);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let n = 0;
      for (let k = 0; k < pixels.length; k += 4) if (pixels[k] > 60 && pixels[k] > 3 * pixels[k + 2]) n++;
      red = Math.max(red, n / (w * h));
    }
    return { red, turned: Math.max(...turned) - Math.min(...turned), lit: renderer.spinners.lit };
  }, [values, seconds]);
  const dead = await look({ summoned: false }), called = await look({ summoned: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calm = await look({ summoned: true });
  await page.emulateMedia({ reducedMotion: null });
  assert.ok(calm.turned > 0.1, 'they turn whatever the system says about motion');
  assert.deepEqual([dead.lit, dead.turned], [0, 0]);
  assert.ok(called.lit > 0.95 && called.turned > 0.1, JSON.stringify(called));
  assert.ok(called.red > dead.red + 0.05, `${dead.red} of the picture is red, and then ${called.red}`);
  // Two flashes a turn, and more than three a second can bring on a fit, whatever the dial says.
  const flashes = await page.evaluate(() => {
    tb.start(tb.SCENES.find((s) => s.id === 'spinners'), { values: { turning: 0.1, passers: false } });
    const { spinners } = tb.bench.renderer;
    for (let i = 0; i < 180; i++) tb.draw(1 / 60);
    let turns = 0;
    for (let i = 0; i < 60; i++) { const from = spinners.turned; tb.draw(1 / 60); turns += (spinners.turned - from + 1) % 1; }
    return 2 * turns;
  });
  assert.ok(flashes > 1 && flashes <= 2.6, `${flashes} flashes a second`);
});
