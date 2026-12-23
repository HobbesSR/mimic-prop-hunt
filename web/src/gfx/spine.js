// Articulated paths in metres. The two attachments are hard constraints.
// The bend between them starts from the previous pose, even on a reversal.
import { Vector3 } from 'three';

const delta = new Vector3();

function place(joint, pivot, length) {
  delta.subVectors(joint, pivot);
  const d = delta.length();
  if (d > 1e-8) joint.copy(pivot).addScaledVector(delta, length / d);
}

/** FABRIK, with a small elastic correction to keep both ends exactly planted. */
export function reach(points, target, length, constrain) {
  const last = points.length - 1;
  const root = points[0];
  const spacing = Math.max(length, root.distanceTo(target)) / last;
  for (let pass = 0; pass < 6; pass++) {
    points[last].copy(target);
    for (let i = last - 1; i > 0; i--) place(points[i], points[i + 1], spacing);
    for (let i = 1; i <= last; i++) {
      place(points[i], points[i - 1], spacing);
      if (i < last) constrain(points[i], i / last);
    }
    if (points[last].distanceToSquared(target) < 1e-8) break;
  }
  delta.subVectors(target, points[last]);
  for (let i = 1; i < last; i++) points[i].addScaledVector(delta, i / last);
  points[last].copy(target);
}

const reflected = new Vector3();

// Limit the crease where a loose span meets a planted one. Resample in
// metres afterwards so the fine loops stay evenly spaced round the bend.
const previous = new Vector3();
const current = new Vector3();
const samples = [];
const arc = [];

export function smoothAxis(axis) {
  const last = axis.length - 1;
  for (let pass = 0; pass < 5; pass++) {
    previous.copy(axis[0]);
    for (let i = 1; i < last; i++) {
      current.copy(axis[i]);
      axis[i].multiplyScalar(0.46).addScaledVector(previous, 0.27).addScaledVector(axis[i + 1], 0.27);
      previous.copy(current);
    }
  }
  arc[0] = 0;
  for (let i = 0; i <= last; i++) {
    (samples[i] ??= new Vector3()).copy(axis[i]);
    if (i) arc[i] = arc[i - 1] + axis[i].distanceTo(axis[i - 1]);
  }
  let left = 0;
  for (let i = 1; i < last; i++) {
    const at = i * arc[last] / last;
    while (left < last - 1 && arc[left + 1] < at) left++;
    const t = (at - arc[left]) / Math.max(1e-8, arc[left + 1] - arc[left]);
    axis[i].lerpVectors(samples[left], samples[left + 1], t);
  }
  // A long reach leaves very few rings to round a small cuff. Keep each
  // centre inside a disc about its neighbours' midpoint. Work from both
  // ends so any compression spreads away from the bonded pad.
  for (let pass = 0; pass < 12; pass++) {
    let bent = false;
    for (let i = 1; i < last; i++) {
      const j = pass % 2 ? last - i : i;
      const a = axis[j - 1], b = axis[j + 1];
      current.lerpVectors(a, b, 0.5);
      const limit = 0.195 ** 2 * a.distanceToSquared(b);
      const bend = axis[j].distanceToSquared(current);
      if (bend > limit) {
        axis[j].lerp(current, 1 - Math.sqrt(limit / bend));
        if (bend > limit * 1.04) bent = true;
      }
    }
    if (!bent) break;
  }
}

// Carry a ring's normal along the centreline by double reflection. Projecting
// a fixed up vector would turn the pad inside out at a vertical tangent.
export function transport(normal, from, to, chord) {
  const span = chord.lengthSq();
  if (span < 1e-14) return;
  normal.addScaledVector(chord, -2 * normal.dot(chord) / span);
  reflected.copy(from).addScaledVector(chord, -2 * from.dot(chord) / span).sub(to);
  const bend = reflected.lengthSq();
  if (bend > 1e-14) normal.addScaledVector(reflected, -2 * normal.dot(reflected) / bend);
}

export function perpendicular(normal, tangent) {
  normal.addScaledVector(tangent, -tangent.dot(normal));
  if (normal.lengthSq() < 1e-8) {
    if (Math.abs(tangent.y) < 0.8) normal.set(0, 1, 0);
    else normal.set(1, 0, 0);
    normal.addScaledVector(tangent, -tangent.dot(normal));
  }
  normal.normalize();
}
