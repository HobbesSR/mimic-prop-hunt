// The ride and the endings are pictures of a match. They must hand over exactly where play begins,
// and never touch the match itself.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { DISGUISED, GRIP, LIFT, OUTCOME, RIDE, STATION, TICK, loadCore } from '../web/src/core.js';
import { LocalSession } from '../web/src/session.js';
import { RideDown, aboard, arrivalCues, ending } from '../web/src/stage.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const still = { sample: () => ({ buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 }) };
const open = (seed, team, miners = 4) => {
  const session = new LocalSession(core, { seed, miners, mimics: 3, team });
  return { session, live: session.frame(0, still), reach: (...line) => session.game.reach(...line) };
};
const names = { mine: 'Harrow Deep', shift: 1 };

test('the ride down gives the crew its order and lets everyone go where the match has them', () => {
  // Six miners start with a cell already in. The order still names the whole wall.
  for (const miners of [4, 6, 8]) {
    const { session, live, reach } = open(11, 'miner', miners);
    const desk = session.game.scenery().stations.find((s) => s.what === STATION.lift);
    const before = structuredClone(live), ride = new RideDown(live, reach, names);
    let staged, lastNote, turned = 0, steps = 0, highest = 0;
    while (!ride.done) {
      staged = ride.dress(TICK, live);
      if (staged.stage.title) lastNote = staged.stage.title.note;
      turned += staged.stage.turn;
      steps += staged.events.filter((e) => e.what === 'footstep').length;
      highest = Math.max(highest, staged.stage.lift);
      for (const a of staged.actors.values()) {
        assert.ok([a.x, a.z, a.yaw, a.y ?? 0, a.vx, a.vz].every(Number.isFinite));
        if (a.mimic) continue;
        // Everyone leaves through the gate, and nobody walks before it is up.
        const wall = Math.abs(Math.abs(a.x - LIFT.x) - LIFT.half) < 0.1 && Math.abs(a.z - LIFT.z) < LIFT.half;
        assert.ok(!wall, `slot ${a.slot} is in the cage wall`);
        assert.ok(Math.hypot(a.x - desk.x, a.z - desk.z) > 0.7, `slot ${a.slot} walks through the desk`);
        if (!aboard(a)) assert.ok(staged.stage.gate > 0.7, 'the gate is up');
      }
    }
    assert.ok(highest > 20 && steps >= miners * 2);
    for (const a of live.actors.values()) {
      const b = staged.actors.get(a.slot);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.02, `slot ${a.slot} jumps`);
      assert.ok(Math.abs(b.y ?? 0) < 0.01 && !(b.set > 0.01));
      if (!a.mimic) assert.ok(Math.abs(Math.sin((a.yaw - b.yaw) / 2)) < 0.02);
    }
    const { coresNeeded, quota } = live.snap;
    assert.equal(lastNote, `Fill all ${coresNeeded} sockets with power cells and load ${quota} richium.`);
    const me = live.actors.get(live.snap.slot);
    assert.ok(Math.abs(Math.sin((ride.facing + turned - me.yaw) / 2)) < 0.02, 'the camera hands over facing the way out');
    assert.ok(Math.abs(ride.t - RIDE) < 1e-6);
    // A clone forgets its classes, so compare like with like.
    assert.deepEqual(structuredClone(live), before, 'the match was not touched');
    session.close();
  }
});

test('a hunter hears the cage and gate once even when a packet crosses both cues', () => {
  const view = { events: [], snap: { landingIn: 2 } };
  arrivalCues(view);
  assert.deepEqual(view.events, [], 'a late join hears only what happens next');
  arrivalCues(view, { landingIn: 4 });
  arrivalCues(view, view.snap);
  assert.deepEqual(view.events.map(e => e.what), ['landed', 'gate']);
});

test('every outcome has an ending from every seat, and it ends in the dark', () => {
  const { session, reach } = open(33, 'spectate');
  while (!session.now.outcome) session.step(still.sample());
  for (const outcome of [OUTCOME.escaped, OUTCOME.eaten, OUTCOME.dark, OUTCOME.abandoned]) {
    for (const actor of session.now.actors) {
      const live = { snap: { ...session.now, outcome, slot: actor.slot }, actors: new Map(session.now.actors.map((a) => [a.slot, a])), events: [] };
      const before = structuredClone(live), stage = ending(live, reach);
      let staged;
      while (!stage.done) {
        staged = stage.dress(TICK * 3, live);
        const eye = staged.stage.free;
        if (eye) assert.ok([eye.x, eye.y, eye.z, eye.yaw, eye.pitch].every(Number.isFinite));
      }
      assert.ok(stage.length < 8 && staged.stage.fade > 0.99);
      assert.deepEqual(live, before);
    }
  }
  session.close();
});

test('the last catch gets the closing shot when two hunters finish together', () => {
  const actors = new Map([[0, { slot: 0 }], [1, { slot: 1 }], [2, { slot: 2, mimic: true, grip: GRIP.digest }],
    [3, { slot: 3, mimic: true, grip: GRIP.digest }]]);
  const events = [{ what: 'eaten', a: 1, b: 2 }, { what: 'eaten', a: 0, b: 3 }, { what: 'over' }];
  const snap = { outcome: OUTCOME.eaten, slot: 1, power: [1] };
  const live = { snap, actors, events };
  const shot = { x: 0, y: 1, z: 2, yaw: 0, pitch: 0 };
  const stage = ending(live, () => 1, (s, hunter, miner) => {
    assert.equal(s, snap);
    assert.equal(hunter, actors.get(3));
    assert.equal(miner, actors.get(0));
    return () => shot;
  });
  assert.equal(stage.dress(TICK, live).stage.free, shot);
});

test('something that rode up in disguise stays a prop until it moves', () => {
  const { session, live, reach } = open(5, 'miner');
  const me = live.snap.slot, stowaway = [...live.actors.values()].find((a) => a.mimic) ?? { ...live.actors.get(me), slot: 5, mimic: true };
  const actors = new Map(live.actors);
  actors.set(me, { ...actors.get(me), x: LIFT.x, z: LIFT.z - 1, escaped: true });
  actors.set(stowaway.slot, { ...stowaway, x: LIFT.x + 1, z: LIFT.z, set: 1, kind: 2, native: false });
  const prop = { handle: DISGUISED + stowaway.slot, kind: 2, tint: 0, used: false, x: LIFT.x + 1, z: LIFT.z, yaw: 0, tag: 0 };
  const view = { snap: { ...live.snap, outcome: OUTCOME.escaped, disguised: [prop] }, actors, events: [] };
  const stage = ending(view, reach);
  let woke = null;
  while (!stage.done) {
    const { snap, actors: now, stage: s } = stage.dress(TICK, view);
    const hidden = snap.disguised.some((p) => p.handle === prop.handle), body = now.get(stowaway.slot);
    assert.equal(hidden, body.set >= 1, 'it is drawn once, as one thing or the other');
    assert.equal(body.y, s.lift);
    if (hidden) assert.equal(snap.disguised[0].y, s.lift, 'and it rises with the floor');
    else woke ??= stage.t;
  }
  assert.ok(woke > 2 && woke < 5);
  session.close();
});
