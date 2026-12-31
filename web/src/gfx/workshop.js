// Wearable equipment and its fitted first-person gloves share the workshop models.
import { Quaternion, Vector3 } from 'three';
import { KIT } from '../core.js';
import { atHandle } from './crew.js';
import { cellInHand } from './cell.js';
import { model } from './models.js';

const fitted = new Map();
const frame = new Quaternion(), wrist = new Vector3();
const up = new Vector3(0, 1, 0);

export function kitGeometry(kind) {
  if (!fitted.has(kind)) {
    const source = model(`kit.${kind}`), geometry = source.clone();
    geometry.scale(0.7, 0.7, 0.7);
    geometry.userData = { ...source.userData };
    for (const name of ['handle', 'tip']) {
      if (source.userData[name]) geometry.userData[name] = source.userData[name].clone().multiplyScalar(0.7);
    }
    fitted.set(kind, geometry);
  }
  return fitted.get(kind);
}

let torn;
/** The harness once it has given: one side has let go at the shoulder and hangs off the back by its belt. */
export function tornHarness() {
  if (torn) return torn;
  const source = kitGeometry(KIT.harness);
  torn = source.clone();
  torn.userData = { ...source.userData };
  const { position, normal } = torn.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    // Nothing at the belt, all of it at the top of the loose side.
    const give = Math.max(0, Math.min(1, (x + 0.04) / 0.12)) * Math.max(0, Math.min(1, (y + 0.22) / 0.34));
    const lean = -1.25 * give, c = Math.cos(lean), s = Math.sin(lean);
    const px = 0.1, py = -0.2;
    position.setXYZ(i, px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c, z + 0.11 * give);
    const nx = normal.getX(i), ny = normal.getY(i);
    normal.setXY(i, nx * c - ny * s, nx * s + ny * c);
  }
  torn.computeBoundingSphere();
  return torn;
}

// Where the metal gives: everything past the line swings about a point on it.
const SNAPS = {
  [KIT.drill]: { past: (x, y) => y < -0.19, at: [0.02, -0.2], turn: 0.95 },
  [KIT.crimper]: { past: (x, y) => y > 0.1 && x > 0, at: [0.03, 0.13], turn: -1.25 },
};
const snapped = new Map();
/** A tool that has broken: the bit hangs off the drill, and one jaw off the crimper. */
export function brokenGeometry(kind) {
  if (kind === KIT.harness) return tornHarness();
  const snap = SNAPS[kind], source = kitGeometry(kind);
  if (!snap) return source;
  if (snapped.has(kind)) return snapped.get(kind);
  const geometry = source.clone(), { position, normal } = geometry.attributes, [px, py] = snap.at, c = Math.cos(snap.turn), s = Math.sin(snap.turn);
  geometry.userData = { ...source.userData };
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), nx = normal.getX(i), ny = normal.getY(i);
    if (!snap.past(x, y)) continue;
    position.setXY(i, px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c);
    normal.setXY(i, nx * c - ny * s, nx * s + ny * c);
  }
  geometry.boundingBox = null;
  geometry.computeBoundingSphere();
  snapped.set(kind, geometry);
  return geometry;
}
/** The tool as it is, whole or not. */
export const toolGeometry = ({ kit, broken }) => (broken ? brokenGeometry(kit) : kitGeometry(kit));

export function toolInHand(geometry, material) {
  const tool = cellInHand(material);
  tool.geometry = geometry;
  return tool;
}

// Fit the same wrist offsets used by the suit. The open shoulders stay
// below the lens, and each forearm ends at its glove's actual cuff.
export function toolSleeves(tool, body, twoHands) {
  frame.copy(tool.quaternion).invert();
  for (const { hand, sleeve, upper, side } of tool.userData.arms) {
    hand.visible = sleeve.visible = upper.visible = side > 0 || twoHands;
    atHandle(hand.position, tool, side);
    sleeve.geometry = body.sleeves.forearm;
    upper.geometry = body.sleeves.upperArm;
    upper.position.set(0.42 * side, -0.63, -0.12).sub(tool.position).applyQuaternion(frame);
    wrist.set(0.16 * side, -0.08, 0).applyQuaternion(frame).add(upper.position).sub(hand.position).normalize();
    sleeve.position.copy(hand.position).addScaledVector(wrist, 0.256);
    sleeve.quaternion.setFromUnitVectors(up, wrist);
    wrist.subVectors(upper.position, sleeve.position);
    upper.scale.y = wrist.length() / 0.29;
    upper.quaternion.setFromUnitVectors(up, wrist.normalize());
  }
}
