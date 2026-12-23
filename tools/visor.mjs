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
  eye.copy(suit.root.position);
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

for (const near of [false, true]) {
  const result = { near, clear: 0, edge: 0, fold: 0, tendril: 0, sleeve: 0, hits: [], distance: [] };
  for (let form = 0; form < KINDS.length + STRAINS.length; form++) trial(form, near, result);
  const { distance, ...report } = result;
  console.log(JSON.stringify({ ...report, closestMM: 1000 * Math.min(...distance) }));
}
