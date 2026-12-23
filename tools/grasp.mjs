// Load the real Blender assets and move a suit through three deliberately
// different ranges of motion. These include twists beyond a legal grab.
import './load-models.mjs';
import { Vector3 } from 'three';
import { GRIP, HELD, JOB, KINDS, STRAINS, TOOL } from '../web/src/core.js';
import { MimicBody, MinerBody } from '../web/src/gfx/creatures.js';
import { anatomy, propGeometry } from '../web/src/gfx/models.js';

const frame = 1 / 60;
const scenarios = [
  { name: 'snare', distance: i => 1.22 + 0.4 * Math.cos(i * 0.052), catchAt: 54 },
  { name: 'trap', distance: i => 0.74 + 0.3 * Math.sin(i * 0.058), catchAt: 0 },
  { name: 'turn', distance: i => 2.85 - 0.8 * Math.sin(i * 0.048), catchAt: 54, yaw: Math.PI },
];
const props = propGeometry();
const point = new Vector3(), centre = new Vector3(), before = new Vector3(), after = new Vector3();
const { rings, sides } = anatomy.grasp;

function measure(grasp, results) {
  const { position } = grasp.skin.mesh.geometry.attributes;
  for (const [j, arm] of grasp.arms.entries()) {
    if (arm.curl !== 1) throw new Error('Incomplete grip');
    const first = (j * rings + rings - 1) * sides;
    centre.setScalar(0);
    for (let k = 0; k < sides; k++) centre.add(point.fromBufferAttribute(position, first + k));
    const pad = arm.band.marks.at(-1);
    if (!pad.hit) throw new Error('No suit triangle under the pad');
    const gap = centre.divideScalar(sides).distanceTo(pad.point);
    const { axis } = arm;
    let turn = 0;
    for (let k = 1; k < axis.length - 1; k++) {
      before.subVectors(axis[k], axis[k - 1]);
      after.subVectors(axis[k + 1], axis[k]);
      turn = Math.max(turn, before.angleTo(after));
    }
    if (!Number.isFinite(gap + turn)) throw new Error('Invalid pose');
    results.missMM.push(1000 * gap);
    results.turnRad.push(turn);
  }
}

function sample(scenario, form, results) {
  const hunter = new MimicBody(props), suit = new MinerBody(1);
  const source = { kind: form % KINDS.length, native: form >= KINDS.length, strain: form % STRAINS.length,
    slot: 4, name: 8, x: 43, z: 38, vx: 0, vz: 0, body: 0, set: 0, used: false, tint: 0, jobT: 0, exposure: 0 };
  const prey = { slot: 0, name: 1, vx: 0.55, vz: -0.24, job: JOB.none, tool: TOOL.spray };
  for (let i = 0; i < 185; i++) {
    const held = i <= 155;
    const pinned = i >= scenario.catchAt;
    source.grip = !held ? GRIP.open : pinned ? GRIP.grapple : GRIP.snare;
    source.gripT = !held ? 0 : pinned ? (i - scenario.catchAt) / 320 : i / scenario.catchAt;
    prey.held = !held ? HELD.no : pinned ? HELD.grappled : HELD.snared;
    prey.x = source.x + 0.42 * Math.sin(i * 0.06);
    prey.z = source.z + scenario.distance(i);
    prey.yaw = (scenario.yaw ?? 0) + 0.6 * Math.sin(i * 0.062);
    prey.pitch = 0.55 * Math.sin(i * 0.073);
    hunter.update(frame, i * frame, source, { prey: held ? prey : null, watch: prey,
      wasSet: scenario.catchAt === 0 && i === 0, cutaway: 0 });
    suit.update(frame, i * frame, prey, { threat: pinned && held ? source : null });
    const start = performance.now();
    hunter.grasp.update(frame, source, hunter.fold, held ? suit : null);
    results.solveMS.push(performance.now() - start);
    if (held && i >= 37) measure(hunter.grasp, results);
  }
  if (hunter.grasp.skin.mesh.visible) throw new Error('Arm left behind on release');
  hunter.dispose();
  suit.dispose();
}

function summary(samples) {
  samples.sort((a, b) => a - b);
  const p95 = samples[Math.floor(0.95 * (samples.length - 1))];
  return { p95, max: samples.at(-1) };
}

for (const scenario of scenarios) {
  const results = { missMM: [], turnRad: [], solveMS: [] };
  for (let kind = 0; kind < KINDS.length + STRAINS.length; kind++) sample(scenario, kind, results);
  console.log(JSON.stringify({ scenario: scenario.name, pads: results.missMM.length,
    missMM: summary(results.missMM), turnRad: summary(results.turnRad), solveMS: summary(results.solveMS) }));
}
