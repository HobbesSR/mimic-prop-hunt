// Real key presses from a miner's side.
import assert from 'node:assert/strict';
import { JOB, KIT, LOOT, STATION, TOOL } from '../../web/src/core.js';
import { browser, me, waitForActor } from './page.mjs';

const { test, ready } = await browser();

test('one wheel gesture selects one pair of hands, in either direction', async () => {
  const page = await ready('&seed=21');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.input.locked);
  const settled = (tool, pick, scan, spray) => page.waitForFunction(([tool, pick, scan, spray]) => {
    const { snap, actors } = mh.game.view, kit = mh.renderer.hands;
    return actors.get(snap.slot).tool === tool && kit.pick.visible === pick && kit.scan.visible === scan && kit.spray.visible === spray;
  }, [tool, pick, scan, spray]);
  await settled(TOOL.spray, false, true, true);
  await page.keyboard.press('v');
  await page.waitForFunction(() => mh.game.view.snap.me.sweep.left > 0);
  await page.mouse.wheel(0, 84);
  await settled(TOOL.pick, true, false, false);
  // A swipe may send dozens of smaller events, even on different steps.
  await page.evaluate(async () => {
    for (let i = 0; i < 8; i++) {
      const e = new WheelEvent('wheel', { deltaY: -9 });
      Object.defineProperty(e, 'timeStamp', { value: 100000 + i * 35 });
      dispatchEvent(e);
      mh.tick(1 / 30);
    }
  });
  await settled(TOOL.scanner, false, true, false);
  assert.match(await page.locator('#can').innerText(), /scroll/);
  await page.evaluate(() => {
    const e = new WheelEvent('wheel', { deltaY: -60 });
    Object.defineProperty(e, 'timeStamp', { value: 101000 });
    dispatchEvent(e);
  });
  await settled(TOOL.spray, false, true, true);
  await page.close();
});

test('a movement tap before the panel opens cannot make the first pull', async () => {
  const page = await ready('&seed=21');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view);
  const pulls = await page.evaluate((job) => {
    // Put both taps in the frame the panel opens, one on each side of the first guide.
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    key('keydown', 'KeyE');
    key('keydown', 'KeyD');
    key('keyup', 'KeyD');
    mh.input.guide({ job, id: 1, stop: 0, x: 0, z: 0, track: [{ x: 0, z: 0 }, { x: 1, z: 0 }] });
    const before = mh.input.sample().mx;
    key('keydown', 'KeyD');
    key('keyup', 'KeyD');
    return [before, mh.input.sample().mx];
  }, JOB.repair);
  assert.deepEqual(pulls, [0, 1]);
  await page.close();
});

test('a miner can walk, look, search, draw and spray', async () => {
  const page = await ready('&seed=21');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view);
  const from = await me(page);
  await page.keyboard.down('KeyW');
  await waitForActor(page, ([x, z]) => {
    const v = mh.game.view, a = v.actors.get(v.snap.slot);
    return Math.hypot(a.x - x, a.z - z) > 1.5;
  }, [from.x, from.z], 8000);
  await page.keyboard.up('KeyW');

  // Start near a closed container and walk up to it, steering with the mouse's angles.
  await page.evaluate(() => {
    {
      const { session, view } = mh.game, { game } = session, scenery = game.scenery();
      const lids = scenery.props.map((p, i) => ({ ...p, i })).filter((p) => [0, 2, 3, 4, 12].includes(p.kind) && !view.snap.used[p.i]);
      const front = lids.map((p) => ({ x: p.x + 3 * Math.sin(p.yaw), z: p.z + 3 * Math.cos(p.yaw), yaw: p.yaw, p }))
        .find((at) => game.reach(at.x, at.z, at.p.x + 0.8 * Math.sin(at.yaw), at.p.z + 0.8 * Math.cos(at.yaw)) === 1
          && scenery.props.every((q) => Math.hypot(q.x - at.x, q.z - at.z) > 1.2));
      game.wasm.testbed_put(game.ptr, view.snap.slot, front.x, front.z, 0, 0, front.yaw, 0, 0, 100 << 20);
    }
    const lids = [0, 2, 3, 4, 12], { game, input } = mh, { props } = game.session.game.scenery();
    const spot = (a) => props.map((p, i) => ({ ...p, i })).filter((p) => lids.includes(p.kind) && !game.view.snap.used[p.i] && game.session.game.reach(a.x, a.z, p.x, p.z) > 0.93)
      .sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
    let target = null;
    const steer = () => {
      const a = game.view.actors.get(game.view.snap.slot);
      target ??= spot(a);
      if (target) { const d = Math.hypot(target.x - a.x, target.z - a.z); input.yaw = Math.atan2(a.x - target.x, a.z - target.z); input.pitch = -Math.atan2(1.1, d); }
      mh.target = target;
      requestAnimationFrame(steer);
    };
    steer();
  });
  await page.waitForFunction(() => mh.target, null, { timeout: 3000 });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => mh.game.view.snap.me.focus === 1 && mh.game.view.snap.me.focusId === mh.target.i, null, { timeout: 12000 });
  await page.keyboard.up('KeyW');
  assert.match(await page.textContent('#prompt span'), /^Search the/);
  await page.keyboard.down('KeyE');
  await page.waitForSelector('#work canvas', { state: 'visible' });
  const latch = (await me(page)).me.work;
  assert.equal(latch.id, await page.evaluate(() => mh.target.i));
  for (let stop = 1; stop < latch.track.length; stop++) {
    const start = latch.track[stop - 1], end = latch.track[stop];
    const key = end.x !== start.x ? (end.x > start.x ? 'ArrowRight' : 'ArrowLeft') : (end.z > start.z ? 'ArrowUp' : 'ArrowDown');
    await page.keyboard.down(key);
    await page.waitForFunction((n) => {
      const s = mh.game.view.snap;
      return s.me.work?.stop === n || s.used[mh.target.i];
    }, stop, { timeout: 6000 });
    await page.keyboard.up(key);
  }
  await page.waitForFunction(() => mh.game.view.snap.used[mh.target.i] === 1, null, { timeout: 6000 });
  await page.keyboard.up('KeyE');
  await page.waitForSelector('#work canvas', { state: 'hidden' });
  // Every closed box has something in it, and it comes up as soon as the lid does.
  await page.waitForFunction(() => { const e = document.querySelector('#found'); return e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.querySelector('b').textContent && mh.renderer.find.on; }, null, { timeout: 1500 });
  assert.ok(!await page.evaluate(() => document.querySelector('#prompt').classList.contains('on') && /empty/.test(document.querySelector('#prompt').textContent)), 'and the box is not called empty over it');

  const before = await me(page);
  assert.equal(before.tool, TOOL.hands);
  await page.mouse.move(480, 270);
  await page.mouse.down();
  await page.waitForFunction((t) => mh.game.view.snap.time > t + 0.15, before.time);
  assert.equal((await me(page)).me.charges, before.me.charges);
  await page.keyboard.press('KeyR');
  await page.waitForFunction((n) => mh.game.view.snap.me.charges < n, before.me.charges, { timeout: 5000 });
  assert.equal((await me(page)).tool, TOOL.spray);
  await page.mouse.up();
  await page.keyboard.press('KeyF');
  await page.waitForFunction((on) => mh.game.view.snap.me.lamp !== on, before.me.lamp, { timeout: 5000 });
  await page.keyboard.down('Tab');
  await page.waitForSelector('#map.on');
  await page.keyboard.up('Tab');
  await page.close();
});

test('the tool you wear is on a plate and in your hand, and a tool on the floor can be swapped for it', async () => {
  const page = await ready('&seed=4');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.snap.time > 0.5);
  const plate = () => page.evaluate(() => [document.querySelector('#worn').className, document.querySelector('#specialist').textContent]);
  assert.deepEqual(await plate(), ['bare', 'No tool']);
  await page.evaluate((what) => {
    const { session, view } = mh.game, { game } = session, at = game.scenery().stations.find((st) => st.what === what);
    game.gear(view.snap.slot, 1, {});
    game.leaveTool(at.x + 3.2 * Math.sin(at.yaw), at.z + 3.2 * Math.cos(at.yaw), 3);
    game.wasm.testbed_put(game.ptr, view.snap.slot, at.x + 4.5 * Math.sin(at.yaw), at.z + 4.5 * Math.cos(at.yaw), 0, 0, at.yaw, -0.75, 0, 100 << 20);
    [mh.input.yaw, mh.input.pitch] = [at.yaw, -0.75];
  }, STATION.wrench);
  await page.waitForFunction(() => /Swap your wrench for the rock drill/.test(document.querySelector('#prompt').textContent));
  assert.equal((await plate())[1], 'Line wrench');
  for (const [width, height] of [[1040, 640], [640, 360], [960, 540]]) {
    await page.setViewportSize({ width, height });
    const clear = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const prompt = rect('#prompt.on');
      const kit = Math.max(rect('#miner-kit').right, rect('#worn').right, rect('#tool-use').right);
      return prompt.left >= kit && prompt.right <= innerWidth && prompt.top >= rect('#cross').bottom
        && prompt.bottom <= innerHeight;
    });
    assert.ok(clear, `the swap prompt clears the kit and the crosshair at ${width}×${height}`);
  }
  // The hand and the floor use the same fitted geometry for each tool.
  const pair = (hand) => page.evaluate(key => {
    const { hands, tools } = mh.renderer;
    const held = hands[key];
    return [hands.visible && held.visible && held.geometry.uuid, tools.find(t => t.visible)?.geometry.uuid];
  }, hand);
  const [wrench, drill] = await pair('wrench');
  assert.ok(wrench && drill && wrench !== drill);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.querySelector('#specialist').textContent === 'Rock drill · 100%');
  await page.waitForFunction(() => mh.renderer.hands.pick.visible);
  assert.deepEqual(await pair('pick'), [drill, wrench]);
  assert.deepEqual(await page.evaluate(() => mh.game.view.snap.tools.map((t) => t.kit)), [KIT.wrench], 'the old one stays where the new one lay');
  await page.close();
});

test('the plate shows how worn a tool is, a break is hard to miss, and Q sets the tool down', async () => {
  const page = await ready('&seed=4');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.snap.time > 0.5);
  await page.evaluate(() => {
    const { session } = mh.game, read = session.frame.bind(session);
    session.frame = (dt, input) => { const view = read(dt, input); if (window.worn !== undefined) view.snap.me.wear = window.worn; return view; };
  });
  const wear = (kit, worn, load = {}) => page.evaluate(([kit, worn, load]) => { const { session, view } = mh.game; window.worn = worn; session.game.gear(view.snap.slot, kit, load); }, [kit, worn, load]);
  const event = (what) => page.evaluate(([what, b]) => { const { session, view } = mh.game; session.events.push({ what, a: view.snap.slot, b, x: 0, z: 0, seq: 1e9 }); }, [what, KIT.drill]);
  const shows = (words, state, left) => page.waitForFunction(([words, state, left]) => {
    const plate = document.querySelector('#worn'), bar = document.querySelector('#wear');
    return document.querySelector('#specialist').textContent === words && state.every((name) => plate.classList.contains(name))
      && (left === null ? bar.hidden : !bar.hidden && Math.abs(bar.firstChild.getBoundingClientRect().width / bar.clientWidth - left) < 0.02);
  }, [words, state, left], { timeout: 8000 });
  await wear(KIT.wrench);
  await shows('Line wrench', [], null);
  await wear(KIT.drill, 0.5);
  await shows('Rock drill · 50%', [], 0.5);
  await wear(KIT.drill, 0.875);
  await shows('Rock drill · 13%', ['low'], 0.125);
  await wear(KIT.drill, undefined, { broken: true });
  await event('kitLost');
  await shows('Rock drill · Broken', ['torn'], 0);
  // The break takes the middle of the screen, and the tool stays on the suit.
  await page.waitForFunction(() => /Rock drill broken/.test(document.querySelector('#found.on')?.textContent));
  assert.match(await page.textContent('#tool-use'), /Mend your drill/);
  await wear(KIT.harness, undefined, { broken: true });
  await shows('Haul harness · Torn', ['torn'], 0);
  // Q puts a load down first, and then the tool itself.
  const left = () => page.evaluate(() => { const { snap } = mh.game.view; return [snap.loose.length, snap.tools.map((t) => [t.kit, t.wear])]; });
  await wear(KIT.drill, undefined, { cells: 1, broken: true });
  await page.waitForFunction(() => mh.game.view.snap.me.cells === 1);
  const [loose] = await left();
  await page.keyboard.press('KeyQ', { delay: 60 });
  await page.waitForFunction(() => !mh.game.view.snap.me.cells);
  assert.deepEqual(await left(), [loose + 1, []]);
  // The script can press again before the game has seen the key up, and that is one long press.
  const tick = await page.evaluate(() => mh.game.view.snap.tick);
  await page.waitForFunction((t) => mh.game.view.snap.tick > t + 2, tick);
  await page.keyboard.press('KeyQ', { delay: 60 });
  await shows('No tool', ['bare'], null);
  assert.deepEqual((await left())[1], [[KIT.drill, 1]]);
  await page.close();
});

test('what comes out of a box turns over in the middle of the screen, with its name, until something needs you more', async () => {
  const page = await ready('&seed=4');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.snap.time > 0.5);
  const find = (loot, a) => page.evaluate(([b, a]) => { const { session, view } = mh.game; session.events.push({ what: 'salvaged', a: a ?? view.snap.slot, b, x: 0, z: 0, seq: 1e9 }); }, [loot, a]);
  const shown = () => page.evaluate(() => (document.querySelector('#found').classList.contains('on') ? document.querySelector('#found').innerText.replace(/\n+/g, ' · ') : null));
  await find(LOOT.drill, 1);
  await page.waitForTimeout(200);
  assert.equal(await shown(), null, 'somebody else’s find is only a line in the corner');
  for (const [loot, words] of [[LOOT.core, /^Power cell · /], [LOOT.collar, /^Pipe collar · /], [LOOT.wrench, /^Line wrench · /], [LOOT.harness, /^Haul harness · /], [LOOT.drill, /^Rock drill · .*at your feet/], [LOOT.crimper, /^Crimper · /], [LOOT.can, /^Can of spray · You were full/]]) {
    await find(loot);
    await page.waitForFunction((source) => new RegExp(source).test(document.querySelector('#found').innerText.replace(/\n+/g, ' · ')), words.source);
    assert.match(await shown(), words);
    const route = await page.locator('#found .route .mini').evaluateAll(images => images.map(img => img.getAttribute('src')));
    if (loot === LOOT.core) assert.deepEqual(route, ['assets/item-cell.webp', 'assets/item-socket.webp']);
    if (loot === LOOT.collar) assert.deepEqual(route, ['assets/item-collar.webp', 'assets/item-valve.webp']);
    // The thing is really there, and the marks stay clear of it.
    assert.ok(await page.evaluate(() => { const { find } = mh.renderer; return find.on && find.item.geometry.attributes.position.count > 50 && getComputedStyle(document.querySelector('#ways')).maskImage.startsWith('radial-gradient'); }));
  }
  await page.waitForFunction(() => !document.querySelector('#found').classList.contains('on') && !mh.renderer.find.on, null, { timeout: 8000 });
  await page.close();
});

test('the klaxon goes on sounding while the lift comes down, until the hoist can be heard', async () => {
  const page = await ready('&seed=21');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view && mh.audio.clips?.has('klaxon') && mh.audio.clips.has('hoist'));
  const heard = await page.evaluate(() => {
    const { audio, game } = mh, { view } = game, blasts = [], start = AudioBufferSourceNode.prototype.start;
    let left;
    AudioBufferSourceNode.prototype.start = function (...args) { if (this.buffer === audio.clips.get('klaxon')) blasts.push(Math.round(left)); return start.apply(this, args); };
    // One ride after another, in the quarter seconds it has left. The call itself is an event, not part of the ride.
    const ride = (...times) => {
      blasts.length = 0;
      for (left of times) audio.update(0.25, { ...view, events: [], snap: { ...view.snap, lift: left > 0 ? 1 : 0, liftT: left, eta: 40 } }, { yaw: 0, pitch: 0 }, game.session.game);
      return [...blasts];
    };
    const from = (t) => Array.from({ length: t * 4 + 1 }, (_, i) => t - i / 4);
    const out = [ride(...from(40)), ride(...from(20)), ride(40, 2.5, 0)];
    AudioBufferSourceNode.prototype.start = start;
    return out;
  });
  assert.deepEqual(heard, [[32, 24, 16], [16], []], 'a whole ride, one joined halfway, and a film that skips the wait');
  await page.close();
});

test('a dry pipe says what has stopped the spray, and so does the tank', async () => {
  const page = await ready('&seed=7');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.snap.time > 0.5);
  const stand = (pump, burst) => page.evaluate(([S, pump, burst]) => {
    const { session, view } = mh.game, { game } = session, { stations } = game.scenery(), id = (what, sector) => stations.findIndex((st) => st.what === what && st.sector === sector);
    game.works(id(S.machine, 5), pump); game.works(id(S.valve, 4), burst);
    const at = stations[id(S.valve, 2)];
    game.wasm.testbed_put(game.ptr, view.snap.slot, at.x + 1.1 * Math.sin(at.yaw), at.z + 1.1 * Math.cos(at.yaw), 0, 0, at.yaw, -0.2, 0, 100 << 20);
    [mh.input.yaw, mh.input.pitch] = [at.yaw, -0.2];
  }, [STATION, pump, burst]);
  const says = (prompt, tank) => page.waitForFunction(([p, t]) => document.querySelector('#prompt').textContent.includes(p) && document.querySelector('#top').getAttribute('aria-label').endsWith(t), [prompt, tank]);
  await stand(true, false); await says('DryNeedsExcavation', 'The pump in Excavation is broken');
  await stand(false, true); await says('DryNeeds3Quarters', 'The pipe has burst in Quarters');
  assert.equal(await page.textContent('#prompt .of .valve-number'), '5', 'the dry tap in Refinery');
  assert.equal(await page.textContent('#top .stop .valve-number'), '3', 'the break in Quarters');
  await stand(false, false); await says('Filling', 'Tank has 10');
  assert.doesNotMatch(await page.textContent('#prompt'), /Dry|Needs/);
  await page.close();
});

test('a cradle shows its fault plate only while broken and in ordinary sight', async () => {
  const page = await ready('&seed=7');
  const pictures = await page.evaluate(async ({ receptacle, machine, valve }) => {
    window.requestAnimationFrame = () => 0;
    await new Promise((ok) => setTimeout(ok, 60));
    const { game, input, renderer } = mh;
    function sequence(side, set) {
      mh.solo(side, 7);
      const view = game.session.frame(1 / 60, input);
      view.events = [];
      const actor = view.actors.get(view.snap.slot);
      if (actor.mimic) actor.set = set;
      const plate = (what) => renderer.plates.find((p) => p.at.what === what);
      const cradle = plate(receptacle);
      const other = renderer.plates.find((p) => p.at.what === receptacle && p.at.sector !== cradle.at.sector);
      const region = view.snap.regions[cradle.at.sector];
      return [{}, { shorting: true }, { dead: true }, {}].map((state) => {
        Object.assign(region, { shorting: false, dead: false }, state);
        renderer.draw(0.1, view, { yaw: actor.yaw, pitch: 0 });
        // The hanger, backing and face are a chain. Check what reaches the scene together.
        const visible = new Set();
        renderer.scene.traverseVisible((node) => visible.add(node));
        return [cradle, other, plate(machine), plate(valve)].map(({ back, face, key }) => {
          if (visible.has(back) !== visible.has(face)) return 'only half a plate';
          return visible.has(face) ? key || 'blank' : null;
        });
      });
    }
    return [sequence('miner'), sequence('mimic', 0), sequence('mimic', 1)];
  }, STATION);
  await page.close();
  const faults = [null, 'broken hand', 'broken wrench kit', null];
  for (const frames of pictures.slice(0, 2)) {
    assert.deepEqual(frames.map(([cradle]) => cradle), faults, 'working, shorting, burnt out, repaired');
    for (const [, other, machine, valve] of frames) {
      assert.equal(other, null, 'a second cradle never broke');
      assert.equal(machine, 'broken wrench kit');
      assert.equal(valve, 'dry pump');
    }
  }
  for (const frame of pictures[2]) assert.deepEqual(frame, [null, null, null, null], 'folded sight hides every plate');
});

test('a longer socket row leaves both lift signs in place and the open cards below them', async () => {
  const page = await ready('&seed=7');
  const banks = await page.evaluate(() => {
    const { game, input, renderer, settings } = mh;
    return [4, 8].map((crew) => {
      settings.crew = crew;
      mh.solo('miner', 7);
      const { game: sim, slot } = game.session;
      const signs = [-1, 1].map((side) => {
        const x = 48 + side * 4.75, yaw = -side * 0.045;
        sim.wasm.testbed_put(sim.ptr, slot, x, 9.6, 0, 0, yaw, 0, 0, 100 << 20);
        Object.assign(input, { yaw, pitch: 0 });
        for (let i = 0; i < 6; i++) mh.tick(1 / 60);
        const sign = renderer.panels.find(({ position: p }) => Math.abs(p.x - x) < 1 && p.z < 7 && p.z > 6);
        const p = sign.position, bottom = renderer.project(p.x, p.y - sign.geometry.parameters.height / 2, p.z);
        const card = document.querySelector('#ways .open:not([hidden]) .card');
        return { x: p.x, name: card?.querySelector('strong').textContent, gap: card?.getBoundingClientRect().top - bottom.y };
      });
      return { sockets: renderer.scenery.sockets.length, signs };
    });
  });
  await page.close();
  assert.deepEqual(banks.map((bank) => bank.sockets), [6, 8]);
  assert.deepEqual(banks[0].signs.map((s) => s.x), banks[1].signs.map((s) => s.x));
  for (const { signs } of banks) for (const { name, gap } of signs) {
    assert.equal(name, 'Lift sockets');
    assert.ok(gap > 0, 'the card clears the lettering');
  }
});

test('places are marked by their signs and open when you look at them, a tool marks its work, and the plan and the hive go without', async () => {
  const page = await ready('&seed=21');
  await page.click('[data-play=miner]');
  await page.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view);
  const shown = () => page.evaluate(() => [...document.querySelectorAll('#ways > div:not([hidden])')].map((e) => ({ text: e.textContent, tool: e.classList.contains('tool'), ...e.getBoundingClientRect().toJSON() })));
  await page.setViewportSize({ width: 640, height: 463 });
  // The pump lies behind rock straight down the corridor. Look up at its sign.
  await page.evaluate(() => { mh.input.yaw = Math.PI; });
  await page.waitForFunction(() => document.querySelector('#ways .broken'));
  assert.equal(await page.locator('#ways .open:not([hidden])').count(), 0, 'the corridor stays clear at eye level');
  await page.evaluate(() => { mh.input.pitch = 0.11; });
  await page.waitForFunction(() => /^Pump.*Excavation.*Broken.*Needs/.test(document.querySelector('#ways .open:not([hidden]) .card')?.textContent ?? ''));
  const card = await page.locator('#ways .open:not([hidden]) .card').boundingBox();
  assert.ok(card.x >= 0 && card.x + card.width <= 640);
  assert.ok(card.x >= 320 || card.x + card.width <= 320, 'the card clears the sight');
  assert.ok((await shown()).every((m) => !m.tool), 'bare hands light nothing up');
  await page.evaluate(() => { const { session, view } = mh.game; session.game.gear(view.snap.slot, 3); });
  await page.waitForFunction(() => document.querySelector('#ways .tool') && /^Drill the seam · \d+ m$/.test(document.querySelector('#tool-use').textContent));
  for (const m of await shown()) assert.ok(m.left > -30 && m.right < page.viewportSize().width + 30, `${m.text}: ${m.left} to ${m.right}`);
  // Every machine starts broken. Its mark carries the triangle, and standing at it says what to bring.
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#ways .broken .flag')].some((e) => e.checkVisibility())));
  await page.evaluate(() => {
    const { session, view } = mh.game, at = session.game.scenery().stations.find((st) => st.what === 2 && st.sector === 1);
    session.game.gear(view.snap.slot, 1);
    session.game.wasm.testbed_put(session.game.ptr, view.snap.slot, at.x + 1.35 * Math.sin(at.yaw), at.z + 1.35 * Math.cos(at.yaw), 0, 0, at.yaw, -0.2, 0, 100 << 20);
    [mh.input.yaw, mh.input.pitch] = [at.yaw, -0.2];
  });
  await page.waitForFunction(() => /^Processing\s*Richium\s*Broken\s*Needs\s*Wrench\s*Repair kit$/.test(document.querySelector('#prompt.on div')?.textContent ?? ''));
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#prompt .need')].map((e) => e.classList.contains('have'))), [true, false]);
  await page.keyboard.down('Tab');
  await page.waitForFunction(() => !document.querySelector('#ways > div:not([hidden])'));
  await page.keyboard.up('Tab');
  await page.waitForFunction(() => document.querySelector('#ways > div:not([hidden])'));
  await page.close();

  const hive = await ready('&seed=21');
  await hive.click('[data-play=mimic]');
  await hive.waitForFunction(() => mh.game.mode === 'solo' && mh.game.view?.actors.get(mh.game.view.snap.slot).mimic);
  await hive.waitForTimeout(500);
  assert.equal(await hive.evaluate(() => document.querySelectorAll('#ways > div:not([hidden])').length), 0);
  await hive.close();
});
