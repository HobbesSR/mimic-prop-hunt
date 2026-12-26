// A catch belongs to its hunter, including the few frames after release.
// The core owns the grip and its progress. These arms only follow it.
import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { GRIP } from '../core.js';
import { clamp, ease } from '../session.js';
import { RING } from './anatomy.js';
import { anatomy } from './models.js';
import { GripSpace } from './obstacles.js';
import { Handprint, resist } from './pressure.js';
import { Siphon } from './siphon.js';
import { Swallow } from './swallow.js';
import { reach, smoothAxis } from './spine.js';
import { TendrilSkin } from './tendril.js';
import { Wrap } from './wrap.js';

const { smoothstep } = MathUtils;
const throat = RING.arms;
/** Pulled at, the arms come off one by one from the last. It hangs on by a wrist until the end. */
const LETS_GO = [-1, 0.27, 0.52, 0.78];
/** Where each of the four arms takes hold of a suit. */
export const holds = [
  { part: suit => suit.arms[0].lower, height: -0.12, side: -1, arc: 2.46, pitch: -0.093, pore: 19, lift: 0.75, delay: 0, width: 0.95 },
  // Both ends of this spiral stay on rigid ribs, above the last row of the flexible jacket.
  { part: suit => suit.torso, height: 0.355, side: 1, arc: 1.33, pitch: -0.075, pore: 54, lift: -0.58, delay: 0.03, width: 1.12 },
  { part: suit => suit.arms[1].upper, height: -0.17, side: 1, arc: 2.76, pitch: 0.094, pore: 2, lift: 0.93, delay: 0.071, width: 0.88 },
  { part: suit => suit.legs[0].thigh, height: -0.186, side: -1, arc: 2.11, pitch: -0.087, pore: 37, lift: -0.87, delay: 0.12, width: 0.82 },
];
const vectors = count => Array.from({ length: count }, () => new Vector3());
const offset = new Vector3(), right = new Vector3(), lean = new Vector3();

function avoid(point, centre, radius) {
  offset.subVectors(point, centre);
  if (offset.lengthSq() < radius * radius) point.copy(centre).addScaledVector(offset.normalize(), radius);
}

class Arm {
  constructor(site) {
    this.site = site;
    this.band = new Wrap();
    this.points = vectors(13);
    this.curve = new CatmullRomCurve3(this.points, false, 'catmullrom', 0.43);
    this.axis = vectors(anatomy.grasp.rings);
    this.root = new Vector3();
    this.aim = new Vector3();
    this.tip = new Vector3();
    this.pad = new Vector3();
    this.pole = new Vector3();
    this.guide = new Vector3();
    this.shift = new Vector3();
    this.out = new Vector3();
    this.reset();
  }

  reset() {
    this.extension = this.curl = 0;
    this.inked = this.off = false;
    this.since = 0;
    this.twist = 0;
  }

  advance(dt, age, suit, fold) {
    const previous = this.extension;
    const { site } = this;
    if (suit) {
      const time = age - site.delay;
      this.extension = smoothstep(time, 0, 0.164) * (1 - smoothstep(fold, 0.36, 0.96));
      this.curl = this.extension === 1 ? smoothstep(time, 0.164, 0.43) : 0;
      const part = site.part(suit);
      // Aim through the moving part. Choose the actual triangle just before
      // landing, after the victim has begun to turn to face the attack.
      if (this.extension >= 0.55 && !this.inked) {
        this.band.imprint(part, this.root, site);
        this.inked = true;
      }
      this.guide.set(0, site.height, 0).applyMatrix4(part.matrixWorld);
      if (this.inked) {
        this.band.follow(part, this.root, dt);
        // When the sleeve turns the mark to face us, the band rolls
        // flat against its tip. A full coil here would fold in half.
        this.wrap = smoothstep(this.band.length, 0.035, 0.105);
        const clearance = Math.min(0.016, this.band.length * 0.22);
        this.band.sample(this.curl * (1 - this.wrap), clearance * this.curl * this.wrap, this.aim, this.pad);
        this.aim.lerp(this.guide, 1 - smoothstep(this.extension, 0.55, 0.98));
      } else {
        this.aim.copy(this.guide);
        this.pad.copy(this.pole);
      }
    } else {
      // Peel from the tip, then let the stored bend snap back down the arm.
      this.curl = Math.max(0, this.curl - dt * (11 + site.delay * 80));
      if (!this.curl) this.extension = Math.max(0, previous - dt * (5.3 + site.delay * 14));
    }
    return previous;
  }

  // Carry the preceding bend with its two moving ends. A travelling kink
  // leads the strike. Once attached the muscle shortens into a taut bow.
  bend(dt, previous, pulse, tension, constrain, space) {
    const { points, root, tip, aim, extension, pole, guide, shift } = this;
    const last = points.length - 1;
    tip.lerpVectors(root, aim, extension).addScaledVector(pole, 0.58 * extension * (1 - extension));
    if (extension < 1 && space.active) {
      space.clear(guide.copy(tip), 0.05);
      tip.lerp(guide, smoothstep(extension, 0, 0.19) * (1 - smoothstep(extension, 0.91, 1)));
    }
    const span = root.distanceTo(tip);
    const bow = Math.min(0.29, span * 0.48) * (1.13 - 0.61 * tension);
    const catchUp = previous > 0 ? ease(19, dt) : 1;
    for (let i = 1; i < last; i++) {
      const u = i / last;
      const wave = Math.cos(6 * (u - extension)) * (1 - extension);
      const arc = Math.sin(Math.PI * u) * (1 + wave + 0.14 * Math.sin(pulse - u * 5));
      guide.lerpVectors(root, tip, u).addScaledVector(pole, bow * arc);
      shift.lerpVectors(points[0], points[last], u);
      const p = points[i];
      p.sub(shift).addScaledVector(root, 1 - u).addScaledVector(tip, u).lerp(guide, catchUp);
    }
    points[0].copy(root);
    const length = Math.sqrt(span * span + 4.6 * bow * bow);
    reach(points, tip, length, constrain);
    // The first joint passes through the muscle at the lip before it
    // can curl around a limb held alongside the mouth.
    const neck = Math.min(0.115, span * 0.24);
    points[1].lerp(guide.copy(root).addScaledVector(this.out, neck), 0.74);
    points[2].lerp(guide.copy(root).addScaledVector(this.out, neck * 1.6), 0.35);
    constrain(points[1], 1 / last);
    constrain(points[2], 2 / last);
    return length;
  }

  drape(length, scale, space) {
    const { axis, band, curl, curve, pad } = this;
    const bound = curl ? band.length * curl * this.wrap : 0;
    const total = length + bound;
    for (let i = 0; i < axis.length; i++) {
      const u = i / (axis.length - 1);
      const d = total * u;
      if (i === axis.length - 1 && curl) band.sample(curl, 0, axis[i], pad);
      else if (!bound || d <= length) curve.getPoint(d / Math.max(1e-8, length), axis[i]);
      else {
        const surface = (d - length) / bound;
        const radius = Math.min(scale * 0.017, bound * 0.22) * smoothstep(1 - u, 0, 0.05);
        band.sample(curl * (1 - (1 - surface) * this.wrap), radius, axis[i], pad);
      }
      // Reach distributes its residual stretch over the whole muscle.
      // Re-clear the skin before rounding the bend, keeping the pad fixed.
      if (space.active && i > 0 && i < axis.length - 1) {
        const weight = smoothstep(Math.min(d, total - d), 0, 0.13);
        space.clear(this.guide.copy(axis[i]), scale * 0.078 + 0.01);
        axis[i].lerp(this.guide, weight);
      }
    }
    smoothAxis(axis);
  }
}

export class Grasp {
  constructor(colony, props) {
    this.colony = colony;
    this.space = new GripSpace(props);
    this.skin = new TendrilSkin(colony, throat, holds);
    this.arms = holds.map(site => new Arm(site));
    this.prints = [new Handprint(0), new Handprint(1)];
    this.siphon = new Siphon(colony, anatomy);
    this.head = new Vector3();
    this.chest = new Vector3();
    this.constrain = (point, u) => {
      if (this.suit) {
        avoid(point, this.head, 0.297);
        avoid(point, this.chest, 0.238 * smoothstep(1 - u, 0, 0.19));
        avoid(point, this.siphon.bulge, this.siphon.radius);
        this.space.clear(point, 0.066);
      }
      point.y = Math.max(0.05, point.y);
    };
    this.reset();
  }

  dispose() {
    this.meal?.dispose();
    this.skin.dispose();
  }

  reset() {
    this.meal?.dispose();
    this.meal = null;
    this.skin.mesh.visible = false;
    this.suit = null;
    this.age = 0;
    this.phase = 0;
    this.pressed = false;
    this.drawn = false;
    this.siphon.reset();
    for (const palm of this.colony.mesh.material.uniforms.uPalm.value) palm.w = 0;
    for (const arm of this.arms) arm.reset();
  }

  // Capture while the old pressed mantle and its suit still agree.
  // A rescue or a first sighting during digestion has no catch to move.
  advanceMeal(dt, pose) {
    if (!this.meal && pose.grip === GRIP.digest && this.suit && this.drawn) {
      this.meal = new Swallow(this, this.suit);
      this.suit = null;
      this.pressed = this.drawn = false;
      this.siphon.reset();
    }
    if (this.meal) {
      // A jet after the kill sends the animal reeling with its catch.
      const recoil = pose.grip === GRIP.open && pose.repelled;
      if (pose.set || (pose.grip !== GRIP.digest && !recoil) || !this.meal.advance(dt)) this.reset();
    }
    return this.meal;
  }

  /** `hold` is how tightly it still has them while somebody pulls, 1 down to 0. */
  update(dt, pose, fold, suit, hold = 1) {
    if (this.meal) {
      this.colony.recoil();
      this.meal.pose(this);
      return;
    }
    if (!suit && !this.skin.mesh.visible && !this.pressed && !this.drawn) {
      this.suit = null;
      if (this.colony.recoil()) this.colony.refreshMantleNormals();
      return;
    }
    const eating = pose.grip === GRIP.grapple;
    if (suit && suit !== this.suit) {
      this.reset();
      // A joining viewer can arrive halfway through the meal.
      this.age = fold > 0 ? 0 : Math.min(0.6, pose.gripT * (eating ? 5 : 0.8));
    }
    this.suit = suit;
    this.age += dt;
    this.colony.mesh.updateWorldMatrix(true, false);
    if (suit) suit.head.updateWorldMatrix(true, false);
    this.phase += dt * (eating ? 8 + 4 * pose.gripT : 10);
    const pulse = this.phase;
    this.drawn = this.siphon.pull(eating && suit?.head, pose.gripT, pulse, dt);
    if (suit && this.space.active) suit.makeRoom(this.space, eating);
    if ((eating && suit) || this.pressed) {
      this.pressed = resist(this.prints, this.colony, eating ? suit : null, fold, dt, this.space);
    }
    const recoil = this.colony.recoil();
    if (this.space.active) this.colony.press(this.space);
    if (this.drawn || this.pressed || this.space.active || recoil) this.colony.refreshMantleNormals();
    if (suit) {
      suit.skin();
      suit.root.updateWorldMatrix(true, true);
      this.head.set(0, 0.17, -0.02).applyMatrix4(suit.head.matrixWorld);
      this.chest.set(0, 0.31, 0.02).applyMatrix4(suit.torso.matrixWorld);
    }
    const tension = eating ? 0.75 + 0.23 * Math.cos(pulse) : 0.64 * smoothstep(this.age, 0.15, 0.52);
    let active = 0;
    right.set(1, 0, 0).transformDirection(this.colony.mesh.matrixWorld);
    for (const [i, arm] of this.arms.entries()) {
      const { site } = arm;
      this.colony.rim(throat, site.pore, arm.root);
      arm.out.set(0, 0, 1).transformDirection(this.colony.mesh.matrixWorld);
      arm.pole.set(site.side, site.lift, 0.23).transformDirection(this.colony.mesh.matrixWorld);
      const off = !!suit && hold < LETS_GO[i] + (arm.off ? 0.07 : 0);
      // It has to strike again to take hold again.
      if (arm.off && !off) { arm.reset(); arm.since = this.age; }
      arm.off = off;
      const previous = arm.advance(dt, this.age - arm.since, off ? null : suit, fold);
      if (arm.extension <= 0) continue;
      const beat = pulse + i * 1.7;
      // Slack on the side they are dragged to, and stretched on the other.
      const slack = suit ? site.side * lean.copy(suit.haul).dot(right) : 0;
      const length = arm.bend(dt, previous, beat, clamp(tension - 1.5 * slack, -0.3, 1.3), this.constrain, this.space);
      // Shortening thickens a muscle. During extension the rest of its
      // volume still lies furled in the throat.
      const scale = site.width * smoothstep(arm.extension, 0, 0.4)
        * Math.sqrt(clamp(1.04 / Math.max(0.01, length), 0.55, 1.45));
      arm.drape(length, scale, this.space);
      this.skin.pose(i, arm, scale, beat);
      active = i + 1;
    }
    if (!active) {
      this.skin.mesh.visible = false;
      return;
    }
    this.skin.mesh.geometry.setDrawRange(0, active * anatomy.grasp.indices.length);
    this.skin.finish();
  }
}
