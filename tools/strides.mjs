// Strips of a miner in motion, frame by frame: node tools/strides.mjs [--every=4] [--frames=10] [move ...]
// Run `npm run build` first. Each move is stepped at 60 Hz in the test bed's mine and tiled from two sides into .shots/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { KIT, TOOL } from '../web/src/core.js';
import { launch } from './browser.mjs';

/**
 * Metres a second ahead and to the right, and which way the miner looks, `t` seconds after a second and
 * a half to settle. `kit` and `core` are what they wear and carry.
 */
const MOVES = {
  rest: { at: () => ({}), every: 24 },
  stroll: { at: () => ({ ahead: 1.3 }), every: 6 },
  walk: { at: () => ({ ahead: 3.1 }) },
  run: { at: () => ({ ahead: 4.75 }), every: 3 },
  creep: { at: () => ({ ahead: 1.55, crouch: true }), every: 6 },
  strafe: { at: () => ({ right: 3.1 }) },
  back: { at: () => ({ ahead: -3.1 }) },
  slant: { at: () => ({ ahead: 2.2, right: 2.2 }) },
  start: { at: (t) => ({ ahead: t > 0 ? 3.1 : 0 }) },
  stop: { at: (t) => ({ ahead: t < 0.05 ? 4.75 : 0 }), every: 5 },
  turn: { at: (t) => ({ yaw: 1.9 * Math.min(1, Math.max(0, t / 0.35)) }), every: 5 },
  spin: { at: (t) => ({ yaw: 2.4 * Math.max(0, t) }), every: 6 },
  corner: { at: (t) => ({ ahead: 3.1, yaw: 1.57 * Math.min(1, Math.max(0, t / 0.3)) }) },
  carry: { at: () => ({ ahead: 2.2 }), core: true },
  cell: { at: () => ({}), core: true, every: 24 },
  pack: { at: () => ({}), kit: KIT.drill, every: 24 },
  spray: { at: () => ({ ahead: 3.1 }), tool: TOOL.spray },
  armed: { at: () => ({ ahead: 4.75 }), tool: TOOL.spray, every: 3 },
  wrench: { at: () => ({ ahead: 3.1 }), kit: KIT.wrench },
  crimper: { at: () => ({}), kit: KIT.crimper, every: 24 },
  harness: { at: () => ({}), kit: KIT.harness, every: 24 },
  drill: { at: () => ({ ahead: 3.1 }), kit: KIT.drill },
};

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  every: { type: 'string' }, frames: { type: 'string', default: '10' }, views: { type: 'string', default: '1.57,0.5' }, out: { type: 'string', default: '' },
  width: { type: 'string', default: '230' }, name: { type: 'string', default: '0' },
} });
const names = positionals.length ? positionals : Object.keys(MOVES);
const folder = fileURLToPath(new URL('../.shots/', import.meta.url));
mkdirSync(folder, { recursive: true });

const { open, problems, close } = await launch({ width: 600, height: 780 });
try {
  const page = await open('', 'testbed.html');
  await page.waitForFunction(() => globalThis.tb?.bench.eye);
  await page.evaluate(() => { document.body.classList.add('bare'); tb.bench.renderer.resize(); globalThis.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(200);
  for (const name of names) {
    const move = MOVES[name];
    if (!move) throw new Error(`No move called ${name}. There are ${Object.keys(MOVES).join(', ')}.`);
    const png = await page.evaluate(({ at, kit = 0, core = false, tool, every, frames, views, width, who }) => {
      const path = eval(at), { bench } = tb;
      tb.start(tb.SCENES.find((s) => s.id === 'stride'));
      const { stage, renderer } = bench, dt = 1 / 60;
      // The trunk is long, straight and lit.
      const miner = stage.miner({ x: 48, z: 22 }, { lamp: false, kit, core });
      const others = Array.from({ length: who }, () => stage.miner({ x: 2, z: 2 }, { lamp: false }));
      stage.things = [...others, miner];
      stage.power.fill(1);
      renderer.mood = 0;
      const heading = Math.PI, view3d = document.querySelector('#view'), sheet = document.createElement('canvas');
      const height = Math.round(width * view3d.height / view3d.width), g = sheet.getContext('2d');
      Object.assign(sheet, { width: width * frames, height: height * views.length });
      const warm = 90;
      for (let i = -warm, n = 0; n < frames; i++) {
        const { ahead = 0, right = 0, yaw = 0, crouch = false } = path(i * dt);
        miner.yaw = heading + yaw;
        miner.crouch = crouch;
        const [s, c] = [Math.sin(miner.yaw), Math.cos(miner.yaw)];
        miner.x += (-s * ahead + c * right) * dt;
        miner.z += (-c * ahead - s * right) * dt;
        stage.pose(dt);
        const view = stage.view(dt), shows = i >= 0 && i % every === 0;
        // The test bed holsters everything. Dress just this view for a tool-in-hand study.
        if (tool) view.actors.get(miner.slot).tool = tool;
        (shows ? views : views.slice(0, 1)).forEach((angle, row) => {
          const t = heading + angle, far = 2.75, y = 1.02;
          renderer.draw(row ? 0 : dt, view, { free: { x: miner.x + Math.sin(t) * far, y: y + 0.32, z: miner.z + Math.cos(t) * far, yaw: t, pitch: -0.115, fov: 48, lamp: true } });
          if (shows) g.drawImage(view3d, n * width, row * height, width, height);
        });
        if (shows) n++;
      }
      return sheet.toDataURL('image/png').split(',')[1];
    }, { ...move, at: move.at.toString(), every: +(values.every ?? move.every ?? 4), frames: +values.frames, views: values.views.split(',').map(Number), width: +values.width, who: +values.name });
    const file = `${folder}strides-${name}${values.out}.png`;
    writeFileSync(file, Buffer.from(png, 'base64'));
    console.log(file);
  }
  if (problems.length) throw new Error(problems.join('\n'));
} finally {
  await close();
}
