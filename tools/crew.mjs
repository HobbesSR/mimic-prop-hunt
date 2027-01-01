// Replay every bot tick. Measure both the server positions and the
// suits a spectator sees. Run after npm run build.
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import './load-models.mjs';
import { DESCENT_STEPS, RIDE, TICK, decode, loadCore } from '../web/src/core.js';
import { atHandle } from '../web/src/gfx/crew.js';
import { CRADLE } from '../web/src/gfx/cell.js';
import { MinerBody } from '../web/src/gfx/creatures.js';
import { CrewSpacing } from '../web/src/gfx/crew-spacing.js';
import { propGeometry } from '../web/src/gfx/models.js';

const args = process.argv.slice(2);
const hands = args.includes('--hands');
const [first = 39608, count = 1, miners = 4, mimics = 3] = args.filter(a => a !== '--hands').map(Number);
if (![first, count, miners, mimics].every(Number.isSafeInteger) || first < 0 || first + count > 2 ** 32 ||
    count < 1 || miners < 1 || miners > 8 || mimics < 1 || mimics > 4) {
  throw Error('node tools/crew.mjs [raw seed] [matches] [miners 1–8] [mimics 1–4] [--hands]');
}
const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const props = propGeometry();
const pairs = { samples: 0, raw: 0, shown: 0, duringCatch: 0 };
const pickups = { events: 0, raw: 0, shown: 0 };
const strikes = { events: 0, unplaced: 0, over1mm: 0, maxMm: 0 };
const transfers = { lifts: 0, frames: 0, over1mm: 0, maxMm: 0 };
const tip = new Vector3(), grip = new Vector3();

function measure(series, distance) {
  if (!Number.isFinite(distance)) throw Error('Non-finite hand pose');
  if (distance > 0.001) series.over1mm++;
  series.maxMm = Math.max(series.maxMm, Math.round(1000 * distance));
}

function animate(suit, pose, position, scenery, snap, event) {
  const hit = snap.events.find(e => e.what === 'pick' && e.a === pose.slot);
  const take = event && scenery.props.find(p => p.kind === CRADLE && p.x === event.x && p.z === event.z);
  suit.update(TICK, snap.time, pose, { position, scenery, snap, hit, take });
  if (hit) {
    strikes.events++;
    const mark = suit.work.marks?.strikes?.[hit.b - 1];
    if (!mark || !suit.pick.visible) strikes.unplaced++;
    else {
      suit.pick.localToWorld(tip.copy(suit.pick.geometry.userData.tip));
      measure(strikes, tip.distanceTo(mark));
    }
  }
  if (take) {
    transfers.lifts++;
    suit.liftTick = snap.tick;
  }
  if (!pose.core) suit.liftTick = undefined;
  if (suit.liftTick === undefined || snap.tick - suit.liftTick >= 28) return;
  transfers.frames++;
  let gap = 0;
  for (const [i, arm] of suit.arms.entries()) {
    const side = i ? 1 : -1;
    if (side * suit.cell.side < 0 || side === suit.cell.free) continue;
    suit.core.localToWorld(atHandle(grip, suit.core, side));
    gap = Math.max(gap, grip.distanceTo(arm.hand.getWorldPosition(tip)));
  }
  measure(transfers, gap);
}

for (let seed = first; seed < first + count; seed++) {
  const game = core.newGame(seed, miners, mimics);
  game.descend(DESCENT_STEPS);
  const scenery = game.scenery(), crew = new CrewSpacing(props);
  const suits = [];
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
      const taken = snap.events.find(e => e.what === 'coreTaken' && e.a === a.slot);
      if (hands) {
        suits[a.slot] ??= new MinerBody(a.name);
        animate(suits[a.slot], a, point, scenery, snap, taken);
      }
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
  for (const suit of suits) suit?.dispose();
  game.free();
}
console.log({ first, count, miners, mimics, pairs, pickups });
if (hands) console.log({ strikes, transfers });
