import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { BTN, OUTCOME, decode, loadCore } from '../web/src/core.js';
import { lessons } from '../web/src/first-shift/course.js';
import { demonstrate, Film } from '../web/src/first-shift/film.js';
import { hand } from '../web/src/first-shift/hand.js';
import { Practice } from '../web/src/first-shift/practice.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const lesson = id => lessons.find(item => item.id === id);
const drive = (r, sample, limit = 12000) => {
  for (let i = 0; i < limit && !r.finished; i++) r.frame(1 / 60, { sample: () => sample(r) });
};
const idle = r => ({ ...r.cast[0], buttons: 0, mx: 0, mz: 0 });

test('every lesson records a film and can be completed through live inputs', () => {
  for (const item of lessons) {
    const recording = new Practice(core, item);
    try {
      const film = new Film(recording);
      assert.ok(film.length > 0, item.id);
      assert.equal(film.cuts.length, item.steps.length + 2, item.id);
      for (const frame of film.frames) {
        assert.ok(frame.cue.title && frame.cue.hint, item.id);
        if (frame.reverse) {
          assert.ok(frame.view.snap.disguised.length, item.id);
          assert.ok(![...frame.view.actors.values()].some(a => a.mimic), item.id);
        }
      }
      film.seek(film.length);
      assert.equal(film.cursor, film.length);
      assert.deepEqual(film.frame(1).view.events, []);
      film.skip(-1);
      assert.ok(film.cursor < film.length, item.id);
      const previous = film.cursor;
      film.skip(1);
      assert.ok(film.cursor > previous, item.id);
      film.replay();
      assert.equal(film.cursor, 0);
      const expected = film.frames.slice(1).flatMap(frame => frame.view.events);
      const heard = [];
      while (film.playing) heard.push(...film.frame(1 / 30).view.events);
      assert.deepEqual(heard, expected, item.id);
      assert.ok(expected.length, item.id);
      assert.deepEqual(film.frame(1).view.events, []);
      film.seek(Math.floor(film.length / 2));
      assert.deepEqual(film.frame(1).view.events, []);
    } finally { recording.close(); }

    const attempt = new Practice(core, item);
    try {
      drive(attempt, idle, 1200);
      assert.equal(attempt.passed, false, `${item.id} passed without input`);
    } finally { attempt.close(); }
    const solved = new Practice(core, item);
    try {
      drive(solved, demonstrate);
      assert.equal(solved.passed, true, `${item.id}: ${solved.failure} at step ${solved.index + 1}`);
      if (item.id === 'lift') {
        assert.equal(solved.now.outcome, OUTCOME.escaped);
        assert.equal(solved.body.escaped, true);
      }
      if (item.id === 'ore') assert.ok(solved.now.ore > 0);
      if (item.id === 'haul') assert.ok(!solved.now.me.contest && !solved.now.me.charges && solved.now.actors.every(a => a.alive && !a.held));
      if (item.id === 'relight') assert.ok(solved.now.regions[5].lit && solved.now.regions[5].broken);
      if (item.id === 'kit') assert.equal(solved.now.shop.kits, 2);
      if (item.id === 'repair') assert.ok(solved.now.regions[5].running && !solved.now.regions[5].lit && !solved.now.me.parts);
      if (item.id === 'valve') assert.ok(solved.now.regions[1].burst && !solved.now.regions[1].leaking);
      if (item.id === 'short') assert.ok(solved.now.shop.press.broken && !solved.now.shop.vise.broken);
    } finally { solved.close(); }
  }
});

test('getting up with a ripe bud requires another full incubation and a fresh plant input', () => {
  const r = new Practice(core, lesson('root'));
  const press = buttons => () => ({ ...idle(r), buttons });
  try {
    drive(r, () => r.now.me.incubation < 1 ? demonstrate(r) : idle(r), 1300);
    assert.equal(r.now.me.incubation, 1);
    drive(r, press(BTN.set), 1);
    drive(r, idle, 90);
    assert.equal(r.now.me.incubation, 0);
    assert.equal(r.hint().key, 'Space');
    drive(r, press(BTN.set), 1);
    drive(r, idle, 180);
    assert.ok(r.now.me.incubation > 0 && r.now.me.incubation < 1);
    drive(r, press(BTN.flare), 1000);
    assert.equal(r.now.me.incubation, 1);
    assert.equal(r.passed, false);
    assert.match(r.hint().title, /Let go of G/);
    drive(r, idle, 1);
    drive(r, press(BTN.flare), 1);
    assert.ok(r.passed);
  } finally { r.close(); }
});

test('holding forward through the spray leaves the hunter in the light until it steers', () => {
  const r = new Practice(core, lesson('retreat'));
  try {
    drive(r, () => r.now.me.reeling ? { ...idle(r), mz: 1 } : demonstrate(r), 480);
    assert.ok(r.now.me.reeling);
    assert.ok(r.body.seared);
    assert.equal(r.hint().key, 'A');
    drive(r, demonstrate, 1200);
    assert.ok(r.passed, r.failure);
    assert.ok(r.body.native);
    assert.equal(r.body.seared, false);
  } finally { r.close(); }
});

test('a failed search starts over in a fresh attempt', () => {
  const failed = new Practice(core, lesson('search'));
  try {
    drive(failed, r => ({ ...idle(r), ...hand(r.now.me.work) }));
    assert.ok(failed.failure);
    assert.equal(failed.passed, false);
    const retry = new Practice(core, lesson('search'));
    try {
      assert.equal(retry.index, 0);
      assert.equal(retry.failure, '');
      assert.equal(retry.now.used[114], 0);
      drive(retry, demonstrate);
      assert.equal(retry.passed, true, retry.failure);
    } finally { retry.close(); }
  } finally { failed.close(); }
});

test('the opposing locker encounters preserve the disguise and play their own outcomes', () => {
  for (const [id, outcome] of [['decoy', 'scanMimic'], ['call', 'grapple']]) {
    const r = new Practice(core, lesson(id));
    try {
      const miner = id === 'decoy' ? r.now : r.partner();
      assert.equal(miner.actors.some(actor => actor.mimic), false);
      assert.ok(miner.disguised.length);
      const events = [];
      drive(r, current => {
        events.push(...current.now.events);
        return demonstrate(current);
      });
      events.push(...r.now.events);
      assert.equal(r.passed, true, `${id}: ${r.failure}`);
      assert.ok(events.some(event => event.what === outcome), id);
      if (id === 'call') assert.ok(events.some(event => event.what === 'bluffed'));
    } finally { r.close(); }
  }
});

test('a call silenced between beats draws nobody to the locker', () => {
  const r = new Practice(core, lesson('call'));
  try {
    r.step({ ...idle(r), buttons: BTN.use });
    assert.equal(r.now.me.calling, true);
    r.step(idle(r));
    r.step({ ...idle(r), buttons: BTN.use });
    assert.equal(r.now.me.calling, false);
    drive(r, idle, 480);
    assert.equal(r.index, 0);
    assert.equal(r.failure, '');
    drive(r, demonstrate);
    assert.ok(r.passed, r.failure);
  } finally { r.close(); }
});

test('a headlamp turns violet to gold in the middle of a swing, and all three see the same dial', () => {
  const r = new Practice(core, lesson('haul'));
  try {
    const until = (sample, ready) => { for (let i = 0; i < 900 && !ready(); i++) r.frame(1 / 60, { sample: () => ({ ...idle(r), ...sample }) }); assert.ok(ready()); };
    until({ buttons: BTN.use }, () => r.now.me.contest);
    until({}, () => r.now.me.contest.needle < 0.1);
    const dark = r.now.me.contest;
    until({ buttons: BTN.lamp }, () => r.now.me.contest.needle > 0.6);
    const lit = r.now.me.contest;
    assert.equal(lit.back, dark.back, 'still the same swing');
    assert.ok(lit.to - lit.from > (dark.to - dark.from) * 1.4, `${dark.to - dark.from} to ${lit.to - lit.from}`);
    const dials = r.slots.map(slot => decode(r.game.snapshot(slot)).me.contest);
    for (const dial of dials) for (const k of ['needle', 'rate', 'from', 'to', 'hold', 'hands']) assert.equal(dial[k], dials[0][k]);
    assert.equal(dials[0].hands, 1);
  } finally { r.close(); }
});
