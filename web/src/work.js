import {
  BTN, JOB, TICK, DIAL_SPEED, PICK_RADIUS, PICK_SPEED,
  WORK_AIM, WORK_EARLY, WORK_NUDGE, WORK_PAUSE, WORK_SWIPE, WORK_TURN,
} from './core.js';

const dial = job => job === JOB.callLift || job === JOB.resupply;
export const splices = job => job === JOB.repair || job === JOB.rebuild || job === JOB.assemble;

// A handle can be reused. Compare the destinations, skipping track[0]
// because it carries the changing contact time on picks and patch bays.
export function samePanel(a, b) {
  return a.id === b.id && a.job === b.job && a.track.length === b.track.length &&
    a.track.every((p, i) => !i || p.x === b.track[i].x && p.z === b.track[i].z);
}

// The direction shown on a miner's panel. A seated plug, a pick in the
// rock and a needle inside the band all need a steady hand instead.
export function workDirection(work) {
  const target = work.track[work.stop + 1];
  if (!target) return null;
  const x = target.x - work.x;
  if (dial(work.job)) {
    // The second coordinate on a dial is the half-width of the contact.
    return Math.abs(x) > target.z ? { x: Math.sign(x), z: 0 } : null;
  }
  const z = target.z - work.z;
  const distance = Math.hypot(x, z);
  return distance ? { x: x / distance, z: z / distance } : null;
}

// The server may already have enough motion on the way to make contact.
// Sending more can drive the needle through the band, or the pick beyond
// the next crystal. A bolt or wheel has a physical stop at every turn.
function contactPending(work, toward, inFlight) {
  const needle = dial(work.job);
  if (!needle && work.job !== JOB.mine && !splices(work.job)) return false;
  const target = work.track[work.stop + 1];
  const distance = needle ? Math.abs(target.x - work.x) - target.z
    : Math.hypot(target.x - work.x, target.z - work.z) - PICK_RADIUS;
  let sent = 0;
  for (const i of inFlight) {
    if (i.buttons & BTN.hand) sent += i.mx * toward.x + i.mz * toward.z;
  }
  return sent * TICK * (needle ? DIAL_SPEED : PICK_SPEED) >= distance;
}

// Keep the index finger on E. The thumb can take D's place.
const left = { x: -1, z: 0, key: 'A' }, right = { x: 1, z: 0, key: 'Space' };
const up = { x: 0, z: 1, key: 'W' }, down = { x: 0, z: -1, key: 'S' };
const keys = {
  KeyA: left, ArrowLeft: left, KeyD: right, ArrowRight: right, Space: right,
  KeyW: up, ArrowUp: up, KeyS: down, ArrowDown: down,
};

export function nearestKey({ x, z }) {
  if (Math.abs(x) >= Math.abs(z)) return x > 0 ? right.key : left.key;
  return z > 0 ? up.key : down.key;
}

const dot = (a, b) => a.x * b.x + a.z * b.z;
// A single key can reach even a diagonal socket.
const onCourse = (aim, target) => dot(aim, target) >= WORK_AIM;

/** One tap or wrist motion steers one leg of the current mechanism. The
 * simulation still moves the hand at its usual speed and makes contact. */
export class WorkInput {
  constructor() {
    this.work = null;
    this.toward = null;
    this.clear();
  }

  clear() {
    this.pulling = false;
    this.nudge = 0;
    this.early = this.stroke = null;
  }

  guide(work) {
    const old = this.work;
    if (!work || (old && (!samePanel(old, work) || work.stop < old.stop || work.stop > old.stop + 1))) {
      this.clear();
    } else if (old && old.stop !== work.stop) {
      this.pulling = false;
      this.nudge = 0;
      if (this.stroke) this.stroke.x = this.stroke.z = this.stroke.peak = 0;
    }
    this.work = work;
    this.toward = work && workDirection(work);
    if (this.early && this.toward && !this.pulling) {
      this.pull(this.early);
      this.early = null;
    }
  }

  tap(code) {
    if (keys[code]) this.pull({ aim: keys[code], code });
  }

  pull(input) {
    if (this.pulling || !this.toward) {
      this.early = { ...input, remaining: WORK_EARLY };
    } else if (onCourse(input.aim, this.toward)) {
      this.pulling = true;
      if (input.stroke) input.stroke.used = input.aim;
    }
  }

  move(x, z, sensitivity, time) {
    if (!x && !z) return;
    if (!this.stroke || time - this.stroke.at > WORK_PAUSE * 1000) {
      this.stroke = { x: 0, z: 0, peak: 0, at: time };
    }
    const stroke = this.stroke;
    // Measure the heading over a short stretch. A mouse can deliver a
    // diagonal as alternating one-pixel horizontal and vertical events.
    if (stroke.x * x + stroke.z * z < 0) stroke.x = stroke.z = 0;
    stroke.x += x;
    stroke.z += z;
    const length = Math.hypot(stroke.x, stroke.z);
    // Jitter at rest must neither nudge the hand nor keep a drag alive.
    // Only count new travel, even after a small reversal.
    if (length < WORK_NUDGE || length <= stroke.peak) return;
    stroke.peak = length;
    stroke.at = time;
    const aim = { x: stroke.x / length, z: stroke.z / length };
    const travel = length * Math.sqrt(sensitivity) / WORK_SWIPE;
    // Move from the first few pixels. A short swipe carries to the stop.
    if (travel < 1) {
      if (!stroke.used && this.toward && onCourse(aim, this.toward)) this.nudge = travel;
      return;
    }
    stroke.x = stroke.z = stroke.peak = 0;
    // A continuous drag has to turn before it can make another pull.
    if (stroke.used && dot(aim, stroke.used) > WORK_TURN) return;
    stroke.used = null;
    this.pull({ aim, stroke });
  }

  sample(held, inFlight) {
    // A key pressed early can stay down through the corner. Once used,
    // it takes another keydown to move again.
    if (this.early && !held.has(this.early.code)) {
      this.early.remaining -= TICK;
      if (this.early.remaining <= 0) this.early = null;
    }
    const speed = this.pulling ? 1 : this.nudge;
    this.nudge = 0;
    if (!speed || !this.toward) return null;
    if (inFlight?.length && contactPending(this.work, this.toward, inFlight)) return null;
    return { x: speed * this.toward.x, z: speed * this.toward.z };
  }
}
