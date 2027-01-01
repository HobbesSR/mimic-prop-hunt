// A match on a server draws the same picture as one whose page knows the whole mine.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { KINDS, decode, loadCore } from '../../web/src/core.js';
import { browser } from './page.mjs';

const [WIDTH, HEIGHT, FRAMES] = [480, 270, 150];
const { test, ready } = await browser({ width: WIDTH, height: HEIGHT });
const core = await loadCore(await readFile(new URL('../../web/dist/mimic.wasm', import.meta.url)));

/** What a bot in this slot was shown as it went about, and every other prop in the mine besides. */
function walk(seed, slot, every) {
  const game = core.privateGame(seed, 4, 3, [seed, 2, 3, 4]), plan = game.plan();
  const props = game.scenery().props.filter((p) => KINDS[p.kind].name !== 'cell cradle');
  const frames = [];
  for (let tick = 0; frames.length < FRAMES && tick < 60 * 200; tick++) {
    game.step();
    if (tick < 60 * 12 || tick % every) continue;
    const snap = decode(game.snapshot(slot, game.events())), me = snap.actors.find((a) => a.slot === slot);
    if (snap.outcome || !me.alive) break;
    // Alone in the mine, with nothing lined up.
    Object.assign(snap, { actors: [me], events: [] });
    snap.me.focus = 0;
    const listed = new Set(snap.disguised.map((p) => `${p.x},${p.z}`));
    const rest = props.flatMap((p, k) => (listed.has(`${p.x},${p.z}`) ? [] : [{ handle: 9e6 + k, kind: p.kind, tint: p.tint, used: p.used ?? false, x: p.x, z: p.z, yaw: p.yaw, tag: 0 }]));
    frames.push({ snap, me, rest });
  }
  game.free();
  return { seed, plan, frames };
}

for (const [who, slot, seed] of [['miner', 0, 11], ['hunter', 4, 14]]) {
  test(`a ${who} sees everything there is to see as they come round a corner`, async () => {
    const page = await ready('&seed=7');
    const told = walk(seed, slot, 6);
    assert.ok(told.frames.length > 100);
    const out = await page.evaluate(async ({ seed, plan, frames, width, height }) => {
      // Stop the game's own loop and let its queued frame finish before loading the outline.
      const nextFrame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = () => 0;
      await new Promise(nextFrame);
      mh.solo('miner', 7);
      const old = mh.game.session.game, { wasm } = old, { renderer } = mh, gl = renderer.gl.getContext();
      const at = wasm.plan_new(plan.length);
      new Float32Array(wasm.memory.buffer, at, plan.length).set(plan);
      const game = Object.assign(new old.constructor(wasm, wasm.game_outline(seed, 4, 3, 0, at, plan.length), seed, 4, 3), { outline: true });
      const scenery = game.scenery();
      const film = (whole, readFrom = 0) => {
        let r = 1;
        Math.random = () => (r = (r * 16807) % 2147483647) / 2147483647;
        renderer.load(scenery, game);
        renderer.time = 0;
        return frames.map(({ snap, me, rest }, i) => {
          const view = { snap: whole ? { ...snap, disguised: [...snap.disguised, ...rest] } : snap, actors: new Map([[me.slot, { ...me }]]), events: [] };
          renderer.draw(1 / 30, view, { yaw: me.yaw, pitch: me.pitch });
          if (i < readFrom) return;
          const px = new Uint8Array(width * height * 4);
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return px;
        });
      };
      // Warm every frame. One read at the end waits for the GPU before the comparison.
      film(false, frames.length - 1);
      const [told, whole] = [film(false), film(true)];
      game.free();
      return told.map((px, i) => {
        let n = 0, light = 0;
        for (let k = 0; k < px.length; k++) { if (Math.abs(px[k] - whole[i][k]) > 12) n++; light += px[k]; }
        return { n, light: light / px.length };
      });
    }, { ...told, width: WIDTH, height: HEIGHT });
    assert.ok(out.some((f) => f.light > 70), 'there is something in the picture');
    const off = out.map(({ n }, i) => ({ n, i })).filter(({ n }) => n > 200);
    assert.deepEqual(off, [], 'the frames with a prop missing');
    await page.close();
  });
}
