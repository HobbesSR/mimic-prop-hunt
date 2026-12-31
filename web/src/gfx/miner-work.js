// Set the stance before planting the boots. Once the ribs have turned,
// solve the hands from their marks on the object, in chest coordinates.
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { BLOWS, HELD, JOB, KIT, QUARTERS, TOOL } from '../core.js';
import { clamp, ease, wrap } from '../session.js';
import { atHandle, curl, reach } from './crew.js';
import { contacts, rightLead } from './worksite.js';

const { smoothstep, lerp } = MathUtils;
const up = new Vector3(0, 1, 0);
const blade = new Quaternion().setFromAxisAngle(up, -Math.PI / 2);
const point = new Vector3(), wrist = new Vector3(), overhead = new Vector3();
const facing = new Quaternion(), frame = new Quaternion(), angle = new Euler(0, 0, 0, 'YXZ');

function close(arm, amount, dt) {
  arm.flex += (amount - arm.flex) * ease(23, dt);
  curl(arm.hand, arm.flex);
}

function onGrip(arm, tool, side, pressure, dt) {
  atHandle(point, tool, side).applyQuaternion(tool.quaternion).add(tool.position);
  facing.copy(tool.quaternion).multiply(arm.grip);
  reach(arm, point, facing, side, pressure);
  close(arm, 1, dt);
}

// The wrist is already in the space of the lower sleeve. Remove the
// wrist-to-shaft rotation before attaching a tool to the same bone.
export function mount(tool, arm, side, pick = false) {
  tool.quaternion.copy(arm.hand.quaternion).multiply(frame.copy(arm.grip).invert());
  atHandle(point, tool, side);
  if (pick) {
    // The palm stays put while the tool turns in it. The grip of a wrench is not on its axis, as the shaft of a pick is.
    const { handle } = tool.geometry.userData;
    point.sub(handle).add(overhead.copy(handle).applyQuaternion(blade));
  }
  tool.position.subVectors(arm.hand.position, point.applyQuaternion(tool.quaternion));
  if (pick) tool.quaternion.multiply(blade);
}

// Keep the nozzle on the miner's bearing as the torso rolls. The scanner
// comes up closer to the visor so the operator can read the trace.
export function present(body, pose, side, dt) {
  const spray = side > 0;
  const arm = body.arms[spray ? 1 : 0];
  const kick = spray ? Math.max(0, 1 - 5 * Math.abs(pose.jobT - 0.34)) : 0;
  const pitch = clamp(pose.pitch, -1.22, 1.1);
  const range = spray ? 0.47 - 0.095 * kick : 0.35;
  point.set(side * (spray ? 0.21 : 0.165), 0.41 + Math.sin(pitch) * range, -Math.cos(pitch) * range);
  frame.copy(body.chest.quaternion).invert();
  point.applyQuaternion(frame);
  facing.setFromEuler(angle.set(pitch + kick * 0.06, side * 0.125, -side * 0.05));
  facing.premultiply(frame).multiply(arm.grip);
  reach(arm, point, facing, side, ease(spray ? 49 : 21, dt));
  close(arm, 1, dt);
}

export class MinerWork {
  constructor() {
    this.turn = this.bend = this.roll = this.drop = 0;
    this.offset = new Vector3();
    this.progress = 0;
    this.age = 1;
    this.index = 0;
  }

  prepare(dt, pose, position, scenery, site, hit, wheels, actors) {
    const mining = pose.job === JOB.mine || pose.job === JOB.uproot;
    this.age = hit ? 0 : this.age + dt;
    // The last chip can end the job on the strike itself. Keep the
    // contact through the recoil unless a catch or a tool switch wins.
    const recoil = this.age < 0.22 && pose.tool === TOOL.pick && pose.held !== HELD.grappled && !!this.marks?.strikes;
    const helping = site && pose.job === JOB.assemble ? rightLead(site, pose, actors) : !!wheels?.has(site);
    const hauling = pose.job === JOB.pull;
    if (hauling && site) {
      // Whoever is caught is dragged about, so look again every frame.
      if (this.marks?.haul !== site.slot) this.progress = 0;
      this.marks = contacts(pose.job, site, scenery, position);
      this.site = site;
    } else if ((site !== this.site || this.helping !== helping || this.job !== pose.job) && !recoil) {
      this.site = site;
      this.job = pose.job;
      this.helping = helping;
      this.marks = site && contacts(pose.job, site, scenery, position, helping);
      this.progress = 0;
    }
    this.mining = (mining && !pose.held) || recoil;
    this.active = this.mining || (!pose.held && !!this.marks);
    const blend = ease(17, dt);
    if (!this.active) {
      this.turn *= 1 - blend;
      this.bend *= 1 - blend;
      this.drop *= 1 - blend;
      this.roll *= 1 - blend;
      this.offset.multiplyScalar(1 - blend);
      return;
    }
    const yaw = this.marks?.yaw ?? pose.yaw;
    this.yaw = wrap(yaw - pose.yaw);
    const aim = clamp(this.yaw, -0.82, 0.82);
    let step, drop, bend, roll, twist, across = 0;
    if (this.mining) {
      const progress = pose.jobT * BLOWS;
      if (hit) this.index = hit.b - 1;
      else if (!recoil) this.index = Math.min(BLOWS - 1, Math.floor(progress + 0.0001));
      const bite = clamp(progress - this.index, 0, 1);
      // A short backswing leads a fast, late cut. Let the pick stay put
      // for the first frames of the blow, then kick up out of the cut.
      this.lift = recoil ? 1 - smoothstep(this.age, 0.05, 0.22) : smoothstep(bite, 0, 0.53);
      this.cut = recoil ? 1 - smoothstep(this.age, 0.025, 0.21) : smoothstep(bite, 0.53, 1) ** 1.6;
      const back = this.lift * (1 - this.cut);
      const mark = this.marks?.strikes[this.index];
      const dx = mark ? mark.x - position.x : 0, dz = mark ? mark.z - position.z : 0;
      const depth = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
      const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      this.aim = this.yaw + clamp((0.21 - side) * 1.45, -0.44, 0.69);
      this.angle = clamp(-0.85 + ((mark?.y ?? 1) - 1.06) * 1.55, -1.36, -0.4);
      across = clamp((side - 0.2) * 0.43, -0.16, 0.14);
      const low = mark ? 1 - smoothstep(mark.y, 0.68, 1.04) : 0;
      step = clamp(depth - 0.99 + 0.15 * Math.abs(side - 0.2) + low * 0.065, -0.17, 0.43) + this.cut * 0.04;
      drop = 0.055 - 0.048 * back + 0.043 * this.cut + low * 0.062;
      bend = 0.11 - 0.24 * back + 0.22 * this.cut;
      twist = aim - back * 0.47 + 0.3 * this.cut;
      roll = 0.04 + 0.17 * back - 0.15 * this.cut;
      if (pose.kit === KIT.drill && !pose.broken) {
        this.lift = 0;
        this.cut = 1;
        step = clamp(depth - 0.86 + low * 0.065, -0.17, 0.62);
        drop = 0.065 + low * 0.062;
        bend = 0.22;
        // A root is at their feet, so they lean over the drill.
        if (mark?.y < 0.4) {
          drop += 0.17;
          bend += 0.42;
        }
        twist = aim;
        roll = 0.025;
      }
    } else if (hauling) {
      // Weight back on the heels, with a heave in every breath.
      this.progress += dt;
      this.pull = Math.sin(this.progress * 4.6);
      const { control, support } = this.marks;
      const depth = Math.max(...[control, support].map((p) => Math.hypot(position.x - p.x, position.z - p.z)));
      step = clamp(depth - 0.5 - 0.07 * this.pull, -0.2, 0.42);
      drop = 0.17 + 0.03 * this.pull;
      bend = 0.05 - 0.15 * this.pull;
      twist = aim + 0.05 * this.pull;
      // Their weight goes over the way they swing.
      roll = 0.03 * this.pull + 0.34 * this.yaw;
    } else {
      this.progress += (pose.jobT - this.progress) * blend;
      const { control, wheel, support, crimp } = this.marks;
      if (pose.job === JOB.seal && !helping) {
        wheels?.set(site, -pose.jobT * Math.PI / 2 * (pose.kit === KIT.wrench ? QUARTERS / 2 : QUARTERS));
      }
      if (wheel) {
        if (wheel.valve) {
          // Regrip once per ratchet while the symmetric rim keeps turning.
          const strokes = pose.kit === KIT.wrench ? QUARTERS / 2 : QUARTERS;
          const phase = (pose.jobT * strokes) % 1;
          const release = smoothstep(phase, 0.8, 1);
          this.open = smoothstep(phase, 0, 0.8) * (1 - release);
          control.copy(wheel.radius).applyAxisAngle(wheel.shaft, -Math.PI / 2 * this.open)
            .add(wheel.centre).addScaledVector(wheel.shaft, 0.07 * Math.sin(Math.PI * release));
        } else {
          this.open = 0.5 - 0.5 * Math.cos(this.progress * Math.PI * 2);
          control.copy(wheel.radius).applyAxisAngle(wheel.shaft, wheel.sweep * this.open).add(wheel.centre);
          wheels?.set(site, this.open);
        }
      }
      const depth = Math.max(Math.hypot(position.x - control.x, position.z - control.z),
        Math.hypot(position.x - support.x, position.z - support.z) - 0.07);
      const low = 1 - smoothstep(control.y, 0.65, 1.24);
      this.pull = Math.sin(this.progress * Math.PI * 5);
      // An outstretched crimper lies flat between both wrists and the press.
      step = crimp ? clamp(depth - 1.02, -0.42, 0.68)
        : clamp(depth - (wheel ? 0.49 : 0.65) + low * 0.071, -0.14, 0.68);
      drop = 0.045 + low * (wheel ? 0.22 : 0.13);
      bend = 0.15 + low * 0.51 + 0.068 * this.pull;
      twist = aim + 0.093 * this.pull;
      roll = 0.035 - this.pull * 0.053;
    }
    this.turn = lerp(this.turn, twist, blend);
    this.bend = lerp(this.bend, bend * (pose.crouch ? 0.4 : 1), blend);
    this.drop = lerp(this.drop, pose.crouch ? 0 : drop, blend);
    this.roll = lerp(this.roll, roll, blend);
    this.offset.lerp(point.set(across, 0, -step).applyAxisAngle(up, aim), blend);
  }

  // One hand braces against the housing. The other ratchets the lock or
  // trims a dial. The public stop count never contains the private path.
  touch(body, i, dt) {
    const arm = body.arms[i], side = i ? 1 : -1;
    const mark = i ? this.marks.control : this.marks.support;
    const pull = i ? this.pull : 0;
    const knob = i && this.marks.wheel;
    if (knob) {
      // Point the shaft through the closed glove.
      facing.setFromEuler(angle.set(Math.PI / 2, knob.front, 0));
      facing.multiply(frame.setFromAxisAngle(up, -0.18 + 0.5 * this.open));
      point.set(0.055, 0, 0.092).applyQuaternion(facing).add(mark);
      facing.multiply(arm.grip);
    } else {
      point.set(-0.066 * pull, -0.08 + 0.043 * pull, i ? 0.091 : 0.061);
      point.applyAxisAngle(up, this.marks.yaw).add(mark);
      facing.setFromEuler(angle.set(-0.26, this.marks.yaw, 0.12 * pull - side * 0.21));
    }
    body.chest.worldToLocal(point);
    facing.premultiply(frame.copy(body.root.quaternion).invert());
    facing.premultiply(frame.copy(body.chest.quaternion).invert());
    reach(arm, point, facing, side, knob && this.progress > 0.02 ? 1 : ease(24, dt));
    close(arm, knob ? 1 : i ? 0.76 + 0.12 * pull : 0.24, dt);
  }

  // A powered drill stays seated against the seam. Its two insulated
  // handles determine the wrists while the barrel supplies the vibration.
  drill(body, pose, time, dt) {
    const { chest, pick } = body;
    const target = this.mining && this.marks?.strikes[this.index];
    if (target) {
      body.root.getWorldPosition(overhead);
      const yaw = Math.atan2(overhead.x - target.x, overhead.z - target.z);
      const pitch = Math.atan2(target.y - 1.12, Math.max(0.3, Math.hypot(target.x - overhead.x, target.z - overhead.z) - 0.3));
      facing.setFromEuler(angle.set(Math.PI / 2 + pitch, yaw, Math.sin(time * 83) * 0.007));
      point.copy(pick.geometry.userData.tip).applyQuaternion(facing);
      pick.position.copy(target).sub(point);
      chest.worldToLocal(pick.position);
      pick.quaternion.copy(chest.getWorldQuaternion(frame).invert().multiply(facing));
    } else {
      pick.position.set(0.035, 0.20, -0.39);
      pick.quaternion.setFromEuler(angle.set(Math.PI / 2 - 0.30 + body.swing * 0.018, -0.07, -0.035));
    }
    const pressure = target ? 1 : ease(24, dt);
    onGrip(body.arms[0], pick, -1, pressure, dt);
    onGrip(body.arms[1], pick, 1, pressure, dt);
  }

  ratchet(body, dt) {
    const { wrench, chest, arms } = body;
    const { crimp, yaw } = this.marks;
    facing.setFromEuler(angle.set(crimp ? -Math.PI / 2 : 0, yaw, this.pull * 0.12));
    point.copy(wrench.geometry.userData.tip).applyQuaternion(facing);
    wrench.position.copy(this.marks.control).sub(point);
    chest.worldToLocal(wrench.position);
    wrench.quaternion.copy(chest.getWorldQuaternion(frame).invert().multiply(facing));
    const pressure = crimp ? 1 : ease(24, dt);
    if (crimp) onGrip(arms[0], wrench, -1, pressure, dt);
    onGrip(arms[1], wrench, 1, pressure, dt);
  }

  swing(body, dt) {
    const arm = body.arms[1], { chest, pick } = body;
    const { lift, cut, yaw } = this;
    const target = this.marks?.strikes[this.index];
    // Aim back from the edge. The last part of the stroke belongs to the
    // steel, even while the shoulders are twisting through the follow-through.
    if (target) chest.worldToLocal(point.copy(target));
    else point.set(0.19, 0.18, -0.8);
    facing.setFromEuler(angle.set(this.angle, this.aim, -0.065));
    facing.premultiply(frame.copy(chest.quaternion).invert());
    atHandle(wrist, pick, 1).sub(overhead.copy(pick.geometry.userData.tip).applyQuaternion(blade));
    point.add(wrist.applyQuaternion(facing));
    wrist.set(0.36, 0.29, -0.37).lerp(overhead.set(0.48, 0.8, -0.04), lift);
    wrist.z -= 0.21 * Math.sin(Math.PI * cut);
    wrist.lerp(point, cut);
    frame.setFromEuler(angle.set(0.08 + 0.86 * lift, yaw - 0.22, -0.18)).slerp(facing, cut);
    frame.multiply(arm.grip);
    reach(arm, wrist, frame, 1, cut > 0 ? 1 : ease(35, dt));
    close(arm, 1, dt);
  }
}
