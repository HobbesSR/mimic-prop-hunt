import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import miniatures from '../art/miniatures.json' with { type: 'json' };
import { BTN, JOB, KIT, OUTCOME, TICK, decode, loadCore } from '../web/src/core.js';
import { lessons } from '../web/src/first-shift/course.js';
import { demonstrate, Film } from '../web/src/first-shift/film.js';
import { hand } from '../web/src/first-shift/hand.js';
import { gesture } from '../web/src/gestures.js';
import { diagram, lessonArt, lessonPreview, picture, rows, takeaways } from '../web/src/illustrations.js';
import { Practice } from '../web/src/first-shift/practice.js';
import { NetSession } from '../web/src/session.js';
import { swingTo } from '../web/src/struggle.js';
import { WorkInput, workDirection, nearestKey } from '../web/src/work.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const lesson = id => lessons.find(item => item.id === id);
const drive = (r, sample, limit = 12000) => {
  for (let i = 0; i < limit && !r.finished; i++) r.frame(1 / 60, { sample: () => sample(r) });
};
const idle = r => ({ ...r.cast[0], buttons: 0, mx: 0, mz: 0 });

function checkLoad(portrait, frame, lesson) {
  const cargo = miniatures.portraits[portrait]?.carry;
  if (!cargo) return;
  const { actors, snap } = frame.view;
  assert.ok(actors.get(snap.slot)[cargo], `${lesson} step ${frame.part + 1} shows ${portrait} without ${cargo}`);
}

test('every lesson records a film and can be completed through live inputs', () => {
  for (const item of lessons) {
    const recording = new Practice(core, item);
    try {
      const art = lessonArt[item.id];
      assert.ok(art?.photo && art.why, item.id);
      assert.equal(art.steps.length, item.steps.length, item.id);
      const [from, to] = lessonPreview(item.id);
      assert.ok(picture(from) && picture(to), item.id);
      assert.ok(Object.values(rows).some(group => group.includes(takeaways[item.id])), item.id);
      const film = new Film(recording);
      for (const [part, [before, after]] of art.steps.entries()) {
        assert.ok(picture(before), item.id);
        if (after) assert.ok(picture(after), item.id);
        const frames = film.frames.filter(frame => frame.part === part);
        checkLoad(before, frames[0], item.id);
        checkLoad(after, frames.at(-1), item.id);
      }
      assert.ok(film.length > 0, item.id);
      assert.ok(film.cuts.length >= item.steps.length + 2, item.id);
      const transitions = film.cuts.filter(i => film.frames[i].cue.completed);
      assert.equal(transitions.length, item.steps.filter(step => step.cut || step.release).length, item.id);
      if (item.id === 'sweep') {
        const first = film.frames.find(frame => frame.view.snap.me.sweep.left > 0);
        const opened = film.frames.findIndex(frame => frame.view.events.some(e => e.what === 'loot'));
        const drill = film.frames[opened];
        const plan = film.frames.find(frame => frame.cue.map);
        assert.ok(first && drill && plan && first.view.snap.tick < drill.view.snap.tick);
        assert.equal(first.view.snap.me.offer, JOB.none, 'the case starts out of reach');
        assert.equal(drill.view.actors.get(recording.slot).kit, KIT.drill);
        const receipt = film.history(opened).filter(item => item.age === 0).map(item => item.event);
        assert.deepEqual(receipt, drill.view.events, 'a seek restores the find and its confirmations in order');
        assert.equal(first.view.snap.me.sweep.tick, drill.view.snap.me.sweep.tick);
        assert.ok(Math.cos(first.view.snap.me.sweep.bearing - first.look.yaw) > 0.9, 'the first reply points ahead');
        assert.ok(drill.view.snap.tick < plan.view.snap.me.sweep.tick, 'a real find before the imitation');
        assert.ok(plan.view.snap.me.sweep.left > 0);
        assert.equal(plan.view.snap.me.sweep.bearing, Math.fround(Math.PI / 2));
        assert.ok(plan.view.snap.actors.every(a => !a.mimic), 'the tag gives away no hunter');
      }
      if (item.id === 'call') {
        for (const title of ['Steer into green', 'Let go']) {
          assert.ok(film.cuts.some(index => film.frames[index].cue.title === title), title);
        }
      }
      if (item.id === 'root') assert.ok(film.cuts.length < 20, 'progress updates do not become holds');
      for (const frame of film.frames) {
        assert.ok(frame.cue.title && frame.cue.hint, item.id);
        if (frame.part >= 0 && frame.part < item.steps.length) {
          assert.ok(gesture(frame.cue.key), `${item.id}: ${frame.cue.title} needs a pictured input or wait`);
        }
        if (frame.view.work && !frame.reverse) {
          const aim = workDirection(frame.view.work);
          assert.equal(frame.cue.key, aim ? 'E + ' + nearestKey(aim) : 'Hold E', item.id);
        }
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
      assert.equal(film.playing, false);
      film.playing = true;
      film.frame(100);
      assert.equal(film.cursor, film.cuts[1]);
      assert.equal(film.playing, false);
      film.replay();
      film.continuous = true;
      film.playing = true;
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
      const start = solved.now;
      drive(solved, demonstrate);
      assert.equal(solved.passed, true, `${item.id}: ${solved.failure} at step ${solved.index + 1}`);
      if (item.id === 'lift') {
        assert.equal(solved.now.outcome, OUTCOME.escaped);
        assert.equal(solved.body.escaped, true);
      }
      if (item.id === 'ore') assert.ok(solved.now.ore > 0);
      if (item.id === 'haul') assert.ok(!solved.now.me.contest && !solved.now.me.charges && solved.now.actors.every(a => a.alive && !a.held));
      if (item.id === 'relight') assert.ok(solved.now.regions[5].lit && solved.now.regions[5].broken);
      if (item.id === 'kit') assert.ok(solved.now.me.parts && solved.now.shop.kits === 1 && solved.body.kit === KIT.crimper);
      if (item.id === 'bench') {
        assert.equal(start.me.wear, 1);
        assert.equal(solved.now.shop.kits, start.shop.kits);
        assert.equal(solved.body.kit, KIT.none);
        assert.deepEqual(solved.now.tools.map(t => [t.kit, t.wear]), [[KIT.drill, 0]], 'mended, and left for a partner');
      }
      if (item.id === 'repair') assert.ok(solved.now.regions[5].running && !solved.now.regions[5].lit && !solved.now.me.parts);
      if (item.id === 'valve') assert.ok(!solved.now.regions[1].burst && !solved.now.regions[1].leaking && !solved.now.me.parts && solved.body.kit === KIT.crimper);
      if (item.id === 'copy') {
        const [echo] = solved.now.sonarPrints;
        assert.ok(echo.cells && echo.ore && Math.abs(echo.vz) > 1, 'catch a loaded miner in motion');
      }
      if (item.id === 'sweep') assert.ok(solved.now.me.sweep.boost > 0 && solved.now.me.sweep.charge === solved.now.me.sweep.capacity);
      if (item.id === 'lure') assert.ok(solved.now.me.lure.heard > 0 && solved.partner().me.sweep.bearing !== null);
      if (item.id === 'short') assert.ok(solved.now.shop.press.broken && !solved.now.shop.vise.broken);
    } finally { solved.close(); }
  }
});

test('holding the last pull keeps the result in view until the player releases E', () => {
  const r = new Practice(core, lesson('lift'));
  try {
    for (const step of [0, 1]) {
      for (let i = 0; i < 900 && !r.awaitRelease; i++) r.step(demonstrate(r));
      assert.equal(r.index, step);
      assert.equal(r.hint().key, 'Release E');
      const result = r.now;
      drive(r, () => ({ ...idle(r), buttons: BTN.use | BTN.hand, mx: 1 }), 300);
      assert.equal(r.now, result, 'keep the call clock and the player on the same frame');
      drive(r, idle, 1);
      assert.equal(r.index, step + 1);
      assert.ok(!r.now.me.work);
    }
  } finally { r.close(); }
});

test('a single released tick at the same bench or pipe is enough for the next press', () => {
  for (const id of ['kit', 'valve']) {
    const r = new Practice(core, lesson(id));
    try {
      for (let i = 0; i < 1500 && !(r.awaitRelease && r.action.release); i++) r.step(demonstrate(r));
      assert.equal(r.hint().key, 'Release E');
      r.step(idle(r));
      r.step({ ...idle(r), buttons: BTN.use });
      if (id === 'kit') {
        r.step(idle(r));
        assert.ok(r.passed && r.now.me.parts);
      } else {
        assert.ok(r.now.me.work && r.now.me.parts);
        drive(r, demonstrate);
        assert.ok(r.passed && !r.now.regions[1].burst);
      }
    } finally { r.close(); }
  }
});

test('the tag drill recovers an early E and explains why a pulse cancels the signal', () => {
  const r = new Practice(core, lesson('lure'));
  try {
    r.step({ ...idle(r), buttons: BTN.set });
    drive(r, () => ({ ...idle(r), buttons: BTN.use }), 90);
    assert.equal(r.hint().key, 'Release E');
    r.step(idle(r));
    r.step({ ...idle(r), buttons: BTN.use });
    assert.ok(r.now.me.calling);
    r.step({ ...idle(r), buttons: BTN.alt });
    assert.match(r.failure, /tag went quiet.*sonar/i);
  } finally { r.close(); }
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

test('a drag moves smoothly between ticks and catches only one repair lead', () => {
  const r = new Practice(core, lesson('bench'));
  const hand = new WorkInput(), held = new Set(['KeyE']);
  const use = { ...idle(r), buttons: BTN.use };
  const input = {
    sample() {
      const pull = hand.sample(held);
      return { ...use, buttons: BTN.use | BTN.hand, mx: pull?.x ?? 0, mz: pull?.z ?? 0 };
    },
  };
  const drag = (time, x = 18) => {
    hand.guide(r.now.me.work);
    hand.move(x, 0, 1, time);
    return r.frame(TICK / 2, input);
  };
  try {
    r.step(use);
    const start = r.now.me.work.x;
    for (let ms = 0; ms < 160; ms += 8) drag(ms, ms % 16 ? 1 : -1);
    assert.equal(r.now.me.work.x, start, 'a quivering mouse leaves the wire alone');
    drag(160);
    drag(168);
    const halfway = drag(176);
    assert.ok(start < halfway.work.x && halfway.work.x < halfway.snap.me.work.x);
    // Every socket lies to the right. Keep dragging beyond the first click.
    for (let ms = 184; ms <= 1600; ms += 8) drag(ms);
    assert.equal(r.now.me.work.stop, 1);
    assert.equal(r.now.me.work.x, start);
    for (let ms = 1608; ms < 1904; ms += 8) drag(ms, ms % 16 ? 1 : -1);
    drag(1904);
    drag(1912);
    assert.ok(r.now.me.work.x > start, 'a fresh stroke picks up the second lead');
  } finally { r.close(); }
});

test('a dial tap settles on the contact even when the server is slow to reply', () => {
  const r = new Practice(core, lesson('lift'));
  const net = new NetSession(core, { readyState: 0 }, { seed: 1, miners: 1, mimics: 0, plan: r.game.plan(), slot: r.slot });
  try {
    for (let i = 0; i < 900 && !r.awaitRelease; i++) r.step(demonstrate(r));
    r.step(idle(r));
    const use = { ...idle(r), buttons: BTN.use | BTN.hand };
    r.step(use);
    net.receive(r.game.snapshot(r.slot));
    const dial = net.now.me.work;
    assert.equal(dial.job, JOB.callLift);
    const controls = new WorkInput(), held = new Set(['KeyE']);
    controls.guide(dial);
    controls.tap(dial.track[1].x > dial.x ? 'Space' : 'KeyA');
    // One old snapshot for the whole sweep. Replaying all the commands
    // must leave enough still time for the first lamp to light.
    const input = { sample(pending) {
      const pull = controls.sample(held, pending);
      return { ...use, mx: pull?.x ?? 0 };
    } };
    for (let i = 0; i < 45; i++) net.frame(TICK, input);
    for (const command of net.pending) r.step(command);
    assert.equal(r.now.me.work.stop, 1);
  } finally { net.close(); r.close(); }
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
      assert.equal(retry.now.used[13], 0);
      drive(retry, demonstrate);
      assert.equal(retry.passed, true, retry.failure);
    } finally { retry.close(); }
  } finally { failed.close(); }
});

test('the spore cue follows direct sight with either tool and stays on an active cut', () => {
  for (const id of ['prune', 'drill']) {
    const r = new Practice(core, lesson(id));
    try {
      const aimed = idle(r);
      const root = () => r.now.clouds.find(c => c.stage);
      assert.equal(root().sighted, true);
      assert.equal(root().drilling, false);
      r.step({ ...aimed, yaw: aimed.yaw + Math.PI });
      assert.equal(root().sighted, false);
      r.step({ ...aimed, buttons: BTN.use });
      assert.equal(root().sighted, true);
      assert.equal(root().drilling, id === 'drill');
      if (id === 'drill') {
        r.step({ ...aimed, buttons: BTN.use, pitch: 0.7 });
        assert.equal(root().sighted, false);
        assert.equal(root().drilling, true);
      }
    } finally { r.close(); }
  }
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

test('a headlamp loosens the arms, and all three see the same struggle', () => {
  // The same pull twice over, with the same luck. In one of them a lamp comes on.
  const pull = (lamp) => {
    const r = new Practice(core, lesson('haul')), go = (buttons, n) => { for (let i = 0; i < n; i++) r.frame(1 / 60, { sample: () => ({ ...idle(r), buttons }) }); };
    go(BTN.use, 60);
    go(lamp ? BTN.lamp : 0, 90);
    return r;
  };
  const [dark, lit] = [pull(false), pull(true)];
  try {
    const [before, after] = [dark, lit].map(r => r.now.me.contest.half);
    assert.ok(after > before * 1.2, `${before} to ${after}`);
    const [mine, theirs, hive] = lit.slots.map(slot => decode(lit.game.snapshot(slot)).me.contest);
    for (const c of [theirs, hive]) for (const k of ['hold', 'half', 'hands']) assert.equal(c[k], mine[k]);
    // Miners face the hunter, so its right is their left.
    assert.ok(Math.abs(mine.side + hive.side) < 1e-6 && Math.abs(mine.side - theirs.side) < 1e-6);
    assert.equal(mine.hands, 1);
  } finally { dark.close(); lit.close(); }
});

test('every guide card has illustrated rows with drawable subjects and gestures', async () => {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const scenes = [...html.matchAll(/<article[^>]*data-scenes="([^"]+)"/g)].map(match => match[1]);
  assert.ok(scenes.length);
  for (const scene of scenes) {
    assert.ok(rows[scene]?.length, scene);
    assert.ok(diagram(scene), scene);
    for (const [from, key, to, caption] of rows[scene]) {
      assert.ok(picture(from) && picture(to) && caption, scene);
      if (key) assert.ok(gesture(key), `${scene}: ${key}`);
    }
  }
});

test('Lights out needs the cell and a lit headlamp, in either order', () => {
  for (const early of [false, true]) {
    const r = new Practice(core, lesson('cell'));
    try {
      if (early) r.step({ ...idle(r), buttons: BTN.lamp });
      drive(r, s => s.now.me.core ? idle(s) : demonstrate(s), 600);
      assert.ok(r.now.me.core);
      if (!early) {
        assert.equal(r.passed, false);
        assert.equal(r.hint().key, 'F');
        r.step({ ...idle(r), buttons: BTN.lamp });
      }
      assert.ok(r.now.me.lamp && r.passed);
    } finally { r.close(); }
  }
});

test('an unlit hand rescue completes the drill', () => {
  const r = new Practice(core, lesson('haul'));
  try {
    let freed;
    r.step({ ...idle(r), buttons: BTN.use });
    for (let i = 0; i < 1200 && !r.finished; i++) {
      const c = r.now.me.contest;
      r.step({ ...idle(r), yaw: c ? swingTo(c, c.side) : r.body.yaw });
      freed = r.now.events.find(e => e.what === 'freed');
      if (freed) break;
    }
    assert.ok(freed, 'the partner is freed');
    assert.equal(freed.b, r.slot, 'the learner made the rescue');
    assert.equal(r.body.lamp, false);
    assert.equal(r.now.actors.find(actor => actor.slot === r.slots[1]).held, 0);
    assert.equal(r.passed, true, `stuck at step ${r.index + 1}`);
    for (let i = 0; i < 120 && !r.readyForDebrief; i++) r.step(idle(r));
    assert.equal(r.readyForDebrief, true);
  } finally { r.close(); }
});
