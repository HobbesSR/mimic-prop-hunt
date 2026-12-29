// Third-person sightlines. Pick the side of a grapple once. The player's
// own yaw and pitch keep moving underneath this offset.
import { MathUtils } from 'three';
import { DISGUISED, GRIP, KINDS, LIFT, LIFT_STATE, STATION } from '../core.js';
import { clamp, ease, lerp, wrap } from '../session.js';
import { model, stationGeometry } from './models.js';
import { cameraRoom } from './surfaces.js';


function propBox({ kind, x, z, yaw }) {
  const { hx, hz, h } = KINDS[kind];
  return { x, z, yaw, hx, hz, h };
}

// The pivot of a station or outcrop can lie well behind its front face.
function fittedBox({ x, z, yaw }, g) {
  if (!g.boundingBox) g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return {
    x: x + c * cx + s * cz, z: z + c * cz - s * cx, yaw,
    hx: (max.x - min.x) / 2, hz: (max.z - min.z) / 2, from: min.y, h: max.y,
  };
}

// The boom has a little thickness to keep the lens clear of panels.
function limit(boxes, x, y, z, dx, dy, dz, distance, margin, radius = 0) {
  let clear = distance;
  for (const b of boxes) {
    const ox = x - b.x, oz = z - b.z;
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    let near = -Infinity, far = Infinity;
    for (const [origin, dir, lo, hi] of [
      [ox * c - oz * s, dx * c - dz * s, -b.hx, b.hx],
      [ox * s + oz * c, dx * s + dz * c, -b.hz, b.hz],
      [y, dy, b.from ?? 0, b.h],
    ]) {
      if (Math.abs(dir) < 1e-5) {
        if (origin < lo - margin || origin > hi + margin) near = Infinity;
        continue;
      }
      const p = (lo - margin - origin) / dir, q = (hi + margin - origin) / dir;
      near = Math.max(near, Math.min(p, q));
      far = Math.min(far, Math.max(p, q));
    }
    // An origin already in a box has no entry face to stop at.
    // During the swing the lens can already be on the far side of a
    // cabinet. Stay there while passing it instead of jumping through it.
    if (near < far && near > 0.05 && far >= radius) clear = Math.min(clear, near);
  }
  return clear;
}

export class Chase {
  constructor(game, scenery) {
    this.game = game;
    this.sdf = scenery.sdf;
    this.boxes = [
      ...scenery.props.map(propBox),
      ...scenery.veins.map((v, i) => fittedBox(v, model(`vein.${i}`))),
      ...scenery.stations.filter(s => s.what !== STATION.receptacle).map(s => fittedBox(s, stationGeometry(s))),
      ...scenery.doors.flatMap((d) => [-1, 1].map((k) => ({ x: d.x + (d.alongX ? 0 : k * (d.half + 0.05)), z: d.z + (d.alongX ? k * (d.half + 0.05) : 0), yaw: 0, hx: 0.32, hz: 0.32, h: 3 }))),
      ...scenery.doors.map((d) => ({ x: d.x, z: d.z, yaw: d.alongX ? Math.PI / 2 : 0, hx: d.half + 0.2, hz: 0.32, from: 2.45, h: 3 })),
      ...[-1, 1].map((side) => ({ x: LIFT.x + side * LIFT.half, z: LIFT.z, yaw: 0, hx: 0.13, hz: LIFT.half, h: 3 })),
      { x: LIFT.x, z: LIFT.z - LIFT.half, yaw: 0, hx: LIFT.half, hz: 0.13, h: 3 },
      { x: LIFT.x, z: LIFT.z + LIFT.half, yaw: 0, hx: LIFT.half, hz: 0.05, h: 3, gate: true },
    ];
    this.nearby = [];
    this.reset(0);
  }

  reset(height) {
    this.height = height;
    this.dist = 3;
    this.side = this.shoulder = this.toe = undefined;
    this.shot = this.behind = null;
    this.progress = this.sight = this.lurch = this.digest = 0;
  }

  #room({ x, y, z, flat, dy, distance }, angle, radius) {
    const dx = Math.sin(angle) * flat, dz = Math.cos(angle) * flat;
    const wall = cameraRoom(this.sdf, x, z, dx, dz, distance);
    return limit(this.nearby, x, y, z, dx, dy, dz, wall, 0.14, radius);
  }

  // Check the sightlines to both bodies, including a glove's width
  // either side. An empty arc above a locker can still hide the catch.
  #visible(actor, x, y, z) {
    if (this.game.reach(actor.x, actor.z, x, z) < 0.99) return 0;
    const dx = x - actor.x, dz = z - actor.z;
    const spread = 0.21 / Math.max(0.01, Math.hypot(dx, dz));
    let visible = 0;
    for (const offset of [-spread, 0, spread]) {
      const ax = actor.x - dz * offset, az = actor.z + dx * offset;
      for (const height of [0.72, 1.12]) {
        if (limit(this.nearby, ax, height, az, x - ax, y - height, z - az, 1, 0.035) === 1) visible++;
      }
    }
    return visible;
  }

  #orbit(me, yaw, pitch, shot, progress) {
    const blend = MathUtils.smoothstep(progress, 0, 1);
    const angle = yaw + blend * (shot?.turn ?? 0);
    const tilt = clamp(pitch + blend * (shot?.incline ?? 0), -1.45, 1.45);
    const x = me.x + blend * (shot?.dx ?? 0), z = me.z + blend * (shot?.dz ?? 0);
    const y = lerp(clamp(this.height + 0.6 - me.set * 0.22, 1.38, 2.18), 1.03, blend);
    const distance = lerp(3.1 + this.height * 0.35, shot?.distance ?? 3, blend);
    const dy = clamp(-Math.sin(tilt), (0.2 - y) / distance, (2.5 - y) / distance);
    return { angle, tilt, x, y, z, flat: Math.cos(tilt), dy, distance, blend };
  }

  #compose(me, prey, yaw, pitch, cut = false) {
    const bearing = Math.atan2(me.x - prey.x, me.z - prey.z);
    const lead = cut ? Math.hypot(me.x - prey.x, me.z - prey.z) * 0.55 : 0.45;
    const dx = -lead * Math.sin(bearing), dz = -lead * Math.cos(bearing);
    const tilt = clamp(pitch * 0.36 - 0.18, -0.43, -0.09);
    const distance = cut ? 2.56 : 2.44 + 0.24 * this.height;
    const shot = { slot: prey.slot, dx, dz, incline: tilt - pitch, distance, turn: 0 };
    const centre = this.#orbit(me, yaw, pitch, shot, 1);
    const victim = cut ? prey : { x: me.x + dx * 2.1, z: me.z + dz * 2.1 };
    let best = -Infinity, turn = 0;
    for (const offset of [0, -1.43, 1.43, -1.8, 1.8, -1.08, 1.08, -2.18, 2.18, -0.78, 0.78, -2.45, 2.45]) {
      const angle = offset ? bearing + offset : yaw;
      const change = wrap(angle - yaw);
      if (!cut && Math.abs(change) > 2.1) continue;
      const room = this.#room(centre, angle);
      const x = centre.x + Math.sin(angle) * centre.flat * room;
      const y = centre.y + centre.dy * room;
      const z = centre.z + Math.cos(angle) * centre.flat * room;
      const profile = Math.abs(Math.sin(angle - bearing));
      const clear = this.#visible(me, x, y, z) + this.#visible(victim, x, y, z) + this.#visible(centre, x, y, z);
      let score = Math.min(2.4, room) * 1.8 + profile * 2.8 + clear * 0.33;
      if (!cut) {
        let passage = 2.4;
        for (const progress of [0.25, 0.5, 0.75]) {
          const arc = this.#orbit(me, yaw, pitch, { ...shot, turn: change }, progress);
          passage = Math.min(passage, this.#room(arc, arc.angle, this.dist));
        }
        score += passage * 0.45 - Math.abs(change) * 0.55;
      }
      if (score > best) {
        best = score;
        turn = change;
      }
    }
    return { ...shot, turn };
  }

  #gather(me, snap) {
    this.nearby.length = 0;
    for (const b of this.boxes) {
      if (b.gate && snap.lift === LIFT_STATE.open) continue;
      if (Math.hypot(me.x - b.x, me.z - b.z) < 5.8) this.nearby.push(b);
    }
    for (const p of snap.disguised) {
      if (p.handle !== DISGUISED + me.slot && Math.hypot(me.x - p.x, me.z - p.z) < 5.8) this.nearby.push(propBox(p));
    }
  }

  // After the cut, either side of the pair is fair game. Stay at the
  // site of the catch. A hunter going into hiding cannot lead this eye.
  witness(snap, hunter, miner, still) {
    this.#gather(hunter, snap);
    const shot = this.#compose(hunter, miner, 0, -0.18, true);
    const centre = this.#orbit(hunter, 0, -0.18, shot, 1);
    const { angle, flat, dy } = centre;
    const room = this.#room(centre, angle);
    const x = centre.x + Math.sin(angle) * flat * room;
    const z = centre.z + Math.cos(angle) * flat * room;
    const y = centre.y + dy * room + Math.max(0, 1.9 - room) * 0.38;
    const distance = Math.max(0.5, room * flat);
    return t => {
      const pulled = still ? 0 : MathUtils.smoothstep(t, 0.43, 1.72);
      const yaw = Math.atan2(x - centre.x + shot.dx * pulled, z - centre.z + shot.dz * pulled);
      const pitch = Math.atan2(centre.y - 0.18 * pulled - y, distance);
      return { x, y, z, yaw, pitch, fov: 53 + 12 * pulled };
    };
  }

  // Somebody pulls at the catch. Come round behind the shoulders, where left and right are the hunter's own.
  #duel(dt, me, prey, contest, pitch) {
    if (contest && prey && this.shot && !this.behind) {
      const round = Math.atan2(me.x - prey.x, me.z - prey.z) - contest.base;
      this.behind = { from: this.shot, turn: this.shot.turn + wrap(round - this.shot.turn), incline: -0.66 - pitch, t: 0 };
    }
    const b = this.behind;
    if (!b) return;
    b.t = clamp(b.t + dt * (contest ? 1.6 : -1.9), 0, 1);
    const k = MathUtils.smoothstep(b.t, 0, 1), { from } = b;
    this.shot = { ...from, turn: lerp(from.turn, b.turn, k), incline: lerp(from.incline, b.incline, k), distance: lerp(from.distance, 3.3, k) };
    if (b.t === 0) this.behind = null;
  }

  follow(camera, dt, time, snap, me, target, height, yaw, pitch, reduced, contest) {
    this.#gather(me, snap);
    this.height += (height - this.height) * ease(10, dt);
    const h = this.height;
    const prey = me.grip === GRIP.grapple && !reduced && target;
    if (prey && this.shot?.slot !== prey.slot) this.shot = this.#compose(me, prey, yaw, pitch);
    this.#duel(dt, me, prey, contest, pitch);
    this.digest = me.grip === GRIP.digest ? this.digest + dt : 0;
    const finishing = this.shot && this.digest > 0 && this.digest < 1.04;
    const rate = prey || finishing ? 1.72 : -2.45;
    this.progress = reduced ? 0 : clamp(this.progress + dt * rate, 0, 1);
    if (this.progress === 0 && !prey) this.shot = this.behind = null;
    const origin = this.#orbit(me, yaw, pitch, this.shot, this.progress);
    const { angle, tilt, x, y: py, z, flat, dy, blend } = origin;
    const swinging = this.progress > 0 && this.progress < 1;
    const room = angle => this.#room(origin, angle, swinging ? this.dist : 0);

    // Choose a clear shoulder once. Re-centre to see by sound, during a
    // grab or if a wall crowds that side. Aim at the middle of copy range.
    if (this.side === undefined) {
      this.side = room(angle + 0.38) + 0.5 < room(angle - 0.38) ? -0.38 : 0.38;
    }
    const roomAhead = room(angle);
    const open = clamp(1 + (room(angle + this.side) - roomAhead) / 0.85, 0, 1);
    const shoulder = me.grip === GRIP.open && !reduced ? this.side * open * (1 - me.set) : 0;
    this.shoulder = lerp(this.shoulder ?? shoulder, shoulder, ease(9, dt));
    const boom = angle + this.shoulder;
    const dx = Math.sin(boom) * flat, dz = Math.cos(boom) * flat;
    let clear = this.shoulder === 0 ? roomAhead : room(boom);
    // A door post arrives abruptly on a circular path. Start shortening
    // the boom in advance so the lens glides past the corner.
    if (swinging) {
      const immediate = clear;
      for (let i = 1; i <= 6; i++) {
        const ahead = this.progress + rate * i / 30;
        const arc = this.#orbit(me, yaw, pitch, this.shot, ahead);
        const radius = Math.min(this.dist, arc.distance);
        clear = Math.min(clear, this.#room(arc, arc.angle, radius) + 0.28 * i);
        if (ahead < 0 || ahead > 1) break;
      }
      clear = Math.min(immediate, Math.max(this.dist - 11 * dt, clear));
    }
    // Pull in immediately at a corner. Ease out only into space we know to be clear.
    this.dist = Math.min(clear, this.dist + (clear - this.dist) * ease(6, dt));
    const y = py + dy * this.dist;
    const lift = Math.min(0.54, Math.max(0, 2.3 - y)) * clamp(1.6 - this.dist, 0, 1);
    camera.position.set(x + dx * this.dist, y + lift, z + dz * this.dist);
    const toe = Math.atan2(flat * this.dist * Math.sin(this.shoulder), 3.5 + flat * this.dist * Math.cos(this.shoulder));
    this.toe = lerp(this.toe ?? toe, toe, ease(17, dt));
    // Sprayed, the floor will not stay level.
    const lurch = reduced ? 0 : (snap.me.daze ?? 0) * (0.11 * Math.sin(time * 1.9) + 0.05 * Math.sin(time * 3.1 + 1));
    this.lurch = lerp(this.lurch, lurch, ease(6, dt));
    camera.rotation.set(tilt - blend * Math.atan2(lift, Math.max(0.8, this.dist)), angle + this.toe, this.lurch);
    const range = Math.hypot(camera.position.x - me.x, camera.position.z - me.z);
    const threshold = lerp(1.9 + Math.max(0, h - 1.1) * 0.86, 1.38, blend);
    const near = clamp(threshold - range, 0, 1);
    // Only clear a sightline through the shell if it lies between the
    // player and the prey. A side view needs the whole silhouette.
    let sight = snap.me.prey >= 0 || snap.me.guarded ? clamp((h - 1.05) / 0.65, 0, 1) : 0;
    if (target && (me.grip === GRIP.snare || me.grip === GRIP.grapple)) {
      const bearing = Math.atan2(me.x - target.x, me.z - target.z);
      sight = MathUtils.smoothstep(Math.cos(boom - bearing), 0.45, 0.85);
    }
    this.sight = lerp(this.sight, sight, ease(18, dt));
    return Math.max(near * near * (3 - 2 * near), 0.27 * this.sight);
  }
}
