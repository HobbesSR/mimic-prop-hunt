// Screenshots of set scenes: node tools/shots.mjs [--seed=7] [--size=1024x576] [--wake=flares,light-board] [scene ...]
// A scene of a dormant rule wakes it: see docs/14.9-dormant.md.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launch } from './browser.mjs';
import { lastPull } from './last-pull.mjs';
import { JOB, KIT, LIFT, STATION, TOOL } from '../web/src/core.js';

const out = fileURLToPath(new URL('../.shots/', import.meta.url));
mkdirSync(out, { recursive: true });

/** Run the match forward without drawing, then settle for a few drawn frames. */
const skip = (page, seconds) => page.evaluate((s) => {
  const { game, input } = mh;
  for (let i = 0; i < s * 60 && !game.session.now.outcome; i++) game.session.step(input.sample());
  game.session.events.length = 0;
}, seconds);
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const free = (page, at) => page.evaluate((at) => { mh.game.shot = at; mh.show(null); document.querySelector('#hud').hidden = true; }, at);

/** Step a bot match to the first truthy result. The test runs in the page. */
const until = (page, test, seconds = 460) => page.evaluate(([src, s]) => {
  const { game, input } = mh, test = eval(src);
  for (let i = 0; i < s * 60; i++) {
    const match = test(game.session.now);
    if (match) return match;
    if (game.session.now.outcome) { mh.attract(1 + Math.floor(i / 60)); }
    game.session.events.length = 0;
    game.session.step(input.sample());
  }
  throw new Error('that never happened');
}, [test.toString(), seconds]);
/** See through one actor's eyes, bot or not, with the HUD they would have. */
const ride = (page, pick) => page.evaluate((src) => {
  const { game, hud, input } = mh, s = game.session;
  const a = s.now.actors.find(eval(src));
  s.slot = a.slot; s.seen = 0; s.now = s.before;
  s.step(input.sample()); s.events.length = 0;
  game.mode = 'solo'; game.shot = null; mh.show(null); hud.start(s.game.scenery());
  const turn = () => { const me = s.now.actors.find((o) => o.slot === s.slot); if (me) { input.yaw = me.yaw; input.pitch = me.pitch; } requestAnimationFrame(turn); };
  turn();
}, pick.toString());
/** Stand off from an actor or effect and look at it. */
const stare = (page, pick, { list = 'actors', dist = 3, angle = 0.7, y = 1.5, pitch = -0.15, lamp = false } = {}) => page.evaluate(([src, o]) => {
  const { game } = mh, a = game.session.now[o.list].find(eval(src)), g = game.session.game;
  let best = null;
  for (let k = 0; k < 12; k++) {
    const t = (a.yaw ?? 0) + o.angle + k * 0.52, [x, z] = [a.x + Math.sin(t) * o.dist, a.z + Math.cos(t) * o.dist], open = g.reach(a.x, a.z, x, z);
    if (!best || open > best.open + 0.02) best = { open, x, z };
  }
  const [x, z] = [a.x + (best.x - a.x) * best.open * 0.92, a.z + (best.z - a.z) * best.open * 0.92];
  game.shot = { x, y: o.y, z, yaw: Math.atan2(x - a.x, z - a.z), pitch: o.pitch, fov: 62, lamp: o.lamp };
  mh.show(null); document.querySelector('#hud').hidden = true;
}, [pick.toString(), { list, dist, angle, y, pitch, lamp }]);

const room = (x, z, yaw, more = {}) => async (page) => { await skip(page, 1); await free(page, { x, y: 1.7, z, yaw, pitch: -0.08, fov: 74, ...more }); await settle(page); };
/** The same scene with a region's lamps on, whatever cells the match has given it. */
const lit = (sector, scene) => async (page) => {
  await skip(page, 1);
  await page.evaluate((sector) => {
    const s = mh.game.session, read = s.frame.bind(s);
    s.frame = (dt, input) => { const view = read(dt, input); view.snap.power[sector] = view.snap.ambient; return view; };
  }, sector);
  await scene(page);
};
/** Just inside a region, looking on from the trunk. Every seed puts them somewhere else. */
const inside = async (page, region, more = {}) => {
  const entrance = await page.evaluate(({ region, machine }) => {
    const { mouths, stations } = mh.renderer.scenery;
    const { x, z } = mouths[region];
    // Two open doorways can face one another across the trunk.
    const fixture = stations.find(s => s.what === machine && s.sector === region);
    const side = Math.sign(fixture.x - x);
    return { x: x + side * 6, z, yaw: side * -Math.PI / 2, lamp: !mh.game.session.now.power[region] };
  }, { region, machine: STATION.machine });
  await free(page, { ...entrance, y: 1.7, pitch: -0.08, fov: 74, ...more });
};
const region = (s) => async (page) => { await skip(page, 1); await inside(page, s); await settle(page); };

const lineup = (poses) => async (page) => {
  await page.evaluate((poses) => {
    const { game } = mh;
    const read = game.session.frame.bind(game.session);
    game.session.frame = (dt, input) => {
      const view = read(dt, input);
      const actors = new Map();
      poses.forEach((pose, slot) => {
        const a = view.actors.get(slot);
        actors.set(slot, { ...a, x: 46.35 + slot * 1.1, z: 14.4, pitch: 0, vx: 0, vz: 0, lamp: false, job: 0, ...pose });
      });
      return { ...view, actors };
    };
  }, poses);
  await free(page, { x: 48, y: 1.35, z: 17.6, yaw: 0, pitch: -0.13, fov: 44 });
  await settle(page);
};

const mimicLineup = (kinds, native = false, target = null) => async (page) => {
  await page.evaluate(({ kinds, native, target, job }) => {
    const { game } = mh;
    const read = game.session.frame.bind(game.session);
    game.session.frame = (dt, input) => {
      const view = read(dt, input);
      const actors = new Map();
      actors.set(view.snap.slot, { ...view.actors.get(view.snap.slot), alive: false });
      kinds.forEach((kind, slot) => {
        const a = view.actors.get(slot);
        const body = target === null ? (slot % 2 ? 0.6 : 0) : 0.64;
        const morph = target === null ? null : { kind: target, tint: 2, used: false };
        actors.set(slot + 100, { ...a, slot: slot + 100, x: 48 + (slot - (kinds.length - 1) / 2) * 2.5,
          z: 12.9, yaw: body, body, pitch: 0, vx: 0, vz: 0,
          alive: true, escaped: false, mimic: true, set: 0, kind, native, name: slot, strain: slot,
          job: morph ? job : 0, jobT: morph ? 0.13 + slot * 0.35 : 0, morph,
          lamp: false, held: 0, grip: 0, used: false, seared: false, exposure: 0, repelled: false });
      });
      return { ...view, actors };
    };
  }, { kinds, native, target, job: JOB.morph });
  await free(page, { x: 48, y: 1.5, z: 17.5, yaw: 0, pitch: -0.08, fov: 70, lamp: true });
  await settle(page, 700);
};

// Equal-strength footsteps along the trunk. Freeze the fronts
// at shoulder height so all three walkers see the same part of the wave.
const echoRange = (pulse) => (page) => page.evaluate((pulse) => {
  const { game, input, renderer } = mh;
  mh.solo('mimic', 33);
  mh.show(null);
  game.paused = true;
  document.querySelector('#hud').hidden = true;
  const view = game.session.frame(1 / 60, input);
  const me = view.actors.get(view.snap.slot);
  Object.assign(me, { x: 48, z: 24, kind: 0, native: false, set: 1, vx: 0, vz: 0 });
  Object.assign(view.snap.me, { set: 1, prey: -1, ringing: 0 });
  const walker = view.actors.get(0);
  view.actors = new Map([[me.slot, me]]);
  const positions = [[49.15, 28], [48, 33], [46.45, 39]];
  positions.forEach(([x, z], i) => {
    const slot = 100 + i;
    view.actors.set(slot, { ...walker, slot, x, z, yaw: 0, vx: 0, vz: -2.6, lamp: false });
  });
  view.events = [];
  const draw = () => renderer.draw(1 / 60, view, { yaw: Math.PI, pitch: -0.045 });
  for (let i = 0; i < 35; i++) draw();
  renderer.pings.length = 0;
  if (pulse) renderer.react({ what: 'sonar', a: me.slot, b: 33, x: me.x, z: me.z }, view);
  for (let i = 0; i < 35; i++) draw();
  for (const [x, z] of positions) renderer.ping(x, z, { range: 7, color: [0.22, 0.75, 1], strength: 0.8 });
  for (let i = 0; i < 9; i++) draw();
}, pulse);

// Freeze after the arms close, before a rescuer can break the hold during capture.
const grapple = async page => {
  const shot = await until(page, snap => {
    const hunter = snap.actors.find(a => a.grip === 2 && a.gripT >= 0.03);
    if (!hunter) return;
    const { game, input, renderer } = mh;
    const miner = snap.actors.find(a => a.slot === hunter.partner);
    const view = game.session.frame(0, input);
    view.events = [];
    game.session.frame = () => view;
    return renderer.chase.witness(snap, hunter, miner, true)(0);
  });
  await free(page, { ...shot, fov: 66 });
  await settle(page, 500);
};

// Freeze a real approach from the rescuer's shoulder before the spray lands.
const rescue = page => page.evaluate(() => {
  const { game, input, renderer } = mh;
  mh.solo('spectate', 7);
  const s = game.session;
  while (!s.now.outcome) {
    s.events.length = 0;
    s.step(input.sample());
    const victim = s.now.actors.find(a => !a.mimic && a.held === 2);
    if (!victim) continue;
    const helper = s.now.actors.find(a => {
      if (a.mimic || !a.alive || a.held || a.escaped) return false;
      const x = a.x - victim.x, z = a.z - victim.z;
      return Math.hypot(x, z) < 5 && Math.cos(Math.atan2(x, z) - a.yaw) > 0.95 &&
        s.game.reach(a.x, a.z, victim.x, victim.z) > 0.95;
    });
    if (!helper) continue;
    s.slot = helper.slot;
    s.step(input.sample());
    s.events.length = 0;
    input.yaw = helper.yaw;
    input.pitch = helper.pitch;
    const view = s.frame(0, input);
    for (let i = 0; i < 14; i++) renderer.draw(1 / 60, view, input);
    mh.tick(0);
    game.paused = true;
    return;
  }
  throw new Error('No teammate approached a grapple');
});

// Freeze a genuine footfall while the hunter is still set. A fixed wait can
// run past the footstep and show the ensuing lunge instead.
const listening = (phantom) => (page) => page.evaluate((phantom) => {
  for (let seed = 7; seed < 17; seed++) {
    mh.solo('spectate', seed);
    const { game, input } = mh, s = game.session;
    s.slot = 6;
    while (!s.now.outcome) {
      s.events.length = 0;
      s.step(input.sample());
      if (s.now.me.set < 1 || (phantom && s.now.me.ringing < 1.5)) continue;
      const e = s.events.find((e) => e.what === (phantom ? 'mirage' : 'footstep'));
      if (!e) continue;
      const me = s.now.actors.find((a) => a.slot === s.slot);
      const x = phantom ? (e.x + e.a) / 2 : e.x;
      const z = phantom ? (e.z + e.b) / 2 : e.z;
      const gap = Math.hypot(me.x - x, me.z - z);
      if (gap < 3 || gap > 7 || s.game.reach(me.x, me.z, x, z) < 1) continue;
      input.yaw = Math.atan2(me.x - x, me.z - z);
      input.pitch = -0.11;
      // Skipping straight here bypassed the fade to black when it settled.
      const actors = new Map(s.now.actors.map((a) => [a.slot, a]));
      for (let i = 0; i < 8; i++) mh.renderer.draw(0.1, { snap: s.now, actors, events: [] }, input);
      const frames = phantom ? 19 + 7 * (e.seq % 3) : 10;
      for (let i = 0; i < frames; i++) mh.tick(1 / 60);
      if (s.now.me.set < 1 || (phantom && !game.view.echoes?.some((f) => f.steps === 1))) continue;
      game.paused = true;
      return;
    }
  }
  throw new Error('No footfall in the sample');
}, phantom);

/** Look at the fixture of a kind in a region, or anywhere for -1, after doing something to it and letting `seconds` pass. */
const fixture = (what, sector, { act = '', seconds = 0.5, dist = 3.2, side = 0.5, y = 1.55, pitch = -0.1, fov = 62, lamp = false } = {}) => async (page) => {
  await page.evaluate(({ what, sector, act, seconds, dist, side, y, pitch, fov, lamp }) => {
    mh.solo('miner', 7);
    const { game, input } = mh, s = game.session, stations = s.game.scenery().stations;
    const i = stations.findIndex((t) => t.what === what && (sector < 0 || t.sector === sector)), at = stations[i];
    if (act) s.game[act](act === 'collar' ? sector : i);
    for (let k = 0; k < seconds * 60; k++) s.step(input.sample());
    s.events.length = 0;
    const t = at.yaw + side, x = at.x + Math.sin(t) * dist, z = at.z + Math.cos(t) * dist;
    game.shot = { x, y, z, yaw: t, pitch, fov, lamp };
    mh.show(null); document.querySelector('#hud').hidden = true;
  }, { what, sector, act, seconds, dist, side, y, pitch, fov, lamp });
  await settle(page, 900);
};
/** Your own view in front of a fixture, with a tool on and perhaps a load in your arms. */
const equipped = (what, sector, kit, load = {}, act = '', buttons = 0) => async (page) => {
  await page.evaluate(({ what, sector, kit, load, act, buttons }) => {
    mh.solo('miner');
    const { game, input } = mh, s = game.session, stations = s.game.scenery().stations;
    const i = stations.findIndex((t) => t.what === what && (sector < 0 || t.sector === sector)), at = stations[i];
    if (act) s.game[act](i);
    s.game.gear(s.slot, kit, load);
    s.game.wasm.testbed_put(s.game.ptr, s.slot, at.x + 1.35 * Math.sin(at.yaw), at.z + 1.35 * Math.cos(at.yaw), 0, 0, at.yaw, -0.2, 0, 100 << 20);
    input.yaw = at.yaw; input.pitch = -0.2;
    const sample = input.sample.bind(input);
    if (buttons) input.sample = () => ({ ...sample(), buttons });
    for (let k = 0; k < 10; k++) s.step(input.sample());
  }, { what, sector, kit, load, act, buttons });
  await settle(page, 1300);
};

const SCENES = {
  toolwall: fixture(STATION.crimper, 0, { dist: 4.3, side: -0.1, fov: 70 }),
  kitbench: fixture(STATION.kitBench, -1, { dist: 1.9, side: -0.35 }),
  pump: fixture(STATION.machine, 5, { dist: 3, side: 0.45 }),
  lightboard: lit(5, fixture(STATION.strings, 5, { dist: 2.6, side: 0.4 })),
  cut: fixture(STATION.strings, 5, { act: 'break', seconds: 1.5, dist: 2.6, side: 0.4, lamp: true }),
  broken: fixture(STATION.machine, 1, { act: 'break', seconds: 1.5 }),
  burst: fixture(STATION.valve, 1, { act: 'break', seconds: 7, dist: 5.5, side: 0.4 }),
  leak: fixture(STATION.valve, 5, { act: 'break', seconds: 7, dist: 5.5, side: 0.4, lamp: true }),
  collar: fixture(STATION.valve, 1, { act: 'collar', dist: 2.2 }),
  maker: equipped(STATION.machine, 3, KIT.wrench),
  kit: equipped(STATION.machine, 1, KIT.wrench, { parts: true }, 'break'),
  mend: equipped(STATION.machine, 1, KIT.wrench, { parts: true }, 'break', 4),
  armful: equipped(STATION.machine, 2, KIT.none, { ore: 4 }),
  heap: async (page) => {
    await page.evaluate(() => {
      mh.solo('miner', 7);
      const { game } = mh, s = game.session, x = 48, z = 15;
      s.game.gear(s.slot, 0, { ore: 4 });
      s.game.wasm.testbed_put(s.game.ptr, s.slot, x, z, 0, 0, Math.PI, -0.1, 0, 100 << 20);
      s.game.heap(x + 1.1, z + 0.5, 3);
      s.step({ ...mh.input.sample(), yaw: Math.PI, pitch: -0.1 }); s.events.length = 0;
      game.shot = { x: x + 1.6, y: 1.35, z: z + 2.6, yaw: 0.45, pitch: -0.2, fov: 60 };
      mh.show(null); document.querySelector('#hud').hidden = true;
    });
    await settle(page, 700);
  },
  crimp: equipped(STATION.kitBench, -1, KIT.crimper, {}, '', 4),
  range: echoRange(false),
  sweep: echoRange(true),
  menu: async (page) => { await settle(page, 2500); },
  start: async (page) => { await page.evaluate(() => mh.solo('miner')); await settle(page, 1200); },
  crew: lineup([{ yaw: Math.PI, lamp: true }, { yaw: 2.55, cells: 1 }, { yaw: -0.4 }, { yaw: 1.92, crouch: true, job: JOB.scan }]),
  gear: lineup([
    { yaw: 3.62, job: JOB.search, tool: TOOL.hands },
    { yaw: 4.26, job: JOB.mine, jobT: 0.15, tool: TOOL.pick },
    { yaw: 3.27, tool: TOOL.pick },
    { yaw: 2.85, tool: TOOL.spray },
  ]),
  native: mimicLineup([0, 0, 0], true),
  molt: mimicLineup([4, 4, 4], false, 2),
  shells1: mimicLineup([0, 1, 2]),
  shells2: mimicLineup([3, 4, 5]),
  shells3: mimicLineup([6, 7, 8]),
  shells4: mimicLineup([9, 10, 11]),
  shells5: mimicLineup([12, 13]),
  shaft: room(LIFT.x, LIFT.z + 10, 0),
  trunk: room(48.6, 23, Math.PI),
  processing: region(1),
  refinery: region(2),
  maintenance: region(3),
  quarters: region(4),
  excavation: room(48, 59.5, 3.4),
  strings: lit(5, room(48, 59.5, 3.4)),
  above: async (page) => { await skip(page, 1); await free(page, { x: 48, y: 62, z: 40.1, yaw: Math.PI, pitch: -Math.PI / 2, fov: 70 }); await settle(page); },
  grapple,
  rescue,
  ...lastPull,
  held: async (page) => { await until(page, (s) => s.actors.some((a) => !a.mimic && a.held === 2)); await ride(page, (a) => a.held === 2); await settle(page, 900); },
  snared: async (page) => { await until(page, (s) => s.actors.some((a) => !a.mimic && a.held === 1)); await ride(page, (a) => a.held === 1); await settle(page, 300); },
  seared: async (page) => {
    await until(page, (s) => s.actors.some((a) => a.mimic && a.seared && !a.repelled));
    await ride(page, (a) => a.mimic && a.seared && !a.repelled);
    await settle(page, 350);
  },
  night: async (page) => {
    await until(page, (s) => s.time > 20 && s.actors.some((a) => a.mimic && a.alive && a.exposure < 0.08 && !a.set && !a.repelled && !a.grip && Math.hypot(a.vx, a.vz) > 2));
    await ride(page, (a) => a.mimic && a.alive && a.exposure < 0.08 && !a.set && !a.repelled && !a.grip);
    await settle(page, 1200);
  },
  sprayed: async (page) => {
    await until(page, (s) => s.actors.some((a) => a.mimic && a.reeling));
    await ride(page, (a) => a.mimic && a.reeling);
    await settle(page, 650);
  },
  mirage: listening(true),
  mist: async (page) => {
    await page.evaluate(() => mh.solo('spectate', 7));
    await until(page, (s) => s.mists.some((m) => m.age > 0.25 && m.age < 0.4));
    await stare(page, (m) => m.age > 0.25, { list: 'mists', dist: 4.8, y: 1.8, pitch: -0.31, lamp: true });
    await settle(page, 400);
  },
  echo: listening(false),
  wait: async (page) => {
    await until(page, (s) => s.lift === 1 && s.liftT < 20 && s.actors.some((a) => !a.mimic && a.alive && !a.held));
    await ride(page, (a) => !a.mimic && a.alive && !a.held);
    await settle(page, 700);
  },
  dark: async (page) => { await until(page, (s) => s.act === 2 && s.actors.some((a) => !a.mimic && a.alive && a.lamp && a.sprint), 900); await ride(page, (a) => !a.mimic && a.alive && a.sprint); await settle(page, 700); },
  flare: async (page) => { await until(page, (s) => s.flares.length > 0 && s.flares[0].left > 10 && s.flares[0].left < 22); await ride(page, (a) => !a.mimic && a.alive); await page.evaluate(() => { const f = mh.game.session.now.flares[0]; mh.game.shot = { x: f.x + 3.5, y: 1.6, z: f.z + 2, yaw: Math.atan2(3.5, 2), pitch: -0.25 }; }); await settle(page, 700); },
  lit: async (page) => {
    await page.evaluate(() => mh.solo('spectate', 7));
    await until(page, (s) => s.power[1] < 0.12 && s.act >= 1);
    await inside(page, 1, { lamp: true });
    await settle(page);
  },
  latch: async (page) => { await until(page, (s) => s.actors.some((a) => a.job === 1)); await ride(page, (a) => a.job === 1); await settle(page, 600); },
  seam: async (page) => { await until(page, (s) => s.actors.some((a) => a.job === 2)); await ride(page, (a) => a.job === 2); await settle(page, 800); },
  scan: async (page) => { await until(page, (s) => s.actors.some((a) => !a.mimic && a.job === 4 && a.jobT > 0.2)); await ride(page, (a) => !a.mimic && a.job === 4); await settle(page, 120); },
  carry: async (page) => { await until(page, (s) => s.actors.some((a) => !a.mimic && a.alive && a.core)); await ride(page, (a) => a.core); await settle(page, 700); },
  lobby: async (page) => { await page.click('[data-host]'); await settle(page, 1200); },
  props: async (page) => { await skip(page, 2); await page.evaluate(() => {
    const { props } = mh.game.session.game.scenery(), used = mh.game.session.now.used;
    const p = props.map((q, i) => ({ ...q, i })).filter((q) => used[q.i] && q.kind === 0 && props.some((o, j) => o.kind === 0 && !used[j] && Math.hypot(o.x - q.x, o.z - q.z) < 3))[0] ?? props.find((q, i) => used[i]);
    const [x, z] = [p.x + Math.sin(p.yaw + 0.4) * 2.8, p.z + Math.cos(p.yaw + 0.4) * 2.8];
    mh.game.shot = { x, y: 1.6, z, yaw: Math.atan2(x - p.x, z - p.z), pitch: -0.35, lamp: true }; mh.show(null); }); await settle(page); },
  opened: async (page) => { await skip(page, 1); await page.evaluate(() => {
    // One of each container, opened and closed, side by side by the lift.
    const { game } = mh, s = game.session;
    const make = (kind, i, used) => ({
      handle: 1100 + i, kind, tint: (i % 6) % 4, used, yaw: 0, tag: 0,
      x: 43.75 + (i % 6) * 1.7, z: used ? 14.95 : 12.95,
    });
    const read = s.frame.bind(s), row = [0, 3, 2, 11, 4, 12].flatMap((k, i) => [[k, i, true], [k, i + 6, false]]);
    const disguised = row.map(([k, i, u]) => make(k, i, u));
    // The crew can open a real box underneath this lineup.
    for (const mesh of mh.renderer.props) mesh.userData.real = 0;
    s.frame = (dt, input) => {
      const view = read(dt, input);
      const actors = new Map([[view.snap.slot, { ...view.actors.get(view.snap.slot), alive: false }]]);
      return { ...view, actors, snap: { ...view.snap, disguised } };
    };
    game.shot = { x: 48, y: 3.65, z: 17.22, yaw: 0, pitch: -0.765, fov: 90 };
    mh.show(null);
  }); await settle(page); },
  map: async (page) => {
    await page.evaluate(() => mh.solo('miner'));
    await settle(page);
    await page.keyboard.down('Tab');
    await page.waitForSelector('#map.on');
    await settle(page);
  },
  dead: async (page) => { await page.evaluate(() => {
    const south = { buttons: 0, mx: 0, mz: 1, yaw: Math.PI, pitch: 0 };
    for (let seed = 1; seed < 40; seed++) {
      mh.settings.crew = 6; mh.solo('miner', seed);
      const s = mh.game.session;
      while (!s.now.outcome && s.now.actors[0].alive) s.step(south);
      s.events.length = 0;
      if (!s.now.outcome) return;
    }
  }); await settle(page, 3500); },
  over: async (page) => { await page.evaluate(() => mh.solo('miner')); await page.evaluate(() => { const s = mh.game.session; while (!s.now.outcome) s.step(mh.input.sample()); s.events.length = 0; }); await settle(page, 4500); },
  eating: async (page) => { await until(page, (s) => s.actors.some((a) => !a.mimic && a.held === 2)); await page.evaluate(() => { const s = mh.game.session; s.slot = s.now.actors.find((a) => a.held === 2).partner; s.step(mh.input.sample()); }); await ride(page, (a) => a.slot === mh.game.session.slot); await settle(page, 400); },
  tagged: async (page) => { await until(page, (s) => s.actors.some((a) => a.mimic && a.tag > 5) || s.disguised.some((d) => d.tag > 5)); await stare(page, (a) => !a.mimic && a.alive, { dist: 3 }); await page.evaluate(() => { const s = mh.game.session.now, t = s.actors.find((a) => a.mimic && a.tag > 5) ?? s.disguised.find((d) => d.tag > 5); const f = mh.game.shot; const d = Math.hypot(t.x - f.x, t.z - f.z); f.yaw = Math.atan2(f.x - t.x, f.z - t.z); }); await settle(page, 300); },
  how: async (page) => { await page.evaluate(() => mh.show('how')); await settle(page); },
  settings: async (page) => { await page.evaluate(() => mh.show('settings')); await settle(page); },
  mimic: async (page) => { await page.evaluate(() => mh.solo('mimic')); await settle(page, 1500); },
};

const { values, positionals } = parseArgs({
  options: { seed: { type: 'string', multiple: true }, wake: { type: 'string' }, size: { type: 'string', default: '1600x900' } },
  allowPositionals: true,
});
if (values.seed?.length > 1) throw new Error('Specify only one seed per run');
const seed = values.seed?.[0] ?? '7';
if (!/^\d+$/.test(seed) || Number(seed) > 0xffffffff) throw new Error('Expected --seed= followed by a 32-bit unsigned integer');
const names = positionals.length ? [...new Set(positionals)] : Object.keys(SCENES);
if (!/^\d+x\d+$/.test(values.size)) throw new Error('Expected --size= followed by a width and height, as in 1024x576');
const [width, height] = values.size.split('x').map(Number);
const { open, problems, close } = await launch({ width, height });
async function capture(name) {
  if (!Object.hasOwn(SCENES, name)) throw new Error('Unknown scene');
  const wake = values.wake ?? { lightboard: 'light-board', cut: 'light-board', flare: 'flares', broadcast: 'case-calls', lure: 'case-calls' }[name];
  const page = await open(`&seed=${seed}${wake ? `&wake=${wake}` : ''}`);
  try {
    await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
    await SCENES[name](page);
    await page.screenshot({ path: `${out}${name}.png` });
    console.log(`${name}.png`);
  } finally {
    await page.close();
  }
}
try {
  // Every page owns a full mine and a WebGL context. Reuse each slot
  // as soon as its page closes, even during a long search for an encounter.
  const queue = names.values();
  const worker = async () => {
    for (const name of queue) {
      try {
        await capture(name);
      } catch (e) {
        console.error(`${name} failed: ${e.message.split('\n')[0]}`);
        process.exitCode = 1;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, names.length) }, worker));
} finally {
  await close();
}
for (const p of new Set(problems)) console.log(p.slice(0, 1800));
if (problems.some(p => p.startsWith('uncaught:') || p.startsWith('error:'))) process.exitCode = 1;
