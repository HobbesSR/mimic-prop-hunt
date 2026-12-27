import assert from 'node:assert/strict';
import { browser } from './page.mjs';

const { test, ready } = await browser({ width: 1100, height: 670 });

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
