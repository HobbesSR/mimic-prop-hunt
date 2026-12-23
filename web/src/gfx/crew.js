// Parts face -z and move about the asset origins in the suit fitting.
import { DynamicDrawUsage, Quaternion, Vector3 } from 'three';
import { clamp } from '../session.js';
import { model, SUITS } from './models.js';

const suits = new WeakMap();

const down = new Vector3(0, -1, 0);
const elbow = new Vector3(), wrist = new Vector3(), pole = new Vector3();
const shoulder = new Quaternion(), forearm = new Quaternion(), palm = new Quaternion();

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
