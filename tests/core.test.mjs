// The WASM core and its JavaScript wrapper agree with each other.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { BTN, DISGUISED, GRIP, HELD, JOB, KINDS, LIFT, SIZE, WHAT, decode, isReport, loadCore, readReport } from '../web/src/core.js';
import { LocalSession, NetSession } from '../web/src/session.js';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url));
const core = await loadCore(await read('web/dist/mimic.wasm'));
const rust = async (p) => (await read(`core/src/${p}`)).toString();
const still = { sample: () => ({ buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 }) };

test('fresh mimic snapshots identify the native form', () => {
  const game = core.newGame(42, 1, 3);
  try {
    const miner = game.join(0), mimic = game.join(1);
    assert.equal(decode(game.snapshot(miner)).actors.find((a) => a.slot === miner).native, false);
    const brood = decode(game.snapshot(mimic)).actors.filter((a) => a.mimic);
    assert.deepEqual(brood.map((a) => a.strain), [0, 1, 2]);
    for (const actor of brood) {
      assert.equal(actor.native, true);
      assert.ok(actor.kind >= 0 && actor.kind < KINDS.length);
    }
  } finally {
    game.free();
  }
});

test('a visible copy stays tied to the chosen prop when the hunter looks elsewhere', () => {
  const game = core.newGame(7, 4, 3);
  try {
    const hunter = game.join(1), miner = game.join(0);
    const view = () => decode(game.snapshot(hunter));
    const seen = () => decode(game.snapshot(miner)).actors.find(a => a.slot === hunter);
    const props = game.table(2);
    const input = still.sample();
    input.yaw = seen().yaw;
    const step = (buttons = 0) => {
      game.input(hunter, { ...input, buttons });
      game.step();
    };
    step();
    assert.equal(seen().morph, null);
    for (const turn of [2.4, 1.3]) {
      const { me, used } = view();
      const index = me.focusId;
      assert.ok(index >= 0);
      const copy = { kind: props[index * 5], tint: props[index * 5 + 1], used: !!used[index] };
      const before = seen();
      step(BTN.use);
      input.yaw = turn;
      step();
      const growing = seen();
      assert.notEqual(view().me.focusId, index);
      assert.deepEqual(growing.morph, copy);
      assert.equal(growing.native, before.native);
      assert.equal(growing.kind, before.kind);
      for (let i = 0; i < 90 && seen().morph; i++) step();
      const { kind, tint, used: open, native, morph } = seen();
      assert.equal(morph, null);
      assert.equal(native, false);
      assert.deepEqual({ kind, tint, used: open }, copy);
    }
  } finally {
    game.free();
  }
});

test('names and numbers copied from Rust still match it', async () => {
  const sim = await rust('sim.rs');
  const variants = sim.match(/pub enum What \{([\s\S]*?)\n\}/)[1].replace(/\/\/.*$/gm, '').split(',').map((s) => s.trim()).filter(Boolean);
  assert.deepEqual(variants.map((v) => v.replace(/\s*=.*/, '')).map((v) => v[0].toLowerCase() + v.slice(1)), WHAT);
  for (const [name, bit] of Object.entries(BTN)) {
    const m = sim.match(new RegExp(`pub const ${name.toUpperCase()}: u32 = ([^;]+);`));
    assert.ok(m, `btn::${name.toUpperCase()} exists`);
    const [a, b] = m[1].split('<<').map(Number);
    assert.equal(b === undefined ? a : a << b, bit, name);
  }
  const snapshot = await rust('snapshot.rs');
  const codes = [
    [sim.match(/pub fn code\(self\) -> f32\s*\{([\s\S]*?)\n\s{4}\}/)[1], 'Job', JOB],
    [snapshot.match(/fn grip_on\([^\n]*\) -> [^\n]*\{([\s\S]*?)\n\}/)[1], 'Grip', GRIP],
    [snapshot.match(/fn held_by\([^\n]*\) -> [^\n]*\{([\s\S]*?)\n\}/)[1], 'Held', HELD],
  ];
  for (const [body, type, expected] of codes) {
    const arms = body.matchAll(new RegExp(`${type}::(\\w+)(?:\\s*\\([^)]*\\)|\\s*\\{[^}]*\\})?\\s*=>\\s*(?:\\(\\s*)?([\\d.]+)`, 'g'));
    const actual = Object.fromEntries([...arms].map(([, name, value]) => [name[0].toLowerCase() + name.slice(1), Number(value)]));
    assert.deepEqual(actual, expected, type);
  }
  const map = await rust('map.rs');
  const rows = [...map.match(/pub const KINDS: \[Kind; \d+\] = \[([\s\S]*?)\n\];/)[1].matchAll(/kind\(([\d.]+), ([\d.]+), ([\d.]+),/g)].map((m) => m.slice(1).map(Number));
  assert.deepEqual(rows, KINDS.map((k) => [k.hx, k.hz, k.h]));
});

test('a snapshot decodes to exactly its own length, whoever it is for', () => {
  const game = core.newGame(11, 4, 3);
  for (let i = 0; i < 3000; i++) game.step();
  for (let slot = 0; slot < 7; slot++) {
    const flat = game.snapshot(slot), s = decode(flat);
    assert.equal(s.slot, slot);
    assert.equal(s.used.length, game.table(2).length / 5);
    assert.equal(s.veins.length, game.table(4).length / 3);
    assert.ok(flat.every(Number.isFinite), 'every float is a number');
    assert.ok(s.actors.every((a) => a.x > 0 && a.x < SIZE.width && a.z > 0 && a.z < SIZE.depth));
    const work = s.me.work ? 4 + s.me.work.track.length * 2 : 0;
    const floats = 84 + work + s.actors.length * 30 + s.disguised.length * 8 + s.loose.length * 2 + s.flares.length * 5 + s.mists.length * 4 + s.cleared.length * 2 + s.events.length * 6 + Math.ceil(s.used.length / 24) + s.veins.length;
    assert.equal(flat.length, floats);
  }
  game.free();
});

test('the plume stays put and grows in both views after its owner moves away', () => {
  const game = core.newGame(61, 1, 1);
  try {
    const miner = game.join(0);
    const hunter = game.join(1);
    const view = (slot) => decode(game.snapshot(slot)).mists;
    game.step(); // Let go of the previous occupant's buttons.
    game.input(miner, { ...still.sample(), buttons: BTN.fire });
    for (let i = 0; i < 12; i++) game.step();
    const first = view(miner);
    assert.equal(first.length, 1);
    assert.deepEqual(view(hunter), first);
    game.input(miner, { ...still.sample(), mz: -1 });
    for (let i = 0; i < 60; i++) game.step();
    const [later] = view(hunter);
    assert.equal(later.x, first[0].x);
    assert.equal(later.z, first[0].z);
    assert.ok(later.radius > first[0].radius && later.age > first[0].age);
  } finally {
    game.free();
  }
});

test('predicted glare samples the authoritative light without changing either game', async () => {
  const bright = Number((await rust('tuning.rs')).match(/pub const BRIGHT: f32 = ([\d.]+);/)[1]);
  const game = core.newGame(42, 1, 1), prediction = core.newGame(42, 1, 1);
  try {
    const slot = game.join(1);
    for (let i = 0; i < 12; i++) game.step();
    while (decode(game.snapshot(slot)).tick % 6 !== slot % 6) game.step();
    const before = game.snapshot(slot), snap = decode(before);
    const hunter = snap.actors.find((a) => a.slot === slot);
    const tile = SIZE.width / SIZE.tx, side = 3;
    const x = hunter.x - tile * 1.5, z = hunter.z - tile * 1.5;
    const predictedBefore = prediction.snapshot(slot);
    const patch = prediction.glare(x, z, side, snap.power, snap.flares);
    assert.ok(patch instanceof Float32Array);
    assert.equal(patch.length, side * side);
    assert.ok(Math.abs(patch[4] * bright - snap.me.light) < 0.0001);
    for (let row = 0; row < side; row++) {
      for (let col = 0; col < side; col++) {
        const sample = prediction.glare(x + col * tile, z + row * tile, 1, snap.power, snap.flares);
        assert.ok(Math.abs(patch[row * side + col] - sample[0]) < 0.0001);
      }
    }
    const dark = Array(8).fill(0);
    const baseline = prediction.glare(x, z, side, dark, []);
    const flare = { x: hunter.x, z: hunter.z, strength: 1 };
    const lit = prediction.glare(x, z, side, dark, [flare]);
    const fading = prediction.glare(x, z, side, dark, [{ ...flare, strength: 0.5 }]);
    assert.ok(lit[4] > fading[4] && fading[4] > baseline[4]);
    assert.deepEqual(prediction.glare(x, z, side, dark, []), baseline);
    assert.deepEqual(game.snapshot(slot), before);
    assert.deepEqual(prediction.snapshot(slot), predictedBefore);
  } finally {
    game.free();
    prediction.free();
  }
});

test('a predicted hunter has to go around the miner until the next clear snapshot', () => {
  const game = core.newGame(42, 1, 1);
  const walk = { ...still.sample(), mz: 1, yaw: Math.PI };
  let at = { x: LIFT.x, z: LIFT.z - 1.5, vx: 0, vz: 0 };
  game.walls(true, [], [LIFT]);
  for (let i = 0; i < 60; i++) at = game.walk(at, walk, 3, true);
  assert.ok(at.z > LIFT.z - 1.5 && at.z < LIFT.z - 0.4);
  game.walls(true, []);
  for (let i = 0; i < 30; i++) at = game.walk(at, walk, 3, true);
  assert.ok(at.z > LIFT.z);
  game.free();
});

test('spray bends the predicted stride both ways and leaves aim and idle alone', () => {
  const game = core.newGame(42, 1, 1);
  try {
    game.walls(true, []);
    const at = { x: LIFT.x, z: LIFT.z, vx: 0, vz: 0 };
    const forward = { ...still.sample(), mz: 1 };
    const clean = game.walk(at, forward, 3, true);
    let left = false, right = false;
    for (let n = 0; n <= 100; n++) {
      const wet = { repelled: n / 100 };
      assert.deepEqual(game.walk(at, still.sample(), 3, true, wet), at);
      const step = game.walk(at, forward, 3, true, wet);
      assert.ok(step.z < at.z, 'W always makes progress');
      left ||= step.x < at.x;
      right ||= step.x > at.x;
    }
    assert.ok(left && right);
    assert.equal(forward.yaw, 0);
    const hit = { repelled: 1, stagger: 0.25 };
    const reeling = game.walk(at, forward, 3, true, hit);
    assert.ok(reeling.z > at.z);
    assert.deepEqual(game.walk(at, still.sample(), 3, true, hit), reeling);
    assert.deepEqual(game.walk(at, { ...forward, mz: -1 }, 3, true, hit), reeling);
    assert.ok(game.walk(at, { ...forward, yaw: Math.PI }, 3, true, hit).z < at.z);
    assert.deepEqual(game.walk(at, forward, 3, true, hit, 600), clean);
  } finally {
    game.free();
  }
});

test('the report unpacks to its own length, and only once nobody is left to give away', () => {
  const game = core.newGame(33, 4, 3);
  try {
    assert.equal(game.report(), null);
    let last;
    for (let i = 0; i < 40000 && !(last = decode(game.snapshot(0))).outcome; i++) game.step();
    assert.ok(last.outcome > 0);
    const flat = game.report(), report = readReport(flat);
    assert.ok(isReport(flat) && !isReport(game.snapshot(0)));
    assert.equal(report.length, flat.length);
    assert.ok(flat.every(Number.isFinite));
    assert.equal(report.tracks.length, last.actors.length);
    const of = (slot) => last.actors.find((a) => a.slot === slot);
    for (const h of report.hides) {
      assert.ok(of(h.slot).mimic && h.to >= h.from && h.kind >= 0 && h.kind < KINDS.length);
      assert.equal(h.passes.length, 8);
    }
    for (const a of last.actors) assert.equal(!!report.fates[a.slot], !a.mimic && !a.alive, `slot ${a.slot}`);
    // The table and the story have to agree about who ate whom.
    const meals = report.beats.filter((b) => b.what === 'eaten');
    assert.equal(meals.length, last.actors.filter((a) => a.mimic).reduce((n, a) => n + a.stats[0], 0));
    for (const m of meals) assert.equal(report.fates[m.a].by, m.b);
  } finally {
    game.free();
  }
});

test('a miner is never told that a set mimic is anything but furniture', () => {
  const game = core.newGame(5, 4, 3);
  let hidden = 0;
  for (let i = 0; i < 9000; i++) {
    game.step();
    if (i % 30) continue;
    const s = decode(game.snapshot(0));
    if (s.outcome) break;
    hidden += s.disguised.length;
    for (const d of s.disguised) assert.ok(!s.actors.some((a) => a.slot === d.handle - 1000), 'listed as a prop and as a mimic');
  }
  assert.ok(hidden > 50, 'mimics did hide');
  game.free();
});

test('the same seed builds the same mine and plays the same match', () => {
  const run = () => {
    const game = core.newGame(99, 4, 3), scenery = game.scenery();
    for (let i = 0; i < 2400; i++) game.step();
    const end = game.snapshot(0);
    game.free();
    return { scenery, end };
  };
  assert.deepEqual(run(), run());
});

test('mine layout varies by seed and is independent of the roster', () => {
  const layout = (seed, miners, mimics) => {
    const game = core.newGame(seed, miners, mimics);
    try {
      const sdf = game.table(1), floor = [];
      // Sample every two metres across the mine, away from cell boundaries.
      for (let z = 4; z < SIZE.gz; z += 8) {
        for (let x = 4; x < SIZE.gx; x += 8) floor.push(sdf[z * SIZE.gx + x] > 0);
      }
      const machinery = Array.from(game.table(8));
      assert.equal(machinery.length, 2);
      return { floor, frames: Array.from(game.table(6)), sectors: Array.from(game.table(7)), machinery };
    } finally {
      game.free();
    }
  };
  const layouts = [1, 2, 3, 4].map((seed) => {
    const mine = layout(seed, 4, 3), otherRoster = layout(seed, 6, 4);
    assert.deepEqual(otherRoster, mine, `seed ${seed} changes with the roster`);
    return mine;
  });
  const floorDifferences = layouts.slice(1).map((mine) =>
    mine.floor.filter((open, i) => open !== layouts[0].floor[i]).length);
  assert.ok(Math.max(...floorDifferences) >= 10, 'seeds change the broad floor mask');
  for (const i of [0, 1]) {
    assert.ok(layouts.some(mine => mine.machinery[i] !== layouts[0].machinery[i]), 'seeds change the plant');
  }
  assert.ok(layouts.slice(1).some((mine) =>
    JSON.stringify(mine.frames) !== JSON.stringify(layouts[0].frames)), 'seeds change doorway frames');
});

test('a solo session joins either side, and a dead player can come back as a miner or a mimic', () => {
  for (const [team, mimic] of [['miner', false], ['mimic', true]]) {
    const s = new LocalSession(core, { seed: 3, miners: 4, mimics: 2, team });
    const view = s.frame(0.05, still);
    assert.equal(view.actors.get(view.snap.slot).mimic, mimic);
    assert.equal(view.actors.get(view.snap.slot).human, true);
    s.close();
  }
  // Out of the lit shaft and into the excavation, where standing still is unwise.
  const south = { buttons: 0, mx: 0, mz: 1, yaw: Math.PI, pitch: 0 };
  for (const hive of [false, true]) {
    let done = false;
    for (let seed = 1; seed < 30 && !done; seed++) {
      const s = new LocalSession(core, { seed, miners: 6, mimics: 3, team: 'miner' });
      // Look every sixth step. Unpacking every snapshot is most of the work.
      while (!s.now.outcome && s.now.actors.find((a) => a.slot === s.slot).alive) {
        for (let i = 0; i < 5; i++) { s.game.input(s.slot, { ...south, seq: ++s.seq }); s.game.step(); }
        s.step(south);
      }
      const freeMiner = s.now.actors.some((a) => !a.mimic && a.alive && !a.human && !a.held);
      if (!s.now.outcome && !hive && !freeMiner) {
        const dead = s.slot;
        assert.equal(s.possess(false), false, 'a trapped survivor cannot be taken over');
        assert.equal(s.slot, dead);
      } else if (!s.now.outcome) {
        assert.ok(s.possess(hive), 'there is a body to take');
        const me = s.now.actors.find((a) => a.slot === s.slot);
        assert.deepEqual([me.mimic, me.alive, me.human], [hive, true, true]);
        done = true;
      }
      s.close();
    }
    assert.ok(done, 'someone standing about in the mine gets eaten');
  }
});

test('memory does not grow without end as matches come and go', () => {
  const size = () => core.newGame(1, 4, 3);
  const first = size();
  const { memory } = first.wasm;
  first.free();
  for (let i = 0; i < 6; i++) size().free();
  const before = memory.buffer.byteLength;
  for (let i = 0; i < 20; i++) size().free();
  assert.equal(memory.buffer.byteLength, before);
});

test('local and buffered views draw a disguise exactly once through setting and rising', () => {
  const setup = { seed: 7, miners: 4, mimics: 3 };
  for (const hive of [false, true]) {
    const local = new LocalSession(core, { ...setup, team: 'spectate' });
    const hunter = local.game.join(1);
    const yaw = local.now.actors.find(a => a.slot === hunter).yaw;
    local.slot = hive ? hunter + 1 : 0;
    const net = new NetSession(core, { readyState: 0 }, { ...setup, slot: local.slot });
    let settled = false, revealed = false;
    try {
      for (let tick = 0; tick < 270; tick++) {
        const buttons = tick === 4 ? BTN.use : tick === 100 || tick === 230 ? BTN.set : 0;
        local.game.input(hunter, { ...still.sample(), yaw, buttons });
        local.step(still.sample());
        // Deliver snapshots at server cadence. Hold the interpolation clock
        // at the arrival of the last packet to exercise the full delay.
        if (tick % 2 === 0) net.receive(local.game.snapshot(local.slot));
        net.offset = performance.now() / 1000 - net.buffer.at(-1).time;
        for (const view of [local.frame(0, still), net.frame(0, still)]) {
          const prop = view.snap.disguised.some(p => p.handle === DISGUISED + hunter);
          const actor = view.actors.get(hunter);
          assert.equal(view.actors.has(hunter), hive || !prop, `roster at tick ${tick}`);
          assert.equal(!!actor && actor.set < 1, !prop, `draw at tick ${tick}`);
          if (prop) settled = true;
          else if (settled && tick >= 230) revealed = true;
        }
      }
      assert.ok(settled && revealed, 'hunter completed both transitions');
    } finally {
      local.close();
      net.close();
    }
  }
});
