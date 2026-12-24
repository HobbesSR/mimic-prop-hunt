// What does a headlamp show? How far a hunter in a dark room stands out on a miner's screen, by its
// angle from the beam and its distance, with the lamp on and off.
//   node tools/sighting.mjs [--spots=5] [--red=0.4] [--shell=2] [--far=2.5,4,6,8.5] [seed ...]
//
// The figure is how much the hunter changes the picture where it stands, for each pixel and colour,
// out of 255. About 1 can be found by somebody who knows where to look, and 5 catches the eye.
// Without `--shell`, a kind of prop, the hunter is bare. `Sim::miner_sees` in core/src/sim.rs is the rule that stands for it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launch } from './browser.mjs';

const TURN = [0, 8, 16, 24, 32, 40];

/** Runs in the page. For each place: [far][turn] → [with the lamp, without]. */
function look({ seed, spots, red, shell, FAR, TURN }) {
  let r = seed;
  const dice = () => (r = (r * 16807) % 2147483647) / 2147483647;
  mh.solo('miner', seed);
  const { game, input, renderer } = mh, live = game.session.frame(1 / 60, input), { props, stations } = renderer.scenery;
  renderer.setQuality('medium');
  renderer.scene.remove(renderer.hands);
  const me = live.actors.get(live.snap.slot), core = game.session.game, reach = FAR.at(-1) + 1;
  const snap = { ...live.snap, power: live.snap.power.map((_, i) => (i === 6 ? red : 0)), disguised: [], flares: [], mists: [], clouds: [] };
  const [w, h] = [640, 360], screen = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const shoot = (from, yaw, pitch, lamp, hunter) => {
    let n = 1;
    Math.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const there = new Map([[me.slot, { ...me, ...from, vx: 0, vz: 0, yaw, pitch, lamp }]]);
    if (hunter) there.set(99, hunter);
    for (let i = 0; i < 8; i++) { renderer.time = 10; renderer.draw(0.08, { snap, actors: there, events: [] }, { yaw, pitch }); }
    screen.drawImage(renderer.gl.domElement, 0, 0, w, h);
    return screen.getImageData(0, 0, w, h).data;
  };
  const out = [];
  for (let tries = 0; out.length < spots && tries < 20000; tries++) {
    const x = 2 + dice() * 92, z = 2 + dice() * 76, t = dice() * 2 * Math.PI, [dx, dz] = [-Math.sin(t), -Math.cos(t)];
    // An empty lane, so that only the turn of the head and the distance change.
    const near = (o, room) => { const s = Math.max(-1, Math.min(reach, (o.x - x) * dx + (o.z - z) * dz)); return Math.hypot(x + dx * s - o.x, z + dz * s - o.z) < room; };
    if (core.reach(x, z, x + dx * reach, z + dz * reach) < 1 || props.some((o) => near(o, 1.2)) || stations.some((o) => near(o, 1.6))) continue;
    if ([0.5, -0.5].some((k) => core.reach(x + dz * k, z - dx * k, x + dz * k + dx * reach, z - dx * k + dz * reach) < 1)) continue;
    out.push(FAR.map((far) => TURN.map((turn) => [true, false].map((lamp) => {
      const yaw = t + turn * Math.PI / 180, pitch = Math.atan2(-0.8, far);
      const hunter = { ...me, slot: 99, mimic: true, kind: Math.max(shell, 0), native: shell < 0, strain: 0, set: 0, grip: 0, partner: -1, exposure: 0, lamp: false, yaw: t + 2.6, body: t + 2.6, pitch: 0, x: x + dx * far, z: z + dz * far, vx: 0, vz: 0 };
      const empty = shoot({ x, z }, yaw, pitch, lamp).slice(), shot = shoot({ x, z }, yaw, pitch, lamp, hunter);
      const at = renderer.project(hunter.x, 0.75, hunter.z), half = 420 / far / 2;
      const [cx, cy] = [at.x * w / innerWidth, at.y * h / innerHeight];
      let sum = 0, count = 0;
      for (let j = Math.max(0, Math.round(cy - half)); j < Math.min(h, cy + half); j++) for (let i = Math.max(0, Math.round(cx - half)); i < Math.min(w, cx + half); i++) {
        for (let k = 0; k < 3; k++) sum += Math.abs(shot[4 * (j * w + i) + k] - empty[4 * (j * w + i) + k]);
        count += 3;
      }
      return count ? sum / count : 0;
    }))));
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ options: { spots: { type: 'string', default: '5' }, red: { type: 'string', default: '0.4' }, shell: { type: 'string', default: '-1' }, far: { type: 'string', default: '2.5,4,6,8.5' } }, allowPositionals: true });
  const FAR = values.far.split(',').map(Number);
  const seeds = positionals.length ? positionals.map(Number) : [7, 19, 33], { open, close } = await launch({ width: 960, height: 540 });
  try {
    // A page for each mine, side by side.
    const places = (await Promise.all(seeds.map(async (seed) => {
      const page = await open('&seed=7');
      await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
      await page.evaluate(async () => { window.requestAnimationFrame = () => 0; await new Promise((ok) => setTimeout(ok, 60)); });
      return page.evaluate(look, { seed, spots: +values.spots, red: +values.red, shell: +values.shell, FAR, TURN });
    }))).flat();
    const middle = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
    console.log(`${places.length} places, red lamps at ${values.red}. How much a hunter changes the picture, median: lamp on (lamp off)`);
    console.log(`${'metres'.padEnd(8)}${TURN.map((d) => `${d}°`.padStart(14)).join('')}`);
    FAR.forEach((far, i) => console.log(`${String(far).padEnd(8)}${TURN.map((_, j) => { const [on, off] = [0, 1].map((k) => middle(places.map((p) => p[i][j][k])).toFixed(1)); return `${on} (${off})`.padStart(14); }).join('')}`));
  } finally {
    await close();
  }
}
