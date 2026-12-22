// The things that move: miners, and mimics with their legs out.
import * as THREE from 'three';
import { GRIP, KINDS } from '../core.js';
import { clamp, lerp, wrap } from '../session.js';
import { SUITS, eyeball, gum, limb, minerParts, powerCore, sprayer, tooth, CHITIN, FLESH } from './models.js';
import { objectMaterial } from './shaders.js';

const UP = new THREE.Vector3(0, 1, 0);
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

/** Where each prop splits into jaws. */
const SEAM = [0.69, 0.68, 1.18, 0.5, 0.75, 0.64, 0.73, 0.5, 1.12, 0.36, 0.78, 0.69, 0.68, 0.54];

/** Stretch a one-unit limb between two points. */
function span(mesh, a, b, thick = 1) {
  const d = span.d ??= new THREE.Vector3();
  d.copy(b).sub(a);
  const len = Math.max(d.length(), 1e-4);
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
  mesh.scale.set(thick, len, thick);
}

export class MimicBody {
  static shapes = null;
  constructor(props) {
    MimicBody.shapes ??= { upper: limb(0.055, 0.032), lower: limb(0.036, 0.01), tooth: tooth(), eye: eyeball() };
    this.props = props;
    this.root = new THREE.Group();
    this.shell = new THREE.Group();
    this.jaw = new THREE.Group();
    this.root.add(this.shell);
    this.skin = objectMaterial();
    this.cutaway = { value: 0 };
    this.wardrobe = [false, true].map((hinged) => {
      const ghost = objectMaterial({ ghost: true, hinged });
      ghost.uniforms.uTint.value.set(1.0, 0.42, 0.08);
      return { skins: [objectMaterial({ twoSided: true, hinged }), objectMaterial({ twoSided: true, hinged })], ghost };
    });
    this.kind = -1;
    this.legs = Array.from({ length: 6 }, (_, i) => {
      const [upper, lower] = [new THREE.Mesh(MimicBody.shapes.upper, this.skin), new THREE.Mesh(MimicBody.shapes.lower, this.skin)];
      upper.layers.enable(1); lower.layers.enable(1);
      const side = i % 2 ? 1 : -1, row = Math.floor(i / 2) - 1;
      return { upper, lower, side, row, foot: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1, planted: false };
    });
    this.legRoot = new THREE.Group();
    for (const l of this.legs) this.legRoot.add(l.upper, l.lower);
    this.eyes = Array.from({ length: 5 }, () => new THREE.Mesh(MimicBody.shapes.eye, objectMaterial()));
    this.gape = 0;
    this.phase = Math.random() * 9;
    this.tilt = new THREE.Vector2();
  }
  #dress(kind) {
    this.kind = kind;
    const { hx, hz } = KINDS[kind], seam = SEAM[kind], g = this.props[kind];
    ({ skins: this.skins, ghost: this.ghostSkin } = this.wardrobe[g.attributes.hinge ? 1 : 0]);
    this.shell.clear();
    this.jaw.clear();
    const lower = new THREE.Mesh(g, this.skins[0]), upper = new THREE.Mesh(g, this.skins[1]);
    this.skins[0].uniforms.uClip.value.set(0, -1, 0, seam);
    this.skins[1].uniforms.uClip.value.set(0, 1, 0, -seam);
    // The jaw hinges at the back edge of the seam.
    this.jaw.position.set(0, seam, -hz);
    upper.position.set(0, -seam, hz);
    const meat = [new THREE.Mesh(gum(kind), this.skin), new THREE.Mesh(gum(kind), this.skin)];
    meat[0].position.y = seam - 0.01;
    meat[1].position.set(0, 0.03, hz);
    this.jaw.add(upper, meat[1]);
    this.ghost = new THREE.Mesh(g, this.ghostSkin);
    this.ghost.renderOrder = 5;
    this.shell.add(lower, meat[0], this.jaw, this.ghost);
    // Teeth all the way round, except where the hinge is.
    const step = 0.105;
    const rim = [];
    for (let x = -hx * 0.86; x <= hx * 0.86; x += step) rim.push([x, hz * 0.88]);
    for (let z = -hz * 0.5; z < hz * 0.84; z += step) rim.push([-hx * 0.88, z], [hx * 0.88, z]);
    const teeth = (down, parent, y, back) => {
      const mesh = new THREE.InstancedMesh(MimicBody.shapes.tooth, objectMaterial({ instanced: true }), rim.length);
      mesh.geometry = mesh.geometry.clone();
      mesh.geometry.setAttribute('state', new THREE.InstancedBufferAttribute(new Float32Array(rim.length * 4), 4));
      rim.forEach(([x, z], i) => {
        const big = 0.7 + ((i * 7) % 5) * 0.16;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((down ? Math.PI : 0) + Math.sin(i * 3.1) * 0.12, 0, Math.sin(i * 5.7) * 0.16));
        mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x + (down ? step / 2 : 0), y, z + back), q, new THREE.Vector3(1, big, 1)));
      });
      mesh.frustumCulled = false;
      parent.add(mesh);
      return mesh;
    };
    this.teeth = [teeth(false, this.shell, seam, 0), teeth(true, this.jaw, 0.01, hz)];
    this.eyes.forEach((e, i) => {
      e.userData.home = new THREE.Vector3((i - 2) * Math.min(hx * 0.36, 0.17), 0, hz * (0.62 + 0.16 * (i % 2)));
      this.shell.add(e);
    });
    this.shell.traverse((o) => {
      if (!o.isMesh || o === this.ghost) return;
      o.layers.enable(1);
      o.material.uniforms.uCutaway = this.cutaway;
    });
  }
  /**
   * `pose` is the mimic's row; `prey` is where its victim stands, and `watch` whoever it eyes.
   */
  update(dt, time, pose, { prey, watch, tagged, cutaway }) {
    if (pose.kind !== this.kind) this.#dress(pose.kind);
    this.cutaway.value = cutaway;
    const { hx, hz, h } = KINDS[pose.kind];
    const out = 1 - pose.set * pose.set * (3 - 2 * pose.set);
    const speed = Math.hypot(pose.vx, pose.vz);
    const t = time * 1.0 + this.phase;
    for (const s of this.skins) { s.uniforms.uTintIndex.value = pose.tint; s.uniforms.uGlow.value = pose.used ? 0 : 1; s.uniforms.uOpen.value = pose.used ? 1 - out : 0; }

    const grabbing = pose.grip === GRIP.snare || pose.grip === GRIP.grapple;
    const chewing = pose.grip === GRIP.digest;
    let gape = 0.10 + 0.05 * Math.sin(t * 2.3) + Math.min(speed * 0.035, 0.1) * (0.6 + 0.4 * Math.sin(t * 17));
    if (grabbing) gape = 0.95 + 0.1 * Math.sin(t * 23);
    if (chewing) gape = 0.18 + 0.3 * Math.abs(Math.sin(t * 6.5));
    if (pose.repelled) gape = 0.55 + 0.25 * Math.sin(t * 31);
    this.gape += (gape * out - this.gape) * ease(grabbing ? 22 : 11, dt);
    // Upright things have further to swing.
    this.jaw.rotation.x = -this.gape * (h > 1.5 ? 0.8 : 1);

    const lift = (0.34 + 0.03 * Math.sin(t * 3.1) + Math.min(speed, 3) * 0.018 * Math.sin(t * 19)) * out;
    this.root.position.set(pose.x, 0, pose.z);
    this.root.rotation.y = pose.body;
    const [c, s] = [Math.cos(pose.body), Math.sin(pose.body)];
    const ahead = pose.vx * s + pose.vz * c, across = pose.vx * c - pose.vz * s;
    this.tilt.lerp(new THREE.Vector2(ahead * 0.045 + (grabbing ? 0.22 : 0), across * 0.04), ease(8, dt));
    this.shell.position.set(0, lift, grabbing ? 0.12 : 0);
    this.shell.rotation.set(this.tilt.x * out, 0, (-this.tilt.y + Math.sin(t * 9.5) * 0.012 * speed) * out);
    if (pose.stagger) this.shell.rotation.z += Math.sin(t * 45) * 0.09;

    this.#walk(dt, pose, out, { hx, hz, lift, c, s, speed });

    // Eyes crowd up into the gap, and all of them look at you.
    const look = watch ?? prey;
    const local = look && new THREE.Vector3(look.x - pose.x, 0, look.z - pose.z);
    if (local) { const { x, z } = local; local.set(x * c - z * s, 1.1 - lift - SEAM[this.kind], x * s + z * c); }
    this.eyes.forEach((e, i) => {
      const open = clamp((this.gape - 0.05) * 9, 0, 1) * out;
      const blink = Math.sin(t * 1.7 + i * 2.1) > 0.985 ? 0.1 : 1;
      const home = e.userData.home;
      e.position.set(home.x + Math.sin(t * 1.3 + i) * 0.012, SEAM[this.kind] + 0.03 + this.gape * (0.17 + 0.13 * (i % 2)), home.z + 0.03);
      e.scale.set(open, open * blink, open);
      e.visible = open > 0.02;
      if (local) e.lookAt(e.getWorldPosition(new THREE.Vector3()).add(local.clone().applyQuaternion(this.root.quaternion)));
      e.material.uniforms.uGlow.value = grabbing ? 1.5 : 1;
      if (pose.repelled) e.material.uniforms.uTint.value.set(0.4, 1, 0.7); else e.material.uniforms.uTint.value.set(1, 1, 1);
    });
    for (const m of this.teeth) m.visible = this.gape > 0.02;
    this.ghost.visible = tagged;
    this.ghostSkin.uniforms.uGlow.value = Math.min(1, pose.tag);
  }
  #walk(dt, pose, out, { hx, hz, lift, c, s, speed }) {
    const world = (x, y, z) => new THREE.Vector3(pose.x + x * c + z * s, y, pose.z - x * s + z * c);
    this.legRoot.visible = out > 0.03;
    this.legs.forEach((l, i) => {
      const hip = world(l.side * hx * 0.72, lift + 0.1, l.row * hz * 0.7);
      const reach = 0.42 + 0.06 * Math.sin(i * 2.4);
      const home = world(l.side * (hx + reach), 0, l.row * (hz * 0.8 + 0.34));
      home.x += pose.vx * 0.13; home.z += pose.vz * 0.13;
      if (!l.planted || l.foot.distanceTo(home) > 1.6) { l.foot.copy(home); l.planted = true; l.t = 1; }
      const others = this.legs.filter((o) => (o.side * (o.row % 2 ? -1 : 1)) !== (l.side * (l.row % 2 ? -1 : 1)));
      if (l.t >= 1 && l.foot.distanceTo(home) > (speed > 0.3 ? 0.34 : 0.14) && others.every((o) => o.t >= 1 || o.t > 0.75)) {
        l.from.copy(l.foot);
        l.t = 0;
      }
      if (l.t < 1) {
        l.t = Math.min(1, l.t + dt * (7 + speed * 2.4));
        l.foot.lerpVectors(l.from, home, l.t);
        l.foot.y = Math.sin(l.t * Math.PI) * 0.17;
      }
      const foot = l.foot.clone().lerp(hip, 1 - out);
      const mid = hip.clone().add(foot).multiplyScalar(0.5);
      const outward = home.clone().sub(hip).setY(0).normalize();
      const bend = Math.sqrt(Math.max(0.02, 0.24 - hip.distanceToSquared(foot) * 0.22)) * out;
      const knee = mid.addScaledVector(outward, 0.16 * out).add(new THREE.Vector3(0, bend + 0.14 * out, 0));
      span(l.upper, hip, knee, 0.35 + 0.65 * out);
      span(l.lower, knee, foot, 0.35 + 0.65 * out);
    });
  }
  addTo(scene) { scene.add(this.root, this.legRoot); }
  removeFrom(scene) { scene.remove(this.root, this.legRoot); }
  show(on) { this.root.visible = on; if (!on) this.legRoot.visible = false; }
}

export class MinerBody {
  constructor(name) {
    const suit = SUITS[name % SUITS.length];
    const parts = minerParts(suit.color);
    this.material = objectMaterial();
    this.root = new THREE.Group();
    this.hips = new THREE.Group();
    this.root.add(this.hips);
    const mesh = (g, x, y, z, parent = this.hips) => { const m = new THREE.Mesh(g, this.material); m.position.set(x, y, z); m.layers.enable(1); parent.add(m); return m; };
    this.torso = new THREE.Group();
    this.hips.add(this.torso);
    mesh(parts.torso, 0, 0, 0, this.torso);
    this.head = mesh(parts.head, 0, 1.45, 0, this.torso);
    this.arms = [-1, 1].map((s) => mesh(parts.arm, s * 0.27, 1.32, 0, this.torso));
    this.legs = [-1, 1].map((s) => mesh(parts.leg, s * 0.11, 0.86, 0));
    this.core = mesh(powerCore(), 0, 0.86, -0.36, this.torso);
    this.tool = mesh(sprayer(), 0, -0.62, -0.12, this.arms[1]);
    this.tool.rotation.x = -Math.PI / 2;
    this.ghost = new THREE.Mesh(parts.torso, objectMaterial({ ghost: true }));
    this.ghost.material.uniforms.uTint.value.set(1, 0.12, 0.08);
    this.torso.add(this.ghost);
    this.stride = 0;
    this.crouch = 0;
    this.fall = 0;
  }
  /** `trouble` outlines this miner through walls. */
  update(dt, time, pose, { trouble }) {
    const speed = Math.hypot(pose.vx, pose.vz);
    this.stride += speed * dt * 2.35;
    const swing = Math.min(speed / 3.2, 1.25), a = Math.sin(this.stride) * 0.62 * swing;
    const forward = -(pose.vx * Math.sin(pose.yaw) + pose.vz * Math.cos(pose.yaw)) >= -0.1 ? 1 : -1;
    this.crouch += ((pose.crouch ? 1 : 0) - this.crouch) * ease(10, dt);
    this.fall += ((pose.held === 2 ? 1 : 0) - this.fall) * ease(6, dt);
    this.root.position.set(pose.x, 0, pose.z);
    this.root.rotation.y = pose.yaw;
    this.hips.position.y = -this.crouch * 0.36 - this.fall * 0.5 + Math.abs(Math.cos(this.stride)) * 0.035 * swing;
    this.torso.rotation.x = -0.1 * swing - this.crouch * 0.35 + this.fall * 0.5;
    this.head.rotation.x = clamp(pose.pitch, -0.9, 0.9) + this.crouch * 0.3;
    this.legs[0].rotation.x = a * forward + this.crouch * 0.9 + this.fall * 1.2;
    this.legs[1].rotation.x = -a * forward - this.crouch * 0.5 + this.fall * 0.8;
    const flail = pose.held ? Math.sin(time * 21) * 0.5 : 0;
    const busy = pose.core || pose.job === 1 || pose.job === 2 || pose.job === 5;
    const work = pose.job === 2 ? Math.sin(time * 10) * 0.45 : 0;
    const reach = busy ? 1.15 + work : pose.job === 8 || pose.job === 4 ? 1.45 : 0.25;
    this.arms[0].rotation.x = lerp(-a * 0.8, busy ? 1.15 - work : 0.25, busy ? 1 : 0.25) + this.fall * 1.6 + flail;
    this.arms[1].rotation.x = lerp(a * 0.8, reach, busy || pose.job ? 1 : 0.35) + this.fall * 1.8 - flail;
    this.core.visible = pose.core;
    this.tool.visible = !busy;
    this.ghost.visible = trouble;
    this.ghost.material.uniforms.uGlow.value = 0.6 + 0.4 * Math.sin(time * 8);
  }
}

/** Ropes of flesh from a mimic's mouth to whoever it has. */
export class Tendrils {
  static ROPES = 5;
  static RINGS = 16;
  static SIDES = 6;
  constructor() {
    const { ROPES, RINGS, SIDES } = Tendrils;
    const count = ROPES * RINGS * SIDES;
    const g = new THREE.BufferGeometry();
    const fill = (size, value) => { const a = new Float32Array(count * size); for (let i = 0; i < count; i++) a.set(value, i * size); return new THREE.BufferAttribute(a, size); };
    g.setAttribute('position', fill(3, [0, 0, 0]));
    g.setAttribute('normal', fill(3, [0, 1, 0]));
    g.setAttribute('color', fill(3, FLESH.color.map((c, i) => lerp(c, CHITIN.color[i], 0.35))));
    g.setAttribute('mat', fill(4, [0, 0.22, 0, 0]));
    const index = [];
    for (let r = 0; r < ROPES; r++) for (let k = 0; k < RINGS - 1; k++) for (let i = 0; i < SIDES; i++) {
      const at = (kk, ii) => (r * RINGS + kk) * SIDES + (ii % SIDES);
      index.push(at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k, i), at(k + 1, i + 1), at(k + 1, i));
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, objectMaterial({ twoSided: true }));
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
      const wob = Math.sin(time * (5 + r) + u * 7 + r * 1.9) * 0.13 * arch * (1.2 - coil * 0.5);
      p.addScaledVector(side, (r - 2) * 0.11 * arch + wob);
      p.y += arch * (0.16 + 0.1 * Math.sin(r * 2.2)) + Math.cos(time * 6 + r * 2 + u * 5) * 0.05 * arch;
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
      t.copy(point(r, Math.min(1, u + 0.03))).sub(point(r, Math.max(0, u - 0.03))).normalize();
      b.crossVectors(t, UP).normalize();
      n.crossVectors(b, t);
      const thick = lerp(0.05, 0.014, u) * (1 + 0.25 * Math.sin(u * 30 - time * 12));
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
export { SEAM, wrap };
