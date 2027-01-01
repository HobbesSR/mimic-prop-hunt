// Music and radio: both only say what the listener was told, and neither covers the mine.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { OUTCOME, decode, loadCore } from '../web/src/core.js';
import { routeArt } from '../web/src/illustrations.js';
import { dispatchLine, radioCue, unfound, welcome } from '../web/src/dispatch.js';
import { SCENES, endingScene, reportScene } from '../web/src/score.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const name = (slot) => `N${slot}`;

/** Record a finite scene through its last step, or 64 seconds of a looping one. */
function written(scene, tension = 0) {
  const notes = [], play = (kind) => (...of) => notes.push([kind, ...of]);
  const pen = Object.fromEntries(['pad', 'bell', 'bass', 'thump', 'tick', 'scrape'].map((kind) => [kind, play(kind)]));
  const { rate, length, step } = SCENES[scene];
  for (let i = 0; i / rate <= (length ?? 64); i++) step(pen, i, i / rate, tension);
  return notes;
}

test('every scene plays real notes, and the same ones each time', () => {
  for (const scene of Object.keys(SCENES)) {
    const notes = written(scene, 1);
    assert.ok(notes.length > 3, scene);
    for (const [kind, ...values] of notes) assert.ok(values.flat().every(Number.isFinite), `${scene} ${kind}`);
    assert.deepEqual(notes, written(scene, 1));
  }
  for (const [end, code] of Object.entries(OUTCOME)) if (end !== 'playing') assert.ok(SCENES[endingScene(code)], end);
  const { escaped, eaten, dark, abandoned } = OUTCOME, tune = (outcome, hive, stowaway = false) => reportScene({ outcome, stowaway }, hive);
  assert.deepEqual([tune(escaped, false), tune(eaten, false), tune(dark, false), tune(abandoned, false)], ['won', 'lost', 'lost', 'lost']);
  assert.deepEqual([tune(escaped, true), tune(escaped, true, true), tune(eaten, true), tune(dark, true), tune(abandoned, true)], ['lost', 'won', 'won', 'won', 'won']);
});

test('the music during a match leaves the footsteps alone', () => {
  for (const tension of [0, 0.5, 1]) {
    for (const [kind, , at, long] of written('siege', tension)) {
      assert.ok(kind === 'thump' || kind === 'bass', kind);
      if (kind === 'bass') assert.ok(at < 40, 'below the voice of a step');
      // A thump with a sharp edge sounds like one.
      else assert.ok(long >= 0.015);
    }
  }
});

test('the radio makes sense all the way through a match, on both sides', () => {
  const said = new Set();
  for (let seed = 1; seed <= 8; seed++) {
    const game = core.newGame(seed, 4, 3), after = [0, 0], heard = new Set();
    const scenery = game.scenery(), { stations } = scenery;
    let outcomes;
    // Use the replay limit. A crew can call in the dark and still get the full ride.
    for (let tick = 0; tick < 72000; tick += 6) {
      for (let i = 0; i < 6; i++) game.step();
      outcomes = [0, 4].map((slot, k) => {
        const snap = decode(game.snapshot(slot, after[k])), actors = new Map(snap.actors.map((a) => [a.slot, a]));
        if (tick === 0) for (const line of [welcome, unfound].map((f) => f({ snap, actors })).filter(Boolean)) said.add(line);
        for (const e of snap.events) {
          const line = dispatchLine(e, { snap, actors, stations }, name);
          if (!line) continue;
          heard.add(slot);
          said.add(line);
          const [topic, steps] = radioCue(e, snap, scenery, actors.get(slot).mimic);
          assert.ok(topic && steps.length > 0 && routeArt(steps), e.what);
        }
        after[k] = snap.eventSeq;
        return snap.outcome;
      });
      if (outcomes[0]) break;
    }
    game.free();
    assert.ok(outcomes[0] && outcomes[0] === outcomes[1], `both sides saw the end of mine ${seed}`);
    assert.deepEqual(heard, new Set([0, 4]), `both sides got calls after the welcome in mine ${seed}`);
  }
  assert.ok(said.size > 15, `only ${said.size} lines`);
  for (const line of said) { assert.doesNotMatch(line, /undefined|NaN|null|-\d/); assert.ok(line.length < 90, line); }
});
