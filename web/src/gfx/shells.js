// Each imitation comes apart along its own seams. Rigid plates pivot around
// the soft body, carrying the paint, wear coordinates and hinges of the prop.
import * as THREE from 'three';
import { KINDS } from '../core.js';

const plate = (shift, turn, pivot) => ({ shift, turn, pivot });
const split = (plane, below, above) => ({ plane, below, above });
const atX = (x, left, right) => split([1, 0, 0, -x], left, right);
const atY = (y, base, top) => split([0, 1, 0, -y], base, top);

// The colony grows to fill the opening it makes. Radii are for the resting
// mantle. The same seam guides the victim's view during the pull.
const form = (seam, wide, high, lobes, fringe) => ({ seam, wide, high, lobes, fringe });
const FORMS = [
  form(0.53, 0.32, 0.33, 3, 0.9),  // crate
  form(0.52, 0.34, 0.22, 5, 0.74), // barrel
  form(0.98, 0.32, 0.52, 4, 1.13), // locker
  form(0.46, 0.36, 0.24, 3, 0.79), // toolbox
  form(0.58, 0.43, 0.36, 6, 1.19), // ore cart
  form(0.69, 0.25, 0.4, 3, 1.02),  // gas bottles
  form(0.58, 0.4, 0.29, 4, 0.74),  // generator
  form(0.46, 0.26, 0.23, 3, 0.63), // chair
  form(0.96, 0.3, 0.46, 5, 1.19),  // vending machine
  form(0.38, 0.35, 0.27, 7, 0.82), // boulder
  form(0.78, 0.4, 0.31, 4, 1.09),  // crate stack
  form(0.64, 0.25, 0.22, 5, 0.94), // cradle
  form(0.56, 0.48, 0.28, 4, 1.12), // desk
  form(0.54, 0.29, 0.31, 3, 0.94), // drum
].map((shape, i) => ({ ...shape, ...KINDS[i] }));

// Soft bodies in the order of STRAINS. Dimensions guide the feet and camera.
const HATCHLINGS = [
  { ...form(0.29, 0.41, 0.23, 5, 0.77), hx: 0.51, hz: 0.48, h: 0.82 },
  { ...form(0.51, 0.23, 0.38, 3, 0.97), hx: 0.3, hz: 0.39, h: 1.26 },
  { ...form(0.53, 0.32, 0.29, 7, 0.67), hx: 0.39, hz: 0.4, h: 1.06 },
];

export function formOf(pose) {
  return pose.native ? HATCHLINGS[pose.strain] : FORMS[pose.kind];
}

const SHELLS = [
  // Crate. A diagonal fault runs through the yellow stencil.
  split([1, -0.47, 0, 0.21],
    plate([-0.12, 0.14, -0.08], [-0.27, -0.22, 0.42], [-0.35, 0.45, -0.33]),
    plate([0.09, -0.04, -0.09], [0.18, 0.46, -0.24], [0.38, 0.38, 0])),
  // Barrel. Telescope the hoops in opposite directions.
  atY(0.36,
    plate([0, -0.13, 0.04], [0.32, 0, 0.1], [0, 0.22, 0]),
    atY(0.69,
      plate([-0.18, 0.04, -0.2], [-0.14, -0.6, 0.52], [0, 0.53, 0]),
      plate([0.1, 0.23, -0.08], [-0.56, 0.36, -0.25], [0, 0.84, 0]))),
  // Locker. The two doors fan out with half the cabinet apiece.
  atX(0,
    plate([-0.1, -0.1, 0], [-0.18, -0.52, 0.39], [-0.24, 0.32, 0]),
    plate([0.09, -0.1, 0], [0.08, 0.41, -0.23], [0.21, 0.3, 0])),
  // Toolbox. Cantilever the sliding trays under an offset handle.
  atY(0.29,
    plate([-0.16, -0.1, 0], [0.2, -0.34, 0.05], [0, 0.18, 0]),
    atY(0.507,
      plate([0.28, 0.02, -0.12], [0.15, 0.46, -0.31], [0, 0.4, 0]),
      plate([-0.15, 0.31, -0.08], [-0.32, -0.2, 0.31], [0, 0.6, 0]))),
  // Ore cart. Keep the axle low and tip the split hopper off its bed.
  atY(0.265,
    plate([0, -0.14, 0], [0.03, -0.16, 0], [0, 0.15, 0]),
    atX(0.14,
      plate([-0.075, 0.12, -0.045], [-0.26, -0.14, 0.56], [-0.48, 0.55, 0]),
      plate([0.07, 0.13, 0], [-0.18, 0.21, -0.69], [0.52, 0.44, 0]))),
  // Gas bottles. The rack gives way and the centre bottle falls backwards.
  atX(-0.125,
    plate([-0.1, -0.1, -0.02], [0.07, 0, 0.39], [-0.27, 0.2, 0]),
    atX(0.15,
      plate([0, 0.09, -0.25], [-0.51, 0.32, 0.02], [0, 0.43, 0]),
      plate([0.1, -0.07, 0], [-0.06, 0, -0.51], [0.28, 0.22, 0]))),
  // Generator. A piston kicks up through the engine block.
  atY(0.719,
    atX(0.12,
      plate([-0.12, -0.06, -0.04], [0.29, -0.21, -0.07], [-0.36, 0.4, 0]),
      plate([0.1, 0.02, 0.05], [-0.31, 0.36, -0.56], [0.39, 0.4, 0])),
    plate([-0.03, 0.24, -0.06], [-0.35, 0, 0.23], [0, 0.73, 0])),
  // Chair. Swivel above the five weight-bearing castors.
  atY(0.42,
    plate([0, -0.08, 0.02], [0.18, 0.21, -0.08], [0, 0.15, 0]),
    plate([0.12, 0.3, -0.03], [-0.24, 0.7, -0.43], [0, 0.45, 0])),
  // Vending machine. The coin return shears off in one long strip.
  atX(0.23,
    atY(0.915,
      plate([-0.05, -0.09, 0], [0.23, -0.16, -0.21], [-0.16, 0.55, 0]),
      plate([-0.16, 0.12, -0.17], [-0.36, -0.12, 0.42], [-0.16, 1.32, 0])),
    plate([0.16, -0.08, -0.03], [-0.2, 0.44, -0.28], [0.35, 0.48, 0])),
  // Boulder. A geode cleaves into three uneven lobes.
  split([1, 0.61, -0.35, 0.06],
    plate([-0.19, -0.06, 0.12], [-0.12, -0.48, 0.82], [-0.32, 0.28, 0]),
    split([-0.48, 1, 0.18, -0.35],
      plate([0.09, -0.04, 0], [0.46, 0.39, -0.46], [0.26, 0.22, 0.1]),
      plate([0.03, 0.32, 0.02], [-0.11, 0.48, -0.23], [0, 0.54, 0]))),
  // Crate stack. Unbalance each box about a different corner.
  atY(0.78,
    plate([0.05, -0.12, 0], [0.19, 0.27, -0.09], [0, 0.4, 0]),
    atY(1.3,
      plate([-0.27, 0.23, -0.04], [-0.46, -0.32, 0.33], [-0.16, 1.05, 0]),
      plate([0.18, 0.19, -0.12], [-0.16, 0.62, -0.7], [0, 1.44, 0]))),
  // Cradle. Tip the stand forward with the core caught in its cage.
  atY(0.625,
    plate([0.05, -0.04, 0.07], [0.48, -0.4, 0.28], [0, 0.35, 0]),
    plate([-0.12, 0.28, -0.1], [-0.34, 0.62, 0.47], [0, 0.7, 0])),
  // Desk. The pedestals walk apart under a pitching worktop.
  atY(0.7,
    atX(0,
      plate([-0.06, -0.1, 0.14], [0.44, -0.37, 0.27], [-0.56, 0.3, 0]),
      plate([0.06, -0.09, -0.1], [-0.29, 0.46, -0.28], [0.56, 0.3, 0])),
    plate([-0.06, 0.26, -0.11], [-0.66, 0.05, 0.13], [0, 0.73, 0])),
  // Drum. Peel the flanges off the ends of the winding.
  split([0, 0, 1, 0.31],
    plate([0.42, 0.03, 0.23], [-0.2, -0.96, 0.31], [0, 0.52, -0.35]),
    split([0, 0, 1, -0.31],
      plate([0.1, 0.08, -0.24], [0.43, 0.12, 0.74], [0, 0.52, 0]),
      plate([-0.49, -0.12, -0.14], [0.12, -1.04, 0.33], [0, 0.52, 0.35]))),
];

// Keep the actual cutting planes on each plate, with the normal pointing
// into the opening. Distances interpolate exactly across large panel faces.
function seams(node, faces) {
  if (!node.plane) {
    node.faces = faces;
    return;
  }
  const plane = new THREE.Plane().setComponents(...node.plane).normalize();
  seams(node.below, [...faces, plane]);
  seams(node.above, [...faces, plane.clone().negate()]);
}
for (const shell of SHELLS) seams(shell, []);

// Long panels need intermediate points to bow around the soft body.
// Bisect the longest edge so both faces at a bevel acquire matching cuts.
function panel(a, b, c, triangles) {
  const ab = span(a, b), bc = span(b, c), ca = span(c, a);
  const longest = Math.max(ab, bc, ca);
  if (longest <= 0.29 ** 2) {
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

// Split the unindexed triangles once per prop, before any animation. Lighting
// and the headlamp shadow then see the very same pieces, from either side.
export function shellParts(kind, geometry) {
  const attributes = Object.entries(geometry.attributes);
  const vertex = (i) => {
    const v = [];
    for (const [, { array, itemSize }] of attributes) {
      for (let k = 0; k < itemSize; k++) v.push(array[i * itemSize + k]);
    }
    return v;
  };
  const pieces = new Map();
  function cut(node, polygon) {
    if (!node.plane) {
      if (!pieces.has(node)) pieces.set(node, []);
      const triangles = pieces.get(node);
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
      cut(x * nx + y * ny + z * nz > 0 ? node.below : node.above, polygon);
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
    if (below.length >= 3) cut(node.below, below);
    if (above.length >= 3) cut(node.above, above);
  }
  for (let i = 0; i < geometry.attributes.position.count; i += 3) {
    cut(SHELLS[kind], [vertex(i), vertex(i + 1), vertex(i + 2)]);
  }
  const parts = [];
  for (const [joint, triangles] of pieces) {
    const g = new THREE.BufferGeometry();
    let offset = 0;
    for (const [key, { itemSize }] of attributes) {
      const data = new Float32Array(itemSize * triangles.length);
      triangles.forEach((v, i) => {
        for (let k = 0; k < itemSize; k++) data[i * itemSize + k] = v[offset + k];
      });
      g.setAttribute(key, new THREE.BufferAttribute(data, itemSize));
      offset += itemSize;
    }
    const vertex = new THREE.Vector3();
    const depth = new THREE.BufferAttribute(new Float32Array(triangles.length * 2).fill(10), 2);
    for (let i = 0; i < triangles.length; i++) {
      vertex.fromBufferAttribute(g.attributes.position, i);
      depth.setX(i, -joint.faces[0].distanceToPoint(vertex));
      if (joint.faces.length > 1) depth.setY(i, -joint.faces[1].distanceToPoint(vertex));
    }
    g.setAttribute('depthToSeam', depth);
    parts.push({ ...joint, geometry: g });
  }
  return parts;
}
