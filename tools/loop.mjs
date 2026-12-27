// The loop at the top of the README, played by the game: node tools/loop.mjs [--draft] [shot ...]
//
// Each shot but the last two is rehearsed here against the compiled rules, by the ordinary controls, and the page
// plays the inputs again in front of a camera. The lift is staged, and only its ending is the game's own. ffmpeg
// makes .shots/loop.gif. --draft takes a few frames of each for a contact sheet, and --encode makes the GIF again
// from frames already there.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { launch } from './browser.mjs';
import { stage } from './last-pull.mjs';
import { BTN, JOB, KINDS, LIFT, TICK, decode, loadCore } from '../web/src/core.js';
import { hand } from '../web/src/first-shift/hand.js';
import { sectorAt } from '../web/src/regions.js';
import { wrap } from '../web/src/session.js';

const { values, positionals } = parseArgs({ options: { draft: { type: 'boolean' }, encode: { type: 'boolean' } }, allowPositionals: true }), { draft } = values;
const W = 924, H = 396, SCALE = 2, OUT = '.shots/loop';
/** Frames of the dissolve, how much a pixel has to change to be drawn again, over three channels, how far
 * off it may stay once the picture stands still, how little counts as still, and colours in a shot. */
const MELT = 5, QUIET = 26, REST = 13, STILL = 5, COLOURS = 160;
const CREW = 4, HIVE = 3, HUNTER = 6, TOOLBOX = KINDS.findIndex((k) => k.name === 'toolbox');
const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const facing = (from, to) => Math.atan2(from.x - to.x, from.z - to.z), away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Under a lamp that works, since a film of a dark room is a dark film.
const bright = (p, { lamps }) => lamps.some((l) => l.sector === p.sector && l.power > 0.6 && Math.hypot(l.x - p.lid.x, l.z - p.lid.z) < 3.2);
const bluff = stage(core, { after: 150, lit: true, where: bright }), { seed, pitch } = bluff;
/** Play one seat for a while and keep what it pressed. `play` sees its snapshot and can mark a tick. */
function rehearse(actors, slot, ticks, play) {
  const game = core.newGame(seed, CREW, HIVE);
  for (let i = 0; i < CREW + HIVE; i++) game.join(i < CREW ? 0 : 1);
  if (bluff.cradle >= 0) game.cell(bluff.cradle, true);
  game.pose({ actors, power: [] });
  const script = [], marks = {};
  for (let t = 0; t < ticks; t++) {
    const s = decode(game.snapshot(slot)), i = { buttons: 0, mx: 0, mz: 0, yaw: actors[0].yaw, pitch: 0, ...play(s, t, (name) => { marks[name] ??= t; }) };
    game.input(slot, { ...i, seq: t + 1 });
    script.push([[slot, i.buttons, i.mx, i.mz, i.yaw, i.pitch]]);
    game.step();
  }
  game.free();
  return { actors, script, marks };
}

const game = core.newGame(seed, CREW, HIVE), scenery = game.scenery();
const clear = (a, b) => game.reach(a.x, a.z, b.x, b.z) === 1;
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
  const miner = { slot: 1, x: at.x, z: at.z, yaw: facing(at, v), fuel: 90, lamp: true };
  return { ...rehearse([miner], 1, 260, (s, t, mark) => {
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
  const hunter = { slot: HUNTER, mimic: true, native: true, x: box.x, z: box.z, yaw: to };
  // Somebody has to be alive for there to be a match.
  return rehearse([hunter, { slot: 0, ...pitch.wait, yaw: facing(box, pitch.wait), fuel: 90 }], HUNTER, 520, (s, t, mark) => {
    const a = s.actors.find((o) => o.slot === HUNTER);
    if (s.me.job === JOB.morph) mark('grows');
    if (a?.kind === TOOLBOX && !a.native && s.me.job === JOB.none) mark('grown');
    if (a?.set >= 1) mark('set');
    const low = Math.atan2(0.4 - 0.7, away(box, real));
    if (a?.native || s.me.job) return { buttons: t === 40 ? BTN.use : 0, yaw: to, pitch: low };
    // A body turns its back on the view. Line the copy up with the real one before it folds, as the next shot has it.
    const square = a && Math.abs(wrap(a.body - real.yaw)) < 0.01;
    return { buttons: square && !a.set && t % 4 === 0 ? BTN.set : 0, yaw: real.yaw + Math.PI, pitch: low };
  });
}
const mine = mining(), cell = pulling(), copy = copying();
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
const home = [
  { slot: 0, x: LIFT.x - 1.15, z: LIFT.z - 0.25, yaw: Math.PI, lamp: true, fuel: 80 }, { slot: 3, x: LIFT.x + 1.15, z: LIFT.z - 0.25, yaw: Math.PI, lamp: true, fuel: 80 },
  { slot: HUNTER, mimic: true, kind: TOOLBOX, tint: pitch.real.tint, x: LIFT.x, z: LIFT.z - 0.9, yaw: 0, set: 0.999 },
];
const mid = (a, b, u = 0.5) => ({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u });
const box = pitch.box, turn = pitch.real.yaw, off = Math.sign(Math.sin(facing(pitch.real, box) - turn)) || 1;
const front = bearing(middle, 3.4, turn + off * 0.6, [pitch.start, pitch.scan, pitch.wait]), reach = mid(pitch.lid, box), jet = mid(box, pitch.cover, 0.45);
// The spray crosses the frame.
const across = facing(pitch.cover, box) + [1.45, -1.45].sort((a, b) => Math.abs(Math.sin((facing(pitch.cover, box) + a - turn) / 2)) - Math.abs(Math.sin((facing(pitch.cover, box) + b - turn) / 2)))[0];
const MINER = 'Play as a miner', MIMIC = 'Play as a mimic';
/** `ticks` are the first and last of a shot. The camera looks at `to`, `high` up, from `dist` away on
 * the bearing `turn`, and `side` puts that to the right of the lettering. */
const shots = {
  mine: { take: mine, seat: 1, frames: 23, ticks: [mine.marks.struck - 30, mine.marks.struck + 40], who: MINER, says: ['Mine ore. Find cells.', 'Power the lift.'],
    from: { to: mine.at, high: 1.15, dist: 2.7, turn: mine.at.turn, y: 1.3, fov: 44 } },
  cell: { take: cell, seat: 0, frames: 27, ticks: [cell.marks.out - 26, cell.marks.out + 52], who: MINER, says: ['Mine ore. Find cells.', 'Power the lift.'],
    from: { to: mid(cell.at, cell.p, 0.4), high: 1.05, dist: 2.7, turn: cell.at.turn, y: 1.4, fov: 44 } },
  copy: { take: copy, seat: 0, frames: 51, ticks: [copy.marks.grows - 12, copy.marks.set + 16], who: MIMIC, says: ['Copy a prop.', 'Lie in wait.'],
    from: { to: middle, high: 0.6, dist: 3.4, turn: front, y: 1, fov: 40 } },
  come: { take: bluff, seat: 3, frames: 20, ticks: [4, 62], who: MIMIC, says: ['They hunt for loot.', 'You hunt them.'],
    from: { to: middle, high: 0.6, dist: 3.4, turn: front, y: 1, fov: 40 } },
  caught: { take: bluff, seat: 3, frames: 39, ticks: [bluff.marks.bolt - 26, bluff.marks.bolt + 52], who: MIMIC, says: ['They hunt for loot.', 'You hunt them.'],
    from: { to: reach, high: 0.85, dist: 3.1, turn: bearing(reach, 3.1, turn + off * 1.3, [pitch.wait, pitch.cover]), y: 1.1, fov: 44, side: 0.4 } },
  rescue: { take: bluff, seat: 3, frames: 36, ticks: [bluff.marks.save - 24, bluff.marks.save + 84], who: MINER, says: ['Rescue your crew.', 'Escape before dark.'],
    from: { to: jet, high: 0.95, dist: 3.7, turn: bearing(jet, 3.7, across, [pitch.cover]), y: 1.25, fov: 46, side: 0.42 } },
  gate: { home, frames: 14, ticks: [0, 42], who: MINER, says: ['Rescue your crew.', 'Escape before dark.'],
    from: { to: LIFT, high: 1.15, dist: 5.6, turn: 0, y: 1.35, fov: 42 } },
  ride: { home, frames: 40, ticks: [150, 288], who: 'A reverse prop hunt', says: ['Who brought', 'the toolbox?'], rides: true,
    from: { to: { x: LIFT.x, z: LIFT.z - 0.7 }, high: 0.85, dist: 2.75, turn: 0, y: 1.15, fov: 62, side: 0.3 } },
};
game.free();
const wanted = positionals.length ? positionals : Object.keys(shots);
for (const name of wanted) if (!shots[name]) throw new Error(`No shot called ${name}. There are: ${Object.keys(shots).join(' ')}`);

/** Everything below runs in the page. */
function prepare({ shot, cradle, seed, crew, hive, dt, W, H }) {
  mh.renderer.setQuality('high');
  Object.assign(mh.settings, { crew, hive, ride: false });
  mh.solo('spectate', seed);
  const { game } = mh, { session } = game, sim = session.game;
  for (let i = 0; i < crew + hive; i++) sim.join(i < crew ? 0 : 1);
  if (cradle >= 0) sim.cell(cradle, true);
  sim.pose({ actors: shot.home ?? shot.take.actors, power: [] });
  // The first picture of a mine is a cut, so the lens has no way to go.
  place();
  document.querySelector('#hud').hidden = true;
  document.body.insertAdjacentHTML('beforeend', `<div id="card"><img src="assets/wordmark.svg"><b></b><p></p></div><style>
    #card { position: fixed; inset: 0; z-index: 99; pointer-events: none; font-family: inherit; text-align: center;
      background: linear-gradient(90deg, #04121f 0 30%, #04121fe6 38%, #04121f00 56%); }
    #card > * { position: absolute; left: ${W * 0.045}px; width: ${W * 0.32}px; margin: 0; }
    #card img { top: ${H * 0.2}px; } #card b { top: ${H * 0.41}px; font-size: ${H * 0.05}px; letter-spacing: 0.14em; text-transform: uppercase; }
    #card p { top: ${H * 0.53}px; font-size: ${H * 0.082}px; line-height: 1.24; font-weight: 700; color: #fff8e8; }
    #stage { display: none !important; }</style>`);
  const card = document.querySelector('#card');
  card.querySelector('b').textContent = shot.who; card.querySelector('b').style.color = /miner/.test(shot.who) ? '#63d8f2' : '#ffae3d';
  card.querySelector('p').innerHTML = shot.says.join('<br>');
  let t = 0;
  const step = (draw) => {
    for (const [seat, buttons, mx, mz, yaw, pitch] of shot.take?.script[t] ?? []) sim.input(seat, { seq: t + 1, buttons, mx, mz, yaw, pitch });
    t++;
    if (draw) mh.tick(dt); else { session.step(); session.events.length = 0; }
  };
  session.slot = shot.seat ?? 0;
  if (shot.home) {
    // Let the shell settle, then say that the shift is over and let the game's own ending play.
    for (let i = 0; i < 90; i++) step(true);
    // A result shows everybody where the hive is.
    session.slot = shot.home.at(-1).slot;
    step(true);
    const hid = game.view.actors.get(session.slot), frame = session.frame.bind(session);
    session.slot = 0;
    const riders = new Set(shot.home.map((a) => a.slot));
    mh.settings.ride = true;
    session.frame = (_, input) => { const v = frame(0, input); return v && { ...v, snap: { ...v.snap, outcome: 1 }, actors: new Map([...v.actors, [hid.slot, hid]].map(([k, a]) => [k, riders.has(k) && !a.mimic ? { ...a, escaped: true } : a])) }; };
    t = 0;
  }
  /** Nothing moves the camera but the lift. A GIF pays for every pixel that changes. */
  function place() {
    const { to, high, dist, turn, y, fov, side = 0.36 } = shot.from;
    const aside = Math.atan(side * Math.tan(fov * Math.PI / 360) * W / H), up = shot.rides ? game.view?.stage?.lift ?? 0 : 0;
    game.shot = { x: to.x + Math.sin(turn) * dist, y: y + up, z: to.z + Math.cos(turn) * dist, yaw: turn + aside, pitch: Math.atan2(high - y, dist), fov };
  }
  globalThis.capture = (tick) => {
    while (t < tick) step(!!shot.home || t > shot.ticks[0] - 100);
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
    ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', '20', '-i', `${OUT}/${name}.raw`,
      '-filter_complex', `split[a][b];[a]palettegen=max_colors=${COLOURS}[p];[b][p]paletteuse=dither=bayer:bayer_scale=5`, '-loop', '0', `${OUT}/${name}.gif`]);
    return readFileSync(`${OUT}/${name}.gif`);
  })));
}

if (values.encode) { encode(Object.keys(shots)); process.exit(); }
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const { open, problems, close } = await launch({ width: W * SCALE, height: H * SCALE });
try {
  const queue = [...wanted];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let name; (name = queue.shift());) {
      const shot = shots[name], page = await open(`&seed=${seed}`), [from, till] = shot.ticks, n = draft ? 4 : shot.frames;
      await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
      // A frame the page has already asked for would play a few ticks of its own once the scene is set.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => { window.requestAnimationFrame = () => 0; setTimeout(done, 60); })));
      await page.evaluate(prepare, { shot, cradle: bluff.cradle, seed, crew: CREW, hive: HIVE, dt: TICK, W: W * SCALE, H: H * SCALE });
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1);
        await page.evaluate((t) => globalThis.capture(t), Math.round(from + (till - from) * u));
        writeFileSync(`${OUT}/${name}-${String(i).padStart(3, '0')}.png`, await page.screenshot());
      }
      await page.close();
    }
  }));
} finally { await close(); }
if (problems.length) throw new Error(problems.join('\n'));
if (draft) {
  const inputs = wanted.flatMap((name) => ['-i', `${OUT}/${name}-%03d.png`]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', `${wanted.map((_, i) => `[${i}]scale=462:-1,tile=4x1[r${i}]`).join(';')};${wanted.map((_, i) => `[r${i}]`).join('')}${wanted.length > 1 ? `vstack=${wanted.length}` : 'null'}`, '-frames:v', '1', '.shots/loop.png']);
}
if (!draft && !positionals.length) encode(wanted);
console.log(`Mine ${seed}: ${wanted.join(' ')}`);
