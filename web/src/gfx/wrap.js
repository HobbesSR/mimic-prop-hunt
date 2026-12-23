// Each squeeze inks a short spiral onto one rigid part of the suit. Keep
// these marks in the part's frame until the band peels away. A hand that
// comes up to spray then carries the same patch of skin with it.
import { Matrix4, Raycaster, Vector3 } from 'three';
import { clamp, wrap } from '../session.js';

const lead = 14, last = lead + 10;
const step = 0.25;
const cast = new Raycaster();
const inverse = new Matrix4();
const along = new Vector3();
const hits = [];

export class Wrap {
  constructor() {
    this.marks = Array.from({ length: last + 1 }, () => ({
      local: new Vector3(), normal: new Vector3(), point: new Vector3(), out: new Vector3(),
    }));
  }

  imprint(mesh, from, { height, side, arc, pitch }) {
    const { matrixWorld } = mesh;
    inverse.copy(matrixWorld).invert();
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
      cast.ray.origin.set(0, y, 0).addScaledVector(mark.normal, 0.55).applyMatrix4(matrixWorld);
      cast.ray.direction.copy(mark.normal).negate().transformDirection(matrixWorld);
      hits.length = 0;
      cast.intersectObject(mesh, false, hits);
      // A gap in a fitting can expose its lining. Keep the band together
      // there, and let the contact probe report the missing triangle.
      mark.hit = hits.length > 0;
      if (mark.hit) {
        mark.local.copy(hits[0].point).applyMatrix4(inverse);
        mark.normal.lerp(hits[0].face.normal, 0.7).normalize();
      } else {
        mark.local.set(0, y, 0).addScaledVector(mark.normal, 0.08);
      }
    }
    hits.length = 0;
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
    this.start += (entry - this.start) * (1 - Math.exp(-29 * dt));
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
