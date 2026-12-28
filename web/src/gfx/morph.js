// A shell grows out of the same mantle that takes the old one back.
// Each plate grows from a joint. Its far corners trail behind, first in
// motion and then in acquiring the surface of the copied object.
import * as THREE from 'three';
import { JOB } from '../core.js';
import { clamp, lerp } from '../session.js';
import { formOf, shellParts, sculpt } from './shells.js';
import { bindFascia, flexPlate } from './fascia.js';
import { bindSockets, SITES } from './sockets.js';
import { Webbing, webPattern } from './webbing.js';
import { ContactFilm, dyeWeights } from './contact.js';
import { objectMaterial, VEIN_AXIS } from './shaders.js';

function ease(t) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}

// Tuck the newly exposed edge under the lip.
function soften({ position, depthToSeam }, { form, wake }) {
  const { seam } = form;
  const pull = sculpt(position, wake);
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const d = Math.min(depthToSeam.getX(i), depthToSeam.getY(i));
    const { x, y, z } = point.fromBufferAttribute(position, i);
    const lobe = Math.sin(5 * x + 8 * z + 9 * y + 0.9 * Math.sin(11 * x + 6 * y - 4 * z));
    const roll = (1 - ease(d / 1.4)) * Math.cos(point.dot(VEIN_AXIS));
    const soft = (1 - ease(d / 1.08)) * (0.135 + 0.071 * lobe) - 0.081 * roll;
    pull[3 * i] -= x * soft;
    pull[3 * i + 1] += (seam - y) * soft * ease(y / 0.14);
    pull[3 * i + 2] -= z * soft;
  }
  return pull;
}

function measure({ geometry, pivot, shift, turn, stride, tilt, pads }, rig) {
  const height = rig.form.h;
  const rest = geometry.attributes.position;
  const pull = soften(geometry.attributes, rig);
  const distance = new Float32Array(rest.count);
  let far = 0, bottom = height;
  for (let i = 0; i < rest.count; i++) {
    bottom = Math.min(bottom, rest.getY(i));
    distance[i] = Math.hypot(rest.getX(i) - pivot[0], rest.getY(i) - pivot[1], rest.getZ(i) - pivot[2]);
    far = Math.max(far, distance[i]);
  }
  for (let i = 0; i < rest.count; i++) distance[i] /= far;
  // On a cart the wheels arrive first, then the two sides of the hopper.
  const delay = 0.14 * pivot[1] / height + 0.06 * (pivot[0] + 0.5);
  const seat = clamp(0.22 * bottom / height + 0.04 * (pivot[0] + 0.5), 0, 0.24);
  const web = webPattern(geometry);
  const dyes = dyeWeights(geometry);
  // Share the unfurled shape. A plate sliding along a locker needs a
  // clean starting surface on every frame, even when growth is over.
  const opened = rest.array.map((v, i) => v + pull[i]);
  const bounds = new THREE.Box3().setFromArray(opened).union(new THREE.Box3().setFromBufferAttribute(rest));
  return { pivot, shift, turn, stride, tilt, pads, delay, seat, distance, pull, far,
    rest: geometry.attributes, index: geometry.index, panelCount: geometry.userData.panelCount,
    web, dyes, opened, bounds };
}

const patterns = new WeakMap();
function pattern(prop) {
  if (!patterns.has(prop)) {
    const parts = shellParts(prop).map(p => measure(p, prop.userData));
    const copy = bindSockets(prop.userData.limbs, parts);
    bindFascia(copy);
    patterns.set(prop, copy);
  }
  return patterns.get(prop);
}

// A first cut can take a whole frame. Use spare time on the title
// screen when available. An early copy can always cut its own shell.
export function prepareShells(props) {
  let kind = 0;
  function prepare() {
    pattern(props[kind]);
    if (++kind < props.length) requestIdleCallback(prepare);
  }
  globalThis.requestIdleCallback?.(prepare);
}

function bud(part, skin, tissue) {
  const { rest, pivot, far } = part;
  const joint = new THREE.Group();
  const moving = new THREE.BufferGeometry();
  moving.setIndex(part.index);
  for (const [name, attribute] of Object.entries(rest)) {
    const dynamic = name === 'position' || name === 'normal';
    moving.setAttribute(name, dynamic ? attribute.clone() : attribute);
  }
  moving.setAttribute('intact', rest.position);
  const growth = new THREE.BufferAttribute(new Float32Array(rest.position.count).fill(1), 1);
  moving.setAttribute('growth', growth);
  for (const name of ['position', 'normal', 'growth']) moving.attributes[name].setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(moving, skin);
  mesh.layers.enable(1);
  mesh.position.fromArray(pivot).negate();
  // A bounding sphere first sampled on a tiny bud would cull the grown plate.
  moving.boundingSphere = new THREE.Sphere(new THREE.Vector3(...pivot), far + 0.56);
  joint.add(mesh);
  const web = new Webbing(part.web, tissue);
  return { ...part, joint, mesh, web, phase: 1, reach: 1, repaint: 0, exposure: 0 };
}

function unfurl(part, phase, repaint, exposure) {
  if (phase === part.phase && repaint === part.repaint && exposure === part.exposure) {
    if (!part.deformed) return;
    if (phase === 1 && exposure === 1) {
      const { position, normal } = part.mesh.geometry.attributes;
      position.array.set(part.opened);
      if (part.compressed) {
        normal.array.set(part.rest.normal.array);
        normal.needsUpdate = true;
      }
      position.needsUpdate = true;
      return;
    }
  }
  part.deformed = false;
  part.phase = phase;
  part.repaint = repaint;
  part.exposure = exposure;
  part.joint.visible = phase > 0;
  if (!phase) return;
  const { rest, mesh, distance, pivot, shift, pull } = part;
  const { position, normal, growth } = mesh.geometry.attributes;
  const reach = part.reach = ease(phase * 1.28);
  if (phase === 1) {
    if (exposure === 1) position.array.set(part.opened);
    else {
      const p = rest.position.array;
      for (let i = 0; i < p.length; i++) position.array[i] = p[i] + exposure * pull[i];
    }
    normal.array.set(rest.normal.array);
    growth.array.fill(1 - repaint);
  } else {
    // Curl towards the attachment, arching away from the floor. Deform
    // the actual mesh so the body and the shadow pass stay together.
    const twist = Math.sign(shift[0] || shift[2] || 1) * 1.24;
    const p = rest.position.array, n = rest.normal.array;
    for (let i = 0, j = 0; i < distance.length; i++, j += 3) {
      const d = distance[i];
      const spread = ease((phase - d * 0.32) / 0.68);
      const scale = 0.59 * reach + 0.41 * spread;
      const bend = (1 - spread) * d;
      const c = Math.cos(bend * twist), s = Math.sin(bend * twist);
      const x = p[j] + exposure * pull[j] - pivot[0];
      const y = p[j + 1] + exposure * pull[j + 1] - pivot[1];
      const z = p[j + 2] + exposure * pull[j + 2] - pivot[2];
      position.setXYZ(i, pivot[0] + scale * (x * c - z * s),
        pivot[1] + scale * (y + 0.32 * bend), pivot[2] + scale * (z * c + x * s));
      normal.setXYZ(i, n[j] * c - n[j + 2] * s, n[j + 1], n[j + 2] * c + n[j] * s);
      growth.array[i] = clamp((phase - 0.56 * d) / 0.44 - repaint, 0, 1);
    }
  }
  position.needsUpdate = normal.needsUpdate = growth.needsUpdate = true;
}

function blendForm(from, to, phase) {
  const blend = ease((phase - 0.05) / 0.88);
  const legBlend = THREE.MathUtils.smoothstep(phase, 0.16, 0.82);
  const form = { lobes: from.lobes, nextLobes: to.lobes, blend, phase, legBlend };
  for (const key of ['seam', 'wide', 'high', 'fringe', 'hx', 'hz', 'h']) {
    form[key] = lerp(from[key], to[key], blend);
  }
  // Material displaced from both shells gathers in the soft body.
  const pressure = 4 * blend * (1 - blend);
  form.brace = pressure;
  form.wide *= 1 + 0.24 * pressure;
  form.high *= 1 + 0.21 * pressure;
  form.fringe *= 1 + 0.39 * pressure;
  return form;
}

export class Molt {
  constructor(props, cutaway, body, limbs) {
    this.limbs = limbs;
    this.props = props;
    this.tissue = body.material;
    this.cutaway = cutaway;
    this.group = new THREE.Group();
    this.shells = new Map();
    this.joints = [];
    this.film = new ContactFilm(body, this.joints);
    this.reset();
  }

  reset() {
    this.target = null;
    this.shedding = false;
    this.lid = null;
    this.phase = 0;
    this.recoil = 0;
  }

  dispose() {
    this.film.dispose();
    for (const { skin, parts } of this.shells.values()) {
      skin.dispose();
      for (const { mesh, web } of parts) {
        mesh.geometry.dispose();
        web.mesh.geometry.dispose();
      }
    }
  }

  #shell(kind) {
    if (this.shells.has(kind)) return this.shells.get(kind);
    const prop = this.props[kind];
    const skin = objectMaterial({ twoSided: true, hinged: !!prop.attributes.hinge, shell: true });
    skin.uniforms.uCutaway = this.cutaway;
    skin.uniforms.uImpact = this.tissue.uniforms.uImpact;
    this.film.bind(skin);
    const group = new THREE.Group();
    group.visible = false;
    const copy = pattern(prop);
    const parts = copy.parts.map(p => bud(p, skin, this.tissue));
    for (const part of parts) {
      group.add(part.joint, part.web.mesh);
    }
    const pulses = [];
    const shell = { group, parts, skin, pulses, limbs: copy.limbs };
    const roots = [], tendons = [], veins = [], across = [];
    for (const limb of shell.limbs) {
      if (!limb) continue;
      roots.push(new THREE.Vector4(...limb.joint.point, limb.girth));
      const { vein, side, inverseLength } = limb.vessel;
      const root = new THREE.Vector4(...limb.tendon.point, 1);
      const tip = new THREE.Vector4(...vein, 1);
      tendons.push(root);
      veins.push(tip);
      across.push(new THREE.Vector4(...side, inverseLength));
      pulses.push({ leg: this.limbs[limb.site], root, tip });
    }
    skin.uniforms.uSockets = { value: roots.length };
    while (roots.length < SITES) {
      roots.push(new THREE.Vector4());
      tendons.push(new THREE.Vector4());
      veins.push(new THREE.Vector4());
      across.push(new THREE.Vector4());
    }
    skin.uniforms.uRoots = { value: roots };
    skin.uniforms.uTendons = { value: tendons };
    skin.uniforms.uVeins = { value: veins };
    skin.uniforms.uAcross = { value: across };
    skin.uniforms.uExposure = { value: 1 };
    this.shells.set(kind, shell);
    this.group.add(group);
    return shell;
  }

  sample(dt, pose) {
    // Let the skin take up tension before a jet pulls the change backwards.
    if (pose.job === JOB.shed || pose.morph) this.recoil = 0;
    else if (this.target) this.recoil = Math.min(1, this.recoil + dt * 15);
    const unwind = dt * this.recoil * 2.5;
    if (pose.job === JOB.shed) {
      // Walk the same skin back to its own crest. Both endpoints come
      // from this snapshot, even for someone joining halfway through.
      this.shedding = true;
      this.target = pose;
      this.phase = 1 - pose.jobT;
    } else if (pose.morph) {
      this.shedding = false;
      this.target = pose.morph;
      this.phase = pose.jobT;
    } else if (this.shedding) {
      this.phase = Math.min(1, this.phase + unwind);
      if (pose.native || this.phase === 1) this.reset();
    } else if (this.target) {
      // A spray can abort a copy even on its last tick.
      const matched = !pose.native && pose.kind === this.target.kind && pose.tint === this.target.tint && pose.used === this.target.used;
      this.phase = Math.max(0, this.phase - unwind);
      if (!this.phase || matched) this.reset();
    }
    const open = pose.used ? 1 : 0;
    if (this.lid === null || this.source?.native || pose.kind !== this.source.kind || !dt) this.lid = open;
    else this.lid += clamp(open - this.lid, -6 * dt, 6 * dt);
    this.source = this.shedding ? { native: true, strain: pose.strain } : pose;
    this.baseForm = formOf(this.source);
    this.form = this.target ? blendForm(this.baseForm, formOf(this.target), this.phase) : this.baseForm;
    this.crest = this.source.native ? 1 - ease((this.phase - 0.04) / 0.75) : 0;
    return this.form;
  }

  pose(fold, bite, speed, time, compression) {
    this.compression = compression;
    this.joints.length = 0;
    for (const child of this.group.children) child.visible = false;
    const { source, target, phase } = this;
    this.baseShell = source.native ? null : this.#shell(source.kind);
    this.nextShell = target ? this.#shell(target.kind) : null;
    if (target && !source.native && source.kind === target.kind) {
      // A change of paint or contents can share the same physical plates.
      const wave = Math.sin(Math.PI * phase) ** 2;
      this.#wear(phase < 0.5 ? source : target, 1 - 0.32 * wave, fold, bite, speed, time, wave);
    } else {
      if (!source.native) this.#wear(source, 1 - phase, fold, bite, speed, time);
      if (target) this.#wear(target, phase + 0.43 * phase * (1 - phase), fold, bite, speed, time);
    }
    this.tissue.uniforms.uTransfer.value = this.joints.length ? 1 - ease((fold - 0.6) / 0.35) : 0;
    return this.joints;
  }

  #wear(copy, age, fold, bite, speed, time, repaint = 0) {
    if (age <= 0) return;
    const { group, parts, skin, pulses } = this.#shell(copy.kind);
    for (const { leg, root, tip } of pulses) {
      root.w = leg.active ? leg.thrust.y : 1;
      tip.w = leg.active ? leg.echo : 1;
    }
    group.visible = true;
    skin.uniforms.uTintIndex.value = copy.tint ?? 0;
    skin.uniforms.uGlow.value = copy.used ? 0 : ease(age) * (1 - repaint);
    // A walking lid can flex without swinging clear of the separated plates.
    // Once folded the shell must sit exactly like the matching object.
    const open = copy.used ? 1 : 0;
    const lift = copy === this.source ? ease(this.lid) : open;
    const ajar = 0.34 * lift * ease(age) * (1 - bite);
    skin.uniforms.uOpen.value = lerp(ajar, open, ease((fold - 0.38) / 0.62));
    const exposure = 1 - ease((fold - 0.28) / 0.69);
    skin.uniforms.uExposure.value = exposure;
    parts.forEach((part, i) => {
      const { joint, pivot, shift, turn, stride, tilt, delay } = part;
      unfurl(part, clamp((age - delay) / (1 - delay), 0, 1), repaint, exposure);
      if (!joint.visible) {
        part.web.mesh.visible = false;
        return;
      }
      // Seat the floor plates first. A loose lid is the last thing to stop.
      const out = 1 - ease((fold - part.seat) / 0.76);
      const heave = Math.sin(time * 3.6 - i * 0.84) * 0.048;
      const walk = out * (1 - bite);
      const pull = out * (bite * 1.14 + heave + speed * 0.025);
      joint.position.set(
        pivot[0] + stride[0] * walk + shift[0] * pull,
        pivot[1] + stride[1] * walk + shift[1] * pull,
        pivot[2] + stride[2] * walk + shift[2] * pull - out * (0.055 + bite * 0.14),
      );
      joint.position.multiplyScalar(part.reach);
      joint.position.y += this.form.seam * (1 - part.reach);
      joint.rotation.set(
        tilt.x * walk + turn[0] * pull,
        tilt.y * walk + turn[1] * pull,
        tilt.z * walk + turn[2] * pull,
      );
      const bent = flexPlate(part, this.limbs, part.reach * out);
      const bounds = !bent && part.phase === 1 ? part.bounds : undefined;
      part.compressed = this.compression.fit(part.mesh, { weight: part.reach, bounds });
      part.deformed = part.compressed || bent;
      part.web.update(part, this.form, exposure, time);
      if (part.web.mesh.visible) {
        // The lip starts on the already compressed plate.
        this.compression.fit(part.web.mesh, { weight: part.reach, band: 0.053, first: part.web.points.length });
      }
      this.joints.push(part);
    });
  }
}
