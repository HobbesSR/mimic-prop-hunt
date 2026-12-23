// Measure synthetic foot-tip motion at 60 Hz, independent of GPU and camera.
import './load-models.mjs';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { propGeometry } from '../web/src/gfx/models.js';
import { MimicBody } from '../web/src/gfx/creatures.js';
import { JOB, KINDS } from '../web/src/core.js';

const tuning = readFileSync(new URL('../core/src/tuning.rs', import.meta.url), 'utf8');
const speeds = [...tuning.matchAll(/mimic_speed:\s*([\d.]+)/g)].map(match => Number(match[1]));
if (!speeds.length || speeds.some(speed => !Number.isFinite(speed))) throw new Error('Missing roaming speeds in tuning.rs');

const dt = 1 / 60, warmup = 120, samples = 360, ground = 0.025;
const scenarios = [
  { name: 'stationary', speed: 0, yaw: 0 },
  { name: 'straight', speed: 1, yaw: 0 },
  { name: 'lateral', speed: 1, yaw: 0, lateral: true },
  { name: 'turning', speed: 1, yaw: 0.6 },
  { name: 'reverse', speed: -1, yaw: 0 },
  { name: 'full pace', speed: Math.max(...speeds), yaw: 0 },
  { name: 'fast turning', speed: 1, yaw: 1.8 },
];
const sources = [
  ...KINDS.map(({ name }, kind) => ({ name, kind, native: false, strain: 0 })),
  ...[0, 1, 2].map(strain => ({ name: `hatchling${strain}`, kind: 0, native: true, strain })),
];
const props = propGeometry(), point = new Vector3();

for (const scenario of scenarios) {
  const slips = [];
  let grounded = 0, eligible = 0, noSupport = 0, minimumY = Infinity, airbornePeak = 0;
  for (const source of sources) {
    const body = new MimicBody(props);
    const pose = { ...source, name: 0, tag: 0, x: 0, z: 0, body: 0, vx: 0, vz: 0,
      set: 0, tint: 0, used: false, grip: 0, reeling: false, repelled: false,
      seared: false, exposure: 0, job: JOB.none, jobT: 0, morph: null };
    let previous = [];
    for (let frame = 0; frame < warmup + samples; frame++) {
      const time = frame * dt;
      pose.body = scenario.yaw * time;
      const localX = scenario.lateral ? scenario.speed : 0;
      const localZ = scenario.lateral ? 0 : scenario.speed;
      pose.vx = localX * Math.cos(pose.body) + localZ * Math.sin(pose.body);
      pose.vz = -localX * Math.sin(pose.body) + localZ * Math.cos(pose.body);
      pose.x += pose.vx * dt;
      pose.z += pose.vz * dt;
      body.update(dt, time, pose, { prey: null, watch: null, cutaway: 0 });
      body.root.updateMatrixWorld(true);
      const mesh = body.colony.mesh, geometry = mesh.geometry;
      const layout = geometry.userData.feet, positions = geometry.attributes.position;
      if (!layout || layout.count !== body.steps.limbs.length ||
          layout.start + layout.count * layout.rows * layout.sides > positions.count) {
        throw new Error('Invalid foot geometry layout');
      }
      const current = [];
      let frameGrounded = 0;
      for (let foot = 0; foot < layout.count; foot++) {
        if (!body.steps.limbs[foot].active) continue;
        const start = layout.start + (foot * layout.rows + layout.rows - 1) * layout.sides;
        const center = new Vector3();
        for (let side = 0; side < layout.sides; side++) {
          point.fromBufferAttribute(positions, start + side);
          if (![point.x, point.y, point.z].every(Number.isFinite)) {
            throw new Error(`Non-finite foot vertex in ${scenario.name}, ${source.name}, frame ${frame}`);
          }
          center.add(point);
        }
        center.multiplyScalar(1 / layout.sides).applyMatrix4(mesh.matrixWorld);
        if (![center.x, center.y, center.z].every(Number.isFinite)) {
          throw new Error(`Non-finite foot center in ${scenario.name}, ${source.name}, frame ${frame}`);
        }
        current[foot] = center;
        const isGrounded = center.y <= ground;
        if (frame >= warmup) {
          eligible++;
          minimumY = Math.min(minimumY, center.y);
          if (isGrounded) { grounded++; frameGrounded++; }
          if (previous[foot]) {
            const wasGrounded = previous[foot].y <= ground;
            if (isGrounded && wasGrounded) {
              slips.push(Math.hypot(center.x - previous[foot].x, center.z - previous[foot].z));
            } else if (!isGrounded && !wasGrounded) {
              airbornePeak = Math.max(airbornePeak, center.distanceTo(previous[foot]));
            }
          }
        }
      }
      if (frame >= warmup && frameGrounded === 0) noSupport++;
      previous = current;
    }
    body.dispose();
  }
  slips.sort((a, b) => a - b);
  console.log(JSON.stringify({ scenario: scenario.name, speed: scenario.speed, yawRate: scenario.yaw,
    shapes: sources.length, frames: samples * sources.length, grounded, eligible,
    groundedPercent: eligible ? 100 * grounded / eligible : null, framesWithoutSupport: noSupport,
    slipSamples: slips.length, slipP95M: slips.length ? slips[Math.floor((slips.length - 1) * 0.95)] : null,
    peakAirborneMovementM: airbornePeak, minimumTipY: minimumY }));
}
