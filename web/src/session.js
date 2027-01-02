// Where a match runs. Both kinds answer `frame()` with the same view: the newest snapshot, every
// actor's pose for this instant, and the events since the last frame.
import { BTN, TICK, DISGUISED, LIFT_STATE, GRIP, HELD, JOB, changingShape, decode } from './core.js';
import { Harm } from './harm.js';
import { samePanel, workDirection } from './work.js';

const TAU = Math.PI * 2;
export const wrap = (a) => a - TAU * Math.round(a / TAU);
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/** How much of the way to go this frame, to close on something at the same pace whatever the frame rate. */
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

// The core samples glare every six steps. Exposure keeps changing between
// those readings. Use one full interval to estimate its direction and rate.
const LIGHT_STEPS = 6;
function exposureRate(buffer, s, mine) {
  const before = buffer.findLast(frame => frame.tick <= s.tick - LIGHT_STEPS);
  if (before?.slot !== s.slot || s.tick - before.tick > 2 * LIGHT_STEPS) return 0;
  const old = before.actors.find(a => a.slot === s.slot);
  if (!old || old.native !== mine.native) return 0;
  return (mine.exposure - old.exposure) / (s.tick - before.tick);
}

function blend(a, b, t) {
  // A pose that jumped (a new body, a new match) should cut, not slide across the map.
  if (!a || a.mimic !== b.mimic || Math.hypot(a.x - b.x, a.z - b.z) > 4) return { ...b };
  return {
    ...b,
    x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t),
    yaw: a.yaw + wrap(b.yaw - a.yaw) * t, pitch: lerp(a.pitch, b.pitch, t),
    body: a.body + wrap(b.body - a.body) * t,
    // At either edge the disguise and the body must swap on the same frame.
    set: b.set > 0 && b.set < 1 && a.set < 1 ? lerp(a.set, b.set, t) : b.set,
    jobT: changingShape(b.job) ? lerp(a.job === b.job ? a.jobT : 0, b.jobT, t) : b.jobT,
    gripT: b.grip === GRIP.grapple && a.grip === b.grip && a.partner === b.partner
      ? lerp(a.gripT, b.gripT, t) : b.gripT,
  };
}

export const poses = (before, after, t) => {
  const was = new Map(before?.actors.map((a) => [a.slot, a]));
  return new Map(after.actors.map((a) => [a.slot, blend(was.get(a.slot), a, t)]));
};

// Draw a moving hand between simulation steps or network snapshots.
// Contacts and new stops are immediate. Input always sees the actual track.
function workPose(before, after, t) {
  const work = after.me.work, old = before?.me.work;
  if (!work || !old || before.slot !== after.slot || old.stop !== work.stop) return work;
  if ((old.x === work.x && old.z === work.z) || !samePanel(old, work) || !workDirection(work)) return work;
  return { ...work, x: lerp(old.x, work.x, t), z: lerp(old.z, work.z, t) };
}

/** A match against bots, simulated on this page. */
export class LocalSession {
  constructor(core, { seed, miners, mimics, team, awake, recording, record = false, descent = 0 }) {
    this.game = recording ? core.recordedGame(seed, miners, mimics, awake) : core.newGame(seed, miners, mimics, awake);
    this.slot = team === 'spectate' ? 0 : this.game.join(team === 'mimic' ? 1 : 0);
    this.watching = team === 'spectate';
    // Keep only local controls for the lifetime of this solo debrief.
    if (record && !this.watching) this.inputLog = { team, inputs: [], possessions: [] };
    if (descent) {
      this.game.descend(descent);
      // A solo miner can skip the film, but the hive always gets the same steps.
      if (team === 'miner') {
        for (let i = 0; i < descent; i++) this.game.step();
      }
    }
    this.seq = 0;
    this.seen = 0;
    this.owed = 0;
    this.events = [];
    this.harm = new Harm();
    this.now = this.before = this.#read();
  }
  #read() {
    const s = decode(this.game.snapshot(this.slot, this.seen));
    this.seen = s.eventSeq;
    this.events.push(...s.events);
    return s;
  }
  step(input) {
    if (!this.watching) {
      const command = { ...input, seq: ++this.seq };
      this.game.input(this.slot, command);
      this.inputLog?.inputs.push(command);
    }
    this.game.step();
    this.before = this.now;
    this.now = this.#read();
    // The server tells its hunters less often, and shows them everyone a moment late.
    if (this.now.tick % 3 && this.harm.slot === this.slot) return;
    const news = this.game.harm(this.slot, this.harm.slot !== this.slot);
    if (news) { this.harm.hear(news); this.harm.slot = this.slot; }
  }
  frame(dt, input) {
    // After a stall, drop the time rather than race to catch up.
    this.owed = Math.min(this.owed + dt, 0.1);
    while (this.owed >= TICK) {
      this.owed -= TICK;
      this.step(input.sample());
    }
    const fraction = this.owed / TICK;
    const actors = poses(this.before, this.now, fraction);
    const work = workPose(this.before, this.now, fraction);
    const events = this.events;
    this.events = [];
    return { snap: this.now, actors, work, events, harm: this.harm, lead: this.owed };
  }
  possess(hive) {
    const slot = this.game.possess(this.slot, hive);
    if (slot < 0) return false;
    if (this.inputLog) this.inputLog.possessions.push({ tick: this.inputLog.inputs.length, hive, slot });
    this.slot = slot;
    this.now = this.before = this.#read();
    return true;
  }
  close() { this.game.free(); }
}

/** A match on a server. Others are shown a moment in the past; you are predicted, then corrected. */
export class NetSession {
  constructor(core, socket, start) {
    this.game = core.outline(start);
    this.socket = socket;
    this.slot = start.slot;
    this.seq = 0;
    this.owed = 0;
    this.buffer = [];
    this.events = [];
    this.harm = new Harm();
    this.pending = [];
    this.buttons = 0;
    this.self = null;
    this.error = { x: 0, z: 0 };
    this.offset = null;
  }
  get now() { return this.buffer.at(-1); }
  receive(bytes) {
    const s = decode(bytes);
    const here = performance.now() / 1000 - s.time;
    // Track the least-delayed packet as the clock, easing upward so that one slow stretch heals.
    this.offset = this.offset === null || here < this.offset ? here : this.offset + (here - this.offset) * 0.01;
    // In a blackout a hunter in shadow shakes off spray sooner. Measure the
    // fall from this player's last two readings, even across missing packets.
    const prev = this.now;
    this.sprayFall = !s.grid && s.me.repelled && prev?.slot === s.slot && s.tick > prev.tick
      ? (prev.me.repelled - s.me.repelled) / (s.tick - prev.tick) : 0;
    this.buffer.push(s);
    if (this.buffer.length > 40) this.buffer.shift();
    this.events.push(...s.events);
    if (s.slot !== this.slot) {
      this.slot = s.slot;
      this.self = null;
      this.pending = [];
      this.buttons = 0;
      this.error = { x: 0, z: 0 };
    }
    this.#reconcile(s);
  }
  #reconcile(s) {
    const mine = s.actors.find((a) => a.slot === s.slot);
    if (!mine) return;
    if (mine.mimic) this.exposureRate = exposureRate(this.buffer, s, mine);
    const freeMiner = a => !a.mimic && a.alive && !a.escaped && !a.held;
    let players = [];
    if (mine.mimic && mine.set < 1 && mine.grip === GRIP.open) players = s.actors.filter(freeMiner);
    else if (freeMiner(mine)) players = s.actors.filter(a => a.grip === GRIP.snare || a.grip === GRIP.grapple);
    this.game.walls(s.lift === LIFT_STATE.open, s.disguised.filter(p => p.handle !== DISGUISED + s.slot), players, s.landingIn > 0);
    const was = this.self;
    let at = { x: mine.x, z: mine.z, vx: mine.vx, vz: mine.vz };
    this.pending = this.pending.filter((i) => i.seq > s.ack);
    for (const [n, input] of this.pending.entries()) at = this.#predict(at, input, s, mine, n + 1);
    if (s.me.job === JOB.spring) {
      this.error = { x: 0, z: 0 };
    } else if (was) {
      const [dx, dz] = [was.x + this.error.x - at.x, was.z + this.error.z - at.z];
      this.error = Math.hypot(dx, dz) < 2 ? { x: dx, z: dz } : { x: 0, z: 0 };
    }
    this.self = at;
  }
  #predict(at, input, s, mine, ahead) {
    const m = s.me;
    // Only the server knows which back the spring was aimed at.
    if (m.job === JOB.spring) return at;
    // A folding hunter follows the short slide chosen by the server.
    // Once seated it stays on the same patch until the disguise breaks.
    if (mine.mimic && m.setting) {
      if (m.set >= 1) return at;
      const prev = this.buffer.at(-2);
      if (prev?.slot !== s.slot || prev.me.set >= m.set) return at;
      // If packets stall, stop at the estimated end of this fold.
      const elapsed = prev.me.setting ? s.tick - prev.tick : 1;
      const remaining = (1 - m.set) * elapsed / (m.set - prev.me.set);
      const step = TICK * clamp(remaining - (ahead - 1), 0, 1);
      return { ...at, x: at.x + at.vx * step, z: at.z + at.vz * step };
    }
    // Brake on a fresh press while it is in flight. Reconciliation
    // starts with the actual velocity and replays only unacknowledged keys.
    if (mine.mimic && m.grip === GRIP.open && !m.seized) {
      const fold = (input.pressed & BTN.set) && !mine.native && !m.noRoom && !m.guarded;
      const shed = (input.pressed & BTN.draw) && !mine.native && !m.set && !m.job;
      const copy = (input.pressed & BTN.use) && m.offer === JOB.morph;
      if (at.braking || changingShape(m.job) || fold || shed || copy) {
        return { x: at.x, z: at.z, vx: 0, vz: 0, braking: true };
      }
    }
    const rooted = mine.mimic
      ? m.set > 0.05 || m.grip !== GRIP.open || m.job === JOB.sabotage
      : m.held === HELD.grappled || (input.buttons & BTN.hand) || !!m.work || m.job === JOB.pull;
    let speed = m.walk;
    if (mine.mimic) {
      speed = this.game.hunterStride(m, input, ahead, this.sprayFall);
      // Estimate a fractional change in pace from exposure alone. Limit it
      // to two light readings even if the connection stalls.
      const exposure = clamp(mine.exposure + this.exposureRate * Math.min(ahead, 2 * LIGHT_STEPS), 0, 1);
      speed *= 1 + (mine.exposure - exposure);
    } else if (input.buttons & BTN.crouch) speed = 1.55;
    else if ((input.buttons & BTN.sprint) && input.mz > 0.3 && m.job === JOB.none && m.held === HELD.no) speed = m.sprint;
    return this.game.walk(at, input, rooted ? 0 : speed, mine.mimic, m, ahead, this.sprayFall);
  }
  frame(dt, input) {
    const last = this.now;
    if (!last) return null;
    const mine = last.actors.find((a) => a.slot === last.slot);
    if (last.landingIn && !mine?.mimic) dt = 0;
    this.owed = Math.min(this.owed + dt, 0.1);
    const batch = [];
    while (this.owed >= TICK) {
      this.owed -= TICK;
      const i = { ...input.sample(this.pending), seq: ++this.seq };
      i.pressed = i.buttons & ~this.buttons;
      this.buttons = i.buttons;
      batch.push(i);
      if (mine?.alive && this.self) {
        this.pending.push(i);
        this.self = this.#predict(this.self, i, last, mine, this.pending.length);
      }
    }
    if (batch.length && this.socket.readyState === 1) {
      this.socket.send(JSON.stringify({ t: 'input', i: batch.map((i) => [i.seq, i.buttons, i.mx, i.mz, +i.yaw.toFixed(4), +i.pitch.toFixed(4)]) }));
    }
    const fade = Math.exp(-dt * 12);
    this.error.x *= fade;
    this.error.z *= fade;

    const now = performance.now() / 1000 - this.offset;
    const t = now - 0.09;
    let k = this.buffer.findIndex((s) => s.time > t);
    if (k < 0) k = this.buffer.length - 1;
    const [a, b] = [this.buffer[Math.max(0, k - 1)], this.buffer[k]];
    const delayed = poses(a, b, clamp((t - a.time) / Math.max(1e-3, b.time - a.time), 0, 1));
    const previous = this.buffer.at(-2);
    const fraction = previous ? clamp((now - last.time) / Math.max(TICK, last.time - previous.time), 0, 1) : 1;
    const actors = new Map();
    // The newest snapshot owns visibility, props and the instant of a catch.
    // Buffer ordinary movement, but match a folding body to the live prop list.
    for (const actor of last.actors) {
      const past = delayed.get(actor.slot);
      if (actor !== mine && past && past.mimic === actor.mimic && !past.set && !actor.set &&
          past.grip === actor.grip && past.held === actor.held && past.partner === actor.partner && past.cells === actor.cells && past.broken === actor.broken && past.parts === actor.parts && past.ore === actor.ore) {
        past.tag = actor.tag;
        actors.set(actor.slot, past);
        continue;
      }
      const was = previous?.actors.find(p => p.slot === actor.slot);
      const pose = blend(was, actor, fraction);
      if (actor === mine && actor.job !== JOB.spring) {
        const at = mine.alive && this.self ? { x: this.self.x + this.error.x, z: this.self.z + this.error.z, vx: this.self.vx, vz: this.self.vz } : {};
        actors.set(mine.slot, { ...mine, ...at, jobT: pose.jobT, gripT: pose.gripT, set: pose.set });
      } else {
        actors.set(actor.slot, pose);
      }
    }
    const events = this.events;
    this.events = [];
    // What you press now lands on the server this much after the snapshot.
    return { snap: last, actors, work: workPose(previous, last, fraction), events, harm: this.harm, lead: this.pending.length * TICK };
  }
  possess(hive) {
    this.socket.send(JSON.stringify({ t: 'possess', hive }));
    return true;
  }
  close() { this.game.free(); }
}
