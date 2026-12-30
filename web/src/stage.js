// The parts of a shift that nobody plays: the ride down, and how it ends. A stage takes the real
// view and dresses it. It decides who stands where, how high the lift is and what the camera sees.
// The match underneath holds still, so nothing here can change an outcome.
import { DISGUISED, EMERGENCY, GRIP, HELD, JOB, LIFT, OUTCOME, RIDE, TOOL } from './core.js';
import { clamp, lerp, wrap } from './session.js';

const SOUTH = Math.PI;
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
/** From 0 to 1 at a walking pace: a step to get going, a step to stop. */
const stride = (u, ramp = 0.16) => {
  u = clamp(u, 0, 1);
  const top = 1 / (1 - ramp);
  if (u < ramp) return top * u * u / (2 * ramp);
  if (u > 1 - ramp) return 1 - top * (1 - u) ** 2 / (2 * ramp);
  return top * (u - ramp / 2);
};
export const aboard = (a) => Math.abs(a.x - LIFT.x) < LIFT.half && Math.abs(a.z - LIFT.z) < LIFT.half;
const PACE = 1.65;

class Stage {
  /** `reach` is the core's line of sight, from `Game.reach`. */
  constructor(view, reach, length) {
    Object.assign(this, { reach, length, t: 0, was: -1, trail: new Map() });
    this.self = view.snap.slot;
    this.me = view.actors.get(this.self);
  }
  get done() { return this.t >= this.length; }
  passes(time) { return this.was < time && this.t >= time; }
  between(from, to) { return clamp((this.t - from) / (to - from), 0, 1); }
  cue(what, at = LIFT, a = -1, b = 0) { this.events.push({ what, a, b, x: at.x, z: at.z }); }

  /** The view with this moment laid over it. */
  dress(dt, view) {
    this.was = this.t;
    this.t = Math.min(this.length, this.t + dt);
    this.events = [];
    const stage = { lift: 0, gate: 0, echo: 0, motor: 0, fade: 0, turn: 0, free: null, ear: null, title: null };
    const staged = { snap: { ...view.snap, events: [], cleared: [] }, actors: new Map(view.actors), stage };
    this.play(dt, staged, stage);
    staged.events = this.events;
    return staged;
  }

  /** The hum of the winch, and a lamp going by as a section of the hoistway passes. */
  travel(stage, speed) {
    stage.motor = speed;
    if (speed <= 0) return;
    if (Math.floor(this.t / 0.34) !== Math.floor(this.was / 0.34)) this.cue('motor', LIFT, -1, speed);
    const section = Math.floor((stage.lift - 6.7) / 4);
    if (section !== (this.section ?? section) && stage.lift > 4) this.cue('passing', LIFT, -1, speed);
    this.section = section;
  }

  /** Move someone, and let their legs and boots follow from it. */
  put(dt, actors, a, x, z, more) {
    const last = this.trail.get(a.slot) ?? { x, z, far: PACE * 0.7 };
    const [vx, vz] = dt > 0 ? [(x - last.x) / dt, (z - last.z) / dt] : [0, 0];
    const far = last.far + Math.hypot(x - last.x, z - last.z);
    if (Math.floor(far / PACE) > Math.floor(last.far / PACE)) this.cue('footstep', { x, z }, a.slot, 0.55);
    this.trail.set(a.slot, { x, z, far });
    const idle = { sprint: false, crouch: false, held: HELD.no, grip: GRIP.open, job: JOB.none, tool: TOOL.hands, escaped: false };
    actors.set(a.slot, { ...a, ...idle, x, z, vx, vz, ...more });
  }
}

/** Where people stand on the way down. The player gets the first place, behind everyone, facing the gate. */
const PLACES = [[0.05, -1.5], [-1.2, 0.35], [1.3, 0.1], [-0.35, 1.35], [0.8, 1.25], [-1.5, 1.45], [1.6, 1.2], [-1.55, -0.6]];
const FALL = 7, BRAKE = 2.4, LAND = 3.9, GATE = 4.0, WALK = 4.4, CUT = 5.8;

export class RideDown extends Stage {
  constructor(view, reach, names) {
    super(view, reach, RIDE);
    this.names = names;
    this.facing = SOUTH;
    const crew = [...view.actors.values()].filter((a) => !a.mimic);
    this.crew = (this.me.mimic ? crew : [this.me, ...crew.filter((a) => a !== this.me)]).map((a, i) => {
      const [px, pz] = PLACES[(i + (this.me.mimic ? 1 : 0)) % PLACES.length];
      const out = LIFT.half + 0.4, side = Math.sign(a.x - LIFT.x);
      const path = [{ x: px, z: pz }, { x: clamp(px * 0.55, -0.9, 0.9), z: out }, { x: a.x - LIFT.x, z: a.z - LIFT.z }];
      // The ends of a big crew start beside the cage. One end has the corner to go round, the other the desk.
      if (path[2].z < out) path.splice(2, 0, side < 0 ? { x: -out, z: out + 0.4 } : { x: 4, z: 4.4 });
      for (const p of path) { p.x += LIFT.x; p.z += LIFT.z; }
      const legs = path.slice(1).map((p, n) => Math.hypot(p.x - path[n].x, p.z - path[n].z));
      return { slot: a.slot, path, legs, wait: WALK + (1.45 - pz) * 0.2 };
    });
  }
  height(t) {
    const soft = FALL * (LAND - BRAKE) / 2;
    if (t < BRAKE) return FALL * (BRAKE - t) + soft;
    if (t < LAND) return soft * ((LAND - t) / (LAND - BRAKE)) ** 2;
    return -0.05 * Math.exp((LAND - t) * 7) * Math.sin((t - LAND) * 26);
  }
  play(dt, { snap, actors }, stage) {
    const { t, me } = this, hive = me.mimic;
    stage.lift = this.height(t);
    stage.gate = smooth((t - GATE) / 0.75);
    const falling = clamp((LAND - t) / (LAND - BRAKE), 0, 1);
    this.travel(stage, falling);
    if (this.passes(LAND)) this.cue('landed');
    if (this.passes(GATE)) this.cue('gate');

    for (const c of this.crew) {
      const a = actors.get(c.slot), u = this.between(c.wait, RIDE - 0.05);
      let leg = 0, far = stride(u) * c.legs.reduce((n, l) => n + l, 0);
      while (leg < c.legs.length - 1 && far > c.legs[leg]) far -= c.legs[leg++];
      const p = c.path[leg], q = c.path[leg + 1], k = far / c.legs[leg];
      const x = lerp(p.x, q.x, k), z = lerp(p.z, q.z, k);
      const walking = Math.atan2(p.x - q.x, p.z - q.z);
      const glance = SOUTH + 0.5 * Math.sin(t * 0.8 + c.slot * 2.3) * (1 - falling * 0.3);
      const turned = u <= 0 ? glance : glance + wrap(walking - glance) * smooth(u * 6);
      const yaw = turned + wrap(a.yaw - turned) * smooth((u - 0.72) / 0.28);
      const y = leg === 0 ? Math.max(0, stage.lift) : 0;
      this.put(dt, actors, a, x, z, { y, yaw, body: yaw, pitch: u > 0 ? 0 : 0.1 * Math.sin(t * 0.5 + c.slot), lamp: true });
    }
    if (hive) this.#wake(dt, actors, stage);
    else {
      stage.fade = 1 - smooth(t / 0.7);
      // Look out through the gate, then come round to where the first corridor starts.
      const turn = (at) => wrap(me.yaw - SOUTH) * smooth((at - RIDE + 1.5) / 1.4);
      stage.turn = turn(t) - turn(Math.max(0, this.was));
    }
    stage.title = this.#words(t, snap, hive);
  }
  /** The hive only hears them arrive. Then it opens its own eyes. */
  #wake(dt, actors, stage) {
    const { t, me } = this;
    stage.fade = Math.max(1 - smooth(t / 0.7), 1 - Math.abs(t - CUT) / 0.35);
    if (t < CUT) {
      const push = smooth(t / CUT);
      const eye = { x: LIFT.x + 2.9 - push * 0.5, y: 1.15, z: LIFT.z + 8.4 - push * 0.9 };
      stage.free = { ...eye, yaw: Math.atan2(eye.x - LIFT.x, eye.z - LIFT.z), pitch: 0.12, fov: 60 };
      stage.ear = { x: LIFT.x + 1.6, z: LIFT.z + 4.6 };
      stage.echo = 1;
      return;
    }
    stage.echo = 1 - smooth((t - CUT) / 1.1);
    const a = actors.get(me.slot);
    actors.set(me.slot, { ...a, set: 0.97 * (1 - smooth((t - CUT - 0.05) / 1.2)) });
  }
  #words(t, snap, hive) {
    if (t < 0.5 || t > (hive ? CUT - 0.3 : RIDE - 1.1)) return null;
    const { mine, shift } = this.names;
    if (hive) return { main: 'They’re coming down', note: `${this.crew.length} of them, into ${mine}. Eat them or make them miss the lift.` };
    return t < 3.8 ? { main: mine, note: `Shift ${shift}. A crew of ${this.crew.length}.` }
      : { main: 'Load the lift and leave', note: `Fill all ${snap.coresNeeded} sockets with power cells and load ${snap.quota} richium.` };
  }
}

// ---- Endings ----

const RISE = 0.9;
const climb = (t) => { const s = Math.max(0, t - RISE); return s < 2.4 ? 1.15 * s * s : 6.624 + 5.52 * (s - 2.4); };

/** A camera in the Shaft, across from the gate. */
function lookout(reach) {
  for (const [x, z] of [[2.6, 7.2], [-2.6, 7.2], [1.2, 6.4], [0, 5.2]]) {
    if (reach(LIFT.x, LIFT.z + LIFT.half + 0.6, LIFT.x + x, LIFT.z + z) > 0.98) return { x: LIFT.x + x, z: LIFT.z + z };
  }
  return { x: LIFT.x, z: LIFT.z + 4.6 };
}

/** The lift leaves, with whoever is in it. */
class Departure extends Stage {
  constructor(view, reach) {
    super(view, reach, 6.9);
    this.riders = [...view.actors.values()].filter((a) => (a.escaped || (a.mimic && a.alive)) && aboard(a)).map((a) => a.slot);
    this.stowaway = this.riders.find((slot) => view.actors.get(slot).mimic);
    this.riding = this.riders.includes(this.self);
    this.twist = this.stowaway !== undefined && this.riders.length > 1;
    if (this.twist) this.length = 6.2;
    this.eye = lookout(reach);
  }
  play(dt, staged, stage) {
    const { t } = this, { snap, actors } = staged;
    stage.lift = climb(t);
    stage.gate = 1 - clamp(t / 0.5, 0, 1) ** 2;
    if (this.passes(0.45)) this.cue('gate');
    if (this.passes(RISE)) this.cue('liftGone');
    this.travel(stage, clamp((t - RISE) / 2, 0, 1) * (this.riding ? 1 : 1 - 0.8 * this.between(3, 6)));
    // It has been standing among them the whole time.
    const wake = this.twist ? this.between(3.2, 4.3) : 0;
    if (this.twist && this.passes(3.2)) this.cue('stowaway', LIFT, this.stowaway);
    for (const slot of this.riders) {
      const a = actors.get(slot), more = { y: stage.lift };
      if (!a.mimic && slot !== this.self) {
        // Everyone takes a look at who is here.
        const middle = Math.atan2(a.x - LIFT.x, a.z - LIFT.z);
        more.yaw = more.body = a.yaw + wrap(middle - a.yaw) * this.between(1.3 + (slot % 3) * 0.3, 2.6 + (slot % 3) * 0.3);
        more.pitch = 0;
      }
      if (a.mimic) more.set = Math.min(a.set, 0.999) * (1 - smooth(wake));
      else if (wake > 0.3 && slot !== this.self) {
        const it = actors.get(this.stowaway), body = Math.atan2(a.x - it.x, a.z - it.z);
        more.yaw = more.body = more.yaw + wrap(body - more.yaw) * smooth((wake - 0.3) / 0.5);
      }
      this.put(dt, actors, a, a.x, a.z, more);
    }
    if (this.riders.length) {
      const inside = new Set(this.riders.map((slot) => DISGUISED + slot));
      const still = (p) => inside.has(p.handle) && wake === 0;
      snap.disguised = snap.disguised.filter((p) => !inside.has(p.handle) || wake === 0).map((p) => (still(p) ? { ...p, y: stage.lift } : p));
      // Until it moves, draw the prop and leave the body out.
      if (wake === 0) for (const slot of this.riders) if (snap.disguised.some((p) => p.handle === DISGUISED + slot)) actors.set(slot, { ...actors.get(slot), set: 1 });
    }
    if (this.riding && !this.me.mimic) this.#look(actors, stage, wake);
    else if (this.riding) {
      // Up in a corner of the cage, looking down at what they brought home.
      const me = actors.get(this.self), side = me.x > LIFT.x ? -1 : 1;
      const eye = { x: LIFT.x + side * 1.75, y: stage.lift + 2.25, z: LIFT.z - 1.75 };
      stage.free = { ...eye, yaw: Math.atan2(eye.x - me.x, eye.z - me.z), pitch: -Math.atan2(1.5, Math.hypot(eye.x - me.x, eye.z - me.z)), fov: 74 };
    } else {
      const y = 1.45, up = Math.atan2(Math.min(stage.lift, 5.2) + 1.1 - y, Math.hypot(this.eye.x - LIFT.x, this.eye.z - LIFT.z));
      stage.free = { ...this.eye, y, yaw: Math.atan2(this.eye.x - LIFT.x, this.eye.z - LIFT.z), pitch: up * 0.8, fov: 64 };
      const dim = 1 - 0.85 * this.between(2.6, 5.6);
      snap.power = snap.power.map((p) => p * dim);
    }
    stage.fade = this.twist ? +(t > this.length - 0.8) : this.between(this.length - 1.1, this.length - 0.2);
  }
  /** Turn a rider's head: first to whoever else made it, then to what came along. */
  #look(actors, stage, wake) {
    const me = actors.get(this.self), crew = this.riders.map((slot) => actors.get(slot)).filter((a) => !a.mimic && a.slot !== this.self);
    const it = wake ? actors.get(this.stowaway) : null;
    let to = null;
    if (it) to = it;
    else if (crew.length) to = { x: crew.reduce((n, a) => n + a.x, 0) / crew.length, z: crew.reduce((n, a) => n + a.z, 0) / crew.length };
    if (!to) return;
    if (it && !this.startled) this.pulled = 0;
    this.startled = !!it;
    const now = smooth(it ? wake / 0.45 : this.between(1.1, 2.7)), was = this.pulled ?? 0;
    this.pulled = now;
    // What is left to turn, shared out over the pull. The mouse still works underneath it.
    stage.turn = { to: Math.atan2(me.x - to.x, me.z - to.z), part: was < 1 ? (now - was) / (1 - was) : 0 };
  }
}

/** Nobody left. Stay with the one that finished it while the lamps go out. */
class Feast extends Stage {
  constructor(view, reach, witness) {
    super(view, reach, 6);
    // More than one hunter can be digesting on the last tick.
    const end = view.events.findLast(e => e.what === 'eaten');
    const hive = [...view.actors.values()].filter(a => a.mimic);
    this.last = view.actors.get(end?.b) ?? hive.find(a => a.grip === GRIP.digest || a.grip === GRIP.grapple)
      ?? hive.sort((a, b) => Math.hypot(a.x - this.me.x, a.z - this.me.z) - Math.hypot(b.x - this.me.x, b.z - this.me.z))[0]
      ?? this.me;
    const miner = view.actors.get(end?.a);
    if (miner && this.last.slot === end.b) this.shot = witness?.(view.snap, this.last, miner);
    this.angle = this.last.yaw + 0.9;
  }
  orbit(dt) {
    const { t, last } = this, angle = this.angle + t * 0.09, far = 2.7 + 1.5 * smooth(t / 5);
    const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
    const room = Math.max(0.9, far * this.reach(last.x, last.z, last.x + dx * far, last.z + dz * far) - 0.3);
    this.dist = Math.min(room, (this.dist ?? room) + dt * 1.2);
    const eye = { x: last.x + dx * this.dist, y: 1.75, z: last.z + dz * this.dist };
    return { ...eye, yaw: angle, pitch: -0.24, fov: 64 };
  }
  play(dt, { snap }, stage) {
    const { t } = this;
    stage.free = this.shot ? this.shot(t) : this.orbit(dt);
    // One sector after another. The last to go is the one you are looking at.
    if (this.passes(1.5)) this.cue('blackout');
    snap.power = snap.power.map((p, i) => (i === EMERGENCY ? p : p * (1 - smooth((t - 1.4 - (i % 4) * 0.35) / 0.5))));
    stage.fade = this.between(4.6, 5.8);
    stage.lift = 9;
  }
}

/** The grid dies with somebody still down here. */
class LightsOut extends Stage {
  constructor(view, reach) {
    super(view, reach, 5.4);
    this.eye = lookout(reach);
  }
  play(dt, { snap, actors }, stage) {
    const { t, me } = this, alive = me.alive && !me.escaped;
    if (this.passes(0.1)) this.cue('blackout');
    const dip = t < 0.9 ? (Math.sin(t * 41) + Math.sin(t * 67) > 0.2 ? 0.7 : 0.15) : 0;
    snap.power = snap.power.map((p, i) => (i === EMERGENCY ? p : p * dip));
    stage.lift = 9;
    if (alive && me.mimic) stage.echo = smooth((t - 1.9) / 0.8);
    if (alive && me.mimic && this.passes(2)) this.cue('sonar', me, me.slot, 33);
    if (alive && !me.mimic) {
      // The helmet lamp is the last white light in the mine.
      const lamp = t < 2.7 || (t < 3.5 && Math.sin(t * 53) + Math.sin(t * 31) > 0.5);
      actors.set(me.slot, { ...me, vx: 0, vz: 0, held: HELD.no, job: JOB.none, lamp });
      if (this.passes(3.5)) this.cue('blackout');
      for (const [n, near] of [[2.9, 6], [3.4, 4], [3.8, 2.4], [4.2, 1.2]]) {
        const angle = me.yaw + 2.6 + n * 1.7;
        if (this.passes(n)) this.cue('skitter', { x: me.x + Math.sin(angle) * near, z: me.z + Math.cos(angle) * near });
      }
    } else if (!alive) {
      stage.free = { ...this.eye, y: 1.5, yaw: Math.atan2(this.eye.x - LIFT.x, this.eye.z - LIFT.z), pitch: 0.12, fov: 64 };
    }
    stage.fade = this.between(4.3, 5.2);
  }
}

export function ending(view, reach, witness) {
  const { outcome } = view.snap;
  if (outcome === OUTCOME.eaten) return new Feast(view, reach, witness);
  if (outcome === OUTCOME.dark) return new LightsOut(view, reach);
  return new Departure(view, reach);
}
