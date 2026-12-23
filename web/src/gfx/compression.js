// A low box squeezes only the lower folds, while a wall loads the whole
// flank. The same contact acts on the plates, their seams and the muscle.
import { MathUtils } from 'three';
import { wallDistance } from './surfaces.js';

const { abs, hypot, max, min } = Math;
const { smoothstep } = MathUtils;

export class Compression {
  constructor() {
    this.planes = [];
    this.count = 0;
  }

  begin(hunter, rock, fold) {
    this.count = 0;
    this.lastMesh = null;
    this.amount = 1 - smoothstep(fold, 0.45, 0.95);
    if (!rock) return;
    const { x, z } = hunter;
    const gap = wallDistance(rock, x, z);
    if (gap > 1.48) return;
    this.rock(rock, x, z, gap, 1);
    if (!this.count) return;
    // A single tangent misses the other wall of an inside corner.
    // Probe along the first wall and take up the slack on either side.
    const { nx, nz } = this.planes[0];
    for (const offset of [-0.86, 0.86]) {
      const sx = x - nz * offset, sz = z + nx * offset;
      const side = wallDistance(rock, sx, sz);
      const load = smoothstep(gap - side, 0.015, 0.125);
      if (load > 0) this.rock(rock, sx, sz, side, load);
    }
  }

  rock(rock, x, z, gap, load) {
    const dx = wallDistance(rock, x + 0.08, z) - wallDistance(rock, x - 0.08, z);
    const dz = wallDistance(rock, x, z + 0.08) - wallDistance(rock, x, z - 0.08);
    const span = hypot(dx, dz);
    if (span < 0.001) return;
    const nx = dx / span, nz = dz / span;
    this.add(nx, nz, nx * x + nz * z - gap, -Infinity, Infinity, 0, Infinity, load);
  }

  // Support the skin on the plane facing the hunter. At a corner its
  // normal turns continuously from one face of the box to the next.
  box(hunter, box) {
    const { x, z, c, s, hx, hz } = box;
    const a = (hunter.x - x) * c - (hunter.z - z) * s;
    const b = (hunter.z - z) * c + (hunter.x - x) * s;
    // Pick the direction on a smaller box but support the real one.
    // This gives a thin door a turning radius as a hip rounds its tip.
    const coreX = max(0, hx - 0.13), coreZ = max(0, hz - 0.13);
    let dx = a - max(-coreX, min(coreX, a));
    let dz = b - max(-coreZ, min(coreZ, b));
    const gap = hypot(dx, dz);
    if (gap > 1.62) return;
    if (gap > 0.001) {
      dx /= gap;
      dz /= gap;
    } else if (abs(a) - hx > abs(b) - hz) {
      dx = a < 0 ? -1 : 1;
      dz = 0;
    } else {
      dx = 0;
      dz = b < 0 ? -1 : 1;
    }
    const nx = c * dx + s * dz, nz = c * dz - s * dx;
    this.add(nx, nz, nx * x + nz * z + abs(dx) * hx + abs(dz) * hz,
      box.bottom, box.top, nx * z - nz * x, abs(dz) * hx + abs(dx) * hz);
  }

  add(nx, nz, face, bottom, top, centre = 0, half = Infinity, strength = 1) {
    const p = this.planes[this.count++] ??= {};
    p.nx = nx;
    p.nz = nz;
    p.face = face;
    p.bottom = bottom - 0.061;
    p.top = top + 0.061;
    p.centre = centre;
    p.half = half + 0.061;
    p.strength = strength;
  }

  // Clear the whole footprint before committing a step. Use the side
  // facing the hunter even when the toe could fit behind a thin door.
  plant(toe, width, yaw) {
    const x = Math.sin(yaw) * width * 1.54, z = Math.cos(yaw) * width * 1.54;
    // A corner can push the heel back under the other face.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.count; i++) {
        const { nx, nz, face, centre, half, bottom } = this.planes[i];
        if (bottom > 0.45) continue;
        const heel = nx * x + nz * z;
        const depth = face + max(0.93 * width, heel + 0.74 * width) - nx * toe.x - nz * toe.z;
        if (depth <= 0) continue;
        const side = nx * toe.z - nz * toe.x - centre;
        const gap = min(abs(side), abs(side - nx * z + nz * x)) - half - width;
        const shift = this.planes[i].strength * depth * (1 - smoothstep(gap, 0, 0.19));
        toe.x += shift * nx;
        toe.z += shift * nz;
      }
    }
  }

  // Starting a band out from the face, the gap to the tissue
  // falls off smoothly and stays positive at full load.
  fit(mesh, { weight = 1, band = 0.18, first = 0, last = mesh.geometry.attributes.position.count, bounds, mobility }) {
    const amount = weight * this.amount;
    if (!this.count || !amount || first >= last) return false;
    const { position, normal } = mesh.geometry.attributes;
    const v = position.array, n = normal.array;
    // All the limbs live in a common mesh with a single transform.
    if (mesh !== this.lastMesh) {
      mesh.updateWorldMatrix(true, false);
      this.lastMesh = mesh;
    }
    const m = mesh.matrixWorld.elements;
    let changed = false;
    for (let k = 0; k < this.count; k++) {
      const { nx, nz, face, bottom, top, half, centre, strength } = this.planes[k];
      const pressure = amount * strength;
      // All three local axes have unit length. Bring the plane to them
      // once, instead of taking each vertex to world space and back.
      const x = nx * m[0] + nz * m[2];
      const y = nx * m[4] + nz * m[6];
      const z = nx * m[8] + nz * m[10];
      const offset = face + band + 0.026 - nx * m[12] - nz * m[14];
      if (bounds && !changed) {
        const { min, max } = bounds;
        const near = x * (x < 0 ? max.x : min.x) + y * (y < 0 ? max.y : min.y) + z * (z < 0 ? max.z : min.z);
        if (near >= offset) continue;
      }
      const tx = nx * m[2] - nz * m[0];
      const ty = nx * m[6] - nz * m[4];
      const tz = nx * m[10] - nz * m[8];
      const side = nx * m[14] - nz * m[12] - centre;
      const falloff = 1 / (0.38 * 0.38);
      for (let i = first * 3; i < last * 3; i += 3) {
        const depth = offset - (x * v[i] + y * v[i + 1] + z * v[i + 2]);
        if (depth <= 0) continue;
        const h = m[13] + m[1] * v[i] + m[5] * v[i + 1] + m[9] * v[i + 2];
        // Only the face casts pressure. Let tissue roll round its
        // sides and over the lip without a crease at the corner.
        const t = side + tx * v[i] + ty * v[i + 1] + tz * v[i + 2];
        const vertical = h - max(bottom, min(h, top));
        const across = t - max(-half, min(t, half));
        const edge = 1 - falloff * (vertical * vertical + across * across);
        if (edge <= 0) continue;
        const load = pressure * edge * edge * (mobility ? mobility(i / 3 - first) : 1);
        if (!load) continue;
        const fraction = depth / (band + depth);
        const shift = load * depth * fraction;
        v[i] += x * shift;
        v[i + 1] += y * shift;
        v[i + 2] += z * shift;
        changed = true;
        if (mobility) continue; // Rebuild the jointed skin's normals after the sweep.
        // Inverse transpose of this one-axis squeeze. Keep the ridges
        // of a buckle and the paint of its backing on the same surface.
        const slope = load * fraction * (2 - fraction);
        const roll = 4 * pressure * edge * depth * fraction * falloff;
        const response = (n[i] * x + n[i + 1] * y + n[i + 2] * z) / (1 - slope);
        const a = n[i] + response * (slope * x + roll * (vertical * m[1] + across * tx));
        const b = n[i + 1] + response * (slope * y + roll * (vertical * m[5] + across * ty));
        const c = n[i + 2] + response * (slope * z + roll * (vertical * m[9] + across * tz));
        const scale = 1 / Math.sqrt(a * a + b * b + c * c || 1);
        n[i] = a * scale;
        n[i + 1] = b * scale;
        n[i + 2] = c * scale;
      }
    }
    if (changed) position.needsUpdate = normal.needsUpdate = true;
    return changed;
  }
}
