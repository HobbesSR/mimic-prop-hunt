import assert from 'node:assert/strict';
import { browser } from './page.mjs';
import { KIT } from '../../web/src/core.js';
import { plates } from '../../web/src/field-plates.js';

const { test, ready } = await browser();

test('the signs trial opens at a live leak with empty hands and no coach', async () => {
  const page = await ready('&trial=signs');
  await page.click('#start-trial');
  await page.waitForFunction(() => mh.game.session.elapsed > 0);
  const start = await page.evaluate(() => {
    const { body, now } = mh.game.session;
    return { kit: body.kit, parts: now.me.parts, leaking: now.regions[1].leaking, cast: now.actors.length };
  });
  assert.deepEqual(start, { kit: KIT.none, parts: false, leaking: true, cast: 1 });
  assert.equal(await page.isHidden('#coach'), true);
  await page.evaluate(() => document.exitPointerLock());
  await page.click('#pause [data-quit]');
  assert.equal(await page.isVisible('#home'), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('mimic-first-shift')), null);
  await page.close();
});

test('the same introduction leads into either course and remembers a deliberate choice', async () => {
  const page = await ready('&seed=7');
  const guide = '#home [data-open=how]';
  const reel = page.locator('#briefing');
  await page.click(guide);
  assert.equal(await reel.isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'brief-next');
  assert.deepEqual(await reel.locator('figcaption > b').allTextContents(), ['Miners', 'Mimics']);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  assert.equal(await reel.isVisible(), false);
  assert.ok(await page.locator(guide).evaluate(b => b === document.activeElement));

  await page.click('#first-shift');
  const chapters = reel.locator('.chapters button');
  const count = await chapters.count();
  assert.equal(count, 8);
  for (let i = 0; i < count; i++) {
    assert.equal(await chapters.nth(i).getAttribute('aria-current'), 'step');
    const scenes = reel.locator('.scene img');
    assert.equal(await scenes.count(), 2);
    await reel.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    assert.equal(await reel.locator('video[src], kbd, .key-face').count(), 0);
    if (i < count - 1) await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Enter');
  assert.equal(await page.isVisible('#drills'), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('mimic-first-shift')), null);
  await page.click('#drills [data-briefing]');
  await chapters.last().click();
  await page.click('#brief-skip');
  assert.equal(await reel.locator('output').textContent(), '1 / 8');
  await page.click('#brief-skip');
  assert.equal(await reel.isVisible(), false);
  assert.equal(await page.isVisible('#drills'), true);
  await page.reload();
  await page.waitForFunction(() => globalThis.mh?.game.view);
  await page.click(guide);
  assert.equal(await reel.isVisible(), false);
  await page.click('[data-guide=mimic]');
  await page.click('#guide-next');
  const topic = page.locator('#how-mimic article:visible h3');
  const where = await topic.textContent();
  await page.click('#how [data-briefing]');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  assert.equal(await topic.textContent(), where);
  await page.close();
});

test('playing a picture stays on the spread and turning the page stops the film', async () => {
  const page = await ready('&seed=7');
  await page.click('#first-shift');
  await page.getByRole('button', { name: /Would you trust the scan/ }).click();
  assert.deepEqual(await page.locator('#briefing figcaption > b').allTextContents(), ['Outside the box', 'Inside the box']);
  await page.keyboard.press('ArrowRight');
  const play = page.locator('[data-clip=save]');
  await play.click();
  await page.waitForSelector('[data-clip=save][aria-label^=Replay]', { timeout: 12000 });
  assert.equal(await page.textContent('#briefing output'), '6 / 8');
  await play.click();
  await page.waitForSelector('[data-clip=save][aria-label^=Pause]');
  const film = await page.locator('#briefing video:visible').elementHandle();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await film.evaluate(video => video.paused && !video.hasAttribute('src')), true);
  assert.equal(await page.textContent('#briefing output'), '5 / 8');
  await page.close();
});

test('the field guide compares both views, then returns from the film to the spore page', async () => {
  const page = await ready('&seed=7');
  await page.click('#home [data-open=how]');
  await page.click('#brief-skip');
  const cards = page.locator('#how-miner article');
  assert.equal(await page.textContent('#learned'), '0 / 24');
  assert.equal(await page.locator('#drills [data-film-for=sweep], #drills [data-film-for=lure]').count(), 2);
  assert.match(await page.textContent('#chapter'), /Follow a gear tag/);
  const index = await cards.evaluateAll(list => list.findIndex(c => c.dataset.film === 'drill'));
  assert.ok(index >= 0);
  await page.selectOption('#chapter', { index: index + 1 });
  const still = () => page.getAttribute('#field-plate img', 'src');
  const first = await still();
  await page.click('#flip');
  assert.notEqual(await still(), first);
  await page.click('#watch-topic');
  const at = await page.evaluate(() => mh.coach.film.frames.findIndex(frame => frame.view.snap.clouds.some(c => c.drilling)));
  assert.ok(at > 0);
  await page.fill('#film-time', String(at));
  await page.waitForSelector('#prompt.spore.on');
  assert.match(await page.textContent('#prompt'), /Stage 3.*Rock drill/i);
  assert.equal(await page.locator('#prompt .glyph').count(), 2);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#how:not([hidden])');
  assert.equal(await cards.nth(index).isVisible(), true);
  await page.close();
});

test('the recovery guide links the sweep and the fake, including the charge restored on rewind', async () => {
  const page = await ready('&seed=7');
  assert.equal(await page.textContent('#learned'), '0 / 24');
  await page.click('#home [data-open=how]');
  await page.click('#brief-skip');
  await page.click('#guide-index');
  await page.getByRole('button', { name: 'Servo boost', exact: true }).click();
  assert.ok(await page.isVisible('#how-miner article[data-film=sweep]'));
  await page.click('#watch-topic');
  await page.waitForFunction(() => mh.coach.film && mh.game.session.lesson.id === 'sweep');
  const { drill, plan } = await page.evaluate(() => {
    const { frames } = mh.coach.film;
    return {
      drill: frames.findIndex(frame => frame.cue.completed),
      plan: frames.findIndex(frame => frame.cue.map),
    };
  });
  assert.ok(drill > 0 && plan > drill);
  await page.fill('#film-time', String(drill));
  await page.waitForSelector('#found.on');
  assert.equal(await page.textContent('#found b'), 'Rock drill');
  const finish = async () => page.fill('#film-time', await page.getAttribute('#film-time', 'max'));
  const charge = async () => {
    const state = await page.evaluate(() => {
      const { charge, capacity } = mh.game.view.snap.me.sweep;
      const pips = document.querySelectorAll('#sweep > span .pips i');
      return { charge, capacity, pips: pips.length, filled: [...pips].filter(p => p.classList.contains('on')).length };
    });
    assert.equal(state.filled, Math.floor(state.charge));
    assert.equal(state.pips, state.capacity);
    return state;
  };
  await finish();
  await page.waitForSelector('#found.on.bonus');
  const full = await charge();
  assert.equal(full.filled, full.capacity);
  await page.fill('#film-time', String(plan));
  await page.waitForSelector('#map.on');
  const rewound = await charge();
  assert.equal(rewound.filled, full.filled - 1);
  assert.equal(await page.getAttribute('#subject', 'data-subject'), 'target');
  assert.equal(await page.getAttribute('#outcome', 'data-subject'), 'plan');
  assert.ok(await page.isHidden('#servo'));
  await finish();
  await page.waitForSelector('#found.on.bonus');
  assert.match(await page.textContent('#found > span'), /\+1 sweep/);
  assert.deepEqual(await charge(), full);
  assert.ok(await page.isVisible('#servo'));
  await page.click('#other-view');
  await page.waitForFunction(() => mh.coach.film && mh.game.session.lesson.id === 'lure');
  await finish();
  await page.waitForFunction(() => mh.game.view?.snap.me.lure?.heard > 0);
  assert.equal(await page.getAttribute('#other-view', 'data-film-for'), 'sweep');
  assert.equal(await page.textContent('#learned'), '0 / 24');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#drills:not([hidden])');
  await page.setViewportSize({ width: 960, height: 540 });
  assert.ok(await page.locator('#menu').evaluate(menu => menu.scrollHeight <= menu.clientHeight));
  await page.close();
});

test('an open crate closes with the same key and pictures on the card and at the stopped cue', async () => {
  const page = await ready('&seed=7');
  await page.click('#home [data-open=how]');
  await page.click('#brief-skip');
  await page.click('[data-guide=mimic]');
  const diagram = page.locator('#how-mimic article:visible .diagram li').nth(1);
  const cue = page.locator('#instruction .demonstration');
  const images = el => el.locator('img').evaluateAll(items => items.map(i => i.getAttribute('src')));
  const card = await images(diagram);
  assert.deepEqual(card, ['assets/item-open-case.webp', 'assets/item-case.webp']);
  assert.equal(await diagram.locator('.key-face').textContent(), 'F');
  await page.click('#watch-topic');
  await page.waitForFunction(() => mh.coach.film?.cuts.length > 2);
  const closing = await page.evaluate(() => {
    const { cuts, frames } = mh.coach.film;
    return cuts.find(index => frames[index].part === 1);
  });
  await page.fill('#film-time', String(closing));
  await page.waitForSelector('#gesture[data-gesture="F"]');
  assert.deepEqual(await images(cue), card);
  await page.locator('[data-film=forward] svg').click();
  await page.waitForSelector('#gesture[data-gesture=Space]');
  assert.equal(await page.getAttribute('#subject img', 'src'), 'assets/item-shell.webp');
  await page.locator('#try [data-sign=keys]').click();
  await page.waitForSelector('#practice-keys');
  assert.equal(await page.getAttribute('#subject img', 'src'), 'assets/item-open-case.webp');
  assert.ok(await page.isHidden('#tip'));
  await page.keyboard.press('h');
  await page.waitForSelector('#tip:not([hidden])');
  assert.match(await page.textContent('#tip'), /Look at a crate/);
  await page.keyboard.press('h');
  await page.waitForSelector('#tip[hidden]', { state: 'attached' });
  await page.close();
});

test('signs open their card and picture instructions survive the film round trip', async () => {
  const page = await ready('&seed=7');
  await page.click('#home [data-open=how]');
  await page.click('#brief-skip');
  await page.click('#guide-index');
  assert.equal(await page.getAttribute('#guide-index', 'aria-expanded'), 'true');
  const signs = page.locator('#signs button:visible');
  assert.equal(await signs.count(), 37);
  assert.ok(await page.getByRole('button', { name: 'Wrench or crimper' }).isVisible());
  assert.ok(await page.getByRole('button', { name: 'Servo boost', exact: true }).isVisible());
  assert.equal(await signs.locator('img.mini').count(), await signs.count());
  await signs.locator('img.mini').evaluateAll(images => Promise.all(images.map(image => image.decode())));
  await page.getByRole('button', { name: 'Power cell', exact: true }).click();
  assert.equal(await page.locator('#how-miner article[data-mark=cell]').isVisible(), true);
  assert.equal(await page.getAttribute('#guide-index', 'aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'guide-index');
  assert.ok(await page.locator('#how-miner article[data-mark=cell] .diagram .operation .key-face').count());
  const plate = page.locator('#field-plate img');
  assert.equal(await plate.getAttribute('alt'), '');
  assert.equal(await plate.evaluate(img => img.decode().then(() => img.naturalWidth > 0)), true);
  await page.click('#guide-read');
  assert.equal(await page.getAttribute('#guide-read', 'aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#guide-read', 'aria-pressed'), 'false');
  await page.click('#watch-topic');
  await page.waitForFunction(() => mh.coach.film && mh.coach.film.cuts.length > 1);
  await page.fill('#film-time', String(await page.evaluate(() => mh.coach.film.cuts[1])));
  await page.waitForFunction(() => !document.querySelector('#gesture').hidden);
  assert.ok(await page.locator('#subject img, #subject svg').count());
  assert.ok(await page.locator('#gesture .key-face').count());
  assert.ok(await page.textContent('#gesture .spoken'));
  assert.equal(await page.isHidden('#tip'), true);
  await page.click('#show-tip');
  assert.equal(await page.getAttribute('#show-tip', 'aria-expanded'), 'true');
  await page.waitForSelector('#tip:not([hidden])');
  await page.click('#show-tip');
  assert.equal(await page.getAttribute('#show-tip', 'aria-expanded'), 'false');
  await page.waitForSelector('#tip[hidden]', { state: 'attached' });
  await page.waitForSelector('#tutorial-lead');
  const [lamp, lit] = await page.evaluate(() => {
    const film = mh.coach.film;
    return [film.frames.findIndex(frame => frame.cue.key === 'F'), film.length];
  });
  for (const position of [lamp, lit, lamp]) {
    await page.fill('#film-time', String(position));
    await page.waitForFunction(i => mh.game.view.snap === mh.coach.film.frames[i].view.snap, position);
    assert.equal(await page.isVisible('#tutorial-lead'), false);
    assert.equal(await page.isVisible('#prompt'), false, 'no competing offer to put the cell back');
    assert.equal(await page.getAttribute('#lesson-focus kbd', 'data-gesture'), 'F');
    assert.equal(await page.isVisible('#lesson-focus [data-subject=headlamp]'), true);
    assert.equal(await page.isVisible('#lesson-focus.done'), position === lit);
    assert.equal(await page.evaluate(() => mh.game.view.snap.me.lamp), position === lit);
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('#how:not([hidden])');
  assert.equal(await page.locator('#how-miner article[data-mark=cell]').isVisible(), true);
  await page.close();
});

test('a practice marker follows the crate, disappears off screen and yields to the plan', async () => {
  const page = await ready('&seed=7');
  await page.click('#first-shift');
  await page.click('#brief-skip');
  await page.click('#drills [data-film-for="search"]');
  await page.click('#try');
  const dot = page.locator('#tutorial-lead circle').first();
  await dot.waitFor();
  assert.equal(await page.getAttribute('#lesson-focus kbd', 'data-gesture'), 'Hold right mouse');
  const start = await dot.boundingBox();
  const yaw = await page.evaluate(() => mh.input.yaw);
  await page.evaluate(() => { mh.input.yaw += 0.25; });
  await page.waitForFunction(x => document.querySelector('#tutorial-lead circle').getBoundingClientRect().x > x + 40, start.x);
  await page.evaluate(() => { mh.input.yaw += Math.PI; });
  await dot.waitFor({ state: 'hidden' });
  await page.evaluate(y => { mh.input.yaw = y; }, yaw);
  await dot.waitFor();
  await page.keyboard.down('Tab');
  await dot.waitFor({ state: 'hidden' });
  await page.keyboard.up('Tab');
  await dot.waitFor();
  await page.close();
});

test('scrubbing past the rescue releases the tendrils and leaves the checklist alone', async () => {
  const page = await ready('&seed=1');
  await page.click('#home [data-open=how]');
  await page.click('#brief-skip');
  await page.click('#how [data-drills]');
  await page.click('#drills [data-film-for=retreat]');
  const [grip, shed] = await page.evaluate(() => {
    const frames = mh.coach.film.frames;
    return [frames.findLastIndex(f => f.view.snap.me.grip), frames.findIndex(f => f.view.snap.me.job && f.look.free)];
  });
  assert.ok(grip > 0 && shed > grip);
  const attached = () => page.evaluate(() => {
    const { slot } = mh.game.view.snap;
    return mh.renderer.bodies.get(String(slot)).grasp.skin.mesh.visible;
  });
  for (const at of [grip, shed, grip]) {
    await page.fill('#film-time', String(at));
    await page.waitForFunction(i => mh.game.view.snap === mh.coach.film.frames[i].view.snap, at);
    assert.equal(await attached(), at === grip);
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('#drills:not([hidden])');
  assert.equal(await page.evaluate(() => localStorage.getItem('mimic-first-shift')), null);
  await page.close();
});

test('film controls work with a keyboard and announce held cues', async () => {
  const page = await ready('&seed=7');
  assert.equal(await page.locator('#home [data-play] [data-sign=play]').count(), 2);
  await page.getByRole('button', { name: /^Tutorials/ }).click();
  await page.click('#brief-skip');
  assert.equal(await page.textContent('#drills h2'), 'Tutorials');
  const tracks = await page.locator('.courses ol').evaluateAll(lists =>
    lists.map(list => Array.from(list.querySelectorAll('button'), button => button.dataset.filmFor)));
  assert.deepEqual(tracks.map(track => track.length), [8, 8, 8]);
  assert.deepEqual(tracks[0], ['search', 'sweep', 'decoy', 'cell', 'ore', 'rescue', 'haul', 'lift']);
  assert.equal(await page.locator('.courses button .route .subject').count(), tracks.flat().length * 2);
  assert.ok(await page.locator('#menu').evaluate(el => el.scrollHeight <= el.clientHeight));
  await page.focus('#drills [data-film-for="call"]');
  assert.equal(await page.getAttribute('.courses h3:has([data-sign=mimic]) img', 'src'), 'assets/guide-latch.webp');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => mh.coach.film && document.querySelector('#film-announcement').textContent.includes('Read the cue'));
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.film), 'play');
  assert.ok((await page.textContent('#film-announcement')).includes(await page.textContent('#action')));
  await page.keyboard.press('Space');
  await page.waitForFunction(() => mh.coach.film.cursor === mh.coach.film.cuts[1] && !mh.coach.film.playing);
  await page.focus('#continuous');
  await page.keyboard.press('Space');
  assert.equal(await page.isChecked('#continuous'), true);
  assert.equal(await page.evaluate(() => mh.coach.film.playing), false);
  await page.focus('[data-film="play"]');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => mh.coach.film.cursor === mh.coach.film.length && !mh.coach.film.playing, null, { timeout: 30000 });
  await page.click('[data-film="replay"]');
  await page.waitForFunction(() => mh.coach.film.cursor === 0 && !mh.coach.film.playing);
  assert.equal(await page.isChecked('#continuous'), true);
  await page.keyboard.press('Escape');
  await page.click('#drills [data-film-for="cell"]');
  assert.equal(await page.isChecked('#continuous'), true);
  assert.equal(await page.evaluate(() => mh.coach.film.continuous), true);
  await page.uncheck('#continuous');
  await page.keyboard.press('Escape');
  await page.click('#drills [data-film-for="call"]');
  assert.equal(await page.isChecked('#continuous'), false);
  assert.equal(await page.evaluate(() => mh.coach.film.continuous), false);
  await page.close();
});

test('a film leads to a practised drill without recording a shift', async () => {
  const page = await ready('&seed=7');
  await page.click('#first-shift');
  await page.click('#brief-skip');
  await page.click('#drills [data-film-for="short"]');
  // Loading the film sets its duration. The first frame draws the button and the pictures together.
  await page.waitForSelector('#film-start');
  assert.ok(await page.evaluate(() => document.body.classList.contains('watching') && Number(document.querySelector('#film-time').max) > 0));

  assert.equal(await page.textContent('[data-film="play"]'), 'Continue');
  assert.equal(await page.isVisible('#outcome'), true);
  await page.click('#film-start');
  await page.waitForFunction(() => mh.coach.film.cursor > 0 && !mh.coach.film.playing);
  assert.equal(await page.isVisible('#film-start'), false);
  const end = await page.getAttribute('#film-time', 'max');
  await page.fill('#film-time', end);
  assert.equal(await page.inputValue('#film-time'), end);
  await page.click('[data-film="back"]');
  await page.waitForFunction(max => Number(document.querySelector('#film-time').value) < Number(max), end);
  assert.equal(await page.textContent('[data-film="play"]'), 'Continue');
  const beforePlay = Number(await page.inputValue('#film-time'));
  await page.click('[data-film="play"]');
  await page.waitForFunction(frame => Number(document.querySelector('#film-time').value) > frame, beforePlay);
  await page.click('[data-film="play"]');
  await page.waitForFunction(() => document.querySelector('[data-film="play"]').textContent === 'Continue');

  await page.click('#try');
  await page.waitForFunction(() => document.body.classList.contains('training') && !document.body.classList.contains('watching'));
  await page.evaluate(() => { globalThis.firstAttempt = mh.game.session; });
  await page.keyboard.press('Backspace');
  await page.waitForFunction(() => mh.game.session !== globalThis.firstAttempt && mh.game.session.lesson?.id === 'short' && mh.game.session.index === 0);
  await page.keyboard.down('e');
  try {
    await page.waitForSelector('#debrief:not([hidden])', { timeout: 30000 });
  } finally {
    await page.keyboard.up('e');
  }
  assert.equal(await page.textContent('#verdict'), 'Drill complete');
  assert.equal(await page.isVisible('#lesson-result'), false);
  assert.equal(await page.getAttribute('#review-before', 'data-subject'), 'spore');
  await page.click('#review summary');
  assert.equal(await page.isVisible('#lesson-result'), true);
  assert.equal(await page.locator('#continue .route .subject').count(), 2);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mimic-first-shift'))), ['short']);
  assert.equal(await page.evaluate(() => localStorage.getItem('mimic-hunt-record')), null);

  await page.click('#debrief [data-drills]');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.filmFor), 'short');
  assert.equal(await page.locator('#drills [data-film-for="short"]').evaluate(el => el.classList.contains('passed')), true);
  await page.click('#drills [data-quit]');
  assert.equal(await page.isVisible('#record'), false);
  await page.click('#home [data-play="miner"]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view);
  assert.equal(await page.evaluate(() => document.body.classList.contains('training') || document.body.classList.contains('watching')), false);
  assert.equal(await page.isVisible('#coach'), false);
  await page.close();
});

test('the two rescue pictures keep opposite directions when scrubbed backwards', async () => {
  const page = await ready('&seed=7');
  await page.click('#first-shift');
  await page.click('#brief-skip');
  for (const [plate, arrow] of [[plates.pull, '→'], [plates.clutch, '←']]) {
    await page.click(`#drills [data-film-for="${plate.lesson}"]`);
    const [frame, end] = await page.evaluate(({ cut, fraction }) => {
      const { cuts, length } = mh.coach.film;
      return [Math.round(cuts[cut] + fraction * ((cuts[cut + 1] ?? length) - cuts[cut])), length];
    }, plate);
    for (const at of [frame, end, frame]) {
      await page.fill('#film-time', String(at));
      await page.waitForFunction(i => mh.game.view.snap === mh.coach.film.frames[i].view.snap, at);
      if (at === frame) assert.equal(await page.textContent('#tug.on #swing .look'), arrow);
    }
    await page.keyboard.press('Escape');
  }
  await page.close();
});

test('a pull that lands turns the catch from amber to green, and both edges light up', async () => {
  const page = await ready('&seed=7');
  await page.evaluate(() => { const e = document.createElement('button'); e.dataset.practise = 'haul'; document.querySelector('#menu').append(e); e.click(); });
  await page.waitForFunction(() => mh.game.mode === 'practice' && mh.game.view?.snap.me.offer === 23);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => mh.game.view.snap.me.contest);
  /** Swings to the weak side, or well away from it, until the picture has settled. */
  const swing = (off, done) => page.evaluate(([off, done]) => new Promise((resolve) => {
    const timer = setInterval(() => {
      const c = mh.game.view.snap.me.contest, { purchase, post } = mh.renderer;
      if (c) mh.input.yaw = c.base - Math.max(-1, Math.min(1, c.side + (c.side > 0 ? -off : off))) * 0.55;
      if (c && !(done ? purchase.on > 0.9 : purchase.on < 0.1)) return;
      clearInterval(timer);
      requestAnimationFrame(() => {
        const tug = document.querySelector('#tug');
        const edge = pseudo => {
          const style = getComputedStyle(tug, pseudo);
          return {
            opacity: +style.opacity, left: style.left, right: style.right, width: parseFloat(style.width),
            background: style.backgroundImage, display: style.display, content: style.content,
          };
        };
        resolve({
          ink: post.lens.material.uniforms.uPull.value.toArray(), well: +tug.style.getPropertyValue('--well'),
          display: getComputedStyle(tug).display, edges: [edge('::before'), edge('::after')],
        });
      });
    }, 8);
  }), [off, done]);
  const wrong = await swing(1.1, false), right = await swing(0, true);
  assert.ok(wrong.ink[0] > wrong.ink[1] && wrong.ink[3] > 0.4 && wrong.well < 0.1, JSON.stringify(wrong));
  assert.ok(right.ink[1] > right.ink[0] && right.ink[3] > wrong.ink[3] && right.well > 0.3, JSON.stringify(right));
  assert.notEqual(right.display, 'none');
  for (const edge of right.edges) {
    assert.ok(edge.opacity > 0 && edge.width > 0 && edge.content !== 'none' && edge.display !== 'none', JSON.stringify(edge));
    const colour = edge.background.match(/rgba?\((\d+), (\d+), (\d+)/);
    assert.ok(colour && +colour[2] > +colour[1] && +colour[2] > +colour[3], edge.background);
  }
  assert.equal(right.edges[0].left, '0px');
  assert.equal(right.edges[1].right, '0px');
  await page.close();
});

test('a rough swipe and brief key taps work the isolation wheel', async () => {
  const page = await ready('&seed=7');
  await page.click('#first-shift');
  await page.click('#brief-skip');
  await page.click('#drills [data-film-for="isolate"]');
  await page.waitForFunction(() => document.body.classList.contains('watching'));
  await page.click('#try');
  await page.waitForFunction(() => document.body.classList.contains('training') && !document.body.classList.contains('watching'));
  await page.keyboard.down('e');
  await page.waitForFunction(() => mh.game.view.snap.me.work && mh.input.locked);
  const { track, x, z } = await page.evaluate(() => mh.game.view.snap.me.work);
  const swipe = (x, y) => page.evaluate(([movementX, movementY]) => {
    dispatchEvent(new MouseEvent('mousemove', { movementX, movementY }));
    return mh.game.view.snap.time;
  }, [x, y]);
  const dx = Math.sign(track[1].x - x), dz = Math.sign(track[1].z - z);
  const wrong = await swipe(-36 * dx, 36 * dz);
  await page.waitForFunction(t => mh.game.view.snap.time > t + 0.1, wrong);
  const still = await page.evaluate(() => mh.game.view.snap.me.work);
  assert.deepEqual([still.stop, still.x, still.z], [0, x, z]);

  // The sideways component is larger than the intended pull. Give the
  // wheel time for two turns to check that a single flick buys just one.
  const at = await swipe(36 * dx + 39 * dz, -36 * dz + 39 * dx);
  await page.waitForFunction(t => mh.game.view.snap.time > t + 0.65, at);
  const turned = await page.evaluate(() => mh.game.view.snap.me.work);
  assert.deepEqual([turned.stop, turned.x, turned.z], [1, track[1].x, track[1].z]);

  const used = new Set();
  for (let i = 2; i < track.length; i++) {
    const x = track[i].x - track[i - 1].x, z = track[i].z - track[i - 1].z;
    const key = x ? (x > 0 ? 'Space' : 'a') : (z > 0 ? 'w' : 's');
    used.add(key);
    const label = key === 'Space' ? key : key.toUpperCase();
    assert.equal(await page.getAttribute('#gesture', 'data-gesture'), 'E + ' + label);
    await page.keyboard.press(key);
    await page.waitForFunction(n => !mh.game.view.snap.me.work || mh.game.view.snap.me.work.stop === n, i, { timeout: 5000 });
  }
  await page.keyboard.up('e');
  await page.waitForSelector('#debrief:not([hidden])', { timeout: 10000 });
  assert.equal(await page.textContent('#verdict'), 'Drill complete');
  assert.deepEqual([...used].sort(), ['Space', 'a', 's', 'w']);
  await page.close();
});
