import assert from 'node:assert/strict';
import { STATION } from '../../web/src/core.js';
import { browser } from './page.mjs';

const { test, ready } = await browser({ width: 1100, height: 670 });

test('the plan closes on pause or loss of focus, even when play misses the Tab release', async () => {
  const page = await ready('&seed=7');
  const plan = page.locator('#map');
  const open = async () => {
    await page.keyboard.down('Tab');
    await plan.waitFor();
  };
  const pause = async () => {
    await open();
    await page.evaluate(() => document.exitPointerLock());
    await page.waitForSelector('#pause:not([hidden])');
    await page.keyboard.up('Tab');
  };
  await page.click('#home [data-play=miner]');
  await page.waitForFunction(() => mh.input.locked && mh.game.view?.snap.time > 0);
  await pause();
  const stopped = await page.evaluate(() => mh.game.view.snap.time);
  await page.click('#resume');
  await page.waitForFunction(t => mh.input.locked && mh.game.view.snap.time > t, stopped);
  assert.equal(await plan.isVisible(), false, 'resumed without the plan');

  await open();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await plan.isVisible(), false, 'lost focus before Tab came up');
  await page.keyboard.up('Tab');

  await pause();
  await page.click('#pause [data-quit]');
  await page.click('#home [data-play=mimic]');
  await page.waitForFunction(() => mh.game.team === 'mimic' && mh.game.view?.snap.time > 0);
  assert.equal(await plan.isVisible(), false, 'the next shift starts with a clear view');
  await page.close();
});

test('the public pipe diagram follows the first break and the separate feed from the still', async () => {
  const page = await ready();
  await page.evaluate(() => mh.solo('mimic', 7));
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.snap.time > 0.2);
  await page.keyboard.down('Tab');
  const line = page.locator('#pipe-plan');
  const sectors = selector => line.locator(selector).evaluateAll(nodes => nodes.map(node => Number(node.dataset.sector)));
  await line.locator('.head.first').waitFor();
  assert.deepEqual(await sectors('.tap'), [5, 1, 4, 3, 2, 0]);
  assert.deepEqual(await sectors('.tap.live'), []);

  const set = changes => page.evaluate(changes => {
    const { game } = mh.game.session;
    const { stations } = game.scenery();
    for (const [what, sector, broken, leak] of changes) {
      const index = stations.findIndex(s => s.what === what && s.sector === sector);
      game.works(index, broken, leak);
    }
  }, changes);
  await set([[STATION.machine, 5, false], [STATION.machine, 2, false],
    [STATION.valve, 4, true, 1], [STATION.valve, 0, true]]);
  await line.locator('.tap.leak.first[data-sector="4"]').waitFor();
  assert.deepEqual(await sectors('.tap.live'), [5, 1]);
  assert.equal(await line.locator('.inlet.live').isVisible(), true);

  await set([[STATION.valve, 4, true]]);
  await line.locator('.tap.shut.first[data-sector="4"]').waitFor();
  assert.deepEqual(await sectors('.tap.live'), [5, 1]);
  await set([[STATION.valve, 4, false], [STATION.machine, 2, true]]);
  await line.locator('.tap.shut.first[data-sector="0"]').waitFor();
  assert.deepEqual(await sectors('.tap.live'), [5, 1, 4, 3, 2]);
  assert.equal(await line.locator('.inlet.live').count(), 0);
  await page.keyboard.up('Tab');
  await line.waitFor({ state: 'hidden' });
  await page.close();
});

test('map text stays distinct for both teams on different mines', async () => {
  for (const side of ['miner', 'mimic']) {
    for (const seed of [7, 33]) {
      const page = await ready();
      await page.evaluate(([side, seed]) => mh.solo(side, seed), [side, seed]);
      await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.snap.time > 0.2);
      await page.keyboard.down('Tab');
      await page.waitForSelector('#map.on');
      const labels = await page.evaluate(() => new Promise(resolve => {
        const g = document.querySelector('#map').getContext('2d');
        const clear = g.clearRect, fill = g.fillText;
        let labels = [];
        g.clearRect = function (...args) { labels = []; return clear.apply(this, args); };
        g.fillText = function (text, x, y, ...args) {
          const width = this.measureText(text).width;
          const size = Number(this.font.match(/(\d+)px/)?.[1] ?? 17);
          labels.push({ text, left: this.textAlign === 'center' ? x - width / 2 : x,
            right: this.textAlign === 'center' ? x + width / 2 : x + width, top: y - size, bottom: y });
          return fill.call(this, text, x, y, ...args);
        };
        requestAnimationFrame(() => requestAnimationFrame(() => {
          g.clearRect = clear; g.fillText = fill; resolve(labels);
        }));
      }));
      assert.ok(labels.some(label => label.text === 'The Shaft'), `${side} ${seed} has region labels`);
      for (const text of ['Seam', 'Richium', 'Loose cell', 'Machine', 'Broken']) {
        assert.ok(labels.some(label => label.text === text), `${side} ${seed} has ${text} legend`);
      }
      for (const [i, a] of labels.entries()) for (const b of labels.slice(i + 1)) {
        assert.ok(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom,
          `${side} ${seed}: ${a.text} overlaps ${b.text}`);
      }
      await page.close();
    }
  }
});
