// Working a lock with your back to two shells, one of which springs. Unlike the rest of the test
// bed this is played by the real rules: a match with nobody else in it, started afresh every round.
import { BTN, HELD, JOB, KINDS, TICK, decode } from '../core.js';
import { LocalSession, wrap } from '../session.js';

/** The crew and hive of the test bed's own mine, so that the picture of it serves for this one as well. */
const CREW = 8, HIVE = 4;
const ROUNDS = 8;
/** Turning, in radians: this much counts as a turn, and this much before the spring spoils the round. */
const TURN = 0.2, SPOILT = 0.9;
/** Metres from where they started that spoil it too, and seconds after the crack to go on watching. */
const STRAYED = 0.6, WATCH = 2;
/** How far behind the miner's shoulder each shell stands, best first: metres, and radians round from the way they face. */
const BEHIND = [[2.1, 2.25], [2.1, 2], [1.8, 2.25], [2.1, 2.5], [1.8, 2], [1.8, 2.5], [1.5, 2.25]];
/** Clear floor round a shell, which is a barrel because that fits nearly anywhere. */
const BARREL = 1, ROOM = 0.55, EYE = 1.6;

/** Numbers from 0 to 1 that are the same every time for the same `seed`. */
function dice(seed) {
  let a = Math.imul(seed + 1, 0x9e3779b1);
  return () => {
    a = a + 0x6d2b79f5 | 0;
    let t = Math.imul(a ^ a >>> 15, a | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}

/**
 * Which side each round's spring comes from, and when. `pull` and `lag` say when for somebody at the lock, and
 * `wait` for somebody who only stands there. Neither side ever has more than five of the eight, so
 * always turning the same way never does well, and the last round cannot be worked out from the others.
 */
export function deal(order, idle) {
  const roll = dice(order * 2 + (idle ? 1 : 0));
  for (;;) {
    const rounds = Array.from({ length: ROUNDS }, () => ({
      side: roll() < 0.5 ? 'left' : 'right', pull: 1 + Math.floor(roll() * 5), lag: roll() * 0.4, wait: 2 + roll() * 5,
    }));
    const lefts = rounds.filter((r) => r.side === 'left').length;
    if (lefts >= 3 && lefts <= 5) return rounds;
  }
}

/** A closed lid with room for a miner in front of it and a shell behind each shoulder, as like each other as can be. */
export function lidWithRoom(stage) {
  const { props } = stage.scenery, { game } = stage, { used } = decode(game.snapshot(0));
  const near = (h, x, z) => props.reduce((d, p, i) => (i === h ? d : Math.min(d, Math.hypot(p.x - x, p.z - z) - Math.max(KINDS[p.kind].hx, KINDS[p.kind].hz))), Infinity);
  for (const [behind, round] of BEHIND) {
    let best = null;
    props.forEach((p, h) => {
      const kind = KINDS[p.kind];
      if (used[h] || !kind.opens || ['ore cart', 'cell cradle'].includes(kind.name) || !stage.regionOf(p)) return;
      const far = Math.max(kind.hx, kind.hz) + 0.65;
      for (let i = 0; i < 24; i++) {
        const yaw = i * Math.PI / 12, me = { x: p.x + Math.sin(yaw) * far, z: p.z + Math.cos(yaw) * far };
        if (stage.wall(me.x, me.z) < 0.6 || near(h, me.x, me.z) < 0.5) continue;
        const shells = [1, -1].map((side) => ({ x: me.x - Math.sin(yaw + side * round) * behind, z: me.z - Math.cos(yaw + side * round) * behind }));
        if (shells.some((s) => stage.room(s.x, s.z) < ROOM || game.reach(me.x, me.z, s.x, s.z) < 1)) continue;
        // In the dark a hunter is quickest, and in the same light both are as quick.
        const [l, r] = shells.map((s) => stage.glare(s.x, s.z)), score = -3 * Math.abs(l - r) - l - r;
        if (best && best.score >= score) continue;
        best = { score, me: { ...me, yaw, pitch: -Math.atan2(EYE - kind.h * 0.7, far) }, shells: shells.map((s) => ({ ...s, kind: BARREL, yaw: stage.facing(s, me) })) };
      }
    });
    if (best) return best;
  }
  return null;
}

/** One spring, from the first pull to a moment after it lands. */
class Round extends LocalSession {
  constructor(core, stage, { cast, plan, idle, dark }) {
    super(core, { seed: stage.seed, miners: CREW, mimics: HIVE, team: 'miner' });
    const [me, ...shells] = cast;
    Object.assign(this, { plan, idle, start: me, tick: 0, passed: null, crack: null, turn: null, letGo: null, landed: null, spoilt: '' });
    this.hive = shells.map((s) => ({ ...s, slot: this.game.join(1) }));
    this.hunter = this.hive[plan.side === 'left' ? 0 : 1];
    const region = stage.regionOf(me);
    this.game.cell(stage.cradle(region).handle, !dark);
    // Every other region is left as the match has it.
    const power = [];
    power[region] = dark ? 0 : 1;
    this.game.pose({ power, tick: 0, actors: [{ ...me, slot: this.slot, mimic: false }, ...this.hive.map((s) => ({ ...s, mimic: true, set: 0.999 }))] });
    // They finish folding by the rules. And a button counts only once it has been seen up.
    for (let i = 0; i < 2; i++) { this.#wait(); super.step({ buttons: 0, mx: 0, mz: 0, yaw: me.yaw, pitch: me.pitch }); }
    this.before = this.now;
    this.events.length = 0;
  }
  #wait(buttons = 0) {
    for (const h of this.hive) this.game.input(h.slot, { seq: this.seq + 1, buttons: h === this.hunter ? buttons : 0, mx: 0, mz: 0, yaw: h.yaw, pitch: 0 });
  }
  get over() {
    if (this.spoilt) return true;
    const since = (this.tick - this.crack) * TICK;
    return this.crack !== null && (since > WATCH || this.landed !== null && this.turn !== null && (this.tick - Math.max(this.landed, this.turn.tick)) * TICK > 0.4);
  }
  /** Whether it is time: so far into the lock, or so long after the start for whoever leaves it alone. */
  get #due() {
    const { plan, idle, tick } = this, stop = this.now.me.work?.stop ?? (this.passed === null ? 0 : Infinity);
    if (idle) return tick * TICK >= plan.wait;
    if (stop >= plan.pull) this.passed ??= tick;
    return this.passed !== null && (tick - this.passed) * TICK >= plan.lag;
  }
  step(input) {
    if (this.over) return;
    if (this.idle) input = { ...input, buttons: input.buttons & ~(BTN.use | BTN.hand) };
    this.tick++;
    // Every other step, so that a press the rules would not take is made again.
    this.#wait(this.crack === null && this.#due && this.tick % 2 ? BTN.fire : 0);
    const working = !!this.now.me.work;
    super.step(input);
    const { tick, start } = this, body = this.now.actors.find((a) => a.slot === this.slot);
    if (this.crack === null) {
      if (Math.abs(wrap(input.yaw - start.yaw)) > SPOILT) this.spoilt = 'You looked round before anything sprang.';
      else if (Math.hypot(body.x - start.x, body.z - start.z) > STRAYED) this.spoilt = 'You left the lock before anything sprang.';
      else if (this.now.events.some((e) => e.what === 'getUp' && e.a === this.hunter.slot)) Object.assign(this, { crack: tick, from: input.yaw, working });
      return;
    }
    const turned = wrap(input.yaw - this.from);
    if (this.letGo === null && !(input.buttons & BTN.use)) this.letGo = tick;
    if (this.turn === null && Math.abs(turned) > TURN) this.turn = { tick, way: turned > 0 ? 'left' : 'right' };
    const hunter = this.now.actors.find((a) => a.slot === this.hunter.slot);
    if (this.landed !== null || hunter?.job === JOB.spring) return;
    this.landed = tick;
    const facing = -Math.sin(body.yaw) * (hunter.x - body.x) - Math.cos(body.yaw) * (hunter.z - body.z) > 0;
    this.end = body.held !== HELD.no ? 'caught' : facing ? 'blocked' : 'missed';
  }
  /** What happened, with every time in seconds after the crack. */
  get result() {
    const after = (tick) => (tick === null || tick === undefined ? null : (tick - this.crack) * TICK);
    return { side: this.plan.side, working: this.working, way: this.turn?.way ?? null, turned: after(this.turn?.tick), letGo: this.working ? after(this.letGo) : null, landed: after(this.landed), end: this.end ?? 'missed' };
  }
}

const seconds = (t) => (t === null ? 'never' : `${t.toFixed(2)} s`);
const landing = (r) => (r.landed === null ? 'It never landed' : `It landed after ${seconds(r.landed)}`);
/** A line for somebody's notes. */
const line = (r, i) => `${i + 1}. Sprang from the ${r.side}${r.working ? '' : ', lock idle'}. ${r.way ? `Turned ${r.way} after ${seconds(r.turned)}` : 'Did not turn'}.${r.working ? ` Let go ${r.letGo === null ? 'never' : `after ${seconds(r.letGo)}`}.` : ''} ${landing(r)}: ${r.end}.`;

/** Eight rounds, and what came of them. */
export class Listening {
  constructor(core, stage, things) {
    Object.assign(this, { core, stage, round: null, said: '' });
    // Kept from before anybody walks about.
    this.cast = things.map(({ x, z, yaw, pitch, lamp, kind, tint, set }) => ({ x, z, yaw, pitch, lamp, kind, tint, set }));
    this.deal({ order: 1, idle: false, unlit: true });
  }
  /** Start again if the dials ask for other rounds than these. */
  deal({ order, idle, unlit }) {
    if (this.order === order && this.idle === idle && this.dark === unlit) return;
    this.stop();
    Object.assign(this, { order, idle, dark: unlit, plans: deal(order, idle), results: [], said: '' });
  }
  get done() { return this.results.length === this.plans.length; }
  begin() {
    if (this.round) return;
    if (this.done) Object.assign(this, { results: [], said: '' });
    this.round = new Round(this.core, this.stage, { cast: this.cast, plan: this.plans[this.results.length], idle: this.idle, dark: this.dark });
  }
  /** Leave a round unfinished. It is played again. */
  stop() { this.round?.close(); this.round = null; }
  /** Whoever draws this calls `settle` afterwards, once the last picture and the last sounds are out. */
  frame(dt, input) { return this.round.frame(dt, input); }
  settle() {
    if (!this.round?.over) return false;
    const { spoilt } = this.round;
    this.said = spoilt;
    if (!spoilt) this.results.push(this.round.result);
    this.stop();
    return true;
  }
  /** What stands on the screen between rounds. */
  get card() {
    const { results, plans, idle, said, done } = this, last = results.at(-1);
    const how = idle ? 'Stand at the box and leave the lock alone.' : 'Hold E, and slide the bolt with the mouse or the arrows.';
    const did = said ? `${said} That round does not count.`
      : last ? `It sprang from the ${last.side}. ${last.way ? `You turned ${last.way} first, after ${seconds(last.turned)}.` : 'You did not turn.'} ${landing(last)}${{ caught: ' and caught you', blocked: ', and you faced it down', missed: ', and missed you' }[last.end]}.` : '';
    if (done) {
      const right = results.filter((r) => r.way === r.side).length, blocked = results.filter((r) => r.end === 'blocked').length;
      return { title: `${right} of ${plans.length} turns were the right way`, text: `${did} You faced down ${blocked}. Copy what happened, or press Space to go again.` };
    }
    return { title: `Round ${results.length + 1} of ${plans.length}`, text: `${did} ${how} When a shell splits open behind you, let go and turn to face it. Press Space to begin.`.trim() };
  }
  /** All the rounds, for an issue or a journal. `audio` is where they were heard. */
  notes(audio) {
    const late = audio ? ` The sound system reports ${Math.round(1000 * (audio.outputLatency || audio.baseLatency || 0))} ms from the page to the ear, which these times include.` : '';
    return [`Order ${this.order}, ${this.idle ? 'lock idle' : 'working the lock'}, ${this.dark ? 'dark' : 'lit'} room, mine ${this.stage.seed}.${late}`, ...this.results.map(line)].join('\n');
  }
}
