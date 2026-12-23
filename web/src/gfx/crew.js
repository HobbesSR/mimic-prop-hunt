// Parts face -z and move about the asset origins in the suit fitting.
import { DynamicDrawUsage, Euler, Quaternion, Vector3 } from 'three';
import { clamp } from '../session.js';
import { model, SUITS } from './models.js';

const suits = new WeakMap();

const down = new Vector3(0, -1, 0);
const elbow = new Vector3(), wrist = new Vector3(), pole = new Vector3();
const shoulder = new Quaternion(), forearm = new Quaternion(), palm = new Quaternion();
const start = new Vector3(), mark = new Vector3(), target = new Vector3();
const turn = new Quaternion();

// The hand's Y axis runs through the fingers and -Z points out of the palm.
export function gripFrame(side) {
  return new Quaternion().setFromEuler(new Euler(-Math.PI / 2, side * Math.PI / 2, 0));
}

export function atHandle(target, tool, side) {
  const centre = tool.geometry.userData.handle;
  return target.set((centre.x + 0.055) * side, centre.y, centre.z + 0.092);
}

// The hand closes through the cupped pose. Interpolating just the open
// and closed poses sends the tips straight through the tool handle.
export function glove() {
  const g = model('glove').clone();
  g.attributes.position.setUsage(DynamicDrawUsage);
  g.attributes.normal.setUsage(DynamicDrawUsage);
  return g;
}

export function curl(hand, amount) {
  if (Math.abs(amount - hand.userData.curl) < 0.002) return;
  hand.userData.curl = amount;
  const loose = amount < 0.5;
  const from = model(loose ? 'glove' : 'glove.Cup').attributes;
  const to = model(loose ? 'glove.Cup' : 'glove.Grip').attributes;
  const blend = amount * 2 - (loose ? 0 : 1);
  for (const key of ['position', 'normal']) {
    const attr = hand.geometry.attributes[key];
    const a = from[key].array, b = to[key].array, p = attr.array;
    for (let i = 0; i < p.length; i++) p[i] = a[i] + (b[i] - a[i]) * blend;
    attr.needsUpdate = true;
  }
}

// Solve a two-bone push in chest space. Keep the elbow outside the ribs
// and the palm on the point of resistance while the mouth moves.
export function brace({ upper, lower, hand }, goal, facing, side, pressure) {
  const first = -lower.position.y, second = -hand.position.y;
  wrist.subVectors(goal, upper.position);
  const distance = clamp(wrist.length(), 0.13, first + second - 0.001);
  wrist.normalize();
  const along = (first * first - second * second + distance * distance) / (2 * distance);
  const across = Math.sqrt(Math.max(0, first * first - along * along));
  pole.set(side * 0.78, -1, 0.16);
  pole.addScaledVector(wrist, -pole.dot(wrist)).normalize();
  elbow.copy(wrist).multiplyScalar(along).addScaledVector(pole, across);
  wrist.multiplyScalar(distance).sub(elbow).normalize();
  shoulder.setFromUnitVectors(down, elbow.normalize());
  forearm.setFromUnitVectors(down, wrist);
  upper.quaternion.slerp(shoulder, pressure);
  hand.quaternion.slerp(palm.copy(forearm).invert().multiply(facing), pressure);
  lower.quaternion.slerp(forearm.premultiply(shoulder.invert()), pressure);
}

// Let the shoulder blade slide forward at the limit of the reach.
export function reach(arm, point, facing, side, amount) {
  arm.upper.position.set(side * 0.282, 0.447, 0);
  const span = point.distanceTo(arm.upper.position);
  if (span > 0.528) arm.upper.position.lerp(point, Math.min(span - 0.528, 0.05) / span);
  brace(arm, point, facing, side, amount);
}

function steer(joint, along, radius, space) {
  joint.localToWorld(target.set(0, -along, 0));
  space.clear(target, radius);
  joint.worldToLocal(target);
  joint.quaternion.multiply(turn.setFromUnitVectors(down, target.normalize()));
}

// Give at the shoulder first. Route the sleeve past the rim, then aim
// the cuff back at its original mark with the original hand orientation.
export function tuck({ upper, lower, hand }, space) {
  const chest = upper.parent;
  hand.getWorldPosition(wrist);
  hand.getWorldQuaternion(palm);

  chest.localToWorld(start.copy(upper.position));
  space.clear(target.copy(start), 0.12);
  target.sub(start).clampLength(0, 0.082).add(start);
  upper.position.copy(chest.worldToLocal(target));

  // Swing about the shoulder, clearing the padded middle of the sleeve.
  steer(upper, -lower.position.y * 0.65, 0.122, space);
  steer(upper, -lower.position.y, 0.108, space);

  // Project the knuckles as well as the joint. This also works during
  // the snare, while the miner can still operate the sprayer.
  mark.set(0, 0.12, 0).applyQuaternion(palm);
  wrist.add(mark);
  space.clear(wrist, 0.103);
  wrist.sub(mark);
  space.clear(wrist, 0.096);
  lower.worldToLocal(wrist);
  turn.setFromUnitVectors(down, wrist.normalize());
  lower.quaternion.multiply(turn);
  steer(lower, -hand.position.y * 0.5, 0.093, space);
  hand.quaternion.copy(lower.getWorldQuaternion(turn).invert().multiply(palm));
}

// Turn the knee round the hip-to-ankle axis. Both soles stay planted
// even if the miner has to fold a leg away from the corner of a crate.
export function foldKnee({ thigh, shin, boot, ankle }, space) {
  shin.getWorldPosition(start);
  space.clear(target.copy(start), 0.146, 0.15, 'miner');
  if (start.distanceToSquared(target) < 1e-8) return;
  const hips = thigh.parent;
  const axis = pole.subVectors(ankle, thigh.position).normalize();
  hips.worldToLocal(start).sub(thigh.position).projectOnPlane(axis);
  hips.worldToLocal(target).sub(thigh.position).projectOnPlane(axis);
  const angle = Math.atan2(mark.crossVectors(start, target).dot(axis), start.dot(target));
  thigh.quaternion.premultiply(turn.setFromAxisAngle(axis, clamp(angle, -0.96, 0.96)));
  boot.quaternion.copy(thigh.quaternion).multiply(shin.quaternion).invert();
}

function dyed(name, [r, g, b]) {
  const original = model(name);
  const { cloth } = original.userData;
  if (!cloth.length) return original;
  const part = original.clone();
  const { color } = part.attributes;
  for (const { start, length, shade } of cloth) {
    for (let i = start; i < start + length; i++) color.setXYZ(i, r * shade, g * shade, b * shade);
  }
  return part;
}

export function minerParts(suit) {
  const { color } = SUITS[suit];
  if (!suits.has(color)) {
    suits.set(color, {
      torso: dyed('torso', color), head: dyed('head', color),
      upperArm: dyed('upperArm', color), forearm: dyed('forearm', color),
      thigh: dyed('thigh', color), shin: dyed('shin', color), boot: dyed('boot', color),
      core: model('core'), sprayer: model('sprayer'), pick: model('pick'), scanner: model('scanner'),
    });
  }
  return suits.get(color);
}
