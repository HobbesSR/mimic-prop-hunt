// Render a moment from a native balance run through each requested bot's own camera.
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';

const args = process.argv.slice(2);
const selection = ['--wake', '--rules'].includes(args.at(-2)) ? args.splice(-2) : [];
const [flag, names] = selection;
const values = args.map(Number);
const [index, miners, mimics, tick, ...slots] = values;
const valid = args.length >= 5 && args.every((s) => /^\d+$/.test(s)) && values.every(Number.isSafeInteger)
  && index <= 542362 && miners >= 1 && miners <= 8 && mimics >= 1 && mimics <= 4
  && tick >= 1 && tick <= 72000 && slots.every((slot) => slot >= 0 && slot < miners + mimics);
if (!valid) throw new Error('Usage: node tools/replay.mjs <seedIndex 0..542362> <miners 1..8> <mimics 1..4> <tick 1..72000> <slot> [...slots] [--wake list | --rules none|list]');

// A native and a WebAssembly run of the same seed can diverge late in a match.
// Use the same native simulation as balance, and the browser's ordinary snapshot reader.
const seed = index * 7919 + 13;
const run = spawnSync('cargo', ['run', '--quiet', '--release', '--manifest-path', 'core/Cargo.toml', '--example', 'replay', '--', String(seed), ...args.slice(1), ...selection], {
  maxBuffer: 64 * 1024 * 1024,
});
if (run.error) throw run.error;
if (run.status !== 0) throw new Error(run.stderr.toString());
const frames = slots.map(() => []);
let offset = 0, count = 0;
while (offset < run.stdout.length) {
  if (offset + 4 > run.stdout.length) throw new Error('Incomplete snapshot length');
  const length = run.stdout.readUInt32LE(offset);
  offset += 4;
  if (offset + length * 4 > run.stdout.length) throw new Error('Incomplete snapshot');
  frames[count++ % slots.length].push(Array.from({ length }, (_, i) => run.stdout.readFloatLE(offset + i * 4)));
  offset += length * 4;
}
if (!count || count % slots.length) throw new Error('Incomplete native frame');

const out = fileURLToPath(new URL('../.shots/', import.meta.url));
mkdirSync(out, { recursive: true });
const { open, problems, close } = await launch({ width: 1040, height: 640 });
try {
  for (const [slotIndex, slot] of slots.entries()) {
    const page = await open(names === undefined ? '' : `&wake=${encodeURIComponent(names)}`);
    try {
      await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
      const result = await page.evaluate(async ({ seed, miners, mimics, slot, frames, exact }) => {
        // Let the pending frame run before starting the replay. Only our calls advance it now.
        await new Promise((resolve) => {
          requestAnimationFrame(resolve);
          window.requestAnimationFrame = () => 0;
        });
        mh.settings.crew = miners;
        mh.settings.hive = mimics;
        // An exact run needs its own fixtures and loot, just like a saved film.
        mh.solo('spectate', seed, exact);
        const s = mh.game.session;
        s.slot = slot;
        const snapshots = frames.map((data) => Float32Array.from(data));
        let cursor = -1;
        s.game.step = () => { cursor++; };
        s.game.snapshot = () => snapshots[cursor];
        s.events = [];
        s.step();
        s.before = s.now;
        const aim = () => {
          const actor = s.now.actors.find((a) => a.slot === slot);
          if (actor) { mh.input.yaw = actor.yaw; mh.input.pitch = actor.pitch; }
        };
        for (let n = 1; n < snapshots.length; n++) {
          aim();
          mh.tick(1 / 60);
        }
        aim();
        s.before = s.now;
        mh.tick(0);
        const snap = s.now;
        const actor = snap.actors.find((a) => a.slot === slot);
        const { job, held, grip, set, prey, guarded, charges } = snap.me;
        const at = actor ? [actor.x, actor.z, actor.yaw].map((v) => v.toFixed(2)).join(', ') : 'offscreen';
        const state = actor?.mimic
          ? `set ${set.toFixed(2)}, grip ${grip}, prey ${prey}, guarded ${guarded}, exposure ${actor.exposure.toFixed(2)}`
          : `job ${job}, held ${held}, charges ${charges}`;
        return { tick: snap.tick, time: snap.time, clock: snap.clock, outcome: snap.outcome, at, state };
      }, { seed, miners, mimics, slot, frames: frames[slotIndex], exact: flag === '--rules' });
      if (result.tick !== tick && !result.outcome) throw new Error(`Expected tick ${tick}, reached ${result.tick}`);
      if (result.tick < tick) console.log(`Match ended at tick ${result.tick} before requested tick ${tick}.`);
      await page.screenshot({ path: `${out}replay-${index}-${tick}-${slot}.png` });
      console.log(`Slot ${slot} at tick ${result.tick}, ${result.time.toFixed(2)}s, clock ${Math.ceil(result.clock)}, x/z/yaw ${result.at}, ${result.state}`);
    } finally { await page.close(); }
  }
} finally { await close(); }
for (const problem of new Set(problems)) console.error(problem);
if (problems.length) process.exitCode = 1;
