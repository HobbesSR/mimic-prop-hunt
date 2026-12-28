// Continue each torn edge into the soft body. The rim uses exactly the
// positions of the growing plate. A second set of attachment points
// guessed from its bounding box would tear away on the first twist.
import * as THREE from 'three';
import { foldNormals } from './colony.js';
import { VEIN_AXIS } from './shaders.js';

// Run back up the panel, height over its surface, draw towards the
// centre. The cut edge rolls out into a lip before curling over itself.
const ROWS = [
  [0, 0, 0], [-0.06, 0.035, 0], [-0.055, 0.18, 0], [0.11, 0.33, 0],
  [0.46, 0.45, 0], [0.59, 0.61, 0], [0.42, 0.86, 0], [0.08, 1, 0],
  [-0.21, 0.81, 0.012], [-0.32, 0.37, 0.054], [-0.19, 0, 0.19], [0, 0, 0.49], [0, 0, 1],
];

function outline({ attributes: { position, normal, depthToSeam, hinge }, index, userData }) {
  const points = [], links = [], corners = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), side = new THREE.Vector3();
  const out = new THREE.Vector3(), along = new THREE.Vector3();
  function sample(first, last, t) {
    return points.push({ first, last, t, out: new THREE.Vector3(), along: new THREE.Vector3() }) - 1;
  }

  function corner(i, point) {
    const key = point.toArray().map(x => Math.round(x * 1e5)).join();
    if (!corners.has(key)) corners.set(key, sample(i, i, 0));
    return corners.get(key);
  }

  function connect(first, last) {
    a.fromBufferAttribute(position, first);
    b.fromBufferAttribute(position, last);
    const length = a.distanceTo(b);
    if (length < 0.0001) return;
    side.subVectors(b, a).normalize();
    out.fromBufferAttribute(normal, first).normalize();
    along.crossVectors(out, side).normalize();
    const steps = Math.ceil(length / 0.085);
    let left = corner(first, a);
    points[left].out.add(out);
    points[left].along.add(along);
    for (let k = 1; k <= steps; k++) {
      const right = k === steps ? corner(last, b) : sample(first, last, k / steps);
      points[right].out.add(out);
      points[right].along.add(along);
      links.push([left, right]);
      left = right;
    }
  }
  for (let i = 0; i < userData.panelCount; i += 3) {
    if (hinge?.getX(index.getX(i)) > 0.5) continue;
    for (let face = 0; face < 2; face++) {
      // Two vertices on a fault and the third off it define a rim.
      // Keep their winding. A whole end cap contributes no internal edges.
      for (let k = 0; k < 3; k++) {
        const first = index.getX(i + k);
        const last = index.getX(i + (k + 1) % 3);
        const other = index.getX(i + (k + 2) % 3);
        if (depthToSeam.getComponent(first, face) < 1e-5 &&
            depthToSeam.getComponent(last, face) < 1e-5 &&
            depthToSeam.getComponent(other, face) >= 1e-5) connect(first, last);
      }
    }
  }
  for (const point of points) {
    point.out.normalize();
    point.along.normalize();
  }
  // Keep each cross-section contiguous just like a mantle ring. A plate
  // may have several separate contours, including small trim details.
  const n = points.length, indices = [];
  const edges = Int32Array.from({ length: n * 2 }, (_, i) => 3 * Math.floor(i / 2));
  for (const [left, right] of links) {
    edges[left * 2 + 1] = 3 * right;
    edges[right * 2] = 3 * left;
    for (let row = 0; row < ROWS.length - 1; row++) {
      const l = row * n + left, r = row * n + right;
      indices.push(l, r, l + n, r, r + n, l + n);
    }
  }
  return { points, indices, edges };
}

const point = new THREE.Vector3(), end = new THREE.Vector3();
const lip = new THREE.Vector3(), spread = new THREE.Vector3();

export function webPattern(geometry) {
  const { position } = geometry.attributes;
  const { points, indices, edges } = outline(geometry);
  const count = points.length * ROWS.length;
  const pattern = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const mat = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
  for (let i = 0; i < points.length; i++) {
    const { first, last, t } = points[i];
    point.fromBufferAttribute(position, first).lerp(end.fromBufferAttribute(position, last), t);
    const rib = Math.sin(point.x * 28 + point.y * 21 + point.z * 33 + 1.35 * Math.sin(point.z * 14 - point.x * 9));
    const phase = point.dot(VEIN_AXIS);
    points[i].rib = rib;
    const vein = (0.5 + 0.5 * rib) ** 4;
    for (let row = 0; row < ROWS.length; row++) {
      const index = row * points.length + i;
      const strength = 1 - 0.68 * Math.min(1, Math.abs(row - 7) / 4);
      pattern.setXYZ(index, Math.cos(phase), Math.sin(phase), 0);
      color.setXYZ(index, 0.033 + 0.17 * vein + 0.05 * strength, 0.021 + 0.036 * vein, 0.069 + 0.021 * rib);
      mat.setXYZW(index, 0.11, 0.26, (0.1 + 0.47 * vein) * strength, 0.28 + 0.28 * row / (ROWS.length - 1));
    }
  }
  return { points, edges, color, mat, pattern, index: new THREE.Uint16BufferAttribute(indices, 1) };
}

export class Webbing {
  constructor({ points, edges, color, mat, pattern, index }, material) {
    this.points = points;
    this.edges = edges;
    const geometry = new THREE.BufferGeometry();
    const count = points.length * ROWS.length;
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', color);
    geometry.setAttribute('mat', mat);
    geometry.setAttribute('pattern', pattern);
    geometry.setIndex(index);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 2.5);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.layers.enable(1);
  }

  update(part, form, exposure, time) {
    const { joint, mesh } = part;
    this.mesh.visible = exposure > 0 && this.points.length > 0;
    if (!this.mesh.visible) return;
    const pos = mesh.geometry.attributes.position;
    const output = this.mesh.geometry.attributes.position;
    // A low fault can pass under the lip of the panel as it folds.
    // Roll the web against the floor, even while the shell is tilting.
    this.mesh.updateWorldMatrix(true, false);
    const floor = this.mesh.matrixWorld.elements;
    const pulse = Math.sin(time * 5.4);
    const size = exposure * part.reach;
    for (let i = 0; i < this.points.length; i++) {
      const { first, last, t, out, along, rib } = this.points[i];
      point.fromBufferAttribute(pos, first).lerp(end.fromBufferAttribute(pos, last), t);
      point.add(mesh.position).applyQuaternion(joint.quaternion).add(joint.position);
      lip.copy(out).applyQuaternion(joint.quaternion).multiplyScalar(size * (0.036 + 0.015 * rib + 0.003 * pulse));
      spread.copy(along).applyQuaternion(joint.quaternion).multiplyScalar(size * (0.066 + 0.041 * rib));
      for (let row = 0; row < ROWS.length; row++) {
        const [run, height, u] = ROWS[row];
        const arc = 4 * u * (1 - u) * size;
        const waist = u * 0.82 * exposure + arc * (0.049 - 0.061 * rib + pulse * 0.02);
        const x = point.x * (1 - waist) + lip.x * height + spread.x * run;
        const y = point.y + (form.seam - point.y) * u * exposure - arc * 0.054 + lip.y * height + spread.y * run;
        const z = point.z - (point.z + form.hz * 0.23) * waist + lip.z * height + spread.z * run;
        const ground = -(floor[13] + floor[1] * x + floor[9] * z) / floor[5];
        output.setXYZ(row * this.points.length + i, x, row ? Math.max(ground, y) : y, z);
      }
    }
    const normal = this.mesh.geometry.attributes.normal;
    foldNormals(output.array, normal.array, 0, ROWS.length, this.points.length, this.edges);
    output.needsUpdate = normal.needsUpdate = true;
  }
}
