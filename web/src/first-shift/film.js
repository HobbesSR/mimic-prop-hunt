import { BTN, JOB, TICK } from '../core.js';
import { clamp } from '../session.js';
import { FIND } from '../gfx/find.js';
import { recoveryCues } from '../workshop.js';

const INTRO = 144;
const OUTRO = 108;
const FPS = 30;

// LocalSession normally shares one changing light map across all frames.
// A shot of a live machine must keep its light even after the circuit trips.
function lightReading(harm, last, dt) {
  if (!harm?.at) return null;
  if (!harm.slide(dt) && last) return last;
  return { at: harm.at, shown: harm.shown.slice(), slide() { return false; } };
}

/** The demonstrator uses the same buttons and axes as a live attempt. */
export function demonstrate(r) {
  const step = r.action;
  let command = {};
  if (r.awaitRelease) {
    if (r.since * TICK < 0.75) command = { buttons: BTN.use };
  } else if (step && r.since >= (step.delay ?? 78)) {
    const demo = typeof step.demo === 'function' ? step.demo(r) : step.demo;
    command = typeof demo === 'number' ? { buttons: demo } : demo;
  }
  const { yaw, pitch } = r.body;
  return { yaw, pitch, buttons: 0, mx: 0, mz: 0, ...command };
}

function wideShot([x, y, z, tx, ty, tz], progress) {
  return {
    x, y, z, yaw: Math.atan2(x - tx, z - tz), pitch: Math.atan2(ty - y, Math.hypot(x - tx, z - tz)),
    fov: 65 - 8 * progress,
  };
}

/** Keep a single short take in memory. Seeking selects a view and never
 * fires a control again. Only forward playback crosses one-shot events. */
export class Film {
  constructor(r, still = false) {
    this.frames = [];
    this.cuts = [];
    this.playing = false;
    this.continuous = false;
    this.time = this.cursor = 0;
    r.recording = true;
    r.elapsed = r.since = -INTRO;
    const pilot = { sample: () => demonstrate(r) };
    let last = null, lastCue = null, light = null;
    while (!r.failure && r.elapsed < 45 / TICK) {
      const intro = r.elapsed < 0;
      const part = intro ? -1 : r.index;
      if (last !== part) {
        last = part;
        this.cuts.push(this.frames.length);
      }
      const changing = r.now.me.job === JOB.morph || r.now.me.job === JOB.shed;
      const shot = intro ? r.lesson.shot : r.passed ? r.lesson.ending : changing && r.lesson.change;
      const out = OUTRO * (r.lesson.endingSpeed ?? 1);
      const progress = intro ? 1 + r.elapsed / INTRO : r.passed ? r.since / out : r.now.me.jobT;
      const cue = intro ? { title: r.lesson.title, hint: r.lesson.intro } : r.hint();
      // Progress readings change every tick but belong to one instruction.
      const cueTitle = cue.title.replace(/ ? \d+%$/, '');
      if (lastCue !== null && lastCue !== cueTitle && this.cuts.at(-1) !== this.frames.length) {
        this.cuts.push(this.frames.length);
      }
      lastCue = cueTitle;
      // A long incubation can pass quickly and a fleeting scan in slow
      // motion. The simulation still advances one ordinary tick at a time.
      const speed = r.passed ? r.lesson.endingSpeed ?? 1 : r.action.speed?.(r) ?? 1;
      const before = r.now;
      const view = r.frame(speed / FPS, pilot);
      recoveryCues(view, before);
      light = lightReading(view.harm, light, speed / FPS);
      view.harm = light;
      const { yaw, pitch } = r.body;
      const look = { yaw, pitch };
      if (shot) look.free = wideShot(shot, still ? 0.5 : progress);
      // Let a hunter see how its cover reads across the room. Get the
      // ordinary prop list from the miner's seat, including its omissions.
      const reverse = !!shot && r.team === 'mimic' && view.snap.me.set === 1;
      if (reverse) {
        const snap = r.partner();
        view.snap = snap;
        view.work = snap.me.work;
        view.actors = new Map(snap.actors.map(a => [a.slot, a]));
        view.events = snap.events;
        view.harm = null;
      }
      // The hunter can swing either way until an arm reaches its limit.
      // Keep the demonstrator's choice even when the film jumps backwards.
      if (view.snap.me.contest) view.swing = r.way ?? 0;
      // A pull can reach a corner or seat a plug during this frame. Teach
      // the key on the visible panel, including when paused on that tick.
      const shown = !reverse && view.work && part === r.index ? r.hint() : cue;
      this.frames.push({ view, look, cue: shown, part, speed, reverse, buttons: r.buttons });
      if (r.passed && r.since >= out) break;
    }
    if (!r.passed) throw new Error('Could not demonstrate ' + r.lesson.id + ' step ' + (r.index + 1) + '. ' + r.failure);
    this.length = this.frames.length - 1;
  }

  seek(frame) {
    this.playing = false;
    this.time = this.cursor = clamp(Math.round(frame), 0, this.length);
    this.jumped = true;
  }

  skip(direction) {
    const next = direction > 0 ? this.cuts.find(c => c > this.cursor) : this.cuts.findLast(c => c < this.cursor);
    this.seek(next ?? (direction > 0 ? this.length : 0));
  }

  replay() {
    this.seek(0);
  }

  frame(dt) {
    const first = this.cursor;
    if (this.playing) {
      const target = Math.min(this.length, this.time + dt * FPS);
      const nextCut = this.continuous ? undefined : this.cuts.find(c => c > this.cursor && c <= target);
      this.time = nextCut ?? target;
      this.cursor = Math.floor(this.time);
      if (nextCut !== undefined) this.playing = false;
      if (this.cursor === this.length) this.playing = false;
    }
    const at = this.frames[this.cursor];
    const events = [];
    for (let i = first + 1; i <= this.cursor; i++) events.push(...this.frames[i].view.events);
    const history = this.jumped ? this.history(first) : null;
    const quiet = !this.playing && !this.paused;
    this.paused = !this.playing;
    this.jumped = false;
    return { ...at, history, quiet, view: { ...at.view, events } };
  }

  // Seek restores the scanner, recent finds and sound rings without replaying audio.
  history(index) {
    const now = this.frames[index].view.snap.time;
    // A receipt can be followed by several confirmations on the same tick.
    // Walk forward so the HUD sees them in exactly the order they happened.
    let start = index;
    while (start > 0 && now - this.frames[start - 1].view.snap.time <= FIND.seconds) start--;
    const history = [];
    for (let i = start; i <= index; i++) {
      const { snap, events } = this.frames[i].view;
      const age = now - snap.time;
      // A cartridge can fill the scanner. Its receipt needs the charge before the pickup.
      const sweepBefore = this.frames[i - 1]?.view.snap.me.sweep?.charge;
      for (const event of events) history.push({ event, age, sweepBefore });
    }
    return history;
  }
}
