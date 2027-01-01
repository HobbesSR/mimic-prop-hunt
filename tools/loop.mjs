// The loop at the top of the README, played by the game: node tools/loop.mjs [--draft] [shot ...]
//
// Rehearse the inputs against the compiled rules, then replay them in the page. Skip the defence
// after the call. Stage the riders at the open gate and let them walk in and win the round.
// ffmpeg makes .shots/loop.gif. --draft takes a few frames of each for a contact sheet.
// --encode makes the GIF again from frames already there.
// --plates prints the introduction in web/assets, without titles or a GIF.
// --clips makes its short, silent replays. Both accept a subset of their shots.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { launch } from './browser.mjs';
import { saveClip, savePlate } from './plate.mjs';
import { toolbox } from './last-pull.mjs';
import { BTN, JOB, KIT, KINDS, LIFT, LIFT_STATE, ORE_CAP, OUTCOME, STATION, TICK, decode, loadCore } from '../web/src/core.js';
import { INK, SIGN_INK } from '../web/src/palette.js';
import { routeArt } from '../web/src/illustrations.js';
import { hand } from '../web/src/first-shift/hand.js';
import { sectorAt } from '../web/src/regions.js';
import { wrap } from '../web/src/session.js';

const { values: { draft, encode: fromDisk, plates, clips }, positionals } = parseArgs({
  options: { draft: { type: 'boolean' }, encode: { type: 'boolean' }, plates: { type: 'boolean' }, clips: { type: 'boolean' } },
  allowPositionals: true,
});
if ([plates, clips, draft, fromDisk].filter(Boolean).length > 1) throw new Error('Choose one output at a time.');
const briefing = plates || clips;
const W = 924, H = 396, SCALE = 2, OUT = '.shots/loop';
const width = briefing ? 1280 : W * SCALE, height = briefing ? 720 : H * SCALE;
/** Frames of the dissolve, how much a pixel has to change to be drawn again, over three channels, how far
 * off it may stay once the picture stands still, how little counts as still, and colours in a shot. */
const MELT = 4, QUIET = 34, REST = 17, STILL = 6, COLOURS = 128;
const CREW = 4, HIVE = 3, HUNTER = 6, TOOLBOX = KINDS.findIndex((k) => k.name === 'toolbox');
const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const facing = (from, to) => Math.atan2(from.x - to.x, from.z - to.z), away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const bluff = toolbox(core, 150), { seed, pitch } = bluff;
function rehearsalGame(actors) {
  const game = core.newGame(seed, CREW, HIVE);
  for (let i = 0; i < CREW + HIVE; i++) game.join(i < CREW ? 0 : 1);
  if (bluff.cradle >= 0) game.cell(bluff.cradle, true);
  game.pose({ actors, power: [] });
  return game;
}
/** Play one seat for a while and keep what it pressed. `play` sees its snapshot and can mark a tick. */
function rehearse(actors, slot, ticks, play, setup = []) {
  const game = rehearsalGame(actors);
  for (const [command, ...args] of setup) game[command](...args);
  const script = [], marks = {};
  // Other actors keep their aim, including the lamp lighting the seam.
  const onlookers = actors.filter(a => a.slot !== slot).map(a => [a.slot, 0, 0, 0, a.yaw, a.pitch ?? 0]);
  for (let t = 0; t < ticks; t++) {
    const s = decode(game.snapshot(slot)), i = { buttons: 0, mx: 0, mz: 0, yaw: actors[0].yaw, pitch: 0, ...play(s, t, (name) => { marks[name] ??= t; }) };
    const frame = [[slot, i.buttons, i.mx, i.mz, i.yaw, i.pitch], ...onlookers];
    for (const [seat, buttons, mx, mz, yaw, pitch] of frame) game.input(seat, { seq: t + 1, buttons, mx, mz, yaw, pitch });
    script.push(frame);
    game.step();
  }
  game.free();
  return { actors, script, marks, setup };
}

const game = core.newGame(seed, CREW, HIVE), scenery = game.scenery();
const clear = (a, b) => game.reach(a.x, a.z, b.x, b.z) === 1;
function standingSites(centre, radius) {
  const sites = [];
  for (let k = 0; k < 32; k++) {
    const angle = k * Math.PI * 2 / 32;
    const at = { x: centre.x + Math.sin(angle) * radius, z: centre.z + Math.cos(angle) * radius };
    if (scenery.props.some(p => away(p, at) < 0.8) ||
        ![[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]].every(([x, z]) => clear(at, { x: at.x + x, z: at.z + z }))) continue;
    sites.push(at);
  }
  return sites;
}
/** Somewhere to stand by a thing, with room behind for a camera. */
function beside(p, far, room) {
  let best = null;
  for (let k = 0; k < 24; k++) {
    const turn = (k / 24) * Math.PI * 2, at = { x: p.x + Math.sin(turn) * far, z: p.z + Math.cos(turn) * far };
    if (scenery.props.some((q) => q !== p && away(q, at) < 0.8) || !game.fits?.(at.x, at.z, 0.4) && !clear(at, { x: at.x + Math.sin(turn) * 0.5, z: at.z + Math.cos(turn) * 0.5 })) continue;
    if (game.reach(at.x, at.z, p.x, p.z) < (far - 1) / far) continue;
    for (const side of [-1, 1]) {
      const look = turn + side * 1.35, eye = { x: at.x + Math.sin(look) * room, z: at.z + Math.cos(look) * room };
      // From this side the work is to the right of whoever does it, away from the lettering.
      const open = game.reach(at.x, at.z, eye.x, eye.z) + (side > 0 ? 0.3 : 0);
      if (!best || open > best.open + 0.01) best = { ...at, turn: look, open };
    }
  }
  return best;
}
const pull = (work, speed) => { const { buttons, mx, mz } = hand(work, speed); return { buttons, mx, mz }; };

function mining() {
  const found = scenery.veins.map((v) => ({ v, at: beside(v, 1.5, 3) })).filter((o) => o.at).sort((a, b) => b.at.open - a.at.open)[0], { v, at } = found;
  const miner = { slot: 3, x: at.x, z: at.z, yaw: facing(at, v), fuel: 90, lamp: true };
  const look = at.turn - 0.15;
  const escort = { slot: 0, x: at.x + 3.8 * Math.sin(look), z: at.z + 3.8 * Math.cos(look), yaw: look, pitch: -0.15, lamp: true };
  return { ...rehearse([miner, escort], 3, 260, (s, t, mark) => {
    if (s.me.work?.stop) mark('struck');
    return { ...(t > 10 ? pull(s.me.work, 0.5) : {}), pitch: Math.atan2(1 - 1.62, away(at, v)) };
  }), at, v };
}
function pulling() {
  const cradles = scenery.props.filter((p) => KINDS[p.kind].name === 'cell cradle' && p.z > LIFT.z + 3 && sectorAt(scenery, p.x, p.z));
  const used = decode(game.snapshot(0)).used, lit = cradles.filter((p) => !used[scenery.props.indexOf(p)]);
  const { p, at } = lit.map((p) => ({ p, at: beside(p, 1.25, 3) })).filter((o) => o.at).sort((a, b) => b.at.open - a.at.open)[0];
  const miner = { slot: 0, x: at.x, z: at.z, yaw: facing(at, p), fuel: 90, lamp: true };
  return { ...rehearse([miner], 0, 420, (s, t, mark) => {
    if (s.me.core) mark('out');
    return { ...(t > 10 && !s.me.core ? pull(s.me.work, 0.6) : {}), pitch: Math.atan2(0.8 - 1.62, away(at, p)) };
  }), at, p };
}
function copying() {
  const { real, box } = pitch, to = facing(box, real);
  const hunter = { slot: HUNTER, mimic: true, native: true, x: box.x, z: box.z, yaw: real.yaw };
  // Somebody has to be alive for there to be a match.
  return rehearse([hunter, { slot: 0, ...pitch.wait, yaw: facing(box, pitch.wait), fuel: 90 }], HUNTER, 520, (s, t, mark) => {
    const a = s.actors.find((o) => o.slot === HUNTER);
    if (s.me.job === JOB.morph) mark('grows');
    if (a?.kind === TOOLBOX && !a.native && s.me.job === JOB.none) mark('grown');
    if (a?.set >= 1) mark('set');
    const low = Math.atan2(0.4 - 0.7, away(box, real));
    if (t < 38) return { yaw: real.yaw + Math.PI, pitch: 0 };
    if (a?.native || s.me.job) return { buttons: t === 65 ? BTN.use : 0, yaw: to, pitch: low };
    // A body turns its back on the view. Line the copy up with the real one before it folds, as the next shot has it.
    const square = a && Math.abs(wrap(a.body - real.yaw)) < 0.01;
    return { buttons: square && !a.set && t % 4 === 0 ? BTN.set : 0, yaw: real.yaw + Math.PI, pitch: low };
  });
}
const mine = mining(), cell = pulling(), copy = copying();
// Each delivery starts at the fixture with the last load. The input that
// finishes it and the decision to accept the call still belong to the game.
const cart = scenery.stations.find(s => s.what === STATION.cart);
const post = scenery.stations.find(s => s.what === STATION.lift);
const socket = scenery.sockets[Math.floor(scenery.sockets.length / 2)];
const { quota } = decode(game.snapshot(0));
function delivery(slot, fixture, pitch, setup, done) {
  const miner = { slot, x: fixture.x, z: fixture.z + 1.35, yaw: 0, fuel: 90 };
  return rehearse([miner], slot, 300, (s, t, mark) => {
    if (done(s)) mark('done');
    else if (t > 20) return { ...pull(s.me.work, 0.55), pitch };
    return { pitch };
  }, setup);
}
const tip = delivery(3, cart, -0.46, [
  ['gear', 3, 0, { ore: ORE_CAP }], ['load', quota - ORE_CAP],
], s => s.ore === s.quota);
const feed = delivery(0, socket, -0.3, [['lastCell', 0]], s => s.canCall);
const call = delivery(0, post, -0.2, [
  ['lastCell', 0], ['gear', 0, 0], ['cell', socket.handle, true],
], s => s.lift === LIFT_STATE.called);

/** The bearing nearest to `prefer` from which nothing stands between a camera and what it looks at. */
function bearing(to, dist, prefer, people = []) {
  const { real } = pitch, inWay = (p, at, room) => {
    const [dx, dz] = [at.x - to.x, at.z - to.z], u = Math.max(0, Math.min(1, ((p.x - to.x) * dx + (p.z - to.z) * dz) / (dx * dx + dz * dz)));
    return away(p, { x: to.x + dx * u, z: to.z + dz * u }) < room && u > 0.1;
  };
  let best = null;
  for (let k = 0; k <= 24; k++) for (const s of [1, -1]) {
    const turn = prefer + s * k * 0.09, at = { x: to.x + Math.sin(turn) * dist, z: to.z + Math.cos(turn) * dist };
    const bad = 12 * (1 - game.reach(to.x, to.z, at.x, at.z)) + scenery.props.filter((q) => q !== real && inWay(q, at, 0.95)).length + 2 * people.filter((q) => inWay(q, at, 0.75)).length;
    if (!best || bad * 10 + k * 0.4 < best.cost) best = { turn, cost: bad * 10 + k * 0.4 };
  }
  return best.turn;
}
const middle = { x: (pitch.real.x + pitch.box.x) / 2, z: (pitch.real.z + pitch.box.z) / 2 };
// Wait behind the tub. The suit on the right follows it along the rails.
const home = [
  { slot: 0, x: LIFT.x - 1.13, z: LIFT.z + 4.5, yaw: 0, fuel: 80 },
  { slot: 3, x: LIFT.x + 1.13, z: LIFT.z + 5.25, yaw: 0, fuel: 80 },
  { slot: HUNTER, mimic: true, kind: TOOLBOX, tint: pitch.real.tint, x: LIFT.x, z: LIFT.z - 0.9, yaw: 0, set: 0.999 },
];
const mid = (a, b, u = 0.5) => ({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u });
const box = pitch.box, turn = pitch.real.yaw, off = Math.sign(Math.sin(facing(pitch.real, box) - turn)) || 1;
const front = bearing(middle, 3.4, turn + off * 0.6, [pitch.start, pitch.scan, pitch.wait]), reach = mid(pitch.lid, box), jet = mid(box, pitch.cover, 0.45);
// The spray crosses the frame.
const across = facing(pitch.cover, box) + [1.45, -1.45].sort((a, b) => Math.abs(Math.sin((facing(pitch.cover, box) + a - turn) / 2)) - Math.abs(Math.sin((facing(pitch.cover, box) + b - turn) / 2)))[0];
const MINER = 'Play as a miner', MIMIC = 'Play as a mimic';
// Hold each pictured instruction across the cut from an action to its consequence.
const cards = {
  copy: { role: MIMIC, path: ['mimic', 'shell-box', 'box'], line: 'Be the toolbox.' },
  lure: { role: MIMIC, path: ['calling-box', 'scan', 'walker'], line: 'Fake a gear tag.' },
  trap: { role: MIMIC, path: ['walker', 'box', 'grip'], line: 'Wait for the click.' },
  save: { role: MINER, path: ['grip', 'spray', 'freed'], line: 'Free your partner.' },
  ore: { role: MINER, path: ['seam', 'heap', 'cart'], line: 'Load the cart.' },
  power: { role: MINER, path: ['cell', 'cell-hauler', 'fed'], line: 'Fill the sockets.' },
  lift: { role: MINER, path: [['fed', 'loaded'], 'call', 'aboard'], line: 'One free miner wins.' },
  twist: { role: 'A reverse prop hunt', line: 'Who brought the toolbox?' },
};
const twins = { to: middle, high: 0.93, dist: 3.65, turn: front + off * 0.16, y: 1.2, fov: 43, side: 0.39 };
/** `ticks` are the first and last of a shot. `delay` is hundredths of a second per frame, five for fast action.
 * The camera looks at `to`, `high` up, from `dist` away on
 * the bearing `turn`, and `side` puts that to the right of the lettering. */
const shots = {
  copy: { take: copy, seat: 0, frames: 61, ticks: [16, copy.marks.set + 18], card: 'copy', from: twins },
  come: { take: bluff, seat: 3, frames: 15, delay: 6, ticks: [4, 62], card: 'lure', from: twins },
  sweep: { take: bluff, seat: 3, frames: 18, delay: 6, ticks: [bluff.marks.sweep - 4, bluff.marks.sweep + 50], card: 'lure' },
  caught: { take: bluff, seat: 3, frames: 35, ticks: [bluff.marks.bolt - 26, bluff.marks.bolt + 52], card: 'trap',
    from: { to: reach, high: 0.85, dist: 3.3, turn: bearing(reach, 3.3, turn + off * 1.3, [pitch.wait, pitch.cover]), y: 1.1, fov: 44, side: 0.37 } },
  rescue: { take: bluff, seat: 3, frames: 34, ticks: [bluff.marks.save - 30, bluff.marks.save + 72], card: 'save',
    from: { to: jet, high: 0.95, dist: 4.02, turn: bearing(jet, 4.02, across, [pitch.cover]) + off * 0.14, y: 1.44, fov: 47, side: 0.39 } },
  mine: { take: mine, seat: 3, frames: 23, ticks: [mine.marks.struck - 30, mine.marks.struck + 34], card: 'ore',
    from: { to: mid(mine.at, mine.v, 0.46), high: 1.05, dist: 2.86, turn: mine.at.turn - 0.54, y: 1.67, fov: 48 } },
  cart: { take: tip, seat: 3, frames: 16, delay: 7, ticks: [tip.marks.done - 43, tip.marks.done + 26], card: 'ore',
    from: { to: mid(tip.actors[0], cart), high: 1, dist: 2.7, turn: 1.22, y: 1.56, fov: 47 } },
  cell: { take: cell, seat: 0, frames: 19, delay: 6, ticks: [cell.marks.out - 24, cell.marks.out + 44], card: 'power',
    from: { to: mid(cell.at, cell.p, 0.4), high: 1.05, dist: 2.7, turn: cell.at.turn, y: 1.4, fov: 44 } },
  socket: { take: feed, seat: 0, frames: 16, delay: 7, ticks: [feed.marks.done - 44, feed.marks.done + 33], card: 'power',
    from: { to: mid(feed.actors[0], socket), high: 1, dist: 2.45, turn: 1.15, y: 1.45, fov: 46 } },
  call: { take: call, seat: 0, frames: 14, delay: 6, ticks: [call.marks.done - 24, call.marks.done + 26], card: 'lift',
    from: { to: mid(call.actors[0], post), high: 1.23, dist: 2.6, turn: 1.05, y: 1.45, fov: 43 } },
  gate: { take: call, home, frames: 31, delay: 6, ticks: [38, 190], card: 'lift',
    from: { to: LIFT, high: 1.1, dist: 6.6, turn: 0, y: 1.45, fov: 43 } },
  ride: { take: call, home, frames: 35, delay: 6, ticks: [160, 288], card: 'twist', rides: true,
    from: { to: { x: LIFT.x, z: LIFT.z - 0.7 }, high: 0.85, dist: 2.75, turn: 0, y: 1.15, fov: 62, side: 0.3 } },
};
// Both sides of one scan, a spore eating through a cradle, and the pump
// coming back to life belong to the picture book.
if (briefing) {
  // Let Clear linger. From inside the box stay with the brief sonar echo
  // that catches both miners before they fade back into the dark.
  const { pulse, clear: readout } = bluff.marks;
  shots.scan = { take: bluff, seat: 3, ticks: [pulse - 30, readout + 45], timing: [readout, 0.65] };
  shots.bluff = { take: bluff, seat: HUNTER, ticks: [pulse + 1, bluff.marks.bluff + 21] };

  // Plant a real spore and let it grow until it shorts the cradle.
  // Probe the actual planting preview around the seeded cradle. A fixed offset can
  // land the disguised actor or the projected site inside this mine's rock.
  const witness = { slot: 0, x: LIFT.x + 3.6, z: LIFT.z + 2, yaw: 0 };
  const candidates = [];
  for (const at of standingSites(cell.p, 3.5)) {
    const actor = { slot: HUNTER, ...at, yaw: facing(at, cell.p), pitch: -0.53, mimic: true, set: 0.999, kind: 1 };
    const probe = rehearsalGame([actor, witness]);
    try {
      // Wait for incubation, then inspect the same preview the player gets.
      for (let t = 0; t < 4800; t++) {
        probe.input(HUNTER, { seq: t + 1, buttons: 0, mx: 0, mz: 0, yaw: actor.yaw, pitch: actor.pitch });
        probe.step();
        if ((t + 1) % Math.round(1 / TICK) === 0 && decode(probe.snapshot(HUNTER)).me.incubation >= 1) break;
      }
      const site = decode(probe.snapshot(HUNTER)).me.site;
      if (site) candidates.push({ actor, distance: away(site, cell.p) });
    } finally {
      probe.free();
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  if (!candidates.length) throw new Error('No planting site near the cradle');
  const planter = candidates[0].actor;
  let root;
  const fog = rehearse([planter, witness], HUNTER, 4800, (s, t, mark) => {
    if (s.clouds[0]) {
      root ??= s.clouds[0];
      mark('planted');
    }
    if (s.clouds[0]?.stage === 2) mark('cluster');
    if (s.regions[sectorAt(scenery, cell.p.x, cell.p.z)].shorting) mark('short');
    return { buttons: s.me.site && !root ? BTN.flare : 0, pitch: -0.53 };
  });
  if (!root || !fog.marks.cluster || !fog.marks.short) throw new Error('The spore missed the cradle');
  shots.fog = { take: fog, ticks: [fog.marks.planted - 20, fog.marks.short + 55], lapse: true, timing: [fog.marks.short, 0.8],
    from: { to: mid(root, cell.p), high: 0.63, dist: 2.07, turn: 1.63, y: 1.12, fov: 45 } };

  // Same planting, but this time a partner gets to the root in time.
  const start = fog.marks.cluster + 80;
  const guardSites = standingSites(root, 1.8).filter(at => clear(at, root));
  guardSites.sort((a, b) => away(b, planter) - away(a, planter));
  if (!guardSites.length) throw new Error('No clear position to spray the root');
  const guard = { slot: 3, ...guardSites[0], pitch: -0.72, lamp: true, fuel: 90 };
  guard.yaw = facing(guard, root);
  const script = fog.script.slice(0, start + 390).map((input, t) => {
    const fire = t === start + 17 || t === start + 76;
    return [...input, [guard.slot, fire ? BTN.fire : 0, 0, 0, guard.yaw, guard.pitch]];
  });
  shots.prune = { take: { actors: [...fog.actors, guard], script }, seat: guard.slot,
    ticks: [start, start + 387], timing: [start + 103, 0.68],
    from: { to: mid(guard, root, 0.52), high: 0.85, dist: 3.4, turn: bearing(mid(guard, root, 0.52), 3.4, guard.yaw - Math.PI / 2, [guard, planter]), y: 1.56, fov: 46, lamp: true } };

  const pump = scenery.stations.find(s => s.what === STATION.machine && s.sector === 5);
  const worker = { slot: 0, x: pump.x, z: pump.z - 1.36, yaw: Math.PI, lamp: true, fuel: 90 };
  const repair = rehearse([worker], 0, 540, (s, t, mark) => {
    if (s.regions[pump.sector].running) mark('running');
    return { pitch: -0.34, ...(t > 10 ? pull(s.me.work, 0.58) : {}) };
  }, [['gear', 0, KIT.wrench, { parts: true }]]);
  shots.repair = { take: repair, ticks: [repair.marks.running - 92, repair.marks.running + 48],
    from: { to: mid(worker, pump, 0.58), high: 1.06, dist: 3.22, turn: -2.28, y: 1.63, fov: 45, lamp: true } };
}
game.free();

// Fractions of the same actions in the illustrated introduction. Keep
// exposures for each shot in time order so the game can step through them.
const stills = {
  gate: { crew: 0.06 },
  copy: { hunter: 0.02, change: 0.67 },
  mine: { richium: 0.26 },
  socket: { power: 0.09 },
  cell: { light: 0, dark: 0.98 },
  come: { boxes: 0.32 },
  scan: { scan: 0.73 },
  bluff: { bluff: 0.5 },
  caught: { catch: 0.93 },
  rescue: { save: 0.34 },
  fog: { spores: 0.86 },
  repair: { pump: 0.69 },
  call: { signal: 0.59 },
  ride: { riders: 0.82 },
};
// Each cut has a length in frames at 20 fps. Join the swing to the
// delivery, and the open gate to the call that brought it down.
const reels = {
  crew: { gate: 43 },
  change: { copy: 67 },
  richium: { mine: 28, cart: 26 },
  power: { socket: 36 },
  dark: { cell: 40 },
  scan: { scan: 68 },
  bluff: { bluff: 52 },
  catch: { come: 22, caught: 41 },
  save: { rescue: 43 },
  spores: { fog: 72 },
  pump: { repair: 34, prune: 65 },
  signal: { call: 25, gate: 43 },
  riders: { ride: 53 },
};
const names = Object.keys(clips ? reels : plates ? stills : shots);
const wanted = positionals.length ? positionals : names;
for (const name of wanted) if (!names.includes(name)) throw new Error(`No shot called ${name}. There are: ${names.join(' ')}`);

/** Everything below runs in the page. */
async function prepare({ shot, title, cradle, seed, crew, hive, dt, W, H, open, escaped, centre }) {
  mh.renderer.setQuality('high');
  Object.assign(mh.settings, { crew, hive, ride: false });
  mh.solo('spectate', seed);
  const { game } = mh, { session } = game, sim = session.game;
  for (let i = 0; i < crew + hive; i++) sim.join(i < crew ? 0 : 1);
  if (cradle >= 0) sim.cell(cradle, true);
  const { take, home } = shot;
  sim.pose({ actors: take.actors, power: [] });
  for (const [command, ...args] of take.setup ?? []) sim[command](...args);
  session.slot = shot.seat ?? 0;
  // The first picture of a mine is a cut, so the lens has no way to go.
  place();
  if (shot.from) document.querySelector('#hud').hidden = true;
  else {
    // Through the two players' eyes. Keep the bearing, trace and needle,
    // large enough to read in half a page, with the control hints off.
    document.body.insertAdjacentHTML('beforeend', `<style>
      #hud > :not(#trace, #breath, #bearing), #breath :is(kbd, strong, p) { display: none !important; }
      #trace { scale: 1.48; transform-origin: top; transition: none; }
      #trace p { font-size: 1.4rem; }
      #breath { bottom: 22%; scale: 1.48; }
    </style>`);
  }
  document.querySelector('#stage').style.display = 'none';
  if (title) {
    document.body.insertAdjacentHTML('beforeend', `<div id="card">
      <img src="assets/wordmark.svg"><strong></strong><div class="route"></div><p></p>
    </div><style>
      #card { position: fixed; inset: 0; z-index: 99; pointer-events: none; text-align: center;
        background: linear-gradient(90deg, #04121f 0 29%, #04121fe6 36%, #04121f00 52%);
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        padding-right: 60%; gap: 5vh; }
      #card > img { width: 81%; }
      #card strong { font-size: 4.65vh; letter-spacing: .14em; text-transform: uppercase; }
      #card .route { display: flex; align-items: center; --size: 19.5vh; }
      #card .route:has(.fed + *) { --size: 16vh; }
      #card .route:empty { display: none; }
      #card .route b { color: var(--amber); font-size: 8vh; }
      #card .subject:has(> b) { width: calc(2.1 * var(--size)); }
      #card .subject > b { font-size: 6vh; color: var(--bone); }
      #card p { font-size: 7.85vh; line-height: 1.1; font-weight: 700; color: #fff8e8; margin: 0; max-width: 90%; }
      #view { translate: ${shot.from ? 0 : 18}%; }
      #hud #bearing { left: 68%; bottom: 12%; scale: 2.2; transform-origin: bottom; }
      #hud #bearing span { display: none; }
      </style>`);
    const card = document.querySelector('#card');
    card.querySelector('strong').textContent = title.role;
    card.querySelector('strong').style.color = title.colour;
    card.querySelector('.route').innerHTML = title.path;
    card.querySelector('p').textContent = title.line;
    await Promise.all([...card.querySelectorAll('img')].map(image => image.decode()));
    await document.fonts.ready;
  }

  function play(t) {
    for (const [seat, buttons, mx, mz, yaw, pitch] of take.script[t]) sim.input(seat, { seq: t + 1, buttons, mx, mz, yaw, pitch });
  }
  // Play the call out of shot. Skip the defence as in First shift, then walk
  // both miners through the open gate and have them turn back to the shaft.
  if (home) {
    for (let t = 0; t < take.script.length; t++) { play(t); session.step(); }
    for (let t = 0; session.now.lift !== open; t++) {
      if (session.now.outcome || t > 120 / dt) throw new Error('The lift did not open');
      // Let the platform reach the floor before its wheels take the cart.
      if (!shot.rides && session.now.liftT < 1.5) mh.tick(dt);
      else session.step();
    }
    sim.pose({ actors: home, power: [], tick: session.now.tick });
    session.events.length = 0;
    mh.settings.ride = true;
  }
  function board() {
    for (const { slot, mimic } of home) {
      if (mimic) continue;
      const walk = session.now.actors.find(a => a.slot === slot)?.z > centre;
      sim.input(slot, { seq: session.now.tick + 1, buttons: 0, mx: 0, mz: walk ? 1 : 0, yaw: walk ? 0 : Math.PI, pitch: 0 });
    }
  }
  // Count the last close-up from the moment the doors start closing.
  if (shot.rides) {
    for (let t = 0; !session.now.outcome; t++) {
      if (t > 5 / dt) throw new Error('The crew missed the cage');
      board();
      session.step();
    }
    if (session.now.outcome !== escaped || !session.now.stowaway) throw new Error('The toolbox missed the ride');
    session.events.length = 0;
  }
  let t = 0;
  const step = (draw) => {
    if (!home) play(t);
    else if (!session.now.outcome) board();
    t++;
    if (!shot.from) place();
    if (draw) mh.tick(dt);
    else { session.step(); session.events.length = 0; }
  };
  /** Nothing moves the camera but the lift. A GIF pays for every pixel that changes. */
  function place() {
    if (!shot.from) {
      const actor = session.now.actors.find(a => a.slot === session.slot);
      if (actor) Object.assign(mh.input, { yaw: actor.yaw, pitch: actor.pitch });
      return;
    }
    const { to, high, dist, turn, y, fov, side = 0.36, lamp = false } = shot.from;
    const aside = title ? Math.atan(side * Math.tan(fov * Math.PI / 360) * W / H) : 0;
    const up = shot.rides ? game.view?.stage?.lift ?? 0 : 0;
    game.shot = { x: to.x + Math.sin(turn) * dist, y: y + up, z: to.z + Math.cos(turn) * dist, yaw: turn + aside, pitch: Math.atan2(high - y, dist), fov, lamp };
  }
  globalThis.capture = (tick) => {
    while (t < tick) step(shot.lapse ? t > tick - 13 : shot.home || t > shot.ticks[0] - 100);
    if (!shot.home && session.now.tick !== t) throw new Error(`The page is at tick ${session.now.tick} and the rehearsal at ${t}`);
    place();
    mh.tick(0);
  };
}

/** One GIF after another. ffmpeg would give them all the same colours, so every frame brings its own shot's. */
function join(gifs) {
  const parts = [];
  for (const [k, gif] of gifs.entries()) {
    const depth = gif[10] & 7, table = gif.subarray(13, 13 + (6 << depth));
    let at = 13 + table.length;
    const past = (from) => { while (gif[from]) from += gif[from] + 1; return from + 1; };
    if (!k) parts.push(gif.subarray(0, at));
    while (gif[at] !== 0x3b) {
      const start = at;
      if (gif[at] === 0x21) {
        at = past(at + 2);
        // The order to repeat for ever belongs at the front, and once.
        if (!k || gif[start + 1] === 0xf9) parts.push(gif.subarray(start, at));
        continue;
      }
      const own = gif[at + 9] & 0x80 ? 6 << (gif[at + 9] & 7) : 0, frame = Buffer.from(gif.subarray(at, at + 10));
      at = past(at + 10 + own + 1);
      if (!own) frame[9] = (frame[9] & 0x40) | 0x80 | depth;
      parts.push(frame, own ? gif.subarray(start + 10, start + 10 + own) : table, gif.subarray(start + 10 + own, at));
    }
  }
  return Buffer.concat([...parts, Buffer.from([0x3b])]);
}

/**
 * One palette for each shot, and a pixel that has hardly changed keeps its colour, since a GIF only stores what
 * changes. It catches up when the picture under it stands still, or whatever moved would leave a ghost behind. The
 * end dissolves into the beginning.
 */
function encode(names) {
  const size = W * H * 3, ffmpeg = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
  let first;
  names.forEach((name, k) => {
    ffmpeg(['-i', `${OUT}/${name}-%03d.png`, '-vf', `scale=${W}:${H}:flags=lanczos`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', `${OUT}/${name}.raw`]);
    const film = readFileSync(`${OUT}/${name}.raw`), n = film.length / size;
    let last;
    first ??= Uint8Array.from(film.subarray(0, size));
    for (let f = 0; f < n; f++) {
      const now = film.subarray(f * size, (f + 1) * size), before = f ? film.subarray((f - 1) * size, f * size) : null;
      const part = k === names.length - 1 ? Math.max(0, f - (n - 1 - MELT)) / (MELT + 1) : 0;
      if (part) for (let i = 0; i < size; i++) now[i] += (first[i] - now[i]) * part;
      const drawn = Uint8Array.from(now), far = (a, b, i) => Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (before) for (let i = 0; i < size; i += 3) {
        const off = far(now, before, i);
        if (off < QUIET && (off <= REST || far(now, last, i) > STILL)) { now[i] = before[i]; now[i + 1] = before[i + 1]; now[i + 2] = before[i + 2]; }
      }
      last = drawn;
    }
    writeFileSync(`${OUT}/${name}.raw`, film);
  });
  writeFileSync('.shots/loop.gif', join(names.map((name) => {
    ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', `100/${shots[name].delay ?? 5}`, '-i', `${OUT}/${name}.raw`,
      '-filter_complex', `split[a][b];[a]palettegen=max_colors=${COLOURS}[p];[b][p]paletteuse=dither=bayer:bayer_scale=5`, '-loop', '0', `${OUT}/${name}.gif`]);
    return readFileSync(`${OUT}/${name}.gif`);
  })));
}

if (fromDisk) { encode(Object.keys(shots)); process.exit(); }
if (!briefing) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
}
const { open, problems, close } = await launch({ width, height });

// Spend more frames on the short and the spray hits than on waiting
// for a spore to grow or the mist to clear.
function exposure(shot, fraction) {
  const [from, till] = shot.ticks;
  if (shot.timing) {
    const [at, cut] = shot.timing;
    if (fraction < cut) return Math.round(from + (at - from) * fraction / cut);
    return Math.round(at + (till - at) * (fraction - cut) / (1 - cut));
  }
  return Math.round(from + (till - from) * fraction);
}

async function photograph(name, length, images) {
  const shot = shots[name], [from, till] = shot.ticks;
  if (![from, till].every(Number.isInteger) || from < 0 || (!shot.home && till > shot.take.script.length)) throw new Error(`Missing action for ${name}`);
  const page = await open(`&seed=${seed}`);
  await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
  // Drain the last scheduled frame before it can advance the rehearsal.
  await page.evaluate(() => new Promise((done) => {
    requestAnimationFrame(done);
    window.requestAnimationFrame = () => 0;
  }));
  let title;
  if (!briefing) {
    const card = cards[shot.card];
    const colour = card.role === MINER ? SIGN_INK.miner : card.role === MIMIC ? SIGN_INK.mimic : INK.bone;
    title = { ...card, colour, path: routeArt(card.path ?? []) };
  }
  await page.evaluate(prepare, {
    shot, title, cradle: bluff.cradle, seed, crew: CREW, hive: HIVE, dt: TICK, W: width, H: height,
    open: LIFT_STATE.open, escaped: OUTCOME.escaped, centre: LIFT.z,
  });
  const frames = plates ? Object.entries(stills[name]) : Array.from({ length }, (_, i) => [i, i / (length - 1)]);
  for (const [label, u] of frames) {
    await page.evaluate(tick => globalThis.capture(tick), exposure(shot, u));
    if (plates) await savePlate(page, 'shift-' + label);
    else if (clips) images.push(await page.screenshot());
    else writeFileSync(`${OUT}/${name}-${String(label).padStart(3, '0')}.png`, await page.screenshot());
  }
  if (name === 'prune' && await page.evaluate(sector => mh.game.view.snap.clouds.some(c => c.stage) || mh.game.view.snap.regions[sector].shorting, sectorAt(scenery, cell.p.x, cell.p.z))) {
    throw new Error('Spray missed the root or arrived after the short');
  }
  await page.close();
}

try {
  const queue = [...wanted];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let name; (name = queue.shift());) {
      if (clips) {
        const images = [];
        for (const [shot, length] of Object.entries(reels[name])) await photograph(shot, length, images);
        saveClip('shift-' + name, images);
      } else {
        await photograph(name, draft ? 4 : shots[name].frames);
      }
    }
  }));
} finally { await close(); }
if (problems.length) throw new Error(problems.join('\n'));
if (draft) {
  const inputs = wanted.flatMap((name) => ['-i', `${OUT}/${name}-%03d.png`]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', `${wanted.map((_, i) => `[${i}]scale=462:-1,tile=4x1[r${i}]`).join(';')};${wanted.map((_, i) => `[r${i}]`).join('')}${wanted.length > 1 ? `vstack=${wanted.length}` : 'null'}`, '-frames:v', '1', '.shots/loop.png']);
}
if (!briefing && !draft && !positionals.length) encode(wanted);
console.log(`Mine ${seed}: ${wanted.join(' ')}`);
