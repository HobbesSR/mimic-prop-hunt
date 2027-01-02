// The player is always first in the cast. Locations are in mine 1.
// Each instruction is passed by a visible consequence in a real local game.
import { BTN, FOCUS, GRIP, JOB, KIT, LIFT, LIFT_STATE, STATION, TOOL } from '../core.js';
import { aboard } from '../stage.js';
import { wrap } from '../session.js';
import { swingTo, urge } from '../struggle.js';
import { hand } from './hand.js';

const miner = (x, z, yaw, pitch) => ({ x, z, yaw, pitch, mimic: false });
const hunter = (x, z, yaw, look = {}) => ({ x, z, yaw, pitch: -0.21, mimic: true, ...look });
const crate = miner(23.46, 18.57, 1.78, -0.54);
// At the back of a side working, where whoever dug it left their tools.
const stash = miner(85.22, 15.2, -2.01, -0.54);
const chest = { x: 86.44, z: 15.77, handle: 13 };
// Where cells go: one that is lit, one that is dark, and the last one by the lift.
const full = { x: 75.95, z: 33.29, handle: 6 };
const dark = { x: 48.45, z: 70.59, handle: 10 };
const byPress = miner(74.4, 37.4, -0.36, -0.3);
const byPump = { ...miner(44.6, 71, -1.46, -0.2), lamp: true };
const socket = miner(52, 7.77, 0, -0.54);
const pump = { ...miner(46.25, 71.55, Math.PI, -0.3), lamp: true };
const seam = miner(72.3, 12.35, -0.32, -0.53);
const entrance = miner(47.4, 19, -0.27, -0.2);
const cart = { x: 49.35, z: 11.95 };
const callBox = miner(50.74, 12.1, 0, -0.2);
const crimper = miner(56.24, 12.1, -Math.PI / 2, -0.18);
const kitBench = miner(56.7, 28.75, Math.PI / 2, -0.23);
const repairBench = miner(39.66, 29.25, -Math.PI / 2, -0.29);
const valve = { ...miner(74.75, 30.25, -Math.PI / 2, -0.34), lamp: true };
const cutter = hunter(56.21, kitBench.z, kitBench.yaw, { native: true });
const spare = miner(48, 14, 0, 0);
const quarry = miner(44, 14.23, 0, -0.1);
const captor = hunter(44, 15.4, 0, { kind: 0 });
// A dark corner where the headlamp can help, even with no spray.
const den = hunter(31, 49.5, 0, { kind: 0 });
const caught = miner(den.x, den.z - 1.17, 0, -0.1);
const helper = { ...miner(den.x - 0.95, den.z - 2.05, -2.7, -0.3), lamp: false };
const escort = { ...miner(41.3, 11.3, Math.PI + 0.58, -0.24), lamp: true };
const shade = { x: 39.1, z: 19.1 };
// Enter deep shade first. Allow the last few involuntary steps to
// bring the hunter a little closer to the lamp without a flickering cue.
const inShade = (r, limit = 0.15) => !r.body.seared && r.now.me.light < limit;
const copy = hunter(crate.x, crate.z, crate.yaw, { native: true });
const planter = hunter(31.5, 63, Math.PI, { kind: 1, pitch: -0.52 });
// Finish settling before the other actor turns towards this locker.
const locker = hunter(48, 61, 0, { kind: 2, set: 0.999 });
const passer = miner(48, 58.8, 0, -0.24);
// A tagged drill first. Across the mine the same dial answers for a hunter.
const scout = miner(84.42, 12.38, -2.6, -0.23);
const quietCase = 95;
const finder = miner(69.34, 51.56, Math.PI, -0.52);
const decoy = hunter(65.09, 51.49, -1.59, { kind: 2 });

// The one fixture of a kind in a region.
const fixture = (r, what, sector) => r.game.scenery().stations.findIndex(s => s.what === what && s.sector === sector);

function burstPipe(r, ticks) {
  r.game.break(fixture(r, STATION.valve, 1));
  r.rehearse(ticks, 0);
}

// An observer can stage this outside the tutorial list. Leave every tool in the mine.
export const signsTrial = {
  id: 'signs', cast: [{ ...miner(73.2, 27.3, -2.36, -0.12), lamp: true }],
  radius: Infinity,
  prepare: r => burstPipe(r, 420), // Join after the opening radio call about cells.
  steps: [{ passed: r => !r.now.regions[1].burst }],
};

const event = what => r => r.now.events.some(e => e.what === what);
// Slow the hand enough to follow each change of direction.
const work = r => hand(r.now.me.work, 1 / 3);
const pull = (title, hint, passed, target) => ({ key: 'Hold E', title, hint, demo: work, passed, target, guide: lineUp });
const scan = (title, hint, passed, target) => ({
  key: 'Hold right mouse', title, hint, demo: BTN.alt, passed, target, guide: lineUp, signal: 'Scan',
});

// Aim at the same physical feature after a turn, a sidestep or a film seek.
// The locker mark belongs to the staged door, even before anyone has scanned it.
const spot = (object, y) => object && { x: object.x, y, z: object.z };
const lid = scene => spot(scene.props[chest.handle], 0.94);
const checkedChest = r => r.now.events.some(e => e.what === 'scanClear' && e.a === chest.handle);
const gotBearing = r => r.now.me.sweep.tick === r.now.tick && r.now.me.sweep.bearing !== null;
const door = () => spot(locker, 1.45);
const cell = () => spot(full, 1);
const ring = () => spot(dark, 0.72);
const load = () => spot(cart, 0.86);
const partner = (_, view) => spot(view.actors.get(view.snap.actors.find(a => a.held)?.slot), 1.25);
const root = (_, view) => spot(view.snap.clouds.find(c => c.stage), 0.28);
const station = (what, sector, y, offset = 0) => scene => {
  const st = scene.stations.find(s => s.what === what && s.sector === sector);
  return st && { x: st.x + offset * Math.cos(st.yaw), y, z: st.z - offset * Math.sin(st.yaw) };
};
// The handwheel and the kit rack are on opposite sides of the same bench.
const press = station(STATION.kitBench, 1, 1.56, -0.27);
const rack = station(STATION.kitBench, 1, 1.07, 0.27);
const vise = station(STATION.bench, 4, 1.06);
const draw = {
  key: 'R', title: 'Draw your spray', hint: 'Let go of E. Tap R or scroll from the scanner. Wait for the can to come up.',
  demo: BTN.draw, passed: r => r.body.tool === TOOL.spray && r.now.me.job !== JOB.draw,
};
// Look down at what the pick has cut, and take hold of it.
const liftHeap = {
  key: 'E', title: 'Pick up the richium', target: (_, view) => spot(view.snap.heaps[0], 0.055), hint: 'Let go of E, look down at the lumps and tap E. They take both arms.',
  demo(r) {
    const heap = r.now.heaps[0];
    if (!heap) return {};
    const turn = turnTo(r, heap), dip = Math.atan2(-1.37, Math.hypot(r.body.x - heap.x, r.body.z - heap.z)) - r.body.pitch;
    const near = Math.abs(turn) < 0.05 && Math.abs(dip) < 0.05;
    // Let the eye settle on the loose gold before the hands cover it.
    return { yaw: r.body.yaw + turn * 0.12, pitch: r.body.pitch + dip * 0.12, buttons: near && r.since >= 150 ? BTN.use : 0 };
  },
  guide: r => r.now.me.focus === FOCUS.heap ? null : { key: 'Mouse ↓', title: 'Look down for the richium', signal: 'Look down', hint: 'Look down at the lumps in front of the seam.' },
  passed: r => r.now.me.ore > 1,
};
const atCart = r => r.now.me.offer === JOB.deposit || r.now.me.job === JOB.deposit;
const walkToCart = {
  key: 'W', title: 'Bring it home', target: load, hint: 'You can’t run with it. Hold Tab for the map if you lose your way. Walk to the ore cart on its rails, to the right of the gate.',
  demo: { mz: 1, pitch: -0.42 }, delay: 130,
  guide: r => r.recording && r.since < 118
    ? { map: true, pictures: ['plan', 'lift'], key: 'Hold Tab', title: 'Find the Shaft', hint: 'The white arrow is you. Follow the main tunnel down the map to the lift.' } : lookBack(r, cart),
  passed: atCart,
};
const fold = {
  key: 'Space', title: 'Fold into the shell', hint: 'Tap once. Let the legs tuck away until the room goes quiet.',
  demo: BTN.set, passed: r => r.now.me.set === 1,
};
const noCan = r => !r.now.me.charges && r.now.me.job !== JOB.spray ? 'The can is empty. Wait for the target to come into reach before you spray.' : '';
const lostShell = r => r.now.me.set < 1 ? 'Standing up broke the disguise. Stay folded through the last pull.' : '';

function turnTo(r, target) {
  const { x, z, yaw } = r.body;
  const angle = Math.atan2(x - target.x, z - target.z) - yaw;
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function lookBack(r, target) {
  if (!target) return;
  const turn = turnTo(r, target);
  if (Math.abs(turn) < 0.55) return;
  const way = turn > 0 ? 'left' : 'right';
  return { title: r.action.title, key: turn > 0 ? 'Mouse ←' : 'Mouse →', hint: 'Turn ' + way + ' to bring the target back into view.' };
}

// Use the original sight line, even if a learner is now aiming at a
// different prop. Never ask the core which prop is a hunter.
function ahead(start, distance) {
  return { x: start.x - distance * Math.sin(start.yaw), z: start.z - distance * Math.cos(start.yaw) };
}

function lineUp(r) {
  const { me } = r.now;
  if (me.job !== JOB.none) return;
  const start = r.cast[0];
  const point = ahead(start, 1.6);
  const turn = lookBack(r, point);
  if (turn) return turn;
  if (me.offer || r.action.demo === BTN.alt && me.scan >= 0) return;
  if (Math.hypot(r.body.x - point.x, r.body.z - point.z) > 2.3) {
    return { title: r.action.title, key: 'W', hint: 'Step closer until you see the prompt.' };
  }
  if (Math.abs(r.body.pitch - start.pitch) > 0.45) {
    const way = r.body.pitch > start.pitch ? 'down' : 'up';
    return { title: r.action.title, key: r.body.pitch > start.pitch ? 'Mouse ↓' : 'Mouse ↑', hint: 'Look ' + way + ' until you see the prompt.' };
  }
}

// Find the light before walking to it.
const walkTo = cradle => r => {
  const angle = turnTo(r, cradle);
  if (Math.abs(angle) < 0.02) return { mz: 1, pitch: -0.35 };
  const turn = Math.max(-0.026, Math.min(0.026, angle * 0.12));
  return { yaw: r.body.yaw + turn, pitch: r.body.pitch + (-0.35 - r.body.pitch) * 0.08 };
};

// The empty cradle is still lit by the cell in your hands. Turn toward
// the dark aisle, give the eye time to adjust, then show the lamp's beam.
function lightTheAisle(r) {
  if (r.since >= 156) return BTN.lamp;
  const t = Math.min(1, (r.since - 30) / 80);
  const turn = t * t * (3 - 2 * t);
  return { yaw: byPress.yaw + 1.14 * turn, pitch: -0.35 + 0.21 * turn };
}

const at = cradle => r => r.now.me.focus === FOCUS.prop && r.now.me.focusId === cradle.handle;
const approach = (cradle, title, face, walk) => r => {
  if (at(cradle)(r)) return;
  const turn = turnTo(r, cradle);
  if (Math.abs(turn) > 0.28) return { key: turn > 0 ? 'Mouse ←' : 'Mouse →', title: 'Turn ' + (turn > 0 ? 'left' : 'right'), hint: face };
  return { key: 'W', title, hint: walk };
};
const toChest = approach(chest, 'Follow the bearing', 'Turn towards the amber catch on the crate.',
  'Walk towards the crate. Stop when you see the search prompt.');
const toCell = approach(full, 'Approach the blue cell', 'Face the blue cell on its white stand. Keep it in the centre of your view.',
  'Walk toward the glow. Stop when you see the prompt to pull the cell.');
const toRing = approach(dark, 'Find the red ring', 'Face the dim red ring. An empty cradle has one round its rim.',
  'Walk toward the ring. Stop when you see the prompt to seat the cell.');

// A chance to spring while the bud grows. The miner crosses the line
// twice, leaving a trail of footfalls to plant on.
function crossSeam(r) {
  if (r.index !== 2) return;
  const t = r.since;
  const turn = Math.min(1, t / 30) - Math.max(0, Math.min(1, (t - 285) / 52));
  const walking = t >= 30 && t < 207 || t >= 337 && t < 516;
  r.cue(1, { yaw: Math.PI * (turn - 0.5), mz: walking ? 1 : 0 });
}

function budGuide(r) {
  const { incubation, prey } = r.now.me;
  const hint = prey >= 0 ? 'You could spring now, but it would cost the bud. Let them pass.'
    : 'Stay folded. Follow the footsteps. Your gas will eat whatever stands in it: machines, pipes and their benches.';
  return { key: 'Wait', title: 'Growing a bud · ' + Math.floor(incubation * 100) + '%', hint };
}

// The escort uses the same rescue prompt the player gets in Get them out.
function savePartner(r) {
  if (r.index === 1 && r.since >= 60) {
    const close = r.partner().actors.some(a => a.sprayRescue);
    r.cue(1, close ? BTN.fire : { mz: 1 });
  } else r.cue(1, 0);
}

// Swing after the side that gives, or away from the pull. `quick` is how far round in one tick.
const swing = (quick = 0.04) => r => {
  const c = r.now.me.contest;
  if (!c) return 0;
  if (r.body.mimic) r.way = urge(c, true, r.way).way;
  return pullTo(c, r.body, r.body.mimic ? r.way : c.side, quick);
};
const pullTo = (c, body, lean, quick) => {
  const off = wrap(swingTo(c, lean) - body.yaw);
  return { yaw: body.yaw + Math.max(-quick, Math.min(quick, off)), pitch: body.pitch };
};
// The rescuer in the dark. They look only now and then, so somebody who keeps moving loses them.
function pullPartner(r) {
  const { me } = r.partner(), c = me.contest;
  if (r.index !== 1 && r.index !== 2 || r.now.me.grip !== GRIP.grapple) return r.cue(1, 0);
  if (me.job !== JOB.pull) return r.cue(1, r.since > 50 && r.since % 2 ? BTN.use : 0);
  if (!c) return r.cue(1, 0);
  // `seen` is the session's own.
  if (!(r.elapsed < r.rescuer?.until)) r.rescuer = { side: c.side, until: r.elapsed + 45 };
  r.cue(1, pullTo(c, r.partner().actors.find(a => a.slot === r.slots[1]), r.rescuer.side, 0.015));
}

function flee(r) {
  const turn = turnTo(r, shade);
  const title = r.now.me.reeling ? 'Steer the retreat' : 'Get out of the light';
  if (Math.abs(turn) < 0.8) {
    return r.now.me.reeling
      ? { title, key: 'Mouse', hint: 'Turn to face the crew. You’re running backwards, even if you hold W.' }
      : { title, key: 'W', hint: 'Walk into the dim corner. The heat takes a moment to fade.' };
  }
  const key = Math.abs(turn) > 2.75 ? 'S' : turn > 0 ? 'A' : 'D';
  const hint = r.now.me.reeling ? 'You’re running backwards. Steer into the dim corner. The green mist can coat you all over again.'
    : 'Strafe into the dim corner. Let your skin cool down before you shed.';
  return { title, key, hint };
}

function atGate(r) {
  // Preserve the call and skip the long defence in this solo drill.
  const calls = r.events.filter(e => e.what === 'liftCalled');
  r.place([miner(LIFT.x - 1.07, 14.58, -0.04, 0.06)]);
  r.settle(s => s.now.liftT < 2.5);
  r.events = calls;
  r.before = r.now;
}

function bluffGuide(r) {
  const { needle, scanned } = r.now.me;
  if (!scanned) return;
  if (Math.abs(needle) < 1) return { key: 'Release A or D', title: 'Let go', hint: 'Keep the needle in green until the scan finishes.' };
  return { key: needle > 0 ? 'A' : 'D', title: 'Steer into green', hint: 'Let go as the needle reaches the middle.' };
}

// Only a clear scan earns the final reach into the locker.
function investigate(r) {
  const t = r.since;
  if (!r.index) {
    const yaw = Math.PI * (0.45 + 0.55 * Math.min(1, t / 38));
    const mz = t >= 38 && t < 73 ? 1 : 0;
    r.cue(1, { yaw, mz, buttons: t >= 135 ? BTN.alt : 0 });
  } else {
    const input = t < 48 ? {} : hand(r.partner().me.work, 1 / 4);
    r.cue(1, { ...input, yaw: Math.PI });
  }
}

// Let the same root grow in both demonstrations. Place the miner by its foot after it matures.
function growRoot(r, stage) {
  r.settle(s => s.partner().me.incubation === 1);
  r.rehearse(1, 0, BTN.flare);
  r.rehearse(1, 0, 0);
  r.settle(s => s.now.clouds.some(c => c.stage === stage));
  const bud = r.now.clouds.find(c => c.stage);
  const worker = miner(bud.x, bud.z - 1.5, Math.PI, -0.72);
  r.place([{ ...worker, lamp: true }, { ...planter, x: spare.x, z: spare.z }]);
}

const crew = [
  {
    id: 'search', title: 'Check the lid', skill: 'Scan and search',
    intro: 'The lift needs power cells. Some are under closed lids. A hunter can wear the same lid and wait for your hand.',
    cast: [stash], shot: [83.93, 1.5, 16.37, 86.3, 0.7, 15.75],
    steps: [
      scan('Scan the crate', 'A scan costs fuel and time, but keeps your eyes up. Hold until the trace settles. A still hunter can fool it.', checkedChest, lid),
      pull('Slide the bolt', 'Hold E. For each bend, flick the mouse along the arrow or tap the lit key. Release E to look up before the last pull.', event('loot'), lid),
    ],
    failed: r => r.index === 0 && r.now.used[chest.handle] ? 'You reached inside before scanning. Check the crate first, while you can still see the room.' : '',
    end: 'The drill cuts a whole seam without steering. Closed lids can hide harnesses, wrenches and crimpers too. If you already wear a tool, look for the new one at your feet.',
  },
  {
    id: 'sweep', title: 'Follow a gear tag', skill: 'Sweep for gear', opposite: 'lure',
    intro: 'The last crew tagged their drills and power cells. Listen for the reply, follow the dial and check the lid.',
    cast: [scout, { ...decoy, set: 0.999 }], shot: [82.34, 1.93, 14.12, 85.46, 0.84, 13.76],
    steps: [
      { key: 'V', title: 'Listen for a tag', hint: 'Tap V for the nearest gear tag. Read the region and the direction on the dial.',
        demo: BTN.sweep, passed: gotBearing },
      { key: 'W', title: 'Follow the bearing', hint: 'The reply is up ahead. Stop when the crate comes into reach.',
        demo: walkTo(chest), guide: toChest, target: lid, passed: at(chest) },
      { ...scan('Check the crate', 'A hunter can fake a tag. Hold right mouse to check the lid.', checkedChest, lid), guide: toChest },
      { ...pull('Open the case', 'Slide the bolt. Look for Tag matched on the find.', r => r.now.used[chest.handle] && r.body.kit === KIT.drill, lid),
        guide: toChest,
        cut(r) {
          // The scanner recharges on the walk to the next room.
          r.settle(s => s.now.me.sweep.charge === s.now.me.sweep.capacity);
          r.place([finder, { ...decoy, set: 0.999 }]);
          r.rehearse(2, 0, 0);
          r.rehearse(1, 0, BTN.use);
          r.rehearse(1, 0, 0);
          r.settle(s => s.partner().me.lure.focus === 1);
        } },
      { key: 'V', title: 'Sweep the next room', hint: 'The drill is fitted. Tap V again. A miss costs a charge too. Hold Tab to see the search area.',
        demo: BTN.sweep, passed: gotBearing },
      { ...pull('Open the quiet case', 'The reading points elsewhere. Try this amber catch. Bring a lookout on a real shift.',
        r => r.now.me.sweep.boost > 0, scene => spot(scene.props[quietCase], 0.94)),
        delay: 195,
        guide(r) {
          if (r.since < 60) return { key: 'Wait', pictures: ['scan', 'target'], target: false, title: 'Read the dial', hint: 'That tag is off to the side. You won’t know what answered until you look.' };
          if (r.since < 140) return { map: true, pictures: ['target', 'plan'], target: false, key: 'Hold Tab', title: 'Check the wedge', hint: 'It starts where you tapped V. Open the answering lid to see Tag matched, or get caught.' };
          return lineUp(r);
        } },
    ],
    failed(r) {
      if (r.index < 3 && r.now.used[chest.handle]) return 'Sweep first, then check the crate before reaching inside.';
      return r.now.used[quietCase] ? 'Sweep before opening the case. Watch the dial, then try the lid in front of you.' : '';
    },
    end: 'The green cartridge speeds up your suit and adds a sweep if there’s room. The dial above your tool counts down. Another cartridge restarts it.',
  },
  {
    id: 'decoy', title: 'A bad box', skill: 'Expose a mimic', opposite: 'call',
    intro: 'The lift’s missing cells are under shut lids, and so are its hunters. Scan before committing your hands.',
    cast: [passer, locker], shot: [49.65, 1.6, 58.05, 48, 1.14, 60.65],
    prepare(r) {
      r.cast[0].yaw = Math.PI;
      r.cue(1, 0);
    },
    steps: [
      scan('Scan the locker', 'Aim at the locker. Hold until you get a reading.', event('scanMimic'), door),
      { key: 'Left mouse', title: 'Drive it off', target: door, hint: 'The scan exposed a hunter. Spray it before the outline fades.',
        demo: BTN.fire, guide: r => lookBack(r, locker), passed: event('repelled') },
    ],
    failed(r) {
      if (r.now.me.held) return 'That last turn gave it a free grab. Scan the locker before reaching for the bolt.';
      if (!r.index && event('repelled')(r)) return 'You fired on a hunch. This time get a reading before spending spray.';
      return noCan(r);
    },
    end: 'The locker was bait. A hunter can also bluff a clear scan. Stand guard whenever a partner opens a lid.',
  },
  {
    id: 'cell', title: 'Lights out', skill: 'Cell and headlamp',
    intro: 'Take the blue cell for the lift. When the room goes dark, switch on your headlamp.',
    cast: [byPress], shot: [73.28, 1.62, 35.59, 75.94, 0.95, 33.35],
    steps: [
      { key: 'W', title: 'Approach the blue cell', hint: 'Stop when the pull prompt appears.',
        demo: walkTo(full), delay: 50, guide: toCell, target: cell, passed: at(full) },
      { ...pull('Pull the blue cell', 'Keep E down through the last turn. Watch what happens to the lights.', r => r.now.me.core, cell),
        guide: toCell },
      { key: 'F', title: 'Switch on your headlamp', hint: 'Keep the cell. Release E and tap F. Your headlamp, scans and sprints share fuel.',
        demo: lightTheAisle, delay: 30, signal: 'Headlamp', passed: r => r.now.me.lamp && r.now.me.core },
    ],
    failed: r => r.index === 2 && !r.now.me.core ? 'The cell left your hands. Keep it with you and switch on your headlamp.' : '',
    end: 'The machines run on without it. Carry it to a socket by the lift, or to a cradle whose region is dark. Without a harness, drawing spray drops the cell and you can’t run with it. A teammate with a full can makes a good escort.',
  },
  {
    id: 'ore', title: 'Gold in the rock', skill: 'Mine and load ore',
    intro: 'One lump of richium cut. Take another from this seam and carry both to the lift.',
    cast: [seam], radius: 10, shot: [73.64, 1.5, 13.37, 72.53, 0.97, 11.51],
    prepare(r) { r.perform(s => s.now.heaps[0]?.lumps === 1, work); },
    steps: [
      pull('Break out a lump', 'Flick toward each gold crystal or tap the lit key. Keep E down through each strike. The lump falls in front of the seam.', r => r.now.heaps[0]?.lumps > 1, () => spot(ahead(seam, 1.35), 1)),
      { ...liftHeap, cut: r => r.place([entrance]) },
      walkToCart,
      { ...pull('Load the cart', 'Hold E and tip it in. Watch the quota.', event('oreBanked'), load),
        guide: r => atCart(r) ? null : lookBack(r, cart) ?? walkToCart },
      { ...draw, hint: 'Your arms are free again. Let go of E, then tap R or scroll from the scanner.' },
    ],
    failed: r => !r.now.me.charges ? 'The can is dry. Save a charge for when your arms are free.'
      : (r.index === 2 || r.index === 3) && !r.now.me.ore && !event('oreBanked')(r) ? 'You put the richium down. Drawing spray drops it, so keep hold until it’s in the cart.' : '',
    end: 'The cart rides up with you. The lift won’t come until it’s full. One seam is one armful, and anybody can pick up what you cut or drop.',
  },
  {
    id: 'rescue', title: 'Get them out', skill: 'Spray a hunter', opposite: 'retreat',
    intro: 'Your partner is caught. You’ve just put down the pick. Bring the can up first.',
    cast: [seam, quarry, captor],
    shot: [46.2, 1.14, 15.9, 44, 1.06, 14.75],
    prepare(r) {
      r.rehearse(3, BTN.use);
      r.place([escort, quarry, captor]);
      r.rehearse(1, 0, 0, BTN.fire);
    },
    steps: [
      draw,
      { key: 'W', title: 'Close the gap', target: partner, hint: 'Walk toward the red outline. Stop when the prompt names your partner.',
        demo: { mz: 1 }, guide: r => lookBack(r, captor), passed: r => r.now.actors.some(a => a.sprayRescue) },
      { key: 'Left mouse', title: 'Spray the hunter', target: partner, hint: 'Aim low at the red outline. Fire when the prompt names your partner.',
        demo: BTN.fire, guide: r => lookBack(r, captor), passed: r => r.now.events.some(e => e.what === 'freed' && e.b === r.slot) },
    ],
    failed: r => r.now.events.some(e => e.what === 'eaten') ? 'Too late. You can spray during the snare, before the grip tightens.' : noCan(r),
    end: 'Your spray forced the hunter back. Stay together and move while the mist covers the way out.',
  },
  {
    id: 'haul', title: 'Bare hands', skill: 'Pull a friend free', opposite: 'clutch',
    intro: 'Your can is empty. Grab your partner and follow the swing to pull them free.',
    cast: [helper, caught, den], shot: [33.2, 1.14, 50, 31, 1.06, 48.85],
    prepare(r) {
      r.game.spend(r.slot);
      r.rehearse(1, 0, 0, BTN.fire);
      r.settle(s => s.now.me.offer === JOB.pull);
    },
    steps: [
      { key: 'E', title: 'Take hold', target: partner, hint: 'Tap E beside your partner. It takes both hands, and your back is open while you pull.',
        demo: BTN.use, passed: r => r.now.me.job === JOB.pull },
      { key: 'Mouse', title: 'Follow the swing', hint: 'Move the mouse with the arrow. Keep it green to pull your partner free.',
        demo: swing(), passed: r => r.now.events.some(e => e.what === 'freed' && e.b === r.slot),
        guide: r => r.now.me.job === JOB.pull ? null : r.lesson.steps[0] },
    ],
    failed: r => r.now.events.some(e => e.what === 'eaten') ? 'The hunter held on. Follow the arrow as it changes sides. Your headlamp can help.' : '',
    end: 'Follow the swing to break the grip. In the dark, a headlamp on the hunter or a second rescuer makes the pull easier.',
  },
  {
    id: 'lift', title: 'Last cage out', skill: 'Call and board',
    intro: 'The cart is full. You’ve brought home the last cell, and one socket is still showing its lamp.',
    cast: [socket], shot: [53.65, 1.5, 8.17, 52.05, 1.16, 6.48],
    prepare(r) { r.game.lastCell(r.slot); },
    steps: [
      { ...pull('Seat the last cell', 'Hold E and slide the cell down into the socket.', event('coreFed'), () => spot(ahead(socket, 1.35), 0.91)), cut: r => r.place([callBox]) },
      { ...pull('Call the lift', 'Follow the lit arrow. When the clock appears, stop moving and keep E down.', r => r.now.lift === LIFT_STATE.called, station(STATION.lift, 0, 1.28)),
        cut: atGate },
      { key: 'Wait', title: 'At the gate', hint: 'We skipped the defence. In a match you’ll have to hold out while the lift rises.',
        demo: 0, passed: r => r.now.lift === LIFT_STATE.open },
      { key: 'W', title: 'Get inside', hint: 'Go all the way into the cage and stay there until the doors close.',
        demo: r => ({ mz: r.body.z > LIFT.z + 0.5 ? 1 : 0 }), passed: r => r.body.escaped,
        guide: r => aboard(r.body) ? { key: 'Wait', title: 'You’re aboard', hint: 'Hold your ground. The gate closes early once the whole crew is inside.' } : lookBack(r, LIFT) },
    ],
    failed(r) {
      if (!r.index && !r.now.me.core) return 'The lift needs that cell. Keep both hands on it until it drops into the socket.';
      return r.now.outcome ? 'The cage left you behind. Step inside and stay there until the doors close.' : '';
    },
    end: 'You made it out. Only free miners inside the cage escape. Save a shot for a last rescue at the gate.',
  },
];

const workshop = [
  {
    id: 'relight', title: 'Let there be light', skill: 'Relight a room',
    intro: 'Excavation has no cell, so its lamps are dead. An empty cradle has a dim red ring round its rim.',
    cast: [byPump], shot: [44.87, 1.6, 71.19, 47.77, 1, 70.42],
    prepare(r) {
      r.game.gear(r.slot, KIT.none, { core: true });
      r.rehearse(1, 0);
    },
    steps: [
      { key: 'W', title: 'Find the red ring', hint: 'It shows across a dark room, though thick gas smothers it. Stop when the prompt appears.',
        demo: walkTo(dark), delay: 50, guide: toRing, target: ring, passed: at(dark) },
      { ...pull('Seat the cell', 'Hold E and slide the cell down into the cradle.', r => r.now.regions[5].lit, ring), guide: toRing },
    ],
    failed: r => !r.now.me.core && !r.now.regions[5].cell ? 'The cell left your hands. Keep hold of it and put it in the cradle.' : '',
    end: 'Hunters are weaker in the light. The sockets by the lift are cradles too. You can borrow a cell back until someone calls the lift.',
  },
  {
    id: 'kit', title: 'The kit maker', skill: 'Make a kit',
    intro: 'Machines start broken. Take the crimper to make a repair kit. Later, the kit maker can do it for you.',
    cast: [crimper], shot: [55.3, 1.58, 13.5, 57.56, 1.15, 11.6],
    steps: [
      { key: 'E', title: 'Take the crimper', target: station(STATION.crimper, 0, 1.49), hint: 'Tap its peg on the tool wall. You can carry one tool at a time.',
        demo: BTN.use, guide: lineUp, passed: r => r.body.kit === KIT.crimper, cut: r => r.place([kitBench]) },
      { ...pull('Make a repair kit', 'Hold E. Flick toward the matching number or tap Space once per wire. Wait for each pair to light up.', event('kitMade'), press), release: true },
      { key: 'E', title: 'Tap to take a kit', target: rack, hint: 'Tap and release E at the rack. Holding it starts another kit while there’s room.',
        demo: r => r.buttons & BTN.use ? 0 : BTN.use, guide: lineUp, passed: r => r.now.me.parts },
    ],
    end: 'Your crimper can use that kit on a sealed pipe. For a broken machine, set the kit down with Q and bring a wrench.',
  },
  {
    id: 'bench', title: 'Back in one piece', skill: 'Mend a tool',
    intro: 'Your drill is broken. It stays on you, but it won’t cut. Bring it to the repair bench with your hands free. Leave the repair kits on the rack.',
    cast: [repairBench], shot: [38.94, 1.64, 30.62, 40.98, 1.16, 29.25],
    prepare(r) {
      r.game.gear(r.slot, KIT.drill, { broken: true });
    },
    steps: [
      { ...pull('Mend the drill', 'Hold E and match every pair. The bench mends drills, crimpers and harnesses.',
        r => r.body.kit === KIT.drill && !r.body.broken, vise), release: true },
      { key: 'Q', title: 'Set it down', hint: 'With empty hands, Q puts your tool on the floor. Anybody can pick it up with E.',
        demo: BTN.drop, passed: event('toolDropped') },
    ],
    end: 'A partner can take it from here. Each cut wears a drill down. Gas also eats drills, crimpers and harnesses.',
  },
  {
    id: 'repair', title: 'Wake the pump', skill: 'Mend the pump', opposite: 'short',
    intro: 'Nobody has to mend a machine, but the pump fills the spray line. You have the wrench. All you need is a kit from the bench.',
    cast: [kitBench], shot: [57.36, 1.6, 27.44, 55.15, 1.2, 28.82], radius: 6,
    prepare(r) {
      r.game.gear(r.slot, KIT.wrench);
      r.rehearse(1, 0);
    },
    steps: [
      { key: 'E', title: 'Take a repair kit', target: rack, hint: 'Tap E at the rack. Keep your spray holstered or you’ll drop the kit.',
        demo: BTN.use, guide: lineUp, passed: r => r.now.me.parts, cut: r => r.place([pump]) },
      pull('Bridge the leads', 'Follow the dotted arrow. Keep E down as each wire locks in.', event('repaired'), station(STATION.machine, 5, 1.13)),
    ],
    failed: r => r.index && !r.now.me.parts && !event('repaired')(r) ? 'You dropped the kit. Keep your spray holstered until the machine is mended.' : '',
    end: 'The pump feeds the taps, then the tank. Get it running early. A wrench alone can mend either bench.',
  },
  {
    id: 'valve', title: 'Under pressure', skill: 'Mend a pipe',
    intro: 'The burst pipe is draining the tank. You have a crimper and a repair kit. Keep the kit under one arm while you shut the valve.',
    cast: [valve], shot: [73.9, 1.6, 31.6, 75.8, 1.2, 30.25],
    prepare(r) {
      r.game.gear(r.slot, KIT.crimper, { parts: true });
      burstPipe(r, 90);
    },
    steps: [
      { ...pull('Turn the orange wheel', 'Anyone can shut the leak. Hold E and follow the arrows. A wrench halves the turns.', event('sealed'), station(STATION.valve, 1, 1.1)), release: true },
      pull('Splice the pipe', 'Hold E again and join the leads. This spends one repair kit.', event('repaired'), station(STATION.valve, 1, 1.1)),
    ],
    failed: r => !r.now.me.parts ? 'Keep the kit under your arm. Drawing spray drops it.' : '',
    end: 'The line is whole again. A crimper can only mend pipes. A wrench can mend every fixture, including pipes.',
  },
  {
    id: 'isolate', title: 'Save the grid', skill: 'Cut off a short',
    intro: 'The lamps here went out when the cradle broke. Its short is draining every other room too. Stop the sparks first.',
    cast: [{ ...miner(74.65, full.z, -Math.PI / 2, -0.64), lamp: true }], shot: [73.8, 1.6, 34.28, full.x, 1, full.z],
    prepare(r) {
      r.game.break(fixture(r, STATION.receptacle, 1));
      r.rehearse(90, 0);
    },
    steps: [
      pull('Cut off the short', 'Hold E. Flick along each arrow or tap the lit key. Space turns right. The room stays dark until the repair.',
        r => r.now.regions[1].dead && !r.now.regions[1].shorting, () => spot(full, 0.53)),
    ],
    end: 'The sparks have stopped. The rest of the grid can recover. Bring a wrench and a repair kit to get this cradle working again.',
  },
  {
    id: 'prune', title: 'Cut it back', skill: 'Spray a root', opposite: 'root',
    intro: 'This growth is two stages deep. Its gas eats machines, pipes and the cradles that feed the lamps. Two direct shots can kill it.',
    cast: [spare, { ...planter, set: 0.999 }], shot: [33.43, 1.25, 63.47, 31.5, 0.65, 64.84],
    ending: [34.71, 1.57, 65.31, 31.53, 0.64, 64.46], endingSpeed: 3,
    prepare(r) { growRoot(r, 2); },
    steps: [
      { key: 'Left mouse', title: 'Shrink the cluster', target: root, hint: 'Aim at the root and fire once. The mist alone can’t prune it.',
        demo: BTN.fire, passed: event('sporeHit'), guide: r => lookBack(r, r.now.clouds.find(c => c.stage)) },
      { key: 'Left mouse', title: 'Finish the root', target: root, hint: 'Release and click again before the bud starts growing back.',
        demo: BTN.fire, passed: r => r.now.events.some(e => e.what === 'sporeHit' && e.b === 0),
        guide: r => r.now.me.job === JOB.spray ? { key: 'Release left mouse', title: 'Can cycling', hint: 'Let go of left mouse. Wait for the can to show Ready.' } : null },
    ],
    failed(r) {
      const bud = r.now.clouds.find(c => c.stage);
      if (bud && r.now.me.charges < bud.stage && r.now.me.job !== JOB.spray) {
        return 'The growth has more stages than you have shots. Get close and wait for the spore prompt. Put both shots into the root.';
      }
      return '';
    },
    end: 'The fog clears slowly. Spray costs one shot per stage. Use the rock drill on a larger root to save your last shot for a rescue.',
  },
  {
    id: 'drill', title: 'Down to the root', skill: 'Drill a root',
    intro: 'Three stages, only two sprays. This miner found a rock drill under a lid. Look for the spore and drill signs at the foot of the growth.',
    cast: [spare, { ...planter, set: 0.999 }], shot: [33.43, 1.25, 63.47, 31.5, 0.65, 64.84],
    prepare(r) {
      growRoot(r, 3);
      r.game.gear(r.slot, KIT.drill);
    },
    steps: [
      { key: 'Hold E', title: 'Seat the bit', target: root, hint: 'Aim at the foot. The drill spins up once, then takes one stage at a time. Keep holding.',
        demo: BTN.use, guide: lineUp, passed: event('sporeHit') },
      { key: 'Keep holding E', title: 'Cut through the bud', hint: 'Watch the stage count fall. If you let go, your cuts stay but the bit needs to spin up again.',
        demo: BTN.use, delay: 0, guide: lineUp, passed: r => r.now.events.some(e => e.what === 'sporeHit' && !e.b) },
    ],
    end: 'Both sprays saved. Each root stage or lump of ore wears the drill. Gas wears it faster. Watch for the vise by the tool. Refurbish it with one lead before it breaks.',
  },
];

const hive = [
  {
    id: 'copy', title: 'Wear the room', skill: 'Copy and hide',
    intro: 'A bare hunter is quick and burns easily. Steal a shape to lie in wait.',
    cast: [copy, miner(13.2, 21.4, 0, -0.1)], shot: [24.7, 1.25, 16.29, 23.28, 0.72, 18.58],
    change: [25, 0.88, 16.85, 23.38, 0.8, 18.56],
    prepare(r) { r.game.gear(r.slots[1], KIT.harness, { cells: 1, ore: 1 }); },
    direct(r) {
      if (r.now.me.sonar > 0) r.cue(1, { mz: 1 });
    },
    steps: [
      { key: 'E', title: 'Copy the crate', target: () => spot(ahead(copy, 1.35), 0.94), hint: 'Look at a crate and tap E. Your feet root while the new skin grows.',
        demo: BTN.use, guide: lineUp, passed: r => !r.body.native && r.body.kind === 0 && r.now.me.job === JOB.none },
      { key: 'F', title: 'Shut your lid', hint: 'You copied an open crate. Shut it so a miner has a reason to reach inside.',
        demo: BTN.lamp, passed: r => !r.body.used },
      fold,
      { key: 'Right mouse', title: 'Pulse the dark', hidden: true, hint: 'Click from cover. Every miner leaves a still echo, even through rock. They can hear the pulse too.',
        demo: BTN.alt, passed: r => r.now.sonarPrints.length > 0 },
    ],
    failed(r) {
      if (!r.body.native && r.body.kind !== 0) return 'That shape works too. For this drill, copy a wooden crate.';
      if (r.index && r.body.native) return 'You shed the shell. This time fold inside it with Space before you pulse.';
      return '';
    },
    end: 'The echo stays where the wave caught the miner. Gold shows tools and cargo. Listen for the next step to tell where they went.',
  },
  {
    id: 'lure', title: 'Call them over', skill: 'Fake a gear tag', opposite: 'sweep',
    intro: 'A miner is about to sweep. You copied a locker outside the Shaft. Your shut door can answer like a cell or a drill.',
    cast: [decoy, finder], shot: [67.9, 1.43, 50.1, 65.09, 0.95, 51.49],
    direct(r) {
      if (r.index === 3 && r.since >= 70) r.cue(1, { buttons: BTN.sweep, yaw: Math.PI / 2, mz: 1 });
    },
    steps: [
      fold,
      { key: 'E', title: 'Fake a gear tag', hidden: true, hint: 'Once folded, tap E. Keep the door shut while the bar fills.',
        demo: BTN.use, passed: r => r.now.me.calling,
        guide: r => r.buttons & BTN.use ? { key: 'Release E', title: 'Let go of E', hint: 'Now that you’re folded, tap E again to arm the tag.' } : null },
      { key: 'Wait', title: 'Concentrate', hidden: true, hint: 'Stay folded. Turning to listen is safe. Sonar breaks the signal.',
        demo: 0, passed: r => r.now.me.lure.focus === 1 },
      { key: 'Wait', title: 'Listen for a reply', hidden: true, hint: 'Your tag answers on its own when it’s the nearest one. Only you get the ping.',
        demo: 0, passed: r => r.now.me.lure.heard > 0 },
    ],
    failed(r) {
      if (r.body.used) return 'Leave the door shut. A miner needs to believe there’s something inside.';
      if (r.index > 1 && !r.now.me.calling) return 'The tag went quiet. After tapping E, stay folded and save sonar for later.';
      return '';
    },
    end: 'A miner picked up your signal. Listen for their approach. You can wait for the last pull or spring when they turn away.',
  },
  {
    id: 'spring', title: 'Wait for the turn', skill: 'Grab from behind',
    intro: 'A miner looking right at you guards their front. Let them turn away.',
    cast: [hunter(48, 15.54, 0, { kind: 0, set: 0.999 }), spare],
    shot: [46.12, 1.07, 15.51, 48, 0.92, 14.67],
    prepare(r) {
      r.cast[1].yaw = Math.PI;
      r.cue(1, 0);
    },
    direct(r) {
      const t = r.elapsed % 330;
      const turn = Math.max(0, Math.min(1, (t - 135) / 42, (325 - t) / 42));
      r.cue(1, { yaw: Math.PI * (1 - turn) });
    },
    steps: [
      { key: 'Wait', title: 'Watch the helmet', hint: 'Keep your finger off the trigger. The miner turns every few seconds.',
        demo: 0, passed: r => r.now.me.prey >= 0 || r.now.me.job === JOB.spring },
      { key: 'Left mouse', title: 'Catch the exposed back', hint: 'Click when the spring prompt appears. Your legs need time to unfold.',
        demo: r => r.now.me.prey >= 0 ? BTN.fire : 0, passed: r => r.now.me.grip === GRIP.grapple, delay: 24,
        guide(r) {
          if (r.buttons & BTN.fire) return { key: 'Release left mouse', title: 'Let go of left mouse', hint: 'You need a fresh click when their back is turned.' };
          if (r.now.me.prey < 0) return { key: 'Wait', title: 'The miner turned back', hint: 'Wait for another chance. Watch the helmet.' };
        } },
    ],
    failed: r => r.now.me.set < 1 && r.now.me.job !== JOB.spring && !r.now.me.grip
      ? 'You broke cover. Wait in the crate, then click as soon as the miner turns away.' : '',
    end: 'A spring starts with a snare. The miner can still spray before the grip closes. A partner can rescue them even later.',
  },
  {
    id: 'retreat', title: 'Into the shade', skill: 'Shed your shell', opposite: 'rescue',
    intro: 'An exposed back. A second miner with a full can. Watch what a rescue feels like from the other side.',
    cast: [captor, escort, quarry], radius: 8,
    shot: [46.29, 1.58, 16.47, 43.61, 0.88, 14.52],
    change: [41.86, 0.87, 17.22, 39.63, 0.72, 19.51],
    ending: [39.21, 0.83, 16.19, 39.65, 0.88, 19.51],
    direct: savePartner,
    steps: [
      { key: 'Left mouse', title: 'Catch the miner', hint: 'Click to snare the miner facing away from you. Watch their partner.',
        demo: BTN.fire, passed: r => r.now.me.grip === GRIP.snare, guide: r => lookBack(r, quarry) },
      { key: 'Wait', title: 'A rescue is coming', hint: 'The miner on your left has spray. Get ready to steer away from the light.',
        demo: 0, passed: event('repelled') },
      { guide: flee, demo: { mx: -1 }, delay: 28, speed: () => 2, passed: r => inShade(r, 0.12) },
      { key: 'Wait', title: 'Cooling off', hint: 'Stay in the shade. The spray still blocks your powers. Listen for two clicks.',
        demo: 0, speed: () => 3, passed: r => !r.now.me.seized, guide: r => inShade(r) ? null : flee(r) },
      { key: 'R', title: 'Shed the crate', hint: 'Your powers are back. Tap R once. Shedding holds you still for a moment.',
        demo: BTN.draw,
        guide(r) {
          if (!inShade(r)) return flee(r);
          if (r.now.me.job === JOB.shed) return { key: 'Wait', title: 'Slipping free', hint: 'Bare skin is quick in the dark. Light bites harder.' };
        },
        passed: r => r.body.native && inShade(r) },
    ],
    failed(r) {
      if (r.now.me.setting) return 'You folded into the crate. For this escape, stay on your legs and run into the shade.';
      if (r.index < 2 && r.body.native) return 'Keep the shell until you’re clear. First catch the miner.';
      if (r.index === 1 && !r.now.me.grip) return 'The miner slipped away. Hold on until their partner comes to the rescue.';
      return '';
    },
    end: 'Bare hunters move fastest in the dark. Copy a prop with E before your next ambush. Going back into green mist renews the spray.',
  },
  {
    id: 'clutch', title: 'Mine', skill: 'Hold a catch', opposite: 'haul',
    intro: 'They’ve run out of spray, but one of them won’t leave the other. Hold on in the dark.',
    cast: [den, helper, caught], shot: [33.29, 1.58, 50.57, 30.61, 0.88, 48.62],
    prepare(r) { r.game.spend(r.slots[1]); r.game.spend(r.slots[2]); },
    direct: pullPartner,
    steps: [
      { key: 'Left mouse', title: 'Catch the miner', hint: 'Click to snare the miner facing away from you.',
        demo: BTN.fire, passed: r => r.now.me.grip === GRIP.grapple, guide: r => lookBack(r, caught) },
      { key: 'Wait', title: 'Somebody takes hold', hint: 'They have no spray, so they’ll use their hands. You feed at half your pace while they pull.',
        demo: 0, passed: r => !!r.now.me.contest },
      { key: 'Mouse', title: 'Swing them away', hint: 'Swing the mouse away from the side they pull to. When they catch up, swing back the other way.',
        demo: swing(), passed: event('eaten') },
    ],
    failed: r => r.index && event('freed')(r) ? 'They pulled your catch out. Don’t hold still. Keep swinging away from the pull.' : '',
    end: 'The dark is on your side. Drag your fights out of the light, and break what feeds the lamps.',
  },
  {
    id: 'root', title: 'Plant a spore', skill: 'Plant a spore', opposite: 'prune',
    intro: 'Every full disguise starts a fresh bud. Getting up loses it, even when it’s ripe.',
    cast: [planter, miner(38.9, 65.3, -Math.PI / 2, -0.12)],
    shot: [33.36, 1.02, 63.76, 31.5, 0.66, 63.16],
    ending: [30.05, 0.57, 65.56, 31.5, 0.35, 65],
    direct: crossSeam,
    steps: [
      fold,
      { key: 'Right mouse', title: 'Listen while the bud grows', hidden: true, hint: 'Pulse from cover. Standing up loses the bud.',
        demo: BTN.alt, passed: event('sonar') },
      { hidden: true, demo: 0, guide: budGuide, passed: r => r.now.me.incubation === 1,
        speed: r => r.now.me.incubation < 0.94 ? 3 : 1 },
      { key: 'G', title: 'Plant on the floor', hidden: true, hint: 'Aim the ring. Look down to bring it closer. Tap G to plant.',
        demo: BTN.flare, passed: event('planted'),
        guide(r) {
          if (r.now.me.incubation < 1) return budGuide(r);
          if (!r.now.me.site) return { key: 'Mouse', title: 'Find open ground', hint: 'Turn away from walls and equipment until the aiming ring appears.' };
          if (r.buttons & BTN.flare) return { key: 'Release G', title: 'Let go of G', hint: 'The bud is ripe now. Tap G again to plant it.' };
        } },
    ],
    failed(r) {
      if (r.body.native) return 'Shedding the shell cost you the bud. Stay folded until you plant it.';
      return r.now.me.job === JOB.spring || r.now.me.grip ? 'A grab costs the bud. Let the miner pass and plant on their route.' : '';
    },
    end: 'The root grows on its own. Stay folded to earn another bud. Space your roots apart to cover different routes.',
  },
  {
    id: 'short', title: 'Cut the supply', skill: 'Wreck a bench', opposite: 'repair',
    intro: 'Your claws can’t get into a machine, but every machine is mended with a kit, and every kit comes from this bench.',
    cast: [cutter, spare], shot: [54.78, 1.12, 31.14, 55.41, 0.85, 28.71],
    prepare(r) { r.settle(s => !s.now.sabotage); },
    steps: [
      { key: 'Hold E', title: 'Tear up the bench', target: press, hint: 'Keep facing the bench and hold E until it gives.',
        demo: BTN.use, guide: lineUp, passed: r => r.now.shop.press.broken },
    ],
    end: 'The rack stays shut until the wrench arrives. Watch for kits already in their hands. While your claws rest, plant a spore by a machine.',
  },
  {
    id: 'call', title: 'The last pull', skill: 'Bluff a scan', opposite: 'decoy',
    intro: 'This time you’re the locker. They need what’s in the boxes. Beat the scan and let them open you.',
    cast: [locker, { ...passer, z: 56.95, yaw: Math.PI * 0.45 }], shot: [51.09, 1.5, 59.49, 48, 1.05, 59.1],
    direct: investigate,
    steps: [
      { key: 'A or D', title: 'Bluff the scan', hint: 'Hold A or D until the needle reaches green. Let go and correct any drift. Stay folded.',
        guide: bluffGuide, speed: r => r.now.me.scanned ? 0.5 : 1,
        demo(r) {
          const { scanned, needle } = r.now.me;
          return { mx: scanned && Math.abs(needle) > 0.3 ? -Math.sign(needle) : 0 };
        },
        passed: event('bluffed') },
      { key: 'Wait', title: 'Let them finish', hint: 'Stay folded. Follow the latch bar and let the miner make the last pull.',
        demo: 0, passed: r => r.now.events.some(e => e.what === 'grapple' && e.b === 100 + r.slot) },
    ],
    failed: r => event('scanMimic')(r) ? 'They read your pulse. Hold A to move left or D to move right. Let go inside the green band.' : lostShell(r),
    end: 'They opened the trap themselves. The grip locked at once. Watch the other miners for a rescue spray.',
  },
];

export const courses = { miner: crew, workshop, mimic: hive };
export const lessons = Object.values(courses).flat();
