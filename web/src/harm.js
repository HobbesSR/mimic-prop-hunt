// The light over the floor as a hunter would feel it, told by whoever runs the match.
// `Harm` in core/src/harm.rs writes it and owns the rule. Nothing here works any of it out.
import { SIZE } from './core.js';

const { tx, tz } = SIZE;
/** `SIDE` in core/src/harm.rs, in tiles. */
const SIDE = 48;
const HEADER = 8;
/** `MARK` in core/src/harm.rs. A snapshot starts with a tick and a report with -1. */
export const isHarm = (data) => data.byteLength >= HEADER && new DataView(data.buffer ?? data, data.byteOffset ?? 0).getFloat32(0, true) === -2;

export class Harm {
  static SIDE = SIDE;
  constructor() {
    this.told = new Uint8Array(tx * tz);
    /** What is on screen: each reading slides to the next, so ten a second look like one. */
    this.shown = new Uint8Array(tx * tz);
    /** The middle of the square last told, in metres. `null` until something has been. */
    this.at = null;
    /** Set when something was put on screen without a slide. */
    this.fresh = false;
  }

  hear(bytes) {
    const [x0, z0, whole] = bytes.subarray(4, 7);
    if (whole) this.told.fill(0);
    for (let i = HEADER; i < bytes.length;) {
      const first = bytes[i] | bytes[i + 1] << 8, length = bytes[i + 2];
      this.told.set(bytes.subarray(i + 3, i + 3 + length), first);
      i += 3 + length;
    }
    // Ground that has just come into the square was never on screen, so it has nothing to slide from.
    const was = whole ? null : this.square;
    for (let z = z0; z < z0 + SIDE; z++) for (let x = x0; x < x0 + SIDE; x++) {
      if (was && x >= was[0] && z >= was[1] && x < was[0] + SIDE && z < was[1] + SIDE) continue;
      this.shown[z * tx + x] = this.told[z * tx + x];
    }
    this.square = [x0, z0];
    this.at = { x: (x0 + SIDE / 2) / 2, z: (z0 + SIDE / 2) / 2 };
    this.fresh = true;
  }

  /** Move what is shown towards what was told. True if anything did. */
  slide(dt) {
    if (!this.at) return false;
    const [x0, z0] = this.square, by = 1 - Math.exp(-dt * 16);
    let moved = this.fresh;
    this.fresh = false;
    for (let z = z0; z < z0 + SIDE; z++) for (let i = z * tx + x0, end = i + SIDE; i < end; i++) {
      const d = this.told[i] - this.shown[i];
      if (!d) continue;
      this.shown[i] += d > 0 ? Math.ceil(d * by) : Math.floor(d * by);
      moved = true;
    }
    return moved;
  }
}
