// What a browser remembers between shifts, including when it cannot or when someone has been at it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Record, mineName } from '../web/src/record.js';

const shelf = (text) => ({ text, getItem() { return this.text ?? null; }, setItem(key, value) { this.text = value; } });
const shift = (more) => ({ seed: 7, side: 'miner', score: 1, how: 'Got out', ...more });

test('shifts add up, and survive the page closing', () => {
  const storage = shelf(), record = new Record(storage);
  assert.equal(record.shifts, 0);
  assert.deepEqual(record.lines(), []);
  assert.deepEqual(record.add(shift({ titles: ['Pack mule'] })), ['You’re now a Hand.'], 'a first shift is not swamped with firsts');
  record.add(shift({ seed: 8, score: 0, how: 'Eaten' }));
  record.add(shift({ seed: 9, side: 'mimic', score: 3, how: 'Nobody left', hide: { time: 41, kind: 2 } }));
  const later = new Record(storage);
  assert.equal(later.shifts, 3);
  assert.deepEqual(later.lines().map((l) => `${l.title}: ${l.text}`), ['Hand: Out alive 1 of 2 shifts. 3 more to make Shotfirer.', 'Lurker: 3 miners eaten in 1 shift. 5 more to make Fixture.']);
  assert.deepEqual(later.last.map((s) => s.seed), [9, 8, 7]);
  assert.deepEqual(later.titles, ['Pack mule']);
  assert.deepEqual(later.hide, { time: 41, kind: 2 });
});

test('it only calls something new the first time', () => {
  const record = new Record(shelf());
  record.add(shift({ side: 'mimic', score: 0, titles: ['Straight face'], hide: { time: 30, kind: 1 } }));
  assert.deepEqual(record.add(shift({ side: 'mimic', score: 0, titles: ['Straight face', 'Big appetite'], hide: { time: 72, kind: 2 } })), ['1:12 is the longest you’ve ever hidden.', 'Your first “Big appetite”.']);
  assert.deepEqual(record.add(shift({ side: 'mimic', score: 0, titles: ['Big appetite'], hide: { time: 50, kind: 2 } })), []);
});

test('the ladder ends, and the same mine is listed once per side', () => {
  const record = new Record(shelf());
  for (let i = 0; i < 90; i++) record.add(shift({ side: 'mimic', score: 1 }));
  assert.equal(record.rank('mimic').title, 'Part of the mine');
  assert.equal(record.lines()[0].text, '90 miners eaten in 90 shifts.');
  assert.equal(record.last.length, 1);
  record.add(shift());
  assert.deepEqual(record.last.map(({ seed, side }) => [seed, side]), [[7, 'miner'], [7, 'mimic']]);
});

test('no storage, or nonsense in it, is a clean start', () => {
  const locked = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  for (const storage of [undefined, locked, shelf('null'), shelf('{'), shelf('[]'), shelf('7'), shelf('{"miner":3,"mimic":{"shifts":-4,"score":"x"},"titles":{},"hide":{"kind":99,"time":5},"last":[null,{"seed":"a"},{"seed":1,"side":"__proto__","how":"x"}]}')]) {
    const record = new Record(storage);
    assert.equal(record.shifts, 0);
    assert.deepEqual([record.titles, record.hide, record.last, record.lines()], [[], null, [], []]);
    record.add(shift());
    assert.equal(record.shifts, 1);
  }
});

test('a mine keeps its name', () => {
  // A saved shift carries only the seed, so changing the name would relabel an old mine.
  assert.equal(mineName(12), 'Pale Hill Level');
  assert.equal(mineName(0x80000000), 'Harrow Lower');
  assert.equal(mineName(0xffffffff), 'Harrow No. 7');
  assert.ok(new Set(Array.from({ length: 200 }, (_, i) => mineName(i))).size > 60);
});
