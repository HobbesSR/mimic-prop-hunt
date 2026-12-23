// Low-resolution surface normals in the frame of the moving skin.
// Paint can meet a shoulder anywhere on the panel, even on a face the
// artist never cut. Splat the actual posed folds including their dents.
import * as THREE from 'three';
import { RING } from './anatomy.js';
import { anatomy } from './models.js';

const SIZE = 32, SCALE = 13, CENTRE = (SIZE - 1) / 2;
const AREA = SIZE * SIZE;
const sums = new Float32Array(SIZE ** 3 * 4);

function sample(i, weight, x, y, z) {
  sums[i] += x * weight;
  sums[i + 1] += y * weight;
  sums[i + 2] += z * weight;
  sums[i + 3] += weight;
}

// A point shares its normal between the eight nearest cell centres.
// Pack the tint into its length. Crossing folds darken where they turn
// away from each other. Leave one empty texel to clamp at the boundary.
function coat(positions, normals, colors, first, end) {
  for (let i = first; i < end; i++) {
    const offset = 3 * i;
    // Retracted legs have all their vertices parked at the origin.
    if (!positions[offset] && !positions[offset + 1] && !positions[offset + 2]) continue;
    const x = CENTRE + positions[offset] * SCALE;
    const y = CENTRE + positions[offset + 1] * SCALE;
    const z = CENTRE + positions[offset + 2] * SCALE;
    if (x < 1 || x >= SIZE - 2 || y < 1 || y >= SIZE - 2 || z < 1 || z >= SIZE - 2) continue;
    const col = Math.floor(x), baseRow = Math.floor(y), slice = Math.floor(z);
    const dx = x - col, dy = y - baseRow, dz = z - slice;
    const index = col + baseRow * SIZE + slice * AREA;
    const tint = Math.min(1, 0.16 + colors[offset] * 1.68 + colors[offset + 1] * 2.6);
    const nx = normals[offset] * tint, ny = normals[offset + 1] * tint, nz = normals[offset + 2] * tint;
    for (let layer = 0; layer < 2; layer++) {
      const depth = layer ? dz : 1 - dz;
      for (let row = 0; row < 2; row++) {
        const cell = 4 * (index + row * SIZE + layer * AREA);
        const weight = depth * (row ? dy : 1 - dy);
        sample(cell, weight * (1 - dx), nx, ny, nz);
        sample(cell + 4, weight * dx, nx, ny, nz);
      }
    }
  }
}

export class ContactFilm {
  constructor(mesh) {
    this.mesh = mesh;
    this.texture = new THREE.Data3DTexture(new Uint8Array(sums.length), SIZE, SIZE, SIZE);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.inverse = new THREE.Matrix4();
    this.version = -1;
  }

  dispose() {
    this.texture.dispose();
  }

  bind(material) {
    material.uniforms.tFilm = { value: this.texture };
    material.uniforms.uFilmFrame = { value: this.inverse };
    material.uniforms.uFilmScale = { value: SCALE / SIZE };
    // All plates on a hunter, including an incoming shell, read one pose.
    // Defer until a plate draws so it sees the final contacts and recoil.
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
    for (let i = 0; i < data.length; i += 4) {
      const scale = 127 / (sums[i + 3] + 0.45);
      data[i] = 128 + sums[i] * scale;
      data[i + 1] = 128 + sums[i + 1] * scale;
      data[i + 2] = 128 + sums[i + 2] * scale;
      data[i + 3] = sums[i + 3] * scale * 2;
    }
    this.texture.needsUpdate = true;
  }
}
