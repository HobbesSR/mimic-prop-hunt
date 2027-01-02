// The words on the report have to be true, and there have to be some.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { BTN, END, LIFT, OUTCOME, decode, loadCore, readReport } from '../web/src/core.js';
import { picture as filmPicture, recordCuts } from '../web/src/footage.js';
import { hidingShot, highlights, Reel } from '../web/src/stories.js';
import { castNames } from '../web/src/cast.js';
import { readFilm } from '../web/src/film-file.js';
import { features, storyFrom } from '../web/src/screening.js';
import { picture } from '../web/src/illustrations.js';
import { fateLine, hidingPlaces, honours, moments, result, tell } from '../web/src/honours.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const name = (slot) => `N${slot}`;
const stories = new Map();
/** A whole match, played once and read by every test that wants it. */
function played(seed, miners = 4, mimics = 3) {
  const key = `${seed}/${miners}/${mimics}`;
  if (stories.has(key)) return stories.get(key);
  const game = core.newGame(seed, miners, mimics);
  for (let i = 0; i < 72000; i++) { game.step(); if (i % 60 === 0 && decode(game.snapshot(0)).outcome) break; }
  const story = { report: readReport(game.report()), actors: decode(game.snapshot(0)).actors };
  game.free();
  stories.set(key, story);
  return story;
}

test('the same departure has a different picture and record for each witness', () => {
  const escaped = { outcome: OUTCOME.escaped, stowaway: true };
  const miner = { alive: true, mimic: false };
  const hunter = { alive: true, mimic: true, x: LIFT.x, z: LIFT.z };
  const cases = [
    [{ ...miner, escaped: true }, 'rider', 'Got out'],
    [miner, 'stranded', 'Left behind'],
    [{ ...miner, alive: false }, 'lost', 'Eaten'],
    [hunter, 'hitchhiker', 'Rode up with them'],
    [{ ...hunter, z: LIFT.z + LIFT.half }, 'missed', 'They got away'],
  ];
  for (const [seat, subject, record] of cases) {
    const ending = result(escaped, seat);
    assert.equal(ending.scene, 'stowaway');
    assert.equal(ending.portrait, subject);
    assert.equal(ending.how, record);
    assert.match(picture(subject), /class="mini"/);
  }
  for (const outcome of [OUTCOME.eaten, OUTCOME.dark, OUTCOME.abandoned]) {
    const snap = { outcome, stowaway: false };
    assert.equal(result(snap, hunter).portrait, 'hiveWin');
    assert.equal(result(snap, { ...miner, alive: false }).portrait, 'lost');
  }
});

test('a trusted lid, a hand inside and a rescue become one cut with a held ending', () => {
  const report = {
    time: 42,
    hides: [{ slot: 4, end: END.opened, kind: 0, from: 3, to: 37.99, trusted: 1 }],
    beats: [
      { time: 36, what: 'bluffed', a: 0, b: 4 },
      { time: 38, what: 'grapple', a: 0, b: 104, x: 12, z: 25 },
      { time: 42, what: 'freed', a: 0, b: 1 },
    ],
  };
  const cuts = highlights(report, name);
  assert.equal(cuts.length, 1);
  const reel = new Reel(cuts);
  assert.equal(reel.current.type, 'trap');
  assert.deepEqual(hidingShot(report, report.hides[0], name), reel.current);
  assert.deepEqual(reel.current.cast, [0, 4, 1]);
  assert.equal(reel.cue.subject, 'scan');
  assert.deepEqual(reel.cue.pair, ['case', 'scan']);
  assert.match(reel.caption, /N0 checks a crate/);
  reel.seek(36);
  assert.equal(reel.cue.subject, 'trusted');
  assert.deepEqual(reel.cue.pair, ['case', 'trusted']);
  assert.match(reel.caption, /N0 reaches into a crate/);
  reel.seek(38);
  assert.equal(reel.cue.subject, 'grip');
  assert.deepEqual(reel.cue.pair, ['case', 'grip']);
  assert.match(reel.caption, /N4 waited/);
  reel.step(9);
  assert.equal(reel.cue.subject, 'freed');
  assert.deepEqual(reel.cue.rescue, [1, 0]);
  assert.match(reel.caption, /bluff.*N1 frees N0/);
  reel.step(1);
  assert.equal(reel.ended, false);
  reel.step(3);
  assert.ok(reel.ended);
  reel.select(0);
  assert.ok(!reel.ended && reel.time < reel.current.time);
});

test('calling the lift cannot crowd the last catch out of the edit', () => {
  const hides = [8, 18, 28, 38].map(to => ({
    slot: 4, kind: 0, end: END.opened, from: to - 6, to, trusted: 1,
  }));
  const beats = hides.flatMap(({ to }) => [
    { time: to - 2, what: 'bluffed', a: 0, b: 4 },
    { time: to, what: 'grapple', a: 0, b: 104 },
    { time: to + 2, what: 'freed', a: 0, b: 1 },
  ]);
  beats.push(
    { time: 50, what: 'liftCalled', a: 0 },
    { time: 65, what: 'grapple', a: 0, b: 4 },
    { time: 68, what: 'freed', a: 0, b: 1 },
    { time: 85, what: 'grapple', a: 0, b: 4 },
    { time: 90, what: 'liftHere' },
    { time: 93, what: 'eaten', a: 0, b: 4 },
  );
  const loss = highlights({ beats, hides, time: 93 }, name);
  assert.equal(loss.length, 5);
  assert.equal(loss.at(-1).cues.at(-1).subject, 'lost');
  assert.equal(loss.at(-1).contact, 85);
  beats.push({ time: 95, what: 'liftGone', a: 1 });
  const escape = highlights({ beats, hides, time: 95 }, name);
  assert.equal(escape.at(-1).cues.at(-1).subject, 'aboard');
  assert.ok(escape.at(-2).to <= escape.at(-1).from);
});

test('a last-second rescue keeps both helmets and leads straight to the departing cage', () => {
  const beats = [
    { time: 28, what: 'grapple', a: 1, b: 4 },
    { time: 29, what: 'grapple', a: 2, b: 5 },
    { time: 31, what: 'freed', a: 1, b: 0 },
    { time: 31, what: 'freed', a: 2, b: 0 },
    { time: 31, what: 'freed', a: 3, b: 3 },
    { time: 34, what: 'liftGone', a: 4 },
  ];
  const cuts = highlights({ beats, hides: [], time: 34 }, name);
  assert.deepEqual(cuts.map(c => c.type), ['rescue', 'ending']);
  const [save, ride] = cuts;
  assert.ok(save.from < save.contact && save.time < save.to);
  assert.equal(save.to, ride.from);
  assert.ok(ride.from <= ride.time - 1);
  const reel = new Reel(cuts);
  reel.seek(30);
  assert.equal(reel.cue.subject, 'grip');
  reel.seek(31);
  assert.deepEqual(reel.cue.rescue, [0, 1, 2]);
  assert.match(reel.caption, /N0 frees N1 and N2/);
  assert.ok(save.cast.includes(2));
  reel.seek(save.to);
  reel.step(1);
  assert.equal(reel.current, save);
  reel.step(3);
  assert.equal(reel.current, ride);
  assert.equal(reel.cue.subject, 'lift');
  reel.seek(34);
  assert.equal(reel.cue.subject, 'aboard');
  beats.at(-1).time = 32.25;
  const tight = highlights({ beats, hides: [], time: 32.25 }, name);
  assert.equal(tight[0].to, 31.25);
  assert.equal(tight[1].from, 31.25);
  beats.at(-1).time = 31.25;
  assert.deepEqual(highlights({ beats, hides: [], time: 31.25 }, name).map(c => c.type), ['ending']);
});

test('a quick delivery can share the cut with the rescue that made it possible', () => {
  const beats = [
    { time: 6, what: 'grapple', a: 0, b: 4 },
    { time: 8, what: 'freed', a: 0, b: 1 },
    { time: 11, what: 'coreFed', a: 0 },
  ];
  const cuts = highlights({ beats, hides: [], time: 12 }, name);
  assert.deepEqual(cuts.map(c => c.type), ['rescue', 'load']);
  assert.equal(cuts[0].to, cuts[1].from);
  assert.match(cuts[1].lead, /N1 freed N0/);
  beats[2].a = 2;
  assert.deepEqual(highlights({ beats, hides: [], time: 12 }, name).map(c => c.type), ['rescue']);
});

test('a sonar return stays with its sending hunter through cuts, seeks and camera changes', async () => {
  const game = core.newGame(7, 4, 2);
  try {
    // Copy the spawn prop, walk into the lane, settle and send one pulse.
    const hunter = game.join(1);
    const yaw = decode(game.snapshot(hunter)).actors.find(a => a.slot === hunter).yaw;
    const taps = new Map([[7, BTN.use], [170, BTN.set], [300, BTN.alt]]);
    const inputs = [];
    for (let tick = 0; tick < 72000; tick++) {
      const mz = tick > 80 && tick < 170 ? 1 : 0;
      const input = { seq: tick + 1, yaw, pitch: -0.17, mx: 0, mz, buttons: taps.get(tick) ?? 0 };
      inputs.push(input);
      game.input(hunter, input);
      game.step();
      if (tick % 60 === 0 && game.report()) break;
    }
    const report = game.report();
    assert.ok(report, 'the recorded shift reaches its end');
    const inputLog = { team: 'mimic', inputs, possessions: [] };
    const cuts = [
      { from: 6, to: 7.5, time: 7, cast: [0, hunter] },
      { from: 7.5, to: 8, time: 7.75, cast: [0, hunter + 1] },
      { from: 8, to: 10, time: 8.25, cast: [0, hunter] },
    ];
    const [sent, other, back] = await recordCuts(core, { ...game, inputLog }, report, cuts);
    const reel = new Reel(cuts);
    const prints = (take, wide = false) => filmPicture(take, reel.time, null, wide).view.snap.sonarPrints;
    reel.seek(sent.cut.time);
    const first = prints(sent.hunter);
    assert.equal(first.length, 4);
    assert.ok(first.every(p => !('slot' in p || 'name' in p || 'partner' in p)));
    assert.deepEqual(prints(sent), []);
    assert.deepEqual(prints(sent, true), []);
    reel.select(1);
    reel.seek(other.cut.time);
    assert.deepEqual(prints(other.hunter), []);
    reel.select(2);
    reel.seek(back.cut.time);
    const later = prints(back.hunter);
    assert.equal(later.length, first.length);
    for (const [i, { life, ...pose }] of first.entries()) {
      const { life: remaining, ...held } = later[i];
      assert.deepEqual(held, pose);
      assert.ok(remaining < life);
    }
    reel.seek(back.cut.to);
    assert.deepEqual(prints(back.hunter), []);
    reel.select(0);
    assert.deepEqual(prints(sent.hunter), []);
    reel.seek(sent.cut.time);
    assert.deepEqual(prints(sent.hunter), first);
  } finally {
    game.free();
  }
});

test('the featured shifts still deliver the moments on their posters after tuning', async () => {
  const [cart, scans, debt, tickets, doors, pair, seconds] = await Promise.all(features.map(async ({ seed, miners, mimics, awake, cover, preview, recording }) => {
    const bytes = gunzipSync(await readFile(new URL('../web/dist/' + recording, import.meta.url)));
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const game = core.recordedGame(seed, miners, mimics, awake);
    const { report, finalFrame, takes } = readFilm(data, game);
    assert.throws(() => readFilm(data.slice(0, -4), game), /incomplete/);
    game.free();
    const { actors, time } = decode(finalFrame), chronicle = readReport(report);
    assert.equal(chronicle.time, time, 'the last view reaches the end of the shift');
    const cuts = takes.map(take => take.cut);
    const edit = highlights(chronicle, castNames(actors));
    assert.deepEqual(cuts, JSON.parse(JSON.stringify(edit)));
    for (const { slot, frames, hunter } of takes) {
      assert.ok(frames.length, `seed ${seed} has footage for slot ${slot}`);
      if (hunter) assert.equal(hunter.frames.length, frames.length);
      let previous = -1;
      for (const [i, frame] of frames.entries()) {
        const miner = decode(frame);
        assert.equal(miner.slot, slot);
        assert.ok(miner.actors.some(a => a.slot === slot && !a.mimic));
        assert.ok(miner.time > previous, `seed ${seed}, frame ${i} runs forward`);
        previous = miner.time;
        if (!hunter) continue;
        const other = decode(hunter.frames[i]);
        assert.equal(other.slot, hunter.slot);
        assert.ok(other.actors.some(a => a.slot === hunter.slot && a.mimic));
        assert.equal(other.time, miner.time);
        assert.equal(other.tick, miner.tick);
        assert.equal(other.eventSeq, miner.eventSeq);
      }
    }
    assert.ok(cuts[cover], `Revisit the cover for seed ${seed}`);
    assert.ok(cuts.at(-1).closing);
    const depicted = new Set();
    for (const cue of cuts.flatMap(cut => cut.cues)) {
      assert.equal(cue.pair.length, 2);
      for (const key of cue.pair) {
        assert.ok(picture(key), key);
        depicted.add(key);
      }
    }
    for (const item of preview) assert.ok(depicted.has(item), 'Revisit the poster for ' + seed + ' · ' + item);
    return cuts;
  }));
  const [sweep, tag, reading, grip, rescue] = cart[0].cues;
  assert.deepEqual([sweep.subject, tag.subject, reading.subject, grip.subject, rescue.subject], ['scan', 'target', 'trusted', 'grip', 'freed']);
  assert.ok(cart[0].from < tag.time && tag.time < reading.time && reading.time < grip.time && grip.time < rescue.time);
  assert.match(grip.text, /Skitter sent the signal.*Okafor/);
  assert.match(rescue.text, /Vance frees Okafor/);
  const clear = scans.filter(c => c.reading?.result === 'clear');
  assert.equal(clear.length, 2);
  assert.match(clear[0].result, /Hush fools.*Vance/);
  assert.equal(clear[1], scans[features[1].cover]);
  assert.match(clear[1].lead, /Vance.*toolbox.*Hush/);
  assert.match(clear[1].result, /Okafor frees Vance/);
  assert.match(debt.map(c => c.result).join(' '), /Vance frees Ruiz.*Ruiz frees Vance.*Vance loads a cell/);
  assert.deepEqual(debt[0].cues.at(-1).rescue, debt[1].cues.at(-1).rescue.toReversed());
  assert.ok(debt.some(c => c.type === 'call'));
  assert.equal(debt.at(-1).cues.at(-1).subject, 'lost');
  assert.deepEqual(tickets.filter(c => c.type === 'trap').map(c => c.subject), ['case', 'desk', 'case', 'case']);
  assert.match(tickets.at(-1).result, /6 miners escape/);
  for (const cut of doors.slice(-3)) assert.match(cut.result, /Skitter eats/);
  assert.match(pair.at(-2).result, /Ruiz frees Okafor and Tanaka/);
  assert.equal(pair.at(-2).to, pair.at(-1).from);
  assert.match(seconds.at(-2).result, /Vance frees Okafor/);
  assert.ok(seconds.at(-1).time - seconds.at(-2).time < 2);
  assert.equal(seconds.at(-1).cues.at(-1).subject, 'emptyLift');
});

test('only valid story links can start a simulation', () => {
  const parse = s => storyFrom(new URLSearchParams(s));
  for (const film of features) {
    assert.equal(parse('film=' + film.seed), film);
    assert.deepEqual(parse(`story=${film.seed}&miners=${film.miners}&mimics=${film.mimics}`),
      { seed: film.seed, miners: film.miners, mimics: film.mimics });
  }
  assert.equal(parse('film=0'), undefined);
  assert.deepEqual(parse('story=4294967295'), { seed: 4294967295, miners: 4, mimics: 3 });
  for (const query of ['', 'story=', 'story=0.5', 'story=4294967296', 'story=2&miners=9', 'story=3&mimics=5']) assert.equal(parse(query), undefined);
});

test('a hiding place outside the highlights finds the nearest live passer in its recorded interval', () => {
  const hide = { slot: 3, kind: 1, x: 10, z: 10, from: 2, to: 6, time: 4, passes: [1, 1, 0] };
  const tracks = [
    new Float32Array([10, 10, 0, 11, 10, 0, 13, 10, 0, 10, 10, 4]),
    new Float32Array([0, 0, 0, 12, 10, 0, 10, 10.5, 0, 13, 10, 0]),
    new Float32Array([0, 0, 0, 10, 10, 0, 10, 10, 0, 10, 10, 0]),
  ];
  const report = { time: 12, beats: [], every: 2, tracks };
  const shot = hidingShot(report, hide, name);
  assert.deepEqual(shot.cast, [1, 3]);
  assert.equal(shot.subject, 'barrel');
  assert.equal(shot.time, 4);
  assert.deepEqual(hidingShot(report, { ...hide, passes: [0, 0, 0] }, name).cast, [3]);
});

test('a finished match always has titles, each given once and no more than two to a person', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { report, actors } = played(seed), mine = new Set([2]);
    const titles = honours(report, actors, name, mine);
    assert.ok(titles.length >= 3, `seed ${seed} had ${titles.length}`);
    assert.equal(new Set(titles.map((h) => h.title)).size, titles.length);
    for (const a of actors) assert.ok(titles.filter((h) => h.slot === a.slot).length <= 2);
    // A player's own come before anyone else's.
    const first = titles.findIndex((h) => !mine.has(h.slot));
    assert.ok(titles.slice(first).every((h) => !mine.has(h.slot)));
    const lines = [...titles.map((h) => h.text), ...hidingPlaces(report).map((h) => tell(h, name)), ...moments(report, name).map((m) => m.text), ...report.fates.filter(Boolean).map((f) => fateLine(f, name))];
    for (const line of lines) assert.doesNotMatch(line, /undefined|NaN|null|-1/, line);
  }
});

test('equal waits in the same barrel credit each meal to the right stay', () => {
  const hides = [0, 30, 60].map((from) => ({
    slot: 3, kind: 1, from, to: from + 4, end: END.sprang, passes: [], fooled: 0,
  }));
  const barrel = { by: 3, kind: 1, native: false, waited: 4, how: END.sprang };
  const fates = [barrel, barrel, { by: 3, kind: 0, native: true, waited: 0, how: END.left }];
  const beats = [
    { time: 7, what: 'grapple', a: 2, b: 3 },
    { time: 9, what: 'freed', a: 2, b: 0 },
    { time: 51, what: 'eaten', a: 1, b: 3 },
    { time: 81, what: 'eaten', a: 0, b: 3 },
    { time: 104, what: 'eaten', a: 2, b: 3 }, // Caught on foot after the rescue.
  ];
  const places = hidingPlaces({ hides, fates, beats }).sort((a, b) => a.from - b.from);
  assert.deepEqual(places.map((h) => tell(h, name)), [
    '0:04 as a barrel', '0:04 as a barrel, took N1', '0:04 as a barrel, took N0',
  ]);
});

test('a hiding place that caught someone names the one it caught', () => {
  let caught = 0;
  // About one match in four has an ambush, so go on until there has been one.
  for (let seed = 1; seed <= 12 || (!caught && seed <= 48); seed++) {
    const { report } = played(seed);
    for (const h of hidingPlaces(report)) {
      if (h.caught < 0) continue;
      caught++;
      assert.equal(report.fates[h.caught].by, h.slot);
      assert.equal(report.fates[h.caught].kind, h.kind);
      assert.ok(h.end === END.sprang || h.end === END.opened);
      assert.ok(tell(h, name).endsWith(' ' + name(h.caught)), 'the line on the report names the victim');
    }
    const fromHiding = report.fates.filter((f, slot) => f && !f.native && report.beats.some((b) => b.what === 'eaten' && b.a === slot)).length;
    assert.equal(hidingPlaces(report).filter((h) => h.caught >= 0).length, fromHiding);
  }
  assert.ok(caught > 0);
});

test('the words over a body say the thing that stings most', () => {
  const f = { by: 5, kind: 2, used: false, native: false, how: END.sprang, waited: 72, passes: 4, yours: 2, lied: false };
  assert.equal(fateLine(f, name), 'N5 had been a locker for 1:12. You had walked past it twice.');
  assert.equal(fateLine({ ...f, lied: true }, name), 'N5 had been a locker for 1:12. You scanned it, and it held its breath.');
  assert.equal(fateLine({ ...f, how: END.opened, yours: 0 }, name), 'N5 was the locker you reached into. It had been waiting for 1:12. The crew had walked past it 4 times.');
  assert.equal(fateLine({ ...f, native: true }, name), 'N5 came up behind you.');
  assert.equal(fateLine({ ...f, kind: 4, used: true, waited: 1, yours: 0, passes: 0 }, name), 'N5 had been an open mine cart.');
});
