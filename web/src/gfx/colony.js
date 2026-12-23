// A colony of pressure-fed folds. The outer skin rolls into a dark siphon.
// The mouth, mantle, gills and crawling arms share one indexed mesh.
import * as THREE from 'three';
import { lerp } from '../session.js';
import { RING } from './anatomy.js';
import { anatomy } from './models.js';
import { objectMaterial } from './shaders.js';
import { SITES } from './sockets.js';
import { changeSkin, relaxShoulders, roundKnee, seatLeg, seamNormals } from './coxae.js';
import { Mantle } from './muscle.js';

const TAU = Math.PI * 2;
const { sin, cos } = Math;

// Join the authored sleeves into one draw. Keep the crests at one end and
// the roots at the other so either can retire part-way through a first copy.
const FOLDS = 72;
const FRONDS = 11, ROOTS = 3;
const collar = [1, 0.49, 0.13];

// Blend the pressure of a wall into the first mobile rows of the throat.
function shoulderWeight(index) {
  return 1 - THREE.MathUtils.smoothstep(index / FOLDS, RING.cheek - 10, RING.cheek);
}

function tissue() {
  const colors = [], surface = [], pattern = [], indices = [];
  function add(skin) {
    const start = colors.length / 3;
    colors.push(...skin.pigment);
    surface.push(...skin.surface);
    pattern.push(...skin.pattern);
    for (const index of skin.indices) indices.push(start + index);
  }
  const { crests, mantle, arm, tendon, feeler, fibre, filament } = anatomy;
  add(crests[0]);
  const crestCount = indices.length;
  add(mantle);
  const feet = { start: colors.length / 3, count: SITES, rows: arm.rings, sides: arm.sides };
  for (let i = 0; i < SITES; i++) add(arm);
  for (let i = 0; i < SITES; i++) add(tendon);
  for (let i = 0; i < FRONDS; i++) add(feeler);
  const counts = [indices.length];
  // Up to three outgoing plates and three arriving at the same time.
  for (let i = 0; i < 6; i++) {
    add(fibre);
    for (let j = 1; j < ROOTS; j++) add(filament);
    counts.push(indices.length);
  }
  const g = new THREE.BufferGeometry();
  g.userData.feet = feet;
  g.userData.counts = counts;
  g.userData.crestCount = crestCount;
  g.setIndex(indices);
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('mat', new THREE.Float32BufferAttribute(surface, 4));
  g.setAttribute('pattern', new THREE.Float32BufferAttribute(pattern, 3));
  for (const name of ['position', 'normal']) {
    g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(colors.length), 3).setUsage(THREE.DynamicDrawUsage));
  }
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.2);
  return g;
}

const folds = Array.from({ length: FOLDS }, (_, i) => {
  const a = i * TAU / FOLDS;
  return { edge: 0.052 * sin(a * 18), crease: 0.1 * cos(a * 5 + 2.3), rib: 0, lobe: 0 };
});

// The grid is continuous in both directions. Neighbours along and across
// a fold give a smooth normal without accumulating the faces of every triangle.
export function foldNormals(vertices, normals, start, count, sides = FOLDS, edges = null) {
  const rowSize = sides * 3;
  const last = start + (count - 1) * rowSize;
  for (let row = start; row <= last; row += rowSize) {
    for (let i = row, j = 0; i < row + rowSize; i += 3, j += 2) {
      const left = edges ? row + edges[j] : (i === row ? i + rowSize - 3 : i - 3);
      const right = edges ? row + edges[j + 1] : (i === row + rowSize - 3 ? row : i + 3);
      const back = row === start ? i : i - rowSize;
      const front = row === last ? i : i + rowSize;
      const ax = vertices[right] - vertices[left], bx = vertices[front] - vertices[back];
      const ay = vertices[right + 1] - vertices[left + 1], by = vertices[front + 1] - vertices[back + 1];
      const az = vertices[right + 2] - vertices[left + 2], bz = vertices[front + 2] - vertices[back + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
      const inv = 1 / Math.sqrt(x * x + y * y + z * z + 1e-18);
      normals[i] = x * inv;
      normals[i + 1] = y * inv;
      normals[i + 2] = z * inv;
    }
  }
}

// A cardinal spline keeps a continuous tangent through knee and ankle.
function segment(point, a, b, c, d, t) {
  const mix = t * t * (3 - 2 * t);
  const shoulder = 0.42 * t * (1 - t) * (1 - t);
  const heel = 0.42 * t * t * (1 - t);
  point.copy(b).multiplyScalar(1 - mix + heel).addScaledVector(c, mix + shoulder)
    .addScaledVector(a, -shoulder).addScaledVector(d, -heel);
}

export class Colony {
  constructor() {
    this.mesh = new THREE.Mesh(tissue(), objectMaterial({ twoSided: true, living: true }));
    this.mesh.layers.enable(1);
    const { rings, sides } = anatomy.arm;
    this.path = Array.from({ length: rings }, () => new THREE.Vector3());
    this.growing = { rings, sides, height: new Float32Array(rings), xyz: new Float32Array(rings * sides * 3) };
    this.flexed = { rings, sides, xyz: new Float32Array(rings * sides * 3) };
    this.tangent = new THREE.Vector3();
    this.width = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.heel = new THREE.Vector3();
    this.floor = new THREE.Vector3();
    this.inverse = new THREE.Matrix4();
    this.mantle = new Mantle();
    this.seated = 0;
  }

  // The feeding arms emerge between the folds. Read the deformed rim,
  // including the roll, pulse and tilt of this particular frame.
  rim(row, side, point) {
    const start = anatomy.crests[0].rest.length / 3;
    return point.fromBufferAttribute(this.vertices, start + row * FOLDS + side)
      .applyMatrix4(this.mesh.matrixWorld);
  }

  refreshMantleNormals() {
    foldNormals(this.vertices.array, this.normals.array, anatomy.crests[0].rest.length, anatomy.mantle.rings);
    if (this.seated) seamNormals(this.vertices, this.normals, anatomy.coxae);
  }

  dry() {
    this.strike = null;
    this.mesh.material.uniforms.uImpact.value.w = -1;
  }

  // Choose a fold only once. Keep the same patch through the roll,
  // the recoil and the turn, even when another part comes closer.
  #impact(time, from, extension) {
    const { mesh, vertices } = this;
    if (from) this.strike = { from: new THREE.Vector3(from.x, from.crouch ? 0.92 : 1.34, from.z) };
    const hit = this.strike;
    if (!hit) return;
    const first = anatomy.crests[0].rest.length / 3;
    const point = this.heel;
    if (!hit.direction) {
      // A hunter stripped of its disguise can still be folded to a point.
      if (extension < 0.45) return;
      const source = mesh.worldToLocal(hit.from);
      let best = Infinity;
      for (let i = first; i < first + FOLDS * RING.seal; i++) {
        if (this.seated && anatomy.coxae.openings[i - first]) continue;
        const d = point.fromBufferAttribute(vertices, i).distanceToSquared(source);
        if (d < best) {
          hit.index = i;
          best = d;
        }
      }
      hit.direction = source.negate().normalize();
      hit.time = time;
      hit.patch = new THREE.Vector3();
    }
    hit.age = time - hit.time;
    hit.extension = extension;
    if (hit.age > 0.82) this.dry();
  }

  // Let the lip peel off the helmet before bending it. Otherwise the
  // last few attached rows fold over as the pressure front passes.
  recoil() {
    const hit = this.strike;
    if (!hit?.direction) return false;
    const { mesh, vertices, heel: point } = this;
    const { age, extension } = hit;
    const first = anatomy.crests[0].rest.length / 3;
    const patch = hit.patch.fromBufferAttribute(vertices, hit.index);
    // A sharp dent spreads down the wet muscle, then rebounds more softly.
    const end = mesh.geometry.userData.feet.start;
    for (let i = first; i < end; i++) {
      const d = point.fromBufferAttribute(vertices, i).distanceTo(patch);
      const phase = (age - d * 0.19) / 0.42;
      if (phase <= 0 || phase >= 1) continue;
      const pulse = sin(phase * Math.PI) * sin(phase * TAU) * (1 - phase);
      point.addScaledVector(hit.direction, 0.16 * pulse * extension / (1 + d * d * 4.6));
      vertices.setXYZ(i, point.x, point.y, point.z);
    }
    return true;
  }

  // A glove or a wall can still move the fold. Read its final position
  // after the grip solver, and throw drops only on first contact.
  splash() {
    const hit = this.strike;
    if (!hit?.direction) return;
    const point = this.mesh.localToWorld(this.heel.fromBufferAttribute(this.vertices, hit.index));
    const mark = this.mesh.material.uniforms.uImpact.value;
    mark.set(point.x, point.y, point.z, hit.age);
    if (hit.splashed) return;
    hit.splashed = true;
    return point;
  }

  // Flatten the skin against a rim after the miner pushes back. Leave
  // the emerging sleeves room to round the edge at their full thickness.
  press(space) {
    const { vertices, heel, mesh, inverse } = this;
    const first = anatomy.crests[0].rest.length / 3;
    const end = mesh.geometry.userData.feet.start;
    for (let i = first; i < end; i++) {
      heel.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
      const row = Math.floor((i - first) / FOLDS);
      const roots = 1 - THREE.MathUtils.smoothstep(Math.abs(row - RING.arms), 2, 8);
      space.clear(heel, 0.061 + 0.013 * roots, 0.28);
      heel.applyMatrix4(inverse);
      vertices.setXYZ(i, heel.x, heel.y, heel.z);
    }
  }

  // A single muscle pattern feeds every socket. Blend it in step with the
  // changing anatomy, including when an interrupted copy unwinds.
  #arm({ source, target, form }) {
    const from = source.native ? anatomy.hatchling : anatomy.legs[source.kind];
    if (!target || !form.legBlend) return from;
    const to = anatomy.legs[target.kind];
    if (form.legBlend === 1) return to;
    const { xyz, height } = this.growing;
    for (let i = 0; i < xyz.length; i++) xyz[i] = lerp(from.xyz[i], to.xyz[i], form.legBlend);
    for (let i = 0; i < height.length; i++) height[i] = lerp(from.height[i], to.height[i], form.legBlend);
    return this.growing;
  }

  // Transport the cross-section over the knee. Projecting each row separately
  // would flip the skin whenever the shank passes through vertical.
  #sweep({ rings, sides, xyz }, scale, jointed = false, leg = null) {
    const { path, tangent, width, normal } = this;
    const start = this.next;
    let index = 0;
    for (let row = 0; row < rings; row++) {
      const p = path[row];
      const prev = Math.max(0, row - 1), next = Math.min(rings - 1, row + 1);
      tangent.subVectors(path[next], path[prev]);
      const spacing = tangent.length() / (next - prev);
      tangent.normalize();
      if (jointed && row) width.addScaledVector(tangent, -width.dot(tangent)).normalize();
      else width.set(tangent.z, 0, -tangent.x).normalize();
      // Spread the turn into the planted sole along the lower leg.
      if (leg && row > 8) {
        normal.crossVectors(tangent, width);
        const twist = Math.atan2(normal.dot(leg.sole), width.dot(leg.sole));
        width.applyAxisAngle(tangent, twist / Math.max(1, 16 - row));
      }
      normal.crossVectors(tangent, width);
      for (let side = 0; side < sides; side++) {
        const x = scale * xyz[index++], y = scale * xyz[index++], z = spacing * xyz[index++];
        this.vertices.setXYZ(this.next++,
          p.x + x * width.x + y * normal.x + z * tangent.x,
          p.y + x * width.y + y * normal.y + z * tangent.y,
          p.z + x * width.z + y * normal.z + z * tangent.z);
      }
    }
    // Spread the shoulder over the metal before computing the normals.
    if (leg) {
      const point = this.heel;
      for (let row = 0; row < collar.length; row++) {
        for (let side = 0; side < sides; side++) {
          const i = start + row * sides + side;
          point.fromBufferAttribute(this.vertices, i).lerp(leg.cuff[side], collar[row]);
          this.vertices.setXYZ(i, point.x, point.y, point.z);
        }
      }
      if (this.seated) seatLeg(this.vertices, anatomy.coxae, this.strain, leg, this.seated);
      // Flatten the underside against the floor as the two lobes splay.
      const { x, y, z } = this.floor;
      for (let i = start + 10 * sides; i < this.next; i++) {
        const ground = y + this.vertices.getZ(i) * z - this.vertices.getX(i) * x;
        this.vertices.setY(i, Math.max(ground, this.vertices.getY(i)));
      }
    }
    if (!leg) foldNormals(this.vertices.array, this.normals.array, start * 3, rings, sides);
  }

  #legs(limbs, arm, floor, slopeX, slopeZ, compression) {
    const { path, flexed } = this;
    const { coxae, tendon: sinew, plant, curl } = anatomy;
    const start = this.next;
    const { rings, sides } = arm;
    this.floor.set(slopeX, floor, slopeZ);
    for (const leg of limbs) {
      if (!leg.active) {
        this.#skip(arm.rings * arm.sides);
        continue;
      }
      const { joint, bend, heel, toe, width } = leg;
      const grip = leg.load + leg.impact * 0.28;
      for (let i = 0; i < arm.xyz.length; i++) {
        flexed.xyz[i] = arm.xyz[i] + plant[i] * grip + curl[i] * leg.curl;
      }
      for (let row = 0; row < arm.rings; row++) {
        const p = path[row];
        if (row <= 7) segment(p, joint, joint, bend, heel, row / 7);
        else if (row <= 15) segment(p, joint, bend, heel, toe, (row - 7) / 8);
        else {
          const u = (row - 15) / (arm.rings - 16);
          p.lerpVectors(heel, toe, u);
          p.y -= 0.15 * grip * width * sin(Math.PI * u);
        }
        if (row < 12) p.y = Math.max(p.y, floor + p.z * slopeZ - p.x * slopeX + width * arm.height[row]);
      }
      this.#sweep(flexed, width, true, leg);
    }

    if (this.seated) relaxShoulders(this.vertices.array, coxae, this.strain, this.seated);
    for (const leg of limbs) {
      if (!leg.active) continue;
      const first = start + leg.site * rings * sides;
      if (this.seated) roundKnee(this.vertices.array, first, this.seated);
      if (compression.count) {
        // Give the wall the knee, the floor the sole. Move the bend
        // down towards the ankle as the foot swings clear of the floor.
        const swing = THREE.MathUtils.smoothstep(leg.ground.y, 0.026, 0.135);
        const mobility = index => {
          const row = Math.floor(index / sides);
          return 1 - this.planted * THREE.MathUtils.smoothstep(row, 7 + 4 * swing, 15 + 6 * swing);
        };
        compression.fit(this.mesh, { first, last: first + rings * sides, band: 0.06, mobility });
      }
      foldNormals(this.vertices.array, this.normals.array, first * 3, rings, sides);
    }

    // A second, thinner strand pulls the cuticle back up the shell.
    for (const leg of limbs) {
      if (!leg.active || this.seated === 1) {
        this.#skip(sinew.rings * sinew.sides);
        continue;
      }
      const { joint, tendon, bend, width } = leg;
      for (let row = 0; row < sinew.rings; row++) {
        const u = row / (sinew.rings - 1);
        const p = path[row].lerpVectors(tendon, joint, u * u);
        p.lerp(bend, u * (0.92 - 0.32 * u));
        p.y = Math.max(p.y, floor + p.z * slopeZ - p.x * slopeX + width * sinew.height[row]);
      }
      this.#sweep(sinew, width * (1 - this.seated), true);
    }
  }

  #skip(count) {
    this.vertices.array.fill(0, this.next * 3, (this.next + count) * 3);
    this.next += count;
  }

  // The same fluted membrane grows outwards, into three spires or down
  // around the crawler. Pull it back from the feeding rim during a strike.
  #crest(t, strain, size, ahead, across, bite) {
    const part = anatomy.crests[strain];
    if (part !== this.crest) {
      const { color, mat } = this.mesh.geometry.attributes;
      color.array.set(part.pigment);
      mat.array.set(part.surface);
      color.needsUpdate = mat.needsUpdate = true;
      this.crest = part;
    }
    const { rest, rings, sides, shapes } = part;
    const { Inhale, Surge, Drift, Flutter } = shapes;
    const breath = sin(t * 3.6), swell = cos(t * 3.4), trail = sin(t * 3.4), curl = sin(t * 0.8);
    const vertices = this.vertices.array;
    let i = 0;
    for (let row = 0; row < rings; row++) {
      const bend = (row / (rings - 1)) ** 2;
      const dx = across * 0.045 * bend, dz = (ahead * 0.055 + bite * 0.17) * bend;
      for (let side = 0; side < sides; side++) {
        for (let axis = 0; axis < 3; axis++, i++) {
          vertices[i] = rest[i] + breath * Inhale[i] + swell * Surge[i] + trail * Drift[i] + curl * Flutter[i];
        }
        vertices[i - 3] = (vertices[i - 3] - dx) * size;
        vertices[i - 2] *= size;
        // Draw the front of a deep hood back into the animal. Bell's
        // last folds otherwise swing through the open passage.
        const z = vertices[i - 1] - dz;
        vertices[i - 1] = (z - 0.58 * bite * Math.max(0, z)) * size;
      }
    }
    foldNormals(vertices, this.normals.array, 0, rings, sides);
  }

  update(t, { molt, joints, limbs, lift, arch, space, fold, extension, swallow, ahead, across, lean, bite, sense, tilt, sprayed, exposure, sprayer }) {
    const { form, source, target, crest } = molt;
    const { strain } = source;
    const { hz, seam, wide, high, lobes, fringe, phase = 0, brace = 0 } = form;
    const { mantle, feeler, fibre, filament } = anatomy;
    const g = this.mesh.geometry;
    this.mesh.position.y = seam;
    if (space.active) {
      this.mesh.updateWorldMatrix(true, false);
      this.inverse.copy(this.mesh.matrixWorld).invert();
    }
    this.vertices = g.attributes.position;
    this.normals = g.attributes.normal;
    if (crest > 0) this.#crest(t, strain, crest, ahead, across, bite);
    const mantleStart = anatomy.crests[0].rest.length;
    this.next = mantleStart / 3;
    const breath = 0.04 * sin(t * 3.6) + bite * 0.18;
    const depth = hz + 0.105;
    // Blending the two rhythms avoids a phase jump late in a match.
    const pulse = lerp(sin(t * 3.6), sin(t * 13.6), bite);
    const spread = 0.7 + breath + 0.06 * pulse;
    const corkscrew = 0.24 * sin(t * 1.8) + 0.28 * sin(t * 8) * bite + 1.45 * (1 - extension);

    // The whole rim inverts on a strike. Three large folds underneath fine
    // ribs keep its silhouette asymmetrical as it rolls.
    for (let i = 0; i < FOLDS; i++) {
      const a = i * TAU / FOLDS;
      folds[i].rib = folds[i].edge + 0.028 * cos(a * 9 + t * 2);
      // Blend two whole waves. A fractional frequency would tear at the join.
      let wave = sin(a * lobes + t * 0.8);
      if (form.blend) wave += (sin(a * form.nextLobes + t * 0.8) - wave) * form.blend;
      folds[i].lobe = 0.15 * wave + folds[i].crease;
    }
    const seat = source.native ? 1 - THREE.MathUtils.smoothstep(phase, 0.10, 0.32) : 0;
    if (seat !== this.seated) changeSkin(g, anatomy.coxae, this.seated, seat);
    this.strain = strain;
    this.seated = seat;
    const from = source.native ? mantle.rest : mantle.profiles[source.kind];
    const body = seat ? anatomy.coxae.poses[strain].back : null;
    const to = target ? mantle.profiles[target.kind] : from;
    const change = form.blend ?? 0;
    const { Flare, Distend, Bolus } = mantle.shapes;
    let vertex = 0;
    for (let row = 0; row < mantle.rings; row++) {
      const z = mantle.depth[row];
      // The back has more loops per metre than the cheek. Travel
      // along the animal at a steady pace as the pressure passes.
      const tail = Math.min(row / RING.cheek, 1);
      const course = row < RING.cheek ? 8 * tail : row - RING.cheek + 8;
      const lip = THREE.MathUtils.clamp((course - 7) / 16, 0, 1);
      const throat = THREE.MathUtils.clamp((row - RING.arms + 6) / 5, 0, 1);
      const inside = THREE.MathUtils.smoothstep(row, RING.arms, RING.seal + 1);
      const wave = lerp(sin(t * 4.6 - course * 0.41), sin(t * 6.9 - course * 0.41), bite);
      const flare = 0.13 + bite * 0.73 + 0.13 * wave;
      const surge = 0.43 + 0.42 * sin(t * 3.6 + tail * 7.62) + 0.25 * bite + 0.41 * brace;
      const size = 1 + breath - throat * (1 - spread) + inside * 0.12 * wave;
      const reach = z * depth + Math.max(z, 0) * bite * 0.058;
      // The cheeks can writhe. Back at the plate roots too much
      // twist would slide a bulge all the way across a shoulder.
      const turn = corkscrew * lip + brace * (0.16 + 0.56 * lip) * sin(z * 2.2 + phase * TAU);
      const ct = cos(turn), st = sin(turn);
      const dx = sense * reach + 0.032 * sin(t * 2.1 + z * 2.3);
      const dy = tilt * reach + 0.026 * cos(t * 3.5 + z * 3) + arch * THREE.MathUtils.smoothstep(course, 2, 18);
      const relief = (1 - 0.84 * inside) * (0.17 + 0.83 * THREE.MathUtils.smoothstep(course, 4.8, 12));
      const back = row < RING.cheek;
      const base = back ? from : mantle.rest;
      const key = back ? Distend : Flare;
      const amount = back ? surge : flare;
      const mass = swallow ? swallow.pressure(row) : 0;
      for (let side = 0; side < FOLDS; side++) {
        const { rib, lobe } = folds[side];
        const radius = mantle.radius[vertex / 3];
        let u = base[vertex] + key[vertex] * amount;
        let v = base[vertex + 1] + key[vertex + 1] * amount;
        let w = base[vertex + 2] + key[vertex + 2] * amount;
        if (back && change) {
          u += (to[vertex] - base[vertex]) * change;
          v += (to[vertex + 1] - base[vertex + 1]) * change;
          w += (to[vertex + 2] - base[vertex + 2]) * change;
        }
        if (back && body) {
          const held = seat * (1 - change);
          u += (body[vertex] - base[vertex]) * held;
          v += (body[vertex + 1] - base[vertex + 1]) * held;
          w += (body[vertex + 2] - base[vertex + 2]) * held;
        }
        if (mass) {
          u += Bolus[vertex] * mass;
          v += Bolus[vertex + 1] * mass;
          w += Bolus[vertex + 2] * mass;
        }
        vertex += 3;
        const r = size * (1 + (lobe * (0.6 + lip * 0.8) + rib) * relief);
        const x = (u * ct - v * st) * wide * r, y = (v * ct + u * st) * high * r;
        this.vertices.setXYZ(this.next++,
          (x + dx) * extension, (y + dy) * extension,
          (reach + (w - z) * depth + (rib + 0.55 * lobe) * radius * 0.47 * relief - tilt * y - sense * x) * extension);
      }
    }

    this.mantle.stretch(this.vertices.array, mantleStart, FOLDS, joints, limbs, seam, fold);
    this.#impact(t, sprayer, extension);
    const slopeX = Math.tan(lean.z);
    const slopeZ = Math.tan(lean.x) / cos(lean.z);
    const floor = -seam - lift / (cos(lean.x) * cos(lean.z));
    this.planted = 1 - THREE.MathUtils.smoothstep(fold, 0.36, 0.61);
    this.#legs(limbs, this.#arm(molt), floor, slopeX, slopeZ, space.compression);

    const cilia = this.next;
    // Cilia stream forwards to test the air, then flare away from the cords.
    for (let i = 0; i < FRONDS; i++) {
      const base = i * TAU / FRONDS + 0.17 * sin(i * 7.3);
      const length = fringe * (0.19 + 0.1 * cos(i * 2.61) + 0.07 * sin(t * 2.6 + i));
      for (let row = 0; row < feeler.rings; row++) {
        const u = row / (feeler.rings - 1);
        const f = u * (1.12 + 0.31 * bite);
        const angle = base + (0.72 + 1.6 * (1 - extension)) * u + 0.26 * sin(u * 3 - t * 2 + i);
        const reach = depth * 0.72 + (0.29 + 0.07 * bite) * sin(u * 1.98) + 0.06 * sin(i * 4 + t * 2.7) * u;
        const x = cos(angle) * (wide * 0.68 + length * f);
        const y = sin(angle) * (high * 0.71 + length * f) + arch * 0.92;
        const dx = (x + sense * reach) * extension, dz = (reach - tilt * y - sense * x) * extension;
        const ground = floor + dz * slopeZ - dx * slopeX;
        this.path[row].set(dx, Math.max(ground + feeler.height[row] * extension, (y + tilt * reach - 0.06 * u) * extension), dz);
        if (space.active && space.reaching) {
          const p = this.path[row].applyMatrix4(this.mesh.matrixWorld);
          space.clear(p, 2 * feeler.height[row] + 0.017, 0.28);
          p.applyMatrix4(this.inverse);
        }
      }
      this.#sweep(feeler, extension);
    }

    const fibres = this.next;
    for (const { joint, reach } of joints) {
      const { x, y, z } = joint.position;
      for (let i = 0; i < ROOTS; i++) {
        const a = i * TAU / ROOTS;
        for (let row = 0; row < fibre.rings; row++) {
          const u = row / (fibre.rings - 1);
          const r = (0.17 - u * 0.09 + 0.025 * sin(t * 4 - u * 6 + i)) * reach;
          this.path[row].set(x * u + r * cos(a + u), (y - seam) * u,
            z * u + r * sin(a + u) - hz * 0.42 * (1 - u));
        }
        this.#sweep(i === 0 ? fibre : filament, reach * extension);
      }
    }

    const { compression, reaching } = space;
    const first = crest > 0 ? 0 : mantleStart / 3;
    const feet = g.userData.feet.start;
    compression.fit(this.mesh, { first, last: reaching ? mantleStart / 3 : feet, band: 0.19 });
    if (reaching) compression.fit(this.mesh, {
      first: mantleStart / 3, last: mantleStart / 3 + RING.cheek * FOLDS, band: 0.19, mobility: shoulderWeight,
    });
    const { rows, sides, count } = g.userData.feet;
    compression.fit(this.mesh, { first: feet + count * rows * sides, last: cilia, band: 0.06 });
    compression.fit(this.mesh, { first: reaching ? fibres : cilia, last: this.next, band: 0.17 });
    this.refreshMantleNormals();
    const start = crest > 0 ? 0 : g.userData.crestCount;
    g.setDrawRange(start, g.userData.counts[joints.length] - start);
    this.vertices.needsUpdate = this.normals.needsUpdate = true;
    this.mesh.visible = fold < 1;
    const skin = this.mesh.material.uniforms;
    skin.uMolt.value = phase;
    if (sprayed) skin.uTint.value.setRGB(0.08, 1, 0.62);
    else skin.uTint.value.setScalar(1);
    skin.uSear.value = exposure;
    const coating = this.strike ? THREE.MathUtils.smoothstep(this.strike.age ?? 0, 0.03, 0.35) : 1;
    skin.uFlash.value = sprayed ? (0.28 + 0.07 * sin(t * 10)) * coating : 0;
    skin.uGlow.value = sprayed ? 0.13 : 0.68 + 0.17 * pulse + bite * 0.51;
  }
}
