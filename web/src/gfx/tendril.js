// One draw for all the seizing arms. The point order, pad, radial musculature,
// vein colours and two contraction keys come from the same Blender sleeve.
import * as THREE from 'three';
import { wrap } from '../session.js';
import { anatomy } from './models.js';
import { foldNormals } from './colony.js';
import { objectMaterial } from './shaders.js';
import { perpendicular, transport } from './spine.js';

// The first 16 points trace actual edges around four by four quads of
// the mantle. Even the point order is important here, since the two skins
// meet at these vertices when the lip flares.
const rim = [
  [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [-1, 2], [-2, 2], [-2, 1],
  [-2, 0], [-2, -1], [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [2, -1],
];

function sleeves(seams) {
  const count = seams.length;
  const { indices, pigment, surface, pattern, rings, sides } = anatomy.grasp;
  const g = new THREE.BufferGeometry();
  const points = count * rings * sides;
  for (const name of ['position', 'normal']) {
    g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(points * 3), 3).setUsage(THREE.DynamicDrawUsage));
  }
  const color = new Float32Array(points * 3), mat = new Float32Array(points * 4);
  const markings = new Float32Array(points * 3);
  const index = new Uint16Array(count * indices.length);
  for (let i = 0; i < count; i++) {
    color.set(pigment, i * pigment.length);
    mat.set(surface, i * surface.length);
    markings.set(pattern, i * pattern.length);
    for (const [side, cell] of seams[i].entries()) {
      const id = rings * sides * i + side;
      const { mantle } = anatomy;
      color.set(mantle.pigment.subarray(cell * 3, cell * 3 + 3), id * 3);
      mat[id * 4 + 2] = mantle.surface[cell * 4 + 2];
    }
    for (let j = 0; j < indices.length; j++) index[indices.length * i + j] = rings * sides * i + indices[j];
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('mat', new THREE.BufferAttribute(mat, 4));
  g.setAttribute('pattern', new THREE.BufferAttribute(markings, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

export class TendrilSkin {
  constructor(colony, throat, holds) {
    this.colony = colony;
    const skin = colony.mesh.material;
    const n = anatomy.mantle.sides;
    this.seams = holds.map(({ pore }) => rim.map(([x, y]) => (throat + y) * n + (pore + x + n) % n));
    const material = objectMaterial({ twoSided: true, living: true });
    // Light and spray follow the host. The player's sight cut through the
    // shell must leave the gripping arms visible on the far side.
    for (const name of ['uGlow', 'uTint', 'uFlash', 'uSear']) material.uniforms[name] = skin.uniforms[name];
    this.mesh = new THREE.Mesh(sleeves(this.seams), material);
    this.mesh.layers.enable(1);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.frames = Array.from({ length: anatomy.grasp.rings }, () => ({
      tangent: new THREE.Vector3(), normal: new THREE.Vector3(), width: new THREE.Vector3(),
    }));
    this.collar = rim.map(() => new THREE.Vector3());
    this.chord = new THREE.Vector3();
    this.offset = new THREE.Vector3();
  }

  // Work back from the pad so the ventral side lies against the suit.
  align(arm, seam) {
    const { axis, pad, root } = arm;
    const { frames, collar, colony, chord } = this;
    const last = frames.length - 1;
    for (let row = last; row >= 0; row--) {
      const frame = frames[row], next = frames[row + 1];
      const { tangent, normal, width } = frame;
      const before = Math.max(0, row - 1), after = Math.min(last, row + 1);
      tangent.subVectors(axis[after], axis[before]);
      const span = tangent.length();
      frame.spacing = span / (after - before);
      if (span > 1e-7) tangent.divideScalar(span);
      else if (next) tangent.copy(next.tangent);
      else tangent.copy(arm.out);
      if (!next) normal.copy(pad);
      else transport(normal.copy(next.normal), next.tangent, tangent, chord.subVectors(axis[row], axis[row + 1]));
      perpendicular(normal, tangent);
      width.crossVectors(normal, tangent);
    }

    // Wind the root onto its fixed seam. Carry the signed angle between
    // frames so passing through a half turn cannot unwind a whole coil.
    const start = anatomy.crests[0].rest.length / 3;
    for (let i = 0; i < seam.length; i++) {
      collar[i].fromBufferAttribute(colony.vertices, start + seam[i]).applyMatrix4(colony.mesh.matrixWorld).sub(root);
    }
    chord.subVectors(collar[0], collar[8]);
    const turn = Math.atan2(chord.dot(frames[0].normal), chord.dot(frames[0].width));
    arm.twist += wrap(turn - arm.twist);
  }

  pose(index, arm, scale, pulse) {
    const { axis, curl: seal } = arm;
    const { rings, sides, rest, shapes } = anatomy.grasp;
    const { position, normal: normals } = this.mesh.geometry.attributes;
    const first = index * rings * sides;
    const last = rings - 1;
    const seam = this.seams[index];
    this.align(arm, seam);
    const bud = THREE.MathUtils.smoothstep(arm.extension, 0, 0.18);
    for (let row = 0; row < rings; row++) {
      const { tangent, normal, width, spacing } = this.frames[row];
      const p = axis[row];
      const u = row / last;
      const turn = arm.twist * (1 - THREE.MathUtils.smoothstep(u, 0, 0.72));
      const c = Math.cos(turn), s = Math.sin(turn);
      const join = 1 - THREE.MathUtils.smoothstep(row, 0, 6);
      const wave = Math.cos(11 * u + pulse);
      const haul = Math.pow(0.5 + 0.5 * wave, 5);
      let vertex = first + row * sides, i = row * sides * 3;
      for (let side = 0; side < sides; side++, vertex++, i += 3) {
        const x = scale * (rest[i] + seal * shapes.Seal[i] + haul * shapes.Haul[i]);
        const y = scale * (rest[i + 1] + seal * shapes.Seal[i + 1] + haul * shapes.Haul[i + 1]);
        const z = spacing * last * (rest[i + 2] - u + seal * shapes.Seal[i + 2] + haul * shapes.Haul[i + 2]);
        const offset = this.offset.copy(width).multiplyScalar(x * c - y * s);
        offset.addScaledVector(normal, x * s + y * c).addScaledVector(tangent, z);
        if (join) offset.multiplyScalar(1 - join).addScaledVector(this.collar[side], bud * join);
        position.setXYZ(vertex, p.x + offset.x, p.y + offset.y, p.z + offset.z);
      }
    }
    foldNormals(position.array, normals.array, first * 3, rings, sides);
    const start = anatomy.crests[0].rest.length / 3;
    for (let i = 0; i < sides; i++) {
      this.offset.fromBufferAttribute(this.colony.normals, start + seam[i]).transformDirection(this.colony.mesh.matrixWorld);
      normals.setXYZ(first + i, this.offset.x, this.offset.y, this.offset.z);
    }
  }

  finish() {
    const { position, normal } = this.mesh.geometry.attributes;
    position.needsUpdate = normal.needsUpdate = true;
    this.mesh.visible = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
