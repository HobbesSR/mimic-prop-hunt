// Each squeeze inks a short spiral onto one rigid part of the suit. Keep
// these marks in the part's frame until the band peels away. A hand that
// comes up to spray then carries the same patch of skin with it.
import { Matrix4, Ray, Triangle, Vector3 } from 'three';
import { clamp, ease, wrap } from '../session.js';

const lead = 14, last = lead + 10;
const step = 0.25;
const inverse = new Matrix4();
const along = new Vector3();
const ray = new Ray(), face = new Triangle(), found = new Vector3();
const level = [];

/**
 * The triangles of a suit part between two heights, as offsets into its points. Every ray here runs
 * level, so the rest of the limb cannot be in the way. Parts are loose triangles, without an index.
 */
function between(points, low, high) {
  level.length = 0;
  for (let i = 0; i < points.length; i += 9) {
    const a = points[i + 1], b = points[i + 4], c = points[i + 7];
    if ((a >= low || b >= low || c >= low) && (a <= high || b <= high || c <= high)) level.push(i);
  }
}

/** The nearest front face `ray` meets, into `point` and `normal`. */
function meet(points, point, normal) {
  let nearest = Infinity;
  for (const i of level) {
    face.a.fromArray(points, i);
    face.b.fromArray(points, i + 3);
    face.c.fromArray(points, i + 6);
    if (!ray.intersectTriangle(face.a, face.b, face.c, true, found)) continue;
    const far = found.distanceToSquared(ray.origin);
    if (far >= nearest) continue;
    nearest = far;
    point.copy(found);
    face.getNormal(normal);
  }
  return nearest < Infinity;
}

export class Wrap {
  constructor() {
    this.marks = Array.from({ length: last + 1 }, () => ({
      local: new Vector3(), normal: new Vector3(), point: new Vector3(), out: new Vector3(),
    }));
  }

  imprint(mesh, from, { height, side, arc, pitch }) {
    const points = mesh.geometry.attributes.position.array;
    between(points, Math.min(height, height + pitch), Math.max(height, height + pitch));
    inverse.copy(mesh.matrixWorld).invert();
    along.copy(from).applyMatrix4(inverse);
    // The free span approaches at a tangent. Starting on the near face
    // instead would put a hard right angle in the muscle at the first mark.
    this.direction = along.z < 0 ? -side : side;
    this.bearing = Math.atan2(along.x, along.z);
    this.turn = arc - 0.49;
    this.start = lead;
    this.roll = 0;
    const near = this.bearing + 0.79 * this.direction;
    for (let i = 0; i <= last; i++) {
      const u = Math.max(0, (i - lead) / (last - lead));
      const advance = i < lead ? (i - lead) * step : u * this.turn;
      const angle = near + advance * this.direction;
      const mark = this.marks[i];
      const y = height + pitch * u;
      mark.normal.set(Math.sin(angle), 0, Math.cos(angle));
      ray.origin.set(0, y, 0).addScaledVector(mark.normal, 0.55);
      ray.direction.copy(mark.normal).negate();
      // A gap in a fitting can expose its lining. Keep the band together
      // there, and let the contact probe report the missing triangle.
      mark.hit = meet(points, mark.local, mark.out);
      if (mark.hit) {
        mark.normal.lerp(mark.out, 0.7).normalize();
      } else {
        mark.local.set(0, y, 0).addScaledVector(mark.normal, 0.08);
      }
    }
  }

  follow(mesh, from, dt) {
    // A twisting sleeve can roll under the band. Feed in extra wrap
    // around its far side as it turns, keeping the seal on its triangle.
    inverse.copy(mesh.matrixWorld).invert();
    along.copy(from).applyMatrix4(inverse);
    const bearing = Math.atan2(along.x, along.z);
    const delta = this.direction * wrap(bearing - this.bearing);
    this.bearing = bearing;
    this.roll = clamp(this.roll + delta, -lead * step, this.turn + 0.5);
    const entry = lead + (this.roll < 0 ? this.roll / step : Math.min(1, this.roll / this.turn) * (last - lead));
    this.start += (entry - this.start) * ease(29, dt);
    this.length = 0;
    const first = Math.floor(this.start);
    for (let i = first; i <= last; i++) {
      const m = this.marks[i];
      m.point.copy(m.local).applyMatrix4(mesh.matrixWorld);
      m.out.copy(m.normal).transformDirection(mesh.matrixWorld);
      if (i > first) this.length += m.point.distanceTo(this.marks[i - 1].point) * Math.min(1, i - this.start);
    }
  }

  // Roll new tissue onto the next mark. The centre of the sealed edge
  // terminates on the triangle, the thicker rows sit above the surface.
  sample(u, distance, point, normal) {
    const f = this.start + u * (last - this.start);
    const i = Math.min(last - 1, Math.floor(f));
    const a = this.marks[i], b = this.marks[i + 1];
    normal.lerpVectors(a.out, b.out, f - i).normalize();
    point.lerpVectors(a.point, b.point, f - i).addScaledVector(normal, distance);
  }
}
