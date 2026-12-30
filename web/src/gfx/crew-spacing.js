// Miners can walk through their teammates. Give the suits elbow room
// without pushing the camera, a captured miner or a simulation position.
import { Vector3 } from 'three';
import { GripSpace } from './obstacles.js';

const room = 0.55;
const direction = new Vector3(), change = new Vector3();

function step({ pose, point }, amount) {
  if (pose.held) return;
  point.addScaledVector(direction, amount);
  change.set(pose.x, 0, pose.z);
  point.sub(change).clampLength(0, room).add(change);
}

function separate(a, b, shoulders) {
  const one = a.pose, two = b.pose;
  if ((one.held && two.held) || Math.abs((one.y ?? 0) - (two.y ?? 0)) > 1) return;
  direction.subVectors(a.point, b.point);
  if (direction.lengthSq() > 1.6 ** 2) return;

  // An oncoming suit will get past more smoothly if we step sideways
  // before our shoulders touch. Keep the previous step in this estimate.
  change.set(one.vx - two.vx, 0, one.vz - two.vz);
  const speed = change.lengthSq();
  if (speed > 0.01) direction.addScaledVector(change, Math.min(0.1, Math.max(0, -direction.dot(change) / speed)));
  const gap = direction.length();
  if (gap >= shoulders) return;
  if (gap < 0.001) {
    if (speed > 0.01) direction.set(-change.z, 0, change.x);
    else direction.set(Math.cos(one.yaw), 0, -Math.sin(one.yaw));
  }
  direction.setLength((shoulders - gap) * (one.held || two.held ? 1 : 0.5));
  step(a, 1);
  step(b, -1);
}

export class CrewSpacing {
  constructor(shapes) {
    this.space = new GripSpace(shapes);
    this.spots = new Map();
  }

  place(dt, { actors, snap }, scenery, opened, shells) {
    const crew = [];
    const relax = Math.exp(-dt * 8);
    for (const pose of actors.values()) {
      if (pose.mimic || !pose.alive || pose.escaped) continue;
      let spot = this.spots.get(pose.slot);
      if (!spot) {
        spot = { point: new Vector3(), offset: new Vector3() };
        this.spots.set(pose.slot, spot);
      }
      spot.fresh = !spot.pose || Math.hypot(spot.pose.x - pose.x, spot.pose.z - pose.z) > 2;
      spot.pose = pose;
      if (pose.held || spot.fresh) spot.offset.set(0, 0, 0);
      spot.point.set(pose.x, 0, pose.z).addScaledVector(spot.offset, relax);
      crew.push(spot);
    }
    // Several suits can share one cabinet. Fit the broad shoulders
    // first, then protect the narrower helmets in a crush.
    for (const width of [0.76, 0.59, 0.49]) {
      for (let i = 0; i < crew.length; i++) {
        for (let j = i + 1; j < crew.length; j++) separate(crew[i], crew[j], width);
      }
    }
    for (const { point, offset, pose, fresh } of crew) {
      const { x, z } = pose;
      change.set(point.x - x, 0, point.z - z);
      if (change.lengthSq() < 0.000001) {
        offset.set(0, 0, 0);
        point.set(x, 0, z);
        continue;
      }
      if (!fresh) change.sub(offset).clampLength(0, 4 * dt).add(offset);
      // The same shelves, lids, disguises and rock as a grapple. Slide
      // along both the plinth and the cabinet before planting either boot.
      this.space.prepare(pose, null, scenery, snap, opened, 0, shells);
      point.set(x + change.x, 0.25, z + change.z);
      this.space.clear(point, 0.28, 0.06, 'miner');
      point.y = 1.05;
      this.space.clear(point, 0.32, 0.06, 'miner');
      offset.set(point.x - x, 0, point.z - z).clampLength(0, room);
      point.set(x + offset.x, 0, z + offset.z);
    }
  }

  position(slot) {
    return this.spots.get(slot).point;
  }
}
