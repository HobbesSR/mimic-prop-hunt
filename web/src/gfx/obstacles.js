// A moving grip can cross a second prop. Fit each rigid piece of the
// Blender model once, then carry its contact surface with the lid.
import { Box3, MathUtils, Vector3 } from 'three';
import { Compression } from './compression.js';
import { wallDistance } from './surfaces.js';

const { abs, cos, sin, min, max, hypot } = Math;
const { smoothstep } = MathUtils;
const fits = new WeakMap();

// Cut a fixed hull across the shoulders of the model. Include the
// intersection with each edge, even when no vertex lies in the slice.
function crossSections(position, hinge, shelves) {
  const bands = Array.from({ length: shelves.length + 1 }, () => ({ type: 0, speed: 0, box: new Box3() }));
  const start = new Vector3(), end = new Vector3(), cut = new Vector3();
  for (let i = 0; i < position.count; i++) {
    if (hinge?.getX(i)) continue;
    start.fromBufferAttribute(position, i);
    end.fromBufferAttribute(position, i % 3 === 2 ? i - 2 : i + 1);
    let band = 0;
    for (const [j, y] of shelves.entries()) {
      if (start.y > y) band++;
      if ((start.y > y) === (end.y > y)) continue;
      cut.lerpVectors(start, end, (y - start.y) / (end.y - start.y));
      bands[j].box.expandByPoint(cut);
      bands[j + 1].box.expandByPoint(cut);
    }
    bands[band].box.expandByPoint(start);
  }
  if (bands.some(({ box }) => box.isEmpty())) throw new Error('Contact shelf outside the fixed part of a prop');
  return bands;
}

function panels(mesh) {
  if (fits.has(mesh)) return fits.get(mesh);
  const { position, hinge } = mesh.attributes;
  const shelves = mesh.userData.shelves;
  const fixed = shelves?.length ? crossSections(position, hinge, shelves) : [];
  const pieces = new Map(), p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const type = hinge?.getX(i) ?? 0;
    if (!type && fixed.length) continue;
    const speed = hinge?.getW(i) ?? 0;
    const id = type + '/' + speed;
    let part = pieces.get(id);
    if (!part) {
      part = { type, speed, a: hinge?.getY(i), b: hinge?.getZ(i), box: new Box3() };
      pieces.set(id, part);
    }
    part.box.expandByPoint(p.fromBufferAttribute(position, i));
  }
  const list = [...fixed, ...pieces.values()].map(({ box, ...part }) => ({
    ...part, centre: box.getCenter(new Vector3()), size: box.getSize(new Vector3()).multiplyScalar(0.5),
  })).sort((a, b) => a.type - b.type);
  fits.set(mesh, list);
  return list;
}

class Panel {
  // Mirror the hinges in shaders.js. Keep doors as thin, turned boxes.
  // The upper edge of a rising lid sets the height to clear.
  pose(prop, part, open) {
    let { x, y, z } = part.centre;
    let { x: hx, y: hy, z: hz } = part.size;
    const { type, speed, a, b } = part;
    const t = speed * open, c = cos(t), s = sin(t);
    let yaw = prop.yaw;
    if (type === 1) {
      const height = y - a, depth = z - b;
      y = a + height * c + depth * s;
      z = b + depth * c - height * s;
      const half = hy * abs(c) + hz * abs(s);
      hz = hy * abs(s) + hz * abs(c);
      hy = half;
    } else if (type === 2) {
      const width = x - a, depth = z - b;
      x = a + width * c - depth * s;
      z = b + width * s + depth * c;
      yaw -= t;
    } else if (type === 3) {
      z += t;
    } else if (type === 4) {
      if (open >= 1) return false;
      x *= 1 - open;
      z *= 1 - open;
      y += (a - y) * open;
      hx *= 1 - open;
      hy *= 1 - open;
      hz *= 1 - open;
    } else if (type === 5) {
      const width = x - a, height = y - b;
      x = a + width * c - height * s;
      y = b + width * s + height * c;
      const half = hx * abs(c) + hy * abs(s);
      hy = hx * abs(s) + hy * abs(c);
      hx = half;
    }
    this.x = prop.x + x * cos(prop.yaw) + z * sin(prop.yaw);
    this.z = prop.z + z * cos(prop.yaw) - x * sin(prop.yaw);
    this.c = cos(yaw);
    this.s = sin(yaw);
    this.hx = hx;
    this.hz = hz;
    this.bottom = y - hy;
    this.top = y + hy;
    return true;
  }

  // Choose the same side for the whole muscle. Project the line from
  // hunter to suit onto each box axis and the normal to the line itself.
  // The widest gap is the side to go round. Vault a low obstacle instead
  // when the line passes over it.
  route(hunter, suit) {
    const ax = (hunter.x - this.x) * this.c - (hunter.z - this.z) * this.s;
    const az = (hunter.z - this.z) * this.c + (hunter.x - this.x) * this.s;
    const bx = (suit.x - this.x) * this.c - (suit.z - this.z) * this.s;
    const bz = (suit.z - this.z) * this.c + (suit.x - this.x) * this.s;
    const sx = ax + bx < 0 ? -1 : 1;
    const sz = az + bz < 0 ? -1 : 1;
    const gx = min(sx * ax, sx * bx) - this.hx;
    const gz = min(sz * az, sz * bz) - this.hz;
    const span = max(hypot(ax - bx, az - bz), 0.0001);
    let nx = (az - bz) / span, nz = (bx - ax) / span;
    const dot = nx * ax + nz * az;
    if (dot < 0) { nx = -nx; nz = -nz; }
    const side = hunter === suit ? -Infinity : abs(dot) - abs(nx) * this.hx - abs(nz) * this.hz;
    const gap = max(gx, gz, side);
    if (gap > 1.32) return false;
    // A shoulder or foot needs its own side even when the two
    // bodies are on opposite sides and the snare goes over the top.
    this.hunterX = Math.sign(ax) * max(0, abs(ax) - this.hx + 0.08);
    this.hunterZ = Math.sign(az) * max(0, abs(az) - this.hz + 0.08);
    this.minerX = Math.sign(bx) * max(0, abs(bx) - this.hx + 0.08);
    this.minerZ = Math.sign(bz) * max(0, abs(bz) - this.hz + 0.08);
    const corner = smoothstep(side, gap - 0.14, gap);
    nx = nx * corner + sx * smoothstep(gx, gap - 0.14, gap);
    nz = nz * corner + sz * smoothstep(gz, gap - 0.14, gap);
    const vault = hunter === suit ? 0 : (1 - smoothstep(gap, -0.035, 0.27)) * (1 - smoothstep(this.top, 1.22, 1.54));
    const width = (1 - vault) / max(hypot(nx, nz), 0.0001);
    this.dx = nx * width;
    this.dz = nz * width;
    this.up = vault;
    return true;
  }

  // Keep a soft shoulder outside the contact. An ordinary closest-face
  // test can send consecutive points to opposite sides of a thin door.
  slide(p, radius, shoulder, owner) {
    const x = (p.x - this.x) * this.c - (p.z - this.z) * this.s;
    const z = (p.z - this.z) * this.c + (p.x - this.x) * this.s;
    const gap = max(abs(x) - this.hx, abs(z) - this.hz, p.y - this.top, this.bottom - p.y) - radius;
    if (gap >= shoulder) return;
    let { dx, dz, up } = this;
    if (owner) {
      dx = owner === 'hunter' ? this.hunterX : this.minerX;
      dz = owner === 'hunter' ? this.hunterZ : this.minerZ;
      up = 0;
    }
    // Let the bend start a little earlier on a glancing approach. A
    // sharp turn exactly on the corner cuts straight through the rim
    // between two adjacent samples of the surface.
    const cushion = shoulder * 0.36;
    const slope = cushion / max(0.001, abs(dx), abs(dz), up);
    const border = radius + cushion;
    let travel = Infinity;
    if (abs(dx) > 0.001) travel = (this.hx + border - Math.sign(dx) * x) / abs(dx) - slope;
    if (abs(dz) > 0.001) travel = min(travel, (this.hz + border - Math.sign(dz) * z) / abs(dz) - slope);
    if (up > 0.001) travel = min(travel, (this.top + border - p.y) / up - slope);
    if (!Number.isFinite(travel)) return;
    const move = max(0, travel + 0.02 * Math.exp(-abs(travel) * 18)) * (1 - smoothstep(gap, 0, shoulder));
    p.x += (this.c * dx + this.s * dz) * move;
    p.z += (this.c * dz - this.s * dx) * move;
    p.y += up * move;
  }
}

export class GripSpace {
  constructor(props) {
    this.shapes = props;
    this.panels = [];
    this.compression = new Compression();
    this.count = 0;
  }

  get active() {
    return this.count > 0 || !!this.rock;
  }

  prepare(hunter, suit, scenery, snap, opened, fold, shells) {
    this.count = 0;
    this.rise = 0;
    this.rock = null;
    this.reaching = !!suit;
    this.compression.begin(hunter, scenery?.sdf, fold);
    if (!scenery) return;
    const target = suit ?? hunter;
    const x = (target.x + hunter.x) / 2, z = (target.z + hunter.z) / 2;
    const span = hypot(x - hunter.x, z - hunter.z);
    const reach = span + 2.6;
    if (scenery.sdf && wallDistance(scenery.sdf, x, z) < span + 1.32) this.rock = scenery.sdf;
    const include = (prop, lid) => {
      if ((x - prop.x) ** 2 + (z - prop.z) ** 2 > reach * reach) return;
      const fraction = lid * lid * (3 - 2 * lid);
      for (const part of panels(this.shapes[prop.kind])) {
        const box = this.panels[this.count] ??= new Panel();
        if (!box.pose(prop, part, fraction)) continue;
        this.compression.box(hunter, box);
        if (!box.route(hunter, target)) continue;
        if (suit) this.rise = max(this.rise, (box.top - 0.54) * box.up);
        this.count++;
      }
    };
    for (let i = 0; i < scenery.props.length; i++) {
      include(scenery.props[i], opened ? opened[i] : snap.used[i]);
    }
    for (const prop of snap.disguised) include(prop, shells?.get(prop.handle) ?? (prop.used ? 1 : 0));
  }

  clear(p, radius, shoulder = 0.14, owner) {
    for (let i = 0; i < this.count; i++) this.panels[i].slide(p, radius, shoulder, owner);
    if (!this.rock) return;
    const { x, z } = p;
    const gap = wallDistance(this.rock, x, z);
    if (gap >= radius) return;
    const dx = wallDistance(this.rock, x + 0.06, z) - wallDistance(this.rock, x - 0.06, z);
    const dz = wallDistance(this.rock, x, z + 0.06) - wallDistance(this.rock, x, z - 0.06);
    const slide = (radius - gap) / max(0.001, hypot(dx, dz));
    p.x += slide * dx;
    p.z += slide * dz;
  }
}
