// Play both sides of the same bluff on raw seed 39608. Only the inputs are scripted.
import { BTN, DISGUISED, HELD, TICK } from '../web/src/core.js';

function play({ slot, tick, buttons, disguised, dt }) {
  Object.assign(mh.settings, { crew: 4, hive: 3, ride: false });
  mh.solo('spectate', 39608);
  const session = mh.game.session;
  session.slot = slot;
  const aim = () => {
    const actor = session.now.actors.find(a => a.slot === slot);
    mh.input.yaw = actor.yaw;
    mh.input.pitch = actor.pitch;
  };

  // Draw the approach so footsteps still travel through the hunter's view.
  const start = 1046;
  const approach = 90;
  for (let i = 0; i < start - approach; i++) session.step();
  session.events.length = 0;
  session.before = session.now;
  for (let i = 0; i < approach; i++) {
    aim();
    mh.tick(dt);
  }

  // Join in seat order, then hand the other miners back to the bots.
  const crew = Array.from({ length: 4 }, () => session.game.join(0));
  const miner = crew.pop();
  const hunter = session.game.join(1);
  if (miner !== 3 || hunter !== 4) throw new Error('The toolbox encounter needs seats 3 and 4');
  for (const id of crew) session.game.leave(id);

  // Each row takes effect at the given tick and holds until the next row.
  // Scan, release, then follow the five straight sections of the bolt.
  const pull = buttons.use | buttons.hand;
  const moves = [
    [start, 0],
    [1050, buttons.alt],
    [1105, 0],
    [1115, buttons.use],
    [1116, pull, 0.9, 0],
    [1136, pull, 0, -0.9],
    [1142, pull, -0.9, 0],
    [1156, pull, 0, -0.9],
    [1162, pull, 0.9, 0],
    [1182, 0],
  ];
  const toolbox = disguised + hunter;
  let marked = false;
  let ambushed = false;
  let savedAt = -Infinity;
  for (let t = start; t < tick; t++) {
    const seq = t - start + 1;
    const [, action, mx = 0, mz = 0] = moves.findLast(([from]) => from <= t);
    session.game.input(miner, { seq, yaw: 5.862, pitch: -0.81, buttons: action, mx, mz });
    const holdRight = t >= 1051 && t < 1076;
    session.game.input(hunter, { seq, yaw: 0.43, pitch: -0.135, buttons: 0, mx: holdRight ? 1 : 0, mz: 0 });
    aim();
    mh.tick(dt);
    // A failed bluff can still lead to a search and rescue. Require the whole chain.
    marked ||= session.now.cleared.some(p => p.handle === toolbox);
    for (const event of session.now.events) {
      if (event.a !== miner) continue;
      // Ambush events encode the attacker as 100 plus the seat.
      if (event.what === 'grapple' && event.b === 100 + hunter) ambushed = marked;
      if (event.what === 'freed' && event.b === slot && ambushed) savedAt = session.now.tick;
    }
  }
  aim();
  session.before = session.now;
  mh.tick(0);
  mh.game.paused = true;
  const { me, actors } = session.now;
  return {
    tick: session.now.tick,
    steady: me.scanned && Math.abs(me.needle) < 1,
    hidden: !actors.some(a => a.slot === hunter),
    clear: marked && mh.hud.trace.result === 'clear',
    bolt: marked && me.work?.id === toolbox && me.work.stop === me.work.track.length - 2,
    saved: tick - savedAt <= 2,
    held: actors.find(a => a.slot === miner)?.held,
  };
}

function view(slot, tick, check) {
  return async page => {
    const frame = await page.evaluate(play, { slot, tick, buttons: BTN, disguised: DISGUISED, dt: TICK });
    if (frame.tick !== tick || !check(frame)) {
      throw new Error(`The recorded toolbox encounter changed at tick ${tick} for seat ${slot}`);
    }
  };
}

export const lastPull = {
  bluff: view(4, 1078, f => f.steady),
  clear: view(3, 1109, f => f.hidden && f.clear),
  bolt: view(3, 1177, f => f.hidden && f.bolt),
  save: view(0, 1324, f => f.saved && f.held === HELD.no),
};
