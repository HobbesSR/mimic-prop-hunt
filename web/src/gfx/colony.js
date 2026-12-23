// A colony of pressure-fed folds. The outer skin rolls into a dark siphon.
// All the soft tissue, including the crawling arms, shares one indexed mesh.
import * as THREE from 'three';
import { objectMaterial } from './shaders.js';

const TAU = Math.PI * 2;
const { sin, cos } = Math;

// Surface of the mantle, running from the back through the rim to the throat.
// Depth, radius, twist, colour, light. Narrow bright rows light the gills.
const INK = [0.011, 0.009, 0.021], OIL = [0.027, 0.036, 0.073];
const FIN = [0.094, 0.091, 0.17], VIOLET = [0.155, 0.052, 0.13];
const GILL = [0.49, 0.065, 0.041], RIM = [0.95, 0.31, 0.074];
const TEAL = [0.045, 0.32, 0.37], PEARL = [0.21, 0.72, 0.66];
const MANTLE = [
  [-1.24, 0.002, -0.4, INK, 0],
  [-1.18, 0.37, -0.35, FIN, 0.04],
  [-1.12, 0.48, -0.33, GILL, 0.68],
  [-1.1, 0.52, -0.32, INK, 0],
  [-0.9, 0.8, -0.26, OIL, 0.01],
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
const FEET = 8, ARM_ROWS = 15, ARM_SIDES = 8;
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
    const groove = side % 4 === 0;
    if (groove && row > 1 && row < 16) return [row % 4 ? VIOLET : GILL, 0.46, 0.76];
    const shade = 0.74 + 0.17 * cos(side * TAU / 4) + 0.15 * sin(side * 0.43);
    return [color, glow, shade];
  });
  for (let i = 0; i < FEET; i++) {
    tube(ARM_ROWS, ARM_SIDES, (row, side) => {
      if (side === 1 && row < 11) return [GILL, 0.48, 0.74];
      if (side === 3 && row % 3 === 2) return [RIM, 0.52, 0.82];
      return [side === 2 ? FIN : OIL, 0.035, 0.74 + 0.22 * cos(row * 2.3)];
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
function foldNormals(vertices, normals, start, count) {
  const rowSize = FOLDS * 3;
  const last = start + (count - 1) * rowSize;
  for (let row = start; row <= last; row += rowSize) {
    for (let i = row; i < row + rowSize; i += 3) {
      const left = i === row ? i + rowSize - 3 : i - 3;
      const right = i === row + rowSize - 3 ? row : i + 3;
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

export class Colony {
  constructor() {
    this.mesh = new THREE.Mesh(tissue(), objectMaterial({ twoSided: true, living: true }));
    this.mesh.layers.enable(1);
    this.path = Array.from({ length: Math.max(ARM_ROWS, FIN_ROWS) }, () => new THREE.Vector3());
    this.radii = new Float32Array(this.path.length);
    this.tangent = new THREE.Vector3();
    this.width = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.stride = 0;
  }

  // Parallel rows around a bent centreline. Keep the walking surface flat and
  // the sensory fronds thin enough to ripple in profile.
  #sweep(length, ring, flat) {
    const { path, tangent, width, normal } = this;
    for (let row = 0; row < length; row++) {
      const p = path[row];
      tangent.subVectors(path[Math.min(length - 1, row + 1)], path[Math.max(0, row - 1)]).normalize();
      width.set(tangent.z, 0, -tangent.x).normalize();
      normal.crossVectors(tangent, width);
      const r = this.radii[row];
      for (let i = 0; i < ring.length; i++) {
        const c = ring[i][0], s = ring[i][1];
        this.normals.setXYZ(this.next, flat * c * width.x + s * normal.x, s * normal.y, flat * c * width.z + s * normal.z);
        this.vertices.setXYZ(this.next++,
          p.x + r * (c * width.x + flat * s * normal.x),
          p.y + r * flat * s * normal.y,
          p.z + r * (c * width.z + flat * s * normal.z));
      }
    }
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

  update(dt, t, { hx, hz, form, joints, crest, strain, lift, fold, extension, ahead, across, lean, bite, sense, tilt, sprayed, burnt }) {
    const { seam, wide, high, lobes, fringe, phase: molt = 0, brace = 0 } = form;
    const g = this.mesh.geometry;
    this.vertices = g.attributes.position;
    this.normals = g.attributes.normal;
    this.next = 0;
    if (crest > 0) this.#crest(t, strain, crest, ahead, across, bite);
    else this.next = CREST * FOLDS;
    const pace = Math.min(4, Math.hypot(ahead, across));
    this.stride += dt * (pace * 6.9 + 1.2);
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
        const x = (c * ct - s * st) * wide * r, y = (s * ct + c * st) * high * r;
        this.vertices.setXYZ(this.next++,
          (x + dx) * extension, (y + dy) * extension,
          (reach + (rib + 0.55 * lobe) * radius * 0.47 - tilt * y - sense * x) * extension);
      }
    }

    foldNormals(this.vertices.array, this.normals.array, CREST * FOLDS * 3, MANTLE.length);
    const slopeX = Math.tan(lean.z);
    const slopeZ = Math.tan(lean.x) / cos(lean.z);
    const floor = -seam - lift / (cos(lean.x) * cos(lean.z));
    for (let i = 0; i < FEET; i++) {
      // Brace as the shell drops. Sweep the feet underneath in waves,
      // then lift the tips only once the base can carry the weight.
      const delay = 0.065 * cos(i * 2.4);
      const sweep = THREE.MathUtils.smoothstep(fold - delay, 0.18, 0.87);
      const planted = 1 - THREE.MathUtils.smoothstep(fold - delay, 0.75, 0.93);
      const angle = (i + 0.47) * TAU / FEET + sweep * 0.96;
      const x = cos(angle), z = sin(angle), phase = i * 2.51 + this.stride;
      const step = Math.max(0, sin(phase)) * pace * 0.047;
      const toe = 0.32 + 0.1 * cos(i * 7.5) + bite * 0.095 + 0.09 * brace;
      for (let row = 0; row < ARM_ROWS; row++) {
        const u = row / (ARM_ROWS - 1);
        const wave = sin(u * 7 - t * 3.3 + i * 1.8);
        const curl = u * 0.13 * wave + u * u * (0.09 * sin(phase * 0.5) + 0.64 * sweep);
        const drag = u * (0.035 + 0.045 * cos(phase));
        const dx = (x * (0.11 + (hx + toe) * u) - z * curl - across * drag) * (1 - sweep);
        const dz = (z * (0.08 + (hz + toe) * u) + x * curl - ahead * drag) * (1 - sweep);
        const land = Math.min(1, u * 1.24);
        const ground = floor + dz * slopeZ - dx * slopeX;
        const r = (0.16 * (1 - u) + 0.028) * (1 + 0.18 * wave) * (1 - 0.61 * sweep);
        const y = land * land * (3 - 2 * land) * (ground + 0.7 * r);
        this.path[row].set(dx, (Math.max(ground + 0.63 * r, y + 0.06 * wave * sin(u * Math.PI)) + step * u) * planted, dz);
        this.radii[row] = (row === ARM_ROWS - 1 ? 0.003 : r) * planted;
      }
      this.#sweep(ARM_ROWS, armRing, 0.72);
    }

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
