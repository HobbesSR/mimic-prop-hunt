// What the test bed can show. Saved links, tests and tools refer to scenes by id.
import { KLAXON } from '../audio.js';
import { SPIN } from '../gfx/spinners.js';
import { KINDS, KIT, LIFT, LIFT_STATE, LOOT, ORE_CAP, RIDE, STATION, TICK } from '../core.js';
import { arrivalCues } from '../stage.js';
import { INK } from '../palette.js';
import { SECTORS } from '../regions.js';
import { sprayOrder } from '../spray-line.js';
import { ease } from '../session.js';
import { gear } from '../workshop.js';
import { Listening, lidWithRoom } from './listening.js';
import { WallTrial, atWall } from './wall.js';

/**
 * A scene can use any of these by naming it under `dials`, with where it starts. `max` makes a slider
 * and leaving it out makes a switch. `turn(value, bench)` does the work, every frame. `bench` holds
 * the `stage`, the `renderer` and its `shared` uniforms, the `region` and all the `values`.
 */
export const DIALS = {
  lamps: { label: 'Room lamps', max: 1, turn: (v, { stage, region }) => { stage.power[region] = v; } },
  emergency: { label: 'Red emergency lamps', max: 1, game: 1, turn: (v, { stage }) => { stage.power[6] = v; } },
  headlamps: { label: 'Miners’ headlamps', turn: (v, { stage }) => { for (const t of stage.things) if (t.what === 'miner') t.lamp = v; } },
  torch: { label: 'A lamp beside the camera' },
  gloom: { label: 'Gloom for miners', game: 1, max: 1.5, turn: (v, { renderer }) => { renderer.mood = v; } },
  shadows: { label: 'Depth of lamp shadows', game: 1, max: 1.5, turn: (v, { shared }) => { shared.uTry.value.x = v; } },
  width: { label: 'Lamp width', game: 0.59, max: 1.8, turn: (v, { shared }) => { shared.uBeam.value.x = Math.max(0.2, v); } },
  reach: { label: 'Lamp reach', game: 1, max: 2, turn: (v, { shared }) => { shared.uBeam.value.y = Math.max(0.2, v); } },
  power: { label: 'Lamp brightness', game: 0.71, max: 2, turn: (v, { shared }) => { shared.uBeam.value.z = v; } },
  fuel: { label: 'Fuel in the lamps', max: 100, step: 1, turn: (v, { stage }) => { for (const t of stage.things) if (t.what === 'miner') t.fuel = v; } },
  paint: { label: 'Paling of harmless orange', game: 1, max: 1.15, turn: (v, { shared }) => { shared.uTry.value.y = v; } },
  gleam: { label: 'A hunter’s own glow', game: 1, max: 1.5, turn: (v, { shared }) => { shared.uTry.value.z = v; } },
  told: { label: 'Light map from the rules' },
  sockets: { label: 'Cells by the lift', max: 8, step: 1, turn: (v, { stage }) => { stage.scenery.sockets.forEach(({ handle }, k) => stage.game.cell(handle, k < v)); } },
  lumps: { label: 'Load in the cart', max: 1, turn: (v, { stage, view }) => { stage.game.load(Math.round(v * (view?.snap.quota ?? 0))); } },
  carry: { label: 'A cell in your arms', turn: (v, { stage }) => { stage.me.core = v; } },
  armful: { label: 'Richium in your arms', max: ORE_CAP, step: 1, turn: (v, { stage }) => { stage.me.ore = v; } },
  cells: { label: 'Cells on the harness', max: 2, step: 1, turn: (v, { stage }) => { stage.me.cells = v; } },
  lumpsOn: { label: 'Richium on the harness', max: 2 * ORE_CAP, step: 1, turn: (v, { stage }) => { stage.me.ore = v; } },
  worn: { label: 'The tool on your suit', max: 4, step: 1, show: (v) => gear[v]?.name ?? 'None', turn: (v, { stage }) => { stage.me.kit = v; } },
  torn: { label: 'Harness torn', turn: (v, { stage }) => { stage.me.broken = v; } },
  loot: { label: 'What was in the box', max: LOOT.boost, step: 1, show: (v) => ['Nothing', 'Power cell', 'Pipe collar', 'Line wrench', 'Haul harness', 'Rock drill', 'Crimper', 'Can of spray', 'Servo boost'][v],
    turn(v, { renderer: { find } }) {
      if (v && (find.was !== v || !find.on)) {
        find.show(v, ['', INK.cell, INK.mist, gear[1].ink, gear[2].ink, gear[3].ink, gear[4].ink, INK.mist, INK.mist][v]);
      }
      find.was = v;
    } },
  heap: { label: 'Richium on the floor', max: ORE_CAP, step: 1, turn: (v, { stage }) => { if (stage.pile) stage.game.heap(stage.pile.x, stage.pile.z, v); } },
  works: { label: 'Machine broken', turn: (v, { stage, region }) => { stage.wreck(stage.fixture(STATION.machine, region).station, v); } },
  leak: { label: 'Green mist from the pipe', max: 1, turn: (v, { stage, region }) => { stage.wreck(stage.fixture(STATION.valve, region).station, v > 0, v); } },
  // The plan follows the live fixtures, in the mine's pipe order.
  sealed: { label: 'Seal the leak' },
  refinery: { label: 'Still running', turn: (v, { stage }) => stage.wreck(stage.fixture(STATION.machine, 2).station, !v) },
  breakAt: {
    label: 'Broken valve', max: 6, step: 1, show: (v) => v ? String(v) : 'None',
    turn(v, { stage, values }) {
      sprayOrder(stage.scenery).forEach((sector, i) => {
        stage.wreck(stage.fixture(STATION.valve, sector).station, v === i + 1, values.sealed ? 0 : 0.5);
      });
    },
  },
  // The dashboard's own, which only its scene reads.
  gridLeft: { label: 'Grid', max: 1 },
  lastCall: { label: 'Last call', max: 90, step: 1, show: (v) => v ? `${v} s` : 'Off' },
  cellsIn: { label: 'Cells in the lift', max: 8, step: 1, show: String },
  boxed: { label: 'Cells nobody has found', max: 8, step: 1, show: String },
  oreIn: { label: 'Richium in the cart', max: 16, step: 1, show: String },
  sprays: { label: 'Sprays in the tank', max: 24, step: 1, show: String },
  collars: { label: 'Pipe collars in store', max: 4, step: 1, show: String },
  stops: { label: 'Spray stops at', max: 5, step: 1, show: (v) => ['Nothing', 'Pipe in Processing', 'Pipe in Refinery', 'Pipe in Maintenance', 'Pipe in Quarters', 'The pump'][v] },
  shortIn: { label: 'Short in', max: 5, step: 1, show: (v) => (v ? SECTORS[v] : 'None') },
  called: { label: 'Lift', max: 2, step: 1, show: (v) => ['Waiting', 'On its way', 'Leaving'][v] },
  eight: { label: 'Crew of eight' },
  hive: { label: 'As the hive sees it' },
  pump: { label: 'Pump broken', turn: (v, { stage }) => { stage.wreck(stage.fixture(STATION.machine, 5).station, v); } },
  split: { label: 'Pipe burst in', max: 5, step: 1, show: (v) => (v ? SECTORS[v] : 'None'), turn: (v, { stage }) => { for (let r = 1; r < 6; r++) stage.wreck(stage.fixture(STATION.valve, r).station, r === v); } },
  short: { label: 'Cradle shorting', turn: (v, { stage, region }) => { stage.wreck(stage.fixture(STATION.receptacle, region).station, true, v ? 1 : 0); if (v) stage.power[region] = 0; } },
  steady: { label: 'How steady the grid is', max: 1, turn: (v, { stage }) => { stage.grid = v; } },
  fog: { label: 'Amber fog from a spore', max: 1, turn: (v, { stage }) => { stage.fog(v); } },
  bare: { label: 'Without a shell', turn: (v, { stage }) => { stage.me.native = v; } },
  fold: { label: 'Folded', max: 1, turn: (v, { stage }) => { for (const t of stage.things) if (t.folds) t.set = v; } },
  shell: { label: 'Shell', max: KINDS.length - 1, step: 1, show: (v) => KINDS[v].name, turn: (v, { stage }) => { for (const t of stage.things) if (t.folds) t.kind = v; } },
  open: { label: 'Lids open', turn: (v, { stage }) => { for (const t of stage.things) if (t.what === 'prop') t.used = v; } },
  tint: { label: 'Paint', max: 3, step: 1, show: (v) => v + 1, turn: (v, { stage }) => { for (const t of stage.things) if (t.what === 'prop') t.tint = v; } },
  summoned: { label: 'Lift called' },
  turning: { label: 'Seconds for one turn', game: SPIN.turn, min: SPIN.least, max: 5, step: 0.1, turn: (v) => { SPIN.turn = v; } },
  red: { label: 'Brightness of the red beams', game: SPIN.power, max: 2.5, turn: (v) => { SPIN.power = v; } },
  cloud: { label: 'Spray in the air', max: 1 },
  passers: { label: 'People crossing' },
  // The klaxon's.
  calling: { label: 'Call the lift' },
  ride: { label: 'Seconds since the call', max: 46, step: 0.1, show: (v) => v.toFixed(0) },
  blasts: { label: 'Seconds between blasts', game: KLAXON.gap, max: 20, step: 1, turn: (v) => { KLAXON.gap = Math.max(3, v); } },
  horn: { label: 'Loudness of the repeats', game: KLAXON.level, max: 1.2, turn: (v) => { KLAXON.level = v; } },
  stand: { label: 'Where you stand', max: SECTORS.length - 1, step: 1, show: (v) => (v ? SECTORS[v] : 'At the gate'),
    turn: (v, { stage, eye }) => {
      if (stage.me.stood === v) return;
      stage.things.forEach((t, i) => Object.assign(t, posts(stage, v)[i]));
      Object.assign(eye, { yaw: stage.me.yaw, owed: { x: 0, z: 0 } });
      Object.assign(eye.orbit, { x: stage.me.x, z: stage.me.z });
    } },
  prowl: { label: 'A hunter behind you' },
  // The listening rounds'.
  idle: { label: 'Leave the lock alone' },
  unlit: { label: 'Room lamps out', turn: (v, { stage }) => { stage.power[stage.regionOf(stage.me)] = v ? 0 : 0.7; } },
  order: { label: 'Which order', min: 1, max: 20, step: 1, show: String },
  steps: { label: 'Footsteps' },
  film: { label: 'Slow motion', game: 1, max: 1, turn: () => {} },
  gap: { label: 'Seconds between pulses', max: 6, step: 0.1, show: (v, { stage }) => (v === stage.rule ? 'as in the game' : v.toFixed(1)) },
};

/** Where light and dark meet, with some of each to look at. */
const edge = (s, here) => ({ x, z }) => {
  const round = Array.from({ length: 8 }, (_, i) => i * Math.PI / 4).map((t) => s.glare(x + Math.sin(t) * 3, z + Math.cos(t) * 3));
  return Math.max(...round) - Math.min(...round) - 2 * Math.abs(s.glare(x, z) - here);
};
/** The way out of a spot that has the most light, or the least, three metres off. */
const toward = (s, at, sign) => {
  const lit = (t) => sign * s.glare(at.x + Math.sin(t) * 3, at.z + Math.cos(t) * 3) + 0.4 * s.game.reach(at.x, at.z, at.x + Math.sin(t) * 6, at.z + Math.cos(t) * 6);
  return Array.from({ length: 32 }, (_, i) => i * Math.PI / 16).reduce((a, b) => (lit(b) > lit(a) ? b : a));
};
/** A row across the open floor in front of the lift. */
const row = (n, gap, z) => Array.from({ length: n }, (_, i) => ({ x: LIFT.x + (i - (n - 1) / 2) * gap, z, yaw: 0 }));

/** Somewhere to listen from, at the gate or in the open of a region, and a run for a hunter behind you. */
function posts(s, region) {
  const at = region ? s.find(region, ({ x, z }) => Math.min(2, s.room(x, z))) : { x: LIFT.x, z: LIFT.z + 6 };
  // The longest run with nothing in the way and not too near, of all the directions there are to turn your back on.
  const runs = Array.from({ length: region ? 16 : 1 }, (_, i) => {
    const back = i * Math.PI / 8, run = [-0.75, 0.75].map((side) => s.beside(at, 4.5, back + side)), [a, b] = run, far = Math.hypot(a.x - b.x, a.z - b.z);
    const clear = Array.from({ length: 9 }, (_, k) => k / 8).every((k) => s.room(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k) > 0.45);
    return { back, run, far: clear && Math.hypot((a.x + b.x) / 2 - at.x, (a.z + b.z) / 2 - at.z) > 2.2 ? far : far / 10 };
  });
  const { back, run } = runs.reduce((a, b) => (b.far > a.far + 0.1 ? b : a));
  return [{ ...at, px: at.x, pz: at.z, yaw: back, stood: region }, { ...run[0], px: run[0].x, pz: run[0].z, run, leg: 1, rest: 0, stride: 0 }];
}

/**
 * - `ask`: the question, in the words of whoever has to answer it.
 * - `view`: `eyes` looks as a player would, `round` circles a point. Either can be changed on the page.
 * - `region`: where it starts. Leave it out and the scene cannot be moved to another.
 * - `set(stage, region, values)`: who and what is there. The first thing is whoever is looking, so a mimic
 *   there gives a hunter's sight. `orbit` says where to circle.
 * - `play(bench, dt)`: anything that moves. Optional.
 * - `sound`: true if it is to be heard as well. `stage.events` are what makes a noise.
 * - `trial`: a class whose rounds are played by the real rules and take over the page while they last.
 *   See `Listening` in web/src/testbed/listening.js. Optional.
 * - `dash(values, snap)`: what the glass at the top shows. `tell(snap, values)` changes what the
 *   core said, for something that a mine that is never played cannot do. Both optional.
 */
export const SCENES = [
  {
    id: 'shadows', title: 'Leaning shadows',
    ask: 'Do the props sit on the floor? Shadows should lean away from the lamps and go out with them. One prop here is a mimic: does its shadow give it away? Drag the miner about and watch theirs.',
    view: 'round', region: 2, dials: { lamps: 1, emergency: 1, shadows: 1, gloom: 1 },
    set(s, region) {
      const at = s.find(region, (p) => s.crowd(p.x, p.z, 3.5) + 5 * s.glare(p.x, p.z));
      const t = s.longest(at), near = s.scenery.props.reduce((a, b) => (Math.hypot(a.x - at.x, a.z - at.z) < Math.hypot(b.x - at.x, b.z - at.z) ? a : b));
      const hides = s.beside(at, 1.2, t + 2.2, 0.75);
      return {
        things: [s.miner(s.beside(at, 2.2, t - 1.2), { yaw: t + 1.5, lamp: false }), s.mimic(hides, { set: 1, kind: near.kind, tint: near.tint, yaw: near.yaw + 0.3 })],
        orbit: { ...at, y: 0.5, yaw: t, pitch: -0.55, dist: 6 },
      };
    },
  },
  {
    id: 'blackout', title: 'Blackout',
    ask: 'Too dark, or dark enough? You should be uneasy but never lost. A mimic stands at the end of your lamp’s reach.',
    view: 'eyes', region: 3, dials: { lamps: 0, emergency: 1, headlamps: true, gloom: 1 },
    set(s, region) {
      const at = s.find(region, (p) => Math.min(s.room(p.x, p.z), 1.5) * 4 + s.crowd(p.x, p.z, 6)), t = s.longest(at);
      return { things: [s.miner(at, { yaw: t + Math.PI }), s.miner(s.beside(at, 5, t - 0.5), { yaw: t + 2.4 }), s.mimic(s.beside(at, 9, t + 0.12), { native: true, yaw: t })] };
    },
  },
  {
    id: 'lamp', title: 'The headlamp',
    ask: 'Still too wide, too bright or too far? Slide it to where you like it. Then run the fuel down: does a dying lamp worry you?',
    view: 'eyes', region: 3, dials: { width: DIALS.width.game, reach: DIALS.reach.game, power: DIALS.power.game, fuel: 100, lamps: 0, emergency: 1 },
    set(s, region) {
      const at = s.find(region, (p) => Math.min(s.room(p.x, p.z), 1.2) * 4 + s.crowd(p.x, p.z, 7)), t = s.longest(at), friend = s.beside(at, 4.5, t + 0.55);
      return { things: [s.miner(at, { yaw: t + Math.PI }), s.miner(friend, { yaw: t + Math.PI + 0.5 }), s.mimic(s.beside(at, 7, t - 0.15), { kind: 0, yaw: t })], pitch: -0.12 };
    },
  },
  {
    id: 'gleam', title: 'A light of its own',
    ask: 'Your lamp is out. One bare mimic and one in a locker stand ahead of you. Can you see them, and should you? Turn their glow down until they are as hard to find as you want, then try it with your lamp on.',
    view: 'eyes', region: 3, dials: { gleam: 1, headlamps: false, lamps: 0, emergency: 1 },
    set(s, region) {
      const at = s.find(region, (p) => Math.min(s.room(p.x, p.z), 1.2) * 4 + s.crowd(p.x, p.z, 7)), t = s.longest(at);
      return { things: [s.miner(at, { yaw: t + Math.PI, lamp: false }), s.mimic(s.beside(at, 5, t - 0.3), { native: true, yaw: t + 0.5 }), s.mimic(s.beside(at, 8, t + 0.25), { kind: 2, yaw: t - 0.4 })], pitch: -0.1 };
    },
  },
  {
    id: 'descent', title: 'While the crew rides down', sound: true,
    ask: 'Watch from just outside the Shaft. Can you tell when the crew will be free to move? Press R to watch the countdown again.',
    view: 'eyes', dials: { film: 1, lamps: 0.4, bare: false },
    set(s) {
      const { x, z } = s.scenery.doors[0];
      return { things: [s.mimic({ x, z: z + 3.6 }, { yaw: 0 })], pitch: -0.12 };
    },
    play({ stage, view }) {
      const landingIn = Math.max(0, RIDE - Math.floor(stage.time / TICK) * TICK);
      arrivalCues({ snap: { landingIn }, events: stage.events }, view?.snap);
    },
    tell(snap) { snap.landingIn = Math.max(0, RIDE - snap.tick * TICK); },
    dash: (_, snap) => snap,
  },
  {
    id: 'hurt', title: 'Where light hurts',
    ask: 'As a mimic, can you tell at a glance which ground will hurt? Walk from dark to light and check yourself against the number. Drag the miner about.',
    view: 'eyes', region: 1, dials: { lamps: 0.8, emergency: 1, headlamps: true, told: true, bare: true },
    set(s, region) {
      const at = s.find(region, edge(s, 0.06), 1), t = toward(s, at, 1);
      const crew = s.beside(at, 6.5, t + 0.6);
      return { things: [s.mimic(at, { yaw: t + Math.PI }), s.miner(crew, { yaw: s.facing(crew, s.beside(at, 4, t)) })], pitch: -0.2 };
    },
  },
  {
    id: 'paint', title: 'Orange paint',
    ask: 'Orange that does no harm goes pale near a mimic, so it is not mistaken for light. Is that too washed out? Slide it to where you like it.',
    view: 'eyes', region: 1, dials: { paint: 1, lamps: 0.55, emergency: 1, bare: true },
    set(s, region) {
      const at = s.find(region, (p) => edge(s, 0.15)(p) + 0.15 * s.crowd(p.x, p.z, 5), 1), t = toward(s, at, -0.5);
      return { things: [s.mimic(at, { yaw: t + Math.PI })], pitch: -0.15 };
    },
  },
  {
    id: 'sight', title: 'Dark sight',
    ask: 'Does the dark feel like a power, rather than a brighter room? Watch it open as you leave the light, and shut when the miner turns a lamp on you.',
    view: 'eyes', region: 4, dials: { lamps: 0, emergency: 1, headlamps: true, bare: true },
    set(s, region) {
      const at = s.find(region, (p) => s.crowd(p.x, p.z, 7) - 12 * s.glare(p.x, p.z)), t = s.longest(at), crew = s.beside(at, 8, t + 0.25);
      return { things: [s.mimic(at, { yaw: t + Math.PI }), s.miner(crew, { yaw: t + 1.2 })], pitch: -0.2 };
    },
  },
  {
    id: 'sonar', title: 'Sonar',
    ask: 'Three miners carry a cell, a drill and a loaded harness. Can you see which boot was in the air when the wave hit? Turn to find a fourth, silent miner behind rock. Switch off footsteps to compare.',
    view: 'eyes', dials: { steps: true, gap: null },
    set(s) {
      // Down the trunk, where a sound has the furthest to go.
      const at = s.beside({ x: LIFT.x, z: LIFT.z + 15 }, 0.3, 0), t = s.longest(at, 40);
      // Cross the trunk at different depths, mid-stride as the first pulse arrives.
      const lanes = [
        [3.4, 0, 1.84, { core: true }],
        [5.4, 1.5, 0.84, { kit: KIT.drill }],
        [7, 0.3, 1, { kit: KIT.harness, cells: 1, ore: 4 }],
      ];
      const crew = lanes.map(([far, side, phase, load]) => {
        const spot = s.beside(at, Math.hypot(far, side), t + Math.atan2(side, far));
        return s.miner(spot, { lamp: false, ...load, walks: { t: t + Math.PI / 2, from: null, phase, stride: 0 } });
      });
      const silent = s.find(1, ({ x, z }) => {
        const side = Math.abs((x - at.x) * Math.cos(t) - (z - at.z) * Math.sin(t));
        return Math.hypot(x - at.x, z - at.z) - Math.abs(side - 33) - 50 * s.game.reach(at.x, at.z, x, z);
      });
      crew.push(s.miner(silent, { lamp: false, yaw: s.facing(silent, at) }));
      return { things: [s.mimic(at, { set: 1, yaw: t + Math.PI }), ...crew], pitch: -0.1 };
    },
    play({ stage, values, held }, dt) {
      for (const m of stage.things) {
        if (!m.walks) continue;
        // Four metres further off and back again, from wherever it was last put.
        const { x, z } = m, leg = (stage.time / 1.6 + m.walks.phase) % 2, out = 4 * (leg < 1 ? leg : 2 - leg), [dx, dz] = [Math.sin(m.walks.t), Math.cos(m.walks.t)];
        if (m === held) m.walks.from = null;
        const from = m.walks.from ??= { x: x - dx * out, z: z - dz * out };
        if (m === held) continue;
        m.yaw = m.walks.t + (leg < 1 ? Math.PI : 0);
        stage.walk(m, from.x + dx * out, from.z + dz * out);
        m.walks.stride += Math.hypot(m.x - x, m.z - z);
        if (m.walks.stride < 1.65) continue;
        m.walks.stride = 0;
        if (values.steps) stage.events.push({ what: 'footstep', a: m.slot, b: 0.55, x: m.x, z: m.z });
      }
      if ((stage.wait -= dt) > 0) return;
      stage.pulse();
      // It starts at what the rules ask for.
      values.gap ??= stage.rule;
      stage.wait = Math.max(0.4, values.gap);
    },
  },
  {
    id: 'tools', title: 'The tool wall',
    ask: 'Four tools on one wall. Can you tell them apart from across the room, and tell who is wearing what? Close to, do the signs over each hook say what the tool is for? The crimper and everything it makes is chalk white. Is that right beside the orange, green and amber? One miner has a repair kit in their arms.',
    view: 'round', dials: { lamps: 1, torch: false, headlamps: false },
    set(s) {
      const wall = s.fixture(STATION.wrench, 0), t = wall.yaw;
      const line = [KIT.wrench, KIT.crimper, KIT.harness, KIT.drill].map((kit, i) => {
        const at = wall.front(3.1), side = (i - 1.5) * 1.25;
        return s.miner({ x: at.x + Math.cos(t) * side, z: at.z - Math.sin(t) * side }, { yaw: t + Math.PI + (i - 1.5) * 0.25, lamp: false, kit, parts: kit === KIT.wrench });
      });
      const at = wall.front(1.6);
      return { things: line, orbit: { ...at, y: 1.15, yaw: t, pitch: -0.12, dist: 4.6 } };
    },
  },
  {
    id: 'strings', title: 'String lights',
    ask: 'The diggings hang their own bulbs on a cable. Do they feel rougher than the built rooms, with enough light to mine by? Slide the lamps to 0 to see what is left when the cell goes.',
    view: 'eyes', region: 5, dials: { lamps: 1, emergency: 1, headlamps: false },
    set(s, region) {
      const pump = s.fixture(STATION.machine, region), me = s.beside(pump, 6, pump.yaw, 0.9);
      return { things: [s.miner(me, { yaw: s.facing(me, pump), lamp: false }), s.miner(s.beside(pump, 2.4, pump.yaw + 0.8, 0.35), { yaw: pump.yaw, kit: KIT.wrench, lamp: false })], pitch: 0.02 };
    },
  },
  {
    id: 'machine', title: 'Broken down',
    ask: 'You have the wrench on and a repair kit in your arms. Can you tell from the plate over its console that the machine has stopped, and what it takes to mend? Does the kit in your hands leave you enough to see by? Switch the breakdown off to compare.',
    view: 'eyes', region: 1, dials: { works: true, lamps: 0, emergency: 1, headlamps: true },
    set(s, region) {
      const at = s.fixture(STATION.machine, region), me = s.beside(at, 3.6, at.yaw, 0.35);
      const friend = s.beside(at, 3.2, at.yaw + 0.9, 0.35);
      return { things: [s.miner(me, { yaw: s.facing(me, at), kit: KIT.wrench, parts: true }), s.miner(friend, { yaw: s.facing(friend, at) + 0.4, kit: KIT.crimper })], pitch: -0.12 };
    },
  },
  {
    id: 'burst', title: 'Two kinds of fog',
    ask: 'Green mist from a burst pipe is spray, and on the crew’s side. Amber fog from a spore eats their machines and pipes. Can you tell which is which in the dark, and with your lamp on? Slide one down to see the other alone.',
    view: 'eyes', region: 2, dials: { leak: 1, fog: 1, lamps: 0.3, emergency: 1, headlamps: true },
    set(s, region) {
      const at = s.fixture(STATION.valve, region), me = s.beside(at, 5.5, at.yaw, 0.35), root = s.beside(me, 5, s.longest(me), 0.5);
      s.fog(1, root);
      return { things: [s.miner(me, { yaw: s.facing(me, at) }), s.miner(s.beside(at, 2.2, at.yaw + 0.5, 0.35), { yaw: at.yaw })], pitch: -0.1 };
    },
  },
  {
    id: 'cradle', title: 'Somewhere for a cell',
    ask: 'A region is out, and you have to find its empty cradle. It has a dim red ring round its rim. In the dark and in light fog you should be able to see it from outside the room. Slide the fog all the way up, and it should be hard to make out even a few steps away.',
    view: 'eyes', region: 5, dials: { carry: false, fog: 0, lamps: 0, emergency: 1, headlamps: true },
    set(s, region) {
      const cradle = s.cradle(region);
      const t = s.longest(cradle, 13), me = s.beside(cradle, 11, t);
      s.game.cell(cradle.handle, false);
      s.fog(0, s.beside(cradle, 3, t));
      return { things: [s.miner(me, { yaw: s.facing(me, cradle) })], pitch: -0.05 };
    },
  },
  {
    id: 'short', title: 'A short',
    ask: 'Gas has eaten through a cradle, and it’s dragging the whole grid down. Is it plain that this is where the trouble is, and that your hands are enough to stop it? Slide the grid down: do the dips bite harder and harder until they hit the dark, and are they easy on your eyes? At 0 it has failed. Switch the short off to see one that’s safe and still broken.',
    view: 'eyes', region: 2, dials: { short: true, steady: 0.5, lamps: 0.7, emergency: 1, headlamps: true },
    set(s, region) {
      const cradle = s.cradle(region), t = s.longest(cradle, 9), me = s.beside(cradle, 4.5, t);
      return { things: [s.miner(me, { yaw: s.facing(me, cradle) }), s.miner(s.beside(cradle, 2.2, t + 0.9), { yaw: t + 0.9, kit: KIT.wrench })], pitch: -0.12 };
    },
  },
  {
    id: 'armful', title: 'An armful of richium',
    ask: 'What is cut falls to the floor, and has to be carried. Does the miner look loaded, and can you tell from across the room how much they have? Does the richium on the floor look like something to pick up? Look through their eyes too: it should fill your arms and still let you see where you’re going.',
    view: 'round', region: 5, dials: { armful: ORE_CAP, heap: 2, lamps: 0.7, emergency: 1, headlamps: true },
    set(s, region) {
      const at = s.find(region, (p) => -s.crowd(p.x, p.z, 3) + s.glare(p.x, p.z), 1.4), t = s.longest(at);
      s.pile = s.beside(at, 1.5, t + 0.5);
      return { things: [s.miner(at, { yaw: t + Math.PI }), s.miner(s.beside(at, 3.4, t - 0.5), { yaw: t - 0.5 })], pitch: -0.15, orbit: { ...at, y: 0.8, yaw: t + 0.4, pitch: -0.25, dist: 4 } };
    },
  },
  {
    id: 'left', title: 'Tools on the floor',
    ask: 'Whatever you find stays where you found it, and so does the tool you change it for. Can you tell the four on the floor apart? Slide through the tools on your own suit. Do you know which one you have without looking at the corner of the screen? The other two miners carry theirs in the hand as well.',
    view: 'eyes', dials: { worn: KIT.wrench, lamps: 1, headlamps: false },
    set(s) {
      const me = { x: LIFT.x + 1.2, z: LIFT.z + 8.4 };
      [KIT.wrench, KIT.harness, KIT.drill, KIT.crimper].forEach((kit, i) => s.game.leaveTool(me.x + (i - 1.5) * 0.9, me.z - 2.1, kit));
      const mate = (x, z, kit) => s.miner({ x: me.x + x, z: me.z + z }, { yaw: Math.PI + 0.4 * Math.sign(x), kit, lamp: false });
      return { things: [s.miner(me, { yaw: 0, kit: KIT.wrench, lamp: false }), mate(-1.3, -4.2, KIT.wrench), mate(1.3, -4.2, KIT.crimper)], pitch: -0.42 };
    },
  },
  {
    id: 'find', title: 'Look what I found',
    ask: 'This is what you see when a box has something in it. Slide through everything there is to find. Do you know each one at once, before you could read its name? It comes round again here every few seconds. In a shift it comes once, with its name under it, and goes at once if anything takes hold of you.',
    view: 'eyes', dials: { loot: 5, lamps: 0.6, headlamps: false },
    set(s) {
      const me = { x: LIFT.x + 1.2, z: LIFT.z + 8.4 };
      return { things: [s.miner(me, { yaw: 0, lamp: false })], pitch: -0.1 };
    },
  },
  {
    id: 'dash', title: 'The dashboard',
    ask: 'What the whole crew shares, with no words but the names of places. On the left, what the lift wants: cells, with a box for each that nobody has found, and richium. In the middle, how steady the grid is. On the right, the spray tank, and what has stopped it. Move everything about. Is anything unclear, and does it hide too much of the mine?',
    view: 'eyes', dials: { cellsIn: 2, boxed: 3, oreIn: 3, gridLeft: 0.8, shortIn: 0, sprays: 10, collars: 1, stops: 0, called: 0, lastCall: 0, eight: false, hive: false, lamps: 0.7, headlamps: false },
    set(s) { return { things: [s.miner({ x: LIFT.x + 1.2, z: LIFT.z + 8.4 }, { yaw: Math.PI, lamp: false })], pitch: 0 }; },
    dash({ cellsIn, boxed, oreIn, gridLeft, shortIn, sprays, collars, stops, called, lastCall, eight }) {
      const coresNeeded = eight ? 8 : 6, cores = Math.min(cellsIn, coresNeeded);
      const regions = SECTORS.map((_, i) => ({ running: i !== 5 || stops !== 5, burst: i > 0 && i < 5 && i === stops, leaking: false, shorting: i > 0 && i === shortIn, dead: i > 0 && i === shortIn }));
      return { cores, coresNeeded, toFind: Math.min(boxed, coresNeeded - cores), ore: Math.min(oreIn, eight ? 16 : 8), quota: eight ? 16 : 8, grid: gridLeft, shorts: +!!shortIn, regions, stock: sprays, shop: { collars }, lift: called, lastCall: called ? 0 : lastCall, liftT: called === 1 ? 42.3 : 9.4 };
    },
  },
  {
    id: 'plan', title: 'The Shaft survey',
    ask: 'Which valve needs a visit first? Find its number without reading the words. Walk up to the print, shut off the leak and check the route from the pump. Can you still find it from the other side of the Shaft?',
    view: 'eyes', dials: { breakAt: 3, sealed: false, pump: false, refinery: true, sockets: 3, lumps: 0.5, steady: 1, lamps: 0.8, headlamps: false },
    set(s) {
      const me = { x: LIFT.x - 6, z: LIFT.z + 5.3 };
      return { things: [s.miner(me, { yaw: Math.PI, lamp: false })], pitch: 0.25 };
    },
  },
  {
    id: 'spray', title: 'Where the spray comes from',
    ask: 'The sign over the tank and the plate on the pipe both carry the spray can. Break the pump, then burst a pipe in one region after another. Can you tell at a glance how much spray there is, whether more is coming, and what has stopped it?',
    view: 'eyes', dials: { pump: false, split: 0, lamps: 1, headlamps: false },
    set(s) {
      const tank = s.fixture(STATION.resupply, 0), tap = s.fixture(STATION.valve, 0), mid = { x: tank.x, z: (tank.z + tap.z) / 2 };
      const me = { x: tank.x + 5.6, z: mid.z + 0.6 };
      return { things: [s.miner(me, { yaw: s.facing(me, mid), lamp: false })], pitch: 0.08 };
    },
  },
  {
    id: 'harness', title: 'The haul harness',
    ask: 'Whoever has the harness carries two loads on their back with both hands free. Can you tell from across the room that this is the one to follow, or to catch? Then tear it: is it plain that it’s broken and still on them? The other miner has one cell the hard way.',
    view: 'round', dials: { cells: 1, lumpsOn: ORE_CAP, torn: false, lamps: 0.8, emergency: 1, headlamps: true },
    set(s) {
      const me = { x: LIFT.x - 0.9, z: LIFT.z + 6 };
      return { things: [s.miner(me, { yaw: 0.5, kit: KIT.harness }), s.miner({ x: LIFT.x + 1.1, z: LIFT.z + 6.4 }, { yaw: -0.4, core: true })],
        orbit: { x: LIFT.x, z: LIFT.z + 6.2, y: 1, yaw: 0.5, pitch: -0.12, dist: 4.4 } };
    },
  },
  {
    id: 'lift', title: 'What the lift wants',
    ask: 'Cells go on the wall behind the cage, richium in the cart, and you call from the box. Could you tell all that without being told? This is the lift for a big crew, with eight sockets. A crew of four has six.',
    view: 'eyes', dials: { sockets: 3, lumps: 0.5, lamps: 1, headlamps: false },
    set(s) {
      const me = { x: LIFT.x + 4.6, z: LIFT.z + 7.4 };
      return { things: [s.miner(me, { yaw: 0.42, lamp: false }), s.miner({ x: LIFT.x + 4, z: LIFT.z - 0.7 }, { yaw: 0, lamp: false, core: true })], pitch: -0.12 };
    },
  },
  {
    id: 'spinners', title: 'Red lights over the gate',
    ask: 'They are dead until the lift is called, and then they turn until it has gone, blackout or not. Do they say that something is coming down? Slide the fog and the spray up, and the room lamps. Too much, too little, too fast?',
    view: 'eyes', dials: { summoned: true, lamps: 0, fog: 0.5, cloud: 0, turning: SPIN.turn, red: SPIN.power, passers: true, headlamps: false },
    set(s) {
      s.fog(0.5, { x: LIFT.x - 1.5, z: LIFT.z + 7 });
      const cross = (z, more) => ({ x: LIFT.x, z: LIFT.z + z, ...more });
      return { things: [s.miner({ x: LIFT.x + 0.6, z: LIFT.z + 12 }, { yaw: 0, lamp: false }), s.miner(cross(5), { lamp: false, pace: 1.9, way: 1 }), s.mimic(cross(7.5), { native: true, pace: 3.2, way: -1 })], pitch: 0.02 };
    },
    play({ stage, values, held }, dt) {
      if (values.passers) for (const t of stage.things.slice(1)) if (t !== held) {
        const x = t.x;
        t.yaw = -t.way * Math.PI / 2;
        stage.walk(t, x + t.way * t.pace * dt, t.z);
        if (Math.abs(t.x - LIFT.x) > 3.4 && (t.x - LIFT.x) * t.way > 0 || Math.abs(t.x - x) < 0.2 * t.pace * dt) t.way *= -1;
      }
    },
    tell(snap, { summoned, cloud }) {
      if (summoned) Object.assign(snap, { lift: LIFT_STATE.called, liftT: 25 });
      if (cloud) snap.mists.push({ x: LIFT.x + 1.6, z: LIFT.z + 6, radius: 2.4, age: 0.75 - 0.6 * cloud });
    },
  },
  {
    id: 'klaxon', title: 'The klaxon', sound: true,
    ask: 'Call the lift, and listen. The klaxon sounds until the hoist takes over, and then the cage lands. Is it often enough, and is it the right loudness? A hunter is running about behind you: can you still tell where, while the horn sounds? The top slider jumps to any moment of the ride.',
    view: 'eyes', dials: { calling: false, ride: 0, blasts: KLAXON.gap, horn: KLAXON.level, stand: 0, prowl: true },
    set(s, _, { stand = 0 } = {}) {
      const [me, hunter] = posts(s, stand);
      return { things: [s.miner(me, { lamp: false }), s.mimic(hunter, { native: true })], pitch: 0.05 };
    },
    play({ stage, values, view, held }, dt) {
      const eta = view?.snap.eta ?? 0, [me, hunter] = stage.things;
      // Somebody has moved the slider, which calls the lift as well.
      if (values.ride !== (me.rode ?? 0)) values.calling = true;
      if (values.calling && eta) {
        if (!values.ride) stage.events.push({ what: 'liftCalled', a: 0, b: 0, ...LIFT });
        const landed = values.ride >= eta;
        values.ride += dt;
        if (!landed && values.ride >= eta) stage.events.push({ what: 'liftHere', a: 0, b: 0, ...LIFT });
        if (values.ride >= DIALS.ride.max) values.calling = false;
      }
      if (!values.calling) values.ride = 0;
      me.rode = values.ride;

      if (!values.prowl || hunter === held || (hunter.rest -= dt) > 0) return;
      const { x, z } = hunter, goal = hunter.run[hunter.leg], [dx, dz] = [goal.x - x, goal.z - z], far = Math.hypot(dx, dz), step = Math.min(far, 5 * dt);
      if (far > 0.05) {
        hunter.yaw = Math.atan2(-dx, -dz);
        stage.walk(hunter, x + dx / far * step, z + dz / far * step);
      }
      const moved = Math.hypot(hunter.x - x, hunter.z - z);
      // It is there, or something is in its way.
      if (moved < step * 0.3 || far <= 0.05) return void Object.assign(hunter, { leg: 1 - hunter.leg, rest: 0.7 });
      if ((hunter.stride += moved) < 0.85) return;
      hunter.stride = 0;
      stage.events.push({ what: 'skitter', a: hunter.slot, b: 0, x: hunter.x, z: hunter.z });
    },
    // The doors are quicker to close than in a match.
    tell(snap, { calling, ride }) {
      if (calling) Object.assign(snap, ride < snap.eta ? { lift: LIFT_STATE.called, liftT: snap.eta - ride } : { lift: LIFT_STATE.open, liftT: DIALS.ride.max - ride });
    },
    dash: (_, snap) => snap,
  },
  {
    id: 'spring', title: 'A spring at the lock', sound: true, trial: Listening,
    ask: 'Wear headphones. Two shells stand behind you, one at each shoulder, and one of them will spring while you work the lock. Can you tell which from the sound alone, and turn to face it in time? Then leave the lock alone and compare. Press Space over the picture to begin, and Escape to stop.',
    view: 'eyes', dials: { order: 1, idle: false, unlit: true },
    set(s) {
      const { me, shells } = lidWithRoom(s);
      return { things: [s.miner(me), ...shells.map((at) => s.mimic(at, { name: 'Shell', set: 1 }))], pitch: me.pitch };
    },
    dash: (_, snap) => snap,
  },
  {
    id: 'pin', title: 'Back to the wall', sound: true, trial: WallTrial,
    ask: 'A hunter is right in front of you. Play once, then say what happened. Try a sidestep, F for your lamp or R and Left mouse for spray. Escape stops the round.',
    view: 'eyes', dials: { unlit: true, headlamps: false },
    set: atWall,
    dash: (_, snap) => snap,
  },
  {
    id: 'props', title: 'Every prop',
    ask: 'Do they look like one set of things, worn by the same mine? Shift while holding one turns it.',
    view: 'round', dials: { tint: 0, lamps: 1, shadows: 1, torch: false, open: false },
    set(s) {
      const props = KINDS.map((_, kind) => s.prop({ ...row(7, 1.55, LIFT.z + (kind < 7 ? 4.4 : 6.9))[kind % 7] }, { kind }));
      return { things: [s.miner({ x: LIFT.x + 6.4, z: LIFT.z + 6 }, { yaw: 1.2, lamp: false }), ...props], orbit: { x: LIFT.x, z: LIFT.z + 5.8, y: 0.6, yaw: 0, pitch: -0.45, dist: 6.8 } };
    },
  },
  {
    id: 'stride', title: 'Crew on the move',
    ask: 'Do the crew move like people in heavy suits? One walks over, stops, turns and runs back, then gets their breath. The other looks about and crouches.',
    view: 'round', dials: { film: 1, lamps: 1, torch: false, headlamps: false },
    set(s) {
      const at = { x: LIFT.x, z: LIFT.z + 4.6 };
      return { things: [s.miner({ x: at.x - 2.6, z: at.z }, { yaw: -Math.PI / 2, act: 0, since: 0 }), s.miner({ x: at.x, z: at.z - 1.7 }, { yaw: Math.PI, home: Math.PI })], orbit: { ...at, y: 0.85, yaw: 0, pitch: -0.14, dist: 4.8 } };
    },
    play({ stage, held, view }, dt) {
      const [m, other] = stage.things, { walk = 0, sprint = 0 } = view?.snap.me ?? {};
      // Rest, cross to the right, rest, turn, run back, get your breath, turn.
      const [does, long] = [['rest', 2.6], ['walk', 9], ['rest', 2.2], ['turn', 0.55], ['run', 9], ['rest', 4.5], ['turn', 0.55]][m.act];
      m.since += dt;
      if (m !== held) {
        const right = m.act < 3, goal = LIFT.x + (right ? 2.6 : -2.6), left = goal - m.x;
        if (does === 'turn') m.yaw = (m.act === 3 ? -1 : 1) * Math.PI / 2 + Math.PI * Math.min(1, m.since / long);
        else if (does !== 'rest') stage.walk(m, m.x + Math.sign(left) * Math.min(Math.abs(left), (does === 'run' ? sprint : walk) * dt), m.z);
        if (m.since > long || does !== 'rest' && does !== 'turn' && Math.abs(left) < 0.03) Object.assign(m, { act: (m.act + 1) % 7, since: 0 });
      }
      other.turns = (other.turns ?? 0) + dt;
      if (other === held) return void (other.home = other.yaw);
      const beat = Math.floor(other.turns / 2.4), goal = other.home + [0, 0.9, 0.9, -0.7, 0, 0][beat % 6];
      other.yaw += (goal - other.yaw) * ease(9, dt);
      other.crouch = beat % 6 === 4;
    },
  },
  {
    id: 'bodies', title: 'Crew and mimics',
    ask: 'Do the suits and the creatures hold up close? Slide Folded to watch one shut itself in.',
    view: 'round', dials: { fold: 0, shell: 0, lamps: 1, torch: false, headlamps: false },
    set(s) {
      const crew = row(3, 1.3, LIFT.z + 4.6).map((at, i) => s.miner({ ...at, x: at.x - 2.6 }, { yaw: Math.PI + (i - 1) * 0.5, crouch: i === 2 }));
      const hive = row(3, 1.9, LIFT.z + 4.8).map((at, i) => s.mimic({ ...at, x: at.x + 2.6 }, { yaw: Math.PI + (i - 1) * 0.4, native: i === 2, folds: i < 2, tint: i }));
      return { things: [...crew, ...hive], orbit: { x: LIFT.x, z: LIFT.z + 5, y: 0.8, yaw: 0, pitch: -0.2, dist: 6.2 } };
    },
  },
];

/** The regions a scene can be moved to. */
export const PLACES = SECTORS.map((name, region) => ({ name, region })).slice(1);
