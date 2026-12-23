// Parts face -z and move about the asset origins in the suit fitting.
import { Quaternion, Vector3 } from 'three';
import { clamp } from '../session.js';
import { model, SUITS } from './models.js';

const suits = new WeakMap();

const down = new Vector3(0, -1, 0);
const elbow = new Vector3(), wrist = new Vector3(), pole = new Vector3();
const shoulder = new Quaternion(), forearm = new Quaternion();

// Solve a two-bone push in chest space. Keep the elbow outside the ribs
// and the palm on the point of resistance while the mouth moves.
export function brace({ upper, lower }, palm, side, pressure) {
  const first = -lower.position.y, second = 0.31;
  wrist.subVectors(palm, upper.position);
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
