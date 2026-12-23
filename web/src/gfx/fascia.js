// The shoulders pull the actual enamel into the leg. Work in the intact
// prop so a rivet, the plate below it and both sides of a bevel travel
// together. Reuse the same soft weights on every copy of this object.
import * as THREE from 'three';

const delta = new THREE.Vector3(), strand = new THREE.Vector3();

function falloff(d) {
  return d >= 1 ? 0 : (1 - d) ** 2;
}

export function bindFascia({ parts, limbs }) {
  for (const part of parts) part.fans = [];
  for (const limb of limbs) {
    if (!limb) continue;
    const { site, joint, tendon, bend, girth } = limb;
    const part = parts[joint.plate];
    const p = part.rest.position;
    const axis = new THREE.Vector3(...bend).normalize();
    const vein = new THREE.Vector3(...limb.vein).sub(joint.point);
    const side = new THREE.Vector3().crossVectors(axis, vein);
    if (side.lengthSq() < 1e-6) throw new Error('Move the vein away from the knee axis at site ' + site);
    side.normalize().multiplyScalar(1 / (4.18 * girth));
    const inverseLength = 1 / vein.lengthSq();
    limb.vessel = { vein, side, inverseLength };
    const indices = [], socket = [], ridge = [];
    strand.subVectors(tendon.point, joint.point);
    const lengthSq = Math.max(strand.lengthSq(), 0.0001);
    const radiusSq = (3.53 * girth) ** 2;
    for (let i = 0; i < p.count; i++) {
      delta.fromBufferAttribute(p, i).sub(joint.point);
      const base = falloff(delta.lengthSq() / radiusSq);
      const projection = delta.dot(vein);
      const along = THREE.MathUtils.clamp(projection * inverseLength, 0, 1);
      const offsetSq = Math.max(0, delta.lengthSq() - along * projection);
      const swell = 4 * along * (1 - along) * falloff(offsetSq / (0.55 * radiusSq));
      const t = THREE.MathUtils.clamp(delta.dot(strand) / lengthSq, 0, 1);
      delta.addScaledVector(strand, -t);
      const tip = falloff(delta.lengthSq() / (radiusSq * (0.69 - 0.34 * t)));
      if (!base && !tip && !swell) continue;
      indices.push(3 * i);
      socket.push(base);
      ridge.push(Math.max(tip * t, 0.93 * swell));
    }
    part.fans.push({ site, axis, girth, indices: new Uint32Array(indices),
      socket: new Float32Array(socket), ridge: new Float32Array(ridge) });
  }
}

const shoulder = new THREE.Vector3(), tendon = new THREE.Vector3();
const swing = new THREE.Vector3(), inverse = new THREE.Quaternion();

// Use the previous support stroke, as for the tilt of the whole animal.
// This lets the foot solve against a known surface. The load travels up
// from the socket and reaches the far end of the tendon a beat later.
export function flexPlate({ mesh, fans, joint, phase }, limbs, weight) {
  if (!fans.length || !weight) return false;
  inverse.copy(joint.quaternion).invert();
  const p = mesh.geometry.attributes.position.array;
  for (const { site, axis, girth, indices, socket, ridge } of fans) {
    const leg = limbs[site];
    const echo = leg.active ? leg.echo : 1;
    const scale = girth * weight * 0.69;
    if (leg.active) swing.copy(leg.thrust);
    else swing.set(0, 1, 0);
    shoulder.copy(axis).multiplyScalar(0.8 - 0.47 * swing.y);
    swing.y = 0.64 * swing.y - 0.17;
    shoulder.add(swing.applyQuaternion(inverse)).multiplyScalar(scale);
    const growing = 4 * phase * (1 - phase);
    tendon.copy(axis).multiplyScalar(scale * (0.08 + 0.5 * echo + 0.36 * growing));
    for (let i = 0; i < indices.length; i++) {
      const j = indices[i], a = socket[i], b = ridge[i];
      p[j] += a * shoulder.x + b * tendon.x;
      p[j + 1] += a * shoulder.y + b * tendon.y;
      p[j + 2] += a * shoulder.z + b * tendon.z;
    }
  }
  mesh.geometry.attributes.position.needsUpdate = true;
  return true;
}
