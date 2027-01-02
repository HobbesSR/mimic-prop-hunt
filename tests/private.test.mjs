// A match on a server, as a miner's browser is told of it: docs/15.1-private-matches.md.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ALIKE, AWAKE, DISGUISED, FOCUS, KINDS, TICK, decode, loadCore, propAt } from '../web/src/core.js';
import { NetSession } from '../web/src/session.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const MINERS = 4, MIMICS = 3, HUNTER = MINERS;
const secret = (n) => [n, 0x9e3779b9, 41, 0xfffffff0 - n];
const start = (seed) => core.privateGame(seed, MINERS, MIMICS, secret(seed));
const place = (p) => `${p.x},${p.z}`;

for (const awake of [0, AWAKE.lightBoard]) test(`a client can build the rock and the cradles, and nothing that would give the rest away (awake ${awake})`, () => {
  const [one, other] = [3, 4].map((n) => core.privateGame(11, MINERS, MIMICS, secret(n), awake));
  const outline = core.outline({ seed: 11, miners: MINERS, mimics: MIMICS, awake: one.awake, plan: one.plan() });
  assert.equal(one.awake, AWAKE.salvage | AWAKE.toolWear | AWAKE.shutLids | AWAKE.wallPin | awake);
  assert.equal(outline.awake, one.awake);
  try {
    const [real, known, elsewhere] = [one, outline, other].map((g) => g.scenery());
    assert.deepEqual(known.sdf, real.sdf);
    assert.deepEqual(known.stations, real.stations);
    assert.deepEqual(known.veins, real.veins);
    assert.ok(known.outline && !real.outline);
    assert.ok(known.props.length > 0 && known.props.length < 20);
    assert.deepEqual(known.props, real.props.filter((p) => KINDS[p.kind].name === 'cell cradle'));
    assert.deepEqual(known.props, real.props.slice(0, known.props.length), 'the cradles keep their handles');
    // The same seed under another secret has the same rock and other furniture.
    assert.deepEqual(elsewhere.sdf, real.sdf);
    const boxes = new Set(real.props.slice(known.props.length).map(place));
    assert.ok(!elsewhere.props.slice(known.props.length).some((p) => boxes.has(place(p))));
    assert.throws(() => core.outline({ seed: 11, miners: MINERS, mimics: MIMICS, plan: one.plan().slice(0, 30) }), /cannot build/);
  } finally {
    for (const g of [one, other, outline]) g.free();
  }
});

test('there is room to draw every prop at once, as when a match ends', () => {
  let checked = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const game = core.privateGame(seed, 8, 4, secret(seed));
    if (!game) continue;
    checked++;
    const alike = KINDS.map(() => 0);
    for (const p of game.scenery().props) alike[p.kind]++;
    game.free();
    // Every hunter could be wearing the commonest.
    assert.ok(Math.max(...alike) + 4 <= ALIKE, `${Math.max(...alike)} of a kind in mine ${seed}`);
  }
  assert.ok(checked > 0, 'at least one mine could be furnished');
});

test('a miner is shown real props and copies alike, and a hunter is told which are which', () => {
  const game = start(21), outline = core.outline({ seed: 21, miners: MINERS, mimics: MIMICS, plan: game.plan() });
  let copies = 0, focused = 0, shared = 0, folded = 0;
  try {
    const scenery = outline.scenery(), real = new Map(game.scenery().props.map((p, h) => [place(p), h]));
    const places = new Map(), numbers = new Map();
    for (let tick = 0; tick < 60 * 150; tick++) {
      game.step();
      if (tick % 15) continue;
      const [miner, mate, hunter] = [0, 1, HUNTER].map((slot) => decode(game.snapshot(slot, game.events())));
      if (miner.outcome || !miner.actors.find((a) => a.slot === 0).alive) break;
      for (const p of miner.disguised) {
        assert.ok(p.handle >= 2000, `${p.handle} is no true handle`);
        // The number belongs to the prop, for everybody in the crew and for as long as it stands there.
        const at = place(p), same = mate.disguised.find((q) => place(q) === at);
        if (same) { shared++; assert.equal(same.handle, p.handle); }
        if (places.has(p.handle)) assert.equal(places.get(p.handle), at);
        places.set(p.handle, at);
        // A hunter can fold again on the same spot under a new number. Real props keep theirs.
        if (real.has(at)) {
          if (numbers.has(at)) assert.equal(numbers.get(at), p.handle);
          numbers.set(at, p.handle);
        } else copies++;
      }
      assert.deepEqual(miner.disguised.map((p) => p.handle), miner.disguised.map((p) => p.handle).sort((a, b) => a - b));
      assert.equal(miner.actors.filter((a) => a.mimic).some((a) => a.set === 1), false);
      if (miner.me.focus === FOCUS.prop) { focused++; assert.ok(propAt(scenery, miner, miner.me.focusId), 'what a miner faces is in the list'); }
      const hive = hunter.actors.filter((a) => a.mimic && a.alive && !a.native && a.set === 1);
      const shells = hunter.disguised.filter((p) => p.handle >= DISGUISED);
      assert.deepEqual(shells.map((p) => [p.handle, place(p)]), hive.map((a) => [DISGUISED + a.slot, place(a)]));
      folded += hive.length;
      for (const p of hunter.disguised) if (p.handle < DISGUISED) assert.equal(p.handle, real.get(place(p)));
    }
    assert.ok(copies && focused, `${copies} copies seen and ${focused} props faced`);
    assert.ok(shared && folded, `${shared} shared sightings and ${folded} folded hunters`);
  } finally {
    outline.free();
    game.free();
  }
});

test('walking among props that come into view never pulls the player about', () => {
  for (const seed of [5, 21]) {
    const game = start(seed), slot = game.join(0), late = [];
    const net = new NetSession(core, { readyState: 0 }, { seed, miners: MINERS, mimics: MIMICS, plan: game.plan(), slot });
    let yaw = 0, walked = 0, worst = 0, was;
    try {
      net.receive(game.snapshot(slot));
      for (let tick = 1; tick < 60 * 40; tick++) {
        // Turn whenever something is in the way, so that it is always walking into one thing or another.
        const now = net.self;
        if (tick % 30 === 0) { if (was && Math.hypot(now.x - was.x, now.z - was.z) < 0.6) yaw += 1.1; else yaw += 0.13; was = { ...now }; }
        const input = { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 };
        net.frame(TICK, { sample: () => ({ ...input }) });
        game.input(slot, { ...input, seq: net.seq });
        game.step();
        // A round trip of a tenth of a second.
        late.push(game.snapshot(slot, game.events()));
        if (late.length <= 6) continue;
        const flat = late.shift();
        if (tick % 2) continue;
        const from = { ...net.self };
        net.receive(flat);
        const me = net.now.actors.find((a) => a.slot === slot);
        if (!me.alive || me.held || net.now.me.held) break;
        worst = Math.max(worst, Math.hypot(net.self.x - from.x, net.self.z - from.z));
        walked = tick;
      }
      assert.ok(walked > 600, `${walked} steps before something had hold of them`);
      assert.ok(worst < 0.02, `corrected by ${worst} m in mine ${seed}`);
    } finally {
      net.close();
      game.free();
    }
  }
});

test('no single rank by order, number, turn, lid or tint gives away a copy at first sight', () => {
  const met = [];
  for (let seed = 1; seed <= 10; seed++) {
    const game = start(seed), known = new Set(), real = new Set(game.scenery().props.map(place));
    for (let tick = 0; tick < 60 * 420; tick++) {
      game.step();
      if (tick % 12) continue;
      const s = decode(game.snapshot(0, game.events()));
      if (s.outcome || !s.actors.find((a) => a.slot === 0).alive) break;
      s.disguised.forEach((p, k) => {
        if (known.has(p.handle)) return;
        known.add(p.handle);
        met.push({ kind: p.kind, copy: !real.has(place(p)), order: k / s.disguised.length, number: p.handle, turn: Math.abs(p.yaw), lid: +p.used, tint: p.tint });
      });
    }
    game.free();
  }
  const copies = met.filter((p) => p.copy), props = met.filter((p) => !p.copy);
  assert.ok(copies.length > 100, `${copies.length} copies met`);
  for (const sign of ['order', 'number', 'turn', 'lid', 'tint']) {
    let wins = 0, tries = 0;
    // Hunters have their favourite shapes, which anybody can see. Set each copy beside real ones of its kind.
    for (const c of copies) for (const p of props) if (p.kind === c.kind) { tries++; wins += c[sign] > p[sign] ? 1 : c[sign] === p[sign] ? 0.5 : 0; }
    // A half is a coin toss. A hunter wears one shell for several hides, so this few copies wander a tenth either way.
    // Over 87 matches the numbers of 1,371 copies averaged 0.504. A true handle would score 1.
    const right = wins / tries;
    assert.ok(Math.abs(right - 0.5) < 0.17, `${sign} is right ${right.toFixed(2)} of the time, over ${copies.length} copies`);
  }
});
