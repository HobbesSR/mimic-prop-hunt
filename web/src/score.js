// The music, written here and played by oscillators. It belongs around a shift, not inside one:
// between the ride down and the lift call there is none, because footsteps are the game.
import { OUTCOME } from './core.js';

const note = (n) => 440 * 2 ** ((n - 69) / 12);
// MIDI numbers. Everything hangs off a low D.
const D1 = 26, D2 = 38, D3 = 50, D4 = 62, D5 = 74;
const MINOR = [0, 2, 3, 7, 10, 12, 14, 15, 19], MAJOR = [0, 2, 4, 7, 9, 12, 14, 16, 19];
/** The same sequence every time, so the tune is a tune. */
const pick = (n, list) => list[(Math.imul(n * 2654435761 >>> 0, 0x5bd1e995) >>> 13) % list.length];

/**
 * Each scene gives a tempo in steps per second and plays one step at a time. `level` is its place in
 * the mix. `length` ends a scene that does not go round.
 */
export const SCENES = {
  menu: {
    rate: 2, level: 0.62,
    step(s, i, t) {
      const bar = Math.floor(i / 16) % 4, root = [0, -4, 5, -5][bar];
      if (i % 16 === 0) s.pad(t, [D2 + root, D3 + root + 3 * (bar !== 3) + 4 * (bar === 3), D3 + root + 7, D4 + root + 2], 9.2, 0.075);
      if (i % 16 === 0) s.bass(t, D1 + root, 7, 0.2);
      if (i % 4 === 2 || (i % 16 === 9)) s.bell(t, D4 + pick(i % 64, MINOR), 0.05 + 0.02 * (i % 8 === 2));
      if (i % 16 === 12) s.scrape(t, 1.6, 0.018);
    },
  },
  // Four seconds down, a landing, and then the mine is quiet.
  ride: {
    rate: 8, level: 0.85, length: 6.8,
    step(s, i, t) {
      const down = i / 8 < 3.9;
      if (i === 0) s.pad(t, [D2, D3 - 5, D3], 3.7, 0.1);
      if (down && i % 2 === 0) s.tick(t, 0.05 + 0.002 * i);
      if (down && i % 4 === 0) s.thump(t, 0.34);
      if (down && i % 8 === 0) s.bass(t, D2 - [0, 2, 4, 5][i / 8], 0.95, 0.26);
      if (i === 31) { s.thump(t, 0.6); s.pad(t, [D2, D2 + 7, D3 + 2], 2.6, 0.09); s.bell(t, D4 + 7, 0.07); }
      if (i === 38) s.bell(t, D5 + 2, 0.05);
    },
  },
  rideHive: {
    rate: 8, level: 0.85, length: 7,
    step(s, i, t) {
      const beats = [0, 9, 17, 24, 30, 35, 39, 42];
      if (i === 0) s.pad(t, [D1 + 12, D1 + 13, D1 + 19], 6, 0.13);
      if (beats.includes(i)) { s.thump(t, 0.4 + i * 0.008); s.thump(t + 0.17, 0.26 + i * 0.006); }
      if (i === 26) s.scrape(t, 2.5, 0.09);
      if (i === 47) { s.bell(t, D5 + 1, 0.06); s.bell(t + 0.3, D4 + 6, 0.05); }
    },
  },
  // Kept under the footsteps: nothing here sounds above a hundred hertz or so.
  siege: {
    rate: 3.2, level: 0.5,
    step(s, i, t, tension) {
      if (i % 2 === 0) s.thump(t, 0.34 + 0.2 * tension, 0.02);
      if (tension > 0.6 && i % 4 === 3) s.thump(t, 0.26, 0.02);
      if (i % 8 === 0) s.bass(t, D1 + (i % 16 ? 1 : 0), 2.2, 0.2 + 0.1 * tension);
    },
  },
  escaped: {
    rate: 4, level: 0.9, length: 7,
    step(s, i, t) {
      if (i === 0) s.bass(t, D2, 5.5, 0.22);
      if (i === 2) s.pad(t, [D3, D3 + 7, D4 + 2], 3, 0.09);
      if (i === 13) s.pad(t, [D3 - 5, D3 + 7, D4 + 4, D4 + 7], 3.6, 0.1);
      if (i > 3 && i < 24) s.bell(t, D4 + MAJOR[(i - 4) % 9] + (i > 13 ? 12 : 0), 0.035 + i * 0.0014);
    },
  },
  eaten: {
    rate: 4, level: 0.9, length: 6,
    step(s, i, t) {
      if (i === 0) s.pad(t, [D2, D2 + 1, D2 + 6], 4.4, 0.14);
      if (i % 6 === 0 && i < 20) { s.thump(t, 0.6 - i * 0.02); s.bass(t, D2 - i / 6, 1.4, 0.24); }
      if (i === 8 || i === 15) s.bell(t, D4 + (i === 8 ? 6 : 1), 0.07);
    },
  },
  dark: {
    rate: 4, level: 0.8, length: 5.4,
    step(s, i, t) {
      if (i === 0) s.pad(t, [D3, D3 + 3, D3 + 7, D4 + 2], 1.6, 0.09);
      if (i === 5) s.pad(t, [D3, D3 + 3], 1.6, 0.08);
      if (i === 10) s.bell(t, D4 + 3, 0.07);
      if (i === 13) s.scrape(t, 1.4, 0.1);
    },
  },
  abandoned: {
    rate: 4, level: 0.85, length: 6.8,
    step(s, i, t) {
      if (i === 2) s.pad(t, [D2, D3, D3 + 7], 5, 0.09);
      if ([4, 9, 15, 22].includes(i)) s.bell(t, D4 + { 4: 10, 9: 7, 15: 3, 22: 2 }[i], 0.065);
    },
  },
  won: {
    rate: 2, level: 0.5,
    step(s, i, t) {
      const root = [0, 5, -3, -5][Math.floor(i / 16) % 4];
      if (i % 16 === 0) s.pad(t, [D2 + root, D3 + root + (root === -3 ? 3 : 4), D3 + root + 7], 9, 0.07);
      if (i % 4 === 1) s.bell(t, D4 + pick(i % 64 + 7, MAJOR), 0.045);
    },
  },
  lost: {
    rate: 1.6, level: 0.5,
    step(s, i, t) {
      const root = [0, 1, -4, -2][Math.floor(i / 16) % 4];
      if (i % 16 === 0) s.pad(t, [D2 + root, D3 + root + (root === 0 ? 3 : 4), D3 + root + 7], 11, 0.08);
      if (i % 8 === 5) s.bell(t, D4 + pick(i % 64 + 3, MINOR), 0.05);
    },
  },
};

export const endingScene = (outcome) => ({ [OUTCOME.escaped]: 'escaped', [OUTCOME.eaten]: 'eaten', [OUTCOME.dark]: 'dark', [OUTCOME.abandoned]: 'abandoned' })[outcome];

/** Under the report. Riding up with them is the best a mimic can do. */
export const reportScene = ({ outcome, stowaway }, hive) => ((hive ? outcome !== OUTCOME.escaped || stowaway : outcome === OUTCOME.escaped) ? 'won' : 'lost');

export class Score {
  /** `out` is where it goes, and `room` the reverb everything else shares. */
  constructor(ctx, out, room, noise) {
    Object.assign(this, { ctx, noise, room, scene: null, tension: 0 });
    this.bus = ctx.createGain();
    this.bus.connect(out);
  }
  setVolume(v) { this.bus.gain.value = v * v * 1.6; }

  /** Change scene. What was playing dies away over `fade` seconds. */
  play(scene, fade = 1.6) {
    if (scene === this.scene) return;
    const now = this.ctx.currentTime;
    if (this.group) {
      const { gain } = this.group;
      gain.cancelScheduledValues(now); gain.setValueAtTime(gain.value, now); gain.linearRampToValueAtTime(0, now + fade);
      const old = this.group;
      setTimeout(() => old.disconnect(), (fade + 0.2) * 1000);
    }
    Object.assign(this, { scene, group: null, step: 0, start: now + 0.06 });
    if (!SCENES[scene]) return;
    this.group = this.ctx.createGain();
    this.group.gain.value = SCENES[scene].level;
    this.group.connect(this.bus);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.5;
    this.group.connect(wet).connect(this.room);
  }
  /** Write the next quarter second. Called every frame, whatever is on screen. */
  update(ahead = 0.25) {
    const scene = SCENES[this.scene];
    if (!scene) return;
    const now = this.ctx.currentTime;
    // A tab that was asleep picks the tune up where it left off.
    if (this.start + this.step / scene.rate < now - 0.1) this.start = now - this.step / scene.rate;
    for (let t; (t = this.start + this.step / scene.rate) < now + ahead; this.step++) {
      if (scene.length && this.step / scene.rate > scene.length) return;
      scene.step(this, this.step, t, this.tension);
    }
  }

  // ---- Instruments ----

  #env(at, dur, peak, attack, release = dur - attack) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.setValueAtTime(peak, at + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    return g;
  }
  #osc(type, freq, at, dur, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, at); o.detune.value = detune;
    o.start(at); o.stop(at + dur + 0.05);
    return o;
  }
  pad(at, notes, dur, gain) {
    const f = this.ctx.createBiquadFilter(), g = this.#env(at, dur, gain, dur * 0.3, dur * 0.5);
    f.type = 'lowpass'; f.Q.value = 0.6;
    f.frequency.setValueAtTime(260, at); f.frequency.linearRampToValueAtTime(820, at + dur * 0.4); f.frequency.linearRampToValueAtTime(240, at + dur);
    for (const n of notes) for (const cents of [-7, 6]) this.#osc('sawtooth', note(n), at, dur, cents).connect(f);
    f.connect(g).connect(this.group);
  }
  /** Struck metal: one sine bending another, out of tune with it. */
  bell(at, n, gain) {
    const f = note(n), carrier = this.#osc('sine', f, at, 2.8), bend = this.#osc('sine', f * 3.53, at, 2.8), depth = this.ctx.createGain();
    depth.gain.setValueAtTime(f * 1.6, at); depth.gain.exponentialRampToValueAtTime(1, at + 0.9);
    bend.connect(depth).connect(carrier.frequency);
    carrier.connect(this.#env(at, 2.8, gain, 0.004)).connect(this.group);
  }
  bass(at, n, dur, gain) { this.#osc('sine', note(n), at, dur).connect(this.#env(at, dur, gain, 0.05)).connect(this.group); }
  /** A slow `attack` has no click to it, so it cannot pass for a step. */
  thump(at, gain, attack = 0.004) {
    const o = this.#osc('sine', 92, at, 0.3);
    o.frequency.exponentialRampToValueAtTime(38, at + 0.14);
    o.connect(this.#env(at, 0.3, gain, attack)).connect(this.group);
  }
  #hiss(at, dur, type, from, to, q, gain, attack) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noise; s.loop = true;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + dur);
    s.connect(f).connect(this.#env(at, dur, gain, attack)).connect(this.group);
    s.start(at); s.stop(at + dur + 0.05);
  }
  tick(at, gain) { this.#hiss(at, 0.045, 'bandpass', 3100, 2100, 5, gain * 3, 0.002); }
  scrape(at, dur, gain) { this.#hiss(at, dur, 'bandpass', 420, 1900, 6, gain, dur * 0.8); }
}
