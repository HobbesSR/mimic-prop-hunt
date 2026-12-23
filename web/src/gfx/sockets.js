// Anatomy in the coordinates of the intact prop (+z is the front).
// Sites run from the front round the right side and back up the left.
// Keeping them in order lets a planted foot survive a change of shell.
import * as THREE from 'three';

export const SITES = 8;
export const CUFF = 12;

// The thick joint and its thinner tendon grip two places on one plate.
// Bend is the offset to the projecting knuckle. The toe is on the floor.
const leg = (site, joint, tendon, bend, toe, girth) => ({ site, joint, tendon, bend, toe, girth });
const mirror = ([x, ...rest]) => [-x, ...rest];
function pair(site, joint, tendon, bend, toe, girth) {
  return [
    leg(site, joint, tendon, bend, toe, girth),
    leg(7 - site, mirror(joint), mirror(tendon), mirror(bend), mirror(toe), girth),
  ];
}

const LIMBS = [
  // Crate. The corner irons bend out like haunches. One short claw
  // hooks out of the diagonal tear beneath the painted panel.
  [
    ...pair(0, [0.42, 0.19, 0.49], [0.44, 0.48, 0.5], [0.22, 0.14, 0.12], [0.86, 0.77], 0.128),
    leg(6, [-0.47, 0.34, 0.2], [-0.47, 0.39, -0.13], [-0.26, 0.02, 0.06], [-0.97, 0.14], 0.073),
    ...pair(3, [0.48, 0.13, -0.42], [0.49, 0.37, -0.44], [0.25, 0.08, -0.24], [0.74, -0.94], 0.113),
  ],
  // Barrel. The lower hoop unwinds in one direction all the way round.
  Array.from({ length: 6 }, (_, i) => {
    const a = (i + 0.5) * Math.PI / 3;
    const point = (r, y, turn) => [r * Math.sin(a + turn), y, r * Math.cos(a + turn)];
    return leg([0, 1, 3, 4, 5, 7][i], point(0.32, 0.25, 0), point(0.33, 0.35, -0.36),
      point(0.29, 0.11, 0.59), [0.81 * Math.sin(a + 0.32), 0.81 * Math.cos(a + 0.32)], 0.095);
  }),
  // Locker. Long stays peel down both door jambs to a high knee.
  [
    ...pair(0, [0.4, 0.72, 0.25], [0.41, 1.19, 0.22], [0.22, 0.06, 0.3], [0.72, 0.73], 0.09),
    ...pair(2, [0.41, 0.21, -0.08], [0.41, 0.48, -0.14], [0.28, 0.24, -0.11], [0.92, -0.07], 0.108),
    ...pair(3, [0.24, 0.46, -0.3], [0.1, 0.72, -0.3], [0.13, 0.18, -0.28], [0.49, -0.79], 0.077),
  ],
  // Toolbox. Short fingers out of the drawer runners, wide rubber heels.
  [
    ...pair(0, [0.33, 0.21, 0.3], [0.1, 0.23, 0.32], [0.04, 0.05, 0.25], [0.51, 0.75], 0.075),
    ...pair(1, [0.53, 0.36, 0.09], [0.53, 0.43, -0.16], [0.26, -0.02, 0.09], [0.99, 0.24], 0.094),
    ...pair(3, [0.43, 0.08, -0.2], [0.53, 0.23, -0.27], [0.16, 0.16, -0.27], [0.75, -0.73], 0.115),
  ],
  // Cart. Four broad wheel hubs carry the load. The front pair pitches
  // forward while the rear pair wraps under the axle.
  [
    ...pair(0, [0.44, 0.16, 0.44], [0.49, 0.29, 0.44], [0.32, 0.19, 0.19], [1.04, 0.74], 0.143),
    ...pair(3, [0.44, 0.16, -0.44], [0.34, 0.24, -0.44], [0.34, 0.09, -0.24], [0.87, -1.02], 0.137),
  ],
  // Cylinders. A pair of feelers from the centre bottle between two
  // load-bearing forks. Leave room for the stagger of the tank rack.
  [
    ...pair(0, [0.08, 0.25, 0.17], [0.06, 0.5, 0.17], [0.08, 0.06, 0.32], [0.33, 0.8], 0.069),
    ...pair(1, [0.39, 0.29, -0.03], [0.4, 0.56, -0.1], [0.24, 0.17, 0.12], [0.79, 0.28], 0.116),
    ...pair(3, [0.26, 0.12, -0.21], [0.36, 0.3, -0.19], [0.09, 0.07, -0.29], [0.59, -0.73], 0.092),
  ],
  // Generator. Wrap the high vent and panel, then straddle the skid.
  [
    leg(0, [0.42, 0.27, 0.44], [0.58, 0.52, 0.44], [0.06, 0.13, 0.23], [0.46, 0.94], 0.09),
    leg(7, [-0.42, 0.33, 0.43], [-0.19, 0.46, 0.43], [-0.12, 0.02, 0.21], [-0.69, 0.81], 0.105),
    ...pair(1, [0.68, 0.17, 0.18], [0.68, 0.34, 0.04], [0.28, 0.16, 0.09], [1.11, 0.33], 0.117),
    ...pair(3, [0.54, 0.09, -0.43], [0.5, 0.33, -0.42], [0.18, 0.18, -0.25], [0.81, -0.87], 0.12),
  ],
  // Chair. Each caster sprouts one narrow, swept-back spur.
  Array.from({ length: 5 }, (_, i) => {
    const a = i * Math.PI * 0.4;
    const spoke = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    return leg([0, 1, 3, 5, 6][i], spoke(0.28, 0.04), spoke(0.11, 0.075),
      [0.29 * Math.sin(a - 0.2), 0.26, 0.29 * Math.cos(a - 0.2)],
      [0.8 * Math.sin(a + 0.14), 0.8 * Math.cos(a + 0.14)], 0.074);
  }),
  // Vending machine. A pale narrow pair reaches from the delivery slot.
  [
    leg(0, [0.09, 0.28, 0.38], [-0.03, 0.42, 0.38], [0.14, 0.09, 0.27], [0.28, 0.92], 0.068),
    leg(7, [-0.34, 0.28, 0.38], [-0.18, 0.42, 0.38], [-0.05, 0.1, 0.31], [-0.47, 0.91], 0.065),
    ...pair(1, [0.49, 0.48, 0.25], [0.49, 0.85, 0.18], [0.27, 0.21, 0.14], [0.99, 0.43], 0.135),
    ...pair(3, [0.4, 0.19, -0.41], [0.46, 0.53, -0.41], [0.23, 0.26, -0.23], [0.78, -0.97], 0.124),
  ],
  // Boulder. Unequal, low claws around the geode and its smaller outcrop.
  [
    leg(0, [0.4, 0.19, 0.39], [0.52, 0.28, 0.21], [0.22, 0.1, 0.19], [0.84, 0.73], 0.136),
    leg(1, [0.54, 0.22, 0.05], [0.5, 0.4, 0.09], [0.27, 0.04, 0.08], [1.02, 0.01], 0.1),
    leg(2, [0.39, 0.16, -0.25], [0.45, 0.32, -0.14], [0.25, 0.02, -0.21], [0.76, -0.68], 0.092),
    leg(3, [0.01, 0.26, -0.48], [0.15, 0.32, -0.46], [0.03, 0.15, -0.24], [0.24, -0.98], 0.125),
    leg(5, [-0.43, 0.31, -0.23], [-0.26, 0.43, -0.36], [-0.31, 0.09, -0.13], [-0.8, -0.7], 0.137),
    leg(6, [-0.49, 0.2, 0.08], [-0.43, 0.38, 0.18], [-0.12, 0.01, 0.24], [-0.9, 0.39], 0.086),
    leg(7, [-0.15, 0.21, 0.44], [-0.23, 0.38, 0.38], [-0.14, 0.06, 0.17], [-0.37, 0.98], 0.103),
  ],
  // Stack. Long diagonal outriggers at the high band keep the pile upright.
  [
    ...pair(0, [0.37, 0.08, 0.49], [0.16, 0.09, 0.49], [0.13, 0.14, 0.23], [0.69, 0.92], 0.11),
    ...pair(2, [0.52, 0.69, -0.14], [0.52, 0.71, 0.18], [0.36, -0.16, 0.02], [1.09, -0.24], 0.121),
    ...pair(3, [0.46, 0.11, -0.48], [0.5, 0.35, -0.46], [0.18, 0.08, -0.18], [0.65, -0.89], 0.095),
  ],
  // Cradle. A tripod of arched sepals continues the three cage wires.
  [0, 1, 2].map(i => {
    const a = i * Math.PI * 2 / 3 + 0.5;
    const radial = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    return leg([0, 3, 6][i], radial(0.19, 0.61), radial(0.14, 0.32),
      radial(0.37, -0.09), [0.87 * Math.sin(a + 0.08), 0.87 * Math.cos(a + 0.08)], 0.105);
  }),
  // Desk. Curl out of both pedestals. Two short toes hook inwards
  // beneath the worktop where the operator would put their knees.
  [
    ...pair(0, [0.36, 0.27, 0.26], [0.36, 0.51, 0.14], [-0.08, 0.08, 0.28], [0.27, 0.79], 0.077),
    ...pair(1, [0.76, 0.17, 0.26], [0.76, 0.39, 0.33], [0.21, 0.18, 0.11], [1.11, 0.63], 0.112),
    ...pair(3, [0.64, 0.26, -0.36], [0.72, 0.54, -0.36], [0.19, 0.16, -0.27], [0.86, -0.87], 0.127),
  ],
  // Cable drum. Two limbs on each flange, a loose winding on each side.
  [
    ...pair(0, [0.27, 0.18, 0.38], [0.42, 0.38, 0.38], [0.14, 0.01, 0.21], [0.52, 0.85], 0.091),
    ...pair(2, [0.36, 0.45, -0.02], [0.33, 0.67, 0.1], [0.33, 0.06, 0.12], [0.96, -0.12], 0.119),
    ...pair(3, [0.28, 0.13, -0.38], [0.09, 0.05, -0.38], [0.28, 0.13, -0.14], [0.68, -0.83], 0.106),
  ],
];

const tri = new THREE.Triangle(), nearest = new THREE.Vector3(), weights = new THREE.Vector3();

// Pin to the original unhinged surface. The same three vertices move with
// the curl of a growing plate, including the triangles split at a fault.
function pin(parts, point, onPlate = null) {
  const aim = new THREE.Vector3(...point);
  let best = Infinity, hit;
  parts.forEach(({ rest }, plate) => {
    if (onPlate !== null && plate !== onPlate) return;
    const { position, hinge } = rest;
    for (let i = 0; i < position.count; i += 3) {
      if (hinge && hinge.getX(i) > 0.5) continue;
      tri.a.fromBufferAttribute(position, i);
      tri.b.fromBufferAttribute(position, i + 1);
      tri.c.fromBufferAttribute(position, i + 2);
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

export function bindLimbs(kind, parts) {
  const rig = Array(SITES).fill(null);
  for (const limb of LIMBS[kind]) {
    const joint = pin(parts, limb.joint);
    const tendon = pin(parts, limb.tendon, joint.plate);
    rig[limb.site] = { ...limb, joint, tendon, cuff: collar(parts, limb, joint, tendon) };
  }
  return rig;
}

const vertex = new THREE.Vector3();
export function follow(out, { plate, i, weights }, parts, seam) {
  const { joint, mesh } = parts[plate];
  if (!joint.visible) return out.set(0, 0, 0);
  const p = mesh.geometry.attributes.position;
  out.fromBufferAttribute(p, i).multiplyScalar(weights.x);
  out.addScaledVector(vertex.fromBufferAttribute(p, i + 1), weights.y);
  out.addScaledVector(vertex.fromBufferAttribute(p, i + 2), weights.z);
  out.add(mesh.position).applyQuaternion(joint.quaternion).add(joint.position);
  out.y -= seam;
  return out;
}
