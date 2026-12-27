// An editor for a finished chronicle. The same choices drive the map, the
// seed search and the camera in a re-simulated shift. Times are match seconds.
import { END, KINDS } from './core.js';
import { clock, shape } from './honours.js';

const wait = seconds => seconds < 1 ? 'less than a second' : seconds < 60 ? Math.floor(seconds) + ' s' : clock(seconds);
const subjects = {
  trap: 'box', rescue: 'hand', catch: 'mimic', scan: 'scan', load: 'cell', call: 'call', ending: 'lift',
};
const props = { crate: 'case', toolbox: 'box', locker: 'locker', 'ore cart': 'wagon' };
const overlap = (a, b) => a.from < b.to && b.from < a.to;

/** A grip and its outcome belong in the same shot. Favour a change of fortune,
 * then a different kind of encounter, with a small bias for the player's part. */
export function highlights(report, name, mine = new Set()) {
  const candidates = [];
  const grips = new Map(), saves = new Map();
  const add = (event, type, title, lead, result, score, cast, shot = {}) => {
    const { focus = event, subject = subjects[type], reading } = shot;
    // Keep the scanner on screen before a trusted lid opens.
    const from = Math.max(0, Math.min(focus.time - 4, (reading?.time ?? Infinity) - 2));
    const to = Math.min(report.time, event.time + 3);
    if (to <= from) return;
    candidates.push({
      type, title, lead, result, subject, from, to,
      reading: reading && { time: reading.time, result: reading.what === 'bluffed' ? 'clear' : 'mimic', shiver: true },
      time: event.time, x: focus.x, z: focus.z,
      cast, score: score + (cast.some(slot => mine.has(slot)) ? 12 : 0),
    });
  };

  for (const e of report.beats) {
    const { a, b, time } = e;
    if (e.what === 'grapple') {
      grips.set(a, e);
    } else if (e.what === 'freed' || e.what === 'eaten') {
      const grip = grips.get(a);
      grips.delete(a);
      const saved = e.what === 'freed', rescue = saved && a !== b;
      if (rescue) saves.set(a, e);
      if (!grip) {
        // A quick rescue can break the snare before it becomes a grapple.
        if (rescue) add(e, 'rescue', 'Before the grip closes', `${name(a)} is in reach.`,
          `${name(b)} gets ${name(a)} free.`, 43, [b, a]);
        continue;
      }
      const hunter = grip.b % 100;
      const trap = grip.b >= 100 && report.hides.find(h => h.slot === hunter && h.end === END.opened && Math.abs(h.to - grip.time) < 0.1);
      const lied = trap && (trap.trusted & (1 << a));
      const lead = trap ? `${name(a)} reaches into ${shape(trap)}. ${name(hunter)} has waited ${wait(trap.to - trap.from)} inside.`
        : `${name(hunter)} closes in on ${name(a)}.`;
      // The first slot is the camera. Follow the hand on a lid or the approaching rescuer.
      const cast = [a, hunter];
      if (rescue) {
        if (trap) cast.push(b);
        else cast.unshift(b);
      }
      let result, type, title, score;
      if (saved) {
        result = rescue ? `${name(b)} frees ${name(a)} after ${wait(time - grip.time)} in the grip.` : `${name(a)} gets loose.`;
        type = 'rescue';
        title = rescue ? `${name(b)} steps in` : 'Slipped away';
        score = rescue ? 58 + Math.min(15, time - grip.time) : 28;
      } else {
        result = `${name(hunter)} eats ${name(a)}.`;
        type = 'catch';
        title = 'In the jaws';
        score = 47;
      }
      if (trap) {
        type = 'trap';
        title = lied ? 'It read clear' : 'The last pull';
        score += lied ? 65 : 35;
        if (lied) result = `The scan was a bluff. ${result}`;
      }
      const reading = lied ? report.beats.findLast(beat => beat.what === 'bluffed'
        && beat.a === a && beat.b === hunter && beat.time >= Math.max(trap.from, grip.time - 8)
        && beat.time <= grip.time) : undefined;
      const subject = trap ? props[KINDS[trap.kind]?.name] : undefined;
      add(e, type, title, lead, result, score, cast, { focus: grip, subject, reading });
    } else if (e.what === 'bluffed' || e.what === 'scanMimic') {
      const lied = e.what === 'bluffed';
      add(e, 'scan', lied ? 'Holding its breath' : 'Caught on the trace',
        `${name(a)} checks a suspicious shape.`,
        lied ? `${name(b)} fools the scanner. ${name(a)} gets a clear reading.` : `${name(a)} exposes ${name(b)}.`,
        lied ? 74 : 38, [a, b], { reading: e });
    } else if (e.what === 'coreFed' || e.what === 'oreBanked') {
      const save = saves.get(a);
      saves.delete(a);
      const comeback = save && time - save.time < 30;
      const delivery = e.what === 'coreFed' ? 'loads a cell' : `banks ${b} richium`;
      add(e, 'load', comeback ? 'Worth the rescue' : 'Back to the Shaft',
        comeback ? `${name(save.b)} freed ${name(a)} ${wait(time - save.time)} before this delivery.` : `${name(a)} brings a load home.`,
        `${name(a)} ${delivery} at the lift.`, comeback ? 82 : 20, [a], { subject: e.what === 'coreFed' ? 'cell' : 'heap' });
    } else if (e.what === 'liftCalled') {
      add(e, 'call', 'Hold the gate', `${name(a)} works the call box.`, 'The lift is coming. Now the crew has to hold the Shaft.', 46, [a]);
    } else if (e.what === 'liftGone') {
      add(e, 'ending', a ? 'The ride out' : 'An empty cage', 'The lift is about to leave.',
        a ? `${a} ${a === 1 ? 'miner escapes' : 'miners escape'}.` : 'The doors close without the crew.', 85, []);
    }
  }

  const cuts = [];
  const value = c => c.score - (cuts.some(chosen => chosen.type === c.type) ? 38 : 0);
  while (candidates.length && cuts.length < 5) {
    candidates.sort((p, q) => value(q) - value(p) || p.time - q.time);
    const next = candidates.shift();
    if (!cuts.some(c => overlap(next, c))) cuts.push(next);
  }
  return cuts.sort((p, q) => p.from - q.from);
}

/** Cut past the walks between encounters. Hold the consequence long enough
 * to read even when the match ends on the event itself. */
export class Reel {
  constructor(cuts) {
    this.cuts = cuts;
    this.select(0);
  }

  get current() { return this.cuts[this.index]; }
  get caption() { return this.time >= this.current.time ? this.current.result : this.current.lead; }

  select(index) {
    this.index = index;
    this.seek(this.current.from);
  }
  seek(time) {
    this.time = Math.max(this.current.from, Math.min(this.current.to, time));
    this.hold = Math.max(0.7, 3.6 - (this.current.to - this.current.time));
    this.ended = false;
  }
  step(dt) {
    if (this.time < this.current.to) {
      this.time = Math.min(this.current.to, this.time + dt);
    } else if ((this.hold -= dt) <= 0) {
      if (this.index + 1 < this.cuts.length) this.select(this.index + 1);
      else this.ended = true;
    }
  }
}
