// Rehearse the bluff with human inputs on every seat. Changes to bot
// priorities shouldn't move the players or change which lid they reach.
import { BTN, DISGUISED, HELD, TICK } from '../web/src/core.js';

function play({ slot, tick, buttons, disguised, dt }) {
  Object.assign(mh.settings, { crew: 4, hive: 3, ride: false });
  mh.solo('spectate', 57);
  const { game } = mh, session = game.session;
  const miner = 3, hunter = 6, rescuer = 0;
  const toolbox = disguised + hunter;
  for (const team of [0, 0, 0, 0, 1, 1, 1]) session.game.join(team);
  session.slot = slot;

  const approach = [[46, 28.8], [41.2, 32.4], [38.25, 34.05]];
  const cover = [[46.3, 29], [41.6, 32.2], [40, 34.45]];
  const actor = (id) => session.now.actors.find(a => a.slot === id);
  const walk = (id, path, pitch) => {
    const a = actor(id);
    while (path.length && Math.hypot(a.x - path[0][0], a.z - path[0][1]) < 0.32) path.shift();
    const [x, z] = path[0] ?? [37.96, 35.61];
    return { yaw: Math.atan2(a.x - x, a.z - z), pitch: path.length ? 0 : pitch, mz: path.length ? 1 : 0 };
  };
  const aim = () => {
    mh.input.yaw = actor(slot).yaw;
    mh.input.pitch = actor(slot).pitch;
  };

  // Scan and check the result, then pull each straight section of the bolt.
  const pull = buttons.use | buttons.hand;
  const moves = [
    [620, buttons.alt], [685, 0], [704, buttons.use],
    [705, pull, 0.73, 0], [715, pull, 0, -0.73], [722, pull, 0.73, 0],
    [737, pull, 0, -0.73], [744, pull, 0.73, 0], [754, 0],
  ];
  let marked = false, ambushed = false, savedAt = -Infinity;
  for (let t = 0; t < tick; t++) {
    const steer = (id, controls) => session.game.input(id, {
      seq: t + 1, buttons: 0, mx: 0, mz: 0, ...controls,
    });
    // Copy the toolbox, face the other way before folding, then broadcast.
    steer(hunter, {
      yaw: t < 65 ? -1.587 : 0.064, pitch: -0.15,
      buttons: t === 6 || t === 195 ? buttons.use : t === 115 ? buttons.set : 0,
      mx: t >= 621 && t < 645 ? 1 : 0,
    });
    const reach = walk(miner, approach, -0.70);
    if (t >= 620) {
      const [, action, mx = 0, mz = 0] = moves.findLast(([from]) => from <= t);
      Object.assign(reach, { buttons: action, mx, mz });
    }
    // The region is dark. Each lights up the lid on the way in.
    if (t === 480) reach.buttons = buttons.lamp;
    steer(miner, reach);
    if (t >= 170) {
      const rescue = walk(rescuer, cover, -0.31);
      if (t >= 902) rescue.buttons = buttons.fire;
      if (t === 480) rescue.buttons = buttons.lamp;
      // A flare for the rescue, once the bolt has caught.
      if (t === 800) rescue.buttons = buttons.flare;
      steer(rescuer, rescue);
    }
    if (t < Math.min(520, tick - 90)) {
      session.step();
      session.events.length = 0;
      continue;
    }
    aim();
    mh.tick(dt);
    marked ||= session.now.cleared.some(p => p.handle === toolbox);
    for (const event of session.now.events) {
      if (event.a !== miner) continue;
      if (event.what === 'grapple' && event.b === 100 + hunter) ambushed = marked;
      if (event.what === 'freed' && event.b === rescuer && ambushed) savedAt = session.now.tick;
    }
  }
  aim();
  session.before = session.now;
  mh.tick(0);
  game.paused = true;
  const { me, actors, calls } = session.now;
  return {
    tick: session.now.tick,
    steady: me.scanned && Math.abs(me.needle) < 1,
    hidden: !actors.some(a => a.slot === hunter),
    calling: me.calling,
    lured: me.focusId === toolbox && calls.some(c => Math.hypot(c.x - 37.96, c.z - 35.61) < 0.1),
    clear: marked && mh.hud.trace.result === 'clear',
    bolt: marked && me.work?.id === toolbox && me.work.stop === me.work.track.length - 2,
    saved: tick - savedAt <= 2,
    held: actor(miner)?.held,
  };
}

function view(slot, tick, check) {
  return async page => {
    const frame = await page.evaluate(play, { slot, tick, buttons: BTN, disguised: DISGUISED, dt: TICK });
    if (frame.tick !== tick || !check(frame)) {
      throw new Error(`The staged toolbox encounter changed at tick ${tick} for seat ${slot}`);
    }
  };
}

export const lastPull = {
  lure: view(3, 580, f => f.hidden && f.lured),
  broadcast: view(6, 580, f => f.calling),
  bluff: view(6, 655, f => f.steady),
  clear: view(3, 685, f => f.hidden && f.clear),
  bolt: view(3, 750, f => f.hidden && f.bolt),
  save: view(0, 909, f => f.saved && f.held === HELD.no),
};
