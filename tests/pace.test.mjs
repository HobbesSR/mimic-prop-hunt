// When a slow machine is given simpler graphics, and when it is left alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pace } from '../web/src/pace.js';

/** Play for some seconds. `cost` is how long each level takes to draw, on a screen that waits for its next refresh. */
function play(pace, seconds, cost, refresh = 1000 / 60) {
  const moves = [];
  for (let t = 0; t < seconds * 1000;) {
    const ms = Math.max(1, Math.ceil(cost(t / 1000)[pace.level] / refresh - 0.01)) * refresh;
    const level = pace.frame(ms);
    if (level) moves.push([level, Math.round(t / 1000)]);
    t += ms;
  }
  return moves;
}
const levels = (moves) => moves.map(([level]) => level);

test('a machine that keeps up is left alone, and so is one that stumbles', () => {
  assert.deepEqual(play(new Pace('medium'), 120, () => ({ medium: 12 })), []);
  const fight = (t) => ({ medium: t % 20 < 4 ? 30 : 12 });
  assert.deepEqual(play(new Pace('medium'), 120, fight), [], 'four slow seconds in twenty');
  const stall = new Pace('medium');
  for (let i = 0; i < 400; i++) assert.equal(stall.frame(i % 2 ? 900 : 16), undefined, 'coming back from another tab');
});

test('it steps down one level at a time until sixty frames a second hold', () => {
  const moves = play(new Pace('medium'), 120, () => ({ medium: 24, laptop: 15, low: 9 }));
  assert.deepEqual(levels(moves), ['laptop']);
  const slow = play(new Pace('medium'), 120, () => ({ medium: 36, laptop: 24, low: 15 }));
  assert.deepEqual(levels(slow), ['laptop', 'low']);
  assert.ok(slow[1][1] - slow[0][1] >= 12, 'with time to judge each');
});

test('it gives the picture back when simpler graphics make no difference', () => {
  const capped = () => ({ medium: 5, laptop: 4, low: 3 });
  for (const [what, refresh] of [['a battery saver at thirty frames', 1000 / 30], ['a screen at fifty', 20]]) {
    assert.deepEqual(levels(play(new Pace('medium'), 300, capped, refresh)), ['laptop', 'low', 'medium'], what);
  }
  assert.deepEqual(levels(play(new Pace('medium'), 300, () => ({ medium: 40, laptop: 40, low: 39 }))), ['laptop', 'low', 'medium'], 'a slow processor');
});

test('a machine already on low stays there', () => {
  assert.deepEqual(play(new Pace('low'), 120, () => ({ low: 30 })), []);
});
