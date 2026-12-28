// Exchange material across the moving boundary in the frame of the
// animal. The skin lends the plate its normals. Paint from the plate
// bleeds back into the shoulder. Include the last dents and recoil.
import * as THREE from 'three';
import { RING } from './anatomy.js';
import { anatomy } from './models.js';
import { TINTS } from './shaders.js';

const SIZE = 32, SCALE = 13, COLOUR = 20, DYE = 6.4;
const sums = new Float32Array(SIZE ** 3 * 4);

// Zero density and a neutral encoded normal in the empty cells.
const empty = new Uint8Array(sums.length).fill(128);
for (let i = 3; i < empty.length; i += 4) empty[i] = 0;

function sample(i, weight, x, y, z) {
  sums[i] += x * weight;
  sums[i + 1] += y * weight;
  sums[i + 2] += z * weight;
  sums[i + 3] += weight;
}

// Share each point between the eight nearest cell centres. Leave one
// empty texel around the box so clamping the texture gives zero.
function scatter(size, x, y, z, a, b, c, amount) {
  if (x < 1 || x >= size - 2 || y < 1 || y >= size - 2 || z < 1 || z >= size - 2) return;
  const col = Math.floor(x), baseRow = Math.floor(y), slice = Math.floor(z);
  const dx = x - col, dy = y - baseRow, dz = z - slice;
  const area = size * size;
  const index = col + baseRow * size + slice * area;
  for (let layer = 0; layer < 2; layer++) {
    const depth = amount * (layer ? dz : 1 - dz);
    for (let row = 0; row < 2; row++) {
      const cell = 4 * (index + row * size + layer * area);
      const weight = depth * (row ? dy : 1 - dy);
      sample(cell, weight * (1 - dx), a, b, c);
      sample(cell + 4, weight * dx, a, b, c);
    }
  }
}

// Pack the tint into the length of the normal. Crossing folds darken
// where they turn away from each other.
function coat(positions, normals, colors, first, end) {
  const centre = (SIZE - 1) / 2;
  for (let i = first; i < end; i++) {
    const offset = 3 * i;
    if (!positions[offset] && !positions[offset + 1] && !positions[offset + 2]) continue;
    const tint = Math.min(1, 0.16 + colors[offset] * 1.68 + colors[offset + 1] * 2.6);
    scatter(SIZE, centre + positions[offset] * SCALE, centre + positions[offset + 1] * SCALE,
      centre + positions[offset + 2] * SCALE, normals[offset] * tint, normals[offset + 1] * tint,
      normals[offset + 2] * tint, 1);
  }
}

const point = new THREE.Vector3(), side = new THREE.Vector3(), edge = new THREE.Vector3();
const frame = new THREE.Matrix4();

// One sample at each triangle's centre. Scale by rest area so adding an
// edge has little effect and a rivet cannot repaint a whole shoulder.
export function dyeWeights({ attributes: { position, hinge }, index }) {
  const weights = new Float32Array(index.count / 3);
  for (let i = 0; i < index.count; i += 3) {
    if (hinge?.getX(index.getX(i)) > 0.5) continue;
    point.fromBufferAttribute(position, index.getX(i));
    side.fromBufferAttribute(position, index.getX(i + 1)).sub(point);
    point.sub(edge.fromBufferAttribute(position, index.getX(i + 2)));
    weights[i / 3] = point.cross(side).length() * 0.5 * DYE ** 2;
  }
  return weights;
}

function stain({ mesh, index, dyes, reach, rest }, inverse) {
  const { position, growth } = mesh.geometry.attributes;
  const [r, g, b] = TINTS[mesh.material.uniforms.uTintIndex.value];
  const c = rest.color.array, mat = rest.mat.array, p = position.array;
  const centre = (COLOUR - 1) / 2;
  frame.multiplyMatrices(inverse, mesh.matrixWorld);
  for (let i = 0; i < dyes.length; i++) {
    const first = index.getX(3 * i);
    const weight = dyes[i] * reach * reach * growth.getX(first);
    if (weight <= 0) continue;
    const j = 3 * first, k = 3 * index.getX(3 * i + 1), l = 3 * index.getX(3 * i + 2);
    point.set((p[j] + p[k] + p[l]) / 3, (p[j + 1] + p[k + 1] + p[l + 1]) / 3,
      (p[j + 2] + p[k + 2] + p[l + 2]) / 3).applyMatrix4(frame);
    const tint = mat[4 * first + 3];
    scatter(COLOUR, centre + point.x * DYE, centre + point.y * DYE, centre + point.z * DYE,
      c[j] * (1 + (r - 1) * tint), c[j + 1] * (1 + (g - 1) * tint),
      c[j + 2] * (1 + (b - 1) * tint), weight);
  }
}

function volume(size) {
  const field = new THREE.Data3DTexture(new Uint8Array(size ** 3 * 4), size, size, size);
  field.minFilter = field.magFilter = THREE.LinearFilter;
  return field;
}

export class ContactFilm {
  constructor(mesh, parts) {
    this.mesh = mesh;
    this.parts = parts;
    this.texture = volume(SIZE);
    this.dye = volume(COLOUR);
    this.inverse = new THREE.Matrix4();
    this.version = -1;
    const { uniforms } = mesh.material;
    uniforms.uFilmFrame = { value: this.inverse };
    uniforms.tColour = { value: this.dye };
    uniforms.uDyeScale = { value: DYE / COLOUR };
    mesh.material.onBeforeRender = () => {
      if (uniforms.uTransfer.value > 0) this.update();
    };
  }

  dispose() {
    this.texture.dispose();
    this.dye.dispose();
  }

  bind(material) {
    material.uniforms.tFilm = { value: this.texture };
    const skin = this.mesh.material.uniforms;
    material.uniforms.uFilmFrame = skin.uFilmFrame;
    material.uniforms.uDyeScale = skin.uDyeScale;
    material.uniforms.tColour = skin.tColour;
    material.uniforms.uTransfer = skin.uTransfer;
    material.uniforms.uFilmScale = { value: SCALE / SIZE };
    // Defer until either side draws. All plates on a hunter, including
    // an incoming shell, read one pose.
    material.onBeforeRender = () => {
      if (material.uniforms.uExposure.value) this.update();
    };
  }

  update() {
    const { geometry } = this.mesh;
    const { position, normal, color } = geometry.attributes;
    if (this.version === position.version) return;
    this.version = position.version;
    this.inverse.copy(this.mesh.matrixWorld).invert();
    const { feet } = geometry.userData;
    const first = anatomy.crests[0].rest.length / 3;
    const throat = first + anatomy.mantle.sides * RING.arms;
    const stride = feet.rows * feet.sides;
    sums.fill(0);
    coat(position.array, normal.array, color.array, first, throat);
    for (let j = 0; j < feet.count; j++) {
      const start = feet.start + j * stride;
      coat(position.array, normal.array, color.array, start, start + 9 * feet.sides);
    }
    const data = this.texture.image.data;
    data.set(empty);
    for (let i = 0; i < data.length; i += 4) {
      if (!sums[i + 3]) continue;
      const scale = 127 / (sums[i + 3] + 0.45);
      data[i] = 128 + sums[i] * scale;
      data[i + 1] = 128 + sums[i + 1] * scale;
      data[i + 2] = 128 + sums[i + 2] * scale;
      data[i + 3] = sums[i + 3] * scale * 2;
    }
    this.texture.needsUpdate = true;

    const paint = this.dye.image.data;
    sums.fill(0, 0, paint.length);
    for (const part of this.parts) stain(part, this.inverse);
    paint.fill(0);
    for (let i = 0; i < paint.length; i += 4) {
      if (!sums[i + 3]) continue;
      const scale = 255 / (sums[i + 3] + 0.35);
      paint[i] = Math.min(255, sums[i] * scale);
      paint[i + 1] = Math.min(255, sums[i + 1] * scale);
      paint[i + 2] = Math.min(255, sums[i + 2] * scale);
      paint[i + 3] = sums[i + 3] * scale;
    }
    this.dye.needsUpdate = true;
  }
}
