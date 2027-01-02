// A whole match on one side, sped up as far as drawing allows. Two at once are most of what the browser suite costs.
import assert from 'node:assert/strict';
import { browser } from './page.mjs';

// The canvas can draw behind a black curtain. Sample the actual screen between
// the controls, including the edges where a folded hunter sees its nearest echoes.
async function checkPicture(page) {
  assert.equal(await page.locator('#veil').evaluate(el => getComputedStyle(el).opacity), '0');
  const { width, height } = page.viewportSize();
  const png = await page.screenshot({ clip: { x: 0, y: height * 0.22, width, height: height * 0.35 } });
  const lit = await page.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const ctx = new OffscreenCanvas(96, 19).getContext('2d');
    ctx.drawImage(image, 0, 0, 96, 19);
    const pixels = ctx.getImageData(0, 0, 96, 19).data;
    return pixels.some((value, channel) => channel % 4 !== 3 && value > 8);
  }, png.toString('base64'));
  assert.ok(lit, 'Watch in 3D shows the mine after the closing fade');
}

export async function wholeMatch(team) {
  const { test, ready } = await browser({ ride: team === 'miner' ? 1 : 0 });

  test(`a whole match as a ${team} plays through to the results`, async () => {
    const page = await ready('&seed=33');
    // Drain the current draw callback, then keep every page frame out of the manual match.
    // The match starts only after this hold, so only the explicit 0.1 s ticks advance it.
    await page.evaluate(async () => {
      const native = window.requestAnimationFrame.bind(window);
      const pending = [];
      window.requestAnimationFrame = (callback) => { pending.push(callback); return pending.length; };
      // The already queued game callback runs before this one, even on a slow page.
      await new Promise(resolve => native(resolve));
      window.__resumeMatchFrames = () => {
        window.requestAnimationFrame = native;
        for (const callback of pending.splice(0)) native(callback);
        delete window.__resumeMatchFrames;
      };
    });
    await page.click(`[data-play=${team}]`);
    await page.waitForFunction((t) => mh.game.mode === 'solo' && mh.game.team === t, team, { polling: 50 });
    // Six steps to a drawn frame.
    const end = await page.evaluate(async () => {
      const { game, input } = mh;
      mh.tick(0);
      let i = 0;
      for (; i < 9000 && document.querySelector('#over').hidden; i++) {
        const me = game.view.actors.get(game.view.snap.slot);
        // Wander, press things, and take another body when eaten.
        input.active = true; input.keys = new Set(['KeyW']); input.yaw += Math.sin(i * 0.013) * 0.05;
        if (i % 40 === 0) input.taps = [4, 8, 16, 32, 64, 256, 512, 128][(i / 40) % 8];
        if (!me.alive && !game.view.snap.outcome) input.onKey(i % 2 ? 'Digit1' : 'Digit2', true);
        mh.tick(0.1);
        if (i % 100 === 0) await new Promise((r) => setTimeout(r));
      }
      const actors = [...game.view.actors.values()];
      return {
        outcome: game.view.snap.outcome,
        title: document.querySelector('#over-title').textContent,
        rows: document.querySelectorAll('#over-table tr').length,
        titles: document.querySelectorAll('#honours li').length,
        places: document.querySelectorAll('#hides button').length,
        steps: i,
        clock: game.view.snap.time,
        mode: game.mode,
        team: game.team,
        focused: document.hasFocus(),
        visibility: document.visibilityState,
        actors: actors.map(({ slot, alive, escaped, mimic, native, x, z }) => ({ slot, alive, escaped, mimic, native, x, z })),
      };
    });
    await page.evaluate(() => window.__resumeMatchFrames());
    assert.ok(end.outcome > 0 && end.title && end.rows >= 9 && end.titles >= 2 && end.places > 0, JSON.stringify(end));
    const openings = await page.locator('#over-table td:first-child[title]').evaluateAll(cells => cells.map(c => c.title));
    assert.ok(openings.length > 0 && openings.every(t => t.includes('First fold') && t.includes('miner’s view')));
    // Let the player see the whole mine before choosing any close-ups.
    assert.equal(await page.getAttribute('#watch-whole', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#watch-cuts', 'aria-pressed'), 'false');
    assert.equal(await page.isVisible('#chapters'), false);
    await page.waitForFunction(() => Number(document.querySelector('#replay-time').value) > 5);
    if (team === 'miner') {
      await page.click('#watch-film');
      await page.waitForSelector('#story-wide[aria-pressed=true]');
      await checkPicture(page);
      await page.click('#story-exit');
      assert.equal(await page.getAttribute('#watch-whole', 'aria-pressed'), 'true');
    }
    await page.click('#watch-cuts');
    assert.equal(await page.getAttribute('#watch-cuts', 'aria-pressed'), 'true');
    assert.equal(await page.isVisible('#chapters'), true);
    const chapters = await page.locator('#chapters button').count();
    assert.ok(chapters > 0 && await page.isVisible('#over-picture'));
    const result = await page.evaluate(() => {
      const { actors, slot } = mh.game.view.snap;
      const crew = actors.filter(a => !a.mimic);
      return {
        count: `${crew.filter(a => a.escaped).length}/${crew.length}`,
        seats: crew.map(a => [a.slot === slot, a.escaped ? 'aboard' : a.alive ? 'behind' : 'lost']),
      };
    });
    assert.equal(await page.textContent('#over-count'), result.count);
    assert.deepEqual(await page.locator('#over-crew .subject').evaluateAll(icons =>
      icons.map(icon => [icon.classList.contains('you'), icon.dataset.state])), result.seats);
    assert.equal(await page.locator('#chapters .route .subject').count(), 2 * chapters);
    if (team === 'miner') {
      const chapter = Math.min(1, await page.locator('#chapters button').count() - 1);
      await page.locator('#chapters button').nth(chapter).click();
      await page.click('#watch-film');
      await page.waitForSelector('#story-controls');
      await page.click('#story-pause');
      assert.equal(await page.evaluate(() => mh.screening.reel.index), chapter);
      const time = await page.inputValue('#story-time');
      await page.click('#story-camera');
      await page.waitForSelector('#story-camera[aria-pressed=true]');
      assert.equal(await page.inputValue('#story-time'), time);
      await checkPicture(page);
      await page.click('#story-exit');
      await page.waitForSelector('#over:not([hidden])');
    }
    await page.click('#watch-whole');
    assert.equal(await page.isVisible('#chapters'), false);
    await page.click('#hides button');
    assert.equal(await page.getAttribute('#hides button', 'aria-pressed'), 'true');
    const held = await page.inputValue('#replay-time');
    assert.match(await page.textContent('#replay-note'), / as an? /);
    await page.waitForTimeout(200);
    assert.equal(await page.inputValue('#replay-time'), held);
    if (team === 'mimic') {
      await page.click('#watch-film');
      await page.waitForSelector('#story-controls');
      assert.equal(await page.isVisible('#story-index'), false);
      await page.click('#story-hunter');
      await page.waitForSelector('#story-hunter[aria-pressed=true]');
      await checkPicture(page);
      await page.click('#story-exit');
    }
    await page.click('#swap');
    await page.waitForFunction((t) => mh.game.team !== t && mh.game.view && document.querySelector('#menu').hidden, team);
    await page.close();
  });
}
