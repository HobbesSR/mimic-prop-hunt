// A colony of pressure-fed folds. The outer skin rolls into a dark siphon.
// The mouth, mantle, gills and crawling arms share one indexed mesh.
import * as THREE from 'three';
import { objectMaterial } from './shaders.js';
import { CUFF, SITES } from './sockets.js';

const TAU = Math.PI * 2;
const { sin, cos } = Math;

// Surface of the mantle, running from the back through the rim to the throat.
// Depth, radius, twist, colour, light. Narrow bright rows light the gills.
const INK = [0.011, 0.009, 0.021], OIL = [0.027, 0.036, 0.073];
const FIN = [0.094, 0.091, 0.17], VIOLET = [0.155, 0.052, 0.13];
const GILL = [0.49, 0.065, 0.041], RIM = [0.95, 0.31, 0.074];
const TEAL = [0.045, 0.32, 0.37], PEARL = [0.21, 0.72, 0.66];
const MANTLE = [
  [-1.22, 0.002, 0, FIN, 0.04],
  [-1.21, 0.42, 0, FIN, 0.05],
  [-1.14, 0.62, 0, INK, 0],
  [-1.17, 0.75, 0, VIOLET, 0.08],
  [-0.92, 0.88, -0.05, OIL, 0.02],
  [-0.5, 1, -0.19, FIN, 0.03],
  [-0.03, 1.06, -0.09, OIL, 0.04],
  [0.38, 1.02, 0, OIL, 0],
  [0.64, 0.97, 0.1, VIOLET, 0.06],
  [0.82, 0.91, 0.22, INK, 0],
  [0.94, 0.89, 0.26, FIN, 0.08],
  [1.028, 0.87, 0.31, OIL, 0],
  [1.04, 0.83, 0.33, VIOLET, 0.08],
  [1.06, 0.79, 0.34, GILL, 0.64],
  [1.13, 0.76, 0.38, OIL, 0.01],
  [1.18, 0.69, 0.42, OIL, 0.02],
  [1.15, 0.62, 0.48, GILL, 0.42],
  [1.13, 0.56, 0.58, RIM, 1.4],
  [1.09, 0.52, 0.67, GILL, 1.12],
  [1.1, 0.47, 0.9, INK, 0.02],
  [0.99, 0.4, 1.09, VIOLET, 0.22],
  [0.93, 0.37, 1.2, GILL, 0.57],
  [0.82, 0.34, 1.48, INK, 0],
  [0.73, 0.002, 1.9, [0.002, 0.001, 0.003], 0],
];

const FOLDS = 72;
const CREST = 19;
// Shoulder, knee, shank, pad and the hooked tip of a foot.
const PROFILE = [0, 1.19, 1.05, 0.92, 0.75, 0.64, 0.77, 0.88, 0.82, 0.62,
  0.49, 0.43, 0.34, 0.29, 0.25, 0.27, 0.34, 0.27, 0.13, 0.013];
const ARM_ROWS = PROFILE.length, ARM_SIDES = CUFF, TENDON_ROWS = 9;
const FRONDS = 11, FIN_ROWS = 12, FIN_SIDES = 6;
const ROOTS = 3, ROOT_ROWS = 8;

/** Join successive rings without duplicating the vertices down a seam. */
function tissue() {
  const colors = [], surface = [], indices = [];
  function tube(rows, sides, paint) {
    const start = colors.length / 3;
    for (let row = 0; row < rows; row++) {
      for (let side = 0; side < sides; side++) {
        const [color, glow, shade] = paint(row, side);
        for (const c of color) colors.push(c * shade);
        surface.push(0.12, 0.23, glow, row / (rows - 1));
        if (row === 0) continue;
        const i = start + row * sides + side;
        const j = i + (side === sides - 1 ? 1 - sides : 1);
        indices.push(i - sides, j - sides, j, i - sides, j, i);
      }
    }
  }
  // Keep the crest at one end of the draw range and the shell roots at
  // the other. They can overlap briefly as a hatchling takes its first shape.
  tube(CREST, FOLDS, (row, side) => {
    const vein = side % 6 === 0;
    if (row === CREST - 2) return vein ? [RIM, 1.12, 1] : [TEAL, 0.63, 0.9];
    if (row === CREST - 4 && side % 6 === 3) return [PEARL, 0.82, 0.95];
    if (vein) return [row % 5 === 3 ? GILL : VIOLET, 0.52, 0.94];
    if (row < 4) return [row === 2 ? TEAL : OIL, 0.24, 0.83];
    return [side % 3 === 0 ? TEAL : FIN, 0.11, 0.78 + 0.25 * cos(side * 1.047 + row * 0.77)];
  });
  const crestCount = indices.length;
  tube(MANTLE.length, FOLDS, (row, side) => {
    const [, , , color, glow] = MANTLE[row];
    if (row < 5) {
      // Rows of paired slits flank a closed keel on the hunter's back.
      const vane = Math.abs((side + 18) % 36 - 18);
      if (vane < 15 && vane % 4 === 0) {
        if (row === 1) return [TEAL, 0.31, 0.85];
        if (row === 2) return [PEARL, 0.73, 0.88];
        if (row === 3) return [GILL, 0.47, 1];
      }
      if (vane % 4 === 2 && row > 1) return [INK, 0, 0.75];
      return [color, glow, 0.83];
    }
    const groove = side % 4 === 0;
    if (groove && row > 1 && row < 16) return [row % 4 ? VIOLET : GILL, 0.46, 0.76];
    const shade = 0.74 + 0.17 * cos(side * TAU / 4) + 0.15 * sin(side * 0.43);
    return [color, glow, shade];
  });
  const feet = { start: colors.length / 3, count: SITES, rows: ARM_ROWS, sides: ARM_SIDES };
  for (let i = 0; i < SITES; i++) {
    tube(ARM_ROWS, ARM_SIDES, (row, side) => {
      if (row > 16) return [row === 18 ? GILL : INK, 0.34, 0.9];
      if (row === 5 || row === 9) return [side === 2 ? RIM : VIOLET, 0.34, 0.78];
      if (side === 2 && row < 14) return [row === 7 ? RIM : GILL, 0.5, 0.79];
      if (side === 7 && row < 9) return [row < 4 ? GILL : VIOLET, 0.25, 0.64];
      if (row < 4) return [side % 3 === 0 ? VIOLET : OIL, 0.13, 0.85];
      return [side % 3 === 0 ? FIN : OIL, 0.028, 0.83 + 0.16 * cos(row * 2.3)];
    });
  }
  for (let i = 0; i < SITES; i++) {
    tube(TENDON_ROWS, FIN_SIDES, (row, side) => {
      if (side === 2) return [GILL, 0.44, 0.86];
      return [row < 3 ? VIOLET : FIN, 0.11, 0.74];
    });
  }
  for (let i = 0; i < FRONDS; i++) {
    tube(FIN_ROWS, FIN_SIDES, (row, side) => {
      if (row >= FIN_ROWS - 3) return [row === FIN_ROWS - 2 ? RIM : GILL, 1.12, 1];
      if (side === 2) return [GILL, 0.66, 0.82];
      return [side % 2 ? OIL : FIN, 0.07, 1];
    });
  }
  // Three fibres attach each plate to the mantle.
  const counts = [indices.length];
  // Up to three outgoing plates and three arriving at the same time.
  for (let i = 0; i < 6 * ROOTS; i++) {
    tube(ROOT_ROWS, FIN_SIDES, (row, side) => {
      if (side === 2) return [row % 3 === 0 ? GILL : VIOLET, 0.41, 1];
      return [side === 5 ? OIL : FIN, 0.07, 0.8];
    });
    if ((i + 1) % ROOTS === 0) counts.push(indices.length);
  }
  const g = new THREE.BufferGeometry();
  g.userData.feet = feet;
  g.userData.counts = counts;
  g.userData.crestCount = crestCount;
  g.setIndex(indices);
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('mat', new THREE.Float32BufferAttribute(surface, 4));
  for (const name of ['position', 'normal']) {
    g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(colors.length), 3).setUsage(THREE.DynamicDrawUsage));
  }
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.2);
  return g;
}

const circle = (n) => Array.from({ length: n }, (_, i) => [cos(i * TAU / n), sin(i * TAU / n)]);
const armRing = circle(ARM_SIDES), finRing = circle(FIN_SIDES);
const folds = circle(FOLDS).map(([c, s], i) => {
  const a = i * TAU / FOLDS;
  return { c, s, edge: 0.052 * sin(a * 18), crease: 0.1 * cos(a * 5 + 2.3), rib: 0, lobe: 0 };
});

// The grid is continuous in both directions. Neighbours along and across
// a fold give a smooth normal without accumulating the faces of every triangle.
export function foldNormals(vertices, normals, start, count, sides = FOLDS, edges = null) {
  const rowSize = sides * 3;
  const last = start + (count - 1) * rowSize;
  for (let row = start; row <= last; row += rowSize) {
    for (let i = row, j = 0; i < row + rowSize; i += 3, j += 2) {
      const left = edges ? row + edges[j] : (i === row ? i + rowSize - 3 : i - 3);
      const right = edges ? row + edges[j + 1] : (i === row + rowSize - 3 ? row : i + 3);
      const back = row === start ? i : i - rowSize;
      const front = row === last ? i : i + rowSize;
      const ax = vertices[right] - vertices[left], bx = vertices[front] - vertices[back];
      const ay = vertices[right + 1] - vertices[left + 1], by = vertices[front + 1] - vertices[back + 1];
      const az = vertices[right + 2] - vertices[left + 2], bz = vertices[front + 2] - vertices[back + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
      const inv = 1 / Math.sqrt(x * x + y * y + z * z + 1e-18);
      normals[i] = x * inv;
      normals[i + 1] = y * inv;
      normals[i + 2] = z * inv;
    }
  }
}

// A cardinal spline keeps a continuous tangent through knee and ankle.
function segment(point, a, b, c, d, t) {
  const mix = t * t * (3 - 2 * t);
  const shoulder = 0.42 * t * (1 - t) * (1 - t);
  const heel = 0.42 * t * t * (1 - t);
  point.copy(b).multiplyScalar(1 - mix + heel).addScaledVector(c, mix + shoulder)
    .addScaledVector(a, -shoulder).addScaledVector(d, -heel);
}

export class Colony {
  constructor() {
    this.mesh = new THREE.Mesh(tissue(), objectMaterial({ twoSided: true, living: true }));
    this.mesh.layers.enable(1);
    this.path = Array.from({ length: Math.max(ARM_ROWS, FIN_ROWS) }, () => new THREE.Vector3());
    this.radii = new Float32Array(this.path.length);
    this.tangent = new THREE.Vector3();
    this.width = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.heel = new THREE.Vector3();
  }

  // Parallel rows around a bent centreline. Keep the walking surface flat and
  // the sensory fronds thin enough to ripple in profile.
  #sweep(length, ring, flat, jointed = false) {
    const { path, tangent, width, normal } = this;
    for (let row = 0; row < length; row++) {
      const p = path[row];
      const prev = Math.max(0, row - 1), next = Math.min(length - 1, row + 1);
      tangent.subVectors(path[next], path[prev]);
      const taper = jointed ? (this.radii[prev] - this.radii[next]) / Math.max(0.001, tangent.length()) : 0;
      tangent.normalize();
      // Transport the ridge over the knee. Projecting each row separately
      // would flip the skin whenever the shank passes through vertical.
      if (jointed && row) width.addScaledVector(tangent, -width.dot(tangent)).normalize();
      else width.set(tangent.z, 0, -tangent.x).normalize();
      normal.crossVectors(tangent, width);
      const r = this.radii[row];
      for (let i = 0; i < ring.length; i++) {
        const c = ring[i][0], s = ring[i][1];
        this.normals.setXYZ(this.next,
          flat * c * width.x + s * normal.x + taper * tangent.x,
          flat * c * width.y + s * normal.y + taper * tangent.y,
          flat * c * width.z + s * normal.z + taper * tangent.z);
        this.vertices.setXYZ(this.next++,
          p.x + r * (c * width.x + flat * s * normal.x),
          p.y + r * (c * width.y + flat * s * normal.y),
          p.z + r * (c * width.z + flat * s * normal.z));
      }
    }
  }

  #legs(limbs, floor, slopeX, slopeZ) {
    const { path, radii, heel } = this;
    for (const leg of limbs) {
      if (!leg.active) {
        this.#skip(ARM_ROWS * ARM_SIDES);
        continue;
      }
      const { joint, bend, toe, width } = leg;
      heel.set(joint.x - toe.x, 0, joint.z - toe.z).setLength(width * 1.54).add(toe);
      heel.y += width * 0.54;
      for (let row = 0; row < ARM_ROWS; row++) {
        const p = path[row];
        if (row <= 7) segment(p, joint, joint, bend, heel, row / 7);
        else if (row <= 15) segment(p, joint, bend, heel, toe, (row - 7) / 8);
        else segment(p, bend, heel, toe, toe, (row - 15) / 4);
        radii[row] = width * PROFILE[row];
        p.y = Math.max(p.y, floor + p.z * slopeZ - p.x * slopeX + radii[row] * 0.77);
      }
      const start = this.next;
      this.#sweep(ARM_ROWS, armRing, 0.78, true);
      // Draw the skin out of the panel, easing each anchored point into
      // the round muscle. This works across an axle as well as a flat wall.
      for (let i = 0; i < CUFF; i++) {
        const point = leg.cuff[i];
        for (let row = 0; row < 3; row++) {
          const j = start + row * CUFF + i;
          heel.fromBufferAttribute(this.vertices, j).lerp(point, [1, 0.49, 0.13][row]);
          this.vertices.setXYZ(j, heel.x, heel.y, heel.z);
        }
      }
      foldNormals(this.vertices.array, this.normals.array, start * 3, 5, CUFF);
    }

    // A second, thinner strand pulls the cuticle back up the shell.
    for (const leg of limbs) {
      if (!leg.active) {
        this.#skip(TENDON_ROWS * FIN_SIDES);
        continue;
      }
      const { joint, tendon, bend, width } = leg;
      for (let row = 0; row < TENDON_ROWS; row++) {
        const u = row / (TENDON_ROWS - 1);
        const p = path[row].lerpVectors(tendon, joint, u * u);
        p.lerp(bend, u * (0.92 - 0.32 * u));
        radii[row] = width * (0.045 + 0.39 * u + 0.29 * sin(u * Math.PI));
        p.y = Math.max(p.y, floor + p.z * slopeZ - p.x * slopeX + radii[row] * 0.73);
      }
      this.#sweep(TENDON_ROWS, finRing, 0.72, true);
    }
  }

  #skip(count) {
    this.vertices.array.fill(0, this.next * 3, (this.next + count) * 3);
    this.next += count;
  }

  // The same fluted membrane grows outwards, into three spires or down
  // around the crawler. Pull it back from the feeding rim during a strike.
  #crest(t, strain, size, ahead, across, bite) {
    const breath = sin(t * 3.6);
    for (let row = 0; row < CREST; row++) {
      const u = row / (CREST - 1);
      const bend = u * u;
      const flare = sin(u * 1.95);
      for (let side = 0; side < FOLDS; side++) {
        const a = side * TAU / FOLDS;
        const { c, s, edge } = folds[side];
        const ripple = sin(4 * a + 4 * u - 3.4 * t);
        const wave = cos(12 * a + 2 * u + 0.8 * t);
        const flute = 1 + edge + 0.058 * wave;
        let x, y, z;
        if (strain === 0) {
          // Veil. Two swimming fins and a divided train trailing behind.
          const span = (0.015 + 0.99 * u) * flute;
          const tail = Math.max(0, -s) * (0.66 + 0.23 * cos(6 * a + 2.75));
          x = c * span * (0.95 - s * 0.22);
          y = 0.24 - 0.43 * bend + (0.17 * ripple + 0.1 * wave) * bend + breath * 0.06;
          z = span * (0.38 * s - tail) - 0.09;
        } else if (strain === 1) {
          // Spindle. A tall, three-lipped organ that folds into itself.
          const tip = (0.5 + 0.5 * sin(3 * a + 0.27 * breath)) ** 3;
          const span = (0.11 + 0.09 * flare + 0.34 * bend * tip) * flute;
          x = c * span + 0.09 * bend * sin(t * 2.3 + u * 3);
          y = -0.05 + u * (0.57 + 0.54 * tip) + 0.057 * ripple + 0.07 * wave * u;
          z = s * span - 0.12 - bend * (0.23 + 0.13 * breath);
        } else {
          // Bell. The lip contracts as the dome rises, exposing the arms.
          const span = (0.005 + 0.63 * flare) * flute * (1 - 0.09 * breath);
          x = c * span;
          y = 0.59 + 0.07 * breath - bend * (0.76 - 0.21 * s - 0.12 * ripple + 0.09 * wave);
          z = s * span - 0.13;
        }
        this.vertices.setXYZ(this.next++, (x - across * 0.045 * bend) * size,
          y * size, (z - (ahead * 0.055 + bite * 0.17) * bend) * size);
      }
    }
    foldNormals(this.vertices.array, this.normals.array, 0, CREST);
  }

  update(t, { hz, form, joints, limbs, crest, strain, lift, fold, extension, ahead, across, lean, bite, sense, tilt, sprayed, burnt }) {
    const { seam, wide, high, lobes, fringe, phase: molt = 0, brace = 0 } = form;
    const g = this.mesh.geometry;
    this.vertices = g.attributes.position;
    this.normals = g.attributes.normal;
    this.next = 0;
    if (crest > 0) this.#crest(t, strain, crest, ahead, across, bite);
    else this.next = CREST * FOLDS;
    const breath = 0.04 * sin(t * 3.6) + bite * 0.18;
    const depth = hz + 0.105;
    const pulse = sin(t * (3.6 + bite * 10));
    const spread = 0.7 + breath + 0.06 * pulse;
    const corkscrew = 0.24 * sin(t * 1.8) + 0.28 * sin(t * 8) * bite + 1.45 * (1 - extension);

    // The whole rim inverts on a strike. Three large folds underneath fine
    // ribs keep its silhouette asymmetrical as it rolls.
    for (let i = 0; i < FOLDS; i++) {
      const a = i * TAU / FOLDS;
      folds[i].rib = folds[i].edge + 0.028 * cos(a * 9 + t * 2);
      // Blend two whole waves. A fractional frequency would tear at the join.
      let wave = sin(a * lobes + t * 0.8);
      if (form.blend) wave += (sin(a * form.nextLobes + t * 0.8) - wave) * form.blend;
      folds[i].lobe = 0.15 * wave + folds[i].crease;
    }
    const span = strain === 0 ? 1.15 : strain === 1 ? 0.73 : 0.98;
    const trail = strain === 2 ? -0.23 : 0.14;
    for (let row = 0; row < MANTLE.length; row++) {
      const [z, radius, twist] = MANTLE[row];
      const lip = Math.max(0, (row - 7) / 16);
      const throat = Math.max(0, Math.min(1, (row - 13) / 5));
      const size = radius * (1 + breath - throat * (1 - spread));
      const reach = z * depth + Math.max(z, 0) * bite * 0.058;
      const turn = twist + corkscrew * lip + brace * 0.72 * sin(z * 2.2 + molt * TAU);
      const ct = cos(turn), st = sin(turn);
      const dx = sense * reach + 0.032 * sin(t * 2.1 + z * 2.3);
      const dy = tilt * reach + 0.026 * cos(t * 3.5 + z * 3);
      for (let side = 0; side < FOLDS; side++) {
        const { c, s, rib, lobe } = folds[side];
        const r = size * (1 + lobe * (0.6 + lip * 0.8) + rib);
        let x = (c * ct - s * st) * wide * r, y = (s * ct + c * st) * high * r;
        let back = 0;
        if (row < 5) {
          // The three larval profiles survive under every coat. Take the
          // gills up a tall spine, spread them wide or let them hang.
          const comb = 1 - row / 5;
          const fin = cos(side * Math.PI / 2) * Math.abs(c);
          x *= row < 2 ? 0.19 : row === 2 ? 0.54 : span + 0.14 * fin;
          y *= 1.8 - 0.76 * span;
          y += high * (trail * comb + 0.18 * Math.abs(c) * pulse * radius);
          back = (0.13 * fin - 0.17 * Math.abs(s)) * radius * depth;
        }
        this.vertices.setXYZ(this.next++,
          (x + dx) * extension, (y + dy) * extension,
          (reach - back + (rib + 0.55 * lobe) * radius * 0.47 - tilt * y - sense * x) * extension);
      }
    }

    foldNormals(this.vertices.array, this.normals.array, CREST * FOLDS * 3, MANTLE.length);
    const slopeX = Math.tan(lean.z);
    const slopeZ = Math.tan(lean.x) / cos(lean.z);
    const floor = -seam - lift / (cos(lean.x) * cos(lean.z));
    this.#legs(limbs, floor, slopeX, slopeZ);

    // Cilia stream forwards to test the air, then flare away from the cords.
    for (let i = 0; i < FRONDS; i++) {
      const base = i * TAU / FRONDS + 0.17 * sin(i * 7.3);
      const length = fringe * (0.19 + 0.1 * cos(i * 2.61) + 0.07 * sin(t * 2.6 + i));
      for (let row = 0; row < FIN_ROWS; row++) {
        const u = row / (FIN_ROWS - 1);
        const f = u * (1.12 + 0.31 * bite);
        const angle = base + (0.72 + 1.6 * (1 - extension)) * u + 0.26 * sin(u * 3 - t * 2 + i);
        const reach = depth * 0.72 + (0.29 + 0.07 * bite) * sin(u * 1.98) + 0.06 * sin(i * 4 + t * 2.7) * u;
        const x = cos(angle) * (wide * 0.68 + length * f);
        const y = sin(angle) * (high * 0.71 + length * f);
        const dx = (x + sense * reach) * extension, dz = (reach - tilt * y - sense * x) * extension;
        const ground = floor + dz * slopeZ - dx * slopeX;
        this.radii[row] = (0.068 - u * 0.06) * (row === FIN_ROWS - 1 ? 0.1 : 1) * extension;
        this.path[row].set(dx, Math.max(ground + this.radii[row], (y + tilt * reach - 0.06 * u) * extension), dz);
      }
      this.#sweep(FIN_ROWS, finRing, 0.53);
    }

    for (const { joint, reach } of joints) {
      const { x, y, z } = joint.position;
      for (let i = 0; i < ROOTS; i++) {
        const a = i * TAU / ROOTS;
        for (let row = 0; row < ROOT_ROWS; row++) {
          const u = row / (ROOT_ROWS - 1);
          const r = (0.17 - u * 0.09 + 0.025 * sin(t * 4 - u * 6 + i)) * reach;
          this.path[row].set(x * u + r * cos(a + u), (y - seam) * u,
            z * u + r * sin(a + u) - hz * 0.42 * (1 - u));
          this.radii[row] = reach * extension * (i === 0 ? 0.125 - 0.048 * sin(u * Math.PI) : 0.052 - 0.03 * sin(u * Math.PI));
        }
        this.#sweep(ROOT_ROWS, finRing, 0.84);
      }
    }

    const start = crest > 0 ? 0 : g.userData.crestCount;
    g.setDrawRange(start, g.userData.counts[joints.length] - start);
    this.vertices.needsUpdate = this.normals.needsUpdate = true;
    this.mesh.visible = fold < 1;
    this.mesh.position.y = seam;
    const skin = this.mesh.material.uniforms;
    skin.uMolt.value = molt;
    if (sprayed) skin.uTint.value.setRGB(0.08, 1, 0.62);
    else if (burnt) skin.uTint.value.setRGB(1, 0.16, 0.035);
    else skin.uTint.value.setScalar(1);
    skin.uFlash.value = sprayed || burnt ? 0.28 + 0.07 * sin(t * 10) : 0;
    skin.uGlow.value = sprayed || burnt ? 0.13 : 0.68 + 0.17 * pulse + bite * 0.51;
  }
}
