// The things that move: miners, and mimics with their legs out.
import * as THREE from 'three';
import { GRIP, JOB, TOOL } from '../core.js';
import { clamp, lerp, wrap } from '../session.js';
import { SUITS } from './models.js';
import { formOf, shellParts } from './shells.js';
import { Colony } from './colony.js';
import { minerParts } from './crew.js';
import { objectMaterial } from './shaders.js';

const UP = new THREE.Vector3(0, 1, 0);
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

/** Keep the opening in view from a standing helmet and from the floor. */
export function bitePitch(hunter, miner, held) {
  const down = held === 2;
  const range = down ? 0.95 : Math.hypot(miner.x - hunter.x, miner.z - hunter.z);
  return Math.atan2(formOf(hunter).seam + 0.43 - (down ? 1.07 : 1.62), Math.max(0.8, range));
}

export class MimicBody {
  constructor(props) {
    this.props = props;
    this.root = new THREE.Group();
    this.shell = new THREE.Group();
    this.colony = new Colony();
    this.root.add(this.shell);
    this.shell.add(this.colony.mesh);
    this.cutaway = { value: 0 };
    this.colony.mesh.material.uniforms.uCutaway = this.cutaway;
    this.wardrobe = [false, true].map((hinged) => {
      const skin = objectMaterial({ twoSided: true, hinged });
      skin.uniforms.uCutaway = this.cutaway;
      return skin;
    });
    this.tag = objectMaterial({ ghost: true });
    this.tag.uniforms.uTint.value.set(1, 0.42, 0.08);
    this.ghost = new THREE.Mesh(this.colony.mesh.geometry, this.tag);
    this.ghost.renderOrder = 5;
    this.shell.add(this.ghost);
    this.plates = new THREE.Group();
    this.shell.add(this.plates);
    this.joints = [];
    this.growth = 1;
    this.twist = this.bite = this.sense = 0;
    this.tilt = new THREE.Vector2();
    this.pore = new THREE.Vector3();
  }

  #dress(kind) {
    this.kind = kind;
    const g = this.props[kind];
    this.skin = this.wardrobe[g.attributes.hinge ? 1 : 0];
    this.plates.clear();
    this.joints = shellParts(kind, g).map(({ geometry, shift, turn, pivot }) => {
      const joint = new THREE.Group();
      const plate = new THREE.Mesh(geometry, this.skin);
      plate.layers.enable(1);
      plate.position.fromArray(pivot).negate();
      joint.add(plate);
      this.plates.add(joint);
      return { joint, pivot, shift, turn };
    });
  }

  #shape(dt, pose) {
    const form = formOf(pose);
    this.plates.visible = !pose.native;
    if (pose.native) {
      this.bare = form;
      this.growth = 0;
      return form;
    }
    if (pose.kind !== this.kind) this.#dress(pose.kind);
    if (this.growth === 1) return form;
    // The first shell grows out from the mantle while the crest draws in.
    this.growth = Math.min(1, this.growth + dt * 3.5);
    const shape = { ...form };
    for (const key of ['seam', 'wide', 'high', 'fringe', 'hx', 'hz']) {
      shape[key] = lerp(this.bare[key], form[key], this.growth);
    }
    return shape;
  }

  update(dt, time, pose, { prey, watch, tagged, cutaway }) {
    this.cutaway.value = cutaway;
    const form = this.#shape(dt, pose);
    const { hx, hz, seam } = form;
    const out = 1 - pose.set * pose.set * (3 - 2 * pose.set);
    const speed = Math.hypot(pose.vx, pose.vz);
    const t = time + pose.name * 1.78;
    if (!pose.native) {
      const skin = this.skin.uniforms;
      skin.uTintIndex.value = pose.tint;
      skin.uGlow.value = pose.used ? 0 : 1;
      skin.uOpen.value = pose.used ? 1 - out : 0;
    }

    const grabbing = pose.grip === GRIP.snare || pose.grip === GRIP.grapple;
    const digest = pose.grip === GRIP.digest ? 0.56 * Math.abs(Math.sin(t * 7)) : 0;
    this.bite += ((grabbing ? 1 : digest) - this.bite) * ease(grabbing ? 23 : 10, dt);
    const lift = (0.34 + 0.025 * Math.sin(t * 3.1) + Math.min(speed, 3) * 0.014 * Math.sin(t * 19)) * out;
    this.root.position.set(pose.x, 0, pose.z);
    // A settled hunter can strike in every direction. Turn into the pull.
    const angle = prey ? Math.atan2(prey.x - pose.x, prey.z - pose.z) - pose.body : 0;
    this.twist = wrap(this.twist + wrap(angle - this.twist) * ease(18, dt)) * out;
    const bearing = pose.body + this.twist;
    this.root.rotation.y = bearing;
    const c = Math.cos(bearing), s = Math.sin(bearing);
    const ahead = pose.vx * s + pose.vz * c, across = pose.vx * c - pose.vz * s;
    const room = prey ? Math.hypot(prey.x - pose.x, prey.z - pose.z) - hz : 0;
    const lunge = prey ? clamp((room - 0.55) / 0.48, 0, 1) : 0;
    this.tilt.lerp(new THREE.Vector2(ahead * 0.03 + lunge * 0.1, across * 0.032), ease(8, dt));
    this.shell.position.set(0, lift, prey ? clamp(room - 0.78, -0.42, 0.04) : 0);
    this.shell.rotation.set(this.tilt.x * out, 0, -this.tilt.y * out);
    if (pose.stagger) this.shell.rotation.z += Math.sin(t * 45) * 0.09;

    const joints = pose.native ? [] : this.joints;
    joints.forEach(({ joint, pivot, shift, turn }, i) => {
      const heave = Math.sin(t * 3.6 - i * 0.84) * 0.048;
      const amount = out * (0.82 + this.bite * 0.37 + heave + speed * 0.025);
      joint.position.set(pivot[0] + shift[0] * amount, pivot[1] + shift[1] * amount,
        pivot[2] + shift[2] * amount - out * (0.055 + this.bite * 0.14));
      joint.scale.setScalar(this.growth);
      joint.position.multiplyScalar(this.growth);
      joint.position.y += seam * (1 - this.growth);
      joint.rotation.set(turn[0] * amount, turn[1] * amount, turn[2] * amount);
    });

    const listen = watch ? Math.atan2(watch.x - pose.x, watch.z - pose.z) - bearing : 0;
    this.sense += (Math.sin(listen) * 0.21 - this.sense) * ease(6, dt);
    const tilt = watch ? clamp((watch.held === 2 || watch.crouch ? 1.02 : 1.62) - seam - lift, -0.19, 0.26) : 0.06;
    if (pose.native) {
      const size = pose.job === JOB.morph ? 1 - 0.55 * pose.jobT : 1;
      this.crest = lerp(this.crest ?? size, size, ease(18, dt));
    }
    const crest = (1 - this.growth) * (this.crest ?? 0);
    this.colony.update(dt, t, { hx, hz, form, joints, crest, strain: pose.strain, lift, out, ahead, across, lean: this.shell.rotation, bite: this.bite,
      sense: this.sense, tilt, sprayed: pose.repelled, burnt: pose.scorched });
    this.pore.set(0, seam + tilt * hz, hz * 0.72);
    if (prey) this.shell.localToWorld(this.pore);
    this.ghost.visible = tagged;
    this.ghost.position.copy(this.colony.mesh.position);
    this.ghost.scale.copy(this.colony.mesh.scale);
    this.tag.uniforms.uGlow.value = Math.min(1, pose.tag) * (1 - cutaway);
  }

  addTo(scene) { scene.add(this.root); }
  show(on) { this.root.visible = on; }
}

export class MinerBody {
  constructor(name) {
    const parts = minerParts(name % SUITS.length);
    this.material = objectMaterial();
    this.root = new THREE.Group();
    this.hips = new THREE.Group();
    this.root.add(this.hips);
    const mesh = (g, parent, x, y, z) => {
      const m = new THREE.Mesh(g, this.material);
      m.position.set(x, y, z);
      m.layers.enable(1);
      parent.add(m);
      return m;
    };
    this.torso = mesh(parts.torso, this.hips, 0, 0, 0);
    this.head = mesh(parts.head, this.torso, 0, 0.566, -0.01);
    this.head.material = objectMaterial();
    this.arms = [-1, 1].map((side) => {
      const upper = mesh(parts.upperArm, this.torso, side * 0.282, 0.447, 0);
      upper.rotation.order = 'YXZ';
      const lower = mesh(parts.forearm, upper, 0, -0.29, 0);
      return { upper, lower };
    });
    this.legs = [-1, 1].map((side) => {
      const thigh = mesh(parts.thigh, this.hips, side * 0.113, 0, 0);
      thigh.rotation.order = 'ZXY';
      const shin = mesh(parts.shin, thigh, 0, -0.38, 0);
      const boot = mesh(parts.boot, shin, 0, -0.38, 0);
      return { thigh, shin, boot };
    });
    this.core = mesh(parts.core, this.torso, 0, -0.015, -0.414);
    this.spray = mesh(parts.sprayer, this.arms[1].lower, 0, -0.338, -0.086);
    this.pick = mesh(parts.pick, this.arms[1].lower, 0, -0.338, -0.086);
    this.scan = mesh(parts.scanner, this.arms[0].lower, 0, -0.355, -0.079);
    this.spray.rotation.x = this.scan.rotation.x = -Math.PI / 2;
    this.ghost = new THREE.Mesh(parts.torso, objectMaterial({ ghost: true }));
    this.ghost.material.uniforms.uTint.value.set(1, 0.12, 0.08);
    this.torso.add(this.ghost);
    this.stride = 0;
    this.crouch = 0;
    this.fall = 0;
  }
  /** `trouble` outlines this miner through walls. */
  update(dt, time, pose, { trouble, cutaway = 0 }) {
    this.material.uniforms.uCutaway.value = cutaway;
    this.head.material.uniforms.uCutaway.value = cutaway;
    const speed = Math.hypot(pose.vx, pose.vz);
    this.stride += speed * dt * (pose.sprint ? 2.9 : 3.6);
    const pace = Math.min(speed / 2.6, 1);
    const forward = -(pose.vx * Math.sin(pose.yaw) + pose.vz * Math.cos(pose.yaw)) / Math.max(0.1, speed);
    const side = (pose.vx * Math.cos(pose.yaw) - pose.vz * Math.sin(pose.yaw)) / Math.max(0.1, speed);
    const swing = Math.sin(this.stride) * pace;
    this.crouch += ((pose.crouch ? 1 : 0) - this.crouch) * ease(10, dt);
    this.fall += ((pose.held === 2 ? 1 : 0) - this.fall) * ease(6, dt);
    this.root.position.set(pose.x, 0, pose.z);
    this.root.rotation.y = pose.yaw;
    const dip = (pose.sprint ? 0.107 : 0.073) * swing * swing * (1 - side * side * 0.7);
    this.hips.position.y = 0.879 - 0.35 * this.crouch * (1 - this.fall) - 0.43 * this.fall - dip;
    const stoop = -0.12 * pace - this.crouch * 0.34 + this.fall * 0.48;
    this.torso.rotation.set(stoop + 0.009 * Math.sin(time * 2.4 + pose.name), swing * 0.083, -side * pace * 0.08);
    this.head.rotation.x = clamp(pose.pitch - stoop * 0.8, -0.72, 0.8);
    this.head.material.uniforms.uGlow.value = pose.lamp ? 1 : 0;
    const step = (pose.sprint ? 0.371 : 0.293) * (1 - this.crouch * 0.3);
    this.legs.forEach((leg, i) => {
      const phase = i === 0 ? 1 : -1;
      const ahead = swing * phase * forward * step + this.fall * (0.35 + phase * 0.12);
      const across = (swing * side * 0.084 - Math.abs(side) * pace * 0.058) * phase;
      const rise = Math.max(0, Math.cos(this.stride) * phase) * pace * (pose.sprint ? 0.16 : 0.09);
      this.#plant(leg, ahead, across, rise);
    });
    this.#work(dt, time, pose, swing * forward);
    this.ghost.visible = trouble;
    this.ghost.material.uniforms.uGlow.value = (0.6 + 0.4 * Math.sin(time * 8)) * (1 - cutaway);
  }
  /** Solve two equal leg segments from hip to ankle. Keep each sole level as the knee bends. */
  #plant({ thigh, shin, boot }, forward, across, rise) {
    const down = this.hips.position.y - 0.125 - rise;
    const reach = Math.hypot(down, across);
    const bend = Math.acos(Math.min(1, Math.hypot(reach, forward) / 0.76));
    thigh.rotation.z = Math.atan2(across, down);
    thigh.rotation.x = Math.atan2(forward, reach) + bend;
    shin.rotation.x = -2 * bend;
    boot.rotation.x = -thigh.rotation.x - shin.rotation.x;
    boot.rotation.z = -thigh.rotation.z;
  }
  #work(dt, time, pose, swing) {
    const scan = pose.job === JOB.scan, spray = pose.job === JOB.spray;
    const draw = pose.job === JOB.draw;
    const work = pose.job !== JOB.none && !scan && !spray && !draw;
    const digging = pose.job === JOB.mine;
    // The three bites fill equal thirds of the server's meter. Raise the pick during each bite.
    const lift = digging ? Math.sin(Math.PI * ((pose.jobT * 3) % 1)) : 0;
    const aim = clamp(pose.pitch - this.torso.rotation.x, -0.9, 0.65);
    for (let i = 0; i < 2; i++) {
      const { upper, lower } = this.arms[i];
      const side = i === 0 ? -1 : 1;
      let shoulder = side * swing * 0.49 - 0.09, elbow = i === 0 ? 0.32 : 0.7, inward = 0;
      if (pose.held) {
        shoulder = 1.49 + side * Math.sin(time * 18) * 0.56;
        elbow = 0.69 - side * 0.25;
      } else if (pose.core) {
        shoulder = 0.48; elbow = 1.07; inward = 0.31;
      } else if (i === 1 && digging) {
        shoulder = 0.74 + aim * 0.5 + lift * 0.64;
        elbow = 0.36 + lift * 0.42;
      } else if (work) {
        shoulder = 0.88 + aim * 0.6 + Math.sin(time * 6) * side * 0.19;
        elbow = 0.68; inward = 0.18;
      } else if (i === 1 && draw) {
        shoulder = -0.58 * Math.sin(Math.PI * pose.jobT);
        elbow = 0.28 + pose.jobT * 0.55;
      } else if (i === 0 ? scan : spray) {
        shoulder = 0.99 + aim; elbow = 0.56; inward = 0.16;
      } else if (i === 1 && pose.tool === TOOL.pick) {
        elbow = 1.16;
      }
      const t = ease(19, dt);
      upper.rotation.x = lerp(upper.rotation.x, shoulder, t);
      upper.rotation.y = lerp(upper.rotation.y, side * inward, t);
      lower.rotation.x = lerp(lower.rotation.x, elbow, t);
    }
    this.core.visible = pose.core;
    this.spray.visible = !pose.core && !work && !scan && (pose.tool === TOOL.spray || (draw && pose.jobT > 0.48));
    this.pick.visible = pose.tool === TOOL.pick && (!work || digging) && !scan;
    this.pick.rotation.set(-Math.PI / 2, digging ? -Math.PI / 2 : -0.28, 0);
    this.scan.visible = scan;
  }
}

/** Contractile cords stream from the siphon and coil around a captive. */
export class Tendrils {
  static ROPES = 5;
  static RINGS = 32;
  static SIDES = 8;
  constructor() {
    const { ROPES, RINGS, SIDES } = Tendrils;
    const count = ROPES * RINGS * SIDES;
    const g = new THREE.BufferGeometry();
    const fill = (size, value) => { const a = new Float32Array(count * size); for (let i = 0; i < count; i++) a.set(value, i * size); return new THREE.BufferAttribute(a, size); };
    g.setAttribute('position', fill(3, [0, 0, 0]));
    g.setAttribute('normal', fill(3, [0, 1, 0]));
    g.setAttribute('color', fill(3, [0.048, 0.029, 0.089]));
    g.setAttribute('mat', fill(4, [0, 0.22, 0, 0]));
    // A thin line of light on the underside shows the winding direction.
    for (let i = 0; i < count; i++) {
      const u = Math.floor(i / SIDES) % RINGS / (RINGS - 1);
      g.attributes.mat.setW(i, u);
      if (i % (SIDES / 2) === 0) {
        g.attributes.color.setXYZ(i, 0.68, 0.14, 0.06);
        g.attributes.mat.setZ(i, 0.64);
      }
    }
    const index = [];
    for (let r = 0; r < ROPES; r++) for (let k = 0; k < RINGS - 1; k++) for (let i = 0; i < SIDES; i++) {
      const at = (kk, ii) => (r * RINGS + kk) * SIDES + (ii % SIDES);
      index.push(at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k, i), at(k + 1, i + 1), at(k + 1, i));
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, objectMaterial({ twoSided: true, living: true }));
    this.mesh.frustumCulled = false;
    this.mesh.layers.enable(1);
  }
  /** `reach` runs 0..1 as the ropes arrive, `coil` 0..1 as they close round the victim. */
  update(time, from, to, reach, coil) {
    const { ROPES, RINGS, SIDES } = Tendrils;
    const pos = this.mesh.geometry.attributes.position, nor = this.mesh.geometry.attributes.normal;
    const dir = to.clone().sub(from), side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const point = (r, u) => {
      const v = Math.min(u * reach, 1), p = from.clone().lerp(to, v), arch = Math.sin(v * Math.PI);
      const angle = r * 1.257 + 0.14 * Math.sin(time * 4 + r) + v * 1.2;
      const radius = 0.12 * (1 - v) + arch * (0.23 + 0.055 * Math.sin(time * (5 + r) + v * 7 + r * 1.9));
      p.addScaledVector(side, Math.cos(angle) * radius);
      p.y += Math.sin(angle) * radius + arch * 0.04;
      // The last stretch winds round the body.
      const wind = Math.max(0, (u - 0.6) / 0.4) * coil;
      const a = wind * 7 + r * 1.26 + time * 0.8;
      p.x += Math.sin(a) * 0.27 * Math.min(1, wind * 3); p.z += Math.cos(a) * 0.27 * Math.min(1, wind * 3);
      p.y += (r - 2) * 0.17 * wind;
      return p;
    };
    const [t, b, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let r = 0; r < ROPES; r++) for (let k = 0; k < RINGS; k++) {
      const u = k / (RINGS - 1), p = point(r, u);
      t.copy(point(r, Math.min(1, u + 0.015))).sub(point(r, Math.max(0, u - 0.015))).normalize();
      b.crossVectors(t, UP).normalize();
      n.crossVectors(b, t);
      const thick = lerp(0.035, 0.012, u) * (1 + 0.17 * Math.sin(u * 30 - time * 12));
      for (let i = 0; i < SIDES; i++) {
        const a = (i / SIDES) * Math.PI * 2, [ca, sa] = [Math.cos(a), Math.sin(a)], j = (r * RINGS + k) * SIDES + i;
        const [nx, ny, nz] = [b.x * ca + n.x * sa, b.y * ca + n.y * sa, b.z * ca + n.z * sa];
        nor.setXYZ(j, nx, ny, nz);
        pos.setXYZ(j, p.x + nx * thick, p.y + ny * thick, p.z + nz * thick);
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
  }
}
