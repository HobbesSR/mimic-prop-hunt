// The things that move: miners, and mimics with their legs out.
import * as THREE from 'three';
import { GRIP, HELD, JOB, KIT, TOOL } from '../core.js';
import { clamp, ease, wrap } from '../session.js';
import { SUITS } from './models.js';
import { formOf } from './shells.js';
import { Molt } from './morph.js';
import { Footwork } from './footwork.js';
import { MinerSteps } from './miner-steps.js';
import { CellLift } from './cell.js';
import { MinerWork, mount, present } from './miner-work.js';
import { worksite } from './worksite.js';
import { Colony } from './colony.js';
import { Grasp } from './grasp.js';
import { curl, foldKnee, glove, gripFrame, minerParts, tuck } from './crew.js';
import { objectMaterial } from './shaders.js';
import { inUse, kitGeometry } from './workshop.js';

const bracePoint = new THREE.Vector3();
const sole = new THREE.Quaternion(), roll = new THREE.Euler(0, 0, 0, 'YXZ');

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

// The arms have to pull the boots out from under the miner before the
// knees can give way. A cart between the two can keep them upright.
export function kneel(hunter, miner) {
  if (!hunter) return 1;
  const gap = Math.hypot(miner.x - hunter.x, miner.z - hunter.z);
  return 1 - THREE.MathUtils.smoothstep(gap, 1, 1.56);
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
  }

  update(dt, time, pose, { prey, watch, cutaway, wasSet, scenery, snap, opened, sprayer }) {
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
    space.prepare(pose, focus, scenery, snap, opened, this.fold);
    const rise = space.rise * (0.42 + 0.58 * lunge) * (swallow?.hold ?? 1);
    this.arch += (rise - this.arch) * ease(15, dt);
    this.tilt.lerp(new THREE.Vector2(ahead * 0.03 + lunge * 0.1, across * 0.032), ease(8, dt));
    // Unwind the last stretch along with the tissue on release.
    const reach = focus ? clamp(room - 0.78, -0.42, 0.04) * (swallow?.hold ?? 1)
      : this.shell.position.z * Math.exp(-11 * dt);
    this.shell.position.set(0, lift, reach * out);
    this.shell.rotation.set((this.tilt.x + this.steps.pitch + (swallow?.pitch ?? 0)) * out, 0, (this.steps.roll - this.tilt.y) * out);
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
    this.torso = mesh(parts.torso, this.chest, 0, 0, 0);
    this.head = mesh(parts.head, this.torso, 0, 0.566, -0.01);
    this.head.material = objectMaterial();
    this.arms = [-1, 1].map((side) => {
      const upper = mesh(parts.upperArm, this.chest, side * 0.282, 0.447, 0);
      const lower = mesh(parts.forearm, upper, 0, -0.29, 0);
      const hand = mesh(glove(), lower, 0, -0.256, 0);
      hand.scale.x = side;
      const rest = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(side, 0, 1).normalize(), Math.PI);
      hand.quaternion.copy(rest);
      return { upper, lower, hand, rest, grip: gripFrame(side), flex: 0.32 };
    });
    this.legs = [-1, 1].map((side) => {
      const thigh = mesh(parts.thigh, this.hips, side * 0.113, 0, 0);
      thigh.rotation.order = 'ZXY';
      const shin = mesh(parts.shin, thigh, 0, -0.38, 0);
      const boot = mesh(parts.boot, shin, 0, -0.38, 0);
      return { thigh, shin, boot, ankle: new THREE.Vector3() };
    });
    this.core = mesh(parts.core, this.torso, 0, -0.015, -0.414);
    this.spray = mesh(parts.sprayer, this.arms[1].lower, 0, 0, 0);
    this.pick = mesh(parts.pick, this.arms[1].lower, 0, 0, 0);
    this.barePick = parts.pick;
    this.stowed = mesh(kitGeometry(KIT.harness), this.torso, 0, 0.22, 0.425);
    this.wrench = mesh(kitGeometry(KIT.wrench), this.chest, 0, 0, 0);
    this.stowed.visible = this.wrench.visible = false;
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
    this.faced = this.job = undefined;
    this.turned = 0;
    this.steps = new MinerSteps();
    this.work = new MinerWork();
    this.cell = new CellLift();
    this.pace = 0;
    this.run = 0;
    this.swing = 0;
    this.crouch = 0;
    this.fall = 0;
    this.knees = 0;
    this.shove = this.shift = 0;
    this.sway = new THREE.Vector3();
    this.neck = 0;
    // What the suit's weight adds to a walk, a stop and a turn.
    this.start = new Trail(62, 9.5);
    this.slide = new Trail(62, 9.5);
    this.twist = new Trail(120, 15);
    this.jolt = new Trail(190, 15);
    this.lean = this.twisted = this.bounce = this.lateral = 0;
    this.free = 1;
    this.wind = 0;
    this.whip = [0, 0];
  }
  dispose() {
    this.material.dispose();
    this.head.material.dispose();
    this.scan.material.dispose();
    for (const { hand } of this.arms) hand.geometry.dispose();
  }
  update(dt, time, pose, { cutaway = 0, threat, sleeves = false, position = pose, scenery, snap, take, hit, wheels }) {
    this.torso.visible = !sleeves;
    this.legs[0].thigh.visible = this.legs[1].thigh.visible = !sleeves;
    this.material.uniforms.uCutaway.value = cutaway;
    this.head.material.uniforms.uCutaway.value = cutaway;
    const speed = Math.hypot(pose.vx, pose.vz);
    this.pace += (Math.min(speed / 2.6, 1) - this.pace) * ease(13, dt);
    this.run += ((pose.sprint ? this.pace : 0) - this.run) * ease(12, dt);
    const forward = -(pose.vx * Math.sin(pose.yaw) + pose.vz * Math.cos(pose.yaw)) / Math.max(0.1, speed);
    const side = (pose.vx * Math.cos(pose.yaw) - pose.vz * Math.sin(pose.yaw)) / Math.max(0.1, speed);
    this.crouch += ((pose.crouch ? 1 : 0) - this.crouch) * ease(10, dt);
    this.fall += ((pose.held === HELD.grappled ? 1 : 0) - this.fall) * ease(6, dt);
    this.knees += ((threat ? kneel(threat, pose) : 0) - this.knees) * ease(7, dt);
    this.root.position.set(position.x, pose.y ?? 0, position.z);
    if (this.job !== pose.job) this.site = worksite(pose, scenery, snap);
    this.job = pose.job;
    const { cell, work } = this;
    cell.prepare(dt, pose, position, this.site, take);
    const site = cell.socket || pose.job === JOB.feed ? null : this.site;
    work.prepare(dt, pose, position, scenery, site, hit, wheels);
    // Turn from the previous pose. Blending two absolute yaws can flip a
    // victim through an entire half-turn if attacked directly from behind.
    const face = threat ? Math.atan2(pose.x - threat.x, pose.z - threat.z) : pose.yaw;
    this.#weigh(dt, pose, face, speed * forward, speed * side, !!threat || cell.active || work.active);
    if (this.fall < 0.01) this.root.rotation.y = face;
    else this.root.rotation.y += clamp(wrap(face - this.root.rotation.y) * ease(15, dt), -16 * dt, 16 * dt);
    const dip = (0.036 * this.pace + 0.035 * this.run) * (1 - this.fall);
    const crouch = this.crouch * (1 - this.fall);
    this.squeeze = threat?.gripT ?? 0;
    const pressure = THREE.MathUtils.smoothstep(this.squeeze, 0.34, 0.94);
    const fight = Math.sin(time * 5.8 + pose.name) * this.fall * (1 - pressure * 0.73);
    this.effort = fight;
    // At rest the weight goes over to one leg, and after a while the other.
    const rest = this.free * (1 - this.pace) * (1 - crouch * 0.7);
    const leg = Math.tanh(2.4 * Math.sin(time * 0.37 + pose.name * 2.1)) * rest;
    this.hips.position.y = 0.879 - 0.35 * crouch - 0.43 * this.knees - dip + fight * 0.021 - cell.drop - work.drop - 0.047 * cell.weight
      + this.bounce - 0.011 * Math.abs(leg) - 0.02 * rest;
    // Carry the last contact into the next pose, like the reach of a
    // planted foot. Give at the hips and roll the rest through the ribs.
    this.shift += ((threat ? this.shove : 0) - this.shift) * ease(14, dt);
    this.shove = 0;
    this.sway.set(this.shift, 0, 0).applyQuaternion(this.root.quaternion);
    this.hips.position.x = this.shift * 0.75 + cell.offset.x + work.offset.x + this.lateral + 0.034 * leg;
    this.hips.position.z = cell.offset.z + work.offset.z;
    this.legs.forEach((leg, i) => {
      const phase = i === 0 ? 1 : -1;
      const x = leg.thigh.position.x - this.knees * 0.12 * phase;
      leg.ankle.set(x - this.hips.position.x, 0.125 - this.hips.position.y, -this.knees * (0.3 + phase * 0.19) - this.hips.position.z);
    });
    this.steps.update(dt, this.root, this.hips, this.legs, pose, this.fall);
    for (const leg of this.legs) this.#plant(leg);
    // The shoulder comes forward with the opposite boot.
    this.swing += (this.steps.swing - this.swing) * ease(34, dt);
    const stoop = -this.pace * 0.09 - this.run * forward * 0.205 - crouch * 0.34 + 0.11 * fight - cell.bend - work.bend + 0.092 * cell.weight
      - this.lean - 0.1 * this.wind * rest;
    this.chest.rotation.set(stoop + (0.009 + 0.024 * this.wind) * this.free * Math.sin(this.breath),
      this.swing * (0.104 + 0.11 * this.run) + 0.115 * fight + cell.turn + work.turn + this.twisted + 0.05 * leg,
      -side * this.pace * 0.13 + this.swing * 0.038 + 0.067 * fight - this.shift * 0.37 + work.roll + this.tilt - 1.15 * this.lateral + 0.062 * leg, 'YXZ');
    // Whatever the ribs do, the visor points where the miner is looking.
    this.head.rotation.y = -this.chest.rotation.y * 0.77 + (cell.turn + work.turn) * 0.6 - 0.23 * (this.twisted + 0.05 * leg);
    this.head.rotation.z = -this.chest.rotation.z * 0.6 * (1 - this.fall);
    // The captive can still look around. The helmet is pinned, visor
    // centre above the neck joint, even when a bot looks at the floor.
    if (threat) this.neck = bitePitch(threat, pose, HELD.grappled) - 0.3;
    const pitch = THREE.MathUtils.lerp(pose.pitch, this.neck, this.fall);
    this.head.rotation.x = clamp(pitch - stoop * 0.8, -0.72, 0.8);
    this.head.material.uniforms.uGlow.value = pose.lamp ? 1 : 0;
    this.#work(dt, time, pose, this.swing);
  }
  // The suit is heavy. It leans into a start and rocks back from a stop,
  // the ribs come round after the visor, and the hips ride over whichever
  // boot is on the floor. Hands at work or in a grip need none of this.
  #weigh(dt, pose, face, along, across, busy) {
    this.free += ((busy || pose.held ? 0 : 1) - this.free) * ease(9, dt);
    const { free, steps } = this;
    const gait = this.pace * free, [left, right] = steps.air;
    this.lean = clamp(this.start.follow(along, dt) * 0.052, -0.17, 0.2) * free;
    this.tilt = clamp(this.slide.follow(across, dt) * -0.04, -0.13, 0.13) * free;
    // Follow the turn itself, so that passing north is not a spin.
    this.faced ??= face;
    this.turned = (this.turned ?? 0) + wrap(face - this.faced);
    this.faced = face;
    this.twisted = -clamp(this.twist.follow(this.turned, dt) * 0.8, -0.36, 0.36) * free;
    if (steps.landed) this.jolt.speed -= (0.12 + 0.5 * this.run) * gait;
    this.jolt.follow(0, dt);
    this.lean -= this.jolt.at * 1.6;
    // A walk rises over the standing leg. A run falls onto it.
    const rise = gait * (1 - this.run) * 0.026 * (Math.max(left, right) - 0.55) + this.run * free * 0.05 * (left + right - 1.1);
    this.bounce += (rise + this.jolt.at - this.bounce) * ease(24, dt);
    this.lateral += ((left - right) * gait * (0.03 - 0.013 * this.run) - this.lateral) * ease(13, dt);
    // Out of breath after a sprint.
    this.wind += (this.run > 0.5 ? 0.22 : -0.13) * dt;
    this.wind = clamp(this.wind, 0, 1);
    this.breath += dt * (2.3 + 3.4 * this.wind);
  }

  /** Bend the knee to reach the ankle, then apply the boot’s own roll and heading. */
  #plant({ thigh, shin, boot, ankle, pitch, turn }) {
    const down = -ankle.y, forward = -ankle.z, across = ankle.x - thigh.position.x;
    const reach = Math.hypot(down, across);
    const bend = Math.acos(Math.min(1, Math.hypot(reach, forward) / 0.76));
    thigh.rotation.set(Math.atan2(forward, reach) + bend, 0, Math.atan2(across, down));
    shin.rotation.x = -2 * bend;
    boot.rotation.set(-thigh.rotation.x - shin.rotation.x, 0, -thigh.rotation.z);
    boot.quaternion.multiply(sole.setFromEuler(roll.set(pitch, turn, 0)));
  }

  makeRoom(space, bracing) {
    if (bracing && this.knees > 0.2) {
      // Reserve the width of both sleeves between the visor and the
      // jaw. Move to the side where there's room to push with the arm.
      this.root.localToWorld(bracePoint.set(0, 1.56 - 0.46 * this.knees, -0.3));
      space.clear(bracePoint, 0.41, 0.065, 'miner');
      this.root.worldToLocal(bracePoint);
      this.shove = clamp(bracePoint.x, -0.21, 0.21) * THREE.MathUtils.smoothstep(this.knees, 0.2, 0.8);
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

  #work(dt, time, pose, swing) {
    const scan = pose.job === JOB.scan, spray = pose.job === JOB.spray;
    const draw = pose.job === JOB.draw, pinned = pose.held === HELD.grappled;
    const lifting = this.cell.active && !pinned;
    const { work } = this;
    const drill = pose.kit === KIT.drill;
    const patch = inUse(pose);
    this.pick.geometry = drill ? kitGeometry(KIT.drill) : this.barePick;
    const pickParent = drill ? this.chest : this.arms[1].lower;
    if (this.pick.parent !== pickParent) pickParent.add(this.pick);
    this.core.visible = this.cell.loaded;
    if (this.core.visible) this.core.geometry = this.cell.load;
    this.spray.visible = !pinned && !lifting && !work.active && (pose.tool === TOOL.spray || (draw && pose.jobT > 0.48));
    this.pick.visible = !pinned && !lifting && (work.mining || (!work.active && pose.tool === TOOL.pick));
    this.wrench.visible = !pinned && !lifting && work.active && patch > 0;
    if (this.wrench.visible) this.wrench.geometry = kitGeometry(patch);
    this.stowed.visible = !!pose.kit && !(drill && this.pick.visible) && !this.wrench.visible;
    if (this.stowed.visible) {
      this.stowed.geometry = kitGeometry(pose.kit);
      this.stowed.rotation.z = pose.kit === KIT.wrench ? -0.22 : pose.kit === KIT.drill ? 0.16 : 0;
    }
    this.scan.visible = scan && !pinned;
    if (lifting) this.cell.pose(this, dt, pose);
    if (drill && this.pick.visible) work.drill(this, pose, time, dt);
    if (this.wrench.visible) work.ratchet(this, dt);
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i], side = i ? 1 : -1;
      if (lifting && side !== this.cell.free) continue;
      if (drill && this.pick.visible || i && this.wrench.visible) continue;
      if (i && work.mining) work.swing(this, dt);
      else if (work.active && work.marks) work.touch(this, i, dt);
      else if (i ? spray : scan) present(this, pose, side, dt);
      else {
        const beat = side * swing;
        const breath = this.free * (1 - this.pace) * Math.sin(this.breath - 0.7);
        // The forearm is the end of the whip: it follows the sleeve through.
        this.whip[i] += (beat - this.whip[i]) * ease(11, dt);
        let shoulder = beat * (0.61 + 0.37 * this.run) - 0.13 - 0.24 * this.run - 2.1 * this.lean + (0.02 + 0.03 * this.wind) * breath;
        let elbow = 0.36 + 0.26 * this.pace + 0.66 * this.run + 0.2 * beat + 0.42 * (this.whip[i] - beat) + 0.9 * Math.max(0, -this.lean)
          + (i ? 0.05 : 0.13) * this.free * (1 - this.pace);
        let inward = 0.08 + 0.13 * this.run + 0.035 * this.free * (1 - this.pace);
        if (pose.held && !(i && draw)) {
          shoulder = 0.98 + side * Math.sin(time * 7 + pose.name) * 0.18;
          elbow = 0.82 - side * 0.14;
        } else if (i && draw) {
          const raise = THREE.MathUtils.smoothstep(pose.jobT, 0.5, 1);
          const aim = clamp(pose.pitch - this.chest.rotation.x, -0.9, 0.65);
          shoulder = -0.65 * Math.sin(Math.PI * pose.jobT) + (0.7 + aim) * raise;
          elbow = 0.24 + pose.jobT * 0.61;
          inward = 0.13 * raise;
        } else if (i && this.pick.visible) {
          elbow = 1.16;
        }
        const t = ease(19, dt);
        arm.upper.position.set(side * 0.282, 0.447 + (0.004 + 0.009 * this.wind) * breath, 0);
        arm.upper.quaternion.slerp(this.armGoal.setFromEuler(this.armAngle.set(shoulder, side * inward, 0)), t);
        arm.lower.quaternion.slerp(this.armGoal.setFromEuler(this.armAngle.set(elbow, 0, 0)), t);
        arm.hand.quaternion.slerp(arm.rest, t);
        const tension = 0.13 - side * this.effort * 0.11;
        const holding = i && (this.spray.visible || this.pick.visible);
        arm.flex += ((pinned ? tension : holding ? 1 : 0.29) - arm.flex) * ease(21, dt);
        curl(arm.hand, arm.flex);
      }
    }
    if (this.spray.visible) mount(this.spray, this.arms[1], 1);
    if (this.pick.visible && !drill) mount(this.pick, this.arms[1], 1, true);
    if (this.scan.visible) {
      mount(this.scan, this.arms[0], -1);
      this.scan.material.uniforms.uOpen.value = pose.jobT;
    }
  }
}
