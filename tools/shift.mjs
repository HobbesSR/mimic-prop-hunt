// A single shift under real inputs. Every seat belongs to the rehearsal so
// different bot tactics cannot change which tool is still on the wall.
import { BTN, JOB, KIT, TICK } from '../web/src/core.js';

function play({ tick, camera, buttons, dt }) {
  Object.assign(mh.settings, { crew: 4, hive: 3, ride: false });
  mh.solo('spectate', 38);
  const { game } = mh, session = game.session;
  for (const team of [0, 0, 0, 0, 1, 1, 1]) session.game.join(team);
  if (camera) {
    game.shot = { lamp: true, ...camera };
    document.querySelector('#hud').hidden = true;
  }

  const trunk = [[48.5, 24], [47.5, 31.7], [37.5, 32.15]];
  const west = [[35.4, 35.9], [32.4, 35.8], [31, 33.6], [29.7, 28]];
  const toCell = [...west, [29.2, 22.7]];
  const toSeam = [...trunk, [35.9, 35.9], [32.3, 35.8], [31, 34], [29.8, 28],
    [29.4, 21.2], [29.5, 18], [31.4, 15.6]];
  const fromWall = [[53, 14], ...toSeam];
  const clear = [[29.6, 18.5], [29.6, 17]];
  const desk = [...trunk, [36.4, 28.3]];
  const cells = [[36.5, 31], [36.5, 35.7], ...toCell];
  const wrench = [[56.1, 12.1]], bench = [[56.1, 15.34]], drill = [[56, 14.26]];
  const fix = [[53, 14], ...trunk, [36.9, 35.6]];
  const cut = [[14.4, 29.2], [16, 28], [17.6, 28], [20.4, 30.8], [30, 32.4], [32.4, 35.1], [34.8, 35.9]];
  const flee = [[32.4, 35.7], [30, 32]];
  const machine = [35.86, 36.91, 1.15], seam = [30.78, 14.44, 1], cell = [30.2, 22.12, 0.73];

  const actor = id => session.now.actors.find(a => a.slot === id);
  function walk(id, path, [x, z, y], start = Infinity, duration = 2) {
    const a = actor(id);
    if (!a) return;
    while (path.length && Math.hypot(a.x - path[0][0], a.z - path[0][1]) < 0.34) path.shift();
    const [tx, tz] = path[0] ?? [x, z], t = session.now.tick;
    const using = t >= start && t < start + duration;
    const input = {
      seq: t + 1, yaw: Math.atan2(a.x - tx, a.z - tz),
      pitch: path.length ? 0 : Math.atan2(y - 1.62, Math.hypot(a.x - tx, a.z - tz)),
      buttons: using ? buttons.use : 0, mx: 0, mz: path.length ? 1 : 0,
    };
    const w = session.now.slot === id && session.now.me.work;
    if (using && w) {
      const next = w.track[w.stop + 1];
      const steer = d => Math.abs(d) > 0.01 ? Math.sign(d) : 0;
      input.mx = steer(next.x - w.x);
      input.mz = steer(next.z - w.z);
      input.buttons |= buttons.hand;
    }
    session.game.input(id, input);
  }

  // Only the current worker sees the next pin on their tool.
  function seat(t) {
    if (t < 300) return 3;
    if (t < 1160) return 5;
    if (t < 1400) return 1;
    if (t < 1670) return 5;
    if (t < 1820) return 3;
    if (t < 2000) return 0;
    if (t < 2370) return 2;
    if (t < 2990) return 0;
    return 2;
  }
  const aim = () => {
    const a = actor(session.slot);
    mh.input.yaw = a.yaw;
    mh.input.pitch = a.pitch;
  };
  const events = [];
  for (let t = 0; t < tick; t++) {
    session.slot = seat(t);
    // A desk supplies a damaged drill. Both miners then go for the same cell.
    if (t < 2100) walk(0, desk, [35, 28.1, 0.65], 1840, 100);
    else walk(0, cells, cell, 2690, 97);
    if (t < 1400) walk(1, toSeam, seam, 1310, 88);
    else walk(1, clear, seam);
    if (t >= 300) {
      if (t < 2310) walk(2, bench, [57.64, 15.34, 1.3], 2060, 210);
      else if (t < 2380) walk(2, drill, [57.64, 14.26, 1.35], 2360);
      else walk(2, fromWall, seam, 3650, 140);
    }
    if (t < 320) walk(3, wrench, [57.64, 12.1, 1.3], 170);
    else if (t < 2100) walk(3, fix, machine, 1710, 88);
    else walk(3, toCell, cell, 2696, 90);
    if (t < 1620) walk(5, cut, machine, 1510, 105);
    else if (t < 1850) walk(5, flee, machine);

    // Render the approach and let contact, shoulder and transfer poses settle.
    if (t < tick - 90) {
      session.step();
      session.events.length = 0;
    } else {
      aim();
      mh.tick(dt);
    }
    for (const { what, a, b } of session.now.events) events.push({ what, a, b, tick: t + 1 });
  }
  aim();
  session.before = session.now;
  mh.tick(0);
  game.paused = true;
  const { me, shop, fault, actors, calls } = session.now;
  return { tick: session.now.tick, me, shop, fault, actors, calls, events };
}

function scene(tick, check, camera) {
  return async page => {
    const frame = await page.evaluate(play, { tick, camera, buttons: BTN, dt: TICK });
    if (frame.tick !== tick || !check(frame)) throw new Error(`The workshop shift changed at tick ${tick}`);
  };
}

const event = (what, tick) => f => f.events.some(e => e.what === what && e.tick === tick);
const atSeam = { x: 33.15, y: 1.30, z: 14.35, yaw: 1.9, pitch: -0.08, fov: 46 };
export const shift = {
  wall: scene(162, f => f.me.offer === JOB.equip && f.shop.rack[0] > 0,
    { x: 54.0, y: 1.42, z: 14.96, yaw: -1.265, pitch: -0.09, fov: 44 }),
  strike: scene(1344, event('pick', 1343), atSeam),
  short: scene(1592, f => f.me.job === JOB.sabotage),
  fault: scene(1700, f => f.fault === 3 && f.me.offer === JOB.repair),
  repair: scene(1743, f => f.me.work?.job === JOB.repair,
    { x: 35.62, y: 1.33, z: 33.75, yaw: -2.8, pitch: -0.11, fov: 44 }),
  salvage: scene(1837, f => f.me.offer === JOB.search && f.me.focusId === 102 && f.calls.length),
  splice: scene(2140, f => f.me.work?.job === JOB.rebuild && f.shop.bench === KIT.drill),
  ready: scene(2353, f => f.shop.rack[2] && f.me.offer === JOB.equip),
  cradle: scene(2746, f => f.actors.filter(a => a.job === JOB.search && Math.hypot(a.x - 29.2, a.z - 22.8) < 0.1).length === 2,
    { x: 30.57, y: 1.39, z: 19.99, yaw: 2.816, pitch: -0.153, fov: 40 }),
  pickup: scene(2767, f => f.me.core && event('coreTaken', 2750)(f),
    { x: 29.42, y: 1.06, z: 20.23, yaw: -2.99, pitch: 0.02, fov: 46 }),
  drill: scene(3720, f => f.actors[2].kit === KIT.drill && event('pick', 3719)(f), atSeam),
};
