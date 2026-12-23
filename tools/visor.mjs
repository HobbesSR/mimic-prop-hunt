// Sight through the feeding folds. The seal can touch the visor perfectly
// while a thumb, an arm or a fold pokes through the wall further down.
import './load-models.mjs';
import { Raycaster, Vector3 } from 'three';
import { GRIP, HELD, JOB, KINDS, STRAINS, TOOL } from '../web/src/core.js';
import { MimicBody, MinerBody } from '../web/src/gfx/creatures.js';
import { RING } from '../web/src/gfx/anatomy.js';
import { anatomy, propGeometry } from '../web/src/gfx/models.js';

const props = propGeometry(), frame = 1 / 60;
const { sides, rings } = anatomy.mantle;
const start = anatomy.crests[0].rest.length / 3;
const end = start + rings * sides;
const rim = Array.from({ length: sides }, () => new Vector3());
const centre = new Vector3(), eye = new Vector3();
const cast = new Raycaster(), hits = [];
const sample = [218, 273, 319, 337, 352, 362, 368, 371];

function survey(hunter, suit, result) {
  const { colony, grasp } = hunter;
  centre.setScalar(0);
  for (let i = 0; i < sides; i++) centre.add(colony.rim(RING.seal, i, rim[i]));
  centre.divideScalar(sides);
  eye.copy(suit.root.position).add(suit.sway);
  eye.y += 1.07;
  result.distance.push(centre.distanceTo(eye));
  const objects = [colony.mesh, grasp.skin.mesh];
  for (const arm of suit.arms) objects.push(arm.hand, arm.lower, arm.upper);
  grasp.skin.mesh.geometry.computeBoundingSphere();

  // The centre and four rings out to 80% of the radius. Keep rays
  // that only see the turning edge separate from interior samples.
  for (let i = 0; i < 33; i++) {
    const size = Math.ceil(i / 8) * 0.2;
    const edge = rim[(i % 8) * sides / 8];
    cast.ray.origin.copy(eye);
    cast.ray.direction.lerpVectors(centre, edge, size).sub(eye).normalize();
    hits.length = 0;
    cast.intersectObjects(objects, false, hits);
    let interior = false, obstacle = null;
    for (const hit of hits) {
      if (hit.object === colony.mesh) {
        const cell = Math.min(hit.face.a, hit.face.b, hit.face.c);
        if (cell >= start + (RING.seal + 1) * sides && cell < end) {
          interior = true;
          break;
        }
        if (cell >= start + (RING.seal - 1) * sides && cell < end) continue;
        obstacle ??= 'fold';
      } else {
        obstacle ??= hit.object === grasp.skin.mesh ? 'tendril' : 'sleeve';
      }
    }
    if (!interior) result.edge++;
    else result[obstacle ?? 'clear']++;
  }
}

function trial(form, near, result) {
  const hunter = new MimicBody(props), suit = new MinerBody(0);
  const source = {
    kind: form % KINDS.length, native: form >= KINDS.length, strain: Math.max(0, form - KINDS.length),
    slot: 4, name: 2, x: 0, z: 0, vx: 0, vz: 0, body: 0, set: 0,
    used: false, tint: 0, jobT: 0, exposure: 0, grip: GRIP.grapple,
  };
  const prey = {
    slot: 0, name: 0, x: 0, z: near ? 0.7 : 0.926, vx: 0, vz: 0, yaw: near ? 1.4 : 0.1,
    pitch: -0.72, crouch: false, job: JOB.none, tool: TOOL.spray, held: HELD.grappled,
  };
  const offset = 15.22 + 0.95 * form + 23.28 * prey.yaw;
  const before = result.fold + result.tendril + result.sleeve;
  // Join during a hold. Let the roll settle for a second before measuring.
  for (let i = sample[0] - 60; i <= sample.at(-1); i++) {
    const time = offset + i * frame;
    source.gripT = i * frame / 6.2;
    hunter.update(frame, time, source, { prey, watch: prey, cutaway: 0 });
    suit.update(frame, time, prey, { threat: source, sleeves: true });
    hunter.grasp.update(frame, source, hunter.fold, suit);
    if (sample.includes(i)) survey(hunter, suit, result);
  }
  const blocked = result.fold + result.tendril + result.sleeve - before;
  if (blocked) {
    const name = source.native ? STRAINS[source.strain] : KINDS[source.kind].name;
    result.hits.push({ name, blocked });
  }
  hunter.dispose();
  suit.dispose();
}

// Re-stage the double cradle (index 54100) with another prop crowded
// against either shoulder. Test grazing angles as well as flat faces.
function gap(point, prop) {
  const { hx, hz } = KINDS[prop.kind];
  const x = point.x - prop.x, z = point.z - prop.z;
  const c = Math.cos(prop.yaw), s = Math.sin(prop.yaw);
  return Math.hypot(Math.max(0, Math.abs(x * c - z * s) - hx), Math.max(0, Math.abs(z * c + x * s) - hz));
}

function crowd(kind, side, step, phase, result) {
  const source = {
    slot: 5, name: 1, x: 27.87178, z: 54.02921, body: -2.40037, kind: 11, strain: 1,
    vx: 0, vz: 0, set: 0, used: false, tint: 1, jobT: 0, exposure: 0.034, grip: GRIP.grapple,
  };
  const prey = {
    slot: 0, name: 0, x: 26.94034, z: 54.0162, vx: 0, vz: 0, yaw: -1.544,
    pitch: 0.036, crouch: false, job: JOB.none, tool: TOOL.hands, held: HELD.grappled,
  };
  const angle = (step + 0.17 + phase) / 6;
  const along = 0.23 + 0.75 * (7 * angle % 1);
  const prop = { kind, yaw: Math.PI * angle + phase, x: source.x + along * (prey.x - source.x) };
  // Slide in until the two characters just have walking clearance.
  let lo = 0, hi = 1.9;
  for (let j = 0; j < 17; j++) {
    const mid = (hi + lo) / 2;
    prop.z = prey.z + side * mid;
    if (gap(prey, prop) < 0.24 || gap(source, prop) < 0.34) lo = mid;
    else hi = mid;
  }
  const hunter = new MimicBody(props), suit = new MinerBody(0);
  const scenery = { props: [prop] }, snap = { used: [0], disguised: [] };
  const before = result.fold + result.tendril + result.sleeve;
  const dt = frame * 2;
  for (let i = -22; i <= 0; i++) {
    const time = 131.44529 + i * dt + phase * 0.2;
    source.gripT = 0.96933 + i * dt / 6.22;
    hunter.update(dt, time, source, { prey, watch: prey, cutaway: 0, scenery, snap });
    suit.update(dt, time, prey, { threat: source, sleeves: true });
    hunter.grasp.update(dt, source, hunter.fold, suit);
    if (i === -11 || i === 0) survey(hunter, suit, result);
  }
  const blocked = result.fold + result.tendril + result.sleeve - before;
  if (blocked) result.hits.push({ name: KINDS[kind].name, side, step, blocked });
  hunter.dispose();
  suit.dispose();
}

function report({ distance, ...counts }) {
  console.log(JSON.stringify({ ...counts, closestMM: 1000 * Math.min(...distance) }));
}

const counts = () => ({ clear: 0, edge: 0, fold: 0, tendril: 0, sleeve: 0, hits: [], distance: [] });
if (process.argv[2] === '--cover') {
  const phase = Number(process.argv[3] ?? 0);
  if (!Number.isFinite(phase)) throw new Error('Expected a numeric offset after --cover');
  const result = { phase, ...counts() };
  for (let kind = 0; kind < KINDS.length; kind++) {
    for (const side of [1, -1]) {
      for (let step = 0; step < 6; step++) crowd(kind, side, step, phase, result);
    }
  }
  report(result);
} else {
  for (const near of [false, true]) {
    const result = { near, ...counts() };
    for (let form = 0; form < KINDS.length + STRAINS.length; form++) trial(form, near, result);
    report(result);
  }
}
