// Two bones and a hinge: the one place that decides where a knee or an elbow goes. Miners' arms and
// legs, a leg in the jaw and a hunter's stretching legs all start from `hinge`.
import { DynamicDrawUsage, Matrix4, Quaternion, Vector3 } from 'three';

const axis = new Vector3(), side = new Vector3(), front = new Vector3(), up = new Vector3();
const joint = new Vector3(), end = new Vector3();
const basis = new Matrix4();

/** How far along the straight line from hip to ankle the knee sits, and how far out from it. */
export function hinge(upper, lower, span) {
  const along = (upper * upper - lower * lower + span * span) / (2 * span);
  return { along, out: Math.sqrt(Math.max(0, upper * upper - along * along)) };
}

// A bone hangs down its own -Y and its hinge turns about its own X, so a pad on the point of the
// joint stays there however the limb turns.
function bone(rotation, along) {
  up.copy(along).negate();
  front.crossVectors(side, up);
  return rotation.setFromRotationMatrix(basis.makeBasis(side, up, front));
}

/**
 * Turn two bones so that the end of the second is `goal` away from the root of the first, with the
 * joint out toward `pole`. Fills in both rotations, in the space `goal` is given in, and returns
 * the span it managed. `least` keeps the limb from folding flat. `knee` is 1 for a joint that opens
 * to the back, as a knee does, and -1 for an elbow.
 */
export function solve(goal, pole, upper, lower, first, second, { least = 0.13, knee = 1 } = {}) {
  const span = Math.min(upper + lower - 0.0005, Math.max(least, goal.length()));
  axis.copy(goal).normalize();
  joint.copy(pole).addScaledVector(axis, -pole.dot(axis));
  // Straight down the pole, any side will do as long as it is the same one next time.
  if (joint.lengthSq() < 1e-8) joint.set(0, 0, -knee).addScaledVector(axis, axis.z * knee);
  joint.normalize();
  side.crossVectors(axis, joint).multiplyScalar(knee);
  const { along, out } = hinge(upper, lower, span);
  joint.multiplyScalar(out).addScaledVector(axis, along);
  end.copy(axis).multiplyScalar(span).sub(joint).normalize();
  bone(first, joint.normalize());
  bone(second, end);
  return span;
}

// ---- Skin over a joint ----

const LEVELS = 32;
// A rotation and a translation for each level of a fold.
const turns = new Float64Array((LEVELS + 1) * 12), last = new Quaternion();
const origin = new Vector3();
const folds = new WeakMap();

/** Divide the turn and the shift equally across the fold. Points start relative to the pivot. */
function shareOut({ x, y, z, w }, pivot, offset) {
  const size = Math.hypot(x, y, z), k = size ? (w < 0 ? -1 : 1) / size : 0, step = 2 * Math.atan2(size, Math.abs(w)) / LEVELS;
  x *= k;
  y *= k;
  z *= k;
  for (let i = 0, o = 0; i <= LEVELS; i++, o += 12) {
    const c = Math.cos(i * step), s = Math.sin(i * step), t = 1 - c;
    turns[o] = t * x * x + c;
    turns[o + 1] = t * x * y + s * z;
    turns[o + 2] = t * x * z - s * y;
    turns[o + 3] = t * x * y - s * z;
    turns[o + 4] = t * y * y + c;
    turns[o + 5] = t * y * z + s * x;
    turns[o + 6] = t * x * z + s * y;
    turns[o + 7] = t * y * z - s * x;
    turns[o + 8] = t * z * z + c;
    const follow = i / LEVELS;
    turns[o + 9] = pivot.x + offset.x * follow;
    turns[o + 10] = pivot.y + offset.y * follow;
    turns[o + 11] = pivot.z + offset.z * follow;
  }
}

/**
 * Parts are loose triangles, so each point of a fold is stored about six times. List every point that
 * moves once, relative to the pivot, and where its copies go. Every miner's boot has the same list.
 */
function distinct(source, pivot) {
  if (folds.has(source)) return folds.get(source);
  const { userData: { flex: { first, share } }, attributes: { position: { array: position }, normal: { array: normal } } } = source;
  const seen = new Map(), points = [], shares = [], sources = [], copies = [], places = [];
  let start, end;
  for (let v = 0; v < share.length; v++) {
    if (!share[v]) continue;
    const i = (first + v) * 3;
    const point = [position[i] - pivot.x, position[i + 1] - pivot.y, position[i + 2] - pivot.z, normal[i], normal[i + 1], normal[i + 2]];
    const key = `${point},${share[v]}`;
    start ??= i;
    end = i + 3;
    if (!seen.has(key)) {
      seen.set(key, i);
      sources.push(i);
      points.push(...point);
      shares.push(share[v]);
      continue;
    }
    copies.push(seen.get(key));
    places.push(i);
  }
  const fold = {
    start, count: end - start, share: Uint8Array.from(shares), points: Float64Array.from(points),
    sources: Uint32Array.from(sources), copies: Uint32Array.from(copies), places: Uint32Array.from(places),
  };
  folds.set(source, fold);
  return fold;
}

/**
 * The rubber across a joint. It belongs to one part and is held at the far end by the next, so each
 * ring takes its share of the bend. `flex` comes with the model: which points, and how much each
 * of them follows the neighbour. The points really move, so shadows, outlines and grips agree.
 */
export class Bellows {
  constructor(mesh, pivot = origin) {
    const source = mesh.geometry;
    if (!source.userData.flex) throw new Error('This part has nothing that bends');
    const geometry = mesh.geometry = source.clone();
    Object.assign(this, { geometry, pivot, bent: new Quaternion(), shift: new Vector3() }, distinct(source, pivot));
    geometry.attributes.position.setUsage(DynamicDrawUsage);
    geometry.attributes.normal.setUsage(DynamicDrawUsage);
    // A bend can push a ring out past the straight limb.
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += 0.06;
  }

  /** Follow the neighbour as this part sees it. At the waist the two frames can also slide. */
  bend(rotation, offset = origin) {
    if (Math.abs(this.bent.dot(last.copy(rotation).normalize())) > 0.9999995 && this.shift.distanceToSquared(offset) < 1e-8) return;
    this.bent.copy(last);
    this.shift.copy(offset);
    shareOut(last, this.pivot, offset);
    const { share, points, sources, copies, places, geometry: { attributes: { position, normal } } } = this;
    // Write straight to the first occurrence. The other corners can copy it from the mesh.
    const p = position.array, n = normal.array;
    for (let v = 0, i = 0; v < share.length; v++, i += 6) {
      const m = share[v] * 12, o = sources[v];
      const x = points[i], y = points[i + 1], z = points[i + 2], a = points[i + 3], b = points[i + 4], c = points[i + 5];
      const xx = turns[m], xy = turns[m + 1], xz = turns[m + 2], yx = turns[m + 3], yy = turns[m + 4], yz = turns[m + 5], zx = turns[m + 6], zy = turns[m + 7], zz = turns[m + 8];
      p[o] = xx * x + yx * y + zx * z + turns[m + 9];
      p[o + 1] = xy * x + yy * y + zy * z + turns[m + 10];
      p[o + 2] = xz * x + yz * y + zz * z + turns[m + 11];
      n[o] = xx * a + yx * b + zx * c;
      n[o + 1] = xy * a + yy * b + zy * c;
      n[o + 2] = xz * a + yz * b + zz * c;
    }
    for (let v = 0; v < copies.length; v++) {
      const i = copies[v], o = places[v];
      p[o] = p[i];
      p[o + 1] = p[i + 1];
      p[o + 2] = p[i + 2];
      n[o] = n[i];
      n[o + 1] = n[i + 1];
      n[o + 2] = n[i + 2];
    }
    for (const attribute of [position, normal]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(this.start, this.count);
      attribute.needsUpdate = true;
    }
  }

  dispose() { this.geometry.dispose(); }
}

/** How far a point follows the neighbour, in steps of `LEVELS`: all the way at `held`, not at all at `free`. */
export const shareOf = (at, [axis, held, free]) => Math.round(LEVELS * Math.min(1, Math.max(0, (at.getComponent(axis) - free) / (held - free))));
export const fixedShare = (ride) => Math.round(LEVELS * ride);
