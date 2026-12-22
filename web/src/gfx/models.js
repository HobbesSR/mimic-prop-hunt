// The mine and its props, built from chamfered boxes, lathes and rocks. Props match the sizes in
// KINDS (core.js), because the core collides with, aims at and hides mimics inside those boxes.
import * as THREE from 'three';
import { KINDS } from '../core.js';

/** Collects shapes into one geometry with per-vertex colour and material. */
export class Mesher {
  constructor() {
    this.p = []; this.n = []; this.c = []; this.m = []; this.h = [];
    this.hinge = [0, 0, 0, 0];
    this.stack = [new THREE.Matrix4()];
  }
  /** Draw `f` moved by x, y, z and turned by rx, ry, rz. */
  at(x, y, z, f, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    this.stack.push(this.stack.at(-1).clone().multiply(m));
    f(this);
    this.stack.pop();
    return this;
  }
  /**
   * Parts drawn by `f` move when the prop is opened: 'lift' turns them up about a line at y=a, z=b;
   * 'swing' turns them about an upright at x=a, z=b; 'slide' pulls them forward; 'empty' folds them
   * away inside at y=a. The vertex shader does the moving, so a copied open box opens the same way.
   */
  opens(how, a, b, amount, f) {
    this.hinge = [['', 'lift', 'swing', 'slide', 'empty'].indexOf(how), a, b, amount];
    f(this);
    this.hinge = [0, 0, 0, 0];
  }
  #tri(a, b, c, na, nb, nc, s) {
    const m = this.stack.at(-1);
    for (const [v, n] of [[a, na], [b, nb], [c, nc]]) {
      const p = new THREE.Vector3(...v).applyMatrix4(m);
      const d = new THREE.Vector3(...n).transformDirection(m);
      this.p.push(p.x, p.y, p.z);
      this.n.push(d.x, d.y, d.z);
      this.c.push(...s.color);
      this.m.push(s.metal ?? 0.2, s.rough ?? 0.65, s.glow ?? 0, s.tint ?? 0);
      this.h.push(...this.hinge);
    }
  }
  #flat(points, s) {
    const [a, b, c] = points.map((p) => new THREE.Vector3(...p));
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize().toArray();
    for (let i = 1; i < points.length - 1; i++) this.#tri(points[0], points[i], points[i + 1], n, n, n, s);
  }
  /** A box centred on x, z and standing on y, with its edges cut by `cut`. */
  box(x, y, z, w, h, d, s, cut = 0.02) {
    const half = [w / 2, h / 2, d / 2], o = [x, y + h / 2, z];
    cut = Math.min(cut, ...half.map((v) => v * 0.9));
    const at = (signs, axis) => signs.map((k, i) => o[i] + k * (i === axis ? half[i] : half[i] - cut));
    const quad = (pts, out) => {
      const [a, b, c] = pts.map((p) => new THREE.Vector3(...p));
      const n = b.clone().sub(a).cross(c.clone().sub(a));
      this.#flat(n.dot(new THREE.Vector3(...out)) < 0 ? pts.reverse() : pts, s);
    };
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      for (const k of [-1, 1]) {
        const corner = (a, b) => { const q = [0, 0, 0]; q[axis] = k; q[u] = a; q[v] = b; return q; };
        const out = [0, 0, 0]; out[axis] = k;
        quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => at(corner(a, b), axis)), out);
        // The chamfers this face shares with the next axis round.
        for (const j of [-1, 1]) {
          const edge = [0, 0, 0]; edge[axis] = k; edge[u] = j;
          quad([[corner(j, -1), axis], [corner(j, 1), axis], [corner(j, 1), u], [corner(j, -1), u]].map(([q, a]) => at(q, a)), edge);
        }
      }
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) quad([0, 1, 2].map((axis) => at([a, b, c], axis)), [a, b, c]);
    return this;
  }
  /** A lathe around y: `rings` is [radius, height] pairs from the bottom up. */
  lathe(x, y, z, rings, s, sides = 18) {
    const dir = (i) => { const t = (i / sides) * Math.PI * 2; return [Math.sin(t), Math.cos(t)]; };
    for (let k = 0; k < rings.length - 1; k++) {
      const [[r0, h0], [r1, h1]] = [rings[k], rings[k + 1]];
      const slope = new THREE.Vector2(h1 - h0, r0 - r1).normalize();
      for (let i = 0; i < sides; i++) {
        const [[sa, ca], [sb, cb]] = [dir(i), dir(i + 1)];
        const v = (sn, cs, r, h) => [x + sn * r, y + h, z + cs * r];
        const n = (sn, cs) => [sn * slope.x, slope.y, cs * slope.x];
        const [a, b, c, d] = [v(sa, ca, r0, h0), v(sb, cb, r0, h0), v(sb, cb, r1, h1), v(sa, ca, r1, h1)];
        if (r0 > 1e-4) this.#tri(a, b, c, n(sa, ca), n(sb, cb), n(sb, cb), s);
        if (r1 > 1e-4) this.#tri(a, c, d, n(sa, ca), n(sb, cb), n(sa, ca), s);
      }
    }
    return this;
  }
  /** Join rounded rectangular sections [height, half width, half depth, z offset].
   * Smooth around a section, keep the folds and seams between them crisp. */
  loft(rings, s, sides = 12, power = 0.75) {
    const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), power);
    const circle = Array.from({ length: sides }, (_, i) => {
      const t = i * 2 * Math.PI / sides;
      return [curve(Math.sin(t)), curve(Math.cos(t))];
    });
    const rows = rings.map(([y, w, d, z = 0]) => circle.map(([x, v]) => new THREE.Vector3(x * w, y, z + v * d)));
    for (let j = 1; j < rows.length; j++) {
      const lo = rows[j - 1], hi = rows[j];
      const rim = rings[j][1] > 0 ? hi : lo;
      const n = rim.map((v, i) => {
        const tangent = rim[(i + 1) % sides].clone().sub(rim[(i + sides - 1) % sides]);
        return tangent.cross(hi[i].clone().sub(lo[i])).normalize().toArray();
      });
      for (let i = 0; i < sides; i++) {
        const k = (i + 1) % sides;
        if (rings[j - 1][1]) this.#tri(lo[i].toArray(), lo[k].toArray(), hi[k].toArray(), n[i], n[k], n[k], s);
        if (rings[j][1]) this.#tri(lo[i].toArray(), hi[k].toArray(), hi[i].toArray(), n[i], n[k], n[i], s);
      }
    }
    return this;
  }
  /** A capped cylinder with softened rims. */
  can(x, y, z, r, h, s, sides = 18, cut = 0.015) {
    return this.lathe(x, y, z, [[0, 0], [r - cut, 0], [r, cut], [r, h - cut], [r - cut, h], [0, h]], s, sides);
  }
  /** A pipe from one point to another. */
  pipe(a, b, r, s, sides = 8) {
    const [A, B] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const d = B.clone().sub(A), len = d.length();
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return this.at(...a, (m) => m.can(0, 0, 0, r, len, s, sides, r * 0.3), e.x, e.y, e.z);
  }
  ball(x, y, z, r, s, squash = 1, sides = 14) {
    const rings = Array.from({ length: 9 }, (_, i) => { const t = (i / 8 - 0.5) * Math.PI; return [Math.cos(t) * r, Math.sin(t) * r * squash]; });
    return this.lathe(x, y, z, rings, s, sides);
  }
  /** A faceted lump of rock, the same lump every time for the same seed. */
  rock(x, y, z, sx, sy, sz, s, seed = 1, detail = 1) {
    const g = new THREE.IcosahedronGeometry(1, detail), pos = g.attributes.position;
    const bump = (v) => { const q = Math.sin(v.x * 12.9 + v.y * 78.2 + v.z * 37.7 + seed * 11.3) * 43758.5; return 0.76 + 0.24 * (q - Math.floor(q)); };
    for (let i = 0; i < pos.count; i += 3) {
      const t = [0, 1, 2].map((k) => {
        const v = new THREE.Vector3().fromBufferAttribute(pos, i + k);
        const key = v.clone().multiplyScalar(8).round();
        v.multiplyScalar(bump(key));
        return [x + v.x * sx, Math.max(0, y + v.y * sy), z + v.z * sz];
      });
      this.#flat(t, s);
    }
    return this;
  }
  /** A pointed crystal along its own y axis. */
  crystal(r, h, s, sides = 6) {
    return this.lathe(0, 0, 0, [[r * 0.7, 0], [r, h * 0.55], [0, h]], s, sides);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('mat', new THREE.Float32BufferAttribute(this.m, 4));
    if (this.h.some((v) => v)) g.setAttribute('hinge', new THREE.Float32BufferAttribute(this.h, 4));
    g.computeBoundingSphere();
    return g;
  }
}

const paint = (r, g, b, more = {}) => ({ color: [r, g, b], metal: 0.3, rough: 0.55, ...more });
const STEEL = paint(0.33, 0.34, 0.36, { metal: 0.85, rough: 0.38 });
const DARK = paint(0.075, 0.078, 0.085, { metal: 0.5, rough: 0.6 });
/** The inside of an opened box. */
const HOLLOW = paint(0.012, 0.011, 0.012, { metal: 0, rough: 1 });
const RUBBER = paint(0.045, 0.045, 0.05, { metal: 0, rough: 0.9 });
const YELLOW = paint(0.62, 0.42, 0.07, { rough: 0.5 });
const RED = paint(0.48, 0.09, 0.06, { rough: 0.45 });
const BLUE_GLOW = paint(0.18, 0.62, 1.0, { glow: 3.2 });
const AMBER_GLOW = paint(1.0, 0.55, 0.14, { glow: 2.6 });
const GREEN_GLOW = paint(0.25, 1.0, 0.5, { glow: 1.6 });
const GOLD = paint(1.0, 0.62, 0.14, { metal: 0.6, rough: 0.2, glow: 0.75 });
export { paint, DARK, RUBBER, STEEL, YELLOW };

// ---- Props, one per kind, in the core's order. Fronts face +z. ----

const PROPS = [
  // Crate
  (m) => {
    const body = paint(0.42, 0.40, 0.36, { tint: 1 });
    m.box(0, 0.05, 0, 0.94, 0.62, 0.94, body, 0.03);
    m.box(0, 0.672, 0, 0.78, 0.012, 0.78, HOLLOW, 0.002);
    m.opens('lift', 0.72, -0.46, 1.15, () => m.box(0, 0.70, 0, 0.98, 0.22, 0.98, paint(0.36, 0.34, 0.31, { tint: 1 }), 0.045));
    for (const x of [-0.42, 0.42]) for (const z of [-0.42, 0.42]) m.box(x, 0, z, 0.16, 0.9, 0.16, DARK, 0.02);
    for (const x of [-0.2, 0.2]) m.box(x, 0.58, 0.48, 0.09, 0.2, 0.04, STEEL, 0.01);
    m.box(0, 0.24, 0.475, 0.46, 0.2, 0.02, YELLOW, 0.005);
    for (const s of [-1, 1]) m.box(s * 0.475, 0.34, 0, 0.03, 0.1, 0.36, DARK, 0.01);
  },
  // Barrel
  (m) => {
    m.lathe(0, 0, 0, [[0, 0], [0.31, 0], [0.33, 0.02], [0.315, 0.05], [0.315, 0.33], [0.335, 0.36], [0.315, 0.39], [0.315, 0.66], [0.335, 0.69], [0.315, 0.72], [0.315, 0.99], [0.335, 1.02], [0.32, 1.05], [0.30, 1.03], [0, 1.02]], paint(0.40, 0.40, 0.38, { tint: 1, metal: 0.45, rough: 0.45 }), 22);
    m.can(0.14, 1.02, 0.1, 0.045, 0.03, STEEL, 10);
    m.lathe(0, 0.44, 0, [[0.318, 0], [0.318, 0.17]], YELLOW, 22);
  },
  // Locker
  (m) => {
    m.box(0, 0.04, -0.01, 0.82, 1.9, 0.58, paint(0.30, 0.34, 0.37, { tint: 1 }), 0.02);
    m.box(0, 0.13, 0.2815, 0.74, 1.72, 0.004, HOLLOW, 0.001);
    for (const x of [-0.2, 0.2]) {
      m.opens('swing', x < 0 ? -0.387 : 0.387, 0.29, x < 0 ? 1.7 : -1.35, () => {
        m.box(x, 0.12, 0.29, 0.375, 1.74, 0.03, paint(0.35, 0.39, 0.42, { tint: 1 }), 0.012);
        for (let i = 0; i < 4; i++) m.box(x, 1.5 + i * 0.07, 0.307, 0.22, 0.025, 0.008, DARK, 0.002);
        m.box(x + (x < 0 ? 0.13 : -0.13), 0.92, 0.312, 0.035, 0.17, 0.03, STEEL, 0.008);
      });
    }
    m.box(0, 0, 0, 0.78, 0.06, 0.54, DARK, 0.01);
  },
  // Toolbox
  (m) => {
    const red = paint(0.46, 0.14, 0.09, { tint: 0.5, rough: 0.4 });
    m.box(0, 0.08, 0, 1.06, 0.42, 0.6, red, 0.025);
    m.box(0, 0.5, 0, 0.96, 0.012, 0.5, HOLLOW, 0.002);
    m.opens('lift', 0.53, -0.29, 1.2, () => { m.box(0, 0.51, 0, 1.1, 0.2, 0.64, red, 0.05); m.box(0, 0.70, 0, 0.44, 0.045, 0.05, STEEL, 0.015); });
    for (const y of [0.13, 0.31]) { m.box(0, y, 0.302, 0.96, 0.15, 0.012, paint(0.40, 0.12, 0.08), 0.005); m.box(0, y + 0.09, 0.318, 0.5, 0.025, 0.02, STEEL, 0.006); }
    for (const x of [-0.42, 0.42]) for (const z of [-0.2, 0.2]) m.can(x, 0, z, 0.05, 0.09, RUBBER, 10);
  },
  // Ore cart
  (m) => {
    const tub = paint(0.40, 0.31, 0.20, { tint: 0.6, metal: 0.5 });
    m.box(0, 0.26, 0, 1.34, 0.5, 0.86, tub, 0.05);
    m.box(0, 0.74, 0, 1.5, 0.1, 1.0, STEEL, 0.02);
    for (const x of [-0.45, 0, 0.45]) for (const s of [-1, 1]) m.box(x, 0.3, s * 0.44, 0.07, 0.46, 0.05, DARK, 0.01);
    for (const x of [-0.44, 0.44]) for (const s of [-1, 1]) m.at(x, 0.16, s * 0.4, (q) => q.can(0, -0.04, 0, 0.16, 0.08, STEEL, 16), Math.PI / 2);
    m.box(0, 0.14, 0, 1.2, 0.1, 0.6, DARK, 0.02);
    m.box(0, 0.84, 0, 1.34, 0.004, 0.84, HOLLOW, 0.001);
    m.opens('empty', 0.5, 0, 0, () => { for (let i = 0; i < 7; i++) m.rock(-0.5 + i * 0.17, 0.82, (i % 3 - 1) * 0.24, 0.2, 0.17, 0.2, paint(0.20, 0.17, 0.15, { rough: 0.9, metal: 0 }), i + 3, 0); });
  },
  // Gas cylinders
  (m) => {
    const tone = [paint(0.18, 0.36, 0.30, { tint: 1 }), paint(0.40, 0.38, 0.34, { tint: 1 }), RED];
    [[-0.27, -0.08], [0.02, 0.06], [0.28, -0.08]].forEach(([x, z], i) => {
      m.lathe(x, 0.04, z, [[0, 0], [0.125, 0], [0.135, 0.02], [0.135, 1.0 + i * 0.04], [0.09, 1.12 + i * 0.04], [0.04, 1.16 + i * 0.04], [0.04, 1.22 + i * 0.04], [0, 1.22 + i * 0.04]], tone[i], 16);
      m.can(x, 1.24 + i * 0.03, z, 0.05, 0.06, STEEL, 8);
    });
    m.box(0, 0, 0, 0.82, 0.05, 0.56, DARK, 0.01);
    m.box(0, 0.62, 0.2, 0.82, 0.05, 0.03, STEEL, 0.008);
    for (const x of [-0.39, 0.39]) m.box(x, 0.04, -0.24, 0.04, 1.0, 0.04, DARK, 0.008);
    m.box(0, 0.62, -0.24, 0.8, 0.05, 0.03, DARK, 0.008);
  },
  // Generator
  (m) => {
    m.box(0, 0.1, 0, 1.36, 0.62, 0.84, YELLOW, 0.04);
    m.box(-0.2, 0.72, 0, 0.8, 0.26, 0.66, DARK, 0.03);
    m.box(0, 0, 0, 1.4, 0.1, 0.88, DARK, 0.02);
    for (let i = 0; i < 6; i++) m.box(-0.45 + i * 0.1, 0.24, 0.425, 0.045, 0.34, 0.012, DARK, 0.003);
    m.box(0.42, 0.26, 0.43, 0.36, 0.3, 0.02, DARK, 0.006);
    m.box(0.33, 0.44, 0.443, 0.06, 0.04, 0.01, GREEN_GLOW, 0.002);
    m.box(0.44, 0.44, 0.443, 0.06, 0.04, 0.01, AMBER_GLOW, 0.002);
    m.can(0.45, 0.72, -0.2, 0.06, 0.38, STEEL, 12);
    m.at(-0.2, 0.86, 0.34, (q) => q.can(0, 0, 0, 0.15, 0.03, STEEL, 16), Math.PI / 2);
  },
  // Chair
  (m) => {
    const cloth = paint(0.17, 0.20, 0.25, { metal: 0, rough: 0.95, tint: 1 });
    for (let i = 0; i < 5; i++) { const t = (i / 5) * Math.PI * 2; m.pipe([0, 0.09, 0], [Math.sin(t) * 0.27, 0.05, Math.cos(t) * 0.27], 0.022, DARK, 6); m.ball(Math.sin(t) * 0.28, 0.035, Math.cos(t) * 0.28, 0.035, RUBBER, 1, 8); }
    m.can(0, 0.08, 0, 0.03, 0.36, STEEL, 10);
    m.box(0, 0.43, 0.01, 0.5, 0.09, 0.48, cloth, 0.035);
    m.at(0, 0.5, -0.24, (q) => q.box(0, 0.04, 0, 0.46, 0.48, 0.07, cloth, 0.03), -0.12);
    for (const x of [-0.27, 0.27]) { m.box(x, 0.66, 0, 0.05, 0.03, 0.26, RUBBER, 0.012); m.pipe([x, 0.46, -0.05], [x, 0.66, -0.05], 0.013, STEEL, 6); }
  },
  // Vending machine
  (m) => {
    m.box(0, 0.05, -0.02, 0.98, 1.93, 0.78, paint(0.24, 0.28, 0.33, { tint: 1 }), 0.03);
    m.box(0, 0, 0, 0.92, 0.06, 0.74, DARK, 0.01);
    m.box(-0.12, 0.62, 0.375, 0.62, 1.2, 0.02, paint(0.05, 0.08, 0.10, { rough: 0.12, metal: 0.1 }), 0.006);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) m.box(-0.34 + c * 0.145, 0.72 + r * 0.27, 0.388, 0.08, 0.15, 0.012, paint([0.7, 0.3, 0.55, 0.2][(r + c) % 4], [0.25, 0.6, 0.5, 0.45][(r * 2 + c) % 4], [0.2, 0.35, 0.15, 0.7][(r + c * 2) % 4], { glow: 0.22 }), 0.008);
    m.box(0.36, 1.2, 0.378, 0.18, 0.3, 0.02, DARK, 0.004);
    m.box(0.36, 1.38, 0.39, 0.13, 0.07, 0.008, GREEN_GLOW, 0.002);
    m.box(-0.12, 0.22, 0.375, 0.62, 0.22, 0.02, DARK, 0.005);
    m.box(0, 1.86, 0.378, 0.88, 0.09, 0.02, paint(0.9, 0.75, 0.5, { glow: 0.8 }), 0.004);
  },
  // Boulder
  (m) => {
    const stone = paint(0.215, 0.18, 0.155, { metal: 0, rough: 0.95, tint: 0.35 });
    m.rock(0, 0.3, 0, 0.58, 0.54, 0.5, stone, 5, 2);
    m.rock(0.32, 0.14, 0.24, 0.27, 0.24, 0.25, stone, 8, 1);
    m.at(-0.24, 0.52, 0.22, (q) => q.crystal(0.045, 0.2, GOLD), 0.6, 0, 0.5);
  },
  // Crate stack
  (m) => {
    const wood = paint(0.40, 0.31, 0.20, { tint: 1, metal: 0, rough: 0.8 });
    const crate = (q, w, h, d) => { q.box(0, 0, 0, w, h, d, wood, 0.02); for (const y of [0.02, h - 0.12]) q.box(0, y, 0, w + 0.03, 0.09, d + 0.03, paint(0.32, 0.24, 0.15, { tint: 1, metal: 0, rough: 0.8 }), 0.012); };
    m.at(0, 0, 0, (q) => crate(q, 1.02, 0.78, 0.96));
    m.at(0.05, 0.78, -0.03, (q) => crate(q, 0.8, 0.52, 0.74), 0, 0.16);
    m.at(-0.12, 1.3, 0.02, (q) => q.box(0, 0, 0, 0.42, 0.28, 0.32, DARK, 0.03), 0, -0.3);
  },
  // Core cradle
  (m) => {
    m.lathe(0, 0, 0, [[0, 0], [0.32, 0], [0.33, 0.03], [0.30, 0.1], [0.16, 0.18], [0.13, 0.5], [0.2, 0.62], [0.24, 0.66], [0.22, 0.7], [0, 0.7]], DARK, 20);
    for (let i = 0; i < 3; i++) { const t = (i / 3) * Math.PI * 2 + 0.5; m.pipe([Math.sin(t) * 0.2, 0.66, Math.cos(t) * 0.2], [Math.sin(t) * 0.17, 1.1, Math.cos(t) * 0.17], 0.018, STEEL, 6); }
    m.opens('empty', 0.4, 0, 0, () => { m.lathe(0, 0.72, 0, [[0, 0], [0.1, 0], [0.115, 0.02], [0.115, 0.34], [0.1, 0.36], [0, 0.36]], BLUE_GLOW, 16); m.can(0, 1.08, 0, 0.125, 0.05, STEEL, 16); });
    m.lathe(0, 0.3, 0, [[0.146, 0], [0.144, 0.04]], BLUE_GLOW, 20);
  },
  // Desk
  (m) => {
    m.box(0, 0.7, 0, 1.58, 0.05, 0.82, paint(0.36, 0.36, 0.35, { tint: 1 }), 0.015);
    for (const x of [-0.56, 0.56]) { m.box(x, 0, 0, 0.4, 0.7, 0.72, paint(0.23, 0.25, 0.27, { tint: 1 }), 0.015); for (let i = 0; i < 3; i++) m.opens('slide', 0, 0, [[0.05, 0.3, 0.16], [0.24, 0.03, 0.33]][x < 0 ? 0 : 1][i], () => { m.box(x, 0.05 + i * 0.215, 0.365, 0.36, 0.195, 0.015, paint(0.29, 0.31, 0.33, { tint: 1 }), 0.006); m.box(x, 0.14 + i * 0.215, 0.38, 0.12, 0.02, 0.02, STEEL, 0.005); m.box(x, 0.06 + i * 0.215, 0.19, 0.33, 0.15, 0.32, HOLLOW, 0.004); }); }
    m.at(-0.3, 0.75, -0.12, (q) => { q.box(0, 0, 0, 0.18, 0.02, 0.14, DARK, 0.005); q.box(0, 0.01, -0.02, 0.03, 0.05, 0.02, DARK, 0.004); q.box(0, 0.035, 0, 0.36, 0.13, 0.03, DARK, 0.008); q.box(0, 0.045, 0.016, 0.32, 0.1, 0.004, paint(0.2, 0.75, 0.6, { glow: 0.5 }), 0.001); }, 0, 0.3);
    m.can(0.42, 0.75, 0.12, 0.04, 0.1, paint(0.6, 0.58, 0.5, { metal: 0 }), 10);
    m.box(0.12, 0.75, 0.14, 0.24, 0.012, 0.3, paint(0.62, 0.6, 0.54, { metal: 0, rough: 0.95 }), 0.003);
  },
  // Cable drum
  (m) => {
    const wood = paint(0.38, 0.28, 0.17, { tint: 0.7, metal: 0, rough: 0.85 });
    m.at(0, 0.52, 0, (q) => {
      for (const y of [-0.38, 0.31]) q.lathe(0, y, 0, [[0, 0], [0.5, 0], [0.52, 0.02], [0.52, 0.05], [0.5, 0.07], [0, 0.07]], wood, 26);
      for (let i = 0; i < 6; i++) q.lathe(0, -0.31 + i * 0.103, 0, [[0.33, 0], [0.37, 0.03], [0.37, 0.07], [0.33, 0.103]], i % 2 ? RUBBER : paint(0.09, 0.09, 0.1, { metal: 0 }), 22);
      q.can(0, -0.4, 0, 0.09, 0.8, STEEL, 12);
    }, Math.PI / 2);
  },
];

export const propGeometry = () => PROPS.map((draw) => { const m = new Mesher(); draw(m); return m.build(); });

// ---- People ----

export const SUITS = [
  { name: 'Okafor', color: [0.78, 0.36, 0.08] }, { name: 'Vance', color: [0.12, 0.42, 0.66] },
  { name: 'Ruiz', color: [0.52, 0.58, 0.14] }, { name: 'Lindqvist', color: [0.62, 0.62, 0.60] },
  { name: 'Tanaka', color: [0.55, 0.12, 0.16] }, { name: 'Abara', color: [0.36, 0.22, 0.52] },
  { name: 'Moss', color: [0.12, 0.46, 0.38] }, { name: 'Petrov', color: [0.68, 0.52, 0.18] },
];
export const HIVE = ['Skitter', 'Lurch', 'Hush', 'Gullet'];

// ---- Things in your hands, drawn relative to the camera ----

export function sprayer(inHand = true) {
  const m = new Mesher();
  m.can(0, -0.2, 0.02, 0.052, 0.2, paint(0.16, 0.42, 0.36, { rough: 0.35, metal: 0.4 }), 16);
  m.lathe(0, -0.13, 0.02, [[0.0535, 0], [0.0535, 0.05]], YELLOW, 16);
  m.box(0, 0, 0, 0.05, 0.06, 0.13, DARK, 0.012);
  m.at(0, 0.035, -0.06, (q) => q.lathe(0, 0, 0, [[0.012, 0], [0.012, 0.09], [0.034, 0.15], [0.03, 0.15], [0.0, 0.1]], STEEL, 12), -Math.PI / 2);
  m.box(0, -0.055, -0.035, 0.014, 0.055, 0.02, STEEL, 0.004);
  if (inHand) {
    m.box(0.02, -0.12, 0.09, 0.11, 0.1, 0.1, RUBBER, 0.035);
    m.box(0.04, -0.2, 0.28, 0.1, 0.12, 0.34, paint(0.2, 0.2, 0.21, { metal: 0, rough: 0.9 }), 0.04);
  }
  return m.build();
}
export function miningPick(inHand = true) {
  const m = new Mesher();
  const shaft = paint(0.27, 0.29, 0.28, { metal: 0.65, rough: 0.48 });
  const edge = paint(0.16, 0.18, 0.19, { metal: 0.8, rough: 0.48 });
  m.can(0, -0.17, 0, 0.023, 0.48, shaft, 12, 0.006);
  m.can(0, -0.17, 0, 0.03, 0.026, DARK, 12, 0.005);
  m.can(0, -0.13, 0, 0.027, 0.22, RUBBER, 12, 0.004);
  for (let y = -0.115; y < 0.09; y += 0.035) {
    m.lathe(0, y, 0, [[0.028, 0], [0.03, 0.006], [0.028, 0.012]], DARK, 12);
  }
  m.can(0, 0.245, 0, 0.034, 0.045, YELLOW, 12, 0.006);
  m.box(0, 0.284, 0, 0.09, 0.065, 0.075, STEEL, 0.015);
  m.at(-0.035, 0.318, 0, (q) => q.lathe(0, 0, 0,
    [[0.037, 0], [0.035, 0.055], [0.025, 0.12], [0.012, 0.175]], STEEL, 8), 0, 0, Math.PI / 2 + 0.12);
  m.at(-0.205, 0.297, 0, (q) => q.lathe(0, 0, 0,
    [[0.012, 0], [0, 0.027]], edge, 8), 0, 0, Math.PI / 2 + 0.42);
  m.box(0.078, 0.292, 0, 0.084, 0.052, 0.065, STEEL, 0.009);
  m.box(0.119, 0.296, 0, 0.012, 0.044, 0.055, edge, 0.003);
  m.box(0, 0.165, 0.023, 0.026, 0.047, 0.008, DARK, 0.004);
  m.box(0, 0.172, 0.028, 0.014, 0.03, 0.003, paint(0.25, 0.9, 0.75, { glow: 0.55 }), 0.002);
  if (inHand) {
    m.box(0.015, -0.045, 0.04, 0.095, 0.09, 0.09, RUBBER, 0.025);
    for (let y = -0.035; y < 0.045; y += 0.025) m.box(-0.027, y, 0.015, 0.035, 0.02, 0.065, DARK, 0.008);
    m.box(0.04, -0.12, 0.21, 0.1, 0.12, 0.32, paint(0.2, 0.2, 0.21, { metal: 0, rough: 0.9 }), 0.04);
  }
  return m.build();
}
export function scanner(inHand = true) {
  const m = new Mesher();
  m.box(0, -0.06, 0, 0.12, 0.17, 0.045, DARK, 0.014);
  m.box(0, 0.0, 0.024, 0.096, 0.085, 0.004, paint(0.25, 0.9, 0.75, { glow: 0.55 }), 0.002);
  m.box(0, -0.045, 0.024, 0.07, 0.02, 0.006, YELLOW, 0.003);
  for (const x of [-0.035, 0.035]) m.pipe([x, 0.1, 0], [x * 1.5, 0.17, -0.02], 0.007, STEEL, 6);
  if (inHand) {
    m.box(-0.02, -0.12, 0.03, 0.11, 0.1, 0.08, RUBBER, 0.03);
    m.box(-0.04, -0.21, 0.2, 0.1, 0.12, 0.32, paint(0.2, 0.2, 0.21, { metal: 0, rough: 0.9 }), 0.04);
  }
  return m.build();
}
/** A power cell: loose on the floor, or in someone's arms. */
export function powerCore() {
  const m = new Mesher();
  m.lathe(0, 0.03, 0, [[0, 0], [0.1, 0], [0.112, 0.02], [0.112, 0.3], [0.1, 0.32], [0, 0.32]], BLUE_GLOW, 16);
  for (const y of [0, 0.33]) m.can(0, y, 0, 0.13, 0.05, STEEL, 16);
  for (let i = 0; i < 3; i++) { const t = (i / 3) * Math.PI * 2; m.pipe([Math.sin(t) * 0.12, 0.03, Math.cos(t) * 0.12], [Math.sin(t) * 0.12, 0.35, Math.cos(t) * 0.12], 0.012, DARK, 6); }
  return m.build();
}
export function flareStick() {
  const m = new Mesher();
  m.at(0, 0.02, 0, (q) => { q.can(0, -0.12, 0, 0.018, 0.2, RED, 10); q.can(0, 0.08, 0, 0.014, 0.035, paint(1, 0.35, 0.22, { glow: 9 }), 8); }, Math.PI / 2);
  return m.build();
}

// ---- Fixtures ----

export function lampModel(sector) {
  const m = new Mesher();
  if (sector === 6) {
    m.box(0, -0.06, 0, 0.16, 0.12, 0.12, DARK, 0.02);
    m.ball(0, -0.09, 0, 0.055, paint(1, 0.12, 0.06, { glow: 5 }), 1, 10);
    return m.build();
  }
  m.box(0, 0.02, 0, 0.9, 0.08, 0.26, DARK, 0.02);
  m.box(0, 0, 0, 0.8, 0.03, 0.18, paint(1, 1, 1, { glow: 6 }), 0.008);
  for (const x of [-0.34, 0.34]) m.pipe([x, 0.1, 0], [x, 3.4, 0], 0.012, DARK, 5);
  return m.build();
}

export function stationModel(what) {
  const m = new Mesher();
  if (what === 3) {
    m.box(0, 0.35, -0.12, 0.74, 1.3, 0.3, paint(0.27, 0.28, 0.29), 0.03);
    m.box(0, 0.5, 0.04, 0.6, 0.85, 0.02, DARK, 0.01);
    m.lathe(0, 0.62, 0.02, [[0.17, 0], [0.18, 0.03], [0.18, 0.42], [0.17, 0.45]], STEEL, 16);
    m.lathe(0, 0.66, 0.02, [[0.13, 0], [0.13, 0.36]], BLUE_GLOW, 16);
    m.box(0, 1.45, 0.04, 0.46, 0.1, 0.02, AMBER_GLOW, 0.005);
    for (const x of [-0.28, 0.28]) m.pipe([x, 1.6, -0.12], [x, 3.2, -0.12], 0.04, STEEL, 8);
    return m.build();
  }
  if (what === 2) {
    m.box(0, 0, -0.08, 1.3, 1.9, 0.4, paint(0.20, 0.33, 0.29), 0.04);
    m.box(0, 0.9, 0.12, 1.1, 0.75, 0.03, DARK, 0.01);
    for (let i = 0; i < 4; i++) m.can(-0.39 + i * 0.26, 0.98, 0.17, 0.052, 0.3, paint(0.16, 0.42, 0.36, { rough: 0.35, metal: 0.4 }), 12);
    m.box(0, 1.72, 0.13, 1.0, 0.1, 0.02, GREEN_GLOW, 0.005);
    m.box(0, 0.42, 0.13, 0.9, 0.3, 0.05, YELLOW, 0.02);
    for (const x of [-0.5, 0.5]) m.can(x, 1.9, -0.08, 0.1, 0.5, STEEL, 12);
    return m.build();
  }
  // The lift console and the manifold: a sloped desk with sockets for cores.
  const manifold = what === 1;
  const w = manifold ? 1.5 : 1.0;
  m.box(0, 0, -0.05, w * 0.86, 0.85, 0.42, manifold ? paint(0.23, 0.24, 0.26) : YELLOW, 0.04);
  m.at(0, 0.83, 0, (q) => {
    q.box(0, 0, 0, w, 0.1, 0.58, paint(0.29, 0.3, 0.32), 0.03);
    q.box(-w * 0.2, 0.09, -0.08, w * 0.42, 0.015, 0.26, manifold ? AMBER_GLOW : GREEN_GLOW, 0.004);
    q.lathe(w * 0.28, 0.1, 0, [[0.16, 0], [0.16, 0.03], [0.12, 0.04], [0.12, 0]], STEEL, 16);
    q.lathe(w * 0.28, 0.1, 0, [[0, 0.004], [0.11, 0.004]], BLUE_GLOW, 16);
    for (let i = 0; i < 5; i++) q.box(-w * 0.36 + i * 0.1, 0.095, 0.17, 0.05, 0.02, 0.05, i % 2 ? RED : YELLOW, 0.006);
  }, 0.3);
  if (manifold) {
    for (const [x, r] of [[-0.55, 0.2], [0, 0.28], [0.55, 0.2]]) {
      m.can(x, 0, -0.55, r, 2.6, paint(0.3, 0.26, 0.2, { metal: 0.6 }), 18, 0.05);
      for (const y of [0.7, 1.5, 2.2]) m.lathe(x, y, -0.55, [[r + 0.012, 0], [r + 0.012, 0.05]], AMBER_GLOW, 18);
    }
  } else {
    // The lift desk stands clear of the cage. Leave sight lines through the sign supports.
    m.box(0, 0, -0.05, 0.95, 0.12, 0.56, DARK);
    m.box(0, 0.22, 0.16, 0.57, 0.43, 0.035, DARK, 0.01);
    for (let i = 0; i < 5; i++) m.box(0, 0.28 + i * 0.07, 0.18, 0.46, 0.018, 0.035, STEEL, 0.004);
    for (const x of [-0.4, 0.4]) {
      m.can(x, 0.8, -0.24, 0.035, 1.12, DARK, 8);
      m.can(x, 1.65, -0.24, 0.045, 0.15, AMBER_GLOW, 8);
    }
    m.box(0, 1.84, -0.24, 1.12, 0.4, 0.16, DARK, 0.025);
    m.box(0, 2.23, -0.24, 1.16, 0.05, 0.22, YELLOW, 0.01);
    for (const x of [-0.55, 0.55]) m.box(x, 1.89, -0.24, 0.045, 0.3, 0.12, AMBER_GLOW, 0.008);
  }
  return m.build();
}

export function veinModel(seed) {
  const m = new Mesher();
  const r = (i) => { const q = Math.sin((seed + 1) * 91.7 + i * 47.3) * 9973.1; return q - Math.floor(q); };
  m.rock(0, 0.5, -0.18, 0.8, 0.85, 0.34, paint(0.19, 0.155, 0.13, { metal: 0, rough: 0.95 }), seed + 20, 1);
  for (let i = 0; i < 13; i++) {
    const x = (r(i) - 0.5) * 1.15, y = 0.25 + r(i + 20) * 1.05;
    m.at(x, y, 0.02 - Math.abs(x) * 0.18, (q) => q.crystal(0.05 + r(i + 40) * 0.055, 0.2 + r(i + 60) * 0.3, GOLD), Math.PI / 2 - 0.5 + (r(i + 80) - 0.3) * 1.1, 0, -x * 0.9);
  }
  return m.build();
}

export function doorModel(half) {
  const m = new Mesher(), h = 2.55;
  for (const s of [-1, 1]) {
    m.box(s * (half + 0.02), 0, 0, 0.26, h, 0.55, paint(0.21, 0.22, 0.235), 0.04);
    for (let i = 0; i < 4; i++) m.at(s * (half - 0.115), 0.35 + i * 0.5, 0, (q) => q.box(0, 0, 0, 0.012, 0.2, 0.42, i % 2 ? DARK : YELLOW, 0.003));
  }
  m.box(0, h, 0, half * 2 + 0.3, 0.34, 0.6, paint(0.21, 0.22, 0.235), 0.04);
  return m.build();
}

/** The cage stands at the origin; the platform and the gate are separate because they move. */
export function liftParts(half) {
  const part = (draw) => { const m = new Mesher(); draw(m); return m.build(); };
  const beam = paint(0.52, 0.36, 0.08, { rough: 0.5 });
  const mesh = (m, w, y0, y1) => {
    for (let i = 0; i <= 12; i++) m.box(-w + (i / 12) * w * 2, y0, 0, 0.022, y1 - y0, 0.022, STEEL, 0.004);
    for (let y = y0; y <= y1; y += 0.45) m.box(0, y, 0, w * 2, 0.022, 0.022, STEEL, 0.004);
  };
  return {
    cage: part((m) => {
      for (const x of [-half, half]) for (const z of [-half, half]) m.box(x, 0, z, 0.26, 6.6, 0.26, beam, 0.03);
      for (const y of [2.9, 5.6]) { for (const z of [-half, half]) m.box(0, y, z, half * 2, 0.2, 0.18, beam, 0.03); for (const x of [-half, half]) m.box(x, y, 0, 0.18, 0.2, half * 2, beam, 0.03); }
      m.at(0, 0, -half, (q) => mesh(q, half, 0.1, 2.9));
      for (const s of [-1, 1]) m.at(s * half, 0, 0, (q) => mesh(q, half, 0.1, 2.9), 0, Math.PI / 2);
      m.box(0, 0, 0, half * 2, 0.03, half * 2, DARK, 0.005);
      for (const s of [-1, 1]) m.box(s * 1.7, 2.72, half + 0.12, 0.5, 0.1, 0.05, AMBER_GLOW, 0.01);
    }),
    gate: part((m) => { mesh(m, half - 0.12, 0.05, 2.75); for (const y of [0.05, 1.3, 2.7]) m.box(0, y, 0, half * 2 - 0.24, 0.09, 0.07, beam, 0.015); }),
    platform: part((m) => {
      m.box(0, 0.02, 0, half * 2 - 0.3, 0.1, half * 2 - 0.3, STEEL, 0.02);
      for (const x of [-1.9, 1.9]) for (const z of [-1.9, 1.9]) m.box(x, 0.1, z, 0.09, 2.5, 0.09, beam, 0.015);
      m.box(0, 2.6, 0, half * 2 - 0.4, 0.1, half * 2 - 0.4, DARK, 0.02);
      m.box(0, 2.57, 0, 1.6, 0.03, 1.6, paint(0.85, 0.95, 1, { glow: 5 }), 0.005);
      for (const s of [-1, 1]) m.box(s * 1.98, 1.0, 0, 0.05, 0.06, 3.7, YELLOW, 0.015);
    }),
  };
}

// ---- The hive's own flesh ----

export const FLESH = paint(0.30, 0.055, 0.10, { metal: 0, rough: 0.28 });
export const CHITIN = paint(0.055, 0.035, 0.065, { metal: 0.25, rough: 0.3 });

/** A limb segment one unit long along +y, thick at the base. */
export function limb(r0, r1, s = CHITIN) {
  const m = new Mesher();
  m.lathe(0, 0, 0, [[r0 * 0.6, 0], [r0, 0.08], [r0 * 0.75, 0.5], [r1, 0.94], [0, 1]], s, 8);
  return m.build();
}
export function tooth() {
  const m = new Mesher();
  m.lathe(0, 0, 0, [[0.026, 0], [0.022, 0.05], [0, 0.16]], paint(0.75, 0.70, 0.55, { metal: 0, rough: 0.25 }), 6);
  return m.build();
}
export function eyeball() {
  const m = new Mesher();
  m.ball(0, 0, 0, 0.055, paint(1.0, 0.72, 0.12, { glow: 2.6, rough: 0.1 }), 1, 12);
  m.at(0, 0, 0.034, (q) => q.ball(0, 0, 0, 0.026, paint(0.01, 0.005, 0.01, { rough: 0.05 }), 1.6, 8));
  return m.build();
}
export function gum(kind) {
  const { hx, hz } = KINDS[kind];
  const m = new Mesher();
  m.box(0, -0.03, 0, hx * 1.84, 0.06, hz * 1.84, FLESH, 0.025);
  return m.build();
}
