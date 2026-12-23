// The mantle holds the upper joints. A planted toe belongs to the mine
// until that leg lifts, even while the shell pitches and yaws above it.
import * as THREE from 'three';
import { clamp, lerp, wrap } from '../session.js';
import { CUFF, SITES, follow } from './sockets.js';

const { smoothstep } = THREE.MathUtils;
const { sin, cos } = Math;
const support = new THREE.Vector3();
// Stagger the two supporting diagonals. Even the cradle's three feet
// (0, 3, 6) have at least one grounded throughout the stride.
const offset = [0, 0.54, 0.11, 0.57, 0.04, 0.56, 0.17, 0.62];
const swing = 0.46;

class Limb {
  constructor(site) {
    this.site = site;
    this.joint = new THREE.Vector3();
    this.cuff = Array.from({ length: CUFF }, () => new THREE.Vector3());
    this.tendon = new THREE.Vector3();
    this.bend = new THREE.Vector3();
    this.toe = new THREE.Vector3();
    this.ground = new THREE.Vector3();
    this.start = new THREE.Vector3();
    this.landing = new THREE.Vector3();
    this.active = false;
  }

  // A hatchling grows its feet from the fluted underside.
  native(form) {
    const angle = (this.site + 0.5) * Math.PI / 4;
    const x = sin(angle), z = cos(angle);
    this.joint.set(0.13 * x, -0.06, 0.16 * z);
    for (const point of this.cuff) point.copy(this.joint);
    this.tendon.set(form.wide * x, 0.02, form.hz * z);
    this.bend.set(0.28 * x, -0.17, 0.27 * z);
    this.x = x * (form.hx + 0.44);
    this.z = z * (form.hz + 0.44);
    this.width = 0.125;
  }

  attach(shell, seam, weight) {
    const leg = shell.limbs[this.site];
    this.joint.lerp(follow(support, leg.joint, shell.parts, seam), weight);
    for (let i = 0; i < CUFF; i++) {
      const point = follow(support, leg.cuff[i], shell.parts, seam);
      this.cuff[i].lerp(point, weight);
    }
    this.tendon.lerp(follow(support, leg.tendon, shell.parts, seam), weight);
    this.bend.lerp(support.fromArray(leg.bend), weight);
    this.x = lerp(this.x, leg.toe[0], weight);
    this.z = lerp(this.z, leg.toe[1], weight);
    this.width = lerp(this.width, leg.girth, weight);
  }

  fit({ form, baseShell, nextShell }) {
    const from = !baseShell || baseShell.limbs[this.site];
    const to = nextShell?.limbs[this.site];
    const blend = form.legBlend ?? 0;
    const grown = (from ? 1 - blend : 0) + (to ? blend : 0);
    if (!grown) {
      this.active = false;
      return 0;
    }
    this.x = this.z = this.width = 0;
    if (!baseShell) this.native(form);
    else if (from) this.attach(baseShell, form.seam, 1);
    if (to) this.attach(nextShell, form.seam, from ? blend : 1);
    return grown;
  }

  step(dt, pose, bearing, turn, gait, molt) {
    const { speed } = gait;
    const phase = (gait.clock + offset[this.site]) % 1;
    // While copying in place each diagonal makes one deliberate step
    // into the new stance. Finish before the last plate turns to paint.
    const foot = molt.nextShell?.limbs[this.site];
    const changing = pose.morph && foot && molt.baseShell !== molt.nextShell && speed < 0.01 && Math.abs(turn) < 0.05;
    const localX = changing ? foot.toe[0] : this.x, localZ = changing ? foot.toe[1] : this.z;
    const x = pose.x + localX * cos(bearing) + localZ * sin(bearing);
    const z = pose.z + localZ * cos(bearing) - localX * sin(bearing);
    const error = Math.hypot(x - this.ground.x, z - this.ground.z);
    const lift = changing ? molt.phase > (offset[this.site] < 0.5 ? 0.06 : 0.45) : phase < this.phase;
    this.phase = phase;
    if (!this.active || error > 1.6) {
      this.ground.set(x, 0, z);
      this.progress = 1;
      this.active = true;
      return;
    }
    if (this.progress >= 1) {
      if (!lift || (error <= 0.035 && speed <= 0.08)) return;
      // Land ahead of the body so the next support stroke straddles the hip.
      const lead = 0.72 / gait.rate;
      const yaw = bearing + clamp(turn * lead, -0.79, 0.79);
      this.start.copy(this.ground);
      this.landing.set(pose.x + localX * cos(yaw) + localZ * sin(yaw) + pose.vx * lead,
        0, pose.z + localZ * cos(yaw) - localX * sin(yaw) + pose.vz * lead);
      this.progress = changing ? 0 : Math.min(1, phase / swing);
    } else {
      this.progress = Math.min(1, this.progress + dt * (changing ? 5.2 : gait.rate / swing));
    }
    this.ground.lerpVectors(this.start, this.landing, smoothstep(this.progress, 0.06, 0.94));
    this.ground.y = (0.116 + 0.018 * speed) * sin(this.progress * Math.PI);
  }

  pose(dt, time, pose, bearing, turn, gait, molt, fold, bite, space) {
    const grown = this.fit(molt);
    if (!grown) return;
    const { form } = molt;
    const spread = 1 + bite * 0.08 + (form.brace ?? 0) * 0.11;
    this.x *= spread;
    this.z *= spread;
    this.step(dt, pose, bearing, turn, gait, molt);
    this.toe.copy(this.ground);
    if (space.active) space.clear(this.toe, this.width * 0.88, 0.19, 'hunter');
    this.toe.applyMatrix4(gait.inverse);
    this.toe.y -= form.seam;
    // Sweep back to this socket in waves, lifting only as the base lands.
    const delay = 0.057 * cos(this.site * 2.4);
    const tuck = grown * (1 - smoothstep(fold - delay, 0.73, 0.94));
    const reach = grown * (1 - smoothstep(fold - delay, 0.15, 0.87));
    const flex = 0.019 * sin(time * 4 + this.site) + this.ground.y * 0.78;
    const skin = grown * (1 - smoothstep(fold - 0.4 * delay, 0.59, 0.91));
    this.width *= skin;
    for (const point of this.cuff) point.lerp(this.joint, 1 - skin);
    this.bend.y += flex;
    this.bend.x += (this.toe.x - this.x) * 0.23;
    this.bend.z += (this.toe.z - this.z) * 0.23;
    this.bend.multiplyScalar(reach).add(this.joint);
    if (space.active) {
      this.bend.y += form.seam;
      this.bend.applyMatrix4(gait.world);
      space.clear(this.bend, this.width, 0.19, 'hunter');
      this.bend.applyMatrix4(gait.inverse);
      this.bend.y -= form.seam;
    }
    this.toe.x = lerp(this.joint.x, this.toe.x, reach);
    this.toe.z = lerp(this.joint.z, this.toe.z, reach);
    this.toe.y = lerp(this.joint.y, this.toe.y + 0.0018, tuck);
    this.tendon.lerp(this.joint, 1 - tuck);
  }
}

export class Footwork {
  constructor() {
    this.limbs = Array.from({ length: SITES }, (_, i) => new Limb(i));
    this.inverse = new THREE.Matrix4();
    this.clock = 0;
  }

  reset() {
    this.heading = undefined;
    for (const leg of this.limbs) leg.active = false;
  }

  update(dt, time, pose, bearing, shell, molt, fold, bite, space) {
    const turn = dt > 0 ? wrap(bearing - (this.heading ?? bearing)) / dt : 0;
    this.heading = bearing;
    this.speed = Math.hypot(pose.vx, pose.vz);
    this.rate = Math.min(5.5, 1.7 + this.speed * 0.91 + Math.abs(turn) * 0.3);
    this.clock = (this.clock + dt * this.rate) % 1;
    shell.updateWorldMatrix(true, false);
    this.world = shell.matrixWorld;
    this.inverse.copy(this.world).invert();
    for (const leg of this.limbs) leg.pose(dt, time, pose, bearing, turn, this, molt, fold, bite, space);
  }
}
