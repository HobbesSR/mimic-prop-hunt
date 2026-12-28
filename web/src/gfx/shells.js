// Each imitation comes apart along its own seams. Rigid plates pivot around
// the soft body, carrying the paint, wear coordinates and hinges of the prop.
import * as THREE from 'three';
import { KINDS } from '../core.js';
import { lerp } from '../session.js';
import { anatomy, model } from './models.js';

export function formOf(pose) {
  if (pose.native) return anatomy.crests[pose.strain].form;
  return model(KINDS[pose.kind].name).userData.form;
}

// Sample the Blender lattice after cutting. A rivet, its broad backing
// panel and a new vertex on a seam must bend together. Bake once per prop.
export function sculpt(position, { size: [u, v, w], grid, offsets }) {
  const toGrid = new THREE.Matrix4().set(...grid);
  const low = new THREE.Vector3(), high = new THREE.Vector3(u - 1, v - 1, w - 1);
  const p = new THREE.Vector3();
  const pull = new Float32Array(position.count * 3);
  function layer(start, x, y) {
    const end = start + 3 * u;
    const near = lerp(offsets[start], offsets[start + 3], x);
    const far = lerp(offsets[end], offsets[end + 3], x);
    return lerp(near, far, y);
  }
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(toGrid).clamp(low, high);
    const a = Math.min(Math.floor(p.x), u - 2);
    const b = Math.min(Math.floor(p.y), v - 2);
    const c = Math.min(Math.floor(p.z), w - 2);
    const base = 3 * (a + u * (b + v * c));
    const x = p.x - a, y = p.y - b, z = p.z - c;
    for (let axis = 0; axis < 3; axis++) {
      const first = layer(base + axis, x, y);
      const last = layer(base + axis + 3 * u * v, x, y);
      pull[3 * i + axis] = lerp(first, last, z);
    }
  }
  return pull;
}

// Aim each cutting plane into the opening. Keep the THREE objects with
// the bent pattern so the original prop's rig stays serializable.
function seams(node, faces) {
  if (!node.plane) return { ...node, faces };
  const plane = new THREE.Plane().setComponents(...node.plane);
  return {
    plane: node.plane,
    below: seams(node.below, [...faces, plane]),
    above: seams(node.above, [...faces, plane.clone().negate()]),
  };
}

// Long panels need intermediate points to bow around the soft body.
// Bisect the longest edge so both faces at a bevel acquire matching cuts.
function panel(a, b, c, triangles) {
  const ab = span(a, b), bc = span(b, c), ca = span(c, a);
  const longest = Math.max(ab, bc, ca);
  if (longest <= 0.222 ** 2) {
    triangles.push(a, b, c);
    return;
  }
  if (longest === bc) [a, b, c] = [b, c, a];
  else if (longest === ca) [a, b, c] = [c, a, b];
  const mid = a.map((v, i) => (v + b[i]) * 0.5);
  panel(a, mid, c, triangles);
  panel(mid, b, c, triangles);
}

function span(a, b) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

// Cut once, bend every frame. Adjacent triangles can share a moving point
// within a plate, but never across a crease, paint boundary, hinge or fault.
function indexPlate(triangles) {
  const points = [], buckets = new Map();
  const indices = triangles.map(corner => {
    // Bucket by position, then compare every attribute before sharing.
    const key = corner[0] + 17 * corner[1] + 31 * corner[2];
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    for (const index of bucket) {
      const point = points[index];
      if (point === corner || point.every((v, i) => Object.is(v, corner[i]))) return index;
    }
    bucket.push(points.length);
    return points.push(corner) - 1;
  });
  return { points, indices };
}

// Split the unindexed triangles once per prop, before any animation. Lighting
// and the headlamp shadow then see the very same pieces, from either side.
export function shellParts(geometry) {
  const shell = seams(geometry.userData.split, []);
  const attributes = Object.entries(geometry.attributes);
  const vertex = (i) => {
    const v = [];
    for (const [, { array, itemSize }] of attributes) {
      for (let k = 0; k < itemSize; k++) v.push(array[i * itemSize + k]);
    }
    return v;
  };
  const pieces = new Map();
  function cut(node, polygon, layer) {
    if (!node.plane) {
      if (!pieces.has(node)) pieces.set(node, { panel: [], trim: [] });
      const triangles = pieces.get(node)[layer];
      for (let i = 2; i < polygon.length; i++) panel(polygon[0], polygon[i - 1], polygon[i], triangles);
      return;
    }
    const [x, y, z, w] = node.plane;
    const distance = (p) => {
      const d = x * p[0] + y * p[1] + z * p[2] + w;
      return Math.abs(d) < 1e-6 ? 0 : d;
    };
    // A box sitting on another box has two coincident faces. Keep each
    // with the box it caps, including when its height rounded to a float.
    if (polygon.every((p) => distance(p) === 0)) {
      const [, , , nx, ny, nz] = polygon[0];
      cut(x * nx + y * ny + z * nz > 0 ? node.below : node.above, polygon, layer);
      return;
    }
    const below = [], above = [];
    let a = polygon.at(-1), da = distance(a);
    for (const b of polygon) {
      const db = distance(b);
      if (da * db < 0) {
        const t = da / (da - db);
        const edge = a.map((v, i) => v + t * (b[i] - v));
        below.push(edge);
        above.push(edge);
      }
      if (db <= 0) below.push(b);
      if (db >= 0) above.push(b);
      a = b;
      da = db;
    }
    if (below.length >= 3) cut(node.below, below, layer);
    if (above.length >= 3) cut(node.above, above, layer);
  }
  for (let i = 0; i < geometry.attributes.position.count; i += 3) {
    const layer = geometry.userData.trim?.[i / 3] ? 'trim' : 'panel';
    cut(shell, [vertex(i), vertex(i + 1), vertex(i + 2)], layer);
  }
  const parts = [];
  for (const [joint, { panel, trim }] of pieces) {
    // A latch rides the plate. Only the underlying panels grow a torn
    // lip and support the legs, even where a cut crosses a fitting.
    const { points, indices } = indexPlate(panel.concat(trim));
    const g = new THREE.BufferGeometry();
    g.setIndex(indices);
    g.userData.panelCount = panel.length;
    let offset = 0;
    for (const [key, { itemSize }] of attributes) {
      const data = new Float32Array(itemSize * points.length);
      points.forEach((v, i) => {
        for (let k = 0; k < itemSize; k++) data[i * itemSize + k] = v[offset + k];
      });
      g.setAttribute(key, new THREE.BufferAttribute(data, itemSize));
      offset += itemSize;
    }
    const vertex = new THREE.Vector3();
    // Count in widths of this plate's living edge. A thin spool flange
    // and the walls of a locker need very different distances.
    const depth = new THREE.BufferAttribute(new Float32Array(points.length * 2).fill(10), 2);
    for (let i = 0; i < points.length; i++) {
      vertex.fromBufferAttribute(g.attributes.position, i);
      depth.setX(i, -joint.faces[0].distanceToPoint(vertex) / joint.band);
      if (joint.faces.length > 1) depth.setY(i, -joint.faces[1].distanceToPoint(vertex) / joint.band);
    }
    g.setAttribute('depthToSeam', depth);
    parts.push({ ...joint, geometry: g });
  }
  return parts;
}
