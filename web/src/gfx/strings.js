// Strings of lights in the diggings: one modelled span, bent between the hooks of every cable.
import * as THREE from 'three';
import { SIZE } from '../core.js';

/** Where things sit along the model, in metres: the ends, five bulbs, and the height of the cable. */
const HALF = 1.8, FIXED = [-HALF, -1.44, -0.72, 0, 0.72, 1.44, HALF], LINE = 0.12;
/** How far the middle of a span hangs below its hooks. */
const SAG = 0.3;

/** A long cable has hooks along it. */
const hooked = ({ x, y, z, dx, dz }) => {
  const n = Math.max(1, Math.round(Math.hypot(dx, dz) / HALF));
  return Array.from({ length: n }, (_, i) => { const k = (2 * i + 1) / n - 1; return { x: x + k * dx, y, z: z + k * dz, dx: dx / n, dz: dz / n }; });
};

/** Build once per mine. The tip can safely finish inside the rock, so use the
 * highest roof vertex of any triangle touching the hanger's square metres. */
export function ceilingBounds(mesh) {
  const stride = SIZE.width + 1, cells = new Float32Array(stride * (SIZE.depth + 1));
  for (let i = 0; i < mesh.length; i += 30) {
    if (mesh[i + 6] !== 2) continue;
    const ax = mesh[i], bx = mesh[i + 10], cx = mesh[i + 20];
    const az = mesh[i + 2], bz = mesh[i + 12], cz = mesh[i + 22];
    const top = Math.max(mesh[i + 1], mesh[i + 11], mesh[i + 21]);
    for (let z = Math.floor(Math.min(az, bz, cz)); z <= Math.max(az, bz, cz); z++) {
      for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) {
        const at = x + z * stride;
        cells[at] = Math.max(cells[at], top);
      }
    }
  }
  return (x, z, radius) => {
    let top = 0;
    for (let a = Math.floor(x - radius); a <= x + radius; a++) {
      for (let b = Math.floor(z - radius); b <= z + radius; b++) {
        top = Math.max(top, cells[a + b * stride]);
      }
    }
    return top;
  };
}

/** `cables` are lamps with half their length in `dx` and `dz`. The light comes from the middle of each, and has the colour of the glass. */
export function stringLights(cables, shape, glass, ceiling) {
  const spans = cables.flatMap(hooked);
  const { position, normal, color, mat } = shape.attributes, n = position.count;
  let top = -Infinity, radius = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, position.getY(i));
  for (let i = 0; i < n; i++) {
    if (position.getY(i) === top) radius = Math.max(radius, Math.hypot(Math.abs(position.getX(i)) - HALF, position.getZ(i)));
  }
  const out = { position: new Float32Array(n * 3 * spans.length), normal: new Float32Array(n * 3 * spans.length) };
  spans.forEach(({ x, y, z, dx, dz }, s) => {
    const half = Math.hypot(dx, dz), [c, d] = [dx / half, dz / half], stretch = half / HALF;
    const ends = [-1, 1].map((sign) => ceiling(x + sign * dx, z + sign * dz, radius) + 0.001);
    for (let i = 0; i < n; i++) {
      const px = position.getX(i), py = position.getY(i), pz = position.getZ(i), o = 3 * (n * s + i);
      // Only the cable stretches. Bulbs and hangers keep their shape and move with it.
      const cable = Math.abs(py - LINE) < 0.018;
      const at = cable ? px : FIXED.reduce((a, b) => (Math.abs(b - px) < Math.abs(a - px) ? b : a));
      const along = at * stretch + px - at, hang = SAG * (at / HALF) ** 2;
      const height = py === top ? Math.max(y + py + hang, ends[px < 0 ? 0 : 1]) : y + py + hang;
      out.position.set([x + along * c - pz * d, height, z + along * d + pz * c], o);
      const nx = normal.getX(i), nz = normal.getZ(i);
      out.normal.set([nx * c - nz * d, normal.getY(i), nx * d + nz * c], o);
    }
  });
  const g = new THREE.BufferGeometry(), tile = (a) => {
    const all = new Float32Array(a.array.length * spans.length);
    for (let s = 0; s < spans.length; s++) all.set(a.array, s * a.array.length);
    return new THREE.BufferAttribute(all, a.itemSize);
  };
  g.setAttribute('position', new THREE.BufferAttribute(out.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(out.normal, 3));
  g.setAttribute('color', tile(color));
  g.setAttribute('mat', tile(mat));
  const paint = g.attributes.color;
  for (let i = 0; i < paint.count; i++) if (mat.getZ(i % n) > 0) paint.setXYZ(i, ...glass);
  g.computeBoundingSphere();
  return g;
}
