// Blender libraries use a named origin for each model. Flatten the meshes
// once: the mine, imitations, outlines and hand tools all use the same data.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KINDS, STATION } from '../core.js';
import { bodyForm, readAnatomy } from './anatomy.js';
import { fixedShare, shareOf } from './limb.js';
import { fitVisor } from './siphon.js';

const libraries = ['props', 'mine', 'crew', 'level', 'mimic'];
let models;
export let anatomy;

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
    return { name, scene: gltf.scene };
  }));
  const loaded = new Map();
  let tissue;
  for (const { name, scene } of scenes) {
    scene.updateMatrixWorld();
    if (name === 'mimic') {
      tissue = readAnatomy(scene);
      continue;
    }
    for (const root of scene.children) {
      const key = root.userData.asset;
      if (!key || loaded.has(key)) throw new Error(`Invalid or duplicate model origin: ${root.name}`);
      const prop = name === 'props' ? KINDS.find(kind => kind.name === key) : null;
      loaded.set(key, collect(root, prop, null, name === 'crew'));
      if (key === 'glove') {
        for (const pose of ['Cup', 'Grip']) loaded.set(`glove.${pose}`, collect(root, null, pose));
      }
    }
  }
  tissue.visor = fitVisor(tissue.mantle, loaded.get('head'));
  models = loaded;
  anatomy = tissue;
}

// Each leg and the vein climbing out of it use the same frame as the prop.
// The solver uses a knee offset so the whole joint rides its moving plate.
function sockets(sites, name) {
  return [...sites.entries()].map(([site, { hip, tendon, knee, toe, vein, girth }]) => {
    if (!hip || !tendon || !knee || !toe || !vein || !(girth > 0)) {
      throw new Error(`${name}: incomplete leg ${site}`);
    }
    return { site, joint: hip.toArray(), tendon: tendon.toArray(), vein: vein.toArray(),
      bend: knee.sub(hip).toArray(), toe: [toe.x, toe.z], girth };
  });
}

// A circle splits one branch. Its local +Z in Blender becomes +Y in glTF
// and points at the positive half. The leaves are plate pivots.
function breakaway(branches, name) {
  if (branches.size > 5) throw new Error(`${name}: the mantle holds up to three plates`);
  function read(path) {
    const control = branches.get(path);
    if (!control) throw new Error(`${name}: missing branch ${path}`);
    branches.delete(path);
    const { local, shift, turn, pads, carry } = control;
    const point = new THREE.Vector3().setFromMatrixPosition(local);
    if (shift || turn) {
      if (path === 'A' || shift?.length !== 3 || turn?.length !== 3 || ![...shift, ...turn].every(Number.isFinite)) {
        throw new Error(`${name}: invalid pivot ${path}`);
      }
      const valid = p => p.radius > 0 && Number.isFinite(p.radius) && p.point.every(Number.isFinite);
      if (!pads.length || !pads.every(valid)) {
        throw new Error(`${name}: invalid holdfasts at ${path}`);
      }
      const band = carry?.scale.x;
      if (!(band > 0) || !Number.isFinite(band)) throw new Error(`${name}: invalid walking pose at ${path}`);
      const stride = carry.position.toArray();
      const tilt = new THREE.Euler().setFromQuaternion(carry.quaternion);
      return { pivot: point.toArray(), shift, turn, pads, stride, tilt, band };
    }
    const normal = new THREE.Vector3(0, 1, 0).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(local));
    const plane = [...normal.toArray(), -normal.dot(point)];
    return { plane, below: read(path + '-'), above: read(path + '+') };
  }
  const split = read('A');
  if (branches.size) throw new Error(`${name}: disconnected branches`);
  return split;
}

function collect(root, prop, pose, crew) {
  const inverse = root.matrixWorld.clone().invert();
  const sites = new Map(), branches = new Map(), pieces = [];
  const fittings = {};
  let count = 0, hinged = false;
  function visit(node, hinge, bends, trim = false) {
    const { anchor, site, girth, branch, shift, turn, mount } = node.userData;
    const local = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    // A mount carries a whole placement, including the scale of a
    // miniature on a bench or the dimensions of a printed face.
    if (mount) {
      const mounts = fittings.mounts ??= {};
      if (Object.hasOwn(mounts, mount)) throw new Error(`${root.name}: duplicate mount ${mount}`);
      const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
      local.decompose(position, rotation, scale);
      mounts[mount] = { position, rotation, scale };
    }
    for (const name of ['handle', 'dock', 'tip']) {
      if (node.userData[name]) fittings[name] = new THREE.Vector3().setFromMatrixPosition(local);
    }
    if (node.userData.crank) {
      if (hinge?.[0] !== 5) throw new Error(`${node.name}: crank needs a turning parent`);
      const pin = new THREE.Vector3().setFromMatrixPosition(local);
      const pivot = new THREE.Vector3(hinge[1], hinge[2], pin.z);
      (fittings.cranks ??= []).push({ pin, pivot, sweep: hinge[3] });
    }
    if (branch) {
      if (branches.has(branch)) throw new Error(`${node.name}: duplicate branch ${branch}`);
      const pads = node.children.filter(c => c.userData.holdfast).map(c => {
        const matrix = new THREE.Matrix4().multiplyMatrices(inverse, c.matrixWorld);
        const point = new THREE.Vector3().setFromMatrixPosition(matrix);
        return { point: point.toArray(), radius: matrix.getMaxScaleOnAxis() };
      });
      const carry = node.children.find(c => c.userData.carry);
      branches.set(branch, { local, shift, turn, pads, carry });
    }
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
    trim ||= Boolean(node.userData.trim);
    // Rubber over a joint gives `flex`: an axis, where the next part holds it and where it is free.
    // A pad on the point of the joint gives `ride`, the share of the bend that it takes.
    bends = node.userData.flex ?? node.userData.ride ?? bends;
    if (node.isMesh) {
      const { geometry, material } = node;
      const key = pose && node.morphTargetDictionary?.[pose];
      if (pose && key == null) throw new Error(`${node.name} needs the ${pose} shape key`);
      pieces.push({ geometry, material, local, hinge, key, bends, trim });
      count += geometry.index?.count ?? geometry.attributes.position.count;
      if (hinge) hinged = true;
    }
    for (const child of node.children) visit(child, hinge, bends, trim);
  }
  visit(root, null);
  if (!count) throw new Error(`${root.name} has no mesh`);
  // What bends goes last, in one run, so that a moving joint sends only that much to the card.
  pieces.sort((a, b) => (a.bends !== undefined) - (b.bends !== undefined));
  const share = [];

  const g = new THREE.BufferGeometry();
  function attribute(name, size) {
    const attr = new THREE.BufferAttribute(new Float32Array(count * size), size);
    g.setAttribute(name, attr);
    return attr;
  }
  const position = attribute('position', 3), normal = attribute('normal', 3);
  const color = attribute('color', 3), mat = attribute('mat', 4);
  const hinges = hinged ? attribute('hinge', 4) : null;
  const point = new THREE.Vector3(), delta = new THREE.Vector3(), transform = new THREE.Matrix3();
  // Grips and visor fits use a triangle list. Also keep the Blender
  // indices for the suit that bends through the jaw, so a shared point
  // only has to move once. Preserve splits at every paint or normal seam.
  const corners = crew ? new Uint32Array(count) : null;
  const sources = [];
  const cloth = [];
  let next = 0;
  for (const { geometry, material, local, hinge, key, bends, trim } of pieces) {
    const { attributes, index } = geometry;
    const { metalness, roughness, color: base, userData } = material;
    const length = index?.count ?? attributes.position.count;
    if (prop && trim) {
      fittings.trim ??= new Uint8Array(count / 3);
      fittings.trim.fill(1, next / 3, (next + length) / 3);
    }
    const packed = crew ? new Int32Array(attributes.position.count).fill(-1) : null;
    const flipped = local.determinant() < 0;
    transform.getNormalMatrix(local);
    if (userData.suit) cloth.push({ start: next, length, shade: userData.suit });
    for (let i = 0; i < length; i++) {
      const vertex = flipped ? i + 2 - 2 * (i % 3) : i;
      const source = index ? index.getX(vertex) : vertex;
      if (crew) {
        if (packed[source] < 0) {
          packed[source] = sources.length;
          sources.push(next);
        }
        corners[next] = packed[source];
      }
      point.fromBufferAttribute(attributes.position, source);
      if (pose) point.add(delta.fromBufferAttribute(geometry.morphAttributes.position[key], source));
      point.applyMatrix4(local);
      position.setXYZ(next, point.x, point.y, point.z);
      if (bends !== undefined) share.push(typeof bends === 'number' ? fixedShare(bends) : shareOf(point, bends));
      point.fromBufferAttribute(attributes.normal, source);
      if (pose) point.add(delta.fromBufferAttribute(geometry.morphAttributes.normal[key], source));
      point.applyNormalMatrix(transform);
      normal.setXYZ(next, point.x, point.y, point.z);
      color.setXYZ(next, base.r, base.g, base.b);
      mat.setXYZW(next, metalness, roughness, userData.glow ?? 0, userData.tint ?? 0);
      if (hinge) hinges.setXYZW(next, ...hinge);
      next++;
    }
  }
  if (crew) g.userData.packed = { corners, sources: Uint32Array.from(sources) };
  if (share.length) g.userData.flex = { first: count - share.length, share: Uint8Array.from(share) };
  g.userData.cloth = cloth;
  Object.assign(g.userData, fittings);
  g.userData.limbs = sockets(sites, root.name);
  if (prop) {
    g.userData.form = bodyForm(root, prop);
    g.userData.split = breakaway(branches, root.name);
    g.userData.wake = root.userData.wake;
    g.userData.shelves = root.children.filter(c => c.userData.shelf).map(c => c.position.y).sort((a, b) => a - b);
  }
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

export function stationGeometry({ what, sector }) {
  return model(what === STATION.machine ? `machine.${sector}` : what === STATION.receptacle ? 'cell cradle' : `station.${what}`);
}
