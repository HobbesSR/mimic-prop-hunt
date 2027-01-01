// The things that move: miners, and mimics with their legs out.
import * as THREE from 'three';
import { GRIP, HELD, JOB, KIT, TOOL } from '../core.js';
import { clamp, ease, wrap } from '../session.js';
import { SUITS } from '../cast.js';
import { inUse, soundTool } from '../workshop.js';
import { model } from './models.js';
import { formOf } from './shells.js';
import { Molt } from './morph.js';
import { Footwork } from './footwork.js';
import { MinerSteps, SOLE } from './miner-steps.js';
import { Bellows, solve } from './limb.js';
import { CellLift, heft } from './cell.js';
import { Hooks } from './hooks.js';
import { MinerWork, mount, present } from './miner-work.js';
import { worksite } from './worksite.js';
import { Colony } from './colony.js';
import { Grasp } from './grasp.js';
import { curl, foldKnee, glove, gripFrame, minerParts, tuck } from './crew.js';
import { objectMaterial } from './shaders.js';
import { kitGeometry, toolGeometry } from './workshop.js';

const { smoothstep, lerp } = THREE.MathUtils;
const bracePoint = new THREE.Vector3(), reach = new THREE.Vector3(), pole = new THREE.Vector3();
const shank = new THREE.Quaternion(), rolled = new THREE.Euler(0, 0, 0, 'YXZ'), bent = new THREE.Quaternion();
const across = new THREE.Vector3(1, 0, 0);
const tow = new THREE.Vector3(), helmet = new THREE.Vector3();
const belt = new THREE.Vector3(), waist = new THREE.Vector3();
/** Under the ball of the foot, where the toe of a boot bends. */
const tread = new THREE.Vector3(0, -SOLE.ankle, -SOLE.ball);
/** Half the width between the hips, and the length of each bone of a leg. */
const HIP = 0.113, BONE = 0.38;

// The dock on the pack holds one tool, flat against the plate and clear of the bottle under it.
const STOW = {
  [KIT.wrench]: { at: [0, 0.42, 0.275], turn: -0.85, scale: 0.76 },
  [KIT.harness]: { at: [0, 0.46, 0.262], turn: 0, scale: 0.76 },
  [KIT.drill]: { at: [0, 0.38, 0.29], turn: 0.84, scale: 0.8 },
  [KIT.crimper]: { at: [0, 0.48, 0.262], turn: 0.71, scale: 0.76 },
};

// A weight on a spring. It trails whatever it follows and settles with
// a little overshoot, as a heavy suit does round the person inside it.
class Trail {
  constructor(stiff, damp) {
    this.stiff = stiff;
    this.damp = damp;
    this.at = this.speed = 0;
  }
  /** Move toward a value and return how far behind it this still is. */
  follow(goal, dt) {
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 120) {
      const step = Math.min(left, 1 / 120);
      this.speed += ((goal - this.at) * this.stiff - this.speed * this.damp) * step;
      this.at += this.speed * step;
    }
    return goal - this.at;
  }
}

export const crowdCutaway = gap => clamp((0.63 - gap) / 0.31, 0, 1);

// The arms have to pull the boots out from under the miner before the
// knees can give way. A cart between the two can keep them upright.
export function kneel(hunter, miner) {
  if (!hunter) return 1;
  const gap = Math.hypot(miner.x - hunter.x, miner.z - hunter.z);
  return 1 - smoothstep(gap, 1, 1.56);
}

/** Keep the opening in view from a standing helmet and from the floor. */
export function bitePitch(hunter, miner, held, arch = 0) {
  const drop = held === HELD.grappled ? 0.55 * kneel(hunter, miner) : 0;
  const range = Math.hypot(miner.x - hunter.x, miner.z - hunter.z);
  const height = formOf(hunter).seam + 0.43 + arch;
  return Math.atan2(height - (1.62 - drop), Math.max(0.8, range));
}

export class MimicBody {
  constructor(props) {
    this.root = new THREE.Group();
    this.shell = new THREE.Group();
    this.colony = new Colony();
    this.root.add(this.shell);
    this.shell.add(this.colony.mesh);
    this.cutaway = { value: 0 };
    this.colony.mesh.material.uniforms.uCutaway = this.cutaway;
    this.steps = new Footwork();
    this.molt = new Molt(props, this.cutaway, this.colony.mesh, this.steps.limbs);
    this.shell.add(this.molt.group);
    this.fold = 0;
    this.twist = this.bite = this.sense = 0;
    this.tilt = new THREE.Vector2();
    this.grasp = new Grasp(this.colony, props);
    this.arch = 0;
    this.flinch = this.shove = 0;
  }

  update(dt, time, pose, { prey, watch, cutaway, wasSet, scenery, snap, opened, shells, sprayer, contact }) {
    this.flinch = contact?.what === 'dazzled' ? 0.32 : Math.max(0, this.flinch - dt);
    this.shove = contact?.what === 'shoved' ? 0.18 : Math.max(0, this.shove - dt);
    // Let the last pressure on the glass carry into the swallow.
    const swallow = this.grasp.advanceMeal(dt, pose);
    const focus = prey ?? swallow?.target;
    this.cutaway.value = cutaway;
    const form = this.molt.sample(dt, pose);
    const { hz, seam } = form;
    // The last bolt pull or a jet strips a disguise in one tick. Unpack
    // the shell over the first fraction of the catch, even on a new body.
    this.fold = Math.max(pose.set, (wasSet ? 1 : this.fold) - dt * 6.25);
    const out = 1 - THREE.MathUtils.smoothstep(this.fold, 0.03, 0.81);
    const extension = 1 - THREE.MathUtils.smoothstep(this.fold, 0.07, 0.9);
    const speed = Math.hypot(pose.vx, pose.vz);
    const t = time + pose.name * 1.78;
    const grabbing = pose.grip === GRIP.snare || pose.grip === GRIP.grapple;
    const digest = swallow?.hold ?? (pose.grip === GRIP.digest ? 0.56 * Math.abs(Math.sin(t * 7)) : 0);
    this.bite += ((grabbing ? 1 : digest) - this.bite) * ease(grabbing ? 23 : 10, dt);
    const lift = (0.34 + 0.025 * Math.sin(t * 3.1) + this.steps.bob - (swallow?.weight ?? 0)) * out;
    this.root.position.set(pose.x, pose.y ?? 0, pose.z);
    // Turn with the push as the legs come out. Follow the shoulders
    // once the arms attach, including when a corner squeezes the pair.
    const sway = this.grasp.suit?.sway;
    let angle = 0;
    if (focus) angle = Math.atan2(focus.x - pose.x + (sway?.x ?? 0), focus.z - pose.z + (sway?.z ?? 0)) - pose.body;
    else if (pose.job === JOB.spring) angle = speed > 0.25 ? Math.atan2(pose.vx, pose.vz) - pose.body : this.twist;
    if (swallow?.target) this.twist = wrap(this.root.rotation.y - pose.body);
    const yawStep = clamp(wrap(angle - this.twist) * ease(18, dt), -10 * dt, 10 * dt);
    this.twist = wrap(this.twist + yawStep * out);
    const bearing = pose.body + this.twist;
    this.root.rotation.y = bearing;
    const c = Math.cos(bearing), s = Math.sin(bearing);
    const ahead = pose.vx * s + pose.vz * c, across = pose.vx * c - pose.vz * s;
    const room = focus ? Math.hypot(focus.x - pose.x, focus.z - pose.z) - hz : 0;
    const lunge = focus ? clamp((room - 0.55) / 0.48, 0, 1) : 0;
    const { space } = this.grasp;
    space.prepare(pose, focus, scenery, snap, opened, this.fold, shells);
    const rise = space.rise * (0.42 + 0.58 * lunge) * (swallow?.hold ?? 1);
    this.arch += (rise - this.arch) * ease(15, dt);
    this.tilt.lerp(new THREE.Vector2(ahead * 0.03 + lunge * 0.1, across * 0.032), ease(8, dt));
    // Unwind the last stretch along with the tissue on release.
    const reach = focus ? clamp(room - 0.78, -0.42, 0.04) * (swallow?.hold ?? 1)
      : this.shell.position.z * Math.exp(-11 * dt);
    this.shell.position.set(0, lift, reach * out);
    this.shell.rotation.set((this.tilt.x + this.steps.pitch + (swallow?.pitch ?? 0)) * out, 0, (this.steps.roll - this.tilt.y) * out);
    // Keep the feet at the physical position while the shell recoils from light.
    const flinch = Math.sin(Math.PI * this.flinch / 0.32) * out;
    const shove = Math.sin(Math.PI * this.shove / 0.18) * out;
    this.shell.rotation.x += 0.16 * shove - 0.34 * flinch;
    if (pose.reeling) {
      // It rolls like a drunk, with a shudder on top. The last load
      // damps the roll even if spray knocks the hunter backwards.
      const roll = out * (1 - (swallow?.hold ?? 0));
      this.shell.rotation.z += (Math.sin(t * 2.8 + pose.slot) * 0.2 + Math.sin(t * 45) * 0.035) * roll;
      this.shell.rotation.x += Math.sin(t * 2.1 + pose.slot * 2) * 0.11 * roll;
    }

    const joints = this.molt.pose(this.fold, this.bite, speed, t, space.compression);
    this.steps.update(dt, t, pose, bearing, this.shell, this.molt, this.fold, this.bite, space);
    const listen = watch ? Math.atan2(watch.x - pose.x, watch.z - pose.z) - bearing : 0;
    this.sense += (Math.sin(listen) * 0.21 - this.sense) * ease(6, dt);
    const down = watch?.held === HELD.grappled ? kneel(pose, watch) : Number(!!watch?.crouch);
    const tilt = watch ? clamp(1.62 - 0.6 * down - seam - lift - this.arch, -0.19, 0.26) : 0.06;
    this.colony.update(t, { molt: this.molt, joints, limbs: this.steps.limbs, lift, arch: this.arch,
      space, fold: this.fold, extension, swallow,
      ahead, across, lean: this.shell.rotation, bite: this.bite, sense: this.sense, tilt, sprayed: pose.repelled, exposure: pose.exposure, sprayer });
  }

  addTo(scene) { scene.add(this.root, this.grasp.skin.mesh); }
  show(on) {
    if (this.root.visible && !on) {
      this.grasp.reset();
      this.molt.reset();
      this.colony.dry();
      this.steps.reset();
      this.fold = this.twist = this.bite = this.sense = this.arch = 0;
      this.flinch = this.shove = 0;
      this.shell.position.z = 0;
      this.tilt.set(0, 0);
    }
    this.root.visible = on;
  }

  dispose() {
    this.grasp.dispose();
    this.molt.dispose();
    this.colony.mesh.geometry.dispose();
    this.colony.mesh.material.dispose();
  }
}

export class MinerBody {
  constructor(name) {
    const parts = minerParts(name % SUITS.length);
    this.material = objectMaterial();
    this.root = new THREE.Group();
    this.hips = new THREE.Group();
    this.root.add(this.hips);
    this.chest = new THREE.Group();
    this.hips.add(this.chest);
    const mesh = (g, parent, x, y, z) => {
      const m = new THREE.Mesh(g, this.material);
      m.position.set(x, y, z);
      m.layers.enable(1);
      parent.add(m);
      return m;
    };
    // For the arms in front of the lens, which are bent on their own.
    this.sleeves = { forearm: parts.forearm, upperArm: parts.upperArm };
    this.pelvis = mesh(parts.pelvis, this.hips, 0, 0, 0);
    this.pelvis.rotation.order = 'YXZ';
    this.torso = mesh(parts.torso, this.chest, 0, 0, 0);
    this.waist = new Bellows(this.torso);
    this.head = mesh(parts.head, this.torso, 0, 0.566, -0.01);
    this.head.material = objectMaterial();
    this.arms = [-1, 1].map((side) => {
      const upper = mesh(parts.upperArm, this.chest, side * 0.282, 0.447, 0);
      const lower = mesh(parts.forearm, upper, 0, -0.29, 0);
      const hand = mesh(glove(), lower, 0, -0.256, 0);
      hand.scale.x = side;
      const rest = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(side, 0, 1).normalize(), Math.PI);
      hand.quaternion.copy(rest);
      return { upper, lower, hand, rest, grip: gripFrame(side), flex: 0.32, elbow: new Bellows(lower) };
    });
    this.legs = [-1, 1].map((side) => {
      const thigh = mesh(parts.thigh, this.hips, side * HIP, 0, 0);
      const shin = mesh(parts.shin, thigh, 0, -BONE, 0);
      const boot = mesh(parts.boot, shin, 0, -BONE, 0);
      return { side, thigh, shin, boot, ankle: new THREE.Vector3(), sole: new THREE.Quaternion(), pitch: 0, turn: 0, bend: 0, trail: 0,
        knee: new Bellows(shin), toe: new Bellows(boot, tread) };
    });
    this.core = mesh(parts.core, this.torso, 0, -0.015, -0.414);
    this.spray = mesh(parts.sprayer, this.arms[1].lower, 0, 0, 0);
    this.pick = mesh(parts.pick, this.arms[1].lower, 0, 0, 0);
    this.barePick = parts.pick;
    this.stowed = mesh(kitGeometry(KIT.harness), this.torso, 0, 0, 0);
    this.wrench = mesh(kitGeometry(KIT.wrench), this.chest, 0, 0, 0);
    this.plug = mesh(model('repair.plug'), this.root, 0, 0, 0);
    this.lead = mesh(model('repair.lead'), this.plug, 0, 0, 0);
    this.stowed.visible = this.wrench.visible = this.plug.visible = false;
    this.hooks = new Hooks(this.torso, mesh);
    this.scan = mesh(parts.scanner, this.arms[0].lower, 0, 0, 0);
    this.scan.material = objectMaterial({ hinged: true });
    this.scan.material.uniforms.uCutaway = this.material.uniforms.uCutaway;
    for (const { material } of [this, this.head, this.scan]) material.uniforms.uWarm.value = 1;
    this.breath = name * 1.7;
    this.armAngle = new THREE.Euler(0, 0, 0, 'YXZ');
    this.armGoal = new THREE.Quaternion();
    this.resetMotion();
  }
  // A cut can cross a rescue, a change of equipment or a whole room.
  // Keep the same suit, but leave its old grips and footfalls behind.
  resetMotion() {
    this.skid = 0;
    this.faced = this.job = undefined;
    this.turned = 0;
    this.steps = new MinerSteps();
    this.work = new MinerWork();
    this.cell = new CellLift();
    this.pace = this.jog = this.run = 0;
    this.swing = this.rock = this.drive = 0;
    this.crouch = 0;
    this.fall = 0;
    this.knees = 0;
    this.shove = this.shift = 0;
    this.sway = new THREE.Vector3();
    /** How far a pull has dragged this suit off its knees, in the world and then in its own frame. */
    this.haul = new THREE.Vector3();
    this.hauled = new THREE.Vector3();
    this.neck = 0;
    // What the suit's weight adds to a walk, a stop and a turn.
    this.start = new Trail(62, 9.5);
    this.slide = new Trail(62, 9.5);
    this.twist = new Trail(120, 15);
    this.jolt = new Trail(190, 15);
    this.lean = this.twisted = this.bounce = this.lateral = 0;
    this.brake = this.pitch = this.bank = 0;
    this.free = 1;
    this.wind = 0;
    this.balance = undefined;
  }
  dispose() {
    this.material.dispose();
    this.head.material.dispose();
    this.scan.material.dispose();
    this.waist.dispose();
    for (const { hand, elbow } of this.arms) {
      hand.geometry.dispose();
      elbow.dispose();
    }
    for (const { knee, toe } of this.legs) {
      knee.dispose();
      toe.dispose();
    }
  }
  update(dt, time, pose, { cutaway = 0, pullEye, threat, sleeves = false, seen = true, position = pose, scenery, snap, take, hit, wheels, drag, dragged, contact }) {
    this.skid = contact?.what === 'shoved' ? 0.21 : contact?.what === 'wallHit' ? 0 : Math.max(0, this.skid - dt);
    // A paused cut can land halfway through a reach. Give the fresh suit
    // one settling pass so its hands get to the work before the frame holds.
    if (this.job === undefined && dt === 0) dt = 0.25;
    this.torso.visible = this.pelvis.visible = !sleeves;
    this.legs[0].thigh.visible = this.legs[1].thigh.visible = !sleeves;
    const speed = Math.hypot(pose.vx, pose.vz);
    this.pace += (Math.min(speed / 2.6, 1) - this.pace) * ease(13, dt);
    // From a walk, through the usual hurry, to a sprint.
    this.jog += (smoothstep(speed, 1.5, 3) - this.jog) * ease(12, dt);
    this.run += ((pose.sprint ? this.pace : 0) - this.run) * ease(9, dt);
    const forward = -(pose.vx * Math.sin(pose.yaw) + pose.vz * Math.cos(pose.yaw)) / Math.max(0.1, speed);
    const side = (pose.vx * Math.cos(pose.yaw) - pose.vz * Math.sin(pose.yaw)) / Math.max(0.1, speed);
    this.crouch += ((pose.crouch ? 1 : 0) - this.crouch) * ease(10, dt);
    this.fall += ((pose.held === HELD.grappled ? 1 : 0) - this.fall) * ease(6, dt);
    this.knees += ((threat ? kneel(threat, pose) : 0) - this.knees) * ease(7, dt);
    this.root.position.set(position.x, pose.y ?? 0, position.z);
    const hauling = pose.job === JOB.pull;
    // Leaning in to pull puts your own shoulders in front of your eyes. Forearms and gloves are enough.
    // Layer 0 is the eye's. They still cast a shadow.
    for (const { upper } of this.arms) upper.layers[sleeves && hauling ? 'disable' : 'enable'](0);
    if (this.job !== pose.job || hauling) this.site = worksite(pose, scenery, snap);
    // Hold on to them where they are, and not where they knelt down.
    const moved = hauling && this.site && dragged?.(this.site.slot);
    if (moved) this.site = { ...this.site, x: this.site.x + moved.x * 0.8, z: this.site.z + moved.z * 0.8 };
    this.job = pose.job;
    const { cell, work } = this;
    cell.prepare(dt, pose, position, hauling ? null : this.site, take);
    this.hooks.sort(pose, take);
    const site = cell.socket ? null : this.site;
    work.prepare(dt, pose, position, scenery, site, hit, wheels, snap?.actors);
    const lifting = cell.active && pose.held !== HELD.grappled;
    this.#equip(pose, lifting);
    // Turn from the previous pose. Blending two absolute yaws can flip a
    // victim through an entire half-turn if attacked directly from behind.
    const face = threat ? Math.atan2(pose.x - threat.x, pose.z - threat.z) : pose.yaw;
    const busy = !!threat || cell.socket || work.active;
    this.steps.aim(dt, face, pose.vx, pose.vz, threat ? 0 : this.free);
    this.#weigh(dt, pose, face, speed, forward, side, busy);
    if (this.fall < 0.01) this.root.rotation.y = face;
    else this.root.rotation.y += clamp(wrap(face - this.root.rotation.y) * ease(15, dt), -16 * dt, 16 * dt);
    const up = 1 - this.fall, gait = this.pace * up;
    const crouch = this.crouch * up;
    const dip = (0.036 * this.pace + 0.012 * this.jog + 0.014 * this.run) * up;
    this.squeeze = threat?.gripT ?? 0;
    const pressure = smoothstep(this.squeeze, 0.34, 0.94);
    const fight = Math.sin(time * 5.8 + pose.name) * this.fall * (1 - pressure * 0.73);
    this.effort = fight;
    // At rest the weight goes over to one leg, and after a while the other.
    const rest = this.free * (1 - this.pace) * (1 - crouch * 0.7);
    const leg = Math.tanh(2.4 * Math.sin(time * 0.37 + pose.name * 2.1)) * rest;
    this.hips.position.y = 0.879 - 0.33 * crouch - 0.43 * this.knees - dip + fight * 0.021 - cell.drop - work.drop - 0.047 * cell.weight
      + this.bounce - 0.008 * Math.abs(leg) - 0.004 * rest - this.brake;
    // Carry the last contact into the next pose, like the reach of a
    // planted foot. Give at the hips and roll the rest through the ribs.
    this.shift += ((threat ? this.shove : 0) - this.shift) * ease(14, dt);
    this.shove = 0;
    this.sway.set(this.shift, 0, 0).applyQuaternion(this.root.quaternion);
    // Somebody has them by the arms. They go over from the knees, wherever the hunter's grip gives.
    this.haul.lerp(tow.set(threat ? drag?.x ?? 0 : 0, 0, threat ? drag?.z ?? 0 : 0), ease(9, dt));
    this.hauled.copy(this.haul).applyQuaternion(bent.copy(this.root.quaternion).invert());
    this.sway.addScaledVector(this.haul, 0.8);
    // The hips have a heading of their own, and ride over whichever boot is down.
    const veer = this.steps.offset * up, over = this.lateral + 0.036 * leg;
    const back = 0.09 * crouch - (0.018 + 0.32 * this.balance) * rest - 0.35 * this.balance;
    this.hips.position.x = this.shift * 0.75 + this.hauled.x * 0.34 + cell.offset.x + work.offset.x + over * Math.cos(veer) + back * Math.sin(veer);
    this.hips.position.z = this.hauled.z * 0.34 + cell.offset.z + work.offset.z - over * Math.sin(veer) + back * Math.cos(veer);

    // Keep the two phases together. The pelvis leads the step and the loaded ribs follow.
    this.swing += (this.steps.swing * up - this.swing) * ease(34, dt);
    this.drive += (this.steps.drive * up - this.drive) * ease(34, dt);
    this.rock += (this.steps.sway * gait - this.rock) * ease(26, dt);
    const load = this.balance * (3.6 - 1.45 * gait - 0.55 * this.run - 1.4 * crouch);
    const stoop = -this.pitch - crouch * 0.46 + 0.11 * fight - cell.bend - work.bend - load - 0.1 * this.wind * rest;
    // The hip on the side of the lifted boot drops and reaches forward with it.
    const stride = 0.91 * this.swing + 0.41 * this.drive;
    const arch = this.free * (0.072 * (1 - crouch) + 0.035 * this.steps.bob * gait);
    this.pelvis.rotation.set(clamp(stoop * 0.42 + arch, -0.4, 0.1) * up, veer - stride * (0.13 + 0.07 * this.jog),
      0.07 * this.rock + 0.075 * leg);
    this.legs.forEach((leg, i) => {
      const phase = i === 0 ? 1 : -1;
      leg.thigh.position.set(leg.side * HIP, 0, 0).applyEuler(this.pelvis.rotation);
      const x = leg.thigh.position.x - this.knees * 0.12 * phase;
      leg.ankle.set(x - this.hips.position.x, SOLE.ankle - this.hips.position.y, -this.knees * (0.3 + phase * 0.19) - this.hips.position.z);
    });
    this.steps.update(dt, this, pose, cell.offset.z + work.offset.z);
    for (const leg of this.legs) this.#plant(leg);

    const ribs = 0.4 * veer + this.twisted + 0.05 * leg;
    const breath = Math.sin(this.breath) * this.free;
    const counter = 0.99 * this.swing - 0.14 * this.drive;
    this.chest.rotation.set(stoop + this.hauled.z * 0.9 + (0.022 + 0.039 * this.wind) * breath - 0.027 * this.steps.bob * gait * this.jog,
      counter * (0.13 + 0.036 * this.jog + 0.045 * this.run) + 0.115 * fight + cell.turn + work.turn + ribs,
      this.bank - 0.073 * this.rock + 0.042 * this.swing + 0.067 * fight - this.shift * 0.37 - this.hauled.x * 1.05 + work.roll - 0.055 * leg, 'YXZ');
    const brace = Math.sin(Math.PI * this.skid / 0.21) * up;
    this.chest.rotation.x += forward * 0.18 * brace;
    this.chest.rotation.z += side * 0.18 * brace;
    // The ribs turn on top of the belt. Let the spine shorten under the pack on impact,
    // then open again on the in-breath. Give way to the fixed reaches of work and a catch.
    belt.set(0, 0.16 * this.free, 0);
    this.chest.position.copy(belt).applyQuaternion(this.pelvis.quaternion).sub(belt.applyQuaternion(this.chest.quaternion));
    this.chest.position.y += (0.005 + 0.006 * this.wind) * breath + this.jolt.at * 0.65;
    this.hooks.update(dt, this);
    // Whatever the ribs do, the visor points where the miner is looking.
    this.head.rotation.y = -this.chest.rotation.y * 0.8 + (cell.turn + work.turn) * 0.6 - 0.2 * ribs;
    this.head.rotation.z = -this.chest.rotation.z * 0.7 * up;
    // The captive can still look around. The helmet is pinned, visor
    // centre above the neck joint, even when a bot looks at the floor.
    if (threat) this.neck = bitePitch(threat, pose, HELD.grappled) - 0.3;
    const pitch = lerp(pose.pitch, this.neck, this.fall);
    this.head.rotation.x = clamp(pitch - this.chest.rotation.x * (0.8 + 0.12 * this.free), -0.72, 0.8);
    this.head.material.uniforms.uGlow.value = pose.lamp ? 1 : 0;
    // A rescuer can lean over somebody else's lens. The catch can also be hauled
    // clear of it while their boots are still close enough to fade.
    if (pullEye && (hauling || drag?.mine)) {
      const centre = this.head.localToWorld(helmet.copy(this.head.geometry.boundingSphere.center));
      const fade = crowdCutaway(centre.distanceTo(pullEye));
      cutaway = hauling ? Math.max(cutaway, fade) : fade;
    }
    this.material.uniforms.uCutaway.value = cutaway;
    this.head.material.uniforms.uCutaway.value = cutaway;
    this.#work(dt, time, pose, lifting);
    if (seen) this.skin();
  }
  // The suit is heavy. It leans into a start and rocks back from a stop, and the ribs come round
  // after the visor. Hands at work or in a grip need none of this.
  #weigh(dt, pose, face, speed, forward, side, busy) {
    const loose = this.cell.loaded ? 0.65 * Math.min(1, this.cell.weight) : 1;
    this.free += ((busy || pose.held ? 0 : loose) - this.free) * ease(9, dt);
    const { free, steps } = this, gait = this.pace * (1 - this.fall);
    // Approximate rear moment in kg m, divided by the mass above the lower legs. Lift a
    // cell out in front and the same counterbalance carries the shoulders back instead.
    const worn = this.stowed.visible ? 4 * this.stowed.position.z : 0;
    const carried = heft(pose) * 0.4 * this.cell.weight;
    // The straps carry most of what is on a harness down to the belt, so two cells bend the wearer less than they might.
    const hung = this.hooks.weight * 0.17;
    const offset = (22 * 0.21 + worn + hung - carried) / 108 * Math.min(1, free + this.cell.weight);
    const settle = ease(14, dt);
    this.balance = lerp(this.balance ?? offset, offset, settle);
    const surge = this.start.follow(speed * forward, dt);
    const slip = this.slide.follow(speed * side, dt);
    this.brake += (clamp(Math.hypot(this.start.at, this.slide.at) - speed, 0, 4) * 0.014 * free - this.brake) * settle;
    this.lean += (clamp(surge * 0.04, -0.105, 0.17) * free - this.lean) * settle;
    this.bank += (clamp(-slip * 0.04, -0.13, 0.13) * free - 0.1 * side * this.pace - this.bank) * settle;
    // Follow the turn itself, so that passing north is not a spin.
    this.faced ??= face;
    this.turned = (this.turned ?? 0) + wrap(face - this.faced);
    this.faced = face;
    this.twisted = -clamp(this.twist.follow(this.turned, dt) * 0.42, -0.26, 0.26) * free;
    if (steps.landed) this.jolt.speed -= (0.1 + 0.16 * this.jog + 0.22 * this.run) * gait;
    this.jolt.follow(0, dt);
    const ahead = forward > 0 ? forward : forward * 0.45;
    const tip = (0.05 * this.pace + 0.085 * this.jog + 0.13 * this.run) * ahead;
    this.pitch += (tip + this.lean - this.jolt.at * 1.4 - this.pitch) * settle;
    // A walk vaults over the standing leg. Any faster and it sinks onto it, then springs off.
    const rise = steps.bob * lerp(0.017, -0.03 - 0.008 * this.run, this.jog) * gait;
    this.bounce += (rise + this.jolt.at * (1 - this.jog) - this.bounce) * ease(30, dt);
    this.lateral += (steps.sway * (steps.moving ? (0.034 - 0.012 * this.jog) * gait : 0.042 * free) - this.lateral) * ease(steps.moving ? 26 : 12, dt);
    // Out of breath after a sprint.
    this.wind += (this.run > 0.5 ? 0.22 : -0.13) * dt;
    this.wind = clamp(this.wind, 0, 1);
    this.breath += dt * (2.3 + 3.4 * this.wind);
  }

  /** Bend the knee to reach the ankle, then give the boot its own roll and heading. */
  #plant(leg) {
    const { side, thigh, shin, boot, ankle, sole, turn, bend, trail } = leg, up = 1 - this.fall;
    // The knee points between the hips and the toes, and out of the way of the ribs in a crouch.
    const way = (this.steps.offset * up + turn) / 2, splay = side * (0.09 + 0.3 * this.crouch) * up;
    const c = Math.cos(way), s = Math.sin(way);
    pole.set(splay * c - s, 0, -splay * s - c);
    solve(reach.subVectors(ankle, thigh.position), pole, BONE, BONE, thigh.quaternion, shank);
    shin.quaternion.copy(thigh.quaternion).invert().multiply(shank);
    let { pitch } = leg;
    if (trail) {
      // A boot in the air hangs from the shin. In a crouch keep it flatter to clear the floor.
      reach.set(0, -1, 0).applyQuaternion(shank);
      const hang = Math.atan2(-reach.x * Math.sin(turn) - reach.z * Math.cos(turn), -reach.y);
      pitch = lerp(pitch, Math.max(-1.45, hang + 0.1), trail * (1 - 0.63 * this.crouch));
    }
    if (pitch < -bend) {
      // The toe is lowest at `worst`. Closer to that than `clear` it is under the floor. A boot still
      // rolling off goes the nearer way out, and one that is swinging levels off.
      const far = lerp(SOLE.toe, SOLE.ball, bend / -pitch), worst = Math.atan2(far, SOLE.ankle);
      const clear = Math.acos(clamp((ankle.y + this.hips.position.y) / Math.hypot(SOLE.ankle, far), 0, 1)), off = -pitch - worst;
      if (Math.abs(off) < clear) {
        const level = Math.min(0, clear - worst);
        pitch = off > 0 ? lerp(-worst - clear, level, Math.min(1, trail * 4)) : level;
      }
    }
    sole.setFromEuler(rolled.set(pitch, turn, 0));
    boot.quaternion.copy(shank).invert().multiply(sole);
  }

  /** Stretch the rubber over every joint once the pose is settled. Whoever moves a limb later calls it again. */
  skin() {
    bent.copy(this.chest.quaternion).invert();
    waist.copy(this.chest.position).negate().applyQuaternion(bent);
    this.waist.bend(bent.multiply(this.pelvis.quaternion), waist);
    for (const { lower, elbow } of this.arms) elbow.bend(bent.copy(lower.quaternion).invert());
    for (const { shin, knee, toe, bend } of this.legs) {
      knee.bend(bent.copy(shin.quaternion).invert());
      toe.bend(bent.setFromAxisAngle(across, bend));
    }
  }

  /** Whatever this miner has just let go of, where it was in the last frame. */
  release(ore) { return this.core.visible ? this.core : this.hooks.release(ore); }

  makeRoom(space, bracing) {
    if (bracing && this.knees > 0.2) {
      // Reserve the width of both sleeves between the visor and the
      // jaw. Move to the side where there's room to push with the arm.
      this.root.localToWorld(bracePoint.set(0, 1.56 - 0.46 * this.knees, -0.3));
      space.clear(bracePoint, 0.41, 0.065, 'miner');
      this.root.worldToLocal(bracePoint);
      this.shove = clamp(bracePoint.x, -0.21, 0.21) * smoothstep(this.knees, 0.2, 0.8);
    }
    for (const leg of this.legs) {
      // Project at the broad part of the boot and solve back to the hip.
      leg.ankle.z -= 0.043;
      this.hips.localToWorld(leg.ankle);
      space.clear(leg.ankle, 0.157, 0.12, 'miner');
      this.hips.worldToLocal(leg.ankle);
      leg.ankle.z += 0.043;
      this.#plant(leg);
      foldKnee(leg, space);
    }
    if (!bracing) for (const arm of this.arms) tuck(arm, space);
  }

  // Settle which weight is on the pack before posing the body, and fit the grips afterwards.
  #equip(pose, lifting) {
    const draw = pose.job === JOB.draw, pinned = pose.held === HELD.grappled;
    const { work } = this;
    // It takes both hands to work a drill. A broken one hangs from the right, and they mine with the pick.
    const drill = soundTool(pose) === KIT.drill;
    const patch = inUse(pose);
    // Everything but the harness is carried in the hands, where everybody can see whose it is.
    const own = !!pose.kit && pose.kit !== KIT.harness && !work.active && pose.tool !== TOOL.spray && pose.tool !== TOOL.scanner && !draw && pose.job !== JOB.scan && !pose.held;
    this.pick.geometry = drill || own ? toolGeometry(pose) : this.barePick;
    const pickParent = drill ? this.chest : this.arms[1].lower;
    if (this.pick.parent !== pickParent) pickParent.add(this.pick);
    this.core.visible = this.cell.loaded;
    if (this.core.visible) this.core.geometry = this.cell.load;
    this.spray.visible = !pinned && !lifting && !work.active && (pose.tool === TOOL.spray || (draw && pose.jobT > 0.48));
    this.pick.visible = !pinned && !lifting && (work.mining || own || (!work.active && pose.tool === TOOL.pick && pose.job !== JOB.scan));
    this.wrench.visible = !pinned && !lifting && work.active && patch > 0;
    if (this.wrench.visible) this.wrench.geometry = kitGeometry(patch);
    this.plug.visible = this.wrench.visible && work.marks.span > 0;
    this.stowed.visible = !!pose.kit && !((drill || own) && this.pick.visible) && !this.wrench.visible && !(pose.job === JOB.rebuild && pose.kit !== KIT.harness);
    if (this.stowed.visible) {
      this.stowed.geometry = toolGeometry(pose);
      const { at, turn, scale } = STOW[pose.kit];
      this.stowed.position.set(...at);
      this.stowed.rotation.z = turn;
      this.stowed.scale.setScalar(scale);
    }
    this.scan.visible = pose.job === JOB.scan && !pinned;
  }

  #work(dt, time, pose, lifting) {
    const { work } = this;
    const drilling = soundTool(pose) === KIT.drill && this.pick.visible;
    if (lifting) this.cell.pose(this, dt, pose);
    if (drilling) work.drill(this, pose, time, dt);
    if (this.wrench.visible) work.ratchet(this, dt);
    if (this.plug.visible) {
      this.root.worldToLocal(this.plug.position.copy(work.marks.control));
      this.plug.rotation.y = work.marks.yaw - this.root.rotation.y;
      this.lead.scale.z = work.marks.span;
    }
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      if (lifting && side !== this.cell.free) continue;
      if (drilling || this.wrench.visible && (i || work.marks.crimp)) continue;
      if (i && work.mining) work.swing(this, dt);
      else if (work.active && work.marks) work.touch(this, i, dt);
      else if (pose.job === (i ? JOB.spray : JOB.scan)) present(this, pose, side, dt);
      else this.#swingArm(dt, time, pose, i);
    }
    if (this.spray.visible) mount(this.spray, this.arms[1], 1);
    if (this.pick.visible && !drilling) mount(this.pick, this.arms[1], 1, true);
    if (this.scan.visible) {
      mount(this.scan, this.arms[0], -1);
      this.scan.material.uniforms.uOpen.value = pose.jobT;
    }
  }

  // Without a fixed target the whole chain swings from the shoulder, each joint a little later.
  #swingArm(dt, time, pose, i) {
    const { jog, run, wind } = this;
    const arm = this.arms[i], side = i ? 1 : -1;
    const draw = i && pose.job === JOB.draw, pinned = pose.held === HELD.grappled;
    const beat = side * this.swing, drive = side * this.drive;
    const still = this.free * (1 - this.pace), breath = still * Math.sin(this.breath - 0.7);
    const holding = i && (this.spray.visible || this.pick.visible);
    // The shoulder blade slides around the ribs just ahead of the elbow. On the way
    // forward the glove cuts in; it swings wider on the way back to miss the belt.
    const lead = 0.82 * beat + 0.57 * drive, through = 0.82 * drive - 0.57 * beat;
    const loose = pose.held || draw ? 0 : holding ? 0.42 : 1;
    const hang = -0.85 * this.chest.rotation.x;
    let shoulder = hang - 0.04 - 0.2 * jog - 0.13 * run - 1.3 * this.lean + (0.025 + 0.04 * wind) * breath
      + loose * (lead * (0.36 + 0.18 * jog + 0.16 * run) + side * (this.twisted * 0.74 + 0.035));
    let elbow = 0.27 + 0.12 * this.pace + 0.55 * jog + 0.54 * run
      + (i ? 0 : 0.07 * still) + loose * ((0.17 + 0.11 * jog + 0.065 * run) * beat - 0.035 * drive + 0.07 * breath);
    const cross = smoothstep(lead, 0, 0.95), flare = smoothstep(-through, 0, 1) * loose;
    let inward = 0.11 + 0.02 * jog + 0.05 * run + loose * (0.15 * cross + 0.07 * through) - 0.2 * flare;
    let out = 0.15 + 0.055 * jog + 0.055 * run - loose * (0.038 * through + 0.027 * cross) + (0.04 + 0.045 * run) * flare;
    // Open the arms on the way down, then keep the left hand low to catch the weight.
    shoulder = lerp(shoulder, hang + 0.18 + 0.24 * lead, this.crouch);
    elbow = lerp(elbow, 1.45 + 0.11 * side + 0.16 * beat, this.crouch);
    inward = lerp(inward, 0.11 + 0.17 * lead, this.crouch);
    out = lerp(out, 0.31 - 0.08 * through, this.crouch) + 0.56 * this.crouch * (1 - this.crouch);
    // Lead a sidestep with the inside elbow. Check the actual knee in the frame of
    // the ribs too. It can still be high when we duck or turn halfway through a stride.
    const { thigh, shin } = this.legs[i];
    const knee = reach.copy(shin.position).applyQuaternion(thigh.quaternion).add(thigh.position);
    knee.sub(this.chest.position).applyQuaternion(bent.copy(this.chest.quaternion).invert());
    const wide = smoothstep(side * knee.x, 0.16, 0.34);
    const inside = Math.max(0, -side * this.steps.offset) * this.pace;
    const room = 0.8 * inside + wide;
    out += 0.2 * room + (holding ? 0.065 * run + 0.045 * this.crouch : 0);
    elbow += 0.32 * room * (1 - this.crouch);
    inward -= 0.16 * wide * this.crouch;
    if (pose.held && !draw) {
      shoulder = 0.98 + side * Math.sin(time * 7 + pose.name) * 0.18;
      elbow = 0.82 - side * 0.14;
      inward = 0.08;
      out = 0;
    } else if (draw) {
      const raise = smoothstep(pose.jobT, 0.5, 1);
      const aim = clamp(pose.pitch - this.chest.rotation.x, -0.9, 0.65);
      shoulder = -0.65 * Math.sin(Math.PI * pose.jobT) + (0.7 + aim) * raise;
      elbow = 0.24 + pose.jobT * 0.61;
      inward = 0.13 * raise;
      out *= 1 - raise;
    } else if (i && this.pick.visible) {
      // The pick is carried, not swung.
      shoulder = lerp(shoulder, hang + 0.05, 0.35);
      elbow = 1.16 + 0.12 * beat;
    }
    const t = ease(24, dt);
    const lift = (0.005 + 0.009 * wind) * breath + loose * (0.013 * lead + 0.009 * lead * lead);
    arm.upper.position.set(side * (0.282 - 0.006 * lead * lead * loose), 0.447 + lift, -loose * (0.022 * lead + 0.01 * through));
    arm.upper.quaternion.slerp(this.armGoal.setFromEuler(this.armAngle.set(shoulder, side * inward, side * out)), t);
    arm.lower.quaternion.slerp(this.armGoal.setFromEuler(this.armAngle.set(elbow, 0, 0)), t);
    // The cuff turns over late. Keep the palm firmer around a handle.
    const give = holding ? 0.16 : loose;
    this.armAngle.set(give * (-0.075 - 0.16 * through + 0.065 * beat + 0.045 * breath),
      side * give * (0.12 + 0.17 * beat - 0.08 * drive), side * give * (0.045 - 0.11 * through));
    arm.hand.quaternion.slerp(this.armGoal.setFromEuler(this.armAngle).multiply(arm.rest), t);
    const tension = 0.13 - side * this.effort * 0.11, relaxed = 0.4 + 0.14 * jog + 0.1 * run;
    arm.flex += ((pinned ? tension : holding ? 1 : relaxed) - arm.flex) * ease(21, dt);
    curl(arm.hand, arm.flex);
  }
}
