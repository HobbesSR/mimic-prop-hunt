// Pulling somebody out of a hunter's arms, on the side of whoever is looking. There is no dial.
// The arms are weak on one side, the catch gets dragged that way, and you swing to stay with it.
import { HELD, JOB, PULL_ARC } from './core.js';
import { clamp, ease, wrap } from './session.js';

/** How far a caught miner can look round before their own arms leave the picture, sideways and up or down. */
const CAUGHT = { arc: 0.4, tip: 0.26 };
/** Down at somebody on their knees, for whoever is pulling. */
const DOWN = { pitch: -0.42, tip: 0.36 };

/**
 * Which way this player has to swing, 1 being right, and how badly from 0 to 1. `well` says the
 * struggle is going their way. A hunter wants to be wherever the crew are not pulling. It goes on the
 * way it `was` going until they catch up with it at the end of its reach, and then swings back.
 */
export function urge(c, hive, was = 0) {
  const gap = c.side - (hive ? c.pull : c.lean), over = Math.abs(gap) - c.half;
  if (!hive) return { well: over <= 0, way: Math.sign(gap), much: clamp(over / 0.4 + 0.25, 0, 1) * (over > 0) };
  const on = over > 0 ? Math.sign(gap) : was || Math.sign(gap) || 1, stuck = over <= 0 && on * c.lean > 0.9;
  return { well: over > 0, way: stuck ? -on : on, much: clamp(-over / c.half, 0, 1) };
}

/**
 * How a struggle feels to whoever is in it. `on` rises while it goes their way and `stay` the longer
 * it does. `beat` jumps as they land it and at every heave that works, and dies away. `tore` is how
 * good a heave this frame brought, or 0.
 */
export class Purchase {
  on = 0; stay = 0; beat = 0; tore = 0; off = 1;
  update(dt, { snap, actors, events }) {
    const c = snap.me.contest, me = actors.get(snap.slot);
    this.tore = 0;
    if (!c || !me) return void Object.assign(this, { on: 0, stay: 0, beat: 0, off: 1 });
    const hive = me.mimic, caught = !!snap.me.held, { well } = caught ? { well: false } : urge(c, hive);
    this.beat *= Math.exp(-4.5 * dt);
    // Only a real landing counts, not a flicker at the edge.
    if (well && this.off > 0.2) this.beat = 1;
    this.off = well ? 0 : this.off + dt;
    this.on += ((well ? 1 : 0) - this.on) * ease(14, dt);
    this.stay = clamp(this.stay + (well ? dt / 1.6 : -4 * dt), 0, 1);
    for (const e of events) {
      if (e.what !== 'strike') continue;
      const by = actors.get(e.a), mine = e.a === snap.slot;
      // Those who are pulled about feel every pair of hands. Those who pull feel their own.
      const helping = by?.job === JOB.pull && (by.partner >= 0
        ? by.partner === (hive ? me.partner : me.slot)
        : Math.hypot(by.x - me.x, by.z - me.z) < 4);
      if (!mine && !((hive || caught) && helping)) continue;
      const good = hive ? (e.b <= 0 ? 0.7 : 0) : Math.max(0, e.b);
      if (good) this.beat = Math.max(this.beat, 0.4 + 0.6 * good);
      if (!hive) this.tore = Math.max(this.tore, good);
    }
  }
}

/** The yaw that swings this far to the right. */
export const swingTo = (c, lean) => c.base - clamp(lean, -1, 1) * PULL_ARC;

/** How far everybody else can see somebody has swung, from the way they face and where the catch is. */
export const swungBy = (yaw, from, to) => clamp(-wrap(yaw - Math.atan2(from.x - to.x, from.z - to.z)) / PULL_ARC, -1, 1);

/** The view a grip leaves you: the middle and how far to each side. Null when you can look anywhere. */
export function grip(snap, me, hunter, pitch) {
  const c = snap.me.contest;
  if (snap.me.held === HELD.grappled && hunter) {
    return { by: `held ${hunter.slot}`, yaw: Math.atan2(me.x - hunter.x, me.z - hunter.z), arc: CAUGHT.arc, pitch, tip: CAUGHT.tip };
  }
  if (!c) return null;
  if (me.mimic) return { by: 'hunter', yaw: c.base, arc: PULL_ARC };
  return { by: 'pull', yaw: c.base, arc: PULL_ARC, ...DOWN };
}

/** Keeps the view inside a grip. It is drawn in at first, and then the edge is hard. */
export class Lock {
  by = null;
  hold(dt, input, grip, still) {
    if (!grip) return void (this.by = null);
    if (this.by !== grip.by) [this.by, this.set] = [grip.by, false];
    const k = this.set || still ? 1 : ease(11, dt);
    const over = (off, most) => off - clamp(off, -most, most);
    const yaw = over(wrap(input.yaw - grip.yaw), grip.arc);
    const pitch = grip.tip ? over(input.pitch - grip.pitch, grip.tip) : 0;
    input.yaw -= yaw * k;
    input.pitch -= pitch * k;
    this.set ||= Math.abs(yaw) + Math.abs(pitch) < 0.02;
  }
}

// Older films carried the bearing in the helper's own view. Read the positions
// from the same frame, before interpolation. Other viewers only have distance.
function recordedPartner(helper, snap, actors) {
  const frame = snap?.actors ?? actors;
  const from = frame.find(a => a.slot === helper.slot) ?? helper;
  const base = snap?.slot === helper.slot ? snap.me?.contest?.base : undefined;
  let best = Infinity, slot = -1;
  for (const a of frame) {
    if (a.held !== HELD.grappled || a.slot === helper.slot) continue;
    const x = from.x - a.x, z = from.z - a.z, gap = Math.hypot(x, z);
    if (gap >= 2.6) continue;
    const error = base === undefined ? gap : Math.abs(wrap(Math.atan2(x, z) - base));
    if (error < best) { best = error; slot = a.slot; }
  }
  return slot;
}

export function pullTarget(helper, snap, actors = snap?.actors ?? []) {
  const slot = helper.partner >= 0 ? helper.partner : recordedPartner(helper, snap, actors);
  return actors.find(a => a.slot === slot && a.held === HELD.grappled) ?? null;
}

/**
 * Where the bodies are in a struggle: who is caught by whom, how tightly, and how far the catch is
 * dragged to one side, in metres. Only the three sides are told which side, and everybody else sees
 * how far the arms have come open from whoever is pulling.
 */
export function bout({ snap, actors }) {
  const me = actors.get(snap.slot), c = snap.me.contest;
  const near = (a) => Math.hypot(a.x - me.x, a.z - me.z);
  const people = [...actors.values()];
  const bouts = new Map(), hunterOf = (v) => people.find((a) => a.mimic && a.partner === v.slot);
  // They come out of its lap as the arms open.
  const out = (v, hold) => {
    const h = hunterOf(v), gap = h ? Math.hypot(v.x - h.x, v.z - h.z) || 1 : 1, k = h ? 0.24 * (1 - hold) / gap : 0;
    return { hold, x: h ? (v.x - h.x) * k : 0, z: h ? (v.z - h.z) * k : 0 };
  };
  for (const a of people) {
    if (a.job !== JOB.pull) continue;
    const v = pullTarget(a, snap, people);
    if (!v) continue;
    const hold = Math.min(1 - a.jobT, bouts.get(v.slot)?.hold ?? 1);
    bouts.set(v.slot, out(v, hold));
  }
  if (!c || !me) return bouts;
  const caught = me.mimic ? actors.get(me.partner) : snap.me.held ? me : pullTarget(me, snap, people);
  if (!caught || !hunterOf(caught)) return bouts;
  // Right, for somebody who looks straight down the middle. The hunter's lens is its own affair.
  const yaw = me.mimic ? Math.atan2(me.x - caught.x, me.z - caught.z) : c.base;
  const far = Math.tan(c.side * PULL_ARC) * clamp(me.mimic || caught === me ? 1 : near(caught), 0.7, 1.15);
  const { x, z } = out(caught, c.hold);
  bouts.set(caught.slot, { hold: c.hold, x: x + Math.cos(yaw) * far, z: z - Math.sin(yaw) * far, mine: true });
  return bouts;
}
