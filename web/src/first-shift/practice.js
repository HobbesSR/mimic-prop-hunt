import { BTN, GRIP, JOB, LIFT, LIFT_STATE, OUTCOME, TICK, TOOL, decode } from '../core.js';
import { LocalSession } from '../session.js';
import { ending } from '../stage.js';
import { hand } from './hand.js';

function control(actor, command) {
  const action = typeof command === 'number' ? { buttons: command } : command;
  return { yaw: actor.yaw, pitch: actor.pitch, buttons: 0, mx: 0, mz: 0, ...action };
}

/** A private stage. Every seat on it is driven by input, including the supporting cast. */
export class Practice extends LocalSession {
  constructor(core, lesson) {
    const miners = lesson.cast.filter(a => !a.mimic).length;
    const team = lesson.cast[0].mimic ? 'mimic' : 'miner';
    super(core, { seed: 1, miners, mimics: lesson.cast.length - miners, team, awake: lesson.awake });
    this.lesson = lesson;
    this.team = team;
    this.index = this.elapsed = this.since = 0;
    this.failure = '';
    this.awaitRelease = false;
    this.slots = lesson.cast.map((a, i) => i === 0 ? this.slot : this.game.join(a.mimic ? 1 : 0));
    try {
      this.place(lesson.cast);
      lesson.prepare?.(this);
      this.rehearse(2, 0);
      this.before = this.now;
      this.events.length = 0;
    } catch (e) {
      this.close();
      throw e;
    }
  }

  get body() { return this.now.actors.find(a => a.slot === this.slot); }
  get action() { return this.lesson.steps[this.index]; }
  get passed() { return this.index === this.lesson.steps.length; }
  get finished() { return this.passed || !!this.failure; }
  get readyForDebrief() { return !!this.failure || this.passed && this.since * TICK >= (this.departure ? 2.1 : 1.1); }

  // A cut can move a miner from the tool wall to the face. Inventory and
  // wear survive. Release the controls and never interpolate through rock.
  place(poses) {
    this.cast = poses.map((a, i) => ({ ...a, slot: this.slots[i] }));
    this.game.pose({ actors: this.cast, power: [], tick: this.now.tick });
    for (let i = 1; i < this.cast.length; i++) this.cue(i, 0);
    this.rehearse(1, 0);
    this.before = this.now;
    this.aim = this.cast[0];
  }

  cue(i, command) {
    const actor = this.cast[i];
    this.game.input(actor.slot, { ...control(actor, command), seq: this.seq + 1 });
  }

  // The opening miner navigates the lock using their own view of the track.
  partner() { return decode(this.game.snapshot(this.slots[1], this.now.eventSeq)); }

  rehearse(ticks, player, ...others) {
    for (let n = 0; n < ticks; n++) {
      others.forEach((cmd, i) => this.cue(i + 1, cmd));
      super.step(control(this.cast[0], typeof player === 'function' ? player(this) : player));
    }
  }

  // Give up the controls as soon as the previous job succeeds. Mining
  // one piece too far, for instance, would leave an empty seam.
  perform(ready, player, ...others) {
    for (let i = 0; i < 10 / TICK; i++) {
      this.rehearse(1, player, ...others);
      if (ready(this)) return;
    }
    throw new Error('Unfinished opening action in ' + this.lesson.id);
  }

  // Age a quiet set before the first frame. Sample the actual condition
  // every quarter second so changing a growth rate doesn't break a take.
  settle(ready) {
    const limit = 4 * Math.max(60, this.now.liftT + 1);
    for (let i = 0; i < limit; i++) {
      if (ready(this)) return;
      for (let n = 1; n < 0.25 / TICK; n++) this.game.step();
      this.rehearse(1, 0);
    }
    throw new Error('Stage never became ready for ' + this.lesson.id);
  }

  advance() {
    const { cut } = this.action;
    this.index++;
    this.since = 0;
    this.awaitRelease = false;
    cut?.(this);
  }

  step(input) {
    if (this.failure) return;
    this.buttons = input.buttons;
    // Finish the shot on the result. E and the last pull must not operate
    // the next station, even when several ticks share a rendered frame.
    if (this.awaitRelease) {
      this.elapsed++;
      this.since++;
      if (!(this.buttons & BTN.use)) {
        // With no scene cut, the same fixture must see the release before a fresh press.
        if (this.action.release) super.step(control(this.body, 0));
        this.advance();
      }
      return;
    }
    if (!this.passed) this.lesson.direct?.(this);
    // Leave the successful spray, planting or grab on screen long enough
    // to see what it did. A held button can't start another action here.
    super.step(this.passed ? control(this.body, 0) : input);
    this.elapsed++;
    this.since++;
    if (this.finished) return;
    if (this.action.passed(this)) {
      if ((this.action.cut || this.action.release) && (this.buttons & BTN.use)) {
        this.awaitRelease = true;
        this.before = this.now;
        this.since = 0;
      } else this.advance();
      return;
    }
    this.failure = this.lesson.failed?.(this) || '';
    const a = this.body, start = this.cast[0];
    if (this.failure) return;
    if (!a?.alive || this.now.outcome) this.failure = 'The shift ended. Start again to try this encounter from the beginning.';
    else if (this.now.lift === LIFT_STATE.waiting && Math.hypot(a.x - start.x, a.z - start.z) > (this.lesson.radius ?? 5)) {
      this.failure = 'You left the practice area. The next try puts you back in reach.';
    }
  }

  frame(dt, input) {
    const live = super.frame(dt, input);
    if (live.snap.outcome !== OUTCOME.escaped) return live;
    // The same closing gate and rising platform as a full shift. Keep
    // the lesson camera on the landing to show who got out.
    this.departure ??= ending(live, (...points) => this.game.reach(...points));
    const ride = this.departure.dress(dt, live);
    ride.stage.free = {
      x: LIFT.x + 1.25, y: 1.38, z: LIFT.z + 5.6,
      yaw: 0.22, pitch: Math.atan2(ride.stage.lift - 0.27, 5.6), fov: 57,
    };
    return ride;
  }

  /** What to do next, using the same snapshot the player received. */
  hint() {
    if (this.awaitRelease) return { key: 'Release E', title: 'Let go to move on', hint: 'Release E when you’re ready to continue.', completed: true };
    const { me } = this.now;
    const step = this.action;
    if (!step) return { title: this.recording ? 'Your turn' : 'Drill complete', hint: this.lesson.end };
    if (me.work) {
      if (me.work.job === JOB.seat && step.key === 'F') return { key: 'Release E', title: 'Keep the cell', hint: 'Let go of E to stop putting the cell back. Tap F to light your way.' };
      if (step.demo === BTN.draw || step.demo === BTN.fire) return { ...step, key: 'Release E', hint: 'Pull your hands free so you can draw the can with R.' };
      if (step.demo === BTN.alt && !this.body.mimic) return { ...step, key: 'Release E', hint: 'Pull your hand out, then check the closed lid with the scanner.' };
      if (step.demo === BTN.sweep) return { ...step, key: 'Release E', hint: 'Let go of the bolt and tap V to sweep first.' };
      if (me.work.job === JOB.assemble && step.key === 'E') return { key: 'Release E', title: 'Let go of the leads', hint: 'Holding starts another kit. Release E, then tap it once to take a kit.' };
      if (me.work.job === JOB.callLift && !hand(me.work).mx) {
        return { ...step, key: 'Hold E', hint: 'Keep E down and stop steering. Let the ring fill.' };
      }
      if (this.recording) {
        if ([JOB.mine, JOB.repair, JOB.rebuild, JOB.assemble].includes(me.work.job)) return { ...step, key: 'E + mouse' };
        const { mx, mz } = hand(me.work);
        const key = mx ? (mx > 0 ? '→' : '←') : mz ? (mz > 0 ? '↑' : '↓') : '';
        return { ...step, key: key ? 'E + ' + key : 'Hold E' };
      }
      return { ...step, key: 'E + mouse or arrows' };
    }
    if (me.job === JOB.draw) return { key: 'Wait', title: 'Bringing the can up', hint: 'Wait for the spray to be ready.' };
    if (step.demo === BTN.fire && !this.body.mimic && this.body.tool !== TOOL.spray) {
      return { key: 'R', title: 'Draw your spray', hint: 'Let go of E and tap R. Get the can ready before you fire.' };
    }
    if (me.job === JOB.morph) return { key: 'Wait', title: 'Growing the shell', hint: 'Watch the legs. You can move again once they are free.' };
    if (me.job === JOB.spring) return { key: 'Wait', title: 'The shell splits', hint: 'Let the spring carry you to the miner.' };
    if (me.grip === GRIP.snare && step.demo !== 0) return { key: 'Wait', title: 'The line is tight', hint: 'Stay close until the grip locks. A spray can still break it.' };
    if (me.setting && me.set < 1) return { key: 'Wait', title: 'Folding away', hint: 'Hold still until your legs disappear.' };
    if (me.set < 1 && (step.hidden || step.demo === BTN.set)) {
      if (me.guarded) return { key: 'Wait', title: 'They’re facing you', hint: 'You can’t fold this close. Let the miner pass, then try again.' };
      if (me.noRoom) return { key: 'A or D', title: 'Give the shell room', hint: 'Step clear of the wall and props, then tap Space.' };
      if (this.buttons & BTN.set) return { key: 'Release Space', title: 'Let go of Space', hint: 'Tap again to tuck your legs away.' };
      if (step.hidden) return { key: 'Space', title: 'Fold back down', hint: 'Tap Space and hold still until your legs disappear.' };
    }
    if (step.hidden && step.demo === BTN.alt && !me.sonar && this.buttons & BTN.alt) {
      return { key: 'Release right mouse', title: 'Let go of right mouse', hint: 'Now that you’re fully folded, click again for a fresh pulse.' };
    }
    return step.guide?.(this) ?? step;
  }
}
