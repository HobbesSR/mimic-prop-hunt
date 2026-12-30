// How long whole frames take on this machine:  node tools/frames.mjs [--size=1920x1080] [--seconds=4] [level ...]
//
// Plays the same moments of bot matches at each level of graphics. A frame is everything from the
// match to the last pixel, and ends when the graphics card is done. The game's own code is timed
// separately. It costs the same at every level, so only the rest can be saved by turning graphics down.
// Close other programs, and plug a laptop in. `npm run build` first.
import { parseArgs } from 'node:util';
import { QUALITY } from '../web/src/gfx/quality.js';
import { launch } from './browser.mjs';

/** Moments that ask the most of a machine: whose eyes, and when. They run in the page. */
const SCENES = {
  chase: { seed: 7, eyes: (s) => {
    const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const hunter = s.actors.find((a) => a.mimic && a.alive && !a.set && !a.grip && s.actors.some((b) => !b.mimic && b.alive && !b.held && b.sprint && near(a, b) < 6));
    return hunter && s.actors.filter((b) => !b.mimic && b.alive).sort((a, b) => near(a, hunter) - near(b, hunter))[0];
  } },
  hunt: { seed: 7, eyes: (s) => s.time > 60 && s.actors.find((a) => a.mimic && a.alive && !a.set && a.exposure < 0.1 && s.actors.filter((b) => !b.mimic && b.alive && Math.hypot(a.x - b.x, a.z - b.z) < 9).length > 1) },
  spray: { seed: 7, eyes: (s) => s.mists.some((m) => m.age < 0.2) && s.actors.find((a) => !a.mimic && a.alive && s.mists.some((m) => m.age < 0.2 && Math.hypot(a.x - m.x, a.z - m.z) < 5)) },
  lift: { seed: 7, eyes: (s) => s.lift === 1 && s.liftT < 14 && s.actors.find((a) => !a.mimic && a.alive && !a.held && s.actors.filter((b) => b.alive && Math.hypot(a.x - b.x, a.z - b.z) < 8).length > 2) },
};

const { values, positionals } = parseArgs({
  options: { size: { type: 'string', default: '1920x1080' }, seconds: { type: 'string', default: '4' } }, allowPositionals: true,
});
const [width, height] = values.size.split('x').map(Number), levels = positionals.length ? positionals : ['low', 'laptop', 'medium'];
const supported = Object.keys(QUALITY);
for (const level of levels) {
  if (supported.includes(level)) continue;
  console.error(`There is no graphics level called ${JSON.stringify(level)}. Choose from ${supported.join(' ')}.`);
  process.exit(1);
}
const { open, problems, close } = await launch({ width, height });
try {
  const page = await open('&seed=7');
  await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
  const card = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    mh.settings.chosen = true;
    const gl = mh.renderer.gl.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown graphics card';
  });
  console.log(`${card}, ${width} by ${height}, milliseconds for a whole frame`);
  for (const [name, { seed, eyes }] of Object.entries(SCENES)) {
    // Find the moment once, then replay it for each level.
    const at = await page.evaluate(([seed, src]) => {
      const eyes = eval(src);
      for (let n = seed; n < seed + 12; n++) {
        mh.solo('spectate', n);
        const s = mh.game.session;
        while (!s.now.outcome) {
          s.events.length = 0;
          s.step(mh.input.sample());
          const a = eyes(s.now);
          if (a) return { seed: n, tick: s.now.tick, slot: a.slot };
        }
      }
      return null;
    }, [seed, eyes.toString()]);
    if (!at) { console.log(`${name}: that never happened`); continue; }
    for (const level of levels) {
      const times = await page.evaluate(({ at, level, frames }) => {
        const { game, input, renderer } = mh, gl = renderer.gl.getContext(), pixel = new Uint8Array(4), out = [];
        mh.solo('spectate', at.seed);
        mh.show(null);
        renderer.setQuality(level);
        const s = game.session;
        while (s.now.tick < at.tick) { s.events.length = 0; s.step(input.sample()); }
        s.slot = at.slot;
        s.step(input.sample());
        s.events.length = 0;
        game.mode = 'solo';
        for (let i = -40; i < frames && !s.now.outcome; i++) {
          const me = s.now.actors.find((a) => a.slot === s.slot);
          if (me) { input.yaw = me.yaw; input.pitch = me.pitch; }
          const start = performance.now();
          mh.tick(1 / 60);
          const cpu = performance.now() - start;
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          if (i >= 0) out.push([performance.now() - start, cpu]);
        }
        return out;
      }, { at, level, frames: Math.round(values.seconds * 60) });
      const q = (p, which = 0) => times.map((t) => t[which]).sort((a, b) => a - b)[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(1).padStart(5);
      const late = 100 * times.filter(([t]) => t > 16.7).length / times.length;
      console.log(`${name.padEnd(6)} ${level.padEnd(7)} median ${q(0.5)}  slowest 5% ${q(0.95)}  slowest 1% ${q(0.99)}  over 16.7: ${late.toFixed(1)}%  game code alone: median ${q(0.5, 1)}  slowest 1% ${q(0.99, 1)}`);
    }
  }
} finally {
  await close();
}
for (const p of new Set(problems)) console.log(p.slice(0, 400));
