// Replay every bot tick. Measure both the server positions and the
// suits a spectator sees. Run after npm run build.
import { readFile } from 'node:fs/promises';
import './load-models.mjs';
import { RIDE, TICK, decode, loadCore } from '../web/src/core.js';
import { CrewSpacing } from '../web/src/gfx/crew-spacing.js';
import { propGeometry } from '../web/src/gfx/models.js';

const [first = 39608, count = 1, miners = 4, mimics = 3] = process.argv.slice(2).map(Number);
if (![first, count, miners, mimics].every(Number.isSafeInteger) || first < 0 || first + count > 2 ** 32 ||
    count < 1 || miners < 1 || miners > 8 || mimics < 1 || mimics > 4) {
  throw Error('node tools/crew.mjs [raw seed] [matches] [miners 1–8] [mimics 1–4]');
}
const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const props = propGeometry();
const pairs = { samples: 0, raw: 0, shown: 0, duringCatch: 0 };
const pickups = { events: 0, raw: 0, shown: 0 };
for (let seed = first; seed < first + count; seed++) {
  const game = core.newGame(seed, miners, mimics);
  const scenery = game.scenery(), crew = new CrewSpacing(props);
  let seq = 0;
  for (;;) {
    game.step();
    const snap = decode(game.snapshot(0, seq));
    seq = snap.eventSeq;
    const actors = new Map(snap.actors.map(a => [a.slot, a]));
    crew.place(TICK, { actors, snap }, scenery, snap.used);
    const live = snap.actors.filter(a => !a.mimic && a.alive && !a.escaped);
    for (const a of live) {
      const point = crew.position(a.slot);
      const taken = snap.events.some(e => e.what === 'coreTaken' && e.a === a.slot);
      let nearest = Infinity, shown = Infinity;
      for (const b of live) {
        if (a === b) continue;
        const gap = Math.hypot(a.x - b.x, a.z - b.z);
        const distance = point.distanceTo(crew.position(b.slot));
        if (!Number.isFinite(distance)) throw Error(`Bad pose at ${seed} tick ${snap.tick}`);
        nearest = Math.min(nearest, gap);
        shown = Math.min(shown, distance);
        if (a.slot < b.slot && snap.tick * TICK > RIDE) {
          pairs.samples++;
          if (gap < 0.34) pairs.raw++;
          if (distance < 0.34) {
            pairs.shown++;
            if (a.held || b.held) pairs.duringCatch++;
          }
        }
      }
      if (taken) {
        pickups.events++;
        if (nearest < 0.68) pickups.raw++;
        if (shown < 0.68) pickups.shown++;
        if (count === 1) console.log('pickup', snap.tick, a.slot, nearest.toFixed(3), shown.toFixed(3));
      }
    }
    if (snap.outcome) break;
  }
  game.free();
}
console.log({ first, count, miners, mimics, pairs, pickups });
