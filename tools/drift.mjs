// Run the multiplayer predictor against a game a few snapshots ahead.
import { readFile } from 'node:fs/promises';
import { decode, loadCore, TICK } from '../web/src/core.js';
import { NetSession } from '../web/src/session.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
// Snapshots are produced every second tick and arrive six ticks late.
const delay = 6;
const errors = [], shown = [];

// Find a fresh hit, then take the hunter's seat while the shove is still in flight.
function hit(game) {
  let after = 0;
  for (let tick = 0; tick < 120 / TICK; tick++) {
    game.step();
    if (tick % 3 !== 0) continue;
    const s = decode(game.snapshot(4, after));
    after = s.eventSeq;
    if (s.outcome) break;
    const hunter = s.actors.find((a) => a.mimic && a.repelled && a.stagger);
    if (hunter) return hunter;
  }
}

function retreat(game, seed, hunter) {
  const slot = hunter.slot;
  const seats = [];
  while (seats.at(-1) !== slot) {
    const seat = game.join(1);
    if (seat < 0) throw new Error('Could not take the sprayed seat');
    seats.push(seat);
  }
  for (const other of seats) if (other !== slot) game.leave(other);

  const client = new NetSession(core, { readyState: 0 }, { seed, miners: 4, mimics: 3, slot });
  const input = { buttons: 0, mx: 0, mz: -1, yaw: hunter.yaw, pitch: 0 };
  const keys = { sample: () => input };
  const queue = [];
  try {
    let snapshot = game.snapshot(slot);
    client.receive(snapshot);
    let after = decode(snapshot).eventSeq;
    for (let frame = 1; frame <= 4 / TICK; frame++) {
      const view = client.frame(TICK, keys);
      game.input(slot, { ...input, seq: frame });
      game.step();
      snapshot = game.snapshot(slot, after);
      const s = decode(snapshot);
      if (s.outcome) break;
      const real = s.actors.find((a) => a.slot === slot);
      const display = view.actors.get(slot);
      errors.push(Math.hypot(real.x - client.self.x, real.z - client.self.z));
      shown.push(Math.hypot(real.x - display.x, real.z - display.z));
      if (frame % 2 === 0) {
        after = s.eventSeq;
        queue.push(snapshot);
        if (queue.length > delay / 2) client.receive(queue.shift());
      }
    }
  } finally {
    client.close();
  }
}

let hits = 0;
for (let seed = 1; seed <= 16; seed++) {
  const game = core.newGame(seed, 4, 3);
  try {
    const hunter = hit(game);
    if (hunter) {
      retreat(game, seed, hunter);
      hits++;
    }
  } finally {
    game.free();
  }
}

if (!hits) throw new Error('No sprayed hunters found');
console.log(hits, 'retreats,', errors.length, 'frames, snapshots delayed', delay, 'ticks');
for (const [label, values] of [['prediction', errors], ['display', shown]]) {
  values.sort((a, b) => a - b);
  const mm = (p) => Math.round(1000 * values[Math.ceil(p * values.length) - 1]);
  console.log(label, 'error (mm) median', mm(0.5), 'p95', mm(0.95), 'p99', mm(0.99), 'max', mm(1));
}
