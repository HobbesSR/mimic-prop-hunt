// What the light may and may not tell: never that a prop is a mimic. Where it is dark is in reading.test.mjs.
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { DISGUISED, GRIP, HELD, KINDS } from '../../web/src/core.js';
import { browser } from './page.mjs';

const { test, ready } = await browser();

function diagnosis({ ordinary, copies, second }) {
  if (!ordinary.differs && !copies.differs && second.differs) return 'possible tell, copy differs both times';
  if (!ordinary.differs && copies.differs && !second.differs) return 'one-off in the first copy';
  if (ordinary.differs && !copies.differs && !second.differs) return 'one-off in the first ordinary render';
  return 'unsettled';
}

async function reportDifferences(differences) {
  const shots = new URL('../../.shots/', import.meta.url);
  await mkdir(shots, { recursive: true });
  const folder = await mkdtemp(new URL('settled-', shots));
  const lines = [];
  for (const difference of differences) {
    const { light, kind, first, second, ordinary, copies, pictures } = difference;
    const prop = KINDS[kind].name;
    for (const [which, png] of Object.entries(pictures)) {
      await writeFile(join(folder, `${light}-${prop}-${which}.png`), Buffer.from(png, 'base64'));
    }
    lines.push(`${light}, ${prop} (${diagnosis(difference)}). Largest channel differences: `
      + `first pair ${first.worst} (${first.seen} over 12), second pair ${second.worst}, `
      + `ordinary renders ${ordinary.worst}, copies ${copies.worst}, `
      + `first ordinary to second copy ${difference.firstToSecond}, second ordinary to first copy ${difference.secondToFirst}.`);
  }
  assert.fail(`${lines.join('\n')}\nPictures in ${folder}`);
}

test('a settled mimic is drawn exactly like the prop it copies, by the lamps, by your own and by a flare', async () => {
  const page = await ready('&seed=7');
  const found = await page.evaluate(async (CRADLE) => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    mh.solo('miner', 7);
    const { game, input, renderer } = mh, { game: core } = game.session, { scenery } = renderer, gl = renderer.gl.getContext();
    const live = game.session.frame(1 / 60, input), me = { ...live.actors.get(live.snap.slot), lamp: false };
    // One of each kind a hunter can copy, with a clear place to stand and look at it. Every other one that opens is open.
    const picks = new Map();
    scenery.props.forEach((p, h) => {
      if (picks.has(p.kind) || p.kind === CRADLE) return;
      for (let k = 0; k < 8; k++) {
        const t = k * Math.PI / 4 + 0.3, [x, z] = [p.x + Math.sin(t) * 2.4, p.z + Math.cos(t) * 2.4];
        const clear = core.reach(x, z, p.x, p.z) === 1 && !scenery.props.some((o) => o !== p && Math.hypot(o.x - x, o.z - z) < 1.1);
        if (clear) { picks.set(p.kind, { ...p, h, open: h % 2 === 1, free: { x, y: 1.6, z, yaw: t, pitch: -0.32, fov: 62 } }); return; }
      }
    });
    const list = [...picks.values()], used = live.snap.used.map((u, h) => list.find((p) => p.h === h)?.open ?? u);
    const away = scenery.props.map((p, h) => (list.some((o) => o.h === h) ? { ...p, x: -40, z: -40 } : p));
    const shoot = (props, disguised, by) => {
      const dark = by !== 'lamps', own = by === 'own';
      let r = 1;
      Math.random = () => (r = (r * 16807) % 2147483647) / 2147483647;
      renderer.load({ ...scenery, props }, core);
      const snap = { ...live.snap, used, disguised, ...(dark ? { power: live.snap.power.map((p, i) => (i === 6 ? p : 0)) } : {}) };
      // They settle on a floor that has been drawn, as in a match.
      renderer.draw(0.1, { snap: { ...snap, disguised: [] }, actors: new Map([[me.slot, me]]), events: [] }, { free: { ...list[0].free, lamp: own } });
      return list.map((p) => {
        // The headlamp trails the head. Let it catch up.
        // A flare to one side, and a friend's lamp over the shoulder.
        const by = (turn, far) => ({ x: p.x + Math.sin(p.free.yaw + turn) * far, z: p.z + Math.cos(p.free.yaw + turn) * far });
        const loose = dark && !own, flares = loose ? [{ ...by(1.3, 1.5), y: 0.05, left: 20, strength: 1 }] : [];
        const friend = { ...me, ...by(0.7, 3.4), lamp: true, yaw: p.free.yaw + 0.7, pitch: -0.3, vx: 0, vz: 0 };
        for (let i = 0; i < 6; i++) {
          if (loose) renderer.time = 10;
          renderer.draw(0.1, { snap: { ...snap, flares }, actors: new Map([[me.slot, loose ? friend : me]]), events: [] }, { free: { ...p.free, lamp: own } });
        }
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      });
    };
    const copies = list.map((p, i) => ({ handle: 1100 + i, kind: p.kind, tint: p.tint, used: p.open, x: p.x, z: p.z, yaw: p.yaw, tag: 0 }));
    const apart = (a, b) => {
      let worst = 0, seen = 0;
      for (let k = 0; k < a.length; k++) {
        const d = Math.abs(a[k] - b[k]);
        worst = Math.max(worst, d);
        if (d > 12) seen++;
      }
      return { worst, seen, differs: worst > 1 };
    };
    const picture = pixels => {
      const canvas = document.createElement('canvas');
      canvas.width = gl.drawingBufferWidth;
      canvas.height = gl.drawingBufferHeight;
      const ctx = canvas.getContext('2d'), image = ctx.createImageData(canvas.width, canvas.height);
      // WebGL gives us the bottom row first.
      const row = canvas.width * 4;
      for (let y = 0; y < canvas.height; y++) {
        image.data.set(pixels.subarray(y * row, (y + 1) * row), (canvas.height - 1 - y) * row);
      }
      ctx.putImageData(image, 0, 0);
      return canvas.toDataURL().split(',')[1];
    };
    return ['lamps', 'own', 'flare'].map((by) => {
      const real = shoot(scenery.props, [], by), disguised = shoot(away, copies, by);
      const differences = [];
      let again;
      for (const [i, prop] of list.entries()) {
        const first = apart(real[i], disguised[i]);
        if (!first.differs) continue;
        // The first pair has failed. Repeat both sets in order to see which picture changed.
        again ??= { real: shoot(scenery.props, [], by), disguised: shoot(away, copies, by) };
        const secondReal = again.real[i], secondCopy = again.disguised[i];
        differences.push({
          light: by === 'own' ? 'headlamp' : by, kind: prop.kind, first,
          second: apart(secondReal, secondCopy),
          ordinary: apart(real[i], secondReal),
          copies: apart(disguised[i], secondCopy),
          firstToSecond: apart(real[i], secondCopy).worst,
          secondToFirst: apart(secondReal, disguised[i]).worst,
          pictures: {
            'ordinary-1': picture(real[i]), 'copy-1': picture(disguised[i]),
            'ordinary-2': picture(secondReal), 'copy-2': picture(secondCopy),
          },
        });
      }
      const missing = shoot(away, [], by).map((shot, i) => apart(real[i], shot).seen);
      return { differences, missing };
    });
  }, KINDS.findIndex((k) => k.name === 'cell cradle'));
  await page.close();
  const differences = found.flatMap(f => f.differences);
  if (differences.length) await reportDifferences(differences);
  const [lit, dark, loose] = found.map(f => f.missing);
  assert.ok(lit.length > 10, 'most kinds of prop were found');
  assert.ok(lit.every((n, i) => n + dark[i] > 400), `every prop is in one of its pictures: ${lit} and ${dark}`);
  assert.ok(loose.every((n) => n > 400), `and in the one by a flare: ${loose}`);
});

test('a moving lid bends a grapple the same way for a real cart, a copy and a private listing', async () => {
  const page = await ready('&seed=7');
  await page.setViewportSize({ width: 640, height: 360 });
  const { lids, copy, privateList, shut } = await page.evaluate(async ({ grip, held, cradle, kind, handle }) => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    mh.solo('miner', 7);
    const { game, input, renderer } = mh, { game: core } = game.session;
    const { scenery } = renderer, gl = renderer.gl.getContext();
    const live = game.session.frame(1 / 60, input);
    // The loaded cart catch from morph.test, in the Shaft with a third miner looking on.
    const me = { ...live.actors.get(0), slot: 0, lamp: false, x: 48, z: 17.6, yaw: 0, pitch: -0.21, vx: 0, vz: 0 };
    const victim = { ...me, slot: 1, x: 48.82, z: 14.69, yaw: -11.08, pitch: -0.42, held };
    const hunter = { ...me, slot: 5, x: 46.98, z: 14.53, yaw: -1.62, body: -1.95, pitch: 0, grip, partner: 1,
      mimic: true, kind: 0, native: false, set: 0, used: true, strain: 1, exposure: 0, tint: 2 };
    const actors = new Map([[0, me], [1, victim], [5, hunter]]);
    const fixed = scenery.props.filter((p) => p.kind === cradle);
    const reference = [];
    function run({ handle, outline = false, shut = false } = {}) {
      let seed = 1;
      Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      const cart = { kind, x: 48, z: 14.4, yaw: -1.66, tint: 0, tag: 0, handle, used: false };
      const props = handle ? fixed : [...fixed, cart];
      const snap = { ...live.snap, used: props.map(() => 0), disguised: handle ? [cart] : [] };
      renderer.load({ ...scenery, props, outline }, core);
      const mismatches = [];
      // Let the catch settle, then open the lid all the way and shut it again.
      for (let i = -44; i <= (shut ? 2 : 36); i++) {
        cart.used = !shut && i > 0 && i <= 18;
        if (!handle) snap.used[fixed.length] = Number(cart.used);
        hunter.gripT = 0.21 + Math.max(0, i) / 6.2 / 60;
        renderer.draw(1 / 60, { snap, actors, events: [] }, { yaw: me.yaw, pitch: me.pitch });
        if (i < 0) continue;
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const arms = renderer.bodies.get('5').grasp.skin.mesh.geometry.attributes.position.array;
        const lid = renderer.props[kind].userData.state.getY(0);
        if (!handle && !shut) {
          reference.push({ pixels, arms: arms.slice(), lid });
          continue;
        }
        const other = reference[i];
        const bent = arms.some((v, j) => v !== other.arms[j]);
        let worst = 0;
        for (let j = 0; j < pixels.length; j++) worst = Math.max(worst, Math.abs(pixels[j] - other.pixels[j]));
        if (lid !== other.lid || bent || worst > 1) mismatches.push({ frame: i, lid, bent, worst });
      }
      return mismatches;
    }
    run();
    // In a private match every movable prop comes in this list under an opaque handle.
    return {
      lids: reference.map((f) => f.lid), copy: run({ handle }),
      privateList: run({ handle: 8247, outline: true }), shut: run({ shut: true }),
    };
  }, {
    grip: GRIP.grapple, held: HELD.grappled, handle: DISGUISED + 6,
    kind: KINDS.findIndex((k) => k.name === 'ore cart'), cradle: KINDS.findIndex((k) => k.name === 'cell cradle'),
  });
  await page.close();
  assert.deepEqual([lids[0], lids[18], lids[36]], [0, 1, 0]);
  for (let i = 1; i <= 18; i++) {
    assert.ok(lids[i] > lids[i - 1] && lids[i + 18] < lids[i + 17], `the lid moves both ways on step ${i}`);
  }
  assert.ok(shut.some((f) => f.bent && f.worst > 12), 'keeping the lid shut changes the arms and the picture');
  assert.deepEqual(copy, [], "the arms and the watching miner's picture match on every frame");
  assert.deepEqual(privateList, [], 'the private list follows the same moving lid');
});

test('the shadow of a prop goes out with the lamp that throws it', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    mh.solo('miner', 7);
    const { game, input, renderer } = mh, live = game.session.frame(1 / 60, input), { data, light, alarm } = renderer.ground, gl = renderer.gl.getContext();
    const me = { ...live.actors.get(live.snap.slot), lamp: false }, still = data.slice(), wide = 960, dot = (x, z) => 4 * (Math.floor(z * 10) * wide + Math.floor(x * 10));
    const tile = (x, z) => Math.floor(z * 2) * 192 + Math.floor(x * 2);
    // A station can stand between the camera and the sample. Keep the
    // whole two-metre sightline clear of the tool wall and its fittings.
    const clear = (x, z) => renderer.scenery.props.every((p) => Math.hypot(p.x - x, p.z - z) > 1.3)
      && renderer.scenery.stations.every((s) => Math.hypot(s.x - x, s.z - z) > 2.1);
    // Open floor in the shade of a room's own lamp, well clear of what throws it, with no red light on it.
    // Somewhere two metres off has to have a clear view of it.
    const from = (x, z) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [x + Math.sin(k * 0.785) * 2, z + Math.cos(k * 0.785) * 2, k * 0.785]).find(([a, b]) => game.session.game.reach(a, b, x, z) === 1 && clear(a, b));
    let best = null;
    for (let z = 2; z < 78; z += 0.3) for (let x = 2; x < 94; x += 0.3) {
      const score = data[dot(x, z) + 1] * light[tile(x, z)];
      if (data[dot(x, z) + 2] === 0 && alarm[tile(x, z)] < 0.02 && score > (best?.score ?? 0) && clear(x, z) && from(x, z)) best = { score, x, z, region: data[dot(x, z) + 3] };
    }
    const at = from(best.x, best.z);
    const read = (on, shaded) => {
      data.set(still);
      if (!shaded) for (let i = 0; i < data.length; i += 4) data[i + 1] = data[i + 2] = 0;
      renderer.scene.traverse((o) => { const u = o.material?.uniforms?.tFloorAo; if (u?.value) u.value.needsUpdate = true; });
      const snap = { ...live.snap, power: live.snap.power.map((_, i) => (i === best.region && !on ? 0 : 1)), disguised: [], flares: [], mists: [] };
      for (let i = 0; i < 40; i++) { renderer.time = 10; renderer.draw(0.05, { snap, actors: new Map([[me.slot, { ...me, x: 5, z: 5 }]]), events: [] }, { free: { x: at[0], y: 1.8, z: at[1], yaw: at[2], pitch: -0.72, fov: 62 } }); }
      const p = renderer.project(best.x, 0, best.z), px = new Uint8Array(4 * 81);
      gl.readPixels(Math.round(p.x * gl.drawingBufferWidth / innerWidth) - 4, Math.round((1 - p.y / innerHeight) * gl.drawingBufferHeight) - 4, 9, 9, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px.reduce((sum, v, i) => sum + (i % 4 < 3 ? v : 0), 0) / 243;
    };
    return { lit: [read(true, true), read(true, false)], dark: [read(false, true), read(false, false)] };
  });
  assert.ok(seen.lit[0] < 0.85 * seen.lit[1], `the prop shades the floor: ${seen.lit}`);
  assert.ok(Math.abs(seen.dark[0] - seen.dark[1]) < 0.5, `and leaves nothing in a blackout: ${seen.dark}`);
  await page.close();
});

test('a hunter down the passage stands out as much on every level of graphics', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    mh.solo('miner', 7);
    const { game, input, renderer } = mh, live = game.session.frame(1 / 60, input);
    const me = { ...live.actors.get(live.snap.slot), x: 48, z: 24, lamp: true };
    // Put the same roaming hunter at each distance, whatever the real hunters are doing.
    const hunter = { ...me, slot: 99, mimic: true, kind: 2, native: false, set: 0, grip: 0, partner: -1, exposure: 0, lamp: false, yaw: 0.4, body: 0.4, pitch: 0, x: 48.3, vx: 0, vz: 0 };
    // One size for every level, as the screen makes of them.
    const [w, h] = [640, 360], screen = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    const snap = { ...live.snap, power: live.snap.power.map((p, i) => (i === 6 ? p : 0)), disguised: [], flares: [] };
    const shoot = (far) => {
      let r = 1;
      Math.random = () => (r = (r * 16807) % 2147483647) / 2147483647;
      const there = new Map([[me.slot, me]]);
      if (far) there.set(99, { ...hunter, z: me.z + far });
      for (let i = 0; i < 9; i++) { renderer.time = 10; renderer.draw(0.05, { snap, actors: there, events: [] }, { yaw: Math.PI, pitch: -0.05 }); }
      screen.drawImage(renderer.gl.domElement, 0, 0, w, h);
      return screen.getImageData(0, 0, w, h).data;
    };
    const out = {};
    for (const level of ['low', 'laptop', 'medium', 'high']) {
      renderer.setQuality(level);
      const empty = shoot(0);
      out[level] = [10, 16, 24].map((far) => {
        const shot = shoot(far), at = renderer.project(48.3, 0.8, me.z + far), [x, y, half] = [at.x * w / innerWidth, at.y * h / innerHeight, 450 / far].map(Math.round);
        let sum = 0;
        for (let j = y - half; j < y + half; j++) for (let i = x - half; i < x + half; i++) for (let k = 0; k < 3; k++) sum += Math.abs(shot[4 * (j * w + i) + k] - empty[4 * (j * w + i) + k]);
        return sum / (12 * half * half);
      });
    }
    return out;
  });
  assert.ok(seen.medium.every((d) => d > 1), `there is a hunter to see: ${seen.medium}`);
  for (const [level, by] of Object.entries(seen)) by.forEach((d, i) => assert.ok(Math.abs(d / seen.medium[i] - 1) < 0.15, `${level} shows ${JSON.stringify(seen)}`));
  await page.close();
});

test('a hunter sees the dark cold and miners warm, and its pulse finds them where no other sound would', async () => {
  // A mine with nothing standing in the first eighteen metres of the trunk.
  const page = await ready('&seed=8');
  const seen = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    mh.solo('mimic', 8);
    const { game, input, renderer } = mh;
    // The hive first gets a miner to light when the cage reaches the Shaft.
    while (game.session.now.landingIn) game.session.step(input.sample());
    const live = game.session.frame(1 / 60, input), gl = renderer.gl.getContext();
    const hunter = { ...live.actors.get(live.snap.slot), x: 48, z: 24, kind: 0, native: false, set: 0, exposure: 0, vx: 0, vz: 0 };
    const walker = { ...live.actors.get(0), slot: 100, x: 46.9, yaw: 0, vx: 0, vz: 0, lamp: false };
    const snap = { ...live.snap, power: live.snap.power.map(() => 0), disguised: [], flares: [], mists: [] };
    // Red less blue, on the miner's chest and on open floor.
    const look = (set, far, frames) => {
      const view = { snap: { ...snap, me: { ...snap.me, set, prey: -1, ringing: 0, daze: 0 } }, actors: new Map([[hunter.slot, { ...hunter, set }], [100, { ...walker, z: hunter.z + far }]]), events: [] };
      for (let i = 0; i < frames; i++) renderer.draw(1 / 60, view, { yaw: Math.PI, pitch: -0.045 });
      return [[46.9, 1.1, hunter.z + far], [46, 0, hunter.z + 3]].map((p) => {
        const at = renderer.project(...p), px = new Uint8Array(100);
        gl.readPixels(Math.round(at.x * gl.drawingBufferWidth / innerWidth) - 2, Math.round((1 - at.y / innerHeight) * gl.drawingBufferHeight) - 2, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px.reduce((sum, v, i) => sum + (i % 4 === 0 ? v : i % 4 === 2 ? -v : 0), 0) / 25;
      });
    };
    const far = 18;
    const out = { dark: look(0, 5, 150), distance: Math.hypot(walker.x - hunter.x, far) };
    look(1, far, 90);
    const pulse = (by) => { renderer.pings.length = 0; renderer.react({ what: 'sonar', a: by, b: 33, x: hunter.x, z: hunter.z }, { snap }); return look(1, far, 42); };
    out.own = pulse(hunter.slot);
    out.other = pulse(hunter.slot + 1);
    // How far each sound shows a set hunter anything, at its loudest.
    out.reach = {};
    for (const what of [
      'footstep', 'falseStep', 'motor', 'landed', 'gate', 'heartbeat', 'rummage', 'draw', 'pick', 'skitter',
      'spray', 'snare', 'grapple', 'planted', 'bloom', 'sporeHit', 'rupture', 'sealed', 'made', 'sabotage',
    ]) {
      renderer.pings.length = 0;
      renderer.react({ what, a: hunter.slot + 1, b: 1, x: 0, z: 0 }, { snap });
      out.reach[what] = renderer.pings[0].range;
    }
    return out;
  });
  const [body, floor] = seen.dark;
  assert.ok(body > 30 && floor < -10, `a warm miner in a cold room: ${seen.dark}`);
  assert.ok(seen.own[0] > 20 && seen.other[0] < 0, `the sender alone hears a body ring: ${seen.own} and ${seen.other}`);
  for (const [what, range] of Object.entries(seen.reach)) {
    assert.ok(range < seen.distance, `${what} reaches ${range} metres and the miner is ${seen.distance} metres away`);
  }
  await page.close();
});

test('sonar leaves a stationary miner through rock across the mine, then fades and clears with its viewer', async () => {
  const page = await ready('&seed=8');
  const seen = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    mh.solo('mimic', 8);
    const { game, input, renderer } = mh, live = game.session.frame(1 / 60, input);
    const hunter = { ...live.actors.get(live.snap.slot), x: 48, z: 7, set: 1, vx: 0, vz: 0, alive: true };
    const print = { x: 48, z: 77, yaw: 0.35, crouch: false, life: 1 };
    const snap = { ...live.snap, outcome: 0, me: { ...live.snap.me, set: 1, ringing: 0, daze: 0 }, sonarPrints: [] };
    const view = { snap, actors: new Map([[hunter.slot, hunter]]), events: [] };
    const look = { yaw: Math.PI, pitch: 0 };
    // A solid cross-passage screens the return, even in a seed with an open trunk.
    let back;
    renderer.scene.traverse((mesh) => {
      if (mesh.geometry?.type === 'BoxGeometry' && mesh.material?.isMeshBasicMaterial) back = mesh;
    });
    const wall = back.clone(false);
    wall.geometry = new back.geometry.constructor(12, 6, 1);
    wall.material = back.material.clone();
    wall.material.color.setHex(0x12101b);
    wall.rotation.set(0, 0, 0);
    wall.scale.setScalar(1);
    wall.position.set(48, 2, 24);
    renderer.scene.add(wall);
    const gl = renderer.gl.getContext(), out = {};
    const read = () => {
      const at = renderer.project(print.x, 1, print.z);
      const scale = gl.drawingBufferHeight / innerHeight;
      const w = Math.ceil(48 * scale), h = Math.ceil(80 * scale), pixels = new Uint8Array(w * h * 4);
      gl.readPixels(Math.round(at.x * scale - w / 2), Math.round((innerHeight - at.y) * scale - h / 2), w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const difference = (a, b) => {
      let total = 0, changed = 0;
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        total += d;
        if (d > 25) changed++;
      }
      return { total, changed };
    };
    for (const quality of ['low', 'medium']) {
      renderer.setQuality(quality);
      snap.sonarPrints = [];
      for (let i = 0; i < 60; i++) renderer.draw(1 / 60, view, look);
      renderer.draw(0, view, look);
      const empty = read();
      snap.sonarPrints = [print];
      renderer.draw(0, view, look);
      const bright = difference(empty, read());
      snap.sonarPrints = [{ ...print, life: 0.03 }];
      renderer.draw(0, view, look);
      out[quality] = { bright, faded: difference(empty, read()) };
    }
    snap.sonarPrints = [print];
    renderer.draw(0, view, look);
    const before = renderer.sonarPrints.scene.children[0].position.toArray();
    // A live miner's new position has no bearing on the captured return.
    view.actors.set(100, { ...live.actors.get(0), slot: 100, x: 30, z: 40 });
    renderer.draw(0, view, look);
    out.frozen = { before, after: renderer.sonarPrints.scene.children[0].position.toArray() };
    // A seek can replace a whole wave without an empty frame in between.
    const pool = renderer.sonarPrints.scene.children;
    const first = pool[0];
    snap.sonarPrints = [{ ...print, hit: 12, z: 60 }];
    renderer.draw(0, view, look);
    out.reused = pool.length === 1 && first.visible && first.position.z === 60;
    const visible = () => renderer.sonarPrints.scene.children.some((mesh) => mesh.visible);
    const check = (patch, camera = look) => {
      renderer.draw(0, { ...view, ...patch }, camera);
      return visible();
    };
    out.roaming = check({ actors: new Map([[hunter.slot, { ...hunter, set: 0 }]]) });
    out.miner = check({ snap: { ...snap, slot: 100 } });
    out.dead = check({ actors: new Map([[hunter.slot, { ...hunter, alive: false }]]) });
    out.outcome = check({ snap: { ...snap, outcome: 1 } });
    out.outside = check({}, { ...look, free: { x: 48, y: 2, z: 18, yaw: Math.PI, pitch: 0 } });
    out.expired = check({ snap: { ...snap, sonarPrints: [{ ...print, life: 0 }] } });
    out.missing = check({ snap: { ...snap, sonarPrints: undefined } });
    out.seat = check({ snap: { ...snap, slot: 100, sonarPrints: [] } });
    wall.geometry.dispose();
    wall.material.dispose();
    renderer.scene.remove(wall);
    return out;
  });
  for (const quality of ['low', 'medium']) {
    const { bright, faded } = seen[quality];
    assert.ok(bright.changed > 20, `a helmet and shoulders survive rock at 70 metres on ${quality}: ${JSON.stringify(bright)}`);
    assert.ok(faded.total < bright.total * 0.2, `the return fades in place on ${quality}: ${JSON.stringify(seen[quality])}`);
  }
  assert.deepEqual(seen.frozen.before, seen.frozen.after);
  assert.ok(seen.reused, 'reuse an expired impression on the frame its replacement arrives');
  for (const state of ['roaming', 'miner', 'dead', 'outcome', 'outside', 'expired', 'missing', 'seat']) {
    assert.equal(seen[state], false, `no sonar print in ${state}`);
  }
  await page.close();
});

test('nothing on moving skin or in a miner’s view breaks the picture', async () => {
  const page = await ready('&seed=7');
  const broken = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    // Keep the dense cluster of spray particles in front of the hunter.
    let r = 4;
    Math.random = () => (r = (r * 16807) % 2147483647) / 2147483647;
    mh.solo('spectate', 7);
    const { game, input, renderer } = mh, s = game.session, step = () => { s.events.length = 0; s.step(input.sample()); };
    for (let i = 0; i < 1500; i++) step();
    let bad = 0, frames = 0, movingHunter = false, miner = false;
    for (let turn = 0; turn < 6; turn++) {
      // Pick the camera from the hive's view. A miner may see none of the moving hunters.
      s.slot = s.game.miners;
      step();
      const hunt = turn % 3 > 0;
      const free = s.now.actors.filter((a) => a.mimic === hunt && a.alive && !a.set && !a.held);
      if (free.length) s.slot = free[turn % free.length].slot;
      // Its skin only folds while it moves.
      for (let i = 0; i < 100; i++) {
        step();
        const view = s.frame(1 / 60, input), me = view.actors.get(s.slot);
        renderer.draw(1 / 60, view, { yaw: me.yaw, pitch: me.pitch });
        if (i < 60 || i % 10) continue;
        movingHunter ||= me.mimic && !me.set && Math.hypot(me.vx, me.vz) > 0;
        miner ||= !me.mimic;
        const { width, height } = renderer.post.scene, pixels = new Uint16Array(width * height * 4);
        renderer.gl.readRenderTargetPixels(renderer.post.scene, 0, 0, width, height, pixels);
        // Half floats. The first bit makes a colour less than nothing, and from 0x4d00 it is over 20,
        // which no lamp is, or infinite, or not a number. A few of either and the bloom makes a flare.
        for (const v of pixels) if (v > 0x8000 || (v & 0x7fff) >= 0x4d00) bad++;
        frames++;
      }
    }
    return { bad, frames, movingHunter, miner };
  });
  assert.deepEqual(broken, { bad: 0, frames: 24, movingHunter: true, miner: true });
  await page.close();
});
