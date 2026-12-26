// The words on the report have to be true, and there have to be some.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { END, decode, loadCore, readReport } from '../web/src/core.js';
import { fateLine, hidingPlaces, honours, moments, tell } from '../web/src/honours.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const name = (slot) => `N${slot}`;
const stories = new Map();
/** A whole match, played once and read by every test that wants it. */
function played(seed) {
  if (stories.has(seed)) return stories.get(seed);
  const game = core.newGame(seed, 4, 3);
  for (let i = 0; i < 72000; i++) { game.step(); if (i % 60 === 0 && decode(game.snapshot(0)).outcome) break; }
  const story = { report: readReport(game.report()), actors: decode(game.snapshot(0)).actors };
  game.free();
  stories.set(seed, story);
  return story;
}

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
