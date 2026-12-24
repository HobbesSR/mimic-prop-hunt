// Wearable equipment and its fitted first-person gloves share the workshop models.
import { Quaternion, Vector3 } from 'three';
import { JOB, KIT } from '../core.js';
import { atHandle } from './crew.js';
import { cellInHand } from './cell.js';
import { model } from './models.js';

const fitted = new Map();
const frame = new Quaternion(), wrist = new Vector3();
const up = new Vector3(0, 1, 0);

const mending = new Set([JOB.repair, JOB.rebuild, JOB.seal, JOB.fit]);
/** The tool a job puts to use, if this miner wears the right one. */
export function inUse({ job, kit }) {
  return kit === KIT.wrench && mending.has(job) || kit === KIT.crimper && job === JOB.assemble ? kit : KIT.none;
}

/** Where a repair kit sits on the bench's rack, from the bottom. */
export const rackSlot = i => new Vector3(0.27, 0.994 + 0.28 * i, 0);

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
    sleeve.geometry = body.arms[0].lower.geometry;
    upper.geometry = body.arms[0].upper.geometry;
    upper.position.set(0.42 * side, -0.63, -0.12).sub(tool.position).applyQuaternion(frame);
    wrist.set(0.16 * side, -0.08, 0).applyQuaternion(frame).add(upper.position).sub(hand.position).normalize();
    sleeve.position.copy(hand.position).addScaledVector(wrist, 0.256);
    sleeve.quaternion.setFromUnitVectors(up, wrist);
    wrist.subVectors(upper.position, sleeve.position);
    upper.scale.y = wrist.length() / 0.29;
    upper.quaternion.setFromUnitVectors(up, wrist.normalize());
  }
}
