// The bare hunter is one skin from its back to all eight knees. The
// painted weights in Blender carry pressure across each shoulder.
import * as THREE from 'three';
import { STRAINS } from '../core.js';
import { SITES, CUFF } from './sockets.js';

// The last ring above the bend. The shin solver owns it and all
// subsequent rows. _cell on the asset counts from the tail of the mantle.
const KNEE = 6;

export function readCoxae(root, crests, mantle, arm, cheek) {
  const mesh = root?.children[0];
  if (!mesh?.isMesh) throw new Error('Missing bare hunter hips');
  const { attributes, index, morphAttributes } = mesh.geometry;
  const { _cell: cell, _leg: leg, _weight: weight, position, color } = attributes;
  if (!cell || !leg || !weight || !color || !index || mesh.morphTargetDictionary?.Brace === undefined) {
    throw new Error('Preserve the point IDs, skin weights, pigment and Brace on the hips');
  }
  const first = crests[0].rest.length / 3;
  const feet = mantle.rest.length / 3;
  const end = cheek * mantle.sides;
  const stride = arm.sides * arm.rings;
  const sites = Array.from({ length: SITES }, (_, i) => ({
    rim: [], skin: [], start: feet + i * stride,
  }));
  const poses = STRAINS.map((name, strain) => {
    const delta = morphAttributes.position[mesh.morphTargetDictionary[name]];
    if (name !== 'Spindle' && !delta) throw new Error('Missing shoulders for ' + name);
    const { wide, high, hz } = crests[strain].form;
    const back = mantle.rest.slice(0, 3 * end);
    const rest = new Float32Array(3 * (feet + SITES * stride));
    const point = new THREE.Vector3(), offset = new THREE.Vector3();
    for (let i = 0; i < cell.count; i++) {
      const id = cell.getX(i);
      point.fromBufferAttribute(position, i);
      if (delta) point.add(offset.fromBufferAttribute(delta, i));
      point.applyMatrix4(mesh.matrix);
      point.toArray(rest, id * 3);
      if (id < end) point.set(point.x / wide, point.y / high, point.z / (hz + 0.105)).toArray(back, id * 3);
    }
    return { back, rest };
  });

  const brace = morphAttributes.position[mesh.morphTargetDictionary.Brace];
  const linear = new THREE.Matrix3().setFromMatrix4(mesh.matrix);
  const paint = [], rings = new Map();
  const openings = new Uint8Array(end).fill(1);
  for (let i = 0; i < cell.count; i++) {
    const id = cell.getX(i);
    if (id < end) openings[id] = 0;
    const site = sites[leg.getX(i) - 1];
    const load = weight.getX(i);
    if (!load || (id >= feet && (id - feet) % stride >= KNEE * CUFF)) continue;
    if (!site || !(load > 0 && load <= 1)) throw new Error('Invalid shoulder weight on cell ' + id);
    rings.set(first + id, []);
    const press = new THREE.Vector3().fromBufferAttribute(brace, i).applyMatrix3(linear);
    site.skin.push({ id, press, weight: load });
    const base = id < feet ? mantle.pigment : arm.pigment;
    const offset = id < feet ? id : id - site.start;
    const bare = new THREE.Vector3().fromBufferAttribute(color, i);
    const flat = new THREE.Vector3().fromArray(base, offset * 3);
    paint.push({ vertex: first + id, flat, bare });
  }

  const triangles = Uint16Array.from(index.array, i => cell.getX(i));
  const links = connections(triangles, first, rings);
  // The joined surface and the closed mantle use the same number of
  // triangles. Replace only the back, keeping the moving mouth intact.
  const joined = [], border = new Set();
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
    if (Math.min(a, b, c) >= feet) continue;
    joined.push(first + a, first + b, first + c);
    const outer = Math.max(a, b, c);
    if (outer < feet) continue;
    const site = sites[Math.floor((outer - feet) / stride)];
    for (const id of [a, b, c]) {
      if (id < feet && !border.has(id)) site.rim.push(id);
      border.add(id);
    }
  }
  if (joined.length !== end * 6 || sites.some(site => site.rim.length !== 20)) {
    throw new Error('Check the eight leg sockets in the hips');
  }
  const closed = Uint16Array.from(mantle.indices.subarray(0, joined.length), i => first + i);
  const neighbors = new Map(Array.from(border, id => [first + id, rings.get(first + id)]));
  return { first, feet, sites, poses, paint, closed, joined: Uint16Array.from(joined), neighbors, openings, ...links };
}

function connections(triangles, first, rings) {
  for (let i = 0; i < triangles.length; i += 3) {
    const a = first + triangles[i], b = first + triangles[i + 1], c = first + triangles[i + 2];
    rings.get(a)?.push(b, c);
    rings.get(b)?.push(c, a);
    rings.get(c)?.push(a, b);
  }
  // Precompute the triangle fans of the mobile skin, in float offsets.
  const points = [], links = [];
  for (const [id, fan] of rings) {
    points.push(3 * id, fan.length / 2);
    for (let i = 0; i < fan.length; i += 2) links.push(3 * fan[i]);
  }
  return { points: Uint16Array.from(points), links: Uint16Array.from(links) };
}

const hip = new THREE.Vector3(), knee = new THREE.Vector3();
const point = new THREE.Vector3(), base = new THREE.Vector3(), motion = new THREE.Vector3();

export function changeSkin(g, { joined, closed, paint }, before, amount) {
  if (Boolean(before) !== Boolean(amount)) {
    g.index.array.set(amount ? joined : closed, g.userData.crestCount);
    g.index.needsUpdate = true;
  }
  const color = g.attributes.color;
  for (const { vertex, flat, bare } of paint) {
    point.lerpVectors(flat, bare, amount);
    color.setXYZ(vertex, point.x, point.y, point.z);
  }
  color.needsUpdate = true;
}

// The two ends of each upper leg are live. One breathes with the torso,
// the other bends with the shin. Move the sculpt by their displacements.
export function seatLeg(vertices, rig, strain, leg, amount) {
  const { sites, poses, first, feet } = rig;
  const { start, skin, rim } = sites[leg.site];
  const { rest } = poses[strain];
  hip.set(0, 0, 0);
  for (const id of rim) {
    hip.add(point.fromBufferAttribute(vertices, first + id)).sub(base.fromArray(rest, id * 3));
  }
  hip.divideScalar(rim.length);
  const ring = start + KNEE * CUFF;
  knee.set(0, 0, 0);
  for (let j = ring; j < ring + CUFF; j++) {
    knee.add(point.fromBufferAttribute(vertices, first + j)).sub(base.fromArray(rest, j * 3));
  }
  knee.divideScalar(CUFF).sub(hip);
  const load = leg.load + leg.impact * 0.36;
  for (const { id, weight, press } of skin) {
    const i = first + id;
    point.fromBufferAttribute(vertices, i);
    if (id < feet) {
      point.addScaledVector(knee, weight * amount);
    } else {
      const end = ring + (id - start) % CUFF;
      motion.fromBufferAttribute(vertices, first + end).sub(base.fromArray(rest, end * 3));
      motion.lerpVectors(hip, motion, weight);
      point.lerp(base.fromArray(rest, id * 3).add(motion), amount);
    }
    point.addScaledVector(press, load * amount);
    vertices.setXYZ(i, point.x, point.y, point.z);
  }
}

// Grid neighbours on opposite sides of a cut no longer describe the
// tangent. Use the shared triangles around just the two welded rings.
const sum = new THREE.Vector3(), root = new THREE.Vector3(), next = new THREE.Vector3();

export function seamNormals(vertices, normals, { neighbors }) {
  for (const [id, fan] of neighbors) {
    point.fromBufferAttribute(vertices, id);
    sum.set(0, 0, 0);
    for (let i = 0; i < fan.length; i += 2) {
      root.fromBufferAttribute(vertices, fan[i]).sub(point);
      next.fromBufferAttribute(vertices, fan[i + 1]).sub(point);
      sum.add(root.cross(next).normalize());
    }
    sum.normalize();
    normals.setXYZ(id, sum.x, sum.y, sum.z);
  }
}

// Spread the difference from the sculpt across each join. Retaining
// some of the rest curvature keeps a lifting thigh full at the crease.
export function relaxShoulders(vertices, rig, strain, seat) {
  const amount = 0.81 * seat;
  const { first, points, links, poses } = rig;
  const { rest } = poses[strain];
  const start = first * 3;
  const stiffness = 0.53;
  for (let pass = 0; pass < 4; pass++) {
    let next = 0;
    for (let i = 0; i < points.length; i += 2) {
      const v = points[i], count = points[i + 1];
      let x = 0, y = 0, z = 0;
      const end = next + count;
      for (; next < end; next++) {
        const k = links[next];
        x += vertices[k] - stiffness * rest[k - start];
        y += vertices[k + 1] - stiffness * rest[k - start + 1];
        z += vertices[k + 2] - stiffness * rest[k - start + 2];
      }
      vertices[v] += (x / count + stiffness * rest[v - start] - vertices[v]) * amount;
      vertices[v + 1] += (y / count + stiffness * rest[v - start + 1] - vertices[v + 1]) * amount;
      vertices[v + 2] += (z / count + stiffness * rest[v - start + 2] - vertices[v + 2]) * amount;
    }
  }
}

// On the inside of a bent knee several rows of skin try to occupy the
// same space. Spread that turn along each strand, leaving both ends fixed.
export function roundKnee(vertices, first, seat) {
  const stride = 3 * CUFF;
  const begin = 3 * first + 4 * stride;
  for (let pass = 0; pass < 4; pass++) {
    for (let side = begin; side < begin + stride; side++) {
      let previous = vertices[side - stride];
      for (let row = 4, i = side; row <= 12; row++, i += stride) {
        const weight = 0.68 * seat * (1 - ((row - 7.6) / 5) ** 2);
        const current = vertices[i];
        vertices[i] += weight * (0.5 * (previous + vertices[i + stride]) - current);
        previous = current;
      }
    }
  }
}
