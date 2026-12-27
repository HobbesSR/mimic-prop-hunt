// One bluff from both sides, for the front page: a mimic beside a real toolbox, a miner who scans it, and a friend.
//
// Nothing here knows a place or a moment by number. The scene looks for a toolbox with room beside it, in whatever
// mines the game digs now, and plays every seat by the ordinary controls and that seat's own snapshot. The inputs are
// written down on the way, and the browser plays them again to look out of one helmet at one moment.
import { readFile } from 'node:fs/promises';
import { AWAKE, BTN, DISGUISED, HELD, KINDS, LIFT, TICK, TOOL, decode, loadCore } from '../web/src/core.js';
import { hand } from '../web/src/first-shift/hand.js';
import { sectorAt } from '../web/src/regions.js';

const CREW = 4, HIVE = 3, RESCUER = 0, MINER = 3, HUNTER = 6, COPY = DISGUISED + HUNTER;
const TOOLBOX = KINDS.findIndex((k) => k.name === 'toolbox'), EYES = 1.62, LID = 0.45;
/** Seeds to look through before giving up. */
const MINES = 40;
/** Ticks until the radio has said its piece, and the scan can start. */
const QUIET = 480;

const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const facing = (from, to) => Math.atan2(from.x - to.x, from.z - to.z);

/** Places for a second toolbox beside a shut one, with a clear floor in front for two miners. */
function* pitches(game, scenery, used) {
  const { props, stations } = scenery, clear = (a, b) => game.reach(a.x, a.z, b.x, b.z) === 1;
  for (const [handle, real] of props.entries()) {
    if (real.kind !== TOOLBOX || used[handle] || !sectorAt(scenery, real.x, real.z)) continue;
    const ahead = { x: Math.sin(real.yaw), z: Math.cos(real.yaw) }, side = { x: ahead.z, z: -ahead.x };
    for (const s of [-1, 1]) {
      const box = { x: real.x + side.x * s * 1.5, z: real.z + side.z * s * 1.5 };
      const at = (far, over = 0) => ({ x: box.x + ahead.x * far + side.x * s * over, z: box.z + ahead.z * far + side.z * s * over });
      const spots = { start: at(4.4, 0.3), scan: at(2.7, 0.1), lid: at(1.15), wait: at(4.6, 1.5), cover: at(2.5, 1.5) };
      const corners = [[0.45, 0.65], [0.45, -0.65], [-0.4, 0.65], [-0.4, -0.65]].map((c) => at(...c));
      if (![...corners, ...Object.values(spots)].every((p) => clear(at(0.6), p) || clear(box, p))) continue;
      if (!clear(spots.start, box) || !clear(spots.cover, box) || !clear(spots.wait, spots.cover)) continue;
      if (props.some((p, h) => h !== handle && (away(p, box) < 1.2 || Object.values(spots).some((q) => away(p, q) < 0.95)))) continue;
      if (stations.some((s) => away(s, box) < 2 || Object.values(spots).some((q) => away(s, q) < 1.1))) continue;
      yield { real, box, sector: sectorAt(scenery, box.x, box.z), ...spots };
    }
  }
}

/** Somewhere to stand and see both boxes and whoever comes to them, with nothing in the way. */
function stand(game, { real, box, scan }, props) {
  const mid = { x: (real.x + box.x) / 2, z: (real.z + box.z) / 2 }, clear = (a, b) => game.reach(a.x, a.z, b.x, b.z) === 1;
  let best = null;
  for (let far = 3.4; far <= 5; far += 0.4) for (let k = -7; k <= 7; k++) {
    const turn = real.yaw + k * 0.13, at = { x: mid.x + Math.sin(turn) * far, z: mid.z + Math.cos(turn) * far };
    const front = { x: mid.x + Math.sin(real.yaw) * 0.8, z: mid.z + Math.cos(real.yaw) * 0.8 };
    if (away(at, scan) < 1.7 || !clear(at, front) || !clear(at, scan) || props.some((p) => away(p, at) < 0.9)) continue;
    // The miner to one side of the boxes, and neither behind the other.
    const spread = Math.abs(Math.sin(facing(at, scan) - facing(at, mid))), worth = spread - Math.abs(far - 4.2) * 0.1;
    if (!best || worth > best.worth) best = { ...at, worth, look: { x: mid.x * 0.6 + scan.x * 0.4, z: mid.z * 0.6 + scan.z * 0.4 } };
  }
  return best && { x: best.x, y: 1.35, z: best.z, yaw: facing(best, best.look), pitch: -0.1, fov: 53 };
}

/** Where everybody starts. The rest of the crew and the hive stand about elsewhere. */
function cast(pitch, scenery) {
  // A shell placed a hair short of shut finishes settling by itself, and then stays.
  const { real, box, start, wait } = pitch, [one, two] = scenery.mouths.filter((_, i) => i && i !== pitch.sector);
  const miner = (slot, at, look = box) => ({ slot, x: at.x, z: at.z, yaw: facing(at, look), fuel: 90 });
  return [
    miner(RESCUER, wait), miner(1, { x: LIFT.x - 1, z: LIFT.z + 4 }), miner(2, { x: LIFT.x + 1, z: LIFT.z + 4 }), miner(MINER, start),
    { slot: 4, mimic: true, native: true, ...one, yaw: 0 }, { slot: 5, mimic: true, native: true, ...two, yaw: 0 },
    { slot: HUNTER, mimic: true, kind: TOOLBOX, tint: real.tint, x: box.x, z: box.z, yaw: real.yaw, set: 0.999 },
  ];
}

function rehearse(core, seed, pitch, { awake, after, lit }) {
  const game = core.newGame(seed, CREW, HIVE, awake), scenery = game.scenery();
  try {
    for (let i = 0; i < CREW + HIVE; i++) game.join(i < CREW ? 0 : 1);
    const actors = cast(pitch, scenery), cradle = scenery.props.findIndex((p) => KINDS[p.kind].name === 'cell cradle' && p.z > LIFT.z && sectorAt(scenery, p.x, p.z) === pitch.sector);
    // Unless it is to be lit, somebody has had the cell out of this room already.
    if (cradle >= 0) game.cell(cradle, lit);
    game.pose({ actors, power: [] });
    const script = [], marks = {}, seen = {}, cues = { act: 'come', since: 0 };
    const read = (slot) => { const s = decode(game.snapshot(slot, seen[slot] ?? 0)); seen[slot] = s.eventSeq; return s; };
    const mark = (name, tick) => { marks[name] ??= tick; };
    for (let t = 1; t < 60 / TICK; t++) {
      const [miner, hunter, rescuer] = [MINER, HUNTER, RESCUER].map((slot) => { const s = read(slot); return { ...s, body: s.actors.find((a) => a.slot === slot) }; });
      const turn = (act) => { Object.assign(cues, { act, since: t }); };
      const still = (a, to, high) => ({ buttons: 0, mx: 0, mz: 0, yaw: facing(a, to), pitch: Math.atan2(high - EYES, away(a, to)) });
      const walk = (a, to, look) => (away(a, to) < 0.12 ? still(a, look, LID) : { ...still(a, to, EYES), mz: Math.min(1, away(a, to) * 2) });
      const lamp = t === 20 ? BTN.lamp : 0, waited = t - cues.since;

      let m = still(miner.body, pitch.box, LID);
      if (miner.body.held) {
        if (cues.act !== 'caught') turn('caught');
      } else if (cues.act === 'come') {
        m = walk(miner.body, pitch.scan, pitch.box);
        if (away(miner.body, pitch.scan) < 0.12 && t > QUIET) turn('scan');
      } else if (cues.act === 'scan') {
        if (waited > 20) m.buttons = BTN.alt;
        if (miner.events.some((e) => e.what === 'scanMimic')) return null;
        if (miner.cleared.some((c) => c.handle === COPY)) { mark('clear', t + 4); turn('trust'); }
      } else if (cues.act === 'trust') {
        if (waited > 50) m = walk(miner.body, pitch.lid, pitch.box);
        if (away(miner.body, pitch.lid) < 0.12) turn('open');
      } else if (waited > 6) {
        const { work } = miner.me;
        Object.assign(m, hand(work, 0.55));
        if (work?.id === COPY && work.stop === work.track.length - 2) mark('bolt', t + 3);
      }
      m.buttons |= lamp;

      // The hunter turns to whoever is there, and steers the needle by what its own screen says.
      const h = still(hunter.body, miner.body, 1.2), { scanned, needle } = hunter.me;
      if (scanned && Math.abs(needle) > 0.3) h.mx = -Math.sign(needle);
      if (scanned && Math.abs(needle) < 0.5 && hunter.me.scanT > 0.35) mark('bluff', t);
      // Time the pulse to reach the two helmets while the needle is in green.
      if (scanned && hunter.me.scanT > 0.24 && !marks.pulse) {
        h.buttons = BTN.alt;
        mark('pulse', t);
      }
      if (awake & AWAKE.caseCalls && t === 45) h.buttons = BTN.use;
      if (hunter.me.calling) mark('broadcast', t + 6);
      if (hunter.me.calling && t > 100) mark('lure', t);

      let r = still(rescuer.body, pitch.box, 0.9);
      if (cues.act === 'open' || cues.act === 'caught') r = { ...walk(rescuer.body, pitch.cover, pitch.box) };
      if (cues.act === 'caught' && waited > 40) {
        r = still(rescuer.body, rescuer.actors.find((a) => a.slot === HUNTER) ?? pitch.box, 0.95);
        if (rescuer.body.tool !== TOOL.spray) r.buttons = waited % 30 === 11 ? BTN.draw : 0;
        else if (waited > 75) r.buttons = waited % 20 === 0 ? BTN.fire : 0;
      }
      r.buttons |= lamp;
      if (rescuer.events.some((e) => e.what === 'freed' && e.a === MINER && e.b === RESCUER)) mark('save', t + 2);

      const inputs = [[MINER, m], [HUNTER, h], [RESCUER, r]];
      for (const [slot, i] of inputs) game.input(slot, { ...i, seq: t });
      script.push(inputs.map(([slot, i]) => [slot, i.buttons, i.mx, i.mz, i.yaw, i.pitch]));
      game.step();
      // A little more, so that the moment has somewhere to go.
      if (marks.save && t > marks.save + after) return ['bluff', 'clear', 'bolt', 'save'].every((name) => marks[name]) ? { seed, pitch, actors, cradle, lit, script, marks, camera: stand(game, pitch, scenery.props) } : null;
    }
    return null;
  } finally { game.free(); }
}

/**
 * The first mine from `seed` on where the whole scene plays through, and `after` ticks more. `lit` leaves the lamps
 * on, and `where` can turn down a place.
 */
export function stage(core, { seed = 1, awake = 0, after = 4, lit = false, where = () => true } = {}) {
  for (let n = seed; n < seed + MINES; n++) {
    const game = core.newGame(n, CREW, HIVE, awake), scenery = game.scenery(), { used } = decode(game.snapshot(0));
    const found = [...pitches(game, scenery, used)].filter((p) => where(p, scenery));
    game.free();
    for (const pitch of found) {
      const take = rehearse(core, n, pitch, { awake, after, lit });
      if (take) return take;
    }
  }
  throw new Error(`No toolbox in ${MINES} mines from ${seed} has room for the scene`);
}

/** Shoot the film and the stills in the same pool of working light. */
export function toolbox(core, after = 4) {
  const bright = (p, { lamps }) => lamps.some(l => l.sector === p.sector && l.power > 0.6 && Math.hypot(l.x - p.lid.x, l.z - p.lid.z) < 3.2);
  return stage(core, { after, lit: true, where: bright });
}

// Look along the two handles. Leave room for the can to enter from the side.
function acrossJet({ pitch: { real, box, cover } }) {
  const yaw = facing(box, real);
  return {
    x: box.x + (cover.x - box.x) * 0.42 + Math.sin(yaw) * 2,
    z: box.z + (cover.z - box.z) * 0.42 + Math.cos(yaw) * 2,
    y: 1.36, yaw, pitch: -0.17, fov: 57,
  };
}

/** Play the script in the page as far as `tick`, and look out of one seat. */
function play({ take, slot, tick, copy, dt, crew, hive, camera }) {
  Object.assign(mh.settings, { crew, hive, ride: false });
  mh.solo('spectate', take.seed);
  const { game } = mh, { session } = game, sim = session.game;
  for (let i = 0; i < crew + hive; i++) sim.join(i < crew ? 0 : 1);
  if (take.cradle >= 0) sim.cell(take.cradle, take.lit);
  if (camera) { game.shot = camera; document.querySelector('#hud').hidden = true; }
  sim.pose({ actors: take.actors, power: [] });
  session.slot = slot;
  // The first look is still from the seat the page opened in.
  const aim = () => { const a = session.now.actors.find((o) => o.slot === slot); if (a) Object.assign(mh.input, { yaw: a.yaw, pitch: a.pitch }); };
  for (let t = 0; t < tick; t++) {
    for (const [seat, buttons, mx, mz, yaw, pitch] of take.script[t]) sim.input(seat, { seq: t + 1, buttons, mx, mz, yaw, pitch });
    if (t < tick - 100) { session.step(); session.events.length = 0; continue; }
    aim();
    mh.tick(dt);
  }
  aim();
  session.before = session.now;
  mh.tick(0);
  game.paused = true;
  const { me, actors, cleared, calls } = session.now;
  return {
    steady: me.scanned && Math.abs(me.needle) < 1,
    hidden: !actors.some((a) => a.slot === copy - 1000),
    clear: cleared.some((c) => c.handle === copy) && mh.hud.trace.result === 'clear',
    bolt: me.work?.id === copy && me.work.stop === me.work.track.length - 2,
    calling: me.calling, called: calls.length > 0,
    held: actors.find((a) => a.slot === 3)?.held,
  };
}

let takes;
const rehearsal = (awake) => {
  takes ??= new Map();
  if (!takes.has(awake)) {
    const core = readFile(new URL('../web/dist/mimic.wasm', import.meta.url)).then(loadCore);
    takes.set(awake, core.then(c => awake ? stage(c, { awake }) : toolbox(c)));
  }
  return takes.get(awake);
};
const view = (name, slot, check, awake = 0, angle) => async (page) => {
  const take = await rehearsal(awake), tick = take.marks[name];
  if (!tick) throw new Error(`The scene has no ${name}`);
  const frame = await page.evaluate(play, { take, slot, tick, copy: COPY, dt: TICK, crew: CREW, hive: HIVE, camera: angle?.(take) });
  if (!check(frame)) throw new Error(`The page and the rehearsal disagree about ${name}: ${JSON.stringify(frame)}`);
  // The match is paused, and the page still has its fades to finish.
  await page.waitForTimeout(500);
};

export const lastPull = {
  bluff: view('bluff', HUNTER, (f) => f.steady),
  clear: view('clear', MINER, (f) => f.hidden && f.clear),
  bolt: view('bolt', MINER, (f) => f.hidden && f.bolt),
  save: view('save', RESCUER, (f) => f.held === HELD.no, 0, acrossJet),
  // Both boxes and the miner between them, from across the room.
  twins: view('clear', MINER, (f) => f.hidden, 0, take => take.camera),
  // A box that clicks is a dormant rule, and tools/shots.mjs wakes it for these.
  broadcast: view('broadcast', HUNTER, (f) => f.calling, AWAKE.caseCalls),
  lure: view('lure', MINER, (f) => f.hidden && f.called, AWAKE.caseCalls),
};
