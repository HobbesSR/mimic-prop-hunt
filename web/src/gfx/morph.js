// A shell grows out of the same mantle that takes the old one back.
// Each plate has one holdfast. Its far corners trail behind, first in
// motion and then in acquiring the surface of the copied object.
import * as THREE from 'three';
import { clamp, lerp } from '../session.js';
import { formOf, shellParts } from './shells.js';
import { objectMaterial } from './shaders.js';

function ease(t) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}

function bud({ geometry, pivot, shift, turn }, skin, height) {
  const joint = new THREE.Group();
  const moving = geometry.clone();
  const rest = geometry.attributes.position;
  const distance = new Float32Array(rest.count);
  let far = 0, bottom = height;
  for (let i = 0; i < rest.count; i++) {
    bottom = Math.min(bottom, rest.getY(i));
    distance[i] = Math.hypot(rest.getX(i) - pivot[0], rest.getY(i) - pivot[1], rest.getZ(i) - pivot[2]);
    far = Math.max(far, distance[i]);
  }
  for (let i = 0; i < rest.count; i++) distance[i] /= far;
  const growth = new THREE.BufferAttribute(new Float32Array(rest.count).fill(1), 1);
  moving.setAttribute('growth', growth);
  for (const name of ['position', 'normal', 'growth']) moving.attributes[name].setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(moving, skin);
  mesh.layers.enable(1);
  mesh.position.fromArray(pivot).negate();
  // A bounding sphere first sampled on a tiny bud would cull the grown plate.
  moving.computeBoundingSphere();
  moving.boundingSphere.radius += far;
  joint.add(mesh);
  // On a cart the wheels arrive first, then the two sides of the hopper.
  const delay = 0.14 * pivot[1] / height + 0.06 * (pivot[0] + 0.5);
  const seat = clamp(0.22 * bottom / height + 0.04 * (pivot[0] + 0.5), 0, 0.24);
  return { joint, mesh, pivot, shift, turn, delay, seat, distance, rest: geometry.attributes, phase: 1, reach: 1, repaint: 0 };
}

function unfurl(part, phase, repaint) {
  if (phase === part.phase && repaint === part.repaint) return;
  part.phase = phase;
  part.repaint = repaint;
  part.joint.visible = phase > 0;
  if (!phase) return;
  const { rest, mesh, distance, pivot, shift } = part;
  const { position, normal, growth } = mesh.geometry.attributes;
  const reach = part.reach = ease(phase * 1.28);
  if (phase === 1) {
    position.array.set(rest.position.array);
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
      const x = p[j] - pivot[0], y = p[j + 1] - pivot[1], z = p[j + 2] - pivot[2];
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
  const form = { lobes: from.lobes, nextLobes: to.lobes, blend, phase };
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
  constructor(props, cutaway) {
    this.props = props;
    this.cutaway = cutaway;
    this.group = new THREE.Group();
    this.shells = new Map();
    this.joints = [];
    this.reset();
  }

  reset() {
    this.target = null;
    this.phase = 0;
  }

  dispose() {
    for (const { skin, parts } of this.shells.values()) {
      skin.dispose();
      for (const { mesh } of parts) mesh.geometry.dispose();
    }
  }

  #shell(kind) {
    if (this.shells.has(kind)) return this.shells.get(kind);
    const prop = this.props[kind];
    const skin = objectMaterial({ twoSided: true, hinged: !!prop.attributes.hinge, shell: true });
    skin.uniforms.uCutaway = this.cutaway;
    const group = new THREE.Group();
    const parts = shellParts(kind, prop).map(p => bud(p, skin, formOf({ kind }).h));
    for (const part of parts) group.add(part.joint);
    const shell = { group, parts, skin };
    this.shells.set(kind, shell);
    this.group.add(group);
    return shell;
  }

  sample(dt, pose) {
    if (pose.morph) {
      this.target = pose.morph;
      this.phase = pose.jobT;
    } else if (this.target) {
      // A stagger or a burn can abort a copy even on its last tick.
      const matched = !pose.native && pose.kind === this.target.kind && pose.tint === this.target.tint && pose.used === this.target.used;
      this.phase = Math.max(0, this.phase - dt * 2.8);
      if (!this.phase || matched) this.reset();
    }
    const from = formOf(pose);
    this.form = this.target ? blendForm(from, formOf(this.target), this.phase) : from;
    this.crest = pose.native ? 1 - ease((this.phase - 0.04) / 0.75) : 0;
    this.source = pose;
    return this.form;
  }

  pose(fold, bite, speed, time) {
    this.joints.length = 0;
    this.light = 0;
    for (const child of this.group.children) child.visible = false;
    const { source, target, phase } = this;
    if (target && !source.native && source.kind === target.kind) {
      // A change of paint or contents can share the same physical plates.
      const wave = Math.sin(Math.PI * phase) ** 2;
      this.#wear(phase < 0.5 ? source : target, 1 - 0.32 * wave, fold, bite, speed, time, wave);
    } else {
      if (!source.native) this.#wear(source, 1 - phase, fold, bite, speed, time);
      if (target) this.#wear(target, phase + 0.43 * phase * (1 - phase), fold, bite, speed, time);
    }
    return this.joints;
  }

  #wear(copy, age, fold, bite, speed, time, repaint = 0) {
    if (age <= 0) return;
    const { group, parts, skin } = this.#shell(copy.kind);
    group.visible = true;
    skin.uniforms.uTintIndex.value = copy.tint;
    skin.uniforms.uGlow.value = copy.used ? 0 : ease(age) * (1 - repaint);
    skin.uniforms.uOpen.value = copy.used ? ease((fold - 0.38) / 0.62) : 0;
    if (copy.kind === 11) this.light = skin.uniforms.uGlow.value;
    parts.forEach((part, i) => {
      const { joint, pivot, shift, turn, delay } = part;
      unfurl(part, clamp((age - delay) / (1 - delay), 0, 1), repaint);
      if (!joint.visible) return;
      // Seat the floor plates first. A loose lid is the last thing to stop.
      const out = 1 - ease((fold - part.seat) / 0.76);
      const heave = Math.sin(time * 3.6 - i * 0.84) * 0.048;
      const amount = out * (0.82 + bite * 0.37 + heave + speed * 0.025);
      joint.position.set(pivot[0] + shift[0] * amount, pivot[1] + shift[1] * amount,
        pivot[2] + shift[2] * amount - out * (0.055 + bite * 0.14));
      joint.position.multiplyScalar(part.reach);
      joint.position.y += this.form.seam * (1 - part.reach);
      joint.rotation.set(turn[0] * amount, turn[1] * amount, turn[2] * amount);
      this.joints.push(part);
    });
  }
}
