// The player is always first in the cast. Locations are in mine 1.
// Each instruction is passed by a visible consequence in a real local game.
import { BTN, FOCUS, GRIP, JOB, KIT, LIFT, LIFT_STATE, TOOL } from '../core.js';
import { aboard } from '../stage.js';
import { atCall, callAge, callPeriod, fieldCalls } from '../workshop.js';
import { hand } from './hand.js';

const miner = (x, z, yaw, pitch) => ({ x, z, yaw, pitch, mimic: false });
const hunter = (x, z, yaw, look = {}) => ({ x, z, yaw, pitch: -0.21, mimic: true, ...look });
const toolbox = miner(10.661, 51.573, 0, -0.54);
const cradle = { x: 14.46, z: 50.05 };
const seam = miner(30.92, 61.65, 0, -0.53);
const entrance = miner(48, 19, -0.43, -0.2);
const desk = { x: 51.3, z: 11.7 };
const wrench = miner(56.24, 12.1, -Math.PI / 2, -0.18);
const valve = miner(63.8, 70.7, 3.12, -0.34);
const press = miner(56.68, 37.41, 1.26, -0.33);
const cutter = hunter(press.x, press.z, press.yaw, { native: true });
const spare = miner(48, 14, 0, 0);
const quarry = miner(44, 14.23, 0, -0.1);
const captor = hunter(44, 15.4, 0, { kind: 0 });
const escort = { ...miner(41.3, 11.3, Math.PI + 0.58, -0.24), lamp: true };
const shade = { x: 39.1, z: 19.1 };
// Enter deep shade first. Allow the last few involuntary steps to
// bring the hunter a little closer to the lamp without a flickering cue.
const inShade = (r, limit = 0.15) => !r.body.seared && r.now.me.light < limit;
const copy = hunter(80.369, 62.639, -0.879, { native: true });
const planter = hunter(31.5, 63, Math.PI, { kind: 1, pitch: -0.52 });
// Finish settling before the other actor turns towards this locker.
const locker = hunter(48, 61, 0, { kind: 2, set: 0.999 });
const passer = miner(48, 58.8, 0, -0.24);

const event = what => r => r.now.events.some(e => e.what === what);
// Slow the hand enough to follow each change of direction.
const work = r => hand(r.now.me.work, 1 / 3);
const pull = (title, hint, passed) => ({ key: 'Hold E', title, hint, demo: work, passed, guide: lineUp });
const scan = (title, hint, passed) => ({ key: 'Hold right mouse', title, hint, demo: BTN.alt, passed, guide: lineUp });
const draw = {
  key: 'R', title: 'Draw your spray', hint: 'Let go of E. Tap R and wait for the can to come up.',
  demo: BTN.draw, passed: r => r.body.tool === TOOL.spray && r.now.me.job !== JOB.draw,
};
const backToShaft = {
  ...draw, key: 'Tab · R', title: 'Find the route home',
  hint: 'Release E. Hold Tab to find the Shaft at the bottom of the map. Tap R to draw spray for the trip.',
  delay: 210,
  guide(r) {
    if (!r.recording) return;
    if (r.since >= 138) return draw;
    return { map: true, key: 'Hold Tab', title: 'Find the Shaft', hint: 'The white arrow is you. Follow the main tunnel down the map to the yellow lift console.' };
  },
  cut: r => r.place([entrance]),
};
const atDesk = r => r.now.me.offer === JOB.deposit || r.now.me.job === JOB.deposit;
const walkToDesk = {
  key: 'W', title: 'Back at the Shaft', hint: 'Walk to the yellow console to the right of the gate. Stop when it offers to bank your load.',
  demo: { mz: 1 }, guide: r => lookBack(r, desk), passed: atDesk,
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
  return { title: r.action.title, key: 'Mouse', hint: 'Turn ' + way + ' to bring the target back into view.' };
}

// Use the original sight line, even if a learner is now aiming at a
// different prop. Never ask the core which prop is a hunter.
function lineUp(r) {
  const { me } = r.now;
  if (me.job !== JOB.none) return;
  const start = r.cast[0];
  const point = { x: start.x - 1.6 * Math.sin(start.yaw), z: start.z - 1.6 * Math.cos(start.yaw) };
  const turn = lookBack(r, point);
  if (turn) return turn;
  if (me.offer || r.action.demo === BTN.alt && me.scan >= 0) return;
  if (Math.hypot(r.body.x - point.x, r.body.z - point.z) > 2.3) {
    return { title: r.action.title, key: 'W', hint: 'Step closer until you see the prompt.' };
  }
  if (Math.abs(r.body.pitch - start.pitch) > 0.45) {
    const way = r.body.pitch > start.pitch ? 'down' : 'up';
    return { title: r.action.title, key: 'Mouse', hint: 'Look ' + way + ' until you see the prompt.' };
  }
}

// Pick up where the toolbox scene ended. Find the light before walking.
function findCell(r) {
  const angle = turnTo(r, cradle);
  if (Math.abs(angle) < 0.02) return { mz: 1, pitch: -0.35 };
  const turn = Math.max(-0.026, Math.min(0.026, angle * 0.12));
  return { yaw: r.body.yaw + turn, pitch: r.body.pitch + (-0.35 - r.body.pitch) * 0.08 };
}

const atCradle = r => r.now.me.focus === FOCUS.prop && r.now.me.focusId === 1;
function approach(r) {
  if (atCradle(r)) return;
  const turn = turnTo(r, cradle);
  if (Math.abs(turn) > 0.28) return {
    key: 'Mouse', title: 'Turn ' + (turn > 0 ? 'left' : 'right'),
    hint: 'Face the blue cell on its white stand. Keep it in the centre of your view.',
  };
  return {
    key: 'W', title: 'Approach the blue cell', hint: 'Walk toward the glow. Stop when you see the prompt to pull the cell.',
  };
}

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
    : 'Stay folded. Follow the footsteps. Where the miner walks, your gas will eat their tools.';
  return { title: 'Growing a bud · ' + Math.floor(incubation * 100) + '%', hint };
}

// The escort uses the same rescue prompt the player gets in Get them out.
function savePartner(r) {
  if (r.index === 1 && r.since >= 60) {
    const close = r.partner().actors.some(a => a.sprayRescue);
    r.cue(1, close ? BTN.fire : { mz: 1 });
  } else r.cue(1, 0);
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
  if (Math.abs(needle) < 1) return { title: 'Let go', hint: 'Keep the needle in green until the scan finishes.' };
  return { key: needle > 0 ? 'A' : 'D', title: 'Steer into green', hint: 'Let go as the needle reaches the middle.' };
}

// Wait for the double click at this locker. Switching the transmitter
// on and off between beats gives the listening miner nothing to follow.
function heardCall(r) {
  if (!r.now.me.calling) return false;
  const beats = [];
  fieldCalls({ snap: r.now, events: beats }, r.before);
  const clicked = beats.some(e => e.b === 1 && e.x === r.body.x && e.z === r.body.z);
  return clicked && !!atCall(r.partner(), r.body);
}

// Only a clear scan earns the final reach into the locker.
function investigate(r) {
  const t = r.since;
  if (!r.index) return;
  if (r.index === 1) {
    const yaw = Math.PI * (0.45 + 0.55 * Math.min(1, t / 38));
    const mz = t >= 38 && t < 73 ? 1 : 0;
    r.cue(1, { yaw, mz, buttons: t >= 135 ? BTN.alt : 0 });
  } else {
    const input = t < 48 ? {} : hand(r.partner().me.work, 1 / 4);
    r.cue(1, { ...input, yaw: Math.PI });
  }
}

const crew = [
  {
    id: 'key', title: 'Check the lid', skill: 'Scan and search',
    intro: 'Each lit region hides a key. A closed lid could have teeth.',
    cast: [toolbox], shot: [12.12, 1.42, 51.93, 10.66, 0.8, 50.32],
    steps: [
      scan('Read the toolbox', 'Keep the cross on the lid until the scan finishes.', r => r.now.events.some(e => e.what === 'scanClear' && e.a === 63)),
      pull('Slide the bolt', 'Follow the lit path with the mouse or arrow keys. Let go of E to pull out.', event('keyFound')),
    ],
    failed: r => r.index === 0 && r.now.used[63] ? 'You reached inside before scanning. Check the toolbox first, while you can still see the room.' : '',
    end: 'The crew shares that key. Now any miner can take the cell from the blue cradle in this region.',
  },
  {
    id: 'cell', title: 'Lights out', skill: 'Carry a cell by headlamp',
    intro: 'The key fits this cradle. Its cell powers the whole room.',
    cast: [toolbox], shot: [13.26, 1.62, 53.52, 12.65, 1.01, 50.54],
    prepare(r) {
      r.perform(s => s.now.used[63], work);
      r.place([toolbox]);
    },
    steps: [
      { key: 'W', title: 'Approach the blue cell', hint: 'Stop when the pull prompt appears.',
        demo: findCell, delay: 50, guide: approach, passed: atCradle },
      { ...pull('Pull the blue cell', 'Keep E down through the last turn. Watch what happens to the lights.', r => r.now.me.core),
        guide: approach },
      { key: 'F', title: 'Light your way out', hint: 'Release E and tap F. Your lamp and your sprint share fuel.',
        demo: BTN.lamp, passed: r => r.now.me.lamp && r.now.me.core },
    ],
    failed: r => r.index === 2 && !r.now.me.core ? 'The cell left your hands. Keep it with you and switch on your headlamp.' : '',
    end: 'Carry the cell to the yellow console. Drawing spray drops it. A teammate with a full can makes a good escort.',
  },
  {
    id: 'ore', title: 'Gold in the rock', skill: 'Mine, rearm and bank richium',
    intro: 'One piece of richium in your pack. Take the last one from this seam and bring both to the lift.',
    cast: [seam], radius: 10, shot: [32.22, 1.46, 61.65, 30.9, 0.97, 60.45],
    prepare(r) { r.perform(s => s.now.me.ore === 1, work); },
    steps: [
      pull('Break the last cluster', 'Guide the pick onto each gold crystal with the mouse or arrow keys.', r => r.now.me.ore > 1),
      backToShaft,
      walkToDesk,
      { ...pull('Bank the richium', 'Rest the needle inside the green stripe. Watch the quota and the spray refills.', event('oreBanked')),
        guide: r => atDesk(r) ? null : lookBack(r, desk) ?? walkToDesk },
    ],
    failed: r => r.index < 2 && !r.now.me.charges ? 'The can is dry. Save a charge so you can draw it after mining.' : '',
    end: 'Your load counts toward the quota and stocked a refill in the green cabinet. Bank early. The cabinet needs power.',
  },
  {
    id: 'valve', title: 'Under pressure', skill: 'Take a wrench and stop a leak',
    intro: 'Gas eats tools and drains the grid. Pick your job at the tool wall.',
    cast: [wrench], shot: [55.4, 1.58, 13.65, 57.56, 1.15, 12.3],
    steps: [
      { key: 'E', title: 'Borrow the line wrench', hint: 'Tap the wrench peg. We’ll cut straight to the leak in Excavation.',
        demo: BTN.use, guide: lineUp, passed: r => r.body.kit === KIT.wrench, cut: r => r.place([valve]) },
      pull('Turn the orange wheel', 'Hold E and steer through each turn. The wrench shortens the job.', event('sealed')),
    ],
    end: 'The pipe is shut for good. Sealing a powered line earns an extra spray. Anyone can do the work by hand.',
  },
  {
    id: 'repair', title: 'Back on line', skill: 'Splice a damaged circuit', opposite: 'short',
    intro: 'A hunter cut this machine. The key won’t free its cell while the line is dead.',
    cast: [spare, cutter], shot: [56.86, 1.5, 34.82, 55.76, 1, 37.1],
    prepare(r) {
      r.settle(s => !s.now.sabotage);
      r.perform(s => s.now.fault >= 0, 0, BTN.use);
      r.place([press, { ...cutter, x: spare.x, z: spare.z }]);
    },
    steps: [
      pull('Join the leads', 'Steer each loose end to its numbered socket and hold it there until it catches.', event('repaired')),
    ],
    end: 'Power restored. A wrench bridges all the leads at once. A real amber case in the same region also clears the fault.',
  },
  {
    id: 'prune', title: 'Cut it back', skill: 'Kill a growing spore', opposite: 'root',
    intro: 'This growth is two stages deep. The gas eats tools and drains the grid. Two direct shots can kill it.',
    cast: [spare, { ...planter, set: 0.999 }], shot: [33.43, 1.25, 63.47, 31.5, 0.65, 64.84],
    ending: [34.71, 1.57, 65.31, 31.53, 0.64, 64.46], endingSpeed: 3,
    prepare(r) {
      r.settle(s => s.partner().me.incubation === 1);
      r.rehearse(1, 0, BTN.flare);
      r.rehearse(1, 0, 0);
      r.settle(s => s.now.clouds.some(c => c.stage === 2));
      r.place([miner(planter.x, planter.z, planter.yaw, -0.46), { ...planter, x: spare.x, z: spare.z }]);
    },
    steps: [
      { key: 'Left mouse', title: 'Shrink the cluster', hint: 'Aim at the root and fire once. The mist alone can’t prune it.',
        demo: BTN.fire, passed: event('sporeHit'), guide: r => lookBack(r, r.now.clouds.find(c => c.stage)) },
      { key: 'Left mouse', title: 'Finish the root', hint: 'Release and click again before the bud starts growing back.',
        demo: BTN.fire, passed: r => r.now.events.some(e => e.what === 'sporeHit' && e.b === 0),
        guide: r => r.now.me.job === JOB.spray ? { title: 'Can cycling', hint: 'Let go of left mouse. Wait for the can to show Ready.' } : null },
    ],
    failed(r) {
      const bud = r.now.clouds.find(c => c.stage);
      if (bud && r.now.me.charges < bud.stage && r.now.me.job !== JOB.spray) {
        return 'The growth has more stages than you have shots. Get close and wait for the spore prompt. Put both shots into the root.';
      }
      return '';
    },
    end: 'The gas clears gradually. Each stage needs its own shot, so catching a bud early saves spray.',
  },
  {
    id: 'rescue', title: 'Get them out', skill: 'Draw and rescue', opposite: 'retreat',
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
      { key: 'W', title: 'Close the gap', hint: 'Walk toward the red outline. Stop when the prompt names your partner.',
        demo: { mz: 1 }, guide: r => lookBack(r, captor), passed: r => r.now.actors.some(a => a.sprayRescue) },
      { key: 'Left mouse', title: 'Spray the hunter', hint: 'Aim low at the red outline. Fire when the prompt names your partner.',
        demo: BTN.fire, guide: r => lookBack(r, captor), passed: r => r.now.events.some(e => e.what === 'freed' && e.b === r.slot) },
    ],
    failed: r => r.now.events.some(e => e.what === 'eaten') ? 'Too late. You can spray during the snare, before the grip tightens.' : noCan(r),
    end: 'Your spray forced the hunter back. Stay together and move while the mist covers the way out.',
  },
  {
    id: 'decoy', title: 'A bad signal', skill: 'Expose an ambush', opposite: 'call',
    intro: 'An amber call promises equipment. Scan before committing your hands.',
    cast: [passer, locker], shot: [49.65, 1.6, 58.05, 48, 1.14, 60.65],
    prepare(r) {
      r.cast[0].yaw = Math.PI;
      r.rehearse(2, 0, BTN.use);
      r.cue(1, 0);
      r.settle(s => callPeriod(s.now, locker) - callAge(s.now, locker) < 2);
    },
    steps: [
      scan('Check the caller', 'Aim at the locker. Hold until you get a reading.', event('scanMimic')),
      { key: 'Left mouse', title: 'Drive it off', hint: 'The scan exposed a hunter. Spray it before the outline fades.',
        demo: BTN.fire, guide: r => lookBack(r, locker), passed: event('repelled') },
    ],
    failed(r) {
      if (r.now.me.held) return 'That last turn gave it a free grab. Scan the locker before reaching for the bolt.';
      if (!r.index && event('repelled')(r)) return 'You fired on a hunch. This time get a reading before spending spray.';
      return noCan(r);
    },
    end: 'The call was bait. A hunter can also bluff a clear scan. Stand guard whenever a partner opens a lid.',
  },
  {
    id: 'lift', title: 'Last cage out', skill: 'Call the lift and escape',
    intro: 'The ore is in. You’ve brought the last cell home. The yellow console is yours.',
    cast: [miner(50.6, 13.14, -0.45, -0.33)], shot: [48.94, 1.5, 12.78, 51.12, 1.16, 11.96],
    prepare(r) { r.game.lastCell(r.slot); },
    steps: [
      pull('Seat the last cell', 'Steer left or right. Rest the needle in each green stripe.', event('coreFed')),
      { ...pull('Call the lift', 'Stay on the console. Keep the needle in green through the last contact.', r => r.now.lift === LIFT_STATE.called),
        cut: atGate },
      { key: 'Wait', title: 'At the gate', hint: 'We skipped the defence. In a match you’ll have to hold out while the lift rises.',
        demo: 0, passed: r => r.now.lift === LIFT_STATE.open },
      { key: 'W', title: 'Get inside', hint: 'Go all the way into the cage and stay there until the doors close.',
        demo: r => ({ mz: r.body.z > LIFT.z + 0.5 ? 1 : 0 }), passed: r => r.body.escaped,
        guide: r => aboard(r.body) ? { title: 'You’re aboard', hint: 'Hold your ground. The gate closes early once the whole crew is inside.' } : lookBack(r, LIFT) },
    ],
    failed(r) {
      if (!r.index && !r.now.me.core) return 'The console needs the last cell. Keep both hands on it until the dial settles.';
      return r.now.outcome ? 'The cage left you behind. Step inside and stay there until the doors close.' : '';
    },
    end: 'You made it out. Only free miners inside the cage escape. Save a shot for a last rescue at the gate.',
  },
];

const hive = [
  {
    id: 'copy', title: 'Wear the room', skill: 'Copy, fold and listen',
    intro: 'A bare hunter is quick and burns easily. Steal a shape to lie in wait.',
    cast: [copy, spare], shot: [79.33, 1.25, 60.03, 80.72, 0.72, 62.23],
    change: [78.94, 0.88, 60.94, 80.4, 0.8, 62.7],
    steps: [
      { key: 'E', title: 'Copy the crate', hint: 'Look at a crate and tap E. Your feet root while the new skin grows.',
        demo: BTN.use, guide: lineUp, passed: r => !r.body.native && r.body.kind === 0 && r.now.me.job === JOB.none },
      fold,
      { key: 'Right mouse', title: 'Pulse the dark', hidden: true, hint: 'Stay folded. Send a pulse to trace the room. A miner can hear it too.',
        demo: BTN.alt, passed: event('sonar') },
    ],
    failed(r) {
      if (!r.body.native && r.body.kind !== 0) return 'That shape works too. For this drill, copy a wooden crate.';
      if (r.index && r.body.native) return 'You shed the shell. This time fold inside it with Space before you pulse.';
      return '';
    },
    end: 'A folded hunter sees through sound. Distant echoes lose detail. Tap Space to move again or R on your legs to shed the shell.',
  },
  {
    id: 'root', title: 'Plant a spore', skill: 'Grow a bud in disguise', opposite: 'prune',
    intro: 'Every full disguise starts a fresh bud. Getting up loses it, even when it’s ripe.',
    cast: [planter, miner(38.9, 65.3, -Math.PI / 2, -0.12)],
    shot: [33.36, 1.02, 63.76, 31.5, 0.66, 63.16],
    ending: [30.05, 0.57, 65.56, 31.5, 0.35, 65],
    direct: crossSeam,
    steps: [
      fold,
      { key: 'Right mouse', title: 'Listen while the bud grows', hidden: true, hint: 'Pulse from cover. Standing up resets the entire spore bar.',
        demo: BTN.alt, passed: event('sonar') },
      { hidden: true, demo: 0, guide: budGuide, passed: r => r.now.me.incubation === 1,
        speed: r => r.now.me.incubation < 0.94 ? 3 : 1 },
      { key: 'G', title: 'Plant on the floor', hidden: true, hint: 'Aim the ring. Look down to bring it closer. Tap G to plant.',
        demo: BTN.flare, passed: event('planted'),
        guide(r) {
          if (r.now.me.incubation < 1) return budGuide(r);
          if (!r.now.me.site) return { title: 'Find open ground', hint: 'Turn away from walls and equipment until the aiming ring appears.' };
          if (r.buttons & BTN.flare) return { title: 'Let go of G', hint: 'The bud is ripe now. Tap G again to plant it.' };
        } },
    ],
    failed(r) {
      if (r.body.native) return 'Shedding the shell cost you the bud. Stay folded until you plant it.';
      return r.now.me.job === JOB.spring || r.now.me.grip ? 'A grab costs the bud. Let the miner pass and plant on their route.' : '';
    },
    end: 'The root grows on its own. Stay folded to earn another bud. Space your roots apart to cover different routes.',
  },
  {
    id: 'short', title: 'Cut the power', skill: 'Sabotage a machine', opposite: 'repair',
    intro: 'A live machine can buy the crew time. Catch it before they run it.',
    cast: [cutter, spare], shot: [56.08, 1.12, 34.69, 55.91, 0.85, 37.2],
    prepare(r) { r.settle(s => !s.now.sabotage); },
    steps: [
      { key: 'Hold E', title: 'Short the machine', hint: 'Keep facing the machine and hold E until the line goes dark.',
        demo: BTN.use, guide: lineUp, passed: r => r.now.fault >= 0 },
    ],
    end: 'The fault locks this region’s cell and drains the grid. A miner can splice the line or search a real amber case here.',
  },
  {
    id: 'spring', title: 'Wait for the turn', skill: 'Spring at a miner’s back',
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
          if (r.buttons & BTN.fire) return { title: 'Let go of left mouse', hint: 'You need a fresh click when their back is turned.' };
          if (r.now.me.prey < 0) return { title: 'The miner turned back', hint: 'Wait for another chance. Watch the helmet.' };
        } },
    ],
    failed: r => r.now.me.set < 1 && r.now.me.job !== JOB.spring && !r.now.me.grip
      ? 'You broke cover. Wait in the crate, then click as soon as the miner turns away.' : '',
    end: 'A spring starts with a snare. The miner can still spray before the grip closes. A partner can rescue them even later.',
  },
  {
    id: 'retreat', title: 'Into the shade', skill: 'Steer through spray and shed', opposite: 'rescue',
    intro: 'An exposed back. A second miner with a full can. Watch what a rescue feels like from the other side.',
    cast: [captor, escort, quarry], radius: 8,
    shot: [46.29, 1.58, 16.47, 43.61, 0.88, 14.52],
    change: [41.86, 0.87, 17.22, 39.63, 0.72, 19.51],
    ending: [39.21, 0.83, 16.19, 39.65, 0.88, 19.51],
    direct: savePartner,
    steps: [
      { key: 'Left mouse', title: 'Catch the miner', hint: 'Click to snare the miner facing away from you. Watch their partner.',
        demo: BTN.fire, passed: r => r.now.me.grip === GRIP.snare, guide: r => lookBack(r, quarry) },
      { title: 'A rescue is coming', hint: 'The miner on your left has spray. Get ready to steer away from the light.',
        demo: 0, passed: event('repelled') },
      { guide: flee, demo: { mx: -1 }, delay: 28, speed: () => 2, passed: r => inShade(r, 0.12) },
      { title: 'Cooling off', hint: 'Stay in the shade. The spray still blocks your powers. Listen for two clicks.',
        demo: 0, speed: () => 3, passed: r => !r.now.me.seized, guide: r => inShade(r) ? null : flee(r) },
      { key: 'R', title: 'Shed the crate', hint: 'Your powers are back. Tap R once. Shedding holds you still for a moment.',
        demo: BTN.draw,
        guide(r) {
          if (!inShade(r)) return flee(r);
          if (r.now.me.job === JOB.shed) return { title: 'Slipping free', hint: 'Bare skin is quick in the dark. Light bites harder.' };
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
    id: 'call', title: 'The last pull', skill: 'Lure a miner and bluff a scan', opposite: 'decoy',
    intro: 'This time you’re the locker. Draw a miner close, beat the scan and let them open you.',
    cast: [locker, { ...passer, z: 56.95, yaw: Math.PI * 0.45 }], shot: [51.09, 1.5, 59.49, 48, 1.05, 59.1],
    prepare(r) { r.settle(s => callPeriod(s.now, locker) - callAge(s.now, locker) < 4.6); },
    direct: investigate,
    steps: [
      { key: 'E', title: 'Make the amber call', hint: 'Tap E to call a miner. Get ready to bluff their scan with A or D.',
        demo: BTN.use, passed: heardCall,
        guide: r => r.now.me.calling ? { title: 'Listen for the double click', hint: 'Stay folded. Leave the call running until the miner hears it.' } : null },
      { key: 'A or D', title: 'Bluff the scan', hint: 'When the needle appears, steer it into green and let go. Stay folded.',
        guide: bluffGuide, speed: r => r.now.me.scanned ? 0.5 : 1,
        demo(r) {
          const { scanned, needle } = r.now.me;
          return { mx: scanned && Math.abs(needle) > 0.3 ? -Math.sign(needle) : 0 };
        },
        passed: event('bluffed') },
      { key: 'Wait', title: 'Let them finish', hint: 'Stay folded. Follow the latch bar and let the miner make the last pull.',
        demo: 0, passed: r => r.now.events.some(e => e.what === 'grapple' && e.b === 100 + r.slot) },
    ],
    failed: r => event('scanMimic')(r) ? 'They read your pulse. Tap A to move left or D to move right, then let go inside the green band.' : lostShell(r),
    end: 'They opened the trap themselves. The grip locked at once. Watch the other miners for a rescue spray.',
  },
];

export const lessons = [...crew, ...hive];
