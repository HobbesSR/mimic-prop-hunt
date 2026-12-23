// The mantle holds the upper joints. A planted toe belongs to the floor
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
const swing = 0.46, commit = 0.64;
const direction = new THREE.Vector3();
const pole = new THREE.Vector3();
const swingPlane = new THREE.Quaternion();

function heelAt(heel, joint, toe, width) {
  const x = joint.x - toe.x, z = joint.z - toe.z;
  const stride = Math.min(0.86, 1.54 * width / Math.max(0.001, Math.hypot(x, z)));
  heel.set(toe.x + x * stride, toe.y + width * 0.54, toe.z + z * stride);
}

// Roll up to speed, carry the foot through the middle, then ease into
// contact. A long stride needs room to travel without a faster toe flick.
function flight(t) {
  const ramp = 0.2;
  if (t < ramp) return t * t / (2 * ramp * (1 - ramp));
  if (t > 1 - ramp) return 1 - (1 - t) ** 2 / (2 * ramp * (1 - ramp));
  return (t - 0.5 * ramp) / (1 - ramp);
}

class Limb {
  constructor(site) {
    this.site = site;
    this.joint = new THREE.Vector3();
    this.cuff = Array.from({ length: CUFF }, () => new THREE.Vector3());
    this.tendon = new THREE.Vector3();
    this.bend = new THREE.Vector3();
    this.toe = new THREE.Vector3();
    this.heel = new THREE.Vector3();
    this.sole = new THREE.Vector3();
    this.ground = new THREE.Vector3();
    this.thrust = new THREE.Vector3();
    this.landing = new THREE.Vector3();
    this.active = false;
  }

  // A hatchling grows its feet from the fluted underside.
  native(form, base) {
    const angle = (this.site + 0.5) * Math.PI / 4;
    const x = sin(angle), z = cos(angle);
    this.joint.set(0.13 * x, -0.06, 0.16 * z);
    for (const point of this.cuff) point.copy(this.joint);
    this.tendon.set(form.wide * x, 0.02, form.hz * z);
    const fore = z > 0.7, hind = z < -0.7;
    const reach = 0.35 + 0.41 * (form.hx - 0.30);
    const fan = fore ? 2.36 : hind ? 1.55 : 1;
    this.bend.set(x * reach * fan, hind ? -0.28 : -0.21, z * (0.38 + 0.52 * (form.hz - 0.39)));
    const side = fore ? 0.67 : 0.44;
    this.x = x * (form.hx + side);
    this.z = z * (form.hz + 0.44);
    this.bareX = x * (base.hx + side);
    this.bareZ = z * (base.hz + 0.44);
    this.width = hind ? 0.108 : 0.116;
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

  fit({ form, baseForm, baseShell, nextShell }) {
    const from = !baseShell || baseShell.limbs[this.site];
    const to = nextShell?.limbs[this.site];
    const blend = form.legBlend ?? 0;
    const grown = (from ? 1 - blend : 0) + (to ? blend : 0);
    if (!grown) {
      this.active = false;
      return 0;
    }
    this.x = this.z = this.width = 0;
    if (!baseShell) this.native(form, baseForm);
    else if (from) this.attach(baseShell, form.seam, 1);
    if (to) this.attach(nextShell, form.seam, from ? blend : 1);
    return grown;
  }

  // Other committed landings already own their patch of floor. Make
  // space before the toe comes down so neither planted pad has to slide.
  reserve(limbs) {
    for (const other of limbs) {
      if (other === this || !other.active || other.progress < commit) continue;
      const foot = other.progress === 1 ? other.ground : other.landing;
      const x = this.landing.x - foot.x, z = this.landing.z - foot.z;
      const gap = (this.width + other.width) * 0.9;
      const d2 = x * x + z * z;
      if (d2 >= gap * gap) continue;
      const pressure = gap / Math.max(0.001, Math.sqrt(d2)) - 1;
      this.landing.x += x * pressure;
      this.landing.z += z * pressure;
    }
  }

  step(dt, pose, bearing, turn, gait, molt, compression) {
    const { speed, rate, pivot } = gait;
    const phase = (gait.clock + offset[this.site]) % 1;
    // Each diagonal takes one step towards its final stance. Shed feet
    // open out even where the shell had no leg.
    const foot = molt.nextShell?.limbs[this.site];
    const changing = (molt.shedding || (pose.morph && foot && molt.baseShell !== molt.nextShell)) && speed < 0.01 && Math.abs(turn) < 0.05;
    // Thread the fast-turning diagonal around the planted feet.
    const stride = 1 - (offset[this.site] < 0.5 ? 0.06 : 0.45) * pivot;
    const localX = changing ? (molt.shedding ? this.bareX : foot.toe[0]) : this.x * stride;
    const localZ = changing ? (molt.shedding ? this.bareZ : foot.toe[1]) : this.z * stride;
    const x = pose.x + localX * cos(bearing) + localZ * sin(bearing);
    const z = pose.z + localZ * cos(bearing) - localX * sin(bearing);
    const error = Math.hypot(x - this.ground.x, z - this.ground.z);
    const angle = Math.atan2(this.x - this.joint.x * 0.68, this.z - this.joint.z * 0.68);
    const lift = changing ? pose.jobT > (offset[this.site] < 0.5 ? 0.06 : 0.45) : phase < this.phase;
    this.phase = phase;
    if (!this.active) {
      this.ground.set(x, 0, z);
      if (compression.count) compression.plant(this.ground, this.width, bearing + angle);
      this.progress = 1;
      this.active = true;
      this.azimuth = bearing + angle;
      this.ready = false;
      this.impact = 0;
      this.load = this.echo = 1;
      this.thrust.set(0, 1, 0);
      return;
    }
    this.impact *= Math.exp(-23 * dt);
    if (this.progress >= 1) {
      // Unweight an overextended leg early, but never lift the last
      // support. Keep the request until another foot touches down.
      this.ready ||= lift || (gait.launch && offset[this.site] < 0.5) || error > 0.84;
      if (!this.ready || gait.supports <= gait.anchor) return;
      this.ready = false;
      if (error <= 0.035 && speed <= 0.08) return;
      // A leg braced against a wall has already found its resting
      // place. Measuring from the unconstrained pose makes it dance.
      if (compression.count && speed <= 0.08 && Math.abs(turn) < 0.08) {
        this.landing.set(x, 0, z);
        this.reserve(gait.limbs);
        compression.plant(this.landing, this.width, bearing + angle);
        if (this.landing.distanceTo(this.ground) <= 0.035) return;
      }
      gait.supports--;
      this.duration = changing ? 1 / 5.2 : swing / rate;
      this.progress = 0;
    }

    // Aim for the middle of the next support stroke. A lunge or reversal
    // can change the destination in mid-air. Commit just before contact.
    if (this.progress < commit) {
      const lead = (0.72 - swing * this.progress) / rate;
      const yaw = bearing + clamp(turn * lead, -1.04, 1.04);
      this.aim = yaw + angle;
      this.landing.set(pose.x + localX * cos(yaw) + localZ * sin(yaw) + pose.vx * lead,
        0, pose.z + localZ * cos(yaw) - localX * sin(yaw) + pose.vz * lead);
      this.reserve(gait.limbs);
      if (compression.count) compression.plant(this.landing, this.width, this.aim);
      this.sweep = 0.64 * clamp(turn / 9, -1, 1);
    }
    const dx = this.landing.x - this.ground.x, dz = this.landing.z - this.ground.z;
    const distance = Math.hypot(dx, dz);
    const remaining = Math.max(this.duration * (1 - this.progress), 0.08 * distance);
    const from = flight(this.progress);
    this.progress += (1 - this.progress) * Math.min(1, dt / remaining);
    if (this.progress > 0.999999) {
      this.progress = 1;
      this.impact = 1;
      gait.supports++;
    }
    const to = flight(this.progress);
    const move = (to - from) / (1 - from);
    // Keep the swinging foot outside the hip as it rounds the turn.
    const arc = this.sweep * (1 - to) * move;
    this.azimuth = wrap(this.azimuth + wrap(this.aim - this.azimuth) * move);
    this.ground.x += dx * move - dz * arc;
    this.ground.z += dz * move + dx * arc;
    const height = sin(this.progress * Math.PI);
    const clearance = molt.baseShell ? 1 : lerp(Math.min(1, 0.22 + 1.3 * molt.form.seam), 1, molt.form.legBlend ?? 0);
    this.ground.y = (0.134 + 0.018 * speed + 0.046 * pivot) * clearance * height * (1.28 - 0.28 * height);
  }

  // Carry the sculpted knee plane with the heel as it passes under the
  // hip. Work at the authored lengths near rest. At the limits let soft
  // tissue give along the line of pull instead of locking straight.
  flex(form, seated) {
    const { joint, bend, heel, width } = this;
    const rest = support.set(this.x, -form.seam - 0.34, this.z);
    heelAt(rest, joint, rest, width);
    const length = rest.sub(joint).length();
    const upper = bend.length(), lower = rest.distanceTo(bend);
    const axis = direction.subVectors(heel, joint);
    const span = axis.length();
    if (span < 0.001 || length < 0.001 || upper < 0.001) return;
    rest.divideScalar(length);
    axis.divideScalar(span);
    pole.copy(bend);
    const pull = 1 - smoothstep(rest.dot(axis), 0.61, 0.995);
    bend.projectOnPlane(rest).applyQuaternion(swingPlane.setFromUnitVectors(rest, axis));

    const margin = span > length ? upper + lower - length : length - Math.abs(upper - lower);
    const limit = Math.max(0.001, 0.86 * margin);
    const distance = length + limit * Math.tanh((span - length) / limit);
    const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
    bend.setLength(Math.sqrt(Math.max(0, upper * upper - along * along)));
    bend.addScaledVector(axis, along * span / distance);
    // At a sharp turn the long shin gives before the shoulder. Keep the
    // knee on its side of the body even as the ankle passes underneath.
    bend.lerp(pole, 1 - (1 - 0.9 * pull) * (1 - 0.81 * seated));
  }

  pose(dt, time, pose, bearing, turn, gait, molt, fold, bite, compression) {
    const grown = this.fit(molt);
    if (!grown) return;
    const { form } = molt;
    const spread = 1 + bite * 0.08 + (form.brace ?? 0) * 0.11;
    this.x *= spread;
    this.z *= spread;
    this.step(dt, pose, bearing, turn, gait, molt, compression);
    this.load = lerp(this.load, this.progress === 1 ? 1 : 0, 1 - Math.exp(-33 * dt));
    this.curl = smoothstep(sin(Math.PI * this.progress), 0.19, 0.98) * (1 - this.load);
    // A good landing does not guarantee a clear swing round a corner.
    // Steer the raised pad without walking its anchor along the wall.
    support.copy(this.ground);
    if (compression.count && this.progress < 1) {
      compression.plant(support, this.width, this.azimuth);
      support.sub(this.ground).clampLength(0, 0.117)
        .multiplyScalar(smoothstep(this.ground.y, 0.047, 0.141)).add(this.ground);
    }
    // The stride and swing are relative to the floor. Only the contact
    // going into the inverse transform travels up the shaft with the lift.
    support.y += pose.y ?? 0;
    this.toe.copy(support).applyMatrix4(gait.inverse);
    this.toe.y -= form.seam;
    // Sweep back to this socket in waves, lifting only as the base lands.
    const delay = 0.057 * cos(this.site * 2.4);
    const tuck = grown * (1 - smoothstep(fold - delay, 0.72, 0.94));
    const pad = grown * (1 - smoothstep(fold - delay, 0.6, 0.94));
    const reach = grown * (1 - smoothstep(fold - delay, 0.15, 0.87));
    const coil = Math.sin((1 - reach) * Math.PI);
    const skin = grown * (1 - smoothstep(fold - 0.4 * delay, 0.65, 0.94));
    this.width *= skin;
    for (const point of this.cuff) point.lerp(this.joint, 1 - skin);
    // A landed pad keeps both its point and its bearing. The ankle bends
    // independently as the shoulders turn and the body rides over it.
    const c = cos(this.azimuth), s = sin(this.azimuth);
    this.sole.set(c, 0, -s).transformDirection(gait.inverse);
    this.heel.set(-1.54 * s, 0.54 + this.curl * 0.55, -1.54 * c).multiplyScalar(this.width)
      .add(support).applyMatrix4(gait.inverse);
    this.heel.y -= form.seam;
    // Shear at the foot pulls on the plate while it takes the weight.
    support.set(this.toe.x - this.x, 0, this.toe.z - this.z)
      .clampLength(0, 0.42).multiplyScalar(this.load);
    support.y = this.load + 0.84 * this.impact;
    this.thrust.lerp(support, 1 - Math.exp(-23 * dt));
    this.echo = lerp(this.echo, this.thrust.y, 1 - Math.exp(-15 * dt));
    // The bare shoulders share the wall of the body. Fan them past
    // the cheeks as the foot lifts instead of driving them through it.
    const seated = molt.baseShell ? 0 : 1 - (form.legBlend ?? 0);
    this.bend.y += 0.019 * sin(time * 4 + this.site) + this.ground.y * (0.35 - 0.24 * seated);
    this.bend.x += Math.sign(this.x) * this.ground.y * 0.24 * seated;
    this.flex(form, seated);
    this.bend.multiplyScalar(reach * (1.85 - 0.85 * reach)).add(this.joint);
    this.toe.x = lerp(this.joint.x, this.toe.x, reach);
    this.toe.z = lerp(this.joint.z, this.toe.z, reach);
    const lift = 0.0018 + coil * 0.152 + this.curl * this.width * 0.81;
    this.toe.y = lerp(this.joint.y, this.toe.y + lift, pad);
    // Curl the tip up first and transfer the load to the heel while
    // the lower shell is still settling onto the ground.
    this.heel.x = lerp(this.joint.x, this.heel.x, reach);
    this.heel.z = lerp(this.joint.z, this.heel.z, reach);
    const roll = smoothstep(fold - delay, 0.08, 0.35);
    this.heel.y = lerp(this.joint.y, this.heel.y - this.width * 0.52 * roll, tuck);
    this.tendon.lerp(this.joint, 1 - tuck);
  }
}

export class Footwork {
  constructor() {
    this.limbs = Array.from({ length: SITES }, (_, i) => new Limb(i));
    this.inverse = new THREE.Matrix4();
    this.reset();
  }

  reset() {
    this.heading = undefined;
    this.clock = this.bob = this.pitch = this.roll = 0;
    this.anchor = 1;
    this.pivot = 0;
    for (const leg of this.limbs) leg.active = false;
  }

  // Neighbouring knees share the load when they brush past each other.
  // Solve in shell space first, then let the walls have the last word.
  spread(space, seam) {
    for (const leg of this.limbs) {
      if (!leg.active) continue;
      for (let i = 0; i < leg.site; i++) {
        const other = this.limbs[i];
        if (!other.active) continue;
        const gap = leg.width + other.width;
        const apart = direction.subVectors(leg.bend, other.bend);
        if (apart.lengthSq() >= gap * gap) continue;
        const distance = apart.length();
        const press = Math.min(0.82, 0.48 * (gap - distance) / Math.max(0.001, distance));
        leg.bend.addScaledVector(apart, press);
        other.bend.addScaledVector(apart, -press);
      }
    }
    if (!space.active) return;
    for (const leg of this.limbs) {
      if (!leg.active) continue;
      leg.bend.y += seam;
      leg.bend.applyMatrix4(this.world);
      space.clear(leg.bend, leg.width, 0.19, 'hunter');
      leg.bend.applyMatrix4(this.inverse);
      leg.bend.y -= seam;
    }
  }

  // The shell rides on the last set of contacts. As toes land the hips
  // yield, then push back up while the other diagonal leaves the floor.
  balance(dt) {
    let impacts = 0, up = 0, roll = 0, pitch = 0, feet = 0;
    for (const leg of this.limbs) {
      if (!leg.active) continue;
      const lift = sin(Math.PI * leg.progress);
      feet++;
      up += lift;
      impacts += leg.impact;
      roll += (lift - leg.impact) * leg.x;
      pitch += (lift - leg.impact) * leg.z;
    }
    const spring = 1 - Math.exp(-25 * dt);
    const mean = smoothstep(this.speed + this.pivot, 0.03, 0.86) / Math.max(1, feet);
    this.bob += ((up * 0.092 - impacts * 0.16) * mean - this.bob) * spring;
    this.roll += (roll * -0.29 * mean - this.roll) * spring;
    this.pitch += (pitch * 0.23 * mean - this.pitch) * spring;
  }

  update(dt, time, pose, bearing, shell, molt, fold, bite, space) {
    if (this.heading !== undefined && Math.hypot(pose.x - this.x, pose.z - this.z) > 2) this.reset();
    this.x = pose.x;
    this.z = pose.z;
    const turn = dt > 0 ? wrap(bearing - (this.heading ?? bearing)) / dt : 0;
    this.heading = bearing;
    const pivot = smoothstep(Math.abs(turn), 2.3, 8);
    this.launch = pivot > 0.7 && this.pivot < 0.22;
    if (this.launch) this.clock = 0;
    this.pivot += (pivot - this.pivot) * (1 - Math.exp(-(pivot > this.pivot ? 26 : 8) * dt));
    this.supports = 0;
    let active = 0;
    for (const leg of this.limbs) {
      if (!leg.active) continue;
      active++;
      if (leg.progress === 1) this.supports++;
    }
    this.anchor = Math.max(1, Math.min(this.anchor, Math.floor(active / 2)));
    if (this.launch) this.anchor = Math.max(1, Math.floor(this.supports / 2));
    if (this.pivot < 0.3) this.anchor = 1;
    this.speed = Math.hypot(pose.vx, pose.vz);
    this.rate = Math.min(5.9, 1.7 + this.speed * 0.91 + Math.abs(turn) * 0.5);
    this.clock = (this.clock + dt * this.rate) % 1;
    shell.updateWorldMatrix(true, false);
    this.world = shell.matrixWorld;
    this.inverse.copy(this.world).invert();
    for (const leg of this.limbs) leg.pose(dt, time, pose, bearing, turn, this, molt, fold, bite, space.compression);
    this.spread(space, molt.form.seam);
    this.balance(dt);
  }
}
