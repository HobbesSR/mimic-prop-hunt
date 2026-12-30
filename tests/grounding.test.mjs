// The shadows props throw on the floor: away from their lamps, and the same for a mimic as for the real thing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SIZE, loadCore } from '../web/src/core.js';
import { GROUND, Grounding, REACH } from '../web/src/gfx/grounding.js';

const core = await loadCore(readFileSync(new URL('../web/dist/mimic.wasm', import.meta.url)));
const mine = (seed) => { const game = core.newGame(seed, 4, 3); return { scenery: game.scenery(), reach: (...line) => game.reach(...line) }; };

test('a settled mimic throws the shadow of the prop it copies, and takes it along', () => {
  for (const seed of [7, 33]) {
    const { scenery, reach } = mine(seed), whole = new Grounding(scenery, reach);
    for (const at of [3, 40, 90, 140]) {
      const p = scenery.props[at], rest = new Grounding({ ...scenery, props: scenery.props.filter((o) => o !== p) }, reach), before = rest.data.slice();
      assert.ok(rest.show([{ ...p, handle: 1100 }]), 'the floor changes as it settles');
      assert.notEqual(Buffer.compare(rest.data, before), 0, `seed ${seed}, prop ${at} casts a shadow`);
      assert.equal(Buffer.compare(rest.data, whole.data), 0, `seed ${seed}, prop ${at}`);
      assert.equal(rest.show([{ ...p, handle: 1101 }]), false, 'and only then');
      rest.show([]);
      assert.equal(Buffer.compare(rest.data, before), 0, 'nothing stays behind');
    }
  }
});

test('only the floor round a mimic that came or went is painted again', () => {
  const { scenery, reach } = mine(21), floor = new Grounding(scenery, reach);
  // Three crowd one spot, so that one leaves while its shadow is shared.
  const p = scenery.props[60], pose = (dx, dz, kind) => ({ ...p, kind, x: p.x + dx, z: p.z + dz });
  const [a, b, c, d] = [pose(0.9, 0, 0), pose(1.4, 0.8, 2), pose(-0.7, 1, 6), { ...scenery.props[10], x: scenery.props[10].x + 0.7 }];
  const dots = GROUND.width / SIZE.width;
  let previous = [];
  for (const now of [[a], [a, b], [a, b, c, d], [b, d], [d, c], [], [c, a, b]]) {
    const was = floor.data.slice(), patches = floor.show(now) || [], fresh = new Grounding(scenery, reach);
    fresh.show(now);
    assert.equal(Buffer.compare(floor.data, fresh.data), 0, 'however it got there, the floor is the same');
    // Sending the entire floor would cover every changed dot, too.
    const changed = [a, b, c, d].filter(p => previous.includes(p) !== now.includes(p));
    for (const [x0, z0, x1, z1] of patches) {
      assert.ok(changed.some(p =>
        x0 >= Math.round((p.x - REACH) * dots) && x1 <= Math.round((p.x + REACH) * dots) &&
        z0 >= Math.round((p.z - REACH) * dots) && z1 <= Math.round((p.z + REACH) * dots)
      ), 'each patch stays within shadow reach of a prop that arrived or left');
    }
    previous = now;
    let outside = 0;
    for (let i = 0; i < was.length; i++) {
      if (was[i] === floor.data[i]) continue;
      const x = (i >> 2) % GROUND.width, z = Math.floor((i >> 2) / GROUND.width);
      if (!patches.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) outside++;
    }
    assert.equal(outside, 0, 'nothing changed that would not be sent');
  }
});

test('shadows fall away from the lamp that throws them', () => {
  const { scenery, reach } = mine(7), none = new Grounding({ ...scenery, props: [] }, reach);
  let seen = 0;
  for (const p of scenery.props) {
    // Stood under one lamp of its own, each prop throws one shadow.
    const near = scenery.lamps.filter((l) => l.sector < 6 && Math.hypot(l.x - p.x, l.z - p.z) < 9 && reach(l.x, l.z, p.x, p.z) > 0);
    if (near.length !== 1) continue;
    const [lamp] = near, away = Math.hypot(p.x - lamp.x, p.z - lamp.z);
    if (away < 2 || none.region[Math.floor(p.z * 2) * SIZE.tx + Math.floor(p.x * 2)] !== lamp.sector) continue;
    const alone = new Grounding({ ...scenery, props: [p] }, reach);
    let [sum, along] = [0, 0];
    for (let z = 0; z < GROUND.depth; z++) for (let x = 0; x < GROUND.width; x++) {
      const v = alone.data[4 * (z * GROUND.width + x) + 1];
      sum += v; along += v * (((x + 0.5) / 10 - p.x) * (p.x - lamp.x) + ((z + 0.5) / 10 - p.z) * (p.z - lamp.z)) / away;
    }
    if (sum < 5000) continue;
    seen++;
    assert.ok(along / sum > 0.1, `prop ${p.kind} leans ${(along / sum).toFixed(2)} m from its lamp`);
  }
  assert.ok(seen > 5, `${seen} props to judge by`);
});
