// The test bed: every scene in more than one mine, and hands that need no mouse button.
import assert from 'node:assert/strict';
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

test('every scene can be set in any mine, on open ground and in plain sight', async () => {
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
      out.push({ id: scene.id, seed, light: light / pixels.length * 4, stuck: bench.stage.things.filter((t) => bench.stage.game.reach(t.x, t.z, t.x + 0.12, t.z) < 1).map((t) => t.name) });
    }
    return out;
  });
  for (const { id, seed, light, stuck } of seen) {
    // By sound alone there is little to see before the first pulse, and by one lamp only what it points at.
    assert.ok(light > ({ sonar: 0.001, gleam: 0.001, blackout: 0.06, lamp: 0.06, cradle: 0.06 }[id] ?? 0.15), `${id} in mine ${seed} shows something: ${light}`);
    assert.deepEqual(stuck, [], `nothing in ${id} in mine ${seed} is inside the rock`);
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

test('a link brings back the same view, and dials left behind go back to the game’s own', async () => {
  const page = await open();
  await start(page, 'hurt', { region: 2, seed: 21 });
  await page.evaluate(() => { const { bench } = tb; bench.values.lamps = 0.3; bench.eye.turn(200, 40); bench.stage.place(bench.stage.things[2], bench.stage.me.x, bench.stage.me.z); tb.draw(0.016); });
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
