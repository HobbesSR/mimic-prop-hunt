// An editor for a finished chronicle. The same choices drive the map, the
// seed search and the camera in a re-simulated shift. Times are match seconds.
import { END } from './core.js';
import { propPicture } from './illustrations.js';
import { clock, shape } from './honours.js';

const wait = seconds => seconds < 1 ? 'less than a second' : seconds < 60 ? Math.floor(seconds) + ' s' : clock(seconds);
const subjects = {
  trap: 'box', rescue: 'hand', catch: 'mimic', scan: 'scan', load: 'cell', call: 'call', ending: 'lift',
};

// Allow an immediate cut to a delivery by the miner just set free, or
// from a fight at the gate to the departing lift.
function leadsTo(first, next) {
  if (next.type === 'ending') {
    return first.to > next.from && ['rescue', 'catch', 'trap'].includes(first.type);
  }
  const rescue = first.cues.at(-1).rescue;
  return first.time === next.savedAt && rescue?.slice(1).includes(next.cast[0]);
}

function fits(first, next) {
  // A quarter second in motion after the save, then a second to see
  // the gate or the delivery before the next result.
  return first.to <= next.from || next.time - first.time >= 1.25 && leadsTo(first, next);
}

/** A grip and its outcome belong in the same shot. */
function encounters(report, name, mine = new Set()) {
  const candidates = [];
  // A full chronicle ends with either a departure or the loss of the last miner.
  const finish = report.beats.findLast(e => e.what === 'liftGone' || e.what === 'eaten');
  const grips = new Map(), saves = new Map();
  const add = (event, type, title, lead, result, score, cast, shot = {}) => {
    const { focus = event, subject = subjects[type], reading, outcome = subject } = shot;
    // Keep the scan or sweep on screen before a trusted lid opens.
    const from = Math.max(0, Math.min(focus.time - 4, (reading?.time ?? Infinity) - 2, (shot.tag?.time ?? Infinity) - 1));
    const to = Math.min(report.time, event.time + 3);
    if (to <= from) return;
    if (shot.rescue?.length > 2) {
      cast.push(...shot.rescue.slice(2));
      score += 55;
    }
    // Advance the pictures only when the corresponding action happens.
    const cues = shot.cues ?? [{ time: from, subject, text: lead, pair: shot.before, title: shot.opening }];
    cues.push({ time: event.time, subject: outcome, text: result, pair: shot.after ?? [subject, outcome], rescue: shot.rescue });
    candidates.push({
      type, title, lead, result, subject, from, to, cues, savedAt: shot.savedAt, closing: event === finish,
      reading: reading && { time: reading.time, result: reading.what === 'bluffed' ? 'clear' : 'mimic', shiver: true },
      time: event.time, contact: focus.time, x: focus.x, z: focus.z,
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
      const saved = e.what === 'freed';
      const rescue = saved && a !== b ? [b, a] : undefined;
      if (rescue) {
        saves.set(a, e);
        // A single spray can release more than one miner, even before
        // the second snare closes. Keep the helper first for the helmets.
        for (const other of report.beats) {
          if (other.what === 'freed' && other.time === time && other.b === b
              && other.a !== b && other.a !== a) rescue.push(other.a);
        }
      }
      const together = rescue?.length > 2
        ? `${name(b)} frees ${new Intl.ListFormat('en').format(rescue.slice(1).map(name))}.` : null;
      if (!grip) {
        // A quick rescue can break the snare before it becomes a grapple.
        if (rescue) add(e, 'rescue', 'Before the grip closes', `${name(a)} is in reach.`,
          together ?? `${name(b)} gets ${name(a)} free.`, 43, [b, a],
          { before: ['mimic', 'walker'], outcome: 'freed', rescue });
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
        result = together ?? (rescue ? `${name(b)} frees ${name(a)} after ${wait(time - grip.time)} in the grip.`
          : `${name(a)} gets loose.`);
        type = 'rescue';
        title = rescue ? `${name(b)} steps in` : 'Slipped away';
        score = rescue ? 58 + Math.min(15, time - grip.time) : 28;
      } else {
        result = `${name(hunter)} eats ${name(a)}.`;
        type = 'catch';
        title = e === finish ? 'One miner left' : 'In the jaws';
        score = 47;
      }
      // Both the miner and the hiding spell must match. Another hunter may have answered nearby.
      const beforeOpening = what => report.beats.findLast(beat => beat.what === what
        && beat.a === a && beat.b === hunter && beat.time >= Math.max(trap.from, grip.time - 8)
        && beat.time <= grip.time);
      const reading = lied ? beforeOpening('bluffed') : undefined;
      const tag = trap ? beforeOpening('tagAnswered') : undefined;
      if (trap) {
        type = 'trap';
        score += lied ? 65 : 35;
        // A tag gets its own reveal at the grab. Keep the rescue or loss for the last frame.
        if (!tag) {
          title = lied ? 'It read clear' : 'The last pull';
          if (lied) result = `The scan was a bluff. ${result}`;
        }
      }
      const subject = trap ? propPicture(trap.kind) : subjects[type];
      const cues = [];
      const sweepFirst = tag && (!reading || tag.time < reading.time);
      if (sweepFirst) {
        cues.push({ time: 0, subject: 'scan', pair: ['scan', 'target'], title: 'A gear sweep', text: `${name(a)} looks for a cell or a drill.` });
      } else if (reading) {
        cues.push({ time: 0, subject: 'scan', pair: [subject, 'scan'], title: 'The scan', text: `${name(a)} checks ${shape(trap)}.` });
      }
      if (reading) {
        cues.push({
          time: reading.time, subject: 'trusted', pair: [subject, 'trusted'], title: tag ? 'It read clear' : undefined,
          text: `${name(a)} reaches into ${shape(trap)}.`,
        });
      } else if (!tag) {
        cues.push({ time: 0, subject, pair: trap ? [subject, 'bolt'] : ['mimic', 'walker'],
          title: trap ? undefined : 'In reach', text: trap ? `${name(a)} reaches into ${shape(trap)}.` : lead });
      }
      if (tag) {
        cues.push({
          time: tag.time, subject: 'target', pair: ['scan', 'target'], title: 'A gear tag answers',
          text: `${name(a)} spends a charge. There’s ${shape(trap)} on that bearing.`,
        });
        cues.sort((left, right) => left.time - right.time);
      }
      cues.push({
        time: grip.time, subject: 'grip', pair: [trap ? subject : 'mimic', 'grip'], title: tag ? 'A fake tag' : trap ? undefined : 'In the grip',
        text: tag ? `${name(hunter)} sent the signal. Now it has ${name(a)}.`
          : trap ? `${name(hunter)} waited ${wait(trap.to - trap.from)} inside.` : `${name(hunter)} has ${name(a)}.`,
      });
      const outcome = saved ? 'freed' : 'lost';
      add(e, type, title, lead, result, score, cast, {
        focus: grip, subject, reading, tag, cues, outcome, after: ['grip', outcome], rescue,
      });
    } else if (e.what === 'bluffed' || e.what === 'scanMimic') {
      const lied = e.what === 'bluffed';
      const hide = report.hides.findLast(h => h.slot === b && h.from <= time && time <= h.to + 0.1);
      const disguise = hide && propPicture(hide.kind);
      const result = lied ? 'trusted' : 'mimic';
      add(e, 'scan', lied ? 'Holding its breath' : 'Caught on the trace',
        `${name(a)} checks a suspicious shape.`,
        lied ? `${name(b)} fools the scanner. ${name(a)} gets a clear reading.` : `${name(a)} exposes ${name(b)}.`,
        lied ? 74 : 38, [a, b], {
          reading: e, outcome: result, opening: 'The scan',
          before: [disguise ?? 'walker', 'scan'], after: [disguise ?? 'scan', result],
        });
    } else if (e.what === 'coreFed' || e.what === 'oreBanked') {
      const save = saves.get(a);
      saves.delete(a);
      const comeback = save && time - save.time < 30;
      const savedAt = comeback ? save.time : undefined;
      const delivery = e.what === 'coreFed' ? 'loads a cell' : `banks ${b} richium`;
      add(e, 'load', comeback ? 'Worth the rescue' : 'Back to the Shaft',
        comeback ? `${name(save.b)} freed ${name(a)} ${wait(time - save.time)} before this delivery.` : `${name(a)} brings a load home.`,
        `${name(a)} ${delivery} at the lift.`, comeback ? 82 : 20, [a],
        e.what === 'coreFed'
          ? { subject: 'cell', savedAt, before: ['cell', 'lift'], outcome: 'socket' }
          : { subject: 'heap', savedAt, before: ['heap', 'lift'], outcome: 'cart' });
    } else if (e.what === 'liftCalled') {
      add(e, 'call', 'Hold the gate', `${name(a)} works the call box.`, 'The lift is coming. Hold the Shaft.', 46, [a],
        { before: ['call', 'wait'], outcome: 'lift' });
    } else if (e.what === 'liftGone') {
      add(e, 'ending', a ? 'The ride out' : 'An empty cage', 'The lift is about to leave.',
        a ? `${a} ${a === 1 ? 'miner escapes' : 'miners escape'}.` : 'The doors close without the crew.', 85, [],
        { opening: 'At the gate', before: ['lift', 'wait'], outcome: a ? 'aboard' : 'emptyLift' });
    }
  }

  return candidates;
}

/** Favour a change of fortune, then a different kind of encounter, with
 * a small bias for the player's part. */
export function highlights(report, name, mine) {
  const candidates = encounters(report, name, mine);
  // Reserve the ending even if another five moments would outscore it.
  const cuts = candidates.filter(c => c.closing);
  const value = c => {
    const repeat = cuts.some(chosen => chosen.type === c.type);
    const payoff = cuts.some(chosen => leadsTo(c, chosen));
    return c.score + (payoff ? 38 : 0) - (repeat ? 38 : 0);
  };
  while (candidates.length && cuts.length < 5) {
    candidates.sort((p, q) => value(q) - value(p) || p.time - q.time);
    const next = candidates.shift();
    if (cuts.every(c => c.time < next.time ? fits(c, next) : fits(next, c))) cuts.push(next);
  }
  cuts.sort((p, q) => p.time - q.time);
  for (let i = 1; i < cuts.length; i++) {
    const first = cuts[i - 1], next = cuts[i];
    if (first.to <= next.from) continue;
    // Borrow just enough lead-in to see the release. Reel holds its last frame.
    const join = Math.min(next.time - 1, Math.max(next.from, first.time + 1));
    first.to = join;
    next.from = join;
    next.cues[0].time = join;
  }
  return cuts;
}

/** A place chosen on the report deserves a camera even if it missed the
 * shortlist. Prefer the grab, then a scan, then the closest recorded pass. */
export function hidingShot(report, hide, name) {
  const shots = encounters(report, name).filter(c => c.cast.includes(hide.slot));
  if (hide.end === END.sprang || hide.end === END.opened) {
    const grab = shots.find(c => ['catch', 'trap', 'rescue'].includes(c.type)
      && c.contact >= hide.to - 0.1 && c.contact <= hide.to + 2);
    if (grab) return grab;
  }
  const scan = shots.find(c => c.reading && c.reading.time >= hide.from && c.reading.time <= hide.to);
  if (scan) return scan;

  let time = hide.to, witness, closest = Infinity;
  for (const [slot, visits] of hide.passes.entries()) {
    if (!visits) continue;
    const track = report.tracks[slot];
    for (let i = Math.ceil(hide.from / report.every); i * report.every <= hide.to && i * 3 < track.length; i++) {
      const [x, z, state] = track.subarray(i * 3, i * 3 + 3);
      const distance = Math.hypot(hide.x - x, hide.z - z);
      if (state < 0 || state >= 4 || distance >= closest) continue;
      closest = distance;
      time = i * report.every;
      witness = slot;
    }
  }
  const subject = propPicture(hide.kind);
  const text = `${name(hide.slot)} spent ${wait(hide.time)} as ${shape(hide)}.`;
  const cast = witness === undefined ? [hide.slot] : [witness, hide.slot];
  return {
    type: 'hide', time, title: 'In plain sight', x: hide.x, z: hide.z, yaw: hide.yaw, subject, cast,
    from: Math.max(0, time - 5), to: Math.min(time + 3, report.time),
    cues: [{ time: 0, subject, text, pair: [subject, 'eye'] }],
  };
}

/** Cut past the walks between encounters. Hold the consequence long enough
 * to read even when the match ends on the event itself. */
export class Reel {
  constructor(cuts) {
    this.cuts = cuts;
    this.select(0);
  }

  get current() { return this.cuts[this.index]; }
  get cue() { return this.current.cues.findLast(cue => this.time >= cue.time); }
  get caption() { return this.cue.text; }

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
