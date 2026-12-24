// Where a miner's boots go, and what that asks of the hips. A planted boot belongs to the floor. It
// lands on the heel, lies flat, then rolls up over the ball of the foot, which is what lets a short
// leg in a stiff suit push off from well behind the hip.
import * as THREE from 'three';
import { HELD } from '../core.js';
import { ease, wrap } from '../session.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const { sin, cos, hypot, min, max, abs, PI } = Math;

/** The boot, measured from the ankle: how high that is, and how far to the heel, the ball and the toe. */
export const SOLE = { ankle: 0.125, heel: 0.1, ball: 0.083, toe: 0.19 };
/** As straight as a leg goes. */
const LEG = 0.752;
/** The most the hips give before a boot is let slide. */
const GIVE = 0.075;
/** Past this much the boot is better lifted, if the other one is ready. */
const EASY = 0.025;
/** How far a boot tips onto its heel, in radians, before a miner backing away lets go of it. */
const TIP = 0.35;
// Nobody stands to attention. The feet rest a little apart with the toes out, one just ahead of the
// other, and come back in line to walk.
const APART = 0.139, STAGGER = 0.05, SPLAY = 0.19;
/** How far the hips lag behind the visor before the feet come round, and how far they ever can. */
const PATIENCE = 0.72, TWIST = 1.05;

/** Where the ankle goes as the boot rolls: up onto the ball of the foot below zero, back on the heel above. */
export function roll(pitch) {
  const { ankle, heel, ball } = SOLE, t = abs(pitch), c = cos(t), s = sin(t);
  return pitch < 0 ? { ahead: ball * (1 - c) + ankle * s, height: ankle * c + ball * s }
    : { ahead: heel * (c - 1) - ankle * s, height: ankle * c + heel * s };
}

// In the plane of the sole the ankle runs on a circle around the heel or the ball.
// The nearest it can get to the hip is directly above that pivot along the leg.
// Beyond that angle, more roll would push the hips down again.
function closestRoll(back, height) {
  const pivot = back > 0 ? SOLE.ball : SOLE.heel;
  const angle = Math.atan2(pivot, SOLE.ankle) + Math.atan2(abs(back) - pivot, height);
  return -Math.sign(back) * min(3 * abs(back), angle);
}

/** The timing of a stride. A slow walk always has a boot down. By the usual pace both leave the floor. */
function timing(speed, along, crouch) {
  // Creep in short steps. Take the next boot off the floor after the first one lands.
  const beat = (1 - 0.22 * crouch) / max(0.1, min(1.15 + 0.62 * speed - 0.03 * speed * speed, speed / 0.13));
  // No longer than the leg can cover with the boot still down. Going sideways there is no roll to help.
  const reach = lerp(0.65, 0.66, smoothstep(speed, 1.6, 3.2)) + 0.05 * smoothstep(speed, 3.3, 4.7);
  const span = min(1.17 * beat * speed, reach) * lerp(0.76, 1, along);
  return { beat, span, flight: clamp(2 * beat - span / max(speed, 0.01), 0.24, 0.62) };
}

export class MinerSteps {
  constructor() {
    this.feet = [0, 1].map(() => ({
      // The ankle over the floor. Down, it is where the ankle stands with the sole flat.
      point: new THREE.Vector3(), landing: new THREE.Vector3(),
      progress: 1, duration: 0, yaw: 0, lift: 0,
      // How the boot left the floor, and how it means to come back to it.
      height: SOLE.ankle, pitch: 0, bend: 0, strike: 0, since: 1, spent: false,
    }));
    this.inverse = new THREE.Matrix4();
    this.origin = new THREE.Vector3();
    this.previous = new THREE.Vector3();
    this.local = new THREE.Vector3();
    this.hip = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.ready = false;
    this.heading = 0;
    this.clock = 1;
    this.last = 1;
    this.moving = false;
    // How far through the air each boot is, 0 on the floor and 1 at the middle of its step.
    this.air = [0, 0];
    this.landed = false;
    // Swing peaks with the right leg back. Drive peaks a quarter stride earlier, as it pushes
    // past the other leg. Both reverse when backing up. Sway always goes over the standing boot.
    this.swing = this.drive = this.sway = this.bob = 0;
    // The way the hips face, from the way the miner looks, and where they are going.
    this.hips = this.offset = this.goal = 0;
    this.turning = this.backing = false;
    this.wait = 0;
    // How far the hips have sunk to keep a boot within reach, and how far sideways of them we go.
    this.give = this.cross = 0;
  }

  /**
   * Which way the hips face. They turn partway toward the way the miner goes, so that a sidestep is
   * a stride, and stand still for a glance. `loose` is 0 for work that needs them square.
   */
  aim(dt, look, vx, vz, loose) {
    if (!this.ready) this.hips = look;
    const speed = hypot(vx, vz), off = wrap(look - this.hips);
    let goal = look, quick = 11;
    if (speed > 0.25) {
      const way = wrap(Math.atan2(-vx, -vz) - look);
      this.backing = abs(way) > (this.backing ? 1.65 : 1.95);
      const lead = this.backing ? wrap(way - PI) : way;
      goal += clamp(lead * 0.66, -0.98, 0.98) * loose * smoothstep(speed, 0.25, 1.1);
      this.turning = false;
      this.wait = 0;
    } else {
      this.wait = abs(off) > 0.2 ? this.wait + dt : 0;
      if (abs(off) > PATIENCE * loose || this.wait > 0.65) this.turning = true;
      else if (abs(off) < 0.03) this.turning = false;
      if (!this.turning) goal = this.hips;
      quick = 7.5;
    }
    const before = this.hips;
    this.hips += clamp(wrap(goal - this.hips) * ease(lerp(26, quick, loose), dt), -11 * dt, 11 * dt);
    // A quick look over the shoulder drags them round.
    this.hips = look - clamp(wrap(look - this.hips), -TWIST, TWIST);
    this.spin = dt > 0 ? wrap(this.hips - before) / dt : 0;
    this.offset = wrap(this.hips - look);
    this.goal = wrap(goal - look);
  }

  #reset(root, heading) {
    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i], out = i ? 1 : -1;
      foot.point.copy(this.#across(out * APART, out * STAGGER / 2, this.offset)).applyMatrix4(root.matrixWorld);
      Object.assign(foot, { progress: 1, strike: 0, since: 1, pitch: 0, bend: 0, yaw: heading + this.offset - out * SPLAY });
    }
    this.previous.copy(this.origin);
    this.heading = heading;
    this.velocity.set(0, 0, 0);
    this.ready = true;
    this.give = this.cross = 0;
    this.swing = this.drive = this.sway = this.bob = 0;
    this.clock = 1;
    this.moving = false;
    this.air.fill(0);
  }
  /** A spot beside the miner, turned with the hips. */
  #across(x, z, yaw) { return this.local.set(x * cos(yaw) + z * sin(yaw), SOLE.ankle, z * cos(yaw) - x * sin(yaw)); }

  update(dt, body, pose, reach) {
    const { root, legs, fall } = body;
    for (const leg of legs) leg.pitch = leg.turn = leg.bend = leg.trail = 0;
    this.landed = false;
    if (pose.held === HELD.grappled || fall > 0.01) {
      this.swing = this.drive = this.sway = this.bob = 0;
      this.ready = this.moving = false;
      this.air.fill(0);
      return;
    }

    root.updateWorldMatrix(true, false);
    this.inverse.copy(root.matrixWorld).invert();
    this.origin.setFromMatrixPosition(root.matrixWorld);
    const elements = root.matrixWorld.elements, heading = Math.atan2(elements[8], elements[10]);
    if (!this.ready || this.origin.distanceTo(this.previous) > 2 || abs(wrap(heading - this.heading)) > 2.4 || dt > 0.09) {
      this.#reset(root, heading);
    } else {
      if (dt > 0) {
        this.local.subVectors(this.origin, this.previous).multiplyScalar(1 / dt).setY(0);
        // A stop is sudden. Everything else may be a hitch between two snapshots.
        this.velocity.lerp(this.local, this.local.lengthSq() < 0.01 ? 1 : ease(38, dt));
      }
      this.previous.copy(this.origin);
      this.heading = heading;
      this.#walk(dt, body, heading, reach);
    }
    this.#stand(dt, body, heading);
  }

  #walk(dt, { root, hips, legs, crouch }, heading, reach) {
    const { feet, velocity } = this, speed = velocity.length(), moving = speed > 0.08;
    const running = smoothstep(speed, 1.6, 3.4);
    // Lead with the boot on the side that we are going.
    const across = moving ? (velocity.x * cos(heading + this.offset) - velocity.z * sin(heading + this.offset)) / speed : 0;
    const { beat, span, flight } = timing(speed, 1 - across * across, crouch);
    // A sidestep can stop with both legs crossed. Give them time to untangle.
    this.cross = max(abs(across), this.cross * Math.exp(-7 * dt));
    const grounded = feet.every(foot => foot.progress === 1);
    const first = moving && !this.moving && grounded;
    if (moving && !this.moving) {
      if (grounded) {
        // The boots start side by side, halfway through a normal swing. Start the
        // arms there too, or the first glove pumps forwards with the wrong knee.
        if (abs(across) > 0.5) this.last = across > 0 ? 0 : 1;
        this.clock = 1 + flight / (2 * beat);
      } else {
        // A step taken during a turn can already be on the way down. Count it as
        // the lead step so this boot doesn't take off twice and leave both in the air.
        const lead = feet[this.last];
        this.clock = clamp((flight - (1 - lead.progress) * lead.duration) / beat, 0, 1);
      }
    }
    this.moving = moving;
    const settle = 1 - min(1, speed / 0.8);
    // A miner reaching over the work plants the lead boot under the forward shoulder. Leave the back
    // foot where it can take the load.
    const front = min(0, reach * 1.18);
    const stand = (i) => {
      const out = i ? 1 : -1;
      return { x: out * lerp(lerp(0.098, 0.078, running), APART, settle), z: (i ? 0 : front) + out * STAGGER / 2 * settle,
        yaw: heading + this.goal - out * SPLAY * (0.3 + 0.7 * settle) };
    };

    let choice = -1;
    if (moving) {
      this.clock += dt / beat;
      const next = 1 - this.last;
      // Out of leg, so the push is over, whatever the clock says.
      if ((this.clock >= 1 || feet[next].spent) && feet[next].progress === 1) {
        choice = next;
        this.clock = this.clock >= 1 ? min(this.clock - 1, 1) : 0;
      }
    } else {
      if (grounded) this.clock = 1;
      let largest = 0.13;
      // Turning on the spot opens with the boot on the inside of the turn.
      const inside = this.goal - this.offset > 0 ? 0 : 1;
      if (grounded) for (let i = 0; i < 2; i++) {
        this.local.copy(feet[i].point).applyMatrix4(this.inverse);
        const { x, z } = this.local, at = stand(i), goal = this.#across(at.x, at.z, this.goal);
        const error = hypot(x - goal.x, z - goal.z, wrap(at.yaw - feet[i].yaw) * 0.33) * (i === inside ? 1.25 : 1);
        if (error > largest) [largest, choice] = [error, i];
      }
    }
    if (choice >= 0) {
      const foot = feet[choice], leg = legs[choice];
      foot.duration = !moving ? lerp(0.32, 0.2, smoothstep(abs(this.goal - this.offset) + abs(this.spin) * 0.12, 0.5, 1.3))
        : first ? flight / 2 : flight;
      // Take it from where the push has left it.
      const rolled = roll(foot.pitch);
      foot.point.x -= sin(foot.yaw) * rolled.ahead;
      foot.point.z -= cos(foot.yaw) * rolled.ahead;
      Object.assign(foot, { progress: 0, spent: false, striding: moving, height: rolled.height, from: foot.pitch, curl: foot.bend });
      foot.landing.copy(foot.point);
      foot.lift = moving ? 0.045 + 0.105 * smoothstep(speed, 0.9, 3.1) + 0.13 * smoothstep(speed, 2.9, 4.7) : 0.055;
      leg.bend = foot.bend;
      this.last = choice;
    }

    for (let i = 0; i < 2; i++) {
      const foot = feet[i];
      foot.since += dt;
      if (foot.progress < 1) {
        const remaining = (1 - foot.progress) * foot.duration, at = stand(i);
        if (foot.progress < 0.72) {
          // Commit the heel and its bearing together on the way down.
          const ahead = moving ? -(velocity.x * sin(foot.yaw) + velocity.z * cos(foot.yaw)) / speed : 0;
          foot.strike = ahead * lerp(0.38, 0.1, smoothstep(speed, 1.2, 4.6)) * min(1, speed);
          foot.strike *= lerp(1, ahead < 0 ? 1.8 : 0.4, crouch);
          foot.bearing = at.yaw;
          foot.landing.copy(this.#across(at.x, at.z, this.goal)).applyMatrix4(root.matrixWorld);
          foot.landing.addScaledVector(velocity, remaining + (moving ? span * lerp(0.5, 0.37, running) / speed : 0));
        } else if (!moving && foot.striding) {
          // The old target includes the ground we expected to cover before touchdown. If
          // we stopped short, finish on a reachable heel instead of yanking the hips down.
          const under = this.local.addVectors(hips.position, legs[i].thigh.position).setY(SOLE.ankle).applyMatrix4(root.matrixWorld);
          const step = foot.landing.sub(under);
          const along = abs(step.x * sin(foot.bearing) + step.z * cos(foot.bearing)) / max(0.01, step.length());
          step.clampLength(0, 0.21 + 0.13 * along).add(under);
        }
        const { ahead: short } = roll(foot.strike);
        this.local.copy(foot.landing);
        this.local.x -= sin(foot.bearing) * short;
        this.local.z -= cos(foot.bearing) * short;
        const before = foot.progress;
        foot.progress = min(1, before + dt / max(0.01, foot.duration));
        const from = before * before * (3 - 2 * before), to = foot.progress * foot.progress * (3 - 2 * foot.progress);
        const weight = (to - from) / max(0.000001, 1 - from);
        foot.point.lerp(this.local, weight);
        foot.yaw += wrap(foot.bearing - foot.yaw) * weight;
        if (foot.progress === 1) {
          foot.point.x += sin(foot.yaw) * short;
          foot.point.z += cos(foot.yaw) * short;
          foot.since = 0;
          this.landed = true;
        }
      }
      this.air[i] = sin(PI * foot.progress);
    }

    // Every part of the body keeps time by the middle of the step, when the hips pass over the boot.
    const support = this.last === 0 ? 1 : -1;
    if (moving) {
      const at = clamp(this.clock - flight / beat / 2, -0.75, 0.75);
      const along = -(velocity.x * sin(heading + this.offset) + velocity.z * cos(heading + this.offset)) / max(1.6, speed);
      this.bob = cos(2 * PI * at);
      this.sway = support * cos(PI * at);
      this.swing = support * sin(PI * at) * along;
      this.drive = this.sway * along;
    } else {
      this.bob = this.swing = this.drive = 0;
      this.sway = this.air[0] - this.air[1];
    }
  }

  /** Fit both legs to the hips: roll the boot first, then give at the hips, and only then slide. */
  #stand(dt, { root, hips, legs, crouch }, heading) {
    const { feet, local, hip } = this, base = hips.position.y;
    const speed = this.velocity.length();
    let height = base;
    const place = [];
    for (let i = 0; i < 2; i++) {
      const foot = feet[i], leg = legs[i], down = foot.progress === 1;
      // The knee can only turn so far from the hips. Past that the boot pivots on its ball.
      const way = heading + this.offset;
      foot.yaw = way + clamp(wrap(foot.yaw - way), -0.8, 0.8);
      const turn = wrap(foot.yaw - heading), fx = -sin(turn), fz = -cos(turn);
      hip.addVectors(hips.position, leg.thigh.position);
      local.copy(foot.point).applyMatrix4(this.inverse);
      // Keep the knees on their own sides when turning. In a sidestep the body passes over the boot.
      const c = cos(this.offset), s = sin(this.offset), out = i ? 1 : -1;
      const wide = ((local.x - hips.position.x) * c - (local.z - hips.position.z) * s) * out;
      const near = 0.055 - 0.42 * this.cross;
      if (wide < near) {
        local.x += (near - wide) * out * c;
        local.z -= (near - wide) * out * s;
      }
      let y, pitch, bend = 0;
      if (down) {
        const x = local.x, z = local.z, back = -((x - hip.x) * fx + (z - hip.z) * fz);
        // A bent knee passes the toes much sooner. Lift the heel with it instead
        // of folding the shin through the top of the boot.
        const upright = 0.3 * smoothstep(-back, 0.24, 0.5) - 0.62 * smoothstep(back, 0.1, 0.42);
        const creeping = -0.85 * smoothstep(back, -0.25, 0.3);
        const stance = min(1, speed / 1.2) * lerp(upright, creeping, crouch);
        // A runner spends less time on the heel before putting the whole sole down.
        const plant = lerp(0.1, 0.063, smoothstep(speed, 2.5, 4.75));
        pitch = lerp(foot.strike, stance, smoothstep(foot.since, 0, plant));
        // When the root stops in one frame the trailing heel still needs time to come down.
        if (!this.moving && foot.since > 0) pitch = lerp(foot.pitch, pitch, ease(22, dt));
        const span = (pitch) => {
          const { ahead, height } = roll(pitch);
          local.set(x + fx * ahead, height, z + fz * ahead);
          return hypot(local.x - hip.x, height - hip.y, local.z - hip.z);
        };
        if (span(pitch) > LEG) {
          // On a sudden stop the leading heel can be well ahead of the knee. Keep it down
          // and let the toe come up, just as a trailing boot rolls over the ball.
          let low = back > 0 ? min(pitch, 0) : max(pitch, 0);
          // Backing away from it is no stop. Let that boot go instead of standing it on its heel.
          const away = this.velocity.x * sin(foot.yaw) + this.velocity.z * cos(foot.yaw);
          const tip = lerp(0.92, TIP, smoothstep(away, 0.2, 1.2));
          let high = clamp(closestRoll(back, hip.y), -1.05, tip);
          for (let k = 0; k < 9; k++) {
            const middle = (low + high) / 2;
            if (span(middle) > LEG) low = middle; else high = middle;
          }
          pitch = high;
          span(pitch);
        }
        y = local.y;
        // The toe stays on the floor under a rising heel.
        bend = max(0, -pitch);
        const drop = hip.y - GIVE - y, most = Math.sqrt(max(0, LEG * LEG - drop * drop));
        let dx = local.x - hip.x, dz = local.z - hip.z;
        const flat = hypot(dx, dz);
        const leaving = dx * (this.velocity.x * cos(heading) - this.velocity.z * sin(heading))
          + dz * (this.velocity.x * sin(heading) + this.velocity.z * cos(heading)) < 0;
        // Up on its heel it has nothing left to roll, so go before the hips have to drop.
        const spare = pitch > 0.85 * TIP ? 0 : EASY;
        foot.spent = leaving && flat + speed * dt > Math.sqrt(max(0, LEG * LEG - (drop + GIVE - spare) ** 2));
        if (flat > most) {
          dx *= most / flat;
          dz *= most / flat;
        }
        // Correct the floor point too, so that a dragged boot does not spring back.
        const { ahead } = roll(pitch);
        foot.point.set(hip.x + dx - fx * ahead, SOLE.ankle, hip.z + dz - fz * ahead).applyMatrix4(root.matrixWorld);
        local.set(hip.x + dx, y, hip.z + dz);
        height = min(height, y + Math.sqrt(max(0, LEG * LEG - dx * dx - dz * dz)) - leg.thigh.position.y);
      } else {
        const t = foot.progress;
        pitch = lerp(foot.from, foot.strike, smoothstep(t, 0.12, 0.92));
        // Unroll the toe after it clears the floor, and curl it before landing toes first.
        bend = foot.curl * (1 - smoothstep(t, 0.09, 0.43)) + max(0, -foot.strike) * smoothstep(t, 0.76, 1);
        y = lerp(foot.height, roll(foot.strike).height, t) + foot.lift * sin(PI * t ** 0.82);
        // Let the boot trail from the shin through the middle of the step.
        leg.trail = smoothstep(t, 0.04, 0.3) * (1 - smoothstep(t, 0.5, 0.86));
      }
      foot.pitch = pitch;
      foot.bend = bend;
      place.push({ x: local.x, y, z: local.z, pitch, bend, turn });
    }
    // Sink at once, or the boot would slide. Come up again as the next leg takes the weight.
    const sunk = base - height;
    this.give = sunk > this.give ? sunk : this.give + (sunk - this.give) * ease(15, dt);
    hips.position.y = base - this.give;
    for (let i = 0; i < 2; i++) {
      const { x, y, z, pitch, bend, turn } = place[i];
      Object.assign(legs[i], { pitch, bend, turn });
      legs[i].ankle.set(x, y, z).sub(hips.position);
    }
  }
}
