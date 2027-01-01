// The view in a grip, and which way a pull tells you to swing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRIP, HELD, JOB, PULL_ARC } from '../web/src/core.js';
import { wrap } from '../web/src/session.js';
import { worksite } from '../web/src/gfx/worksite.js';
import { Lock, Purchase, bout, grip, swingTo, swungBy, urge } from '../web/src/struggle.js';

const contest = (more) => ({ hold: 0.6, hands: 1, side: 0, half: 0.3, lean: 0, pull: 0, base: 0, ...more });

test('a miner is told the way the arms give, and nothing once they are with it', () => {
  assert.deepEqual([urge(contest({ side: 0.8 }), false).way, urge(contest({ side: -0.8 }), false).way], [1, -1]);
  assert.ok(urge(contest({ side: 0.9 }), false).much > urge(contest({ side: 0.5 }), false).much);
  const { well, much } = urge(contest({ side: 0.2 }), false);
  assert.ok(well && much === 0);
});

test('a hunter is told to get away, and turns back only when it is caught at the end of its reach', () => {
  const at = (side, pull, lean, was) => urge(contest({ side, pull, lean }), true, was);
  assert.equal(at(0.2, 0, 0.2, 1).way, 1);
  assert.equal(at(0.8, 0, 1, 1).way, 1, 'they have not caught up');
  assert.equal(at(0.8, 0.8, 1, 1).way, -1);
  assert.equal(at(0.7, 0.75, 0.8, -1).way, -1, 'and it goes on that way');
  assert.equal(at(0.8, 0, 1, 1).much, 0);
});

test('the view in a grip never leaves the bodies, and is drawn in gently', () => {
  const me = { x: 0, z: 1, mimic: false }, hunter = { slot: 4, x: 0, z: 0, mimic: true };
  const held = grip({ me: { held: HELD.grappled } }, me, hunter, 0.1);
  assert.ok(Math.abs(wrap(held.yaw)) < 1e-9, 'straight at the hunter');
  const input = { yaw: 2.8, pitch: -1.2 }, lock = new Lock(), first = input.yaw;
  lock.hold(1 / 60, input, held);
  assert.ok(input.yaw > first - 0.7, 'no snap');
  for (let i = 0; i < 90; i++) lock.hold(1 / 60, input, held);
  // Whatever the mouse does from here.
  for (const push of [3, -3, 1.5, -0.2]) {
    [input.yaw, input.pitch] = [input.yaw + push, input.pitch + push];
    lock.hold(1 / 60, input, held);
    assert.ok(Math.abs(wrap(input.yaw)) <= held.arc + 1e-9 && Math.abs(input.pitch - 0.1) <= held.tip + 1e-9);
  }
  lock.hold(1 / 60, input, null);
  assert.equal(lock.by, null);
  assert.equal(grip({ me: { held: HELD.snared, contest: null } }, me, hunter, 0), null, 'a snare still lets you turn and spray');
});

test('swinging right looks right, and a catch is dragged to where a good pull looks', () => {
  const c = contest({ side: 0.8, base: 0.4 });
  assert.ok(wrap(swingTo(c, 1) - c.base) < 0);
  const at = { x: 3, z: 5 }, v = { x: at.x - Math.sin(0.4), z: at.z - Math.cos(0.4) };
  assert.ok(Math.abs(swungBy(swingTo(c, 0.5), at, v) - 0.5) < 1e-9);
  const h = { slot: 4, mimic: true, partner: 1, grip: GRIP.grapple, x: v.x - Math.sin(0.4), z: v.z - Math.cos(0.4) };
  const actors = new Map([{ slot: 0, job: JOB.pull, jobT: 0.4, ...at }, { slot: 1, held: HELD.grappled, ...v }, h].map((a) => [a.slot, a]));
  const drag = bout({ snap: { slot: 0, me: { contest: { ...c, hold: 1 }, held: HELD.no } }, actors }).get(1);
  const seen = Math.atan2(at.x - v.x - drag.x, at.z - v.z - drag.z);
  assert.ok(Math.abs(wrap(seen - c.base) + 0.8 * PULL_ARC) < 0.02, `${seen}`);
  // Everybody else sees the arms come open, and not which way to pull.
  const other = bout({ snap: { slot: 7, me: { contest: null, held: HELD.no } }, actors: new Map([...actors, [7, { slot: 7, x: 9, z: 9 }]]) }).get(1);
  assert.ok(Math.abs(other.hold - 0.6) < 1e-9 && Math.abs(other.x * Math.cos(0.4) - other.z * Math.sin(0.4)) < 1e-9);
});

test('two catches stay with their own hands even when the other miner is nearer', () => {
  const left = { slot: 0, x: 0, z: 0, held: HELD.grappled };
  const right = { slot: 1, x: 1.5, z: 0, held: HELD.grappled };
  const helper = { slot: 2, x: 1, z: 0, job: JOB.pull, jobT: 0.25, partner: 0 };
  const others = [
    { slot: 3, mimic: true, partner: 0, x: -1, z: 0 },
    { slot: 4, mimic: true, partner: 1, x: 2.5, z: 0 },
    { slot: 5, x: 0.5, z: 0, job: JOB.none },
  ];
  const people = [left, right, helper, ...others];
  const actors = new Map(people.map(a => [a.slot, a]));
  const view = (slot, c) => ({ actors, snap: { slot, me: { contest: c, held: actors.get(slot).held }, actors: people } });
  const own = view(2, contest({ hold: 0.75 }));
  assert.equal(worksite(helper, {}, own.snap), left);
  assert.equal(bout(own).get(0).mine, true);
  assert.equal(bout(view(5, null)).has(1), false, 'the other hunter still has both arms closed');

  const second = actors.get(5);
  Object.assign(second, { job: JOB.pull, jobT: 0.625, partner: 1 });
  assert.equal(worksite(second, {}, own.snap), right);
  const watching = bout(view(4, null));
  assert.equal(watching.get(0).hold, 0.75);
  assert.equal(watching.get(1).hold, 0.375);
  assert.equal(bout(view(3, contest())).get(0).mine, true);
  assert.equal(bout(view(1, contest())).get(1).mine, true);

  const feel = new Purchase();
  const strike = { what: 'strike', a: helper.slot, b: 1 };
  feel.update(1 / 60, { ...view(1, contest()), events: [strike] });
  assert.equal(feel.tore, 0, 'the other miner cannot feel this heave');
  feel.update(1 / 60, { ...view(0, contest()), events: [strike] });
  assert.equal(feel.tore, 1);

  left.held = HELD.no;
  assert.equal(worksite(helper, {}, own.snap), null, 'release cannot transfer the grip');
  helper.partner = -1;
  assert.equal(worksite(helper, {}, own.snap), right, 'older films only have distance');
});

test('a recorded helper can face the farther of two catches', () => {
  // Older films have the straight-ahead bearing in the helper's own view.
  const helper = { slot: 1, x: 0, z: 0, job: JOB.pull, jobT: 0.3, partner: -1 };
  const far = { slot: 0, x: 0, z: -1, held: HELD.grappled };
  const near = { slot: 2, x: 0.2, z: -0.5, held: HELD.grappled };
  const snap = {
    slot: 1, me: { contest: contest({ base: 0 }) },
    actors: [helper, far, near, { slot: 3, mimic: true, partner: 0, x: 0, z: -2 }, { slot: 4, mimic: true, partner: 2, x: 1, z: 0 }],
  };
  const actors = new Map(snap.actors.map(a => [a.slot, a]));
  assert.equal(worksite(helper, {}, snap), far);
  assert.equal(bout({ snap, actors }).get(0).mine, true);
  assert.equal(worksite(helper, {}, { ...snap, slot: 4 }), near);
});

test('landing a pull shows at once, grows while you stay on it, and goes when you lose it', () => {
  const feel = new Purchase(), at = (slot, more) => [slot, { slot, x: 0, z: 0, ...more }];
  const side = (slot, side, events = [], more = {}) => ({ snap: { slot, me: { contest: contest({ side, ...more.c }), held: more.held ?? HELD.no } },
    actors: new Map([at(0, { job: JOB.pull }), at(1, { held: HELD.grappled }), at(4, { mimic: true }), at(6, { job: JOB.pull, x: 30 })]), events });
  const run = (seconds, view) => { for (let t = 0; t < seconds; t += 1 / 60) feel.update(1 / 60, view); };
  run(0.5, side(0, 0.9));
  assert.ok(feel.on < 0.01 && feel.beat === 0 && feel.stay === 0, 'nothing while it is wrong');
  feel.update(1 / 60, side(0, 0.1));
  assert.equal(feel.beat, 1, 'the moment it lands');
  run(0.2, side(0, 0.1));
  const early = feel.stay;
  assert.ok(feel.on > 0.9);
  run(1.6, side(0, 0.1));
  assert.ok(feel.stay > early && feel.stay === 1 && feel.beat < 0.01);
  const heave = (a, b) => [{ what: 'strike', a, b }];
  feel.update(1 / 60, side(0, 0.1, heave(0, 0.9)));
  assert.ok(feel.beat > 0.9 && feel.tore === 0.9, 'a good heave of your own');
  run(1.5, side(0, 0.1));
  feel.update(1 / 60, side(0, 0.1, [...heave(6, 1), ...heave(0, -1)]));
  assert.ok(feel.beat < 0.01 && feel.tore === 0, 'not somebody else at the far end of the mine, and not a bad one');
  run(0.5, side(0, 0.9));
  assert.ok(feel.on < 0.01 && feel.stay === 0);
  feel.update(1 / 60, { ...side(0, 0), snap: { slot: 0, me: { contest: null } } });
  // The hunter does well where they are not pulling, and is glad of the heaves that fail.
  run(0.5, side(4, 0.8));
  assert.ok(feel.on > 0.9);
  run(1.5, side(4, 0.8));
  feel.update(1 / 60, side(4, 0.8, heave(0, -1)));
  assert.ok(feel.beat > 0.6 && feel.tore === 0);
  // Whoever is caught cannot do well or badly, but feels each heave that helps.
  feel.update(1 / 60, { ...side(0, 0), snap: { slot: 0, me: { contest: null } } });
  run(0.3, side(1, 0, [], { held: HELD.grappled }));
  assert.ok(feel.on === 0 && feel.beat === 0);
  feel.update(1 / 60, side(1, 0, heave(0, 0.8), { held: HELD.grappled }));
  assert.ok(feel.beat > 0.8);
});
