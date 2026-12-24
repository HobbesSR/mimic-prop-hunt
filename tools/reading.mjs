// Can a player read the light? Compares the brightness of the floor on screen with the rule it stands for.
//   node tools/reading.mjs [--side=mimic|miner] [--views=24] [seed ...]
//
// Take a bot match through one side's own eyes, with room lamps alone. Of any two spots on the floor
// in view, the one that looks darker should be darker in the rules: over the body for a hunter
// (`glare_at` in core/src/sim.rs) and at one point for a miner (`light_at`).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launch } from './browser.mjs';

/** Runs in the page. Every sample is [rule, brightness, warmth], a list for each view. */
function look({ side, seed, views, every }) {
  let r = 1;
  Math.random = () => (r = (r * 16807) % 2147483647) / 2147483647;
  mh.solo('spectate', seed);
  const { game, input, renderer } = mh, s = game.session, hive = side === 'mimic', gl = renderer.gl.getContext();
  const { sdf, light: [a, b], props } = renderer.scenery;
  renderer.setQuality('medium');
  renderer.scene.remove(renderer.hands);

  // `Light::at_height`, from the same volumes the renderer draws with.
  const split = (v, n) => { const c = Math.min(Math.max(v - 0.5, 0), n - 1.01); return [Math.floor(c), c % 1]; };
  const lamps = (x, y, z, power, floor = false) => {
    const [[i, u], [j, w], [k, v]] = [split(x / 0.5, 192), split(y / 0.85, 8), split(z / 0.5, 160)], root = Array(8).fill(0);
    for (let c = 0; c < 8; c++) {
      const [di, dj, dk] = [c & 1, c >> 1 & 1, c >> 2];
      const share = (di ? u : 1 - u) * (dj ? w : 1 - w) * (dk ? v : 1 - v), at = 4 * (i + di + 192 * (j + dj + 8 * (k + dk)));
      // Light::at interpolates energy. Light::at_height interpolates the
      // square roots stored in the texture and squares the result.
      for (let n = 0; n < 4; n++) {
        const low = a[at + n] / 255, high = b[at + n] / 255;
        root[n] += share * (floor ? low * low : low);
        root[n + 4] += share * (floor ? high * high : high);
      }
    }
    return root.reduce((sum, e, n) => sum + (floor ? e : e * e) * 1.6 * power[n], 0);
  };
  const curve = (e) => e * 1.25 * e / (e + 0.34), share = (e) => 1 - Math.exp(-1.1 * e);
  const BODY = [[0, 0.3, 0], [0, 0.9, 0], [0, 1.4, 0], [0.4, 0.6, 0], [-0.4, 0.6, 0], [0, 0.6, 0.4], [0, 0.6, -0.4]];
  const rule = hive ? (x, z, power) => share(BODY.reduce((sum, [dx, y, dz]) => sum + curve(lamps(x + dx, y, z + dz, power)), 0) / 7)
    : (x, z, power) => share(curve(lamps(x, 1.275, z, power, true)));

  const hidden = (eye, x, z, boxes) => boxes.some((o) => {
    const c = Math.cos(o.yaw), n = Math.sin(o.yaw), turn = (px, pz) => [(px - o.x) * c - (pz - o.z) * n, (px - o.x) * n + (pz - o.z) * c];
    const [[px, pz], [qx, qz]] = [turn(eye.x, eye.z), turn(x, z)];
    let near = 0, far = 1;
    for (const [p, q, lo, hi] of [[px, qx, -o.hx, o.hx], [eye.y, 0.02, o.from ?? -1, o.h], [pz, qz, -o.hz, o.hz]]) {
      if (Math.abs(q - p) < 1e-6) { if (p < lo || p > hi) return false; continue; }
      const [m, k] = [(lo - p) / (q - p), (hi - p) / (q - p)];
      near = Math.max(near, Math.min(m, k)); far = Math.min(far, Math.max(m, k));
    }
    return near < far;
  });

  const out = { views: [], error: [] };
  for (let n = 0; out.views.length < views && !s.now.outcome; n++) {
    for (let i = 0; i < every * 60 && !s.now.outcome; i++) { s.events.length = 0; s.step(input.sample()); }
    const who = s.now.actors.filter((o) => o.mimic === hive && o.alive && !o.escaped && !o.set && !o.held && !o.repelled && !o.grip);
    if (s.now.outcome || !who.length) continue;
    s.slot = who[n % who.length].slot;
    // Sim::advance measures a different set of actors each tick, just
    // before they move. At zero interpolation the view is at that position.
    do { s.step(input.sample()); } while (s.now.tick % 6 !== s.slot % 6 && !s.now.outcome);
    if (s.now.outcome) break;
    const live = s.frame(0, input), me = { ...live.actors.get(s.slot), lamp: false }, power = [...live.snap.power];
    if (!me.alive || me.escaped || me.set || me.held || me.repelled || me.grip) continue;
    const near = (list, reach) => list.some((o) => Math.hypot(o.x - me.x, o.z - me.z) < reach);
    // Where nothing else shines, this copy of the rule must agree with the game's own reading.
    if (!near(live.snap.flares, 11) && !(hive && near([...live.actors.values()].filter((o) => !o.mimic && o.lamp), 27))) {
      const told = hive ? live.snap.me.light : share(curve(live.snap.me.light));
      out.error.push(Math.abs(rule(me.x, me.z, power) - told));
    }
    const view = { ...live, events: [], snap: { ...live.snap, flares: [], mists: [] }, actors: new Map([[me.slot, me]]) };
    renderer.time = 20;
    for (let i = 0; i < 20; i++) renderer.draw(0.1, view, { yaw: me.yaw, pitch: -0.22 });
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl, pixels = new Uint8Array(w * h * 4), eye = renderer.camera.position;
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const boxes = renderer.chase.boxes.filter((o) => !o.gate);
    if (hive) boxes.push({ x: me.x, z: me.z, yaw: 0, hx: 1, hz: 1, h: 2 });
    const spots = [];
    for (let d = 1.5; d < 13; d += 0.75) for (let t = -0.7; t < 0.75; t += 0.1) {
      const x = me.x - Math.sin(me.yaw + t) * d, z = me.z - Math.cos(me.yaw + t) * d;
      if (s.game.reach(me.x, me.z, x, z) < 1 || s.game.reach(eye.x, eye.z, x, z) < 1) continue;
      const p = renderer.project(x, 0, z), px = p && Math.round(p.x * w / innerWidth), py = p && Math.round(h - 1 - p.y * h / innerHeight);
      if (!p || px < 45 || py < 45 || px > w - 45 || py > h - 45 || hidden(eye, x, z, boxes)) continue;
      const c = [0, 0, 0];
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (let k = 0; k < 3; k++) c[k] += pixels[4 * ((py + j) * w + px + i) + k] / 49;
      spots.push([rule(x, z, power), 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2], (c[0] - c[2]) / (c[0] + c[1] + c[2] + 6)]);
    }
    if (spots.length > 11) out.views.push(spots);
  }
  return out;
}

/** The share of pairs whose order on screen is the wrong way round, for a clear difference in the rules. */
export function misread(views, column, gap = 0.15) {
  let wrong = 0, pairs = 0;
  for (const spots of views) for (let i = 0; i < spots.length; i++) for (let j = 0; j < i; j++) {
    const d = spots[i][0] - spots[j][0];
    if (Math.abs(d) < gap) continue;
    pairs++;
    if ((spots[i][column] - spots[j][column]) * d <= 0) wrong++;
  }
  return { share: pairs ? wrong / pairs : 0, pairs };
}

/** One match through one side's eyes, on a page that has drawn something. */
export async function reading(page, options) {
  await page.evaluate(async () => { window.requestAnimationFrame = () => 0; await new Promise((ok) => setTimeout(ok, 60)); });
  return page.evaluate(look, { views: 24, every: 6, ...options });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ options: { side: { type: 'string' }, views: { type: 'string', default: '24' } }, allowPositionals: true });
  const seeds = positionals.length ? positionals.map(Number) : [7, 21, 33, 51], sides = values.side ? [values.side] : ['mimic', 'miner'];
  const { open, problems, close } = await launch({ width: 960, height: 540 });
  try {
    const found = { mimic: [], miner: [] }, queue = sides.flatMap((side) => seeds.map((seed) => ({ side, seed }))).values();
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (const { side, seed } of queue) {
        const page = await open('&seed=7');
        await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
        found[side].push(await reading(page, { side, seed, views: +values.views }));
        await page.close();
      }
    }));
    const percent = (x) => `${(100 * x).toFixed(1)}%`;
    for (const side of sides) {
      const views = found[side].flatMap((r) => r.views), error = Math.max(0, ...found[side].flatMap((r) => r.error));
      const { share, pairs } = misread(views, 1);
      console.log(`${side}: ${views.length} views, ${pairs} pairs. Darker on screen but brighter in the rules ${percent(share)}. Cooler but brighter ${percent(misread(views, 2).share)}. This copy of the rule is within ${error.toFixed(3)}.`);
    }
  } finally {
    await close();
  }
  for (const p of new Set(problems)) console.log(p.slice(0, 400));
}
