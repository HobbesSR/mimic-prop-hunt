// A radial field over the back of the animal. Each moving attachment
// pulls a rounded lobe of the same skin out to meet it. The lips and the
// inverted throat need to slide independently, even on a sideways bite.
import * as THREE from 'three';
import { RING } from './anatomy.js';
import { onPlate } from './sockets.js';

const center = new THREE.Vector3();
const { smoothstep } = THREE.MathUtils;

export class Mantle {
  constructor() {
    this.fields = [];
    this.count = 0;
  }

  // On a unit direction u, a lobe peaks just past its attachment and
  // falls off with squared chord distance |u - axis|² = 2(1 - u·axis).
  // Precompute its plane in direction space once per moving site.
  #pull(point, radius, weight) {
    const d = point.length();
    if (d < 1e-5 || !weight) return;
    const field = this.fields[this.count] ??= {};
    this.count++;
    const slope = d / (0.47 * radius + 0.106 * d);
    field.x = point.x * slope;
    field.y = point.y * slope;
    field.z = point.z * slope;
    field.bias = d * (1 - slope) + 0.135 * radius;
    field.blend = radius * 0.87;
    field.weight = weight;
  }

  stretch(vertices, start, sides, joints, limbs, seam, fold) {
    const tension = 1 - smoothstep(fold, 0.015, 0.89);
    if (!tension) return;
    this.count = 0;
    for (const part of joints) {
      for (const pad of part.pads) {
        onPlate(center, pad, part, seam);
        this.#pull(center, pad.radius, part.reach);
      }
    }
    for (const leg of limbs) {
      if (!leg.active) continue;
      // Let the shoulder follow a little of the knee's rotation.
      const load = leg.load + leg.impact * 0.35;
      center.subVectors(leg.bend, leg.joint).normalize()
        .multiplyScalar(leg.width * (0.14 + 0.31 * load)).add(leg.joint);
      const strength = (0.82 + 0.11 * load) * (1 - 0.32 * smoothstep(center.length(), 0.58, 0.96));
      this.#pull(center, leg.width * 1.08, strength * smoothstep(leg.width, 0, 0.09));
    }
    if (!this.count) return;

    let i = start;
    for (let row = 0; row < RING.palm; row++) {
      const amount = tension * (1 - smoothstep(row, RING.cheek - 2, RING.palm));
      for (let side = 0; side < sides; side++, i += 3) {
        const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2];
        const r = Math.sqrt(x * x + y * y + z * z + 1e-16);
        const inv = 1 / r;
        let outer = r;
        for (let j = 0; j < this.count; j++) {
          const f = this.fields[j];
          const delta = (x * f.x + y * f.y + z * f.z) * inv + f.bias - outer;
          if (delta <= -f.blend) continue;
          // Rounded union. Match the slope of the taller surface on
          // either side of the join, independent of the other lobes.
          const join = Math.max(0, f.blend - Math.abs(delta));
          outer += f.weight * (Math.max(delta, 0) + join * join / (4 * f.blend));
        }
        const scale = 1 + amount * (outer - r) * inv;
        vertices[i] = x * scale;
        vertices[i + 1] = y * scale;
        vertices[i + 2] = z * scale;
      }
    }
  }
}
