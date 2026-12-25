// What the test bed can show. A scene is one entry in SCENES: add one to ask a question, delete it
// once the question is settled. Nothing else names them.
import { KINDS, KIT, LIFT, ORE_CAP, STATION } from '../core.js';
import { SECTORS } from '../regions.js';
import { ease } from '../session.js';

/**
 * A scene can use any of these by naming it under `dials`, with where it starts. `max` makes a slider
 * and leaving it out makes a switch. `turn(value, bench)` does the work, every frame. `bench` holds
 * the `stage`, the `renderer` and its `shared` uniforms, the `region` and all the `values`.
 */
export const DIALS = {
  lamps: { label: 'Room lamps', max: 1, turn: (v, { stage, region }) => { stage.power[region] = v; } },
  emergency: { label: 'Red emergency lamps', max: 1, turn: (v, { stage }) => { stage.power[6] = v; } },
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
  torn: { label: 'Harness torn', turn: (v, { stage }) => { stage.me.torn = v; } },
  heap: { label: 'Richium on the floor', max: ORE_CAP, step: 1, turn: (v, { stage }) => { if (stage.pile) stage.game.heap(stage.pile.x, stage.pile.z, v); } },
  works: { label: 'Machine broken', turn: (v, { stage, region }) => { stage.wreck(stage.fixture(STATION.machine, region).station, v); } },
  leak: { label: 'Green mist from the pipe', max: 1, turn: (v, { stage, region }) => { stage.wreck(stage.fixture(STATION.valve, region).station, v > 0, v); } },
  fog: { label: 'Amber fog from a spore', max: 1, turn: (v, { stage }) => { stage.fog(v); } },
  bare: { label: 'Without a shell', turn: (v, { stage }) => { stage.me.native = v; } },
  fold: { label: 'Folded', max: 1, turn: (v, { stage }) => { for (const t of stage.things) if (t.folds) t.set = v; } },
  shell: { label: 'Shell', max: KINDS.length - 1, step: 1, show: (v) => KINDS[v].name, turn: (v, { stage }) => { for (const t of stage.things) if (t.folds) t.kind = v; } },
  open: { label: 'Lids open', turn: (v, { stage }) => { for (const t of stage.things) if (t.what === 'prop') t.used = v; } },
  tint: { label: 'Paint', max: 3, step: 1, show: (v) => v + 1, turn: (v, { stage }) => { for (const t of stage.things) if (t.what === 'prop') t.tint = v; } },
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

/**
 * - `ask`: the question, in the words of whoever has to answer it.
 * - `view`: `eyes` looks as a player would, `round` circles a point. Either can be changed on the page.
 * - `region`: where it starts. Leave it out and the scene cannot be moved to another.
 * - `set(stage, region)`: who and what is there. The first thing is whoever is looking, so a mimic
 *   there gives a hunter's sight. `orbit` says where to circle.
 * - `play(bench, dt)`: anything that moves. Optional.
 */
export const SCENES = [
  {
    id: 'shadows', title: 'Leaning shadows',
    ask: 'Do the props sit on the floor? Shadows should lean away from the lamps and go out with them. One prop here is a mimic: does its shadow give it away? Drag the miner about and watch theirs.',
    view: 'round', region: 2, dials: { lamps: 1, emergency: 0.4, shadows: 1, gloom: 1 },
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
    view: 'eyes', region: 3, dials: { lamps: 0, emergency: 0.4, headlamps: true, gloom: 1 },
    set(s, region) {
      const at = s.find(region, (p) => Math.min(s.room(p.x, p.z), 1.5) * 4 + s.crowd(p.x, p.z, 6)), t = s.longest(at);
      return { things: [s.miner(at, { yaw: t + Math.PI }), s.miner(s.beside(at, 5, t - 0.5), { yaw: t + 2.4 }), s.mimic(s.beside(at, 9, t + 0.12), { native: true, yaw: t })] };
    },
  },
  {
    id: 'lamp', title: 'The headlamp',
    ask: 'Still too wide, too bright or too far? Slide it to where you like it. Then run the fuel down: does a dying lamp worry you?',
    view: 'eyes', region: 3, dials: { width: DIALS.width.game, reach: DIALS.reach.game, power: DIALS.power.game, fuel: 100, lamps: 0, emergency: 0.4 },
    set(s, region) {
      const at = s.find(region, (p) => Math.min(s.room(p.x, p.z), 1.2) * 4 + s.crowd(p.x, p.z, 7)), t = s.longest(at), friend = s.beside(at, 4.5, t + 0.55);
      return { things: [s.miner(at, { yaw: t + Math.PI }), s.miner(friend, { yaw: t + Math.PI + 0.5 }), s.mimic(s.beside(at, 7, t - 0.15), { kind: 0, yaw: t })], pitch: -0.12 };
    },
  },
  {
    id: 'gleam', title: 'A light of its own',
    ask: 'Your lamp is out. One bare mimic and one in a locker stand ahead of you. Can you see them, and should you? Turn their glow down until they are as hard to find as you want, then try it with your lamp on.',
    view: 'eyes', region: 3, dials: { gleam: 1, headlamps: false, lamps: 0, emergency: 0.4 },
    set(s, region) {
      const at = s.find(region, (p) => Math.min(s.room(p.x, p.z), 1.2) * 4 + s.crowd(p.x, p.z, 7)), t = s.longest(at);
      return { things: [s.miner(at, { yaw: t + Math.PI, lamp: false }), s.mimic(s.beside(at, 5, t - 0.3), { native: true, yaw: t + 0.5 }), s.mimic(s.beside(at, 8, t + 0.25), { kind: 2, yaw: t - 0.4 })], pitch: -0.1 };
    },
  },
  {
    id: 'hurt', title: 'Where light hurts',
    ask: 'As a mimic, can you tell at a glance which ground will hurt? Walk from dark to light and check yourself against the number. Drag the miner about.',
    view: 'eyes', region: 1, dials: { lamps: 0.8, emergency: 0.4, headlamps: true, told: true, bare: true },
    set(s, region) {
      const at = s.find(region, edge(s, 0.06), 1), t = toward(s, at, 1);
      const crew = s.beside(at, 6.5, t + 0.6);
      return { things: [s.mimic(at, { yaw: t + Math.PI }), s.miner(crew, { yaw: s.facing(crew, s.beside(at, 4, t)) })], pitch: -0.2 };
    },
  },
  {
    id: 'paint', title: 'Orange paint',
    ask: 'Orange that does no harm goes pale near a mimic, so it is not mistaken for light. Is that too washed out? Slide it to where you like it.',
    view: 'eyes', region: 1, dials: { paint: 1, lamps: 0.55, emergency: 0.4, bare: true },
    set(s, region) {
      const at = s.find(region, (p) => edge(s, 0.15)(p) + 0.15 * s.crowd(p.x, p.z, 5), 1), t = toward(s, at, -0.5);
      return { things: [s.mimic(at, { yaw: t + Math.PI })], pitch: -0.15 };
    },
  },
  {
    id: 'sight', title: 'Dark sight',
    ask: 'Does the dark feel like a power, rather than a brighter room? Watch it open as you leave the light, and shut when the miner turns a lamp on you.',
    view: 'eyes', region: 4, dials: { lamps: 0, emergency: 0.4, headlamps: true, bare: true },
    set(s, region) {
      const at = s.find(region, (p) => s.crowd(p.x, p.z, 7) - 12 * s.glare(p.x, p.z)), t = s.longest(at), crew = s.beside(at, 8, t + 0.25);
      return { things: [s.mimic(at, { yaw: t + Math.PI }), s.miner(crew, { yaw: t + 1.2 })], pitch: -0.2 };
    },
  },
  {
    id: 'sonar', title: 'Sonar',
    ask: 'Folded, you see by sound. Is the pulse worth waiting for: far enough, quick enough, often enough? Compare it with footsteps alone.',
    view: 'eyes', dials: { steps: true, gap: null },
    set(s) {
      // Down the trunk, where a sound has the furthest to go.
      const at = s.beside({ x: LIFT.x, z: LIFT.z + 15 }, 0.3, 0), t = s.longest(at, 40);
      const crew = [[5, 1.0], [11, -1.0], [18, 0.4]].map(([far, side], i) => s.miner({ x: at.x + Math.sin(t) * far + Math.cos(t) * side, z: at.z + Math.cos(t) * far - Math.sin(t) * side }, { lamp: false, walks: { t, from: null, phase: i * 0.6, stride: 0 } }));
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
    view: 'eyes', region: 5, dials: { lamps: 1, emergency: 0.4, headlamps: false },
    set(s, region) {
      const pump = s.fixture(STATION.machine, region), me = s.beside(pump, 6, pump.yaw, 0.9);
      return { things: [s.miner(me, { yaw: s.facing(me, pump), lamp: false }), s.miner(s.beside(pump, 2.4, pump.yaw + 0.8, 0.35), { yaw: pump.yaw, kit: KIT.wrench, lamp: false })], pitch: 0.02 };
    },
  },
  {
    id: 'machine', title: 'Broken down',
    ask: 'You have the wrench on and a repair kit in your arms. Can you tell from the plate over its console that the machine has stopped, and what it takes to mend? Does the kit in your hands leave you enough to see by? Switch the breakdown off to compare.',
    view: 'eyes', region: 1, dials: { works: true, lamps: 0, emergency: 0.8, headlamps: true },
    set(s, region) {
      const at = s.fixture(STATION.machine, region), me = s.beside(at, 3.6, at.yaw, 0.35);
      const friend = s.beside(at, 3.2, at.yaw + 0.9, 0.35);
      return { things: [s.miner(me, { yaw: s.facing(me, at), kit: KIT.wrench, parts: true }), s.miner(friend, { yaw: s.facing(friend, at) + 0.4, kit: KIT.crimper })], pitch: -0.12 };
    },
  },
  {
    id: 'burst', title: 'Two kinds of fog',
    ask: 'Green mist from a burst pipe is spray, and on the crew’s side. Amber fog from a spore eats their machines and pipes. Can you tell which is which in the dark, and with your lamp on? Slide one down to see the other alone.',
    view: 'eyes', region: 2, dials: { leak: 1, fog: 1, lamps: 0.3, emergency: 0.6, headlamps: true },
    set(s, region) {
      const at = s.fixture(STATION.valve, region), me = s.beside(at, 5.5, at.yaw, 0.35), root = s.beside(me, 5, s.longest(me), 0.5);
      s.fog(1, root);
      return { things: [s.miner(me, { yaw: s.facing(me, at) }), s.miner(s.beside(at, 2.2, at.yaw + 0.5, 0.35), { yaw: at.yaw })], pitch: -0.1 };
    },
  },
  {
    id: 'cradle', title: 'Somewhere for a cell',
    ask: 'A region is out, and you have to find its empty cradle. It has a dim red ring round its rim. In the dark and in light fog you should be able to see it from outside the room. Slide the fog all the way up, and it should be hard to make out even a few steps away.',
    view: 'eyes', region: 5, dials: { carry: false, fog: 0, lamps: 0, emergency: 0.4, headlamps: true },
    set(s, region) {
      const cradle = s.cradle(region);
      const t = s.longest(cradle, 13), me = s.beside(cradle, 11, t);
      s.game.cell(cradle.handle, false);
      s.fog(0, s.beside(cradle, 3, t));
      return { things: [s.miner(me, { yaw: s.facing(me, cradle) })], pitch: -0.05 };
    },
  },
  {
    id: 'armful', title: 'An armful of richium',
    ask: 'What is cut falls to the floor, and has to be carried. Does the miner look loaded, and can you tell from across the room how much they have? Does the richium on the floor look like something to pick up? Look through their eyes too: it should fill your arms and still let you see where you’re going.',
    view: 'round', region: 5, dials: { armful: ORE_CAP, heap: 2, lamps: 0.7, emergency: 0.4, headlamps: true },
    set(s, region) {
      const at = s.find(region, (p) => -s.crowd(p.x, p.z, 3) + s.glare(p.x, p.z), 1.4), t = s.longest(at);
      s.pile = s.beside(at, 1.5, t + 0.5);
      return { things: [s.miner(at, { yaw: t + Math.PI }), s.miner(s.beside(at, 3.4, t - 0.5), { yaw: t - 0.5 })], pitch: -0.15, orbit: { ...at, y: 0.8, yaw: t + 0.4, pitch: -0.25, dist: 4 } };
    },
  },
  {
    id: 'harness', title: 'The haul harness',
    ask: 'Whoever has the harness carries two loads on their back with both hands free. Can you tell from across the room that this is the one to follow, or to catch? Then tear it: is it plain that it’s broken and still on them? The other miner has one cell the hard way.',
    view: 'round', dials: { cells: 1, lumpsOn: ORE_CAP, torn: false, lamps: 0.8, emergency: 0.4, headlamps: true },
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
