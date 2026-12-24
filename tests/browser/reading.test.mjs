// Dark on screen is dark in the rules, as each side reads it. A file of its own because it plays four matches.
import assert from 'node:assert/strict';
import { misread, reading } from '../../tools/reading.mjs';
import { browser } from './page.mjs';

const { test, ready } = await browser();

test('floor that looks darker is darker in the rules, for each side by its own rule', async () => {
  const play = async (side, seed) => {
    const page = await ready('&seed=7');
    const found = await reading(page, { side, seed, views: 12 });
    await page.close();
    return found;
  };
  // A hunter's floor is drawn from the rule, headlamps and flares and all. Its own light is read ten
  // times a second, so it can be a moment old.
  await Promise.all([['mimic', 0.05, 0.12], ['miner', 0.1, 0.06]].map(async ([side, limit, close]) => {
    const found = await Promise.all([7, 33].map((seed) => play(side, seed)));
    const views = found.flatMap((f) => f.views), error = found.flatMap((f) => f.error);
    const { share, pairs } = misread(views, 1);
    assert.ok(error.length && Math.max(...error) < close, `the check measures what the game does: ${Math.max(...error)}`);
    assert.ok(pairs > 500, `${side}: ${pairs} pairs`);
    assert.ok(share < limit, `${side}: ${(100 * share).toFixed(1)}% of ${pairs} pairs mislead`);
    if (side === 'mimic') assert.ok(misread(views, 2).share < 0.25, `and hotter: ${(100 * misread(views, 2).share).toFixed(1)}% look cooler`);
  }));
});
