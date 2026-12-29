// The dark a prop makes on the floor: a close one where it stands, and a longer one behind it for
// each lamp it blocks. Real props and set mimics go through the same `#stamp`, or a shadow would tell.
import { EMERGENCY, KINDS, SIZE } from '../core.js';

const { width, depth, tx, tz, peak, layer } = SIZE;
/** Dots to a metre. */
const GRAIN = 10;
export const GROUND = { width: width * GRAIN, depth: depth * GRAIN };
/** How far from the middle of a prop its shadows can fall, and the most of a lamp they take. */
export const REACH = 6.5, DEEPEST = 0.95;
const SPAN = 2 * REACH * GRAIN + 1;
/** Tiles across the square of floor kept for each lamp, which holds every shadow it can throw. */
const NEAR = 68;
const EYE = new Float64Array(10);
/** The most props to stamp in a frame as they come into view. They are listed a little before they can be seen. */
const ARRIVALS = 2;
/** Light that has bounced fills a shadow in. True to life, that is too faint to seat a crate on its floor. */
export const DEEPEN = 1.8;
const deepen = (share) => 255 * (1 - (1 - Math.min(1, share)) ** DEEPEN);

export class Grounding {
  /** `reach` is how much of a line between two points the rock leaves clear. */
  constructor({ props, lamps, light: [a, b] }, reach) {
    this.reach = reach;
    // Which region lights each tile the most, and how brightly, on the floor of the volumes. Props
    // only shade that region's light, so when its power goes its shadows go with it.
    this.region = new Uint8Array(tx * tz);
    this.light = new Float32Array(tx * tz);
    this.alarm = new Float32Array(tx * tz);
    const shine = (byte) => (byte / 255) ** 2 * peak;
    for (let z = 0; z < tz; z++) for (let x = 0; x < tx; x++) {
      const i = z * tx + x, at = 4 * (x + tx * SIZE.ty * z);
      for (let c = 0; c < EMERGENCY; c++) {
        const e = shine(c < 4 ? a[at + c] : b[at + c - 4]);
        if (e > this.light[i]) { this.light[i] = e; this.region[i] = c; }
      }
      this.alarm[i] = shine(b[at + EMERGENCY - 4]);
    }
    this.lamps = lamps.map((l) => {
      const alarm = l.sector === EMERGENCY, turned = Math.sin(l.x * 3.1 + l.z) <= 0;
      // A tube throws a soft edge along its length, a bulb a hard one. They hang as `Renderer` hangs them. A string
      // counts as a tube along its cable: `Casting` works from one point, and nobody's shadow may change as they settle.
      const cable = Math.hypot(l.dx, l.dz);
      const from = cable ? [-0.42, -0.21, 0, 0.21, 0.42].flatMap((d) => [l.x + d * l.dx / cable, l.z + d * l.dz / cable]) : (alarm ? [-0.06, 0.06] : [-0.42, -0.21, 0, 0.21, 0.42]).map((d) => (turned ? [l.x, l.z + d] : [l.x + d, l.z])).flat();
      return { ...l, alarm, from, x0: Math.floor(l.x * 2) - NEAR / 2, z0: Math.floor(l.z * 2) - NEAR / 2, share: new Float32Array(NEAR * NEAR).fill(-1) };
    });
    this.dark = [new Float64Array(SPAN * SPAN), new Float64Array(SPAN * SPAN)];
    // Close dark, the shade from the region's lamps and from emergency lamps, and the region.
    this.still = new Uint8Array(GROUND.width * GROUND.depth * 4);
    for (let z = 0, i = 3; z < GROUND.depth; z++) for (let x = 0; x < GROUND.width; x++, i += 4) this.still[i] = this.region[Math.floor(z / GRAIN * 2) * tx + Math.floor(x / GRAIN * 2)];
    for (const p of props) this.#stamp(this.still, p);
    this.data = this.still.slice();
    /** Where each listed prop was stamped, as [left, top, right, bottom] in dots, and where it stands. */
    this.set = new Map();
  }

  /**
   * Put the set mimics among the props. Returns the patches of floor that changed, or false.
   * Only those are painted again: a long frame as a mimic settles would tell on it.
   *
   * `from` is whoever is looking, in a match whose list holds every prop in view and not only the mimics. One that has
   * merely gone out of sight keeps its shadow, and new ones take turns, the nearest first.
   */
  show(disguised, from = null) {
    const far = (p) => (p.x - from.x) ** 2 + (p.z - from.z) ** 2, list = from ? disguised.toSorted((a, b) => far(a) - far(b)) : disguised;
    const now = new Map(list.map((p) => [[p.kind, p.x.toFixed(2), p.z.toFixed(2), p.yaw.toFixed(2)].join(), p]));
    const gone = ([key, { p }]) => !now.has(key) && (!from || far(p) < 9 || this.reach(from.x, from.z, p.x, p.z) > 0.9);
    const left = [...this.set].filter(gone).map(([key, { box }]) => { this.set.delete(key); return box; });
    let turns = from && this.set.size ? ARRIVALS : Infinity;
    for (const [x0, z0, x1, z1] of left) for (let z = z0; z <= z1; z++) {
      const at = 4 * (z * GROUND.width + x0);
      this.data.set(this.still.subarray(at, at + 4 * (x1 - x0 + 1)), at);
    }
    const patches = [...left];
    // Those out of sight have to be painted back as well, if they shared a patch with one that left.
    for (const [key, p] of new Map([...now, ...[...this.set].filter(([key]) => !now.has(key)).map(([key, { p }]) => [key, p])])) {
      const was = this.set.get(key)?.box;
      // One that stayed lost whatever it shared with one that left.
      if (was && !left.some((b) => b[0] <= was[2] && b[2] >= was[0] && b[1] <= was[3] && b[3] >= was[1])) continue;
      if (!was && turns-- <= 0) continue;
      const box = this.#stamp(this.data, p);
      this.set.set(key, { box, p });
      if (!was) patches.push(box);
    }
    return patches.length > 0 && patches;
  }

  /** The part of a tile's light that comes straight from one lamp. The sum is `Light::bake`, one layer up from the floor. */
  #share(lamp, x, z) {
    const at = (z - lamp.z0) * NEAR + x - lamp.x0;
    let s = lamp.share[at];
    if (s < 0) {
      const px = (x + 0.5) * 0.5, pz = (z + 0.5) * 0.5, i = z * tx + x, total = lamp.alarm ? this.alarm[i] : this.light[i];
      const dy = lamp.y - layer / 2, d = Math.max(0.05, Math.hypot(px - lamp.x, pz - lamp.z, dy)), edge = 1 - (d / 13) ** 2;
      s = 0;
      if (edge > 0 && total > 0.004 && (lamp.alarm || this.region[i] === lamp.sector)) {
        const e = 1.75 * lamp.power * edge * edge * (0.3 + 0.7 * Math.max(0, dy / d)) / (1 + d * d / 9);
        s = Math.min(1, 0.85 * e * this.reach(lamp.x, lamp.z, px, pz) / total);
      }
      lamp.share[at] = s;
    }
    return s;
  }

  /** The same between the middles of four tiles, as the renderer reads its volumes. */
  #shareAt(lamp, x, z) {
    const u = Math.min(Math.max(x * 2 - 0.5, 0), tx - 1.01), v = Math.min(Math.max(z * 2 - 0.5, 0), tz - 1.01);
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    if (i < lamp.x0 || j < lamp.z0 || i + 1 >= lamp.x0 + NEAR || j + 1 >= lamp.z0 + NEAR) return 0;
    return (this.#share(lamp, i, j) * (1 - fu) + this.#share(lamp, i + 1, j) * fu) * (1 - fv) + (this.#share(lamp, i, j + 1) * (1 - fu) + this.#share(lamp, i + 1, j + 1) * fu) * fv;
  }

  /** The lamps over a spot, the one that gives most of its light first, each with the share it gives. */
  over(x, z) {
    const found = [];
    for (const lamp of this.lamps) {
      if ((x - lamp.x) ** 2 + (z - lamp.z) ** 2 > 81) continue;
      const share = this.#shareAt(lamp, x, z);
      if (share > 0.02) found.push({ lamp, share });
    }
    return found.sort((a, b) => b.share - a.share);
  }

  // Runs over every dot under every shadow, and again on the frame a mimic settles, so the inner
  // loops make no garbage.
  #stamp(to, p) {
    const { hx, hz, h } = KINDS[p.kind], c = Math.cos(p.yaw), s = Math.sin(p.yaw), wide = Math.hypot(hx, hz);
    const left = Math.round((p.x - REACH) * GRAIN), top = Math.round((p.z - REACH) * GRAIN), middle = (SPAN - 1) / 2;
    const dot = (v, start) => Math.min(Math.max(Math.round(v * GRAIN) - start, 0), SPAN - 1);
    const close = Math.ceil((wide + 0.8) * GRAIN);
    let x0 = middle - close, z0 = x0, x1 = middle + close, z1 = x1;

    for (const lamp of this.lamps) {
      const ax = p.x - lamp.x, az = p.z - lamp.z;
      if (ax * ax + az * az > 100 || this.reach(lamp.x, lamp.z, p.x, p.z) <= 0) continue;
      // Where the top of the box throws its shadow. A lamp no higher than that throws it out of reach.
      const by = lamp.y > h + 0.2 ? Math.min(9, h / (lamp.y - h)) : 9, grown = wide * (1 + by) + 0.45 * by + 0.1;
      const bx0 = dot(Math.min(p.x - wide, p.x + ax * by - grown), left), bx1 = dot(Math.max(p.x + wide, p.x + ax * by + grown), left);
      const bz0 = dot(Math.min(p.z - wide, p.z + az * by - grown), top), bz1 = dot(Math.max(p.z + wide, p.z + az * by + grown), top);
      const n = lamp.from.length / 2, up = Math.min(1, h / lamp.y), dark = this.dark[lamp.alarm ? 1 : 0], high = lamp.y * lamp.y;
      for (let k = 0; k < n; k++) {
        const wx = lamp.from[2 * k] - p.x, wz = lamp.from[2 * k + 1] - p.z;
        EYE[2 * k] = wx * c - wz * s; EYE[2 * k + 1] = wx * s + wz * c;
      }
      for (let j = bz0; j <= bz1; j++) {
        const z = (top + j + 0.5) / GRAIN, dz = z - p.z;
        if (z <= 0 || z >= depth) continue;
        for (let i = bx0; i <= bx1; i++) {
          const x = (left + i + 0.5) / GRAIN, dx = x - p.x, away = dx * dx + dz * dz;
          if (away >= REACH * REACH || x <= 0 || x >= width) continue;
          const qx = dx * c - dz * s, qz = dx * s + dz * c;
          let hid = 0;
          for (let k = 0; k < n; k++) {
            // From the floor towards the lamp, as far as the height of the prop: how much of it is inside.
            const ex = EYE[2 * k] - qx || 1e-6, ez = EYE[2 * k + 1] - qz || 1e-6;
            const m = (-hx - qx) / ex, o = (hx - qx) / ex, near = Math.max(0, m < o ? m : o), end = Math.min(up, m < o ? o : m);
            if (end <= near) continue;
            const q = (-hz - qz) / ez, r = (hz - qz) / ez, from = Math.max(near, q < r ? q : r), until = Math.min(end, q < r ? r : q);
            if (until > from) hid += Math.min(1, (until - from) * Math.sqrt(ex * ex + ez * ez + high) / 0.22);
          }
          if (hid > 0) dark[j * SPAN + i] += DEEPEST * hid / n * Math.min(1, (REACH - Math.sqrt(away)) / 2) * this.#shareAt(lamp, x, z);
        }
      }
      x0 = Math.min(x0, bx0); z0 = Math.min(z0, bz0); x1 = Math.max(x1, bx1); z1 = Math.max(z1, bz1);
    }

    const [room, alarm] = this.dark;
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const x = left + i, z = top + j, k = j * SPAN + i, shade = room[k], red = alarm[k];
      room[k] = alarm[k] = 0;
      if (x < 0 || z < 0 || x >= GROUND.width || z >= GROUND.depth) continue;
      const dx = (x + 0.5) / GRAIN - p.x, dz = (z + 0.5) / GRAIN - p.z, at = 4 * (z * GROUND.width + x);
      const lx = Math.max(0, Math.abs(dx * c - dz * s) - hx * 0.9), lz = Math.max(0, Math.abs(dx * s + dz * c) - hz * 0.9);
      // The darkest wins, so it never matters who was stamped first.
      if (lx < 1.4 && lz < 1.4) to[at] = Math.max(to[at], 215 * Math.exp(-Math.sqrt(lx * lx + lz * lz) / 0.24));
      if (shade > 0) to[at + 1] = Math.max(to[at + 1], deepen(shade));
      if (red > 0) to[at + 2] = Math.max(to[at + 2], deepen(red));
    }
    return [Math.max(0, left + x0), Math.max(0, top + z0), Math.min(GROUND.width, left + x1 + 1) - 1, Math.min(GROUND.depth, top + z1 + 1) - 1];
  }
}
