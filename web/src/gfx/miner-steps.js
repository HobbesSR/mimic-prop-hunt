import * as THREE from 'three';
import { HELD } from '../core.js';
import { wrap } from '../session.js';

const clamp = THREE.MathUtils.clamp;

// Nobody stands to attention. The feet rest a little apart with the toes
// out, one just ahead of the other, and come back in line to walk.
const APART = 0.026, STAGGER = 0.045, SPLAY = 0.17;

// A planted ankle belongs to the floor until it is time to step again.
export class MinerSteps {
  constructor() {
    this.feet = [0, 1].map(() => ({
      point: new THREE.Vector3(),
      landing: new THREE.Vector3(),
      progress: 1,
      duration: 0, yaw: 0, lift: 0,
    }));
    this.inverse = new THREE.Matrix4();
    this.origin = new THREE.Vector3();
    this.previous = new THREE.Vector3();
    this.local = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.ready = false;
    this.heading = 0;
    this.swing = 0;
    this.clock = 1;
    this.last = 1;
    this.moving = false;
    // How far through the air each boot is, 0 on the floor and 1 at the
    // middle of its step. The rest of the body follows these.
    this.air = [0, 0];
    this.landed = false;
  }

  update(dt, root, hips, legs, pose, fall) {
    for (const leg of legs) {
      leg.pitch = leg.turn = 0;
    }
    this.landed = false;
    if (pose.held === HELD.grappled || fall > 0.01) {
      this.swing = 0;
      this.ready = false;
      this.moving = false;
      this.air.fill(0);
      return;
    }

    root.updateWorldMatrix(true, false);
    this.inverse.copy(root.matrixWorld).invert();
    this.origin.setFromMatrixPosition(root.matrixWorld);
    const distance = this.origin.distanceTo(this.previous);
    const elements = root.matrixWorld.elements;
    const heading = Math.atan2(elements[8], elements[10]);
    const turn = wrap(heading - this.heading);
    if (!this.ready || distance > 2 || Math.abs(turn) > 1.4 || dt > 0.09) {
      for (let i = 0; i < 2; i++) {
        const ankle = legs[i].ankle;
        const out = i === 0 ? -1 : 1;
        this.feet[i].point.set(ankle.x + hips.position.x + out * APART, 0.125, ankle.z + hips.position.z + out * STAGGER / 2)
          .applyMatrix4(root.matrixWorld);
        this.feet[i].progress = 1;
        this.feet[i].yaw = heading - out * SPLAY;
      }
      this.previous.copy(this.origin);
      this.heading = heading;
      this.velocity.set(0, 0, 0);
      this.ready = true;
      this.swing = 0;
      this.clock = 1;
      this.moving = false;
      this.air.fill(0);
      return;
    }

    if (dt > 0) {
      this.velocity.subVectors(this.origin, this.previous).multiplyScalar(1 / dt);
      this.velocity.y = 0;
    }
    this.previous.copy(this.origin);
    this.heading = heading;
    const speed = this.velocity.length();
    const running = THREE.MathUtils.smoothstep(speed, 1.6, 3.5);
    const cadence = Math.min(4.4, 1.6 + speed * 0.56, speed / 0.13);
    const interval = 1 / Math.max(0.1, cadence);
    if (speed > 0.08 && !this.moving) {
      this.local.copy(this.velocity).transformDirection(this.inverse);
      if (Math.abs(this.local.x) > Math.abs(this.local.z)) this.last = this.local.x > 0 ? 0 : 1;
    }
    this.moving = speed > 0.08;

    // At running speed each leg needs more than one step interval to
    // return. Their swings overlap, leaving a short unsupported flight.
    const grounded = this.feet[0].progress === 1 && this.feet[1].progress === 1;
    // A miner reaching over the work plants the lead boot under the
    // forward shoulder. Leave the back foot where it can take the load.
    const front = Math.min(0, hips.position.z * 1.18);
    const ease = 1 - Math.min(1, speed / 0.8);
    const stand = (i) => {
      const out = i === 0 ? -1 : 1;
      return {
        x: legs[i].thigh.position.x + out * APART * ease,
        z: (i === 0 ? front : 0) + out * STAGGER / 2 * ease,
        yaw: heading - out * SPLAY * (0.35 + 0.65 * ease),
      };
    };
    if (speed > 0.08) this.clock += dt * cadence;
    else if (grounded) this.clock = 1;
    let choice = -1;
    if (speed > 0.08 && this.clock >= 1) {
      choice = 1 - this.last;
      if (this.feet[choice].progress < 1) choice = -1;
      else this.clock = Math.min(this.clock - 1, 1);
    } else if (speed <= 0.08 && grounded) {
      let largest = 0.14;
      for (let i = 0; i < 2; i++) {
        this.local.copy(this.feet[i].point).applyMatrix4(this.inverse);
        const at = stand(i);
        const error = Math.hypot(this.local.x - at.x, this.local.z - at.z, wrap(at.yaw - this.feet[i].yaw) * 0.33);
        if (error > largest) {
          largest = error;
          choice = i;
        }
      }
    }
    if (choice >= 0) {
      const foot = this.feet[choice];
      const supportTime = Math.min(interval * 1.1, 0.48 / Math.max(speed, 0.01));
      foot.duration = speed > 0.08 ? clamp(2 * interval - supportTime, 0.25, 0.7) : 0.25;
      foot.landing.copy(foot.point);
      foot.progress = 0;
      foot.lift = 0.074 + 0.048 * Math.min(1, speed / 1.6) + 0.112 * running;
      this.last = choice;
    }

    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      if (foot.progress < 1) {
        const remaining = (1 - foot.progress) * foot.duration, at = stand(i);
        if (foot.progress < 0.65) {
          const lead = speed > 0.08 ? Math.min(0.24, speed * interval * 0.45) : 0;
          foot.landing.set(at.x, 0.125, at.z).applyMatrix4(root.matrixWorld);
          foot.landing.addScaledVector(this.velocity, remaining + (speed > 0.001 ? lead / speed : 0));
        }
        const before = foot.progress;
        foot.progress = Math.min(1, before + dt / foot.duration);
        const from = before * before * (3 - 2 * before);
        const to = foot.progress * foot.progress * (3 - 2 * foot.progress);
        const weight = (to - from) / Math.max(0.000001, 1 - from);
        foot.point.lerp(foot.landing, weight);
        foot.yaw += wrap(at.yaw - foot.yaw) * weight;
        if (foot.progress === 1) this.landed = true;
      }
      this.air[i] = Math.sin(Math.PI * foot.progress);
    }

    // Yield a little at the hips and let the sole travel if the rig would
    // otherwise have to stretch beyond its two equal 0.38 m segments.
    const baseHeight = hips.position.y;
    let height = baseHeight;
    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      const lift = this.air[i] * foot.lift;
      // Roll off the toe. The heel leads on the way down, then the
      // whole sole keeps the heading it landed at until the next step.
      legs[i].pitch = lift * (-3.9 + 6.2 * THREE.MathUtils.smoothstep(foot.progress, 0.46, 0.84));
      legs[i].turn = clamp(wrap(foot.yaw - heading), -0.62, 0.62);
      this.local.copy(foot.point).applyMatrix4(this.inverse);
      const down = Math.max(0, baseHeight - 0.06 - 0.125 - lift);
      const limit = Math.min(0.43, Math.sqrt(Math.max(0, 0.755 ** 2 - down ** 2)));
      let x = this.local.x - hips.position.x - legs[i].thigh.position.x;
      let z = this.local.z - hips.position.z;
      const length = Math.hypot(x, z);
      if (length > limit) {
        x *= limit / length;
        z *= limit / length;
      }
      this.local.x = x + hips.position.x + legs[i].thigh.position.x;
      this.local.z = z + hips.position.z;
      // Keep the knees on their own sides when turning or sidestepping.
      if (i === 0) this.local.x = Math.min(this.local.x, hips.position.x - 0.06);
      else this.local.x = Math.max(this.local.x, hips.position.x + 0.06);
      x = this.local.x - hips.position.x - legs[i].thigh.position.x;
      const reach = Math.hypot(x, z);
      height = Math.min(height, 0.125 + lift + Math.sqrt(Math.max(0, 0.755 ** 2 - reach ** 2)));
      // Correct the anchor too, so a constrained boot does not spring back.
      this.local.y = 0.125;
      foot.point.copy(this.local).applyMatrix4(root.matrixWorld);
      legs[i].ankle.set(this.local.x - hips.position.x, 0.125 + lift - baseHeight,
        this.local.z - hips.position.z);
    }
    hips.position.y = height;
    for (const leg of legs) leg.ankle.y += baseHeight - height;
    const lead = legs[1].ankle.z - legs[0].ankle.z;
    this.swing = clamp(lead * 1.88, -1, 1) * Math.min(1, speed / 1.6);
  }
}
