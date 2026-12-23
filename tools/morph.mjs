// Probe the moving mesh in metres at 60 Hz, independent of GPU and camera.
import { Box3, Vector3 } from 'three';
import { propGeometry } from '../web/src/gfx/models.js';
import { MimicBody } from '../web/src/gfx/creatures.js';
import { JOB, KINDS } from '../web/src/core.js';

const props = propGeometry(), point = new Vector3();
const interrupt = process.argv.includes('--interrupt');
const finish = interrupt ? 24 : 33;
const changes = [], completions = [];
let nonfinite = 0, floor = Infinity, updates = 0, updateMs = 0;
const options = { prey: null, watch: null, tagged: false, cutaway: 0 };

function bounds(body) {
  const box = new Box3();
  body.root.updateMatrixWorld(true);
  body.root.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh === body.ghost) return;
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
  return box;
}

for (let source = 0; source < 3 + KINDS.length; source++) {
  for (let target = 0; target < KINDS.length; target++) {
    if (source >= 3 && source - 3 === target) continue;
    const body = new MimicBody(props);
    const pose = { name: 0, tag: 0, x: 0, z: 0, body: 0, vx: 0, vz: 0,
      set: 0, tint: 0, used: false, grip: 0, stagger: 0, repelled: false,
      scorched: false, native: source < 3, strain: source < 3 ? source : 0,
      kind: source < 3 ? 0 : source - 3, job: 0, jobT: 0, morph: null };
    const pair = `${source < 3 ? `native${source}` : KINDS[source - 3].name} -> ${KINDS[target].name}`;
    let previous;
    for (let frame = 0; frame <= 53; frame++) {
      if (frame > 0 && frame < finish) {
        pose.job = JOB.morph;
        pose.jobT = frame / 33;
        pose.morph = { kind: target, tint: 2, used: false };
      } else if (frame === finish) {
        if (!interrupt) Object.assign(pose, { native: false, kind: target, tint: 2 });
        Object.assign(pose, { job: JOB.none, jobT: 0, morph: null });
      }
      const start = performance.now();
      body.update(1 / 60, frame / 60, pose, options);
      updateMs += performance.now() - start;
      updates++;
      const current = bounds(body);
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
function report(label, entries) {
  entries.sort((a, b) => b.value - a.value);
  console.log(label, 'max', entries[0], 'p95', entries[Math.floor(entries.length * 0.05)].value);
  for (const axis of 'xyz') {
    const group = entries.filter(entry => entry.axis === axis);
    console.log(axis, 'max', group[0], 'p95', group[Math.floor(group.length * 0.05)].value);
  }
}
report('all ticks', changes);
report(interrupt ? 'interruption' : 'completion', completions);
console.log({ transitions: completions.length / 3, nonfinite, minimumFloor: floor, meanUpdateMs: updateMs / updates });
if (nonfinite) process.exitCode = 1;
