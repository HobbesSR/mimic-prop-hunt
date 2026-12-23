// The Blender meshes are continuous sleeves. The solver walks along each
// ring, so restore the artist's point order after glTF has packed the meshes.
import * as THREE from 'three';
import { KINDS, STRAINS } from '../core.js';
import { readCoxae } from './coxae.js';
import { CUFF } from './sockets.js';

// Vertex groups in the Blender mantle. Hands, arms and visor contacts
// all follow these loops as the animal changes shape.
export const RING = Object.freeze({ cheek: 32, palm: 39, arms: 43, seal: 54 });

// The same opening sets the size of the mantle and the victim's sightline.
export function bodyForm(root, size = root.userData) {
  const { seam, wide, high, lobes, fringe } = root.userData;
  const { hx, hz, h } = size;
  const form = { seam, wide, high, lobes, fringe, hx, hz, h };
  if (!Number.isInteger(lobes) || !Object.values(form).every(n => Number.isFinite(n) && n > 0)) {
    throw new Error(`${root.name}: invalid body dimensions`);
  }
  return form;
}

function sleeve(root, rings, sides, keys) {
  const { asset, girth } = root.userData;
  const [mesh] = root.children;
  const count = rings * sides;
  if (root.children.length !== 1 || !mesh?.isMesh || root.userData.rings !== rings || root.userData.sides !== sides) {
    throw new Error(`${asset}: expected one ${rings} by ${sides} skin`);
  }
  const { index, attributes, morphAttributes } = mesh.geometry;
  const { _cell: cell, _glow: glow, position, color } = attributes;
  if (!cell || !glow || !color || cell.count !== count || index?.count !== (rings - 1) * sides * 6) {
    throw new Error(`${asset}: preserve the quad loops, pigment and point attributes`);
  }

  const pigment = new Float32Array(count * 3), surface = new Float32Array(count * 4);
  const pattern = new Float32Array(count * 3);
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    const id = cell.getX(i);
    if (!Number.isInteger(id) || id < 0 || id >= count || seen.has(id)) {
      throw new Error(`${asset}: invalid cell ${id}`);
    }
    seen.add(id);
    pigment.set([color.getX(i), color.getY(i), color.getZ(i)], id * 3);
    const row = Math.floor(id / sides);
    // The large light organs painted on sinew.svg sit at the visor.
    // Spend more of the sheet on the folds inside the feeding rim.
    const seal = 310 / 512;
    let along = row / (rings - 1);
    if (asset === 'mantle') {
      along = row <= RING.seal ? seal * row / RING.seal
        : seal + (1 - seal) * (row - RING.seal) / (rings - 1 - RING.seal);
    }
    surface.set([0.12, 0.23, glow.getX(i), along], id * 4);
    // A unit direction crosses the seam continuously. Wide sleeves
    // carry three repeats of the vascular pattern around each ring.
    const angle = (id % sides) * (sides === 72 ? 6 : 2) * Math.PI / sides;
    const inside = asset === 'mantle' ? THREE.MathUtils.smoothstep(row, RING.arms, RING.seal - 3) : 0;
    pattern.set([Math.cos(angle), Math.sin(angle), inside], id * 3);
  }

  const point = new THREE.Vector3();
  const linear = new THREE.Matrix3().setFromMatrix4(mesh.matrix);
  function points(attribute, delta) {
    const data = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      point.fromBufferAttribute(attribute, i);
      if (delta) point.applyMatrix3(linear);
      else point.applyMatrix4(mesh.matrix);
      point.toArray(data, cell.getX(i) * 3);
    }
    return data;
  }

  const rest = points(position, false), shapes = {};
  const indices = Uint16Array.from(index.array, i => cell.getX(i));
  for (const name of keys) {
    const slot = mesh.morphTargetDictionary?.[name];
    if (slot === undefined) throw new Error(`${asset}: missing shape key ${name}`);
    shapes[name] = points(morphAttributes.position[slot], true);
  }
  return { rings, sides, girth, indices, rest, pigment, surface, pattern, shapes };
}

// In the source the leg runs one metre along local +z in game coordinates.
// Keep its shaping along the axis as an offset in rings for the bent pose.
function profile(skin, key) {
  const { rest, girth, rings, sides } = skin;
  if (!(girth > 0)) throw new Error('A swept skin needs a reference girth');
  const xyz = key ? skin.shapes[key].slice() : new Float32Array(rest.length);
  const height = new Float32Array(rings);
  for (let i = 0; i < xyz.length; i += 3) {
    const row = Math.floor(i / (sides * 3));
    xyz[i] = (xyz[i] + rest[i]) / girth;
    xyz[i + 1] = (xyz[i + 1] + rest[i + 1]) / girth;
    xyz[i + 2] = (xyz[i + 2] + rest[i + 2]) * (rings - 1) - row;
    height[row] = Math.max(height[row], Math.abs(xyz[i + 1]));
  }
  return { rings, sides, xyz, height };
}

export function readAnatomy(scene) {
  const roots = new Map(scene.children.map(root => [root.userData.asset, root]));
  if (roots.size !== scene.children.length) throw new Error('Duplicate anatomy origin');
  function read(name, rings, sides, keys = []) {
    const root = roots.get(name);
    if (!root) throw new Error(`Missing anatomy: ${name}`);
    return sleeve(root, rings, sides, keys);
  }
  const crests = STRAINS.map(name => {
    const key = 'crest.' + name;
    const crest = read(key, 19, 72, ['Inhale', 'Surge', 'Drift', 'Flutter']);
    crest.form = bodyForm(roots.get(key));
    return crest;
  });
  const names = KINDS.map(kind => kind.name);
  const mantle = read('mantle', 74, 72, ['Flare', 'Evert', 'Distend', 'Gorge', 'Bolus', ...names]);
  // All backs end on the same cheek. Leave the rolling lip and the
  // passage beyond it to the feeding shapes.
  const end = RING.cheek * mantle.sides * 3;
  mantle.profiles = names.map(name => {
    const delta = mantle.shapes[name].subarray(0, end);
    return delta.map((value, i) => mantle.rest[i] + value);
  });
  // Twist around each ring's centre depth while keeping the sculpted relief.
  mantle.depth = new Float32Array(mantle.rings);
  mantle.radius = new Float32Array(mantle.rings * mantle.sides);
  for (let i = 0; i < mantle.radius.length; i++) {
    mantle.depth[Math.floor(i / mantle.sides)] += mantle.rest[i * 3 + 2] / mantle.sides;
    mantle.radius[i] = Math.hypot(mantle.rest[i * 3], mantle.rest[i * 3 + 1]);
  }
  const arm = read('arm', 25, CUFF, [...names, 'Plant', 'Curl']);
  const legs = names.map(name => profile(arm, name));
  // These two poses are additive with every shell, in the units of profile().
  function flex(key) {
    return arm.shapes[key].map((delta, i) => i % 3 === 2 ? delta * (arm.rings - 1) : delta / arm.girth);
  }
  function swept(name, rings) {
    const skin = read(name, rings, 6);
    return { ...skin, ...profile(skin) };
  }
  return {
    coxae: readCoxae(roots.get('coxae'), crests, mantle, arm, RING.cheek),
    crests, mantle, arm, legs, hatchling: profile(arm),
    plant: flex('Plant'), curl: flex('Curl'),
    grasp: read('grasp', 49, 16, ['Seal', 'Haul']),
    tendon: swept('tendon', 9), feeler: swept('feeler', 12),
    fibre: swept('fibre', 8), filament: swept('filament', 8),
  };
}
