// One live cell changes owners at the instant the socket empties. Both
// views follow the same extraction, from the contacts to the carrier.
// A repair kit and a sling of richium have the same handles, and are carried and dropped the same way.
import { Euler, MathUtils, Mesh, Quaternion, Vector3 } from 'three';
import { JOB, KINDS } from '../core.js';
import { clamp, ease, wrap } from '../session.js';
import { atHandle, curl, gripFrame, reach } from './crew.js';
import { model } from './models.js';

const { smoothstep } = MathUtils;
export const CRADLE = KINDS.findIndex(kind => kind.name === 'cell cradle');
const turn = new Euler(0, 0, 0, 'YXZ');
const socket = new Vector3(), wrist = new Vector3(), rotation = new Quaternion(), frame = new Quaternion();
const up = new Vector3(0, 1, 0);

/**
 * What fills both of a miner's arms. A repair kit goes down on the floor while it is used up. A harness has the
 * rest on its hooks, except a cell on its way into a socket: see `hooks.js`.
 */
export function burden({ cells, parts, ore, job, harnessed }) {
  if (parts) return job !== JOB.repair ? model('repair.kit') : null;
  if (cells && (!harnessed || job === JOB.seat)) return model('core');
  return ore > 0 && !harnessed ? sling(ore) : null;
}

/** Richium in the canvas it is carried in, the same on the floor as in somebody's arms. */
export const sling = (lumps) => model(`ore.sling.${lumps}`);

/** Kilograms of it, near enough for the body to lean against. */
export const heft = ({ parts, cells, ore = 0 }) => (parts ? 10 : cells ? 15 : 3 + 3 * ore);

function dock(site, facing) {
  // The rails are symmetric. Keep the chosen pair through the lift,
  // even if the operator changes heading on the way out.
  const yaw = facing + wrap((site.yaw - facing) * 2) / 2;
  return { x: site.x, y: model('cell cradle').userData.dock.y, z: site.z, yaw };
}

// Loose cells can change array index when a miner takes one. Match their
// resting places first and pass the last visible position to the new grip.
// `rest` lists what lies on the floor, and `from` is the fixture it was lifted off. `shape` is for
// things that do not all look the same.
export class Transfers {
  constructor(meshes, { rest, took, dropped, from, shape }) {
    Object.assign(this, { meshes, rest, took, dropped, from, shape });
    this.ground = [];
    this.taken = new Map();
  }

  update(dt, view, bodies, held) {
    const { snap, events } = view;
    const before = this.ground;
    this.ground = this.rest(view).map(({ x, z, lumps }) => {
      const i = before.findIndex(c => c.x === x && c.z === z);
      if (i < 0) return { x, z, lumps, fresh: true, point: new Vector3(x, 0.02, z), rotation: new Quaternion() };
      return Object.assign(before.splice(i, 1)[0], { lumps, fresh: false });
    });
    this.taken.clear();
    for (const e of events) {
      if (e.what === this.dropped) {
        // Richium tipped onto a heap that was there already has nothing of its own to fall.
        const item = this.ground.find(c => c.x === e.x && c.z === e.z && !c.start && (c.fresh || !c.lumps));
        const last = e.a === snap.slot && held?.visible ? held : item && bodies.get(String(e.a))?.release(!!item.lumps);
        if (!item || !last) continue;
        item.start = last.getWorldPosition(new Vector3());
        item.release = last.getWorldQuaternion(new Quaternion());
        item.yaw = turn.setFromQuaternion(item.release, 'YXZ').y;
        item.age = 0;
      }
      if (e.what === this.took) {
        const fixture = this.from(e);
        if (fixture) this.taken.set(e.a, fixture);
        else if (before.length) {
          // The pickup event on the floor is at the miner's feet.
          const gap = c => Math.hypot(c.x - e.x, c.z - e.z);
          before.sort((a, b) => gap(a) - gap(b));
          const { point, rotation } = before.shift();
          this.taken.set(e.a, { x: point.x, y: point.y, z: point.z, rotation });
        }
      }
    }
    this.meshes.forEach((mesh, i) => {
      const c = this.ground[i];
      mesh.visible = !!c;
      if (!c) return;
      if (this.shape) mesh.geometry = this.shape(c);
      c.rotation.setFromAxisAngle(up, c.yaw ?? 0);
      c.point.set(c.x, 0.02, c.z);
      if (c.start) {
        const t = Math.min(1, c.age / 0.38);
        c.point.lerp(c.start, 1 - t);
        c.point.y = MathUtils.lerp(c.start.y, 0.02, t * t);
        c.rotation.slerp(c.release, 1 - t);
        c.age += dt;
        if (t === 1) c.start = null;
      }
      mesh.position.copy(c.point);
      mesh.quaternion.copy(c.rotation);
    });
  }
}

export class CellLift {
  constructor() {
    this.loaded = false;
    this.extension = 0;
    this.age = 1;
    this.roll = 0;
    this.pull = 0;
    this.shared = 0;
    this.twist = 0;
    this.side = 0;
    this.bend = 0;
    this.offset = new Vector3();
    this.source = new Vector3();
  }

  prepare(dt, pose, position, site, take) {
    const wasAtSocket = this.socket;
    this.socket = site?.kind === CRADLE;
    const load = burden(pose);
    this.load = load ?? this.load;
    this.active = this.socket || !!load;
    const changed = site !== this.site;
    this.site = site;
    if (changed && this.socket) this.origin = dock(site, pose.yaw);
    const lifting = load && !this.loaded;
    this.loaded = !!load;
    if (lifting) {
      this.limit = 1;
      if (!wasAtSocket || (take && (take.x !== this.origin.x || take.z !== this.origin.z))) {
        this.origin = take?.kind === CRADLE ? dock(take, pose.yaw) : take;
        this.shared = this.twist = 0;
      }
      this.age = this.origin ? 0 : 1;
    } else this.age = Math.min(1, this.age + dt / (this.origin?.rotation ? 0.64 : 0.49));
    // A pickup from the floor is instantaneous in the simulation. Give the
    // miner time to get down to it before starting the upward motion.
    this.gather = this.origin?.rotation ? smoothstep(this.age, 0, 0.28) : 1;
    const lift = this.origin?.rotation ? Math.max(0, (this.age - 0.28) / 0.72) : this.age;
    if (this.socket) {
      this.extension += (1 - this.extension) * ease(14, dt);
    } else if (this.loaded && this.age < 1) {
      this.extension = 1 - smoothstep(lift, 0.1, 0.92);
    } else {
      this.extension *= Math.exp(-15 * dt);
      if (this.extension < 0.001) {
        this.extension = 0;
        this.origin = null;
        this.shared = this.twist = 0;
      }
    }
    // A sudden turn, especially a snare as the latch comes free, pulls
    // the load tight to the body. It cannot swing back to the cradle.
    if (this.loaded && this.origin && this.age < 1 && !this.socket) {
      const bearing = Math.atan2(position.x - this.origin.x, position.z - this.origin.z);
      this.limit = Math.min(this.limit, 1 - smoothstep(Math.abs(wrap(bearing - pose.yaw)), 0.48, 1.56));
      this.extension = Math.min(this.limit, this.extension);
    }
    const settle = Math.sin(Math.PI * smoothstep(this.age, 0.45, 1));
    this.weight = this.loaded ? (1 - this.extension) * (1 + 0.85 * settle) : 0;
    this.free = 0;
    if (this.loaded && !this.socket) {
      if (pose.job === JOB.scan) this.free = -1;
      else if (site) this.free = 1;
    }
    this.sling = MathUtils.lerp(this.sling ?? 0, this.free, ease(16, dt));
    this.side = this.bend = this.turn = this.drop = 0;
    this.offset.set(0, 0, 0);
    if (!this.origin) return;

    const { x, y, z } = this.origin;
    const distance = Math.hypot(x - position.x, z - position.z);
    const aim = Math.atan2(position.x - x, position.z - z);
    const low = 1 - smoothstep(y, 0.02, 0.71);
    // Two miners may be turning the same lock. Work the latch from
    // separate sides, then take the second handle as the other suit lets go.
    const shift = (position.x - pose.x) * Math.cos(pose.yaw) - (position.z - pose.z) * Math.sin(pose.yaw);
    if (this.socket) this.shared = Math.sign(shift) * smoothstep(Math.abs(shift), 0.07, 0.31);
    this.side = this.shared * (this.loaded && !this.socket ? 1 - smoothstep(this.age, 0, 0.28) : this.extension);
    // Stay over the front boot through the first part of the lift.
    // Reaching across a socket puts the far rail one hand-width farther out.
    const reach = this.extension * (1.67 - 0.67 * this.extension) * this.gather;
    const across = this.origin.yaw == null ? 0 : Math.abs(Math.sin(aim - this.origin.yaw));
    this.turn = reach * clamp(wrap(aim - pose.yaw) - 0.235 * this.side, -0.78, 0.78);
    this.bend = reach * (0.41 + 0.27 * smoothstep(distance, 0.72, 1.2) + 0.42 * low);
    this.drop = (0.163 + 0.27 * low) * reach * (pose.crouch ? 0.15 : 1);
    const step = reach * clamp(distance - 0.808 + 0.2 * across, 0, 0.67);
    this.offset.set(-Math.sin(this.turn) * step, 0, -Math.cos(this.turn) * step);
    this.source.set(x, y, z);
    if (this.loaded) this.source.y += 0.158 * Math.sin(Math.PI * smoothstep(lift, 0, 0.84));
  }

  pose(body, dt, pose) {
    const { core, chest, arms } = body;
    this.pull += (pose.jobT - this.pull) * ease(18, dt);
    const heave = Math.sin(Math.PI * smoothstep(this.age, 0.53, 1));
    const bob = body.swing * body.swing;
    this.roll += ((body.swing * 0.093 - 0.065) - this.roll) * ease(12, dt);
    core.position.set(-0.015 * body.swing - this.sling * 0.21, 0.02 - 0.046 * heave + 0.032 * bob, -0.401 + 0.014 * bob);
    core.rotation.set(-0.1 - chest.rotation.x * 0.7 + 0.13 * heave, -0.047, this.roll + 0.13 * this.sling);
    if (this.origin && this.extension > 0) {
      chest.worldToLocal(socket.copy(this.source));
      core.position.lerp(socket, this.extension);
      const yaw = this.origin.yaw ?? pose.yaw;
      this.twist += wrap(yaw - pose.yaw - this.twist);
      frame.copy(chest.quaternion).multiply(core.quaternion).slerp(rotation.identity(), this.extension);
      frame.premultiply(rotation.setFromAxisAngle(up, this.twist * this.extension));
      core.quaternion.copy(chest.quaternion).invert().multiply(frame);
      if (this.origin.rotation && this.gather < 1) {
        rotation.copy(chest.quaternion).premultiply(body.root.quaternion).invert().multiply(this.origin.rotation);
        core.quaternion.slerp(rotation, 1 - this.gather);
      }
    }
    for (let i = 0; i < 2; i++) {
      const arm = arms[i], side = i * 2 - 1;
      if (side === this.free) continue;
      atHandle(wrist, core, side);
      const shared = Math.abs(this.side);
      const inside = this.side * side < 0;
      if (inside) {
        wrist.x -= side * 0.325 * shared;
        wrist.z += 0.124 * shared;
      }
      wrist.applyQuaternion(core.quaternion).add(core.position);
      rotation.copy(core.quaternion).multiply(arm.grip);
      const pull = this.socket ? MathUtils.lerp(i, inside ? 1 : 0, shared) * (1 - smoothstep(this.pull, 0.61, 0.79)) : 0;
      if (pull) {
        const shift = this.pull * Math.PI * 4;
        wrist.x -= pull * (0.14 * (1 - shared) - 0.045 * Math.cos(shift));
        wrist.y -= pull * (0.103 + 0.044 * Math.sin(shift));
        wrist.z += 0.09 * pull;
        rotation.multiply(frame.setFromEuler(turn.set(-0.28 * pull, 0.15 * pull, 0.28 * Math.sin(shift) * pull)));
      }
      const lock = this.gather === 1 && (this.loaded || this.extension > 0.97) && side * this.sling < 0.03;
      reach(arm, wrist, rotation, side, lock ? 1 : ease(18, dt));
      arm.flex += (0.99 - 0.29 * pull - arm.flex) * ease(22, dt);
      curl(arm.hand, arm.flex);
    }
  }
}

// The first-person cell uses the same fittings and closed gloves. Extend
// each sleeve out of the lower edge of the lens.
export function cellInHand(material) {
  const cell = new Mesh(model('core'), material);
  cell.userData.arms = [];
  for (const side of [-1, 1]) {
    const hand = new Mesh(model('glove.Grip'), material);
    hand.scale.x = side;
    hand.quaternion.copy(gripFrame(side));
    atHandle(hand.position, cell, side);
    const sleeve = new Mesh(model('forearm'), material);
    const upper = new Mesh(model('upperArm'), material);
    cell.userData.arms.push({ hand, sleeve, upper, side });
    cell.add(hand, sleeve, upper);
  }
  return cell;
}

export function carryInView(item, body, camera, bx, by, scan) {
  const { cell, core } = body;
  const settle = Math.sin(Math.PI * smoothstep(cell.age, 0.43, 1));
  item.position.set(0.06 + bx * 1.6 + 0.22 * scan, -0.502 - 0.032 * settle + by * 1.25, -0.648);
  item.rotation.set(0.19 + by - settle * 0.16, -0.12 - 0.23 * scan, 0.07 + cell.roll + bx * 2.5);
  if (cell.extension > 0) {
    camera.worldToLocal(core.getWorldPosition(socket));
    const reach = cell.extension * smoothstep(-socket.z, 0.23, 0.58);
    frame.copy(camera.quaternion).invert().multiply(core.getWorldQuaternion(rotation));
    item.position.lerp(socket, reach);
    item.quaternion.slerp(frame, reach);
  }
  frame.copy(item.quaternion).invert();
  for (const { hand, sleeve, upper, side } of item.userData.arms) {
    // The scanner has its own left glove. Lower this one before it comes up.
    hand.visible = sleeve.visible = upper.visible = side > 0 || scan < 0.26;
    atHandle(hand.position, item, side);
    if (side < 0) hand.position.y -= 0.33 * smoothstep(scan, 0, 0.26);
    sleeve.geometry = body.sleeves.forearm;
    upper.geometry = body.sleeves.upperArm;
    upper.position.set(0.42 * side, -0.55, -0.19).sub(item.position).applyQuaternion(frame);
    if (cell.gather < 1) hand.position.lerp(upper.position, 1 - cell.gather);
    // Keep the cuff at its fitted length and let the elbow open out as
    // the load leaves the cradle. The shoulder stays below the image.
    wrist.set(0.16 * side, -0.08, 0).applyQuaternion(frame).add(upper.position).sub(hand.position).normalize();
    sleeve.position.copy(hand.position).addScaledVector(wrist, 0.256);
    sleeve.quaternion.setFromUnitVectors(up, wrist);
    wrist.subVectors(upper.position, sleeve.position);
    upper.scale.y = wrist.length() / 0.29;
    upper.quaternion.setFromUnitVectors(up, wrist.normalize());
  }
}
