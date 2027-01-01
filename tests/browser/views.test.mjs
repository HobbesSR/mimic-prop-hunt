// What each side is shown, checked a frame at a time.
import assert from 'node:assert/strict';
import { browser } from './page.mjs';
import { BTN, FOCUS, HELD, JOB, KINDS, KIT, KIT_RACK, LIFT, LIFT_STATE, LOOT, REFIT_WEAR, TOOL, decode } from '../../web/src/core.js';
import { SECTORS } from '../../web/src/regions.js';

const { test, ready } = await browser();

test('the plate and the chore show when a tool needs only one lead at the vise', async () => {
  const page = await ready('&seed=7');
  const tasks = await page.evaluate(({ kit, lift, slack, full }) => {
    mh.solo('miner', 7);
    const view = mh.game.session.frame(1 / 60, mh.input);
    mh.game.session.frame = () => view;
    const { snap } = view, miner = view.actors.get(snap.slot);
    Object.assign(miner, { x: lift.x, z: lift.z, kit: kit.harness, broken: false });
    Object.assign(snap.me, { wear: slack, charges: 1, ore: 0, parts: false, core: false, lowFuel: false, light: 1 });
    for (const region of snap.regions) Object.assign(region, { leaking: false, shorting: false });
    snap.shop.vise.broken = false;
    const read = () => {
      mh.tick(1 / 60);
      return document.querySelector('#task-main').textContent;
    };
    const worn = read();
    const refit = () => !document.querySelector('#refit').hidden;
    const onPlate = [refit()];
    snap.me.wear = slack - 0.01;
    const sound = read();
    onPlate.push(refit());
    snap.me.wear = slack;
    snap.shop.vise.broken = true;
    const broken = read();
    onPlate.push(refit());
    snap.shop.vise.broken = false;
    snap.me.wear = 1;
    miner.broken = true;
    const torn = read();
    miner.kit = kit.drill;
    const drill = read();
    onPlate.push(refit());
    miner.broken = false;
    snap.me.wear = slack;
    const bit = read();
    onPlate.push(refit());
    miner.kit = kit.crimper;
    snap.shop.kits = full;
    const jaws = read();
    onPlate.push(refit());
    return { worn, sound, broken, torn, drill, bit, jaws, onPlate };
  }, { kit: KIT, lift: LIFT, slack: REFIT_WEAR, full: KIT_RACK });
  assert.equal(tasks.worn, 'Tighten your harness');
  assert.notEqual(tasks.sound, 'Tighten your harness');
  assert.notEqual(tasks.broken, 'Tighten your harness');
  assert.equal(tasks.torn, 'Mend your harness');
  assert.equal(tasks.drill, 'Mend your drill');
  assert.equal(tasks.bit, 'Refurbish your drill');
  assert.equal(tasks.jaws, 'Refurbish your crimper');
  assert.deepEqual(tasks.onPlate, [true, false, false, false, true, true]);
  await page.close();
});

test('a broken tool is never recommended, and every tool on the floor is drawn', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(({ kit, lift, waiting }) => {
    mh.solo('miner', 7);
    const view = mh.game.session.frame(1 / 60, mh.input);
    mh.game.session.frame = () => view;
    const { snap } = view, miner = view.actors.get(snap.slot);
    Object.assign(miner, { x: lift.x, z: lift.z, kit: kit.none, broken: false });
    Object.assign(snap, { time: 90, lift: waiting, grid: 1 });
    Object.assign(snap.me, { charges: 1, ore: 0, parts: false, core: false, lowFuel: false, light: 1 });
    for (const region of snap.regions) Object.assign(region, { leaking: false, shorting: false });
    const tool = (id, wear, far) => ({ kit: id, wear, x: lift.x + far, z: lift.z });
    const read = (tools, rack = 0, wear = 0) => {
      snap.tools = tools;
      snap.shop.rack.fill(0);
      snap.shop.wear.fill(0);
      snap.shop.rack[kit.drill - 1] = rack;
      snap.shop.wear[kit.drill - 1] = wear;
      mh.tick(1 / 60);
      return document.querySelector('#task-main').textContent;
    };
    return {
      dropped: read([tool(kit.drill, 1, 1)]),
      both: read([tool(kit.drill, 1, 1), tool(kit.crimper, 0, 2)]),
      spent: read([], 1, 1),
      sound: read([], 1, 0.4),
      drawn: (read(Array.from({ length: 14 }, (_, i) => tool(1 + i % 4, i % 2, 1 + i / 4))), mh.renderer.tools.filter((t) => t.visible).length),
      cleared: (read([]), mh.renderer.tools.filter((t) => t.visible).length),
    };
  }, { kit: KIT, lift: LIFT, waiting: LIFT_STATE.waiting });
  assert.doesNotMatch(seen.dropped, /drill/i);
  assert.equal(seen.both, 'Dropped crimper');
  assert.doesNotMatch(seen.spent, /drill/i);
  assert.equal(seen.sound, 'Take the rock drill');
  assert.equal(seen.drawn, 14);
  assert.equal(seen.cleared, 0);
  await page.close();
});

test('with no repair kits, the wrench is sent to a crimper that works, or to mend one that does not', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(({ kit, lift, waiting }) => {
    mh.solo('miner', 7);
    const view = mh.game.session.frame(1 / 60, mh.input);
    mh.game.session.frame = () => view;
    const { snap } = view, miner = view.actors.get(snap.slot);
    Object.assign(miner, { x: lift.x, z: lift.z, kit: kit.wrench, broken: false });
    Object.assign(snap, { time: 90, lift: waiting, grid: 1, kits: [] });
    Object.assign(snap.me, { charges: 1, ore: 0, parts: false, core: false, lowFuel: false, light: 1 });
    for (const region of snap.regions) Object.assign(region, { leaking: false, shorting: false, burst: false, cut: false, dead: false });
    snap.regions[5].broken = true;
    snap.shop.kits = 0;
    snap.shop.vise.broken = snap.shop.press.broken = false;
    const mates = snap.actors.filter((a) => !a.mimic && a.slot !== snap.slot);
    const peg = kit.crimper - 1;
    const read = ({ rack = 0, wear = 0, floor = [], worn }) => {
      snap.shop.rack[peg] = rack;
      snap.shop.wear[peg] = wear;
      snap.tools = floor.map((w, i) => ({ kit: kit.crimper, wear: w, x: lift.x + 10 + i, z: lift.z }));
      for (const m of mates) Object.assign(m, { kit: kit.none, broken: false });
      if (worn) Object.assign(mates[0], { kit: kit.crimper, broken: worn === 'broken' });
      mh.tick(1 / 60);
      const text = (id) => document.querySelector(id).textContent;
      return [text('#task-main'), text('#task-note'), document.querySelector('#task-route').dataset.steps];
    };
    // The task is about one thing, and that has one mark.
    const labels = () => [...document.querySelectorAll('#marks .goal')].filter((e) => !e.hidden).map((e) => e.textContent);
    const goals = () => [document.querySelectorAll('#ways .goal').length, labels()];
    const marks = {};
    read({ floor: [0] });
    marks.sound = goals();
    read({ floor: [1] });
    marks.broken = goals();
    read({ worn: 'sound' });
    marks.carrier = [labels().length, labels()[0]?.startsWith(mh.hud.name(mates[0]))];
    Object.assign(miner, { kit: kit.none });
    snap.regions[5].broken = false;
    read({ floor: [0] });
    marks.dropped = [document.querySelector('#task-main').textContent, ...goals()];
    snap.heaps = [{ x: lift.x + 7, z: lift.z, lumps: 3 }];
    read({});
    marks.heap = [document.querySelector('#task-main').textContent, ...goals()];
    snap.heaps = [];
    miner.kit = kit.wrench;
    snap.regions[5].broken = true;
    return {
      marks,
      carrier: read({ worn: 'sound', rack: 1, wear: 1 }),
      wall: read({ rack: 1, wear: 0.4 }),
      floor: read({ rack: 1, wear: 1, floor: [1, 0.2] }),
      brokenWall: read({ rack: 1, wear: 1 }),
      brokenFloor: read({ floor: [1] }),
      brokenWorn: read({ worn: 'broken' }),
      none: read({}),
    };
  }, { kit: KIT, lift: LIFT, waiting: LIFT_STATE.waiting });
  const mend = ['No repair kits', 'Mend a broken crimper first.', 'crimper/bench/kitBench'];
  assert.deepEqual(seen, {
    marks: {
      sound: [1, []], broken: [1, []], carrier: [1, true],
      dropped: ['Dropped crimper', 1, []], heap: ['Pick up the richium', 1, []],
    },
    carrier: ['No repair kits', 'Find the crimper carrier.', 'crimper/kitBench/kit'],
    wall: ['No repair kits', 'Take the crimper.', 'hook/crimper/kitBench/kit'],
    floor: ['No repair kits', 'Take the crimper.', 'crimper/kitBench/kit'],
    brokenWall: mend, brokenFloor: mend, brokenWorn: mend,
    none: ['No repair kits', 'Find a crimper.', 'case/crimper/kitBench'],
  });
  await page.close();
});

test('a held V spends one sweep and Tab shows the same reading after turning', async () => {
  const page = await ready('&seed=7');
  await page.evaluate(() => {
    Object.assign(mh.settings, { ride: false, crew: 4, hive: 3 });
    // A cell or a drill has to be in range of the lift.
    mh.solo('miner', 12);
  });
  await page.waitForFunction(() => mh.game.view?.snap.tick > 2);
  await page.keyboard.down('v');
  await page.waitForFunction(() => !document.querySelector('#bearing').hidden);
  const read = () => page.evaluate(() => {
    const { tick, bearing, x, z, capacity, sector } = mh.game.view.snap.me.sweep;
    return {
      fix: [tick, bearing, x, z, sector], capacity,
      label: document.querySelector('#bearing span').textContent,
      suit: document.querySelector('#sweep > span').textContent,
      charges: document.querySelectorAll('#sweep .pips .on').length,
      compass: document.querySelector('#bearing g').getAttribute('transform'),
    };
  });
  const first = await read();
  assert.ok(first.fix[0] > 0 && first.fix[1] !== null);
  const region = SECTORS[first.fix[4]];
  assert.ok(region && first.label.startsWith(region) && first.suit.includes(region));
  assert.equal(first.charges, first.capacity - 1);
  await page.evaluate(() => { mh.input.yaw += Math.PI / 2; });
  await page.keyboard.down('Tab');
  await page.waitForFunction((tick) => mh.game.view.snap.tick > tick + 6 && document.querySelector('#map.on'), first.fix[0]);
  const second = await read();
  assert.deepEqual(second.fix, first.fix);
  assert.notEqual(second.compass, first.compass);
  await page.keyboard.up('Tab');
  await page.keyboard.up('v');
  await page.close();
});

test('only a matching find gets the tag receipt, and a false return names the trap', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(loot => {
    mh.solo('miner', 7);
    const view = mh.game.session.frame(1 / 60, mh.input);
    mh.game.session.frame = () => view;
    const event = (what, b) => ({ what, a: view.snap.slot, b, x: 0, z: 0 });
    const show = (...events) => {
      view.events = events;
      mh.tick(1 / 60);
      return document.querySelector('#found > span').textContent;
    };
    const right = show(event('tagMatched', 0), event('salvaged', loot.drill));
    const other = show(event('salvaged', loot.drill));
    show(event('tagMatched', 1));
    return { right, other, feed: document.querySelector('#feed').textContent };
  }, LOOT);
  assert.match(seen.right, /^Tag matched/);
  assert.doesNotMatch(seen.other, /Tag matched/);
  assert.match(seen.feed, /False tag/);
  await page.close();
});

test('a servo cartridge leaves a timed suit bonus after the find fades', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(loot => {
    mh.solo('miner', 7);
    const { game, input, renderer, hud } = mh;
    const view = game.session.frame(1 / 60, input);
    game.session.frame = () => view;
    const { sweep } = view.snap.me, { boostDuration, boostGain } = sweep;
    const badge = document.querySelector('#servo'), card = document.querySelector('#found');
    const read = () => ({
      visible: badge.checkVisibility(), seconds: badge.querySelector('strong').textContent,
      spent: parseFloat(badge.querySelector('.remaining').style.strokeDashoffset),
      pickup: card.classList.contains('on') && renderer.find.on,
    });
    const event = { what: 'loot', a: loot.boost, b: 79, x: 0, z: 0 };
    sweep.charge = sweep.capacity - 1;
    mh.tick(1 / 60);
    view.events = [event];
    sweep.charge = sweep.capacity;
    sweep.boost = boostDuration;
    mh.tick(1 / 60);
    const start = read();
    const servo = renderer.find.item.geometry;
    const caption = card.innerText;
    const icon = !!badge.querySelector('[data-sign="servo"] path');
    view.events = [];
    renderer.find.clear();
    sweep.boost /= 2;
    mh.tick(1 / 60);
    const half = read();
    // A new private receipt with a full scanner restarts the same dial.
    view.events = [event];
    sweep.boost = boostDuration;
    mh.tick(1 / 60);
    const again = read(), full = card.innerText;
    // Rewind into that find. Loot uses the kind as its first field, even for seat zero.
    view.events = [];
    hud.seek(view, [{ event, age: 0.8 }]);
    mh.tick(1 / 60);
    const rewind = read();
    view.events = [{ what: 'salvaged', a: view.snap.slot, b: loot.drill, x: 0, z: 0 }];
    mh.tick(1 / 60);
    const separate = !card.classList.contains('bonus') && renderer.find.item.geometry !== servo && badge.checkVisibility();
    view.events = [];
    sweep.boost = 0;
    mh.tick(1 / 60);
    return { start, icon, caption, half, again, full, rewind, separate, expired: badge.hidden, boostDuration, boostGain };
  }, LOOT);
  assert.ok(seen.icon && seen.start.pickup && seen.start.visible);
  assert.match(seen.caption, /suit bonus/i);
  assert.ok(seen.caption.includes(`+${Math.round(seen.boostGain * 100)}% speed · +1 sweep`));
  assert.deepEqual(seen.half, { visible: true, seconds: `${Math.ceil(seen.boostDuration / 2)}s`, spent: 0.5, pickup: false });
  assert.deepEqual(seen.again, seen.start);
  assert.match(seen.full, /Scanner full/);
  assert.ok(seen.rewind.pickup && seen.separate && seen.expired);
  await page.close();
});

test('the repair route shows both pipe tools and helps a lone crimper carrier get a kit', async () => {
  const page = await ready('&seed=7');
  const routes = await page.evaluate(kit => {
    mh.solo('miner', 7);
    const view = mh.game.session.frame(1 / 60, mh.input);
    mh.game.session.frame = () => view;
    const { snap } = view;
    const miner = view.actors.get(snap.slot);
    miner.kit = kit.crimper;
    for (const region of snap.regions) Object.assign(region, { broken: false, running: true, tap: 0 });
    Object.assign(snap.regions[1], { burst: true, leaking: false });
    snap.shop.kits = 1;
    snap.stock = 0;
    snap.me.charges = 0;
    const read = () => {
      mh.tick(1 / 60);
      return {
        task: document.querySelector('#task-main').textContent,
        note: document.querySelector('#task-note').textContent,
        route: document.querySelector('#task-route').dataset.steps,
        tool: document.querySelector('#tool-use').textContent,
      };
    };
    const dry = read();
    snap.me.charges = 1;
    const rack = read();
    snap.kits.push({ x: miner.x + 0.2, z: miner.z });
    const loose = read();
    snap.kits = [];
    snap.me.parts = true;
    const supplied = read();
    snap.regions[0].burst = snap.regions[0].leaking = true;
    const leaking = read();
    return { dry, rack, loose, supplied, leaking };
  }, KIT);
  assert.equal(routes.dry.task, 'No spray left');
  assert.match(routes.dry.route, /^dry\/pipeTool,kit\/valve-/);
  assert.equal(routes.rack.task, 'Take a repair kit');
  assert.match(routes.rack.note, /Tap E.*line/i);
  assert.match(routes.rack.tool, /Mend the pipe · Needs a kit/);
  assert.equal(routes.loose.task, 'Pick up the repair kit');
  assert.equal(routes.loose.route, 'kit/E/crimper');
  assert.match(routes.supplied.route, /^pipeTool,kit\/valve-/);
  assert.match(routes.supplied.tool, /Mend the pipe/);
  assert.doesNotMatch(routes.supplied.tool, /Needs a kit/);
  assert.equal(routes.leaking.task, 'Shut the valve');
  assert.match(routes.leaking.note, /Keep the kit/);
  await page.close();
});

test('the copy hint follows the actual object, including a cradle that cannot be worn', async () => {
  const page = await ready('&seed=7');
  const hints = await page.evaluate(({ props, focus, offer }) => {
    mh.solo('mimic', 7);
    const { game, input } = mh;
    const view = game.session.frame(1 / 60, input);
    game.session.frame = () => view;
    const m = view.snap.me;
    const images = () => [...document.querySelectorAll('#task-route img')].map(img => img.getAttribute('src'));
    const targets = props.map(kind => {
      m.focus = focus;
      m.focusId = mh.hud.scenery.props.findIndex(p => p.kind === kind);
      m.offer = kind === props.at(-1) ? 0 : offer;
      mh.tick(1 / 60);
      return images();
    });
    const locker = props[1];
    m.focusId = mh.hud.scenery.props.findIndex(p => p.kind === locker);
    m.offer = offer;
    view.snap.used[m.focusId] = 1;
    mh.tick(1 / 60);
    targets.push(images());
    const hunter = view.actors.get(view.snap.slot);
    Object.assign(hunter, { native: false, kind: locker, tint: mh.hud.scenery.props[m.focusId].tint, used: true });
    m.offer = 0;
    mh.tick(1 / 60);
    targets.push(images());
    hunter.used = false;
    m.offer = offer;
    mh.tick(1 / 60);
    targets.push(document.querySelector('#prompt').classList.contains('on'), images());
    return targets;
  }, { props: ['barrel', 'locker', 'cell cradle'].map(name => KINDS.findIndex(k => k.name === name)), focus: FOCUS.prop, offer: JOB.morph });
  assert.deepEqual(hints, [
    ['assets/item-barrel.webp', 'assets/item-shell-barrel.webp'],
    ['assets/item-locker.webp', 'assets/item-shell-locker.webp'],
    ['assets/item-socket.webp'],
    ['assets/item-open-locker.webp', 'assets/item-shell-locker.webp'],
    ['assets/item-open-locker.webp', 'assets/item-locker.webp'],
    false,
    ['assets/item-shell-locker.webp', 'assets/item-locker.webp'],
  ]);
  await page.close();
});

test('a radio fault has one home and repeated kit news stays off the dashboard', async () => {
  const page = await ready('&seed=33');
  await page.setViewportSize({ width: 960, height: 540 });
  const result = await page.evaluate(() => {
    mh.solo('miner', 33);
    const { game, input } = mh;
    const view = game.session.frame(1 / 60, input);
    game.session.frame = () => view;
    view.snap.time = 200;
    const event = (what, a) => ({ what, a, b: 0, x: 48, z: 10 });
    view.events = [event('kitMade', 3), event('kitMade', 3), event('rupture', 5)];
    mh.tick(1 / 60);
    const bounds = selector => document.querySelector(selector).getBoundingClientRect();
    return {
      count: document.querySelectorAll('#feed li').length,
      repeats: document.querySelector('#feed li').dataset.count,
      clear: bounds('#feed').left > bounds('#top').right && bounds('#dispatch').top >= bounds('#top').bottom,
      warning: document.querySelector('#dispatch.on img')?.getAttribute('src'),
      number: document.querySelector('#dispatch.on .valve-number')?.textContent,
    };
  });
  assert.deepEqual(result, { count: 1, repeats: '2', clear: true, warning: 'assets/item-valve.webp', number: '1' });
  await page.close();
});

async function checkStoryLayout(page, ...instruments) {
  const viewport = page.viewportSize();
  for (const [width, height] of [[480, 320], [568, 320], [640, 360], [800, 450], [568, 501], [1024, 768], [390, 844], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(instruments => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const boxes = [...instruments, '.story-caption', '#screening header', '.story-transport', '#story-index'].map(rect);
      return {
        collision: boxes.some((box, i) => boxes.slice(i + 1).some(other => overlaps(box, other))),
        inView: boxes.every(r => r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight),
      };
    }, instruments);
    assert.deepEqual(layout, { collision: false, inView: true }, `${width}x${height} ${instruments.join(' ')}`);
  }
  await page.setViewportSize(viewport);
}

test('a recorded gear sweep and the answering mimic have their own displays on the same tick', async () => {
  const page = await ready('&seed=7');
  await page.click('#home [data-open=stories]');
  await page.locator('#shelf a[href="?film=3349768689"]').click();
  await page.waitForSelector('#story-controls');
  const seek = async offset => page.evaluate(offset => {
    const film = mh.screening;
    const time = film.reel.current.cues.find(cue => cue.subject === 'target').time;
    const slider = document.querySelector('#story-time');
    slider.value = time + offset;
    slider.dispatchEvent(new Event('input'));
  }, offset);
  await seek(0.8);
  await page.click('#story-camera');
  await page.waitForSelector('#story-signal');
  assert.match(await page.textContent('#story-signal'), /Gear tag.*\n0 \/ 2 charges/);
  await checkStoryLayout(page, '#story-trace', '#story-signal');
  const tick = await page.evaluate(() => mh.screening.frame.view.snap.me.sweep.tick);
  await page.click('#story-hunter');
  await page.waitForFunction(() => document.querySelector('#story-signal').textContent === 'A miner heard your tag');
  assert.equal(await page.evaluate(() => mh.screening.frame.view.snap.me.lure.tick), tick);
  await checkStoryLayout(page, '#story-signal', '#story-breath');
  await seek(-0.5);
  await page.waitForSelector('#story-signal', { state: 'hidden' });
  await page.click('#story-wide');
  await seek(0.5);
  await page.waitForFunction(() => document.querySelector('#story-title').textContent === 'A gear tag answers');
  assert.equal(await page.isVisible('#story-signal'), false);
  await page.close();
});

test('a trusted scan and the work that follows are visible when rewinding a featured shift', async () => {
  const page = await ready('&seed=7');
  await page.click('#home [data-open=stories]');
  assert.equal(await page.locator('#shelf .route .subject').count(), 9);
  await page.click('#shelf-next');
  assert.equal(await page.locator('#shelf-count').textContent(), '2 / 3');
  assert.equal(await page.locator('#shelf a > b').last().textContent(), 'Two at once');
  await page.click('#shelf-back');
  await page.locator('#shelf a[href="?film=3382592944"]').click();
  await page.waitForSelector('#story-controls', { timeout: 45000 });
  const { index, time, caught, freed, victim } = await page.evaluate(() => {
    const cuts = mh.screening.reel.cuts;
    const index = cuts.findIndex(cut => cut.type === 'trap' && cut.reading);
    const cut = cuts[index];
    return { index, time: cut.reading.time, caught: cut.contact, freed: cut.time, victim: cut.cast[0] };
  });
  const chapter = page.locator('#story-index button').nth(index);
  await chapter.click();
  assert.equal(await chapter.locator('.helmet').count(), 0);
  assert.equal(await chapter.getAttribute('aria-current'), 'true');
  const seek = async t => page.locator('#story-time').evaluate((slider, seconds) => {
    slider.value = seconds;
    slider.dispatchEvent(new Event('input'));
  }, t);
  await seek(time + 0.5);
  await page.waitForSelector('#story-trace[data-state=clear]');
  await chapter.locator('.trusted').waitFor();
  assert.equal(await page.isVisible('#story-work'), false);
  await page.click('#story-camera');
  await page.waitForSelector('#story-work');
  // At the same instant we need the scan, Vance's hands and the caption.
  await checkStoryLayout(page, '#story-trace', '#story-work');
  // The panel shows the pick when the drill on the suit is broken, as it did to the miner.
  const hands = await page.evaluate((drill) => {
    const { renderer, screening } = mh, { mechanism } = screening, { draw } = renderer, kits = [];
    for (const broken of [false, true]) {
      renderer.draw = (dt, view, ...rest) => {
        Object.assign(view.actors.get(view.snap.slot), { kit: drill, broken });
        draw.call(renderer, dt, view, ...rest);
      };
      mechanism.draw = (work, name, ready, kit) => { kits.push(kit); };
      screening.frame = null; // Paused, it draws again only when asked.
      mh.tick(0);
    }
    delete renderer.draw;
    delete mechanism.draw;
    return kits;
  }, KIT.drill);
  assert.deepEqual([hands[0], hands.at(-1)], [KIT.drill, KIT.none]);
  // At the same instant Hush sees the noise of Vance opening the toolbox.
  // A frozen camera change or seek should bring the rings back in silence.
  await page.click('#story-hunter');
  await page.waitForSelector('#story-hunter[aria-pressed=true]');
  const echoes = () => page.evaluate(() => {
    const { screening, renderer } = mh;
    const miner = screening.takes[screening.reel.index].slot;
    return {
      rings: renderer.pings.map(p => [p.x, p.z, p.t]),
      reaching: renderer.bodies.get(String(miner)).work.bend > 0,
      sounds: screening.frame.view.events.length,
    };
  });
  const still = await echoes();
  assert.ok(still.reaching && still.rings.some(([, , age]) => age > 0));
  assert.equal(still.sounds, 0);
  await seek(time + 0.5);
  await page.waitForFunction(() => mh.screening.frame);
  assert.deepEqual(await echoes(), still);
  await page.click('#story-camera');
  await seek(time - 1);
  await page.waitForSelector('#story-trace[data-state=scan]');
  assert.equal(await page.isVisible('#story-work'), false);
  assert.equal(await chapter.locator('.trusted').count(), 0);
  assert.equal(await page.locator('#story-crew .watching').count(), 1);
  const frame = () => page.evaluate(() => {
    const { frame, playing } = mh.screening;
    return { time: frame.time, scan: frame.view.snap.me.scanned, slot: frame.view.snap.slot, playing };
  });
  const miner = await frame();
  await page.click('#story-hunter');
  await page.waitForSelector('#story-breath.on');
  assert.equal(await page.locator('#story-crew .watching').count(), 0);
  const hunter = await frame();
  assert.notEqual(hunter.slot, miner.slot);
  assert.equal(hunter.scan, true);
  assert.equal(hunter.time, miner.time);
  assert.equal(hunter.playing, false);
  assert.equal(await page.isVisible('#story-trace'), false);
  await page.click('#story-camera');
  await page.waitForSelector('#story-trace[data-state=scan]');
  assert.deepEqual(await frame(), miner);
  assert.equal(await page.isVisible('#story-breath'), false);
  const helmet = '#story-crew > span:nth-child(' + (victim + 1) + ')';
  await seek(caught + 0.5);
  await page.waitForSelector(helmet + '[data-state=held]');
  await seek(freed + 0.5);
  await chapter.locator('.helmet').nth(1).waitFor();
  await page.waitForSelector(helmet + '[data-state=free]');
  await page.click('#story-hunter');
  await seek(caught + 0.5);
  await page.waitForSelector(helmet + '[data-state=held]');
  await page.locator('#story-index button').last().click();
  await page.waitForSelector('#story-wide[aria-pressed=true]');
  assert.equal(await page.isVisible('#story-hunter'), false);
  await page.click('#story-camera');
  await page.waitForSelector('#story-camera[aria-pressed=true]');
  // A recorded shift uses the installed game only for the layout and sight lines.
  assert.equal(await page.evaluate(() => mh.screening.game.snapshot(0)[0]), 0);
  const final = await page.evaluate(() => Array.from(mh.screening.takes.at(-1).frames.at(-1)));
  const rider = await frame();
  const crew = decode(Float32Array.from(final)).actors.filter(a => !a.mimic);
  assert.ok(crew.find(a => a.slot === rider.slot)?.escaped);
  await seek(await page.evaluate(() => mh.screening.reel.current.to));
  await page.waitForSelector('#story-crew [data-state=aboard]');
  const atGate = () => page.evaluate(() => {
    const { view } = mh.screening.frame;
    const riders = view.snap.actors.filter(a => a.escaped);
    return view.stage?.gate === 1 && riders.every(a => !view.actors.get(a.slot).escaped);
  });
  assert.ok(await atGate());
  await page.click('#story-wide');
  await page.waitForSelector('#story-wide[aria-pressed=true]');
  assert.ok(await atGate());
  assert.equal(await page.locator('#story-crew [data-state=aboard]').count(), crew.filter(a => a.escaped).length);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#shelf');
  await page.close();
});

test('a bite clears the scanner, turns the view once and holds the aim to the hunter until the grip opens', async () => {
  const page = await ready('&seed=7');
  const result = await page.evaluate(() => {
    mh.solo('miner', 7);
    const { game, input, renderer, tick } = mh;
    const view = game.session.frame(1 / 60, input);
    // Keep the two poses fixed through snare, grapple and rescue.
    const miner = view.actors.get(view.snap.slot);
    const hunter = { ...miner, slot: 4, mimic: true, kind: 0, z: miner.z + 1.5, grip: 1, partner: miner.slot };
    view.actors.set(hunter.slot, hunter);
    game.session.frame = () => view;
    input.yaw = 0;
    const trace = () => !!document.querySelector('#trace.on:not([hidden])');
    view.events = [{ what: 'scanClear', a: miner.slot, b: 1, x: hunter.x, z: hunter.z }];
    tick(1 / 60);
    const clear = trace();
    view.events = [];
    miner.tool = 0;
    Object.assign(view.snap.me, { held: 1, heldBy: hunter.slot, charges: 1 });
    tick(1 / 60);
    const snared = trace();
    const quickDraw = !!document.querySelector('#alarm.on .key-face.hold .mouse');
    for (let i = 1; i < 12; i++) tick(1 / 60);
    const turned = Math.cos(renderer.camera.rotation.y);
    hunter.grip = view.snap.me.held = 2;
    for (let i = 0; i < 40; i++) tick(1 / 60);
    const pinned = !!document.querySelector('#alarm.on img[src$="item-miner.webp"]') && !document.querySelector('#alarm .key-face');
    // Pinned, a small turn of the mouse stays where it was put. A big one stops at the edge of the grip.
    input.yaw = Math.PI + 0.25;
    const aim = input.yaw;
    for (let i = 0; i < 12; i++) tick(1 / 60);
    const moved = input.yaw - aim;
    input.yaw = Math.PI + 2;
    for (let i = 0; i < 12; i++) tick(1 / 60);
    const held = input.yaw - Math.PI;
    hunter.grip = view.snap.me.held = 0;
    input.yaw += 0.75;
    const free = input.yaw;
    tick(1 / 60);
    return { traces: [clear, snared, trace()], quickDraw, pinned, turned, moved, held, freed: input.yaw - free, camera: renderer.camera.rotation.y - free };
  });
  assert.deepEqual(result.traces, [true, false, false]);
  assert.ok(result.quickDraw, 'hold the trigger as the can comes up');
  assert.ok(result.pinned, 'only a teammate can act once the grip closes');
  assert.ok(result.turned < -0.97);
  assert.equal(result.moved, 0);
  assert.ok(result.held > 0.3 && result.held < 0.5, `held to the hunter: ${result.held}`);
  assert.equal(result.freed, 0);
  assert.ok(Math.abs(result.camera) < 0.02);
  await page.close();
});

test('a frightened miner’s view holds still, and the sleeping shake still works', async () => {
  const page = await ready('&seed=7');
  const moved = await page.evaluate(() => {
    mh.solo('miner', 7);
    const { game, input, renderer, tick } = mh;
    const view = game.session.frame(1 / 60, input);
    game.session.frame = () => view;
    view.snap.me.fear = 100;
    const spread = () => {
      for (let i = 0; i < 30; i++) tick(1 / 60);
      const seen = Array.from({ length: 30 }, () => { tick(1 / 60); return renderer.camera.rotation.x; });
      return Math.max(...seen) - Math.min(...seen);
    };
    const asleep = spread();
    renderer.fearShake = 0.004;
    return [asleep, spread()];
  });
  assert.ok(moved[0] < 1e-6, `it moved by ${moved[0]}`);
  assert.ok(moved[1] > 0.004, `it moved by ${moved[1]}`);
  await page.close();
});

test('a rescue takes priority over a spore in the same spray cone and an open lift', async () => {
  const page = await ready('&seed=7');
  const prompts = await page.evaluate(open => {
    mh.solo('miner', 7);
    const { game, input, tick } = mh;
    const view = game.session.frame(1 / 60, input);
    game.session.frame = () => view;
    const { snap } = view;
    const self = view.actors.get(snap.slot);
    const friend = snap.actors.find(a => !a.mimic && a.slot !== snap.slot);
    snap.clouds.push({ kind: 2, x: self.x, z: self.z - 2, stage: 1, level: 0.27, growth: 0, inCone: true });
    Object.assign(snap.me, { charges: 1, focus: 0, offer: 0, job: 0, lamp: false, belowSpare: true });
    self.tool = 1;
    const prompt = () => {
      tick(1 / 60);
      return document.querySelector('#prompt.on span')?.textContent;
    };
    const alone = prompt();
    friend.sprayRescue = true;
    snap.lift = open;
    const both = prompt();
    const save = !!document.querySelector('#task-route .freed') && !!document.querySelector('#task-route .mouse');
    self.tool = 0;
    const draw = prompt();
    snap.me.charges = 0;
    const empty = prompt();
    return { alone, both, save, draw, empty, lamp: document.querySelector('#lamp span').textContent };
  }, LIFT_STATE.open);
  assert.ok(prompts.save, 'the pictured action agrees with the prompt during boarding');
  assert.equal(prompts.alone, 'Kill the root');
  assert.match(prompts.both, /^Free .+ · Kill root$/);
  assert.match(prompts.draw, /^Draw spray to free /);
  assert.equal(prompts.empty, 'Light slows the grip');
  assert.equal(prompts.lamp, 'Lamp off · Recovering');
  await page.close();
});

test('a tag on an open disguise disappears on expiry, including when a rescue still needs an outline', async () => {
  const page = await ready('&seed=7');
  const result = await page.evaluate(() => {
    mh.solo('miner', 7);
    const { game, input, renderer } = mh;
    const view = game.session.frame(1 / 60, input);
    const prop = { handle: 1004, kind: 12, used: true, tint: 2, x: 48, z: 28.4, yaw: 0.42, tag: 0 };
    view.snap.disguised = [prop];
    view.events = [];
    view.actors.delete(4);
    const crew = view.actors.get(1);
    Object.assign(crew, { x: 49.1, z: 28, held: 2, lamp: false });
    const look = { free: { x: 48, y: 1.56, z: 32.2, yaw: 0, pitch: -0.146, fov: 51 } };
    const gl = renderer.gl.getContext();
    const warm = new Set(renderer.gl.info.programs.map(p => p.cacheKey));
    const capture = () => {
      renderer.draw(0, view, look);
      const pixels = new Uint8Array(260 * 240 * 4);
      gl.readPixels(gl.drawingBufferWidth / 2 - 130, gl.drawingBufferHeight / 2 - 120, 260, 240,
        gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    for (let i = 0; i < 12; i++) renderer.draw(1 / 60, view, look);
    const clear = capture();
    const changes = () => capture().reduce((n, value, i) => n + (Math.abs(value - clear[i]) > 40), 0);
    prop.tag = 2;
    const tagged = changes();
    prop.tag = 0;
    const expired = changes();
    crew.held = 0;
    const freed = changes();
    return { tagged, expired, freed, warm: renderer.gl.info.programs.every(p => warm.has(p.cacheKey)) };
  });
  assert.ok(result.tagged > 100);
  assert.equal(result.expired, 0);
  assert.ok(result.freed > 100);
  assert.ok(result.warm, 'both kinds of outline used the precompiled mask');
  await page.close();
});

test('every living spore has a body even when one hunter grows a colony', async () => {
  const page = await ready('&seed=7');
  const views = await page.evaluate(() => {
    mh.solo('mimic', 7);
    const { game, input, tick, renderer } = mh;
    const view = game.session.frame(1 / 60, input);
    game.session.frame = () => view;
    const patches = Array.from({ length: 6 }, (_, i) => ({
      kind: 1, x: 48, z: 17 + i * 7, stage: i % 3 + 1, level: 0.3, growth: 0.2, own: i < 3,
    }));
    view.snap.clouds.push(...patches);
    function frame() {
      tick(1 / 60);
      const live = renderer.spores.beds.filter(b => b.sac.visible && b.root.visible);
      return [live.map(b => b.root.position.z), document.querySelector('#roots').textContent,
        live.every(b => renderer.mineResources.has(b.root.material) && renderer.mineResources.has(b.sac.material))];
    }
    const before = frame();
    patches[1].stage = 0;
    return [before, frame()];
  });
  await page.close();
  assert.deepEqual(views, [
    [[17, 24, 31, 38, 45, 52], '3 roots · 1 mature', true],
    [[17, 31, 38, 45, 52], '2 roots · 1 mature', true],
  ]);
});

test('replaying the same mine releases the previous scene', async () => {
  const page = await ready('&seed=7');
  const { first, expected, before, after } = await page.evaluate(() => {
    const { gl, camera, fov } = mh.renderer;
    function replay() {
      mh.solo('miner', 7);
      mh.tick(1 / 60);
      return { ...gl.info.memory };
    }
    // Start from the settled menu lens even when the page became ready in mid-zoom.
    camera.fov = 62;
    replay(); // Warm the suit and prop caches.
    return { first: camera.fov, expected: fov, before: replay(), after: replay() };
  });
  await page.close();
  assert.equal(first, expected);
  assert.deepEqual(after, before);
});

test('the mine has the shaders for tools and growing shells ready before their first use', async () => {
  const page = await ready('&seed=33');
  const result = await page.evaluate(({ job, held, tool, cycle }) => {
    mh.solo('mimic', 33);
    const { session } = mh.game, { gl } = mh.renderer, known = new Set(gl.info.programs.map((p) => p.cacheKey));
    const late = new Set(), tools = new Set();
    const checkPrograms = () => {
      for (const p of gl.info.programs) if (!known.has(p.cacheKey)) late.add(p.cacheKey.slice(-80));
    };
    let growing = false;
    const busy = [
      a => a.mimic && a.tag > 0, a => a.held === held.grappled,
      a => !a.mimic && a.tool === tool.pick, a => !a.mimic && a.tool === tool.spray,
      a => !a.mimic && a.tool === tool.hands, () => true,
    ];
    for (let i = 0; i < 260 && !session.now.outcome; i++) {
      for (let k = 0; k < 40; k++) session.step(mh.input.sample());
      // A copy takes only a few samples. Follow it whenever one turns up.
      const live = session.now.actors.filter(a => a.alive);
      const who = live.find(a => a.job === job.morph) ?? live.find(busy[i % busy.length]);
      if (who) session.slot = who.slot;
      mh.tick(1 / 60);
      const { snap, actors } = mh.game.view, me = actors.get(snap.slot);
      if (me?.morph) growing = true;
      if (me?.alive && !me.mimic) tools.add(me.tool);
      checkPrograms();
    }
    const tick = session.now.tick;
    // Only a player turns the wheel to stow both the pick and the can.
    mh.solo('miner', 33);
    for (let i = 0; i < 12; i++) {
      if (i === 1 || i === 6) mh.input.taps = cycle;
      mh.tick(0.1);
      const { snap, actors } = mh.game.view;
      tools.add(actors.get(snap.slot).tool);
    }
    checkPrograms();
    return { late: [...late], growing, tools: [...tools], tick };
  }, { job: JOB, held: HELD, tool: TOOL, cycle: BTN.cycle });
  assert.ok(result.tick > 5000);
  assert.ok(result.growing, 'watched a copy in progress');
  assert.deepEqual(new Set(result.tools), new Set(Object.values(TOOL)));
  assert.deepEqual(result.late, []);
  await page.close();
});

test('the dark opens a roaming hunter\'s eyes by degrees, and never a miner\'s', async () => {
  const page = await ready('&seed=7');
  const seen = await page.evaluate(() => {
    const { uNight, uEcho } = mh.renderer.post.lens.material.uniforms;
    const settle = (side, change = {}) => {
      mh.solo(side, 7);
      const view = mh.game.session.frame(1 / 60, mh.input), me = view.actors.get(view.snap.slot);
      Object.assign(me, change); Object.assign(view.snap.me, change); view.events = [];
      mh.game.session.frame = () => view;
      for (let i = 0; i < 12; i++) mh.tick(1 / 60);
      const opening = uNight.value;
      for (let i = 12; i < 150; i++) mh.tick(1 / 60);
      return { opening, night: uNight.value, echo: uEcho.value, hidden: document.querySelector('#dark').hidden };
    };
    const hunter = (exposure, more) => settle('mimic', { exposure, set: 0, ...more });
    const dark = hunter(0);
    // Bring the light back on the same hunter for as long as the opening sample.
    const { actors, snap } = mh.game.view;
    actors.get(snap.slot).exposure = snap.me.exposure = 1;
    for (let i = 0; i < 12; i++) mh.tick(1 / 60);
    const closing = uNight.value;
    return { dark, closing, dim: hunter(0.35), lit: hunter(1), set: hunter(0, { set: 1 }), miner: settle('miner', { exposure: 0 }) };
  });
  const { dark, closing, dim, lit, set, miner } = seen;
  assert.ok(dark.night > 0.95 && dim.night > 0.3 && dim.night < 0.7 && lit.night < 0.02, JSON.stringify(seen));
  assert.ok(dark.opening > 0 && dark.opening < dark.night, 'sight builds gradually');
  assert.ok(closing > 0 && dark.night - closing > dark.opening, 'light closes the eyes faster than dark opens them');
  assert.deepEqual([dark.hidden, set.echo, set.hidden], [false, 1, true], 'folded away, it hears instead');
  assert.equal(miner.opening, 0);
  assert.equal(miner.night, 0);
});
