// The WASM core and its JavaScript wrapper agree with each other.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  AWAKE, BLOWS, BTN, CART_ROLL, CRADLES_LEAST, DESCENT_STEPS, DIAL_SPEED, DISGUISED, EMERGENCY, GAS, GRIP,
  HELD, JOB, KINDS, KIT, KIT_RACK, LIFT, LOOSE, ORE_CAP, PICK_RADIUS, PICK_SPEED, PULLS, PULL_ARC, QUARTERS,
  REFIT_WEAR, SEAR, SIZE, STATION, TICK, WHAT, WHEEL_PAUSE, WORK_AIM, WORK_EARLY, WORK_NUDGE, WORK_PAUSE, WORK_SWIPE, WORK_TURN,
  decode, isReport, loadCore, readReport, waking,
} from '../web/src/core.js';
import { shared } from '../web/src/gfx/shaders.js';
import { Harm, isHarm } from '../web/src/harm.js';
import { LocalSession, NetSession } from '../web/src/session.js';
import { DIALS, SCENES } from '../web/src/testbed/scenes.js';
import { Stage } from '../web/src/testbed/stage.js';
import { Air } from '../web/src/gfx/gas.js';
import { recoveryCues } from '../web/src/workshop.js';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url));
const core = await loadCore(await read('web/dist/mimic.wasm'));
const rust = async (p) => (await read(`core/src/${p}`)).toString();
/** What furnishes a private match here, where nobody minds who knows it. */
const SECRET = [2, 3, 5, 7];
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
  const game = core.newGame(195, 4, 3);
  try {
    const hunter = game.join(1), miner = game.join(0);
    const view = () => decode(game.snapshot(hunter));
    const seen = () => decode(game.snapshot(miner)).actors.find(a => a.slot === hunter);
    const props = game.table(2);
    // Two barrels of different colours, side by side in the dark, and a miner looking on from behind.
    const barrels = game.scenery().props.filter(p => KINDS[p.kind].name === 'barrel');
    const beside = barrels.find(p => barrels.some(q => q.tint !== p.tint && Math.hypot(p.x - q.x, p.z - q.z) < 1.1));
    const at = far => ({ x: beside.x + Math.sin(beside.yaw) * far, z: beside.z + Math.cos(beside.yaw) * far, yaw: beside.yaw });
    game.pose({ power: Array(8).fill(0), actors: [{ slot: hunter, mimic: true, native: true, ...at(1.2) }, { slot: miner, ...at(4) }] });
    const input = still.sample();
    input.yaw = beside.yaw;
    input.pitch = -0.3;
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
      // Look away, to any other prop in reach.
      for (let k = 0; k < 24 && (view().me.focusId === index || view().me.focusId < 0); k++) {
        input.yaw = turn + k * 0.26;
        step();
      }
      const growing = seen();
      assert.notEqual(view().me.focusId, index);
      assert.deepEqual(growing.morph, copy);
      assert.equal(growing.native, before.native);
      assert.equal(growing.kind, before.kind);
      // Longer under a lamp than in the dark.
      for (let i = 0; i < 240 && seen().morph; i++) step();
      const { kind, tint, used: open, native, morph } = seen();
      assert.equal(morph, null);
      assert.equal(native, false);
      assert.deepEqual({ kind, tint, used: open }, copy);
    }
  } finally {
    game.free();
  }
});

test('one core step takes the tick used by the client and server', () => {
  const game = core.newGame(7, 4, 3);
  try {
    game.step();
    const { tick, time } = decode(game.snapshot(0));
    assert.equal(tick, 1);
    assert.equal(time, Math.fround(TICK));
  } finally {
    game.free();
  }
});

test('names and numbers copied from Rust still match it', async () => {
  const sim = await rust('sim.rs');
  assert.match(sim, new RegExp(`DISGUISED: usize = ${DISGUISED};`));
  const dormant = await rust('dormant.rs');
  for (const [name, bit] of Object.entries({ ...AWAKE, all: waking('all') })) {
    const key = name.replace(/[A-Z]/g, '_$&').toUpperCase();
    assert.ok(dormant.includes(`pub const ${key}: Self = Self(${bit});`), key);
  }
  assert.equal(waking('case-calls'), 0, 'the retired bit stays unused');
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
  assert.match(await rust('harm.rs'), new RegExp(`SIDE: usize = ${Harm.SIDE};`));
  const map = await rust('map.rs');
  const rows = [...map.match(/pub const KINDS: \[Kind; \d+\] = \[([\s\S]*?)\n\];/)[1].matchAll(/kind\(([\d.]+), ([\d.]+), ([\d.]+),/g)].map((m) => m.slice(1).map(Number));
  assert.deepEqual(rows, KINDS.map((k) => [k.hx, k.hz, k.h]));
  const work = await rust('work.rs');
  for (const [name, value] of Object.entries({ BLOWS, PULLS, QUARTERS })) assert.ok(work.includes(`const ${name}: usize = ${value};`), name);
  const check = (source, values) => {
    for (const [name, value] of Object.entries(values)) {
      const match = source.match(new RegExp(`const ${name}: \\w+ = ([\\d.]+);`));
      assert.ok(match, name);
      assert.equal(Number(match[1]), value, name);
    }
  };
  check(await rust('tuning.rs'), {
    CRADLES_LEAST, DESCENT_STEPS, DIAL_SPEED, KIT_RACK, LOOSE, ORE_CAP, PICK_RADIUS, PICK_SPEED, PULL_ARC, REFIT_WEAR, SEAR, WHEEL_PAUSE,
    WORK_AIM, WORK_EARLY, WORK_NUDGE, WORK_PAUSE, WORK_SWIPE, WORK_TURN,
  });
  check(await rust('light.rs'), { EMERGENCY, VY: SIZE.ty, LAYER: SIZE.layer, PEAK: SIZE.peak });
  check(map, { WIDTH: SIZE.width, DEPTH: SIZE.depth, CELL: SIZE.width / SIZE.gx, TILE: SIZE.width / SIZE.tx, LIFT_HALF: LIFT.half });
  assert.equal(SIZE.width / SIZE.gx, SIZE.depth / SIZE.gz);
  assert.equal(SIZE.width / SIZE.tx, SIZE.depth / SIZE.tz);
  const lift = map.match(/const LIFT: V2 = v2\(([\d.]+), ([\d.]+)\);/);
  assert.ok(lift, 'LIFT');
  assert.deepEqual(lift.slice(1).map(Number), [LIFT.x, LIFT.z]);
  const cartZ = (name) => {
    const offset = map.match(new RegExp(`const ${name}: V2 = v2\\([^,]+, LIFT\\.z ([+-]) ([\\d.]+)\\);`));
    assert.ok(offset, name);
    return Number(offset[1] + offset[2]);
  };
  assert.equal(cartZ('CART_RIDES') - cartZ('CART_WAITS'), CART_ROLL);
});

const standard = AWAKE.salvage | AWAKE.toolWear | AWAKE.shutLids | AWAKE.wallPin;
test('solo links add optional rules to this shift and ignore retired flags', () => {
  const game = core.newGame(11, 4, 3, AWAKE.flares | 16);
  assert.equal(game.awake, standard | AWAKE.flares);
  game.free();
});

for (const awake of [0, AWAKE.salvage, standard, waking('all')]) test(`a snapshot decodes to exactly its own length, whoever it is for (awake ${awake})`, () => {
  const game = awake === standard ? core.newGame(11, 4, 3) : core.recordedGame(11, 4, 3, awake);
  assert.equal(game.awake, awake);
  for (let i = 0; i < 3000; i++) game.step();
  for (let slot = 0; slot < 7; slot++) {
    const flat = game.snapshot(slot), s = decode(flat);
    assert.equal(s.slot, slot);
    assert.equal(s.used.length, game.table(2).length / 5);
    assert.equal(s.veins.length, game.table(4).length / 3);
    assert.ok(flat.every(Number.isFinite), 'every float is a number');
    assert.ok(s.actors.every((a) => a.x > 0 && a.x < SIZE.width && a.z > 0 && a.z < SIZE.depth));
    const work = s.me.work ? 4 + s.me.work.track.length * 2 : 0;
    const floats = 160 + work + s.actors.length * 30 + s.disguised.length * 8 + s.loose.length * 2 + s.kits.length * 2 + s.heaps.length * 3 + s.tools.length * 4 + s.flares.length * 5 + s.mists.length * 4 + s.cleared.length * 2 + s.clouds.length * 6 + s.events.length * 6 + Math.ceil(s.used.length / 24) + s.veins.length + s.sonarPrints.length * 14;
    assert.equal(!!s.me.sweep, !!(awake & AWAKE.salvage) && slot < 4);
    assert.equal(!!s.me.lure, !!(awake & AWAKE.salvage) && slot >= 4);
    assert.equal(flat.length, floats + 1 + (s.me.sweep ? 12 : s.me.lure ? 3 : 0));
  }
  game.free();
});

test('an older recording with rows of the rule that has gone still decodes', () => {
  const game = core.newGame(11, 4, 3);
  for (let i = 0; i < 3000; i++) game.step();
  const flat = Array.from(game.snapshot(0)), s = decode(Float32Array.from(flat));
  game.free();
  assert.ok(s.events.length, 'something follows that could come out wrong');
  // They came after the clear scans.
  const work = s.me.work ? 4 + s.me.work.track.length * 2 : 0;
  const at = 155 + work + s.actors.length * 30 + s.disguised.length * 8 + s.loose.length * 2 + s.kits.length * 2 + s.heaps.length * 3 + s.tools.length * 4 + s.flares.length * 5 + s.mists.length * 4 + s.cleared.length * 2;
  const old = [...flat.slice(0, at), 41, 1, 52, 2, 43, 1, 54, 3, ...flat.slice(at)];
  old[83] = 2;
  assert.deepEqual(decode(Float32Array.from(old)), s);
});

test('the suit sounds once per sweep, miss or successful imitation, even across repeated packets', () => {
  for (const [key, reading, tone] of [
    ['sweep', { left: 5, bearing: 0 }, 1],
    ['sweep', { left: 5, bearing: null }, 0],
    ['lure', { heard: 2 }, 1],
  ]) {
    const events = [];
    const before = { slot: 2, time: 1, me: { [key]: { tick: 0 } } };
    const snap = { ...before, time: 1.1, me: { [key]: { ...reading, tick: 64 } } };
    recoveryCues({ snap, events }, { ...before, slot: 1 }); // Changed seats.
    recoveryCues({ snap, events }, before);
    recoveryCues({ snap, events }, snap);
    recoveryCues({ snap: { ...snap, time: 1.2 }, events }, snap);
    assert.deepEqual(events, [{ what: 'recovery', a: 2, b: tone }]);
  }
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

test('the crew sees the plume, hunters see the repelling floor and old films keep their reach', () => {
  const game = core.newGame(1, 1, 1);
  try {
    const slot = game.join(0);
    const valve = game.scenery().stations.findIndex(s => s.what === STATION.valve);
    game.works(valve, true, 1);
    const { x, z } = decode(game.snapshot(slot)).clouds.find(c => c.kind === GAS.pipe);
    game.root(x, z, 1);
    const frame = game.snapshot(slot);
    const now = decode(frame);
    assert.ok(now.burstReach > 0 && now.burstReach < now.cloudReach);
    const field = game.air(x, z);
    const edge = field.findIndex((d, i) => i % 2 === 1 && d >= now.burstReach && d < (now.cloudReach + now.burstReach) / 2);
    assert.ok(edge > 0, 'the floor continues past the green mist');
    const pixel = field[edge - 1] * 2;
    const data = new Uint8Array(SIZE.tx * SIZE.tz * 2);
    const air = new Air(game, { image: { data } });
    air.update(now);
    assert.ok(data[pixel] > 0 && data[pixel + 1] === 0);
    const crew = data.slice();
    const thin = crew.findIndex((v, i) => i % 2 === 1 && v > 0 && v < now.burstBite * 255);
    const thick = crew.findIndex((v, i) => i % 2 === 1 && v > now.burstBite * 255 + 1 && v < 255);
    assert.ok(thin > 0 && thick > 0);

    // Switch eyes on the same paused frame, then let the last spray clear.
    air.update(now, true);
    assert.equal(data[thin], 0);
    assert.equal(data[thick], 255);
    air.update(now);
    assert.deepEqual(data, crew);
    air.update(now, true);
    air.update({ ...now, tick: now.tick + 1, clouds: [{ kind: GAS.pipe, x, z, level: now.burstBite }] }, true);
    assert.ok(data.every(v => v === 0), 'a harmless leak has no warning line');

    // A version 44 frame ends at the veins, before the pipe fields and the viewer's gear scanner.
    const recovery = now.me.sweep ? 13 : 1;
    air.update(decode(frame.subarray(0, -5 - recovery)));
    assert.equal(data[pixel + 1], crew[pixel], 'the old spray reached as far as the root');
  } finally {
    game.free();
  }
});

test('the air texture agrees with the miner’s exposure as a cloud grows', () => {
  const game = core.newGame(1, 1, 1);
  try {
    const miner = game.join(0);
    const hunter = game.join(1);
    const at = { x: 31.5, z: 63, yaw: Math.PI, pitch: -0.52 };
    game.pose({ power: Array(8).fill(1), actors: [
      { slot: miner, x: 38.9, z: 65.3, yaw: 0 }, { slot: hunter, mimic: true, kind: 1, set: 0.999, ...at },
    ] });
    const pixels = new Uint8Array(SIZE.tx * SIZE.tz * 2);
    const texture = { image: { data: pixels }, needsUpdate: false };
    const air = new Air(game, texture);
    const sample = () => {
      const s = decode(game.snapshot(miner));
      const actor = s.actors.find(a => a.slot === miner);
      assert.ok(actor.alive && actor.human && !actor.mimic);
      const tile = Math.floor(actor.z * SIZE.tz / SIZE.depth) * SIZE.tx
        + Math.floor(actor.x * SIZE.tx / SIZE.width);
      air.update(s);
      assert.ok(Math.abs(pixels[tile * 2] / 255 - s.me.gas) <= 1 / 255,
        `texture ${pixels[tile * 2] / 255} and exposure ${s.me.gas} at tile ${tile}`);
      return { s, tile };
    };

    game.step();
    const clean = sample();
    assert.equal(clean.s.me.gas, 0);
    // Grow a bud and plant it, then stand the miner a few steps from the root.
    let root;
    for (let i = 0; i < 6000 && !root; i++) {
      const ripe = decode(game.snapshot(hunter)).me.incubation === 1;
      game.input(hunter, { ...still.sample(), ...at, buttons: ripe ? BTN.flare : 0 });
      game.step();
      root = decode(game.snapshot(miner)).clouds.find(c => c.kind === GAS.spore);
    }
    assert.ok(root, 'the hunter plants a spore');
    const near = game.air(root.x, root.z);
    const spot = near.findIndex((d, i) => i % 2 === 1 && d > 1.4 && d < 1.8);
    const [x, z] = [(near[spot - 1] % SIZE.tx + 0.5) / 2, (Math.floor(near[spot - 1] / SIZE.tx) + 0.5) / 2];
    game.pose({ power: Array(8).fill(1), actors: [{ slot: miner, x, z, yaw: 0 }] });
    let growing;
    for (let i = 0; i < 3600; i++) {
      game.step();
      if (i % 30) continue;
      growing = sample();
      if (growing.s.me.gas > 0.05) break;
    }
    assert.ok(growing.s.me.gas > 0.05);
    let exposed;
    for (let i = 1; i < 3600; i++) {
      game.step();
      if (i % 30) continue;
      exposed = sample();
      if (exposed.s.me.gas > growing.s.me.gas + 0.1) break;
    }
    assert.ok(exposed.s.me.gas > growing.s.me.gas + 0.1);

    const source = exposed.s.clouds.find(c => {
      const field = game.air(c.x, c.z);
      return field.some((value, i) => i % 2 === 0 && value === exposed.tile);
    });
    assert.ok(source, 'the exposed tile occurs in a sparse source field');
    const field = game.air(source.x, source.z);
    const entry = field.findIndex((value, i) => i % 2 === 0 && value === exposed.tile);
    assert.ok(entry > 0 && field[entry + 1] > 0, 'the miner is away from the source tile');
    assert.ok(field.length < pixels.length, 'the field contains sparse tile indices');
    assert.ok(pixels.some(value => value > 0));
    air.update({ ...exposed.s, tick: exposed.s.tick + 6, clouds: [] });
    assert.ok(pixels.every(value => value === 0), 'removed sources clear their texture');
    assert.equal(texture.needsUpdate, true);
  } finally {
    game.free();
  }
});

test('a hunter is told how much light is on it, and a miner how bright the room is', () => {
  const game = core.newGame(42, 1, 1);
  try {
    const slot = game.join(1);
    let seen = 0;
    for (let i = 0; i < 1200; i++) {
      game.step();
      const s = decode(game.snapshot(slot)), self = s.actors.find((a) => a.slot === slot);
      for (const v of [s.me.light, s.me.daze, self.exposure]) assert.ok(v >= 0 && v <= 1);
      seen = Math.max(seen, Math.abs(self.exposure - s.me.light));
    }
    // Standing still, the skin has caught up with the light.
    assert.ok(seen < 0.6);
    // The tank by the lift starts with two sprays for each miner.
    assert.equal(decode(game.snapshot(slot)).stock, 2);

    // In the same pool of light the room reading can exceed one. Glare on a body cannot.
    const at = { x: LIFT.x, z: LIFT.z, yaw: 0 };
    const actors = [{ ...at, slot: 0, mimic: false }, { ...at, slot, mimic: true }];
    game.pose({ power: Array(8).fill(0), actors });
    assert.equal(decode(game.snapshot(0)).me.light, 0);
    game.pose({ power: Array(8).fill(0), actors, flares: [{ ...at, left: 24 }] });
    assert.ok(decode(game.snapshot(0)).me.light > 1);
    const glare = game.glare(at.x, at.z);
    assert.ok(glare > 0 && glare <= 1);
    assert.equal(decode(game.snapshot(slot)).me.light, glare);
  } finally {
    game.free();
  }
});

test('a hunter is told the light around it as the rules have it, through headlamps, flares and power cuts', () => {
  // A match in which a bot throws a few flares.
  const miners = 4, game = core.newGame(4, miners, 3, AWAKE.flares), sdf = game.table(1), told = new Map(), seen = { maps: 0, spots: 0, off: 0, cuts: 0, flares: 0 };
  // Well clear of the walls, where a tile is read at its own middle.
  const open = (x, z) => sdf[Math.floor(z * 4) * SIZE.gx + Math.floor(x * 4)] > 0.6;
  const lengths = { whole: [], change: [] };
  try {
    for (let slot = 0; slot < miners; slot++) assert.equal(game.harm(slot, true), null, 'a miner is told nothing');
    for (let t = 1; t < 15000; t++) {
      game.step();
      if (t % 6) continue;
      const s = decode(game.snapshot(0));
      if (s.outcome) break;
      for (let slot = miners; slot < miners + 3; slot++) {
        const whole = !told.has(slot), news = game.harm(slot, whole), me = t % 60 === 0 || !news ? decode(game.snapshot(slot)) : null, body = me?.actors.find((a) => a.slot === slot);
        if (!news) { assert.ok(!body.alive || me.me.set >= 1, 'only the dead and the folded go without'); continue; }
        assert.ok(isHarm(news) && !isReport(new Float32Array(news.buffer, 0, 1)));
        lengths[whole ? 'whole' : 'change'].push(news.length);
        if (whole) told.set(slot, new Harm());
        const harm = told.get(slot);
        harm.hear(news);
        if (!body) continue;
        seen.maps++;
        seen.cuts += me.power.slice(0, 6).some((p) => p < 0.5);
        seen.flares += me.flares.length > 0;
        assert.ok(Math.hypot(harm.at.x - body.x, harm.at.z - body.z) < 1 || body.x < 12 || body.z < 12 || body.x > SIZE.width - 12 || body.z > SIZE.depth - 12, 'the square follows the hunter');
        for (let k = 0; k < 300; k++) {
          const x = (Math.floor((harm.at.x - 12) * 2) + (k * 7) % 48 + 0.5) / 2, z = (Math.floor((harm.at.z - 12) * 2) + (k * 11 + (k >> 4)) % 48 + 0.5) / 2;
          if (!open(x, z)) continue;
          seen.spots++;
          seen.off = Math.max(seen.off, Math.abs(harm.told[Math.floor(z * 2) * SIZE.tx + Math.floor(x * 2)] / 255 - game.glare(x, z)));
        }
      }
    }
  } finally {
    game.free();
  }
  assert.ok(seen.maps > 100 && seen.spots > 5000 && seen.cuts > 20 && seen.flares > 5, JSON.stringify(seen));
  assert.ok(seen.off < 0.04, `the map is the rule: ${JSON.stringify(seen)}`);
  const mean = (list) => list.reduce((a, b) => a + b) / list.length;
  assert.ok(mean(lengths.change) < 500 && Math.max(...lengths.whole, ...lengths.change) < 4000, 'and is cheap to send');
});

test('the light on screen slides to what was told, and new ground is there at once', () => {
  const game = core.newGame(5, 1, 1), harm = new Harm();
  try {
    assert.equal(harm.slide(0.1), false, 'nothing was told yet');
    harm.hear(game.harm(1, true));
    assert.deepEqual(harm.shown, harm.told);
    assert.equal(harm.slide(0.016), true, 'the first map has to be drawn');
    assert.equal(harm.slide(0.016), false);
    const i = harm.told.indexOf(Math.max(...harm.told));
    harm.told[i] = 0;
    const was = harm.shown[i];
    assert.ok(harm.slide(0.016) && harm.shown[i] < was && harm.shown[i] > 0, 'part of the way');
    for (let k = 0; k < 60; k++) harm.slide(0.016);
    assert.equal(harm.shown[i], 0);
  } finally {
    game.free();
  }
});

test('predicted hunters and rescuers have to go around each other until the next clear snapshot', () => {
  const game = core.newGame(42, 1, 1);
  const walk = { ...still.sample(), mz: 1, yaw: Math.PI };
  try {
    for (const mimic of [true, false]) {
      let at = { x: LIFT.x, z: LIFT.z - 1.5, vx: 0, vz: 0 };
      game.walls(true, [], [LIFT]);
      for (let i = 0; i < 60; i++) at = game.walk(at, walk, 3, mimic);
      assert.ok(at.z > LIFT.z - 1.5 && at.z < LIFT.z - 0.4);
      game.walls(true, []);
      for (let i = 0; i < 30; i++) at = game.walk(at, walk, 3, mimic);
      assert.ok(at.z > LIFT.z);
    }
  } finally {
    game.free();
  }
});

test('prediction plants a moving hunter on copy and shed, even before the tap is acknowledged', () => {
  const seed = 7;
  const game = core.privateGame(seed, 4, 3, SECRET);
  const slot = game.join(1);
  const net = new NetSession(core, { readyState: 0 }, { seed, miners: 4, mimics: 3, plan: game.plan(), slot });
  try {
    net.receive(game.snapshot(slot));
    const yaw = net.now.actors.find(a => a.slot === slot).yaw;
    let seq = 0;
    const step = (buttons, acknowledge) => {
      const input = { seq: ++seq, yaw, pitch: -0.17, mx: 0, mz: 1, buttons };
      net.frame(TICK, { sample: () => input });
      game.input(slot, input);
      game.step();
      if (acknowledge) net.receive(game.snapshot(slot));
    };
    for (const [tap, job] of [[BTN.use, JOB.morph], [BTN.draw, JOB.shed]]) {
      for (let i = 0; i < 6; i++) step(0, true);
      const { x, z, vx, vz } = net.self;
      assert.ok(Math.hypot(vx, vz) > 0.1);
      for (let i = 0; i < 45; i++) {
        step(i === 0 ? tap : 0, i === 9);
        assert.deepEqual([net.self.x, net.self.z, net.self.vx, net.self.vz], [x, z, 0, 0]);
      }
      assert.equal(net.now.me.job, job);
      for (let i = 0; i < 240 && net.now.me.job; i++) step(0, true);
      const me = net.now.actors.find(a => a.slot === slot);
      assert.equal(me.native, job === JOB.shed);
    }
  } finally {
    net.close();
    game.free();
  }
});

test('remote miners show cell ownership from the newest snapshot on take and release', () => {
  const seed = 1;
  const game = core.privateGame(seed, 4, 3, SECRET);
  const slot = game.join(0);
  const net = new NetSession(core, { readyState: 0 }, { seed, miners: 4, mimics: 3, plan: game.plan(), slot });
  try {
    const taken = new Set();
    let released = false;
    for (let i = 0; i < 18000 && !released; i++) {
      game.step();
      if (i % 2) continue;
      const previous = net.now;
      net.receive(game.snapshot(slot));
      if (!previous) continue;
      for (const miner of net.now.actors.filter(a => !a.mimic && a.slot !== slot)) {
        const before = previous.actors.find(a => a.slot === miner.slot);
        if (!before || miner.core === before.core) continue;
        // Inspect the frame the packet lands, while ordinary motion is delayed.
        net.offset = performance.now() / 1000 - net.now.time;
        assert.equal(net.frame(0, still).actors.get(miner.slot).core, miner.core);
        if (miner.core) taken.add(miner.slot);
        else if (taken.has(miner.slot)) released = true;
      }
    }
    assert.ok(released, 'a remote miner takes and later releases a cell');
  } finally {
    net.close();
    game.free();
  }
});

test('a fold brakes on Space and prediction stops with the shell if packets stall', () => {
  // Here it has to shift over to find room for its shell.
  const seed = 27;
  const game = core.privateGame(seed, 4, 3, SECRET);
  const slot = game.join(1);
  const net = new NetSession(core, { readyState: 0 }, { seed, miners: 4, mimics: 3, plan: game.plan(), slot });
  try {
    net.receive(game.snapshot(slot));
    const hunter = snap => snap.actors.find(a => a.slot === slot);
    const yaw = hunter(net.now).yaw;
    let start;
    for (let seq = 1; seq <= 305; seq++) {
      // Copy what is ahead, walk on, then fold on the move.
      const buttons = seq === 7 ? BTN.use : seq === 170 ? BTN.set : 0;
      const mz = seq > 80 && seq < 170 ? 1 : 0;
      const input = { seq, yaw, pitch: -0.17, mx: 0, mz, buttons };
      net.frame(TICK, { sample: () => input });
      if (seq === 170) {
        start = hunter(net.now);
        assert.ok(Math.hypot(start.x - net.self.x, start.z - net.self.z) < 0.001);
      }
      game.input(slot, input);
      game.step();
      if (seq <= 190) net.receive(game.snapshot(slot));
    }
    const landed = hunter(decode(game.snapshot(slot)));
    assert.ok(net.now.me.set > 0 && net.now.me.set < 1 && landed.set === 1);
    assert.ok(Math.hypot(start.x - landed.x, start.z - landed.z) > 0.3);
    assert.ok(Math.hypot(net.self.x - landed.x, net.self.z - landed.z) < 0.03);
  } finally {
    net.close();
    game.free();
  }
});

test('the guest keeps up as a hunter runs through the Shaft lights', () => {
  const seed = 7;
  const game = core.privateGame(seed, 1, 1, SECRET);
  const miner = game.join(0), slot = game.join(1);
  const net = new NetSession(core, { readyState: 0 }, { seed, miners: 1, mimics: 1, plan: game.plan(), slot });
  try {
    game.pose({ grid: 0, power: Array(8).fill(0), actors: [
      { slot: miner, x: LIFT.x, z: LIFT.z + 1.5, yaw: 0 },
      { slot, mimic: true, native: true, x: LIFT.x, z: LIFT.z + 5, yaw: Math.PI },
    ] });
    game.step();
    net.receive(game.snapshot(slot));
    const move = { ...still.sample(), mz: 1, yaw: Math.PI };
    const late = [];
    let gap = 0, slip = 0, last = 0;
    for (let i = 1; i <= 150; i++) {
      const shown = net.frame(TICK, { sample: () => move }).actors.get(slot);
      game.input(slot, { ...move, seq: net.seq });
      game.step();
      const packet = game.snapshot(slot, game.events());
      const hunter = decode(packet).actors.find(a => a.slot === slot);
      // Compare the view and the feet along the line of travel, including camera smoothing.
      const error = shown.z - hunter.z;
      gap = Math.max(gap, Math.abs(error));
      slip = Math.max(slip, Math.abs(error - last));
      last = error;
      if (i % 2) continue;
      late.push(packet);
      if (late.length > 7) net.receive(late.shift());
    }
    assert.ok(net.now.actors.find(a => a.slot === slot).exposure > 0.2, 'the hunter ran into the light');
    assert.ok(gap < 0.05, `view off by ${gap} m`);
    assert.ok(slip < 0.01, `lost ${slip} m on one step`);
  } finally {
    net.close();
    game.free();
  }
});

test('a hunter can crouch and steer as soon as the spray lets it, even between packets', () => {
  for (const [grid, buttons] of [[1, BTN.crouch], [0, BTN.crouch], [0, 0]]) {
    const seed = 7;
    const game = core.privateGame(seed, 1, 1, SECRET);
    const miner = game.join(0), slot = game.join(1);
    const net = new NetSession(core, { readyState: 0 }, { seed, miners: 1, mimics: 1, plan: game.plan(), slot });
    try {
      game.pose({ grid, power: Array(8).fill(0), actors: [
        { slot: miner, x: LIFT.x, z: LIFT.z + 7.3, yaw: 0 },
        { slot, mimic: true, x: LIFT.x, z: LIFT.z + 5, yaw: Math.PI },
      ] });
      game.step();
      game.input(miner, { ...still.sample(), buttons: BTN.fire });
      game.step();
      game.input(miner, still.sample());
      net.receive(game.snapshot(slot));

      // Hold W through the end of the forced retreat. The guest is seven snapshots behind.
      const move = { ...still.sample(), mz: 1, yaw: Math.PI, buttons };
      const lag = 7, late = [];
      let compared = 0;
      for (let i = 1; i <= 1200 && compared < lag; i++) {
        net.frame(TICK, { sample: () => move });
        game.input(slot, { ...move, seq: net.seq });
        game.step();
        if (i % 2) continue;
        const packet = game.snapshot(slot, game.events());
        late.push(packet);
        if (late.length <= lag) continue;
        net.receive(late.shift());
        const now = decode(packet);
        if (!net.now.me.reeling || now.me.reeling) continue;
        const hunter = now.actors.find(a => a.slot === slot);
        assert.equal(hunter.crouch, !!buttons);
        const error = Math.hypot(net.self.x - hunter.x, net.self.z - hunter.z);
        assert.ok(error < 0.01, `grid ${grid}, buttons ${buttons}, off by ${error} m`);
        compared++;
      }
      assert.equal(compared, lag, 'the server recovered before the guest heard about it');
    } finally {
      net.close();
      game.free();
    }
  }
});

test('a sprayed stride runs backwards, then swerves both ways, and never moves the aim', () => {
  const game = core.newGame(42, 1, 1);
  try {
    game.walls(true, []);
    const at = { x: LIFT.x, z: LIFT.z, vx: 0, vz: 0 };
    const forward = { ...still.sample(), mz: 1 };
    const clean = game.walk(at, forward, 3, true);
    let left = false, right = false, obeys = true;
    for (let n = 0; n <= 100; n++) {
      const wet = { repelled: n / 100 }, idle = game.walk(at, still.sample(), 3, true, wet), step = game.walk(at, forward, 3, true, wet);
      if (idle.z !== at.z) {
        // The wettest legs run back on their own, whatever is held.
        obeys = false;
        assert.deepEqual(step, idle);
      } else {
        assert.ok(obeys, 'the worst of it comes first');
        assert.deepEqual(idle, at);
        assert.ok(step.z < at.z, 'W always makes progress');
      }
      left ||= step.x < at.x;
      right ||= step.x > at.x;
    }
    assert.ok(left && right && !obeys);
    assert.equal(forward.yaw, 0);
    assert.deepEqual(game.walk(at, forward, 3, true, { repelled: 1, stagger: 0.25 }), at, 'no footing in the shove');
    const hit = { repelled: 1 };
    const reeling = game.walk(at, forward, 3, true, hit);
    assert.ok(reeling.z > at.z);
    assert.deepEqual(game.walk(at, still.sample(), 3, true, hit), reeling);
    assert.deepEqual(game.walk(at, { ...forward, mz: -1 }, 3, true, hit), reeling);
    assert.ok(game.walk(at, { ...forward, yaw: Math.PI }, 3, true, hit).z < at.z);
    assert.deepEqual(game.walk(at, forward, 3, true, hit, 1200), clean);
  } finally {
    game.free();
  }
});

test('the report unpacks to its own length, and only once nobody is left to give away', () => {
  const game = core.newGame(33, 4, 3);
  try {
    assert.equal(game.report(), null);
    let last;
    for (let i = 0; i < 60000 && !(last = decode(game.snapshot(0))).outcome; i++) game.step();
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
    const sightings = report.beats.filter(b => b.what === 'firstSight');
    assert.ok(sightings.length > 0);
    assert.equal(new Set(sightings.map(b => b.a)).size, sightings.length);
    for (const b of sightings) assert.ok(of(b.a).mimic && !of(b.b).mimic);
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
    for (const d of s.disguised) assert.ok(!s.actors.some((a) => a.slot === d.handle - DISGUISED), 'listed as a prop and as a mimic');
  }
  assert.ok(hidden > 50, 'mimics did hide');
  game.free();
});

test('the same seed builds the same mine and plays the same match', () => {
  // Telling hunters about the light must not touch the match.
  const run = (watched) => {
    const game = core.newGame(99, 4, 3), scenery = game.scenery();
    for (let i = 0; i < 2400; i++) {
      game.step();
      if (watched && i % 6 === 0) for (const slot of [4, 5, 6]) game.harm(slot, i % 60 === 0);
    }
    const end = game.snapshot(0);
    game.free();
    return { scenery, end };
  };
  assert.deepEqual(run(true), run(false));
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
      const machinery = game.scenery().banks.map((b) => b.which);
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
  const play = (seed) => {
    const s = new LocalSession(core, { seed, miners: 6, mimics: 3, team: 'miner' });
    // Look every sixth step. Unpacking every snapshot is most of the work.
    while (!s.now.outcome && s.now.actors.find((a) => a.slot === s.slot).alive) {
      for (let i = 0; i < 5; i++) { s.game.input(s.slot, { ...south, seq: ++s.seq }); s.game.step(); }
      s.step(south);
      assert.ok(s.now.time < 1800, `mine ${seed} never ends for a miner who only stands there`);
    }
    return s;
  };
  const take = (s, hive) => {
    assert.ok(s.possess(hive), 'there is a body to take');
    const me = s.now.actors.find((a) => a.slot === s.slot);
    assert.deepEqual([me.mimic, me.alive, me.human], [hive, true, true]);
  };
  // The same inputs lead to the same death, so only the mine where it happens is played for each side.
  let eaten = 0, done = false;
  for (let seed = 1; seed < 30 && !done; seed++) {
    const s = play(seed);
    if (!s.now.outcome) {
      eaten ||= seed;
      if (s.now.actors.some((a) => !a.mimic && a.alive && !a.human && !a.held)) { take(s, false); done = true; } else {
        const dead = s.slot;
        assert.equal(s.possess(false), false, 'a trapped survivor cannot be taken over');
        assert.equal(s.slot, dead);
      }
    }
    s.close();
  }
  assert.ok(done, 'someone standing about in the mine gets eaten');
  const s = play(eaten);
  take(s, true);
  s.close();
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
  const setup = { seed: 195, miners: 4, mimics: 3 }, served = { newGame: (...of) => core.privateGame(...of.slice(0, 3), SECRET) };
  for (const hive of [false, true]) {
    const local = new LocalSession(served, { ...setup, team: 'spectate' });
    // A miner in the Shaft watches a hunter fold down and get up again.
    const miner = local.game.join(0), hunter = local.game.join(1), yaw = 0;
    local.game.pose({ power: Array(8).fill(1), actors: [
      { slot: miner, x: 48, z: 13, yaw: Math.PI }, { slot: hunter, mimic: true, kind: 1, x: 48, z: 19, yaw },
      { slot: hunter + 1, mimic: true, kind: 1, x: 31.5, z: 63, yaw },
    ] });
    local.slot = hive ? hunter + 1 : miner;
    const net = new NetSession(core, { readyState: 0 }, { ...setup, plan: local.game.plan(), slot: local.slot });
    let settled = false, revealed = false;
    try {
      for (let tick = 0; tick < 270; tick++) {
        const buttons = tick === 100 || tick === 230 ? BTN.set : 0;
        local.game.input(hunter, { ...still.sample(), yaw, buttons });
        local.step(still.sample());
        // Deliver snapshots at server cadence. Hold the interpolation clock
        // at the arrival of the last packet to exercise the full delay.
        if (tick % 2 === 0) net.receive(local.game.snapshot(local.slot));
        net.offset = performance.now() / 1000 - net.buffer.at(-1).time;
        for (const view of [local.frame(0, still), net.frame(0, still)]) {
          // A miner is not told which barrel is the hunter, only that there is one here now.
          const prop = view.snap.disguised.some(p => p.kind === 1 && Math.hypot(p.x - 48, p.z - 19) < 1);
          assert.equal(view.snap.disguised.some(p => p.handle === DISGUISED + hunter), hive && prop);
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

test('a headlamp burns where it is drawn', async () => {
  // The one curve is written twice, in Rust for the rules and in the shader. Compare every number in it.
  const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const reach = (await read('core/src/tuning.rs')).match(/LAMP_REACH: f32 = ([\d.]+)/)[1];
  const numbers = async (file, from) => {
    const text = await read(file), at = text.indexOf(from);
    assert.ok(at > 0, `${file} has a beam`);
    const body = text.slice(text.indexOf('cone = ', at), text.indexOf('0.035', at) + 5).replace(/\/\/.*/g, '').replace('LAMP_REACH', reach);
    return body.match(/\d+\.\d+/g).map(Number);
  };
  const [rule, drawn] = [await numbers('core/src/light.rs', 'pub fn beam'), await numbers('web/src/gfx/shaders.js', 'float beam(')];
  assert.equal(rule.length, 17);
  assert.deepEqual(drawn, rule);
  const tuning = await read('core/src/tuning.rs'), [wide, bright] = ['LAMP_WIDTH', 'LAMP_POWER'].map((name) => +tuning.match(new RegExp(`${name}: f32 = ([\\d.]+)`))[1]);
  assert.deepEqual(shared.uBeam.value.toArray(), [wide, 1, bright]);
  assert.deepEqual([DIALS.width.game, DIALS.reach.game, DIALS.power.game], [wide, 1, bright]);
});

test('every test bed scene opens on the settings the game has', () => {
  for (const { id, dials } of SCENES) for (const [key, value] of Object.entries(dials)) {
    const { game } = DIALS[key];
    if (game !== undefined) assert.equal(value, game, `${key} in ${id}`);
  }
});

test('the wall trial offers a second click only after rock, and a lamp can still turn it', () => {
  const scene = SCENES.find((s) => s.id === 'pin'), stage = new Stage(core, 7);
  const trial = new scene.trial(core, stage, scene.set(stage).things);
  try {
    for (const defend of [false, true]) {
      trial.deal(scene.dials);
      trial.begin();
      const r = trial.round, { yaw, pitch } = trial.cast[0];
      const click = () => decode(r.game.snapshot(r.hunter.slot)).me.pounce;
      const step = (buttons = 0) => r.step({ yaw, pitch, buttons, mx: 0, mz: 0 });
      assert.equal(click(), 'shove');
      while (!r.now.me.againstWall && !r.over) step();
      assert.ok(r.now.me.againstWall > 0);
      assert.equal(click(), '');
      while (!click() && !r.over) step();
      assert.equal(click(), 'pin');
      if (defend) {
        step(BTN.lamp);
        assert.equal(click(), 'dazzle');
      }
      while (!r.over) step();
      assert.equal(r.now.me.held, defend ? HELD.no : HELD.grappled);
      assert.ok(r.hits.includes(defend ? 'dazzled' : 'wallPin'));
      assert.ok(trial.settle());
    }
  } finally {
    trial.stop();
    stage.free();
  }
});

test('no test bed scene stands its cast inside a machine or a rack', () => {
  for (const seed of [1, 7, 57]) {
    const stage = new Stage(core, seed);
    for (const scene of SCENES) {
      stage.clear();
      for (const t of scene.set(stage, scene.region).things) for (const s of stage.scenery.stations) {
        // A boot and the machine's own radius: WALK_RADIUS and FIXTURE_RADIUS.
        assert.ok(Math.hypot(t.x - s.x, t.z - s.z) > 0.66, `${scene.id} in mine ${seed}: a ${t.what} in station ${s.what}`);
      }
    }
    stage.free();
  }
});

test('only the sender sees each stationary sonar return, including a distant, silent suit', () => {
  const game = core.newGame(7, 3, 2);
  try {
    const hunter = { slot: 3, mimic: true, x: 12, z: 12, yaw: 0, set: 1, kind: 4 };
    const other = { ...hunter, slot: 4, x: 14 };
    const near = { slot: 0, mimic: false, x: 18, z: 12, yaw: 0.25, vx: 2, pitch: -0.5 };
    const far = { ...near, slot: 1, x: 82, crouch: true };
    const pose = (tick) => game.pose({ tick, actors: [hunter, other, near, far], power: [] });
    const prints = (slot) => decode(game.snapshot(slot)).sonarPrints;
    pose(0);
    game.gear(near.slot, KIT.harness, { cells: 1, ore: 4 });
    game.gear(far.slot, KIT.drill);
    game.sonar(hunter.slot);
    pose(30);
    assert.equal(prints(hunter.slot).length, 1);
    game.gear(near.slot, KIT.none);
    near.x = 24;
    near.vx = -1;
    far.x = 80;
    pose(120);
    const heard = prints(hunter.slot);
    assert.deepEqual(heard.map(p => [p.x, p.z, p.yaw, p.crouch]), [[18, 12, 0.25, false], [80, 12, 0.25, true]]);
    assert.deepEqual(heard.map(p => [p.hit, p.vx, p.pitch, p.kit, p.cells, p.ore]), [
      [30, 2, -0.5, KIT.harness, 1, 4], [120, 2, -0.5, KIT.drill, 0, 0],
    ]);
    assert.ok(heard.every(p => !('slot' in p || 'name' in p || 'partner' in p)));
    const old = decode(game.snapshot(hunter.slot).slice(0, -9 * heard.length));
    assert.equal(old.sonarPrints[1].crouch, true);
    assert.equal(old.sonarPrints[1].kit, undefined);
    assert.ok(heard[0].life < heard[1].life);
    assert.deepEqual(prints(near.slot), []);
    assert.deepEqual(prints(other.slot), []);
    far.x = 77;
    pose(180);
    assert.equal(prints(hunter.slot)[1].x, 80);
    pose(320);
    assert.deepEqual(prints(hunter.slot), []);
    game.sonar(hunter.slot);
    pose(380);
    assert.equal(prints(hunter.slot).length, 1);
    hunter.set = 0;
    pose(385);
    hunter.set = 1;
    pose(510);
    assert.deepEqual(prints(hunter.slot), [], 'getting up cancels the wave and its returns');
  } finally {
    game.free();
  }
});

test('the test bed poses a mine by the rules, and leaves nobody else in it', () => {
  const game = core.newGame(7, 8, 4);
  try {
    const { stations } = game.scenery(), { x, z } = stations[0], at = { x, z: z + 5 };
    const power = [0.5, 0, 0, 0, 0, 0, 0, 0], crew = { slot: 2, mimic: false, x: at.x, z: at.z + 5, yaw: 0, lamp: true };
    const hunter = { slot: 9, mimic: true, ...at, yaw: 1, kind: 4, tint: 2, used: true };
    const pose = (more, flares) => { game.pose({ power, flares, actors: [{ ...hunter, ...more }, crew] }); return decode(game.snapshot(9)); };
    const snap = pose({}, [{ x: at.x + 1, z: at.z, left: 20 }]);
    const { slot, kind, tint, used, exposure } = snap.actors.find((a) => a.alive && a.mimic);
    assert.deepEqual({ slot, kind, tint, used }, { slot: 9, kind: 4, tint: 2, used: true });
    assert.deepEqual(snap.actors.filter((a) => a.alive).map((a) => a.slot), [2, 9]);
    assert.deepEqual([snap.power[0], snap.power[1], snap.ambient, snap.flares.length], [0.5, 0, 0.5, 1]);
    // It feels the flare and the lamp, however they were listed.
    assert.ok(Math.abs(exposure - game.glare(at.x, at.z)) < 1e-6 && exposure > 0.3);
    const map = new Harm();
    map.hear(game.harm(9, true));
    assert.ok(Math.max(...map.told) > 0.3 * 255);

    const folded = pose({ set: 1 }, []);
    assert.deepEqual(folded.disguised.map((p) => p.handle), [DISGUISED + 9]);
    assert.equal(folded.actors.find((a) => a.slot === 9).exposure, 0);
    const wait = game.sonar(9);
    assert.ok(wait > 0);
    assert.deepEqual(decode(game.snapshot(9)).events.map((e) => [e.what, e.a]), [['sonar', 9]]);
  } finally {
    game.free();
  }
});

test('a dead grid puts out every lamp and leaves the machines running', () => {
  const game = core.newGame(7, 3, 1);
  const machines = game.scenery().stations.flatMap((st, i) => (st.what === STATION.machine ? [i] : []));
  assert.ok(decode(game.snapshot(0)).regions.slice(1).every(r => r.broken && !r.running), 'every machine starts broken');
  for (const i of machines) game.works(i, false);
  const f = game.snapshot(0), before = decode(f).regions;
  assert.ok(before.some(r => r.lit) && before.slice(1).every(r => r.running));
  // How steady the grid is.
  f[84] = 0;
  decode(f).regions.forEach((r, i) => assert.deepEqual([r.running, r.lit], [before[i].running, false]));
  game.free();
});

test('a hunter is told when its shell has gone still, and nobody else is', () => {
  const game = core.newGame(7, 1, 1), miner = game.join(0), hunter = game.join(1);
  const { veins: [spot] } = game.scenery(), x = spot.x + Math.sin(spot.yaw) * 2, z = spot.z + Math.cos(spot.yaw) * 2;
  game.pose({ power: Array(8).fill(0), actors: [{ slot: hunter, mimic: true, x, z, yaw: 0, set: 0.9, kind: 2 }, { slot: miner, x: 48, z: 14, yaw: 0 }] });
  const still = (slot) => decode(game.snapshot(slot)).me.still;
  // Nearly shut, it finishes folding by itself.
  for (let i = 0; i < 1 / TICK; i++) game.step();
  assert.equal(decode(game.snapshot(hunter)).me.set, 1);
  assert.equal(still(hunter), false);
  for (let i = 0; i < 26 / TICK; i++) game.step();
  assert.deepEqual([still(hunter), still(miner)], [true, false]);
  game.free();
});
