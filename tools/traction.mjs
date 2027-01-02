// Measure rendered foot-tip motion at 60 Hz, independent of GPU and camera.
import './load-models.mjs';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { propGeometry } from '../web/src/gfx/models.js';
import { MimicBody } from '../web/src/gfx/creatures.js';
import { loadCore, decode, DESCENT_STEPS, DISGUISED, GRIP, HELD, JOB, KINDS } from '../web/src/core.js';

const tuning = readFileSync(new URL('../core/src/tuning.rs', import.meta.url), 'utf8');
const speeds = [...tuning.matchAll(/mimic_speed:\s*([\d.]+)/g)].map(match => Number(match[1]));
if (!speeds.length || speeds.some(speed => !Number.isFinite(speed))) throw new Error('Missing roaming speeds in tuning.rs');

const dt = 1 / 60, warmup = 120, samples = 360;
const ground = 0.025, jump = 0.45, slide = 0.05;
const scenarios = process.argv.includes('--pivot') ? [
  { name: 'half turn', speed: 0, yaw: 9, reverse: true },
  { name: 'hook', speed: Math.max(...speeds), yaw: 9, reverse: true },
  { name: 'strike behind', speed: 0, yaw: 0, strike: true },
] : [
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

if (process.argv.includes('--replay')) await replay();
else for (const scenario of scenarios) walk(scenario);

// Sample the end of the actual skin, including the pad's curl and the
// turn of the ankle. Leave gaps wherever a leg has withdrawn.
function toes(body, label) {
  body.root.updateMatrixWorld(true);
  const mesh = body.colony.mesh, geometry = mesh.geometry;
  const layout = geometry.userData.feet, positions = geometry.attributes.position;
  if (!layout || layout.count !== body.steps.limbs.length ||
      layout.start + layout.count * layout.rows * layout.sides > positions.count) {
    throw new Error('Invalid foot geometry layout');
  }
  const feet = [];
  for (let foot = 0; foot < layout.count; foot++) {
    if (!body.steps.limbs[foot].active) continue;
    const start = layout.start + (foot * layout.rows + layout.rows - 1) * layout.sides;
    const center = new Vector3();
    for (let side = 0; side < layout.sides; side++) {
      center.add(point.fromBufferAttribute(positions, start + side));
    }
    center.multiplyScalar(1 / layout.sides).applyMatrix4(mesh.matrixWorld);
    if (!Number.isFinite(center.lengthSq())) throw new Error(`Non-finite toe at ${label}, foot ${foot}`);
    feet[foot] = center;
  }
  return feet;
}

function walk(scenario) {
  const slips = [];
  let grounded = 0, eligible = 0, noSupport = 0, minimumY = Infinity, airbornePeak = 0;
  let jumps = 0, largestStep = 0, longestLeg = 0;
  for (const source of sources) {
    const body = new MimicBody(props);
    const pose = { ...source, name: 0, tag: 0, x: 0, z: 0, body: 0, vx: 0, vz: 0,
      set: 0, tint: 0, used: false, grip: 0, reeling: false, repelled: false,
      seared: false, exposure: 0, job: JOB.none, jobT: 0, morph: null };
    let previous = [];
    for (let frame = 0; frame < warmup + samples; frame++) {
      const time = frame * dt;
      const phase = frame % 60;
      // Turn through half a circle, hold briefly, then turn back.
      const turn = Math.min(phase, 60 - phase, 21);
      pose.body = scenario.yaw * (scenario.reverse ? turn * dt : time);
      const localX = scenario.lateral ? scenario.speed : 0;
      const localZ = scenario.lateral ? 0 : scenario.speed;
      pose.vx = localX * Math.cos(pose.body) + localZ * Math.sin(pose.body);
      pose.vz = -localX * Math.sin(pose.body) + localZ * Math.cos(pose.body);
      pose.x += pose.vx * dt;
      pose.z += pose.vz * dt;
      const prey = scenario.strike && phase < 30 ? { x: 0.04, z: -1.7, held: HELD.snared } : null;
      pose.grip = prey ? GRIP.snare : GRIP.open;
      body.update(dt, time, pose, { prey, watch: prey, cutaway: 0 });
      const current = toes(body, `${scenario.name}, ${source.name}, frame ${frame}`);
      let frameGrounded = 0;
      for (const [foot, center] of current.entries()) {
        if (!center) continue;
        const isGrounded = center.y <= ground;
        if (frame >= warmup) {
          eligible++;
          point.copy(body.steps.limbs[foot].joint).applyMatrix4(body.colony.mesh.matrixWorld);
          longestLeg = Math.max(longestLeg, center.distanceTo(point));
          minimumY = Math.min(minimumY, center.y);
          if (isGrounded) { grounded++; frameGrounded++; }
          if (previous[foot]) {
            const step = center.distanceTo(previous[foot]);
            if (step > jump) jumps++;
            largestStep = Math.max(largestStep, step);
            const wasGrounded = previous[foot].y <= ground;
            if (isGrounded && wasGrounded) {
              slips.push(Math.hypot(center.x - previous[foot].x, center.z - previous[foot].z));
            } else if (!isGrounded && !wasGrounded) {
              airbornePeak = Math.max(airbornePeak, step);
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
    peakAirborneMovementM: airbornePeak, minimumTipY: minimumY,
    jumps, largestStepM: largestStep, longestLegM: longestLeg, slipMaxM: slips.at(-1) ?? null }));
}

// Replay bot snapshots through the same body updates as the renderer.
async function replay() {
  const args = process.argv.slice(process.argv.indexOf('--replay') + 1);
  if (args.length > 3 || args.some(value => !/^\d+$/.test(value))) {
    throw new Error('Usage: node tools/traction.mjs --replay [startIndex] [count] [ticks]');
  }
  const [startIndex, count, ticks] = [Number(args[0] ?? 0), Number(args[1] ?? 4), Number(args[2] ?? 4000)];
  if (!Number.isSafeInteger(startIndex) || !Number.isSafeInteger(count) || !Number.isSafeInteger(ticks) ||
      count < 1 || ticks < 1 || 13 + 7919 * (startIndex + count - 1) > 0xffffffff) {
    throw new Error('Invalid replay range');
  }
  const core = await loadCore(readFileSync(new URL('../web/dist/mimic.wasm', import.meta.url)));
  const template = { transitions: 0, jumps: 0, planted: 0, plantedSlips: 0, maxDistanceM: 0, maxPlantedM: 0, worst: null };
  const totals = { ...template };
  for (let index = startIndex; index < startIndex + count; index++) {
    const seed = 13 + 7919 * index;
    const game = core.newGame(seed, 4, 3), scenery = game.scenery();
    game.descend(DESCENT_STEPS);
    const bodies = new Map(), last = new Map();
    let disguises = [];
    const result = { index, seed, ticks: 0, visibleFrames: 0, ...template };
    for (let i = 0; i < ticks; i++) {
      game.step();
      const snap = decode(game.snapshot(4)), actors = snap.actors, seen = new Set();
      result.ticks++;
      for (const actor of actors) {
        if (!actor.mimic || !actor.alive || actor.escaped || actor.set >= 1) continue;
        seen.add(actor.slot);
        result.visibleFrames++;
        let body = bodies.get(actor.slot);
        if (!body) {
          body = new MimicBody(props);
          bodies.set(actor.slot, body);
        }
        body.show(true);
        const partner = actors.find(other => other.slot === actor.partner);
        const holds = actor.grip === GRIP.snare || actor.grip === GRIP.grapple;
        const near = actors.filter(other => !other.mimic && other.alive)
          .sort((a, b) => Math.hypot(a.x - actor.x, a.z - actor.z) - Math.hypot(b.x - actor.x, b.z - actor.z))[0];
        const wasSet = disguises.some(prop => prop.handle === DISGUISED + actor.slot);
        body.update(dt, snap.time, actor, {
          prey: holds ? partner : null, watch: holds ? partner : near, cutaway: 0, wasSet, scenery, snap,
        });
        const current = toes(body, `seed ${seed}, tick ${snap.tick}, slot ${actor.slot}`);
        const previous = last.get(actor.slot);
        for (const [foot, center] of current.entries()) {
          if (!center || !previous?.feet[foot]) continue;
          const old = previous.feet[foot], distance = center.distanceTo(old);
          const horizontal = Math.hypot(center.x - old.x, center.z - old.z);
          const planted = center.y <= ground && old.y <= ground;
          let state = 'ordinary';
          if (actor.morph || previous.actor.morph) state = 'morph';
          else if (actor.set || previous.actor.set || wasSet) state = 'set-transition';
          else if (holds || previous.holds) state = 'reach';
          const example = { seed, tick: snap.tick, slot: actor.slot, foot, state, distanceM: distance, horizontalM: horizontal,
            y: center.y, previousY: old.y, grip: actor.grip, set: actor.set, kind: actor.kind };
          for (const stats of [result, totals]) {
            stats.transitions++;
            if (distance > jump) stats.jumps++;
            if (planted) {
              stats.planted++;
              if (horizontal > slide) stats.plantedSlips++;
              stats.maxPlantedM = Math.max(stats.maxPlantedM, horizontal);
            }
            if (distance > stats.maxDistanceM) {
              stats.maxDistanceM = distance;
              stats.worst = example;
            }
          }
        }
        last.set(actor.slot, { feet: current, actor, holds });
      }
      for (const slot of last.keys()) {
        if (seen.has(slot)) continue;
        last.delete(slot);
        bodies.get(slot).show(false);
      }
      disguises = snap.disguised;
      if (snap.outcome) break;
    }
    console.log(JSON.stringify(result));
    for (const body of bodies.values()) body.dispose();
    game.free();
  }
  console.log(JSON.stringify({ total: totals }));
}
