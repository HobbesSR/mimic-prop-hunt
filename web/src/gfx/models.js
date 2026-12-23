// Blender libraries use a named origin for each model. Flatten the meshes
// once: the mine, imitations, outlines and hand tools all use the same data.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KINDS } from '../core.js';

const libraries = ['props', 'mine', 'crew', 'level'];
let models;

async function download(name) {
  const response = await fetch('assets/' + name);
  if (!response.ok) throw new Error(`Could not load ${name} (HTTP ${response.status})`);
  return response.arrayBuffer();
}

export async function loadModels(read = download) {
  const loader = new GLTFLoader();
  const scenes = await Promise.all(libraries.map(async name => {
    const bytes = await read(name + '.glb');
    const gltf = await loader.parseAsync(bytes, '');
    return gltf.scene;
  }));
  const loaded = new Map();
  for (const scene of scenes) {
    scene.updateMatrixWorld();
    for (const root of scene.children) {
      const key = root.userData.asset;
      if (!key || loaded.has(key)) throw new Error(`Invalid or duplicate model origin: ${root.name}`);
      loaded.set(key, collect(root));
    }
  }
  models = loaded;
}

// Each leg is controlled by four points in the same frame as the prop.
// The solver uses a knee offset so the whole joint rides its moving plate.
function sockets(sites, name) {
  return [...sites.entries()].map(([site, { hip, tendon, knee, toe, girth }]) => {
    if (!hip || !tendon || !knee || !toe || !(girth > 0)) {
      throw new Error(`${name}: incomplete leg ${site}`);
    }
    return { site, joint: hip.toArray(), tendon: tendon.toArray(),
      bend: knee.sub(hip).toArray(), toe: [toe.x, toe.z], girth };
  });
}

function collect(root) {
  const inverse = root.matrixWorld.clone().invert();
  const sites = new Map(), pieces = [];
  let count = 0, hinged = false;
  function visit(node, hinge) {
    const { anchor, site, girth } = node.userData;
    const local = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    if (anchor) {
      if (!sites.has(site)) sites.set(site, {});
      const limb = sites.get(site);
      if (limb[anchor]) throw new Error(`${node.name}: duplicate ${anchor}`);
      limb[anchor] = new THREE.Vector3().setFromMatrixPosition(local);
      if (anchor === 'hip') limb.girth = girth;
    }
    // Blender exports a separate primitive for every material slot.
    // The parent carries the hinge for all of them.
    hinge = node.userData.hinge ?? hinge;
    if (node.isMesh) {
      const { geometry, material } = node;
      pieces.push({ geometry, material, local, hinge });
      count += geometry.index?.count ?? geometry.attributes.position.count;
      if (hinge) hinged = true;
    }
    for (const child of node.children) visit(child, hinge);
  }
  visit(root, null);
  if (!count) throw new Error(`${root.name} has no mesh`);

  const g = new THREE.BufferGeometry();
  function attribute(name, size) {
    const attr = new THREE.BufferAttribute(new Float32Array(count * size), size);
    g.setAttribute(name, attr);
    return attr;
  }
  const position = attribute('position', 3), normal = attribute('normal', 3);
  const color = attribute('color', 3), mat = attribute('mat', 4);
  const hinges = hinged ? attribute('hinge', 4) : null;
  const point = new THREE.Vector3(), transform = new THREE.Matrix3();
  const cloth = [];
  let next = 0;
  for (const { geometry, material, local, hinge } of pieces) {
    const { attributes, index } = geometry;
    const { metalness, roughness, color: base, userData } = material;
    const length = index?.count ?? attributes.position.count;
    const flipped = local.determinant() < 0;
    transform.getNormalMatrix(local);
    if (userData.suit) cloth.push({ start: next, length, shade: userData.suit });
    for (let i = 0; i < length; i++) {
      const vertex = flipped ? i + 2 - 2 * (i % 3) : i;
      const source = index ? index.getX(vertex) : vertex;
      point.fromBufferAttribute(attributes.position, source).applyMatrix4(local);
      position.setXYZ(next, point.x, point.y, point.z);
      point.fromBufferAttribute(attributes.normal, source).applyNormalMatrix(transform);
      normal.setXYZ(next, point.x, point.y, point.z);
      color.setXYZ(next, base.r, base.g, base.b);
      mat.setXYZW(next, metalness, roughness, userData.glow ?? 0, userData.tint ?? 0);
      if (hinge) hinges.setXYZW(next, ...hinge);
      next++;
    }
  }
  g.userData.cloth = cloth;
  g.userData.limbs = sockets(sites, root.name);
  g.computeBoundingSphere();
  return g;
}

export function model(key) {
  const geometry = models.get(key);
  if (!geometry) throw new Error(`Missing model: ${key}`);
  return geometry;
}

export function propGeometry() {
  return KINDS.map(({ name }) => model(name));
}

export const SUITS = [
  { name: 'Okafor', color: [0.78, 0.36, 0.08] }, { name: 'Vance', color: [0.12, 0.42, 0.66] },
  { name: 'Ruiz', color: [0.52, 0.58, 0.14] }, { name: 'Lindqvist', color: [0.62, 0.62, 0.60] },
  { name: 'Tanaka', color: [0.55, 0.12, 0.16] }, { name: 'Abara', color: [0.36, 0.22, 0.52] },
  { name: 'Moss', color: [0.12, 0.46, 0.38] }, { name: 'Petrov', color: [0.68, 0.52, 0.18] },
];
export const HIVE = ['Skitter', 'Lurch', 'Hush', 'Gullet'];
