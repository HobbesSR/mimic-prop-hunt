// Anatomy in the coordinates of the intact prop (+z is the front).
// Sites run from the front round the right side and back up the left.
// Keeping them in order lets a planted foot survive a change of shell.
import * as THREE from 'three';

export const SITES = 8;
export const CUFF = 12;

const tri = new THREE.Triangle(), nearest = new THREE.Vector3(), weights = new THREE.Vector3();

// Pin to the original unhinged surface. The same three vertices move with
// the curl of a growing plate, including the triangles split at a fault.
function pin(parts, point, onPlate = null) {
  const aim = new THREE.Vector3(...point);
  let best = Infinity, hit;
  parts.forEach(({ rest, index, panelCount }, plate) => {
    if (onPlate !== null && plate !== onPlate) return;
    const { position, hinge } = rest;
    for (let i = 0; i < panelCount; i += 3) {
      if (hinge?.getX(index.getX(i)) > 0.5) continue;
      tri.a.fromBufferAttribute(position, index.getX(i));
      tri.b.fromBufferAttribute(position, index.getX(i + 1));
      tri.c.fromBufferAttribute(position, index.getX(i + 2));
      tri.closestPointToPoint(aim, nearest);
      const distance = nearest.distanceToSquared(aim);
      if (distance < best && tri.getBarycoord(nearest, weights)) {
        best = distance;
        hit = { plate, i, point: nearest.clone(), weights: weights.clone() };
      }
    }
  });
  if (!hit) throw new Error(`No fixed surface near ${point}`);
  return hit;
}

// Walk round the shoulder in the same direction as the leg rings. Plant
// each scallop separately, even where the foot grows over a corner or hub.
function collar(parts, { bend, girth }, joint, tendon) {
  const axis = new THREE.Vector3(...bend).normalize();
  const side = new THREE.Vector3(axis.z, 0, -axis.x).normalize();
  const up = new THREE.Vector3().crossVectors(axis, side);
  const along = new THREE.Vector3().subVectors(tendon.point, joint.point);
  const direction = new THREE.Vector3(), point = new THREE.Vector3();
  return Array.from({ length: CUFF }, (_, i) => {
    const angle = i * 2 * Math.PI / CUFF;
    direction.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
    const reach = girth * (1.39 + 0.48 * Math.cos(5 * angle));
    const toward = Math.max(0, direction.dot(along) / (along.length() || 1));
    point.copy(joint.point).addScaledVector(direction, reach).addScaledVector(along, 0.66 * toward ** 3);
    return pin(parts, point, joint.plate);
  });
}

export function bindSockets(limbs, parts) {
  for (const [plate, part] of parts.entries()) {
    part.pads = part.pads.map(({ point, radius }) => ({ ...pin(parts, point, plate), radius }));
  }
  const rig = Array(SITES).fill(null);
  for (const limb of limbs) {
    if (!Number.isInteger(limb.site) || limb.site < 0 || limb.site >= SITES) {
      throw new Error(`Invalid leg site ${limb.site}`);
    }
    const joint = pin(parts, limb.joint);
    const tendon = pin(parts, limb.tendon, joint.plate);
    rig[limb.site] = { ...limb, joint, tendon, cuff: collar(parts, limb, joint, tendon) };
  }
  return { parts, limbs: rig };
}

const vertex = new THREE.Vector3();
export function follow(out, pin, parts, seam) {
  return onPlate(out, pin, parts[pin.plate], seam);
}

export function onPlate(out, { i, weights }, { joint, mesh, index }, seam) {
  if (!joint.visible) return out.set(0, 0, 0);
  const p = mesh.geometry.attributes.position;
  out.fromBufferAttribute(p, index.getX(i)).multiplyScalar(weights.x);
  out.addScaledVector(vertex.fromBufferAttribute(p, index.getX(i + 1)), weights.y);
  out.addScaledVector(vertex.fromBufferAttribute(p, index.getX(i + 2)), weights.z);
  out.add(mesh.position).applyQuaternion(joint.quaternion).add(joint.position);
  out.y -= seam;
  return out;
}
