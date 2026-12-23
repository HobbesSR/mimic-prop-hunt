// The inner sleeve turns inside out. The turning edge adheres to real
// points on the visor, while the rings underneath continue to contract.
import { MathUtils, Matrix4, Ray, Vector3 } from 'three';
import { RING } from './anatomy.js';

const { smoothstep } = MathUtils;
const firstFold = RING.arms + 3, contactRow = RING.seal, visorHeight = 0.132;
const point = new Vector3(), end = new Vector3(), bend = new Vector3();
const throat = new Vector3(), open = new Vector3();
const toHead = new Matrix4();

// All the suit colours share one helmet. Fit the Evert sculpt once at
// load time, in helmet space, before a catch can cost a frame of play.
function projectGlass(helmet, target, sides) {
  const positions = helmet.attributes.position;
  const ray = new Ray(new Vector3(), new Vector3(0, 0, 1));
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const low = new Vector3(), high = new Vector3(), hit = new Vector3();
  // Check the turning edge and two rings on either side. The model
  // loader returns non-indexed triangles. Most cover no probes at all.
  const begin = (contactRow - 2) * sides * 3, end = (contactRow + 3) * sides * 3;
  for (let j = 0; j < positions.count; j += 3) {
    a.fromBufferAttribute(positions, j);
    b.fromBufferAttribute(positions, j + 1);
    c.fromBufferAttribute(positions, j + 2);
    low.copy(a).min(b).min(c);
    if (low.z >= 0) continue;
    high.copy(a).max(b).max(c);
    for (let i = begin; i < end; i += 3) {
      const x = target[i], y = visorHeight + target[i + 1];
      if (x < low.x || x > high.x || y < low.y || y > high.y) continue;
      ray.origin.set(x, y, -0.5);
      if (ray.intersectTriangle(a, b, c, false, hit)) target[i + 2] = Math.min(target[i + 2], hit.z);
    }
  }
}

export function fitVisor(mantle, helmet) {
  const { rings, sides, rest, shapes: { Evert } } = mantle;
  const target = new Float32Array(rest.length);
  const value = i => rest[i] + Evert[i];
  for (let i = firstFold * sides * 3; i < rest.length; i += 3) {
    target[i] = value(i) * 0.35;
    target[i + 1] = value(i + 1) * 0.245;
  }
  projectGlass(helmet, target, sides);
  for (let side = 0; side < sides; side++) {
    const root = (contactRow * sides + side) * 3;
    const depth = target[root + 2];
    if (!depth) throw new Error('The turning edge of the mantle misses the visor');
    for (let row = firstFold; row < rings; row++) {
      if (row === contactRow) continue;
      const i = (row * sides + side) * 3;
      const neck = MathUtils.lerp(depth, -0.235, smoothstep(row, contactRow, contactRow + 5));
      const reach = neck + (value(i + 2) - value(root + 2)) * 0.32;
      // Even a tiny shift along the visor can meet a raised guard.
      target[i + 2] = Math.min(reach, target[i + 2] - 0.007);
    }
  }
  return target;
}

export class Siphon {
  constructor(colony, { mantle, crests, visor }) {
    this.colony = colony;
    this.sealLight = colony.mesh.material.uniforms.uSeal;
    this.mantle = mantle;
    this.start = crests[0].rest.length / 3;
    this.target = visor;
    this.toSkin = new Matrix4();
    this.stick = new Float32Array(mantle.sides);
    this.bulge = new Vector3();
    this.reset();
  }

  reset() {
    this.progress = this.load = this.radius = 0;
    this.sealLight.value = 0;
  }

  ringCentre(row, result) {
    const { sides } = this.mantle;
    const base = this.start + row * sides;
    result.set(0, 0, 0);
    for (let side = 0; side < sides; side++) {
      result.add(point.fromBufferAttribute(this.colony.vertices, base + side));
    }
    return result.divideScalar(sides);
  }

  // The jaw has to lift on a short creature and tip down on a locker.
  // Spread the load back through the cheeks so the new passage can
  // widen between the arm roots without pulling them off the skin.
  dilate() {
    const { vertices } = this.colony;
    const { sides } = this.mantle;
    const pressure = smoothstep(this.sealLight.value, 0.14, 0.59);
    if (!pressure) return;
    toHead.copy(this.toSkin).invert();
    this.ringCentre(RING.arms, throat).applyMatrix4(toHead);
    const first = RING.arms - 9, last = RING.arms + 7;
    for (let row = first; row < last; row++) {
      const rise = smoothstep(row, first, RING.arms - 2) * (1 - smoothstep(row, RING.arms + 1, last)) * pressure;
      const base = this.start + row * sides;
      this.ringCentre(row, open).applyMatrix4(toHead);
      for (let i = base; i < base + sides; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(toHead);
        const x = point.x - open.x, y = point.y - open.y;
        const r = Math.sqrt(x * x + y * y + 0.001);
        const swell = 0.078 * (1 - smoothstep(r, 0.1, 0.31)) / r;
        point.x += (x * swell - throat.x) * rise;
        point.y += (y * swell + visorHeight - throat.y) * rise;
        point.applyMatrix4(this.toSkin);
        vertices.setXYZ(i, point.x, point.y, point.z);
      }
    }
  }

  pull(head, fraction, pulse, dt) {
    if (head) {
      this.toSkin.copy(this.colony.mesh.matrixWorld).invert().multiply(head.matrixWorld);
      this.progress = fraction;
      this.load = Math.min(1, this.load + dt * 4);
    } else {
      // Hold the last pose in the hunter’s frame as the edge peels back.
      this.load *= Math.exp(-12 * dt);
    }
    if (this.load < 0.001 || this.progress < 0.03) {
      this.radius = this.sealLight.value = 0;
      return false;
    }

    this.sealLight.value = this.progress * this.load;
    this.dilate();
    const { vertices } = this.colony;
    const { sides, rings } = this.mantle;
    const { start, target, stick } = this;
    const gape = smoothstep(this.progress, 0.78, 1);
    const draw = smoothstep(this.progress, 0.09, 0.92);
    // One end of the passage follows the helmet, the other must stay
    // down the animal's throat as the outer lip rolls under the hands.
    this.ringCentre(firstFold - 1, bend).sub(end.set(0, visorHeight, -0.59).applyMatrix4(this.toSkin));
    // The seal runs around the lens one lobe at a time.
    for (let side = 0; side < sides; side++) {
      const delay = 0.06 * (1 + Math.sin(side * Math.PI * 4 / sides));
      stick[side] = smoothstep(this.progress, 0.03 + delay, 0.86 + delay);
    }
    for (let row = firstFold; row < rings; row++) {
      const reach = smoothstep(row, firstFold - 1, contactRow - 1) * this.load;
      const inner = smoothstep(row, contactRow, contactRow + 6);
      const wave = 0.5 + 0.5 * Math.cos(pulse - 0.62 * (row - contactRow));
      const width = 1 + inner * (gape * 0.11 - wave * (0.41 - 0.34 * gape));
      const curve = smoothstep(row, contactRow + 1, rings - 4);
      const shift = -inner * wave * 0.018;
      for (let side = 0; side < sides; side++) {
        const offset = row * sides + side;
        const i = offset * 3;
        point.fromBufferAttribute(vertices, start + offset);
        end.set(target[i] * width, visorHeight + target[i + 1] * width, target[i + 2] + shift);
        end.applyMatrix4(this.toSkin).addScaledVector(bend, curve);
        const weight = MathUtils.lerp(stick[side], draw, curve);
        point.lerp(end, reach * weight);
        vertices.setXYZ(start + offset, point.x, point.y, point.z);
      }
    }
    // Give the seizing arms room to curl around the moving muscle.
    this.ringCentre(contactRow + 8, this.bulge).applyMatrix4(this.colony.mesh.matrixWorld);
    this.radius = 0.23 * smoothstep(this.sealLight.value, 0.17, 0.62);
    return true;
  }
}
