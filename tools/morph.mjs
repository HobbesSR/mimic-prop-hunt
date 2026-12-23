// Probe the moving mesh in metres at 60 Hz, independent of GPU and camera.
import './load-models.mjs';
import { Box3, Vector3 } from 'three';
import { anatomy, propGeometry } from '../web/src/gfx/models.js';
import { MimicBody } from '../web/src/gfx/creatures.js';
import { GRIP, JOB, KINDS } from '../web/src/core.js';

const props = propGeometry(), point = new Vector3();
const fold = process.argv.includes('--fold');
const shed = process.argv.includes('--shed');
const interrupt = process.argv.includes('--interrupt');
const event = fold ? 'strike' : interrupt ? 'interruption' : 'completion';
// Keep the shorter copy as a stress test. Unwrap each shed at the current dark pace.
const duration = shed ? 63 : 33;
const finish = fold ? 39 : interrupt ? Math.round(duration * 0.73) : duration;
const changes = [], completions = [], travel = [];
let nonfinite = 0, floor = Infinity, updates = 0, updateMs = 0;
let clearance = -Infinity;
const prey = { x: 0, z: 1.15, held: 2 };

// The silhouette can stay still while a patch of skin jumps across it.
// Track the same Blender points through the change, including the outlet.
function trackMantle(body, last, pair, frame) {
  const { mesh, vertices } = body.colony;
  const first = anatomy.crests[0].rest.length / 3;
  const end = mesh.geometry.userData.feet.start;
  let peak = 0, cell = 0;
  for (let i = first; i < end; i++) {
    const offset = (i - first) * 3;
    point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
    const dx = point.x - last[offset], dy = point.y - last[offset + 1], dz = point.z - last[offset + 2];
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance > peak) {
      peak = distance;
      cell = i - first;
    }
    point.toArray(last, offset);
  }
  if (frame) travel.push({ pair, frame, value: Math.sqrt(peak), cell });
}

function bounds(body) {
  const box = new Box3();
  body.root.updateMatrixWorld(true);
  body.root.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry, position = geometry.attributes.position;
    const index = geometry.index, start = geometry.drawRange.start;
    const end = Math.min(index ? index.count : position.count, start + geometry.drawRange.count);
    for (let i = start; i < end; i++) {
      point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(point.lengthSq())) nonfinite++;
      else box.expandByPoint(point);
    }
  });
  floor = Math.min(floor, box.min.y);
  clearance = Math.max(clearance, box.min.y);
  return box;
}

const hatchlings = [0, 1, 2].map(strain => ({ native: true, strain, kind: 0, name: `native${strain}` }));
const shells = KINDS.map(({ name }, kind) => ({ native: false, strain: 0, kind, name }));
for (const source of fold || shed ? shells : [...hatchlings, ...shells]) {
  const targets = fold ? [source] : shed ? hatchlings : shells.filter(shell => shell !== source);
  for (const target of targets) {
    const body = new MimicBody(props);
    const options = { prey: null, watch: null, cutaway: 0 };
    const pose = { ...source, name: 0, tag: 0, x: 0, z: 0, body: 0, vx: 0, vz: 0,
      set: 0, tint: 0, used: false, grip: 0, reeling: false, repelled: false,
      seared: false, exposure: 0, job: JOB.none, jobT: 0, morph: null };
    if (shed) pose.strain = target.strain;
    const pair = fold ? source.name : `${source.name} -> ${target.name}`;
    const last = new Float32Array(anatomy.mantle.rest.length);
    let previous;
    for (let frame = 0; frame <= finish + 24; frame++) {
      if (fold) {
        // Set, stay still as a prop, then spring a trap on the next tick.
        pose.set = frame < finish ? Math.min(1, frame / 36) : 0;
        options.wasSet = frame === finish;
        if (options.wasSet) {
          body.show(false);
          body.show(true);
          pose.grip = GRIP.grapple;
          options.prey = options.watch = prey;
        }
      } else if (frame > 0 && frame < finish) {
        pose.job = shed ? JOB.shed : JOB.morph;
        pose.jobT = frame / duration;
        if (!shed) pose.morph = { kind: target.kind, tint: 2, used: false };
      } else if (frame === finish) {
        if (!interrupt) Object.assign(pose, { native: target.native, kind: target.kind, tint: 2 });
        Object.assign(pose, { job: JOB.none, jobT: 0, morph: null });
      }
      const start = performance.now();
      body.update(1 / 60, frame / 60, pose, options);
      updateMs += performance.now() - start;
      updates++;
      const current = bounds(body);
      trackMantle(body, last, pair, frame);
      if (previous) {
        for (const axis of 'xyz') {
          const value = Math.max(Math.abs(current.min[axis] - previous.min[axis]), Math.abs(current.max[axis] - previous.max[axis]));
          const entry = { value, pair, frame, axis };
          changes.push(entry);
          if (frame === finish) completions.push(entry);
        }
      }
      previous = current;
    }
    body.dispose();
  }
}
function report(label, entries, axes = true) {
  entries.sort((a, b) => b.value - a.value);
  console.log(label, 'max', entries[0], 'p95', entries[Math.floor(entries.length * 0.05)].value);
  if (!axes) return;
  for (const axis of 'xyz') {
    const group = entries.filter(entry => entry.axis === axis);
    console.log(axis, 'max', group[0], 'p95', group[Math.floor(group.length * 0.05)].value);
  }
}
report('all ticks', changes);
report(event, completions);
report('mantle', travel, false);
report('mantle ' + event, travel.filter(e => e.frame === finish), false);
console.log({ transitions: completions.length / 3, nonfinite, minimumFloor: floor, maximumClearance: clearance, meanUpdateMs: updateMs / updates });
if (nonfinite) process.exitCode = 1;
