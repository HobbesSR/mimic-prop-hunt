// Sounds in the mine are placed in 3D and muffled by the rock in the way.
import { clamp } from './session.js';
import { BLOWS, GAS, JOB, KINDS, LIFT, LIFT_STATE, LOOT, PULLS } from './core.js';
import { Score } from './score.js';

/** The klaxon while the lift is on its way: seconds from one blast to the next, and how loud those after the first are at the gate. */
export const KLAXON = { gap: 8, level: 0.55 };

export class Audio {
  constructor() { Object.assign(this, { volume: 0.8, music: 0.7 }); }

  /** Browsers only allow sound after a click, so this is called from one. */
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = this.ctx = new AudioContext();
    this.clips = new Map();
    for (const name of ['boots', 'skitter', 'pick', 'rummage', 'field-call', 'pipe-jet',
      'spore-grow', 'spore-pop', 'valve-seat', 'tool-snap', 'grid-trip', 'klaxon', 'hoist', 'landing']) {
      this.#load(name).then((clip) => { if (clip) this.clips.set(name, clip); });
    }
    this.master = ctx.createGain();
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14; limit.ratio.value = 7;
    this.master.connect(limit).connect(ctx.destination);
    this.setVolume(this.volume);
    // A browser fetches what it needs to place a sound only once something asks, and until it is here every
    // sound comes from nowhere. Ask now, before anything springs.
    ctx.createPanner().panningModel = 'HRTF';

    const seconds = 3, n = ctx.sampleRate * seconds;
    this.white = ctx.createBuffer(1, n, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, n, ctx.sampleRate);
    const [w, b] = [this.white.getChannelData(0), this.brown.getChannelData(0)];
    for (let i = 0, last = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; last = (last + 0.02 * w[i]) / 1.02; b[i] = last * 3.5; }

    // One long, dark room for everything.
    const len = ctx.sampleRate * 2.4, room = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = room.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { lp += ((Math.random() * 2 - 1) - lp) * (0.35 - 0.3 * i / len); d[i] = lp * Math.pow(1 - i / len, 2.6); } }
    this.room = ctx.createConvolver();
    this.room.buffer = room;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    this.room.connect(wet).connect(this.master);
    this.#beds();
    this.score = new Score(ctx, this.master, this.room, this.white);
    this.setMusic(this.music);
  }
  setMusic(v) { this.music = v; this.score?.setVolume(v); }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v * v * 1.4; }

  // ---- Parts ----

  async #load(name) {
    try {
      const response = await fetch(`assets/${name}.wav`);
      if (response.ok) return await this.ctx.decodeAudioData(await response.arrayBuffer());
    } catch {
      // The mine can still play with synthesized sounds while offline.
    }
  }

  #loop(buffer, type, freq, q, gain, recording, levelScale = 1) {
    const { ctx } = this, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buffer; s.loop = true;
    f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain;
    f.connect(g).connect(this.master);
    if (recording) {
      // Fade from noise to the recording before the game's filter and volume controls.
      const noise = ctx.createGain();
      s.connect(noise).connect(f);
      this.#load(recording).then((clip) => {
        if (!clip) return;
        const source = ctx.createBufferSource(), level = ctx.createGain(), now = ctx.currentTime;
        source.buffer = clip; source.loop = true;
        source.connect(level).connect(f);
        source.start(now, Math.random() * clip.duration);
        level.gain.setValueAtTime(0, now).linearRampToValueAtTime(levelScale, now + 1);
        noise.gain.setValueAtTime(1, now).linearRampToValueAtTime(0, now + 1);
        s.stop(now + 1);
      });
    } else s.connect(f);
    s.start(0, Math.random() * 2);
    return { g: g.gain, f: f.frequency };
  }
  #tone(freq, type, gain) {
    const { ctx } = this, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.value = gain;
    o.connect(g).connect(this.master); o.start();
    return { g: g.gain, f: o.frequency };
  }
  #beds() {
    this.air = this.#loop(this.brown, 'lowpass', 190, 0.4, 0.13, 'air');
    this.vent = this.#loop(this.brown, 'bandpass', 340, 0.6, 0.006, 'vent', 4);
    this.hum = [this.#tone(50, 'sawtooth', 0), this.#tone(100.4, 'triangle', 0)];
    this.dread = [this.#tone(41, 'sine', 0), this.#tone(43.6, 'sine', 0), this.#tone(61.5, 'triangle', 0)];
    this.breath = this.#loop(this.white, 'bandpass', 900, 1.2, 0);
    this.hiss = this.#loop(this.white, 'bandpass', 2600, 1.0, 0);
    this.flareNoise = this.#loop(this.white, 'highpass', 3000, 0.5, 0);
    this.fizz = this.#loop(this.white, 'bandpass', 3700, 2.2, 0);
    this.motor = [this.#loop(this.brown, 'lowpass', 260, 0.7, 0), this.#tone(62, 'sawtooth', 0), this.#loop(this.white, 'bandpass', 1150, 5, 0)];
    this.beatAt = 0;
  }

  /** Where a sound comes out: placed, muffled and sent to the room. */
  #out(at, gain = 1, wet = 0.4) {
    const { ctx } = this, g = ctx.createGain();
    g.gain.value = gain;
    if (!at) { g.connect(this.master); const s = ctx.createGain(); s.gain.value = wet * 0.4; g.connect(s).connect(this.room); return g; }
    const d = Math.hypot(at.x - this.ear.x, at.z - this.ear.z);
    if (d > 45) return null;
    const open = this.game.reach(at.x, at.z, this.ear.x, this.ear.z) > 0.95 ? 1 : 0;
    const f = ctx.createBiquadFilter(), p = ctx.createPanner(), s = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = open ? clamp(16000 - d * 420, 2500, 16000) : clamp(1500 - d * 32, 260, 1500);
    p.panningModel = 'HRTF'; p.refDistance = 2.2; p.rolloffFactor = 1.25; p.distanceModel = 'inverse';
    p.positionX.value = at.x; p.positionY.value = at.y ?? 0.8; p.positionZ.value = at.z;
    s.gain.value = wet * (open ? 0.6 : 1);
    g.connect(f); f.connect(p).connect(this.master); f.connect(s);
    const far = ctx.createGain(); far.gain.value = 1 / (1 + d * 0.22); s.connect(far).connect(this.room);
    return g;
  }
  /** A burst of filtered noise. */
  #noise(out, { t = 0, dur = 0.1, type = 'bandpass', from = 1000, to = from, q = 1, gain = 1, attack = 0.002, brown = false }) {
    if (!out) return;
    const { ctx } = this, at = ctx.currentTime + t, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = brown ? this.brown : this.white; s.loop = true;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(out);
    s.start(at, Math.random() * 2); s.stop(at + dur + 0.02);
  }
  /** A pitched voice that slides from one note to another. */
  #voice(out, { t = 0, dur = 0.2, type = 'sine', from = 440, to = from, gain = 0.3, attack = 0.004, wobble = 0, rate = 30 }) {
    if (!out) return;
    const { ctx } = this, at = ctx.currentTime + t, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(Math.max(10, to), at + dur);
    if (wobble) { const m = ctx.createOscillator(), k = ctx.createGain(); m.frequency.value = rate; k.gain.value = wobble; m.connect(k).connect(o.frequency); m.start(at); m.stop(at + dur); }
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(out);
    o.start(at); o.stop(at + dur + 0.02);
  }

  // ---- Events ----

  #sample(name, out, rate = 1, variants = 1) {
    const clip = this.clips.get(name);
    if (!clip || !out) return false;
    const source = this.ctx.createBufferSource();
    source.buffer = clip;
    source.playbackRate.value = rate;
    source.connect(out);
    // Foley takes occupy equal, individually faded slices of one file.
    const length = clip.duration / variants;
    const take = variants === 1 ? 0 : Math.floor(Math.random() * variants);
    source.start(0, take * length, length);
    return true;
  }

  #fadeOut(sound) {
    if (!sound) return;
    const now = this.ctx.currentTime;
    sound.gain.setTargetAtTime(0, now, 0.04);
    sound.source.stop(now + 0.2);
  }

  #klaxon(gain) {
    const horn = this.#out(null, gain, 1);
    if (!this.#sample('klaxon', horn)) this.#voice(horn, { type: 'sawtooth', from: 128, to: 220, dur: 1.4, attack: 0.25, gain: 0.15 });
  }

  // The call sounds the first blast. The rest are softer, so that a hunter at the gate can still
  // be heard, and fade with distance from the Shaft. They stop where the hoist takes over.
  #warn(remaining, eta, distance) {
    const blast = remaining > 0 ? Math.max(0, Math.floor((eta - remaining) / KLAXON.gap)) : null, last = this.blast;
    this.blast = blast;
    if (blast === null || last == null || blast <= last || remaining <= (this.clips.get('hoist')?.duration ?? 11)) return;
    this.#klaxon(KLAXON.level / (1 + distance * 0.025));
  }

  // The hoist take ends at touchdown. Seek into it on late joins and film cuts.
  #approach(remaining) {
    const clip = this.clips.get('hoist');
    if (!clip || remaining <= 0 || remaining > clip.duration) {
      this.#fadeOut(this.hoist);
      this.hoist = null;
      return;
    }
    const now = this.ctx.currentTime, end = now + remaining;
    const open = this.game.reach(LIFT.x, LIFT.z, this.ear.x, this.ear.z) > 0.95;
    if (this.hoist?.open === open && Math.abs(this.hoist.end - end) < 0.25) return;
    this.#fadeOut(this.hoist);
    const out = this.#out({ ...LIFT, y: 3 }, 0, 0.8);
    if (!out) { this.hoist = null; return; }
    const source = this.ctx.createBufferSource();
    source.buffer = clip;
    source.connect(out);
    source.start(now, clip.duration - remaining);
    out.gain.setTargetAtTime(1.35, now, 0.12);
    this.hoist = { source, gain: out.gain, open, end };
  }

  // Follow the closest broken line. Rebuild the spatial filter when a
  // corner comes between it and the listener, preserving the loop phase.
  #pipe(snap) {
    const clip = this.clips.get('pipe-jet');
    if (!clip) return;
    let pipe, distance = 15;
    for (const c of snap.clouds) {
      if (c.kind !== GAS.pipe || !c.leaking) continue;
      const d = Math.hypot(c.x - this.ear.x, c.z - this.ear.z);
      if (d < distance) { pipe = c; distance = d; }
    }
    if (!pipe || snap.outcome) {
      this.#fadeOut(this.jet);
      this.jet = null;
      return;
    }
    const open = this.game.reach(pipe.x, pipe.z, this.ear.x, this.ear.z) > 0.95;
    const now = this.ctx.currentTime;
    if (this.jet?.x !== pipe.x || this.jet.z !== pipe.z || this.jet.open !== open) {
      this.#fadeOut(this.jet);
      const out = this.#out({ x: pipe.x, y: 1.86, z: pipe.z }, 0, 0.15);
      const source = this.ctx.createBufferSource();
      source.buffer = clip;
      source.loop = true;
      source.connect(out);
      source.start(now, now % clip.duration);
      this.jet = { x: pipe.x, z: pipe.z, open, source, gain: out.gain };
    }
    this.jet.gain.setTargetAtTime(0.48 * clamp((15 - distance) / 6, 0, 1), now, 0.09);
  }

  play(e, slot, hive) {
    if (!this.ctx || !this.ear) return;
    const mine = e.a === slot, at = { x: e.x, z: e.z }, r = Math.random;
    const near = (gain, wet) => this.#out(at, gain, wet), flat = (gain, wet) => this.#out(null, gain, wet);
    const chime = (notes, gain = 0.16, step = 0.09, type = 'triangle') => { const o = flat(1, 0.8); notes.forEach((n, i) => this.#voice(o, { t: i * step, dur: 0.35, type, from: n, gain })); };
    const screech = (o, gain = 0.5, dur = 0.9) => {
      this.#voice(o, { dur, type: 'sawtooth', from: 1150, to: 240, gain: gain * 0.35, wobble: 210, rate: 47 });
      this.#voice(o, { dur: dur * 0.8, type: 'square', from: 1720, to: 420, gain: gain * 0.12, wobble: 330, rate: 71 });
      this.#noise(o, { dur, from: 3400, to: 900, q: 2.5, gain: gain * 0.8 });
    };
    switch (e.what) {
      case 'recovery':
        if (e.b) this.#sample('field-call', flat(0.95, 0.2));
        else this.#voice(flat(0.45, 0), { dur: 0.23, from: 390, to: 175, gain: 0.14 });
        break;
      case 'sealed': this.#sample('valve-seat', near(1.2)); break;
      case 'kitLost': this.#sample('tool-snap', mine ? flat(1) : near(0.82)); break;
      case 'planted': this.#sample('spore-grow', near(1.35), 1.14); break;
      case 'bloom': this.#sample('spore-grow', near(1.75), e.b === 3 ? 0.72 : 0.9); break;
      case 'sporeHit': this.#sample('spore-pop', near(1.4), e.b ? 1 : 0.74); break;
      case 'shorted': this.#sample('grid-trip', near(1.5, 0.4), 1.5); break;
      case 'cutOff': this.#sample('valve-seat', near(1.2), 0.85); break;
      // A hunter's own bud, and nobody else's to hear: each stage a little lower and fuller, then ripe.
      case 'budding': this.#sample('spore-grow', flat(0.2 + 0.07 * e.b, 0.5), 1.5 - 0.2 * e.b); if (e.b === 3) chime([392, 587], 0.05, 0.14, 'sine'); break;
      case 'gridLost': this.#sample('grid-trip', flat(0.98, 0.6)); break;
      case 'falseStep':
      case 'footstep': {
        const echo = e.what === 'falseStep';
        const o = echo ? near(2.8, 0.8) : mine ? flat(0.35 + 0.35 * e.b, 0.25) : near(1.6 + 2.2 * e.b, 0.5);
        if (!this.#sample('boots', o, 0.94 + r() * 0.12, 5)) {
          this.#noise(o, { dur: 0.09, type: 'lowpass', from: 420 + r() * 160, to: 110, gain: 0.9, brown: true });
        }
        this.#noise(o, { t: 0.012, dur: 0.05, from: 1900 + r() * 900, q: 1.5, gain: 0.22 });
        if (echo && e.b) this.#voice(o, { t: 0.045, dur: 0.29, from: 580, to: 210, gain: 0.09, wobble: 18, rate: 12 });
        break;
      }
      case 'phantom':
      case 'skitter': {
        const phantom = e.what === 'phantom';
        const o = phantom ? near(2.6, 1) : mine ? flat(0.5, 0.3) : near(3.2, 0.6);
        if (this.#sample('skitter', o, 0.95 + r() * 0.12, 3)) break;
        for (const t of [0, 0.065, 0.17]) {
          this.#noise(o, { t, dur: 0.055, from: 1950 + r() * 650, to: 540, q: 2, gain: 0.44 });
          this.#voice(o, { t, dur: 0.048, from: 310 + r() * 70, to: 115, gain: 0.04 });
        }
        break;
      }
      case 'setDown': { const o = near(1.5, 0.4); this.#noise(o, { dur: 0.13, type: 'lowpass', from: 300, to: 70, gain: 1, brown: true }); this.#noise(o, { t: 0.03, dur: 0.02, from: 1800, q: 5, gain: 0.5 }); break; }
      case 'getUp': {
        const o = near(1.8, 0.4);
        this.#noise(o, { dur: 0.22, from: 500, to: 1700, q: 3, gain: 0.5 });
        if (e.b === 1) {
          // A hard crack to turn toward before the arms are free.
          this.#noise(o, { dur: 0.065, from: 3900, to: 680, gain: 0.84, q: 2 });
          this.#voice(o, { t: 0.035, dur: 0.26, type: 'triangle', from: 184, to: 48, gain: 0.31, wobble: 23, rate: 29 });
        }
        break;
      }

      case 'morph': {
        // The last seam catches or tears. This is the part the miners hear.
        const o = mine ? flat(0.93, 0.35) : near(0.9, 0.43);
        if (e.b) {
          this.#noise(o, { dur: 0.24, from: 2350, to: 170, q: 2, gain: 0.48 });
          this.#voice(o, { dur: 0.33, from: 67, to: 183, wobble: 19, rate: 22, gain: 0.18 });
          this.#noise(o, { t: 0.08, dur: 0.36, from: 850, to: 135, q: 2.5, gain: 0.45, brown: true });
          break;
        }
        this.#voice(o, { dur: 0.21, from: 152, to: 46, gain: 0.21, wobble: 13, rate: 32 });
        this.#noise(o, { dur: 0.14, from: 1700, to: 190, q: 2.2, gain: 0.37 });
        this.#noise(o, { t: 0.043, dur: 0.07, from: 2560, to: 980, q: 4, gain: 0.45 });
        this.#voice(o, { t: 0.042, dur: 0.18, type: 'triangle', from: 364, to: 258, gain: 0.083 });
        break;
      }
      case 'sonar': { const o = mine ? flat(0.8, 1) : near(0.9, 1); this.#voice(o, { dur: 0.9, from: 128, to: 44, gain: 0.8, attack: 0.02 }); this.#voice(o, { dur: 0.5, from: 512, to: 176, gain: 0.08 }); break; }
      case 'scanStart': { const o = mine ? flat(1.6, 0.2) : near(2.4, 0.3); for (let i = 0; i < 9; i++) this.#voice(o, { t: i * 0.1, dur: 0.05, type: 'square', from: 900 + i * 45, gain: 0.05 }); break; }
      case 'scanClear': {
        // A bluffed scan reads clear, but the second note is a hair flat.
        const o = flat(1.5, 0.3);
        this.#voice(o, { dur: 0.12, from: 880, gain: 0.16 }); this.#voice(o, { t: 0.11, dur: 0.22, from: e.b ? 1268 : 1320, gain: 0.16 });
        break;
      }
      case 'scanMimic': { const o = mine ? flat(0.9, 0.4) : near(0.8, 0.5); for (let i = 0; i < 4; i++) this.#voice(o, { t: i * 0.11, dur: 0.09, type: 'square', from: i % 2 ? 620 : 830, gain: 0.13 }); if (hive || mine) screech(near(0.5), 0.4, 0.4); break; }
      case 'spray': { const o = mine ? flat(0.8, 0.4) : near(1.1, 0.5); this.#noise(o, { dur: 0.6, type: 'highpass', from: 1800, to: 4200, gain: 0.55, attack: 0.02 }); this.#noise(o, { dur: 0.35, from: 700, to: 1500, q: 0.8, gain: 0.3 }); break; }
      case 'draw': {
        const o = mine ? flat(0.62, 0.12) : near(0.45, 0.22);
        this.#noise(o, { dur: 0.17, from: 420, to: 2240, q: 0.85, gain: 0.38, attack: 0.025 });
        this.#voice(o, { t: 0.07, dur: 0.08, type: 'triangle', from: 460, to: 320, gain: 0.15 });
        break;
      }
      case 'ready': {
        const o = mine ? flat(0.87, 0.12) : near(0.42, 0.2);
        this.#noise(o, { dur: 0.055, from: 2800, to: 1150, q: 2.7, gain: 0.48, attack: 0.007 });
        this.#voice(o, { dur: 0.085, type: 'triangle', from: 1180, to: 1140, gain: 0.22, attack: 0.008 });
        break;
      }
      case 'misted':
      case 'repelled': {
        if (e.what === 'misted') {
          const splash = near(1.1, 0.2);
          this.#noise(splash, { dur: 0.48, from: 570, to: 4900, gain: 0.85, attack: 0.06 });
        }
        screech(near(1.3, 0.8), 0.9, 1.1);
        if (mine) {
          const o = flat(0.95, 0.65);
          // A pair of falling, detuned notes beats against the hiss.
          for (const from of [282, 290]) this.#voice(o, { t: 0.12, dur: 2.5, from, to: 53, wobble: 18, rate: 2.6, gain: 0.14, attack: 0.15 });
        }
        break;
      }
      case 'seared': {
        const o = mine ? flat(0.7, 0.25) : near(0.9, 0.4);
        this.#noise(o, { dur: 0.48, type: 'highpass', from: 1800, to: 6500, gain: 0.32 });
        this.#voice(o, { dur: 0.18, type: 'triangle', from: 240, to: 62, gain: 0.45 });
        this.#noise(o, { dur: 0.08, from: 950, to: 300, gain: 0.52, brown: true });
        break;
      }
      case 'recovered': {
        const o = flat(0.65, 0.25);
        for (const t of [0, 0.08]) {
          this.#noise(o, { t, dur: 0.055, from: 1800, to: 600, q: 1.8, gain: 0.35 });
          this.#voice(o, { t, dur: 0.08, type: 'triangle', from: 270 + 800 * t, to: 125, gain: 0.21 });
        }
        break;
      }
      case 'shoved': {
        const o = mine ? flat(0.9, 0.2) : near(1.1, 0.35);
        // Rubber soles scrape across grit for the duration of the physical push.
        this.#noise(o, { dur: 0.065, type: 'lowpass', from: 620, to: 150, gain: 0.7, brown: true });
        this.#noise(o, { t: 0.02, dur: 0.21, from: 1700, to: 480, q: 0.7, gain: 0.65, attack: 0.025 });
        break;
      }
      case 'wallHit': {
        const o = mine ? flat(1.1, 0.35) : near(1.35, 0.65);
        // A blunt suit-on-rock impact with a short, dry grit tail.
        this.#noise(o, { dur: 0.13, type: 'lowpass', from: 480, to: 65, gain: 1.35, brown: true });
        this.#noise(o, { dur: 0.035, from: 2100, to: 750, q: 0.7, gain: 0.48 });
        this.#noise(o, { t: 0.055, dur: 0.12, from: 850, to: 240, gain: 0.25 });
        break;
      }
      case 'dazzled': {
        const o = e.b === slot ? flat(0.7, 0.2) : near(0.8, 0.3);
        this.#noise(o, { dur: 0.16, type: 'highpass', from: 2300, to: 900, gain: 0.4, attack: 0.012 });
        this.#noise(o, { dur: 0.1, from: 540, to: 160, q: 1.6, gain: 0.3, brown: true });
        break;
      }
      case 'snare': {
        const o = mine ? flat(1, 0.7) : near(1.2, 0.9);
        this.#noise(o, { dur: 0.35, from: 300, to: 2600, q: 2, gain: 0.9 });
        this.#voice(o, { dur: 0.7, type: 'sawtooth', from: 90, to: 330, gain: 0.3, wobble: 40, rate: 33 });
        if (mine) this.#sting(0.6);
        break;
      }
      case 'grapple': {
        const o = mine ? flat(1.2, 0.8) : near(1.6, 1.2);
        this.#noise(o, { dur: 0.12, type: 'lowpass', from: 900, to: 90, gain: 1.4 });
        screech(o, 1, 0.8);
        // The scream is what brings help, so it carries.
        this.#voice(o, { t: 0.25, dur: 1.1, type: 'sawtooth', from: 620, to: 410, gain: 0.22, wobble: 40, rate: 7, attack: 0.05 });
        if (mine) this.#sting(1);
        break;
      }
      case 'eaten': {
        const o = near(1.6, 1);
        // Shell on glass, both soles dragging, then two much deeper pulls.
        this.#noise(o, { dur: 0.13, type: 'lowpass', from: 1340, to: 135, gain: 1.2 });
        this.#voice(o, { dur: 0.18, type: 'triangle', from: 390, to: 82, gain: 0.095, wobble: 23, rate: 38 });
        for (const t of [0.085, 0.157]) {
          this.#noise(o, { t, dur: 0.165, attack: 0.056, from: 550, to: 2180, q: 1.6, gain: 0.43 });
        }
        for (const t of [0.26, 0.68]) {
          this.#noise(o, { t, dur: 0.35, attack: 0.12, from: 1950, to: 140, q: 2, gain: 0.91 });
          this.#voice(o, { t: t + 0.1, dur: 0.33, attack: 0.036, from: 147, to: 43, gain: 0.19, wobble: 16, rate: 27 });
          this.#noise(o, { t: t + 0.16, dur: 0.18, type: 'lowpass', from: 760, to: 90, gain: 1.04 });
        }
        this.#voice(o, { t: 0.9, dur: 0.6, type: 'sawtooth', from: 85, to: 48, gain: 0.29, wobble: 14, rate: 19 });
        if (mine) this.#sting(1.2);
        break;
      }
      case 'freed': { const o = near(0.9); this.#noise(o, { dur: 0.2, from: 1800, to: 400, q: 1.5, gain: 0.7 }); if (mine || e.b === slot) chime([523, 784], 0.12); break; }
      case 'tookHold': {
        const o = mine ? flat(0.7, 0.3) : near(1, 0.6);
        this.#noise(o, { dur: 0.1, type: 'lowpass', from: 1500, to: 300, gain: 0.9 });
        this.#voice(o, { t: 0.05, dur: 0.22, type: 'sawtooth', from: 190, to: 130, gain: 0.12, wobble: 9, rate: 19 });
        break;
      }
      case 'strike': {
        const o = mine ? flat(0.8, 0.35) : near(1.1, 0.6);
        if (e.b > 0) {
          // The nearer the middle, the deeper the heave and the clearer the note over it.
          this.#noise(o, { dur: 0.19, type: 'lowpass', from: 700 + 500 * e.b, to: 110, gain: 0.7 + 0.6 * e.b });
          this.#voice(o, { dur: 0.2, type: 'triangle', from: 130 + 70 * e.b, to: 70, gain: 0.32 });
          if (mine) this.#voice(o, { t: 0.02, dur: 0.16, type: 'triangle', from: 330 + 550 * e.b, gain: 0.12 });
        } else {
          this.#noise(o, { dur: 0.14, from: 2300, to: 900, q: 5, gain: 0.6 });
          this.#voice(o, { dur: 0.16, type: 'sawtooth', from: 170, to: 96, gain: 0.16, wobble: 14, rate: 31 });
        }
        break;
      }
      case 'rummage': {
        const o = mine ? flat(0.4, 0.2) : near(0.8, 0.4);
        if (this.#sample('rummage', o, 0.94 + r() * 0.12, 3)) break;
        this.#noise(o, { dur: 0.08, from: 700 + r() * 900, q: 2, gain: 0.6 });
        this.#noise(o, { t: 0.09, dur: 0.05, from: 1500 + r() * 1500, q: 4, gain: 0.35 });
        break;
      }
      case 'pick': {
        const o = mine ? flat(0.6, 0.5) : near(1.2, 0.8);
        // Each blow rings higher. The last one shakes loose a little rock.
        const pitch = [0, 1175, 1319, 1568, 1976][e.b];
        this.#voice(o, { dur: 0.28, type: 'triangle', from: pitch * 1.08, to: pitch, gain: 0.16 });
        this.#voice(o, { dur: 0.2, from: 2900, to: 2700, gain: 0.06 });
        if (!this.#sample('pick', o, 0.87 + e.b * 0.05, 2)) {
          this.#noise(o, { dur: 0.07, from: 2400, to: 700, gain: 0.7 });
        }
        if (e.b === BLOWS) this.#noise(o, { t: 0.03, dur: 0.23, type: 'lowpass', from: 950, to: 100, gain: 0.55, brown: true });
        break;
      }
      case 'ratchet': {
        const o = flat(0.6, 0.2);
        this.#noise(o, { dur: 0.04, from: 2400, to: 600, gain: 0.6, q: 3 });
        this.#voice(o, { dur: 0.07, type: 'triangle', from: 560 + e.b * 75, to: 220, gain: 0.24 });
        this.#noise(o, { t: 0.035, dur: 0.08, type: 'lowpass', from: 520, to: 80, gain: 0.5, brown: true });
        break;
      }
      case 'loot': chime(e.a === LOOT.core ? [523, 784, 1046] : e.a === LOOT.collar ? [587, 740] : e.a ? [659, 988, 1319] : [392, 330], 0.1); break;
      case 'ore': if (mine) chime([988, 1319], 0.18, 0.06); break;
      case 'coreTaken': { const o = mine ? flat(0.8, 0.5) : near(0.6, 0.5); this.#voice(o, { dur: 0.7, from: 110, to: 440, gain: 0.25, attack: 0.05 }); break; }
      case 'kitMade': { const o = near(1); for (const t of [0, 0.09, 0.2]) this.#noise(o, { t, dur: 0.05, from: 1900 - t * 3000, to: 500, gain: 0.7, q: 4 }); if (mine) chime([587, 880], 0.1, 0.07); break; }
      case 'kitReturned': case 'kitTaken': { const o = near(0.7); this.#noise(o, { dur: 0.09, from: 1300, to: 420, gain: 0.6, q: 2 }); break; }
      case 'oreTaken': case 'oreDropped': {
        // Rock knocking on rock in a canvas sling.
        const o = near(e.what === 'oreTaken' ? 0.6 : 1), down = e.what === 'oreDropped';
        if (down) this.#noise(o, { dur: 0.18, type: 'lowpass', from: 600, to: 80, gain: 1, brown: true });
        for (let i = 0; i <= e.b; i++) this.#noise(o, { t: i * 0.045 + r() * 0.03, dur: 0.05, from: 700 + r() * 900, q: 4, gain: down ? 0.55 : 0.35 });
        break;
      }
      case 'kitDropped': case 'toolDropped': case 'coreDropped': { const o = near(1); this.#noise(o, { dur: 0.15, type: 'lowpass', from: 700, to: 90, gain: 1, brown: true }); break; }
      case 'coreFed': { const o = near(1.2, 0.8); this.#noise(o, { dur: 0.2, type: 'lowpass', from: 500, to: 80, gain: 1, brown: true }); this.#voice(o, { t: 0.1, dur: 1.4, type: 'triangle', from: 65, to: 196, gain: 0.4, attack: 0.2 }); break; }
      case 'oreBanked': { const o = near(1); for (let i = 0; i < 6; i++) this.#noise(o, { t: i * 0.05 + r() * 0.03, dur: 0.06, from: 900 + r() * 1600, q: 3, gain: 0.6 }); break; }
      case 'resupplied': { const o = near(0.9); this.#noise(o, { dur: 0.5, type: 'highpass', from: 5000, to: 1200, gain: 0.25 }); if (mine) chime([440, 554, 659], 0.1, 0.06); break; }
      case 'blackout': case 'sabotage': { const o = flat(1, 1); this.#noise(o, { dur: 0.5, type: 'lowpass', from: 300, to: 40, gain: 1.6, brown: true }); this.#voice(o, { dur: 1.9, type: 'sawtooth', from: 118, to: 24, gain: 0.22 }); break; }
      case 'repaired':
      case 'relight': { const o = flat(0.8, 0.8); this.#voice(o, { dur: 1.2, type: 'triangle', from: 50, to: 100, gain: 0.35, attack: 0.3 }); for (let i = 0; i < 5; i++) this.#noise(o, { t: 0.2 + r() * 0.7, dur: 0.03, from: 3000, q: 4, gain: 0.3 }); break; }
      case 'collared': if (!mine) chime([659, 988], 0.07, 0.08); break;
// Whatever a machine turns out drops with a clank, close by and no louder than a pick.
      case 'made': { const o = near(0.9, 0.6); this.#noise(o, { dur: 0.4, type: 'lowpass', from: 160, to: 700, gain: 0.7, attack: 0.25, brown: true }); this.#noise(o, { t: 0.42, dur: 0.12, type: 'lowpass', from: 1300, to: 120, gain: 1 }); break; }
      case 'act': { const o = flat(1, 1.4); this.#voice(o, { dur: 3.6, type: 'sawtooth', from: 55, to: 41, gain: 0.3, attack: 0.5 }); this.#voice(o, { dur: 3.6, type: 'sawtooth', from: 58.5, to: 43.5, gain: 0.3, attack: 0.5 }); break; }
      case 'liftCalled': this.#klaxon(0.85); break;
      case 'liftHere': {
        // The frame shudders through the mine. The gate itself is at the shaft.
        this.#noise(flat(0.55, 0.8), { dur: 0.5, type: 'lowpass', from: 210, to: 45, gain: 1, brown: true });
        const gate = this.#out(LIFT, 1.2, 1);
        if (!this.#sample('landing', gate)) {
          this.#noise(gate, { dur: 0.4, type: 'lowpass', from: 400, to: 50, gain: 1.6, brown: true });
        }
        break;
      }
      case 'passing': { const o = flat(0.5 * e.b, 0.6); this.#noise(o, { dur: 0.3, from: 520, to: 1500, q: 1.1, gain: 0.5, attack: 0.13 }); break; }
      case 'landed': {
        const o = near(2.2, 1);
        this.#noise(o, { dur: 0.5, type: 'lowpass', from: 420, to: 45, gain: 1.7, brown: true });
        for (let i = 0; i < 7; i++) this.#noise(o, { t: 0.05 + i * 0.055 + r() * 0.03, dur: 0.05, from: 1400 + r() * 1900, q: 6, gain: 0.4 * (1 - i / 8) });
        break;
      }
      case 'gate': {
        const o = near(1.5, 0.9);
        for (let i = 0; i < 9; i++) this.#noise(o, { t: i * 0.062, dur: 0.045, from: 900 + i * 90 + r() * 500, q: 4, gain: 0.55 });
        this.#noise(o, { dur: 0.6, from: 380, to: 760, q: 2, gain: 0.35, attack: 0.05 });
        this.#noise(o, { t: 0.6, dur: 0.22, type: 'lowpass', from: 700, to: 80, gain: 1.2, brown: true });
        break;
      }
      case 'stowaway': {
        const o = near(1.2, 0.8);
        this.#noise(o, { dur: 1.1, from: 240, to: 1500, q: 3, gain: 0.7, attack: 0.35, brown: true });
        for (let i = 0; i < 6; i++) this.#noise(o, { t: 0.3 + i * 0.11 + r() * 0.05, dur: 0.03, from: 2300 + r() * 2000, q: 7, gain: 0.7 });
        this.#voice(o, { t: 1.2, dur: 1.4, type: 'sawtooth', from: 1050, to: 210, gain: 0.3, wobble: 210, rate: 47 });
        this.#noise(o, { t: 1.2, dur: 1.4, from: 3300, to: 800, q: 2.5, gain: 0.6 });
        this.#sting(1);
        break;
      }
      case 'liftGone': { const o = flat(1, 1); this.#noise(o, { dur: 1.6, type: 'lowpass', from: 200, to: 600, gain: 1, brown: true, attack: 0.3 }); break; }
      case 'flareThrown': { const o = mine ? flat(0.7) : near(0.9); this.#noise(o, { dur: 0.7, type: 'highpass', from: 900, to: 4500, gain: 0.4, attack: 0.04 }); break; }
      case 'heartbeat': { const o = near(0.9, 0.2); for (const t of [0, 0.16]) this.#voice(o, { t, dur: 0.14, from: 70, to: 38, gain: 0.7 }); break; }
      case 'rally': { const o = mine ? flat(0.6, 0.6) : near(1.4, 0.8); this.#voice(o, { dur: 0.12, type: 'square', from: 1180, gain: 0.1 }); this.#voice(o, { t: 0.16, dur: 0.26, type: 'square', from: 1570, gain: 0.1 }); break; }
      case 'radio': {
        const o = flat(2.2, 0.1);
        this.#noise(o, { dur: 0.09, from: 2600, to: 1900, q: 1.4, gain: 0.16, attack: 0.01 });
        this.#voice(o, { t: 0.05, dur: 0.07, type: 'square', from: 1240, gain: 0.03 });
        this.#noise(o, { t: 0.1, dur: 0.3, from: 1500, to: 1700, q: 3, gain: 0.05, attack: 0.03 });
        break;
      }
      case 'murmur': { const o = flat(0.8, 0.9); for (const f of [98, 104, 147]) this.#voice(o, { dur: 0.7, type: 'triangle', from: f, to: f * 0.8, gain: 0.07, wobble: 5, rate: 9, attack: 0.15 }); break; }
      case 'bluffed': chime([311, 370], 0.12); break;
    }
  }
  #sting(k) {
    const o = this.#out(null, k, 1.2);
    for (const f of [155, 164, 233, 247]) this.#voice(o, { dur: 1.3, type: 'sawtooth', from: f * 1.5, to: f, gain: 0.13, wobble: 6, rate: 11 });
  }

  // ---- The slow sounds ----

  // From inside the shell, hear it stretch and harden. Trigger each
  // contraction as the job advances so slow light and interruptions are audible.
  #molt(me) {
    const shedding = me.job === JOB.shed;
    if (!me.morph && !shedding) {
      this.contraction = null;
      return;
    }
    const step = Math.floor((shedding ? 1 - (1 - me.jobT) ** 2 : me.jobT ** 2) * 5);
    if (step === this.contraction) return;
    this.contraction = step;
    const o = this.#out(null, 0.62, 0.11);
    if (shedding) {
      const pitch = (800 - 115 * step) / Math.sqrt(KINDS[me.kind].h);
      this.#noise(o, { dur: 0.16, from: pitch * 3, to: pitch * 0.6, q: 4, gain: 0.29, attack: 0.025 });
      this.#voice(o, { dur: 0.18, from: pitch * 0.32, to: pitch * 0.52, gain: 0.096, wobble: 11, rate: 18 });
    } else if (!step) {
      this.#noise(o, { dur: 0.32, from: 240, to: 1270, q: 3, gain: 0.45, attack: 0.09, brown: true });
      this.#voice(o, { dur: 0.26, from: 62, to: 190, gain: 0.16, wobble: 26, rate: 17, attack: 0.062 });
    } else {
      const pitch = (286 + 104 * step) / Math.sqrt(KINDS[me.morph.kind].h);
      this.#voice(o, { dur: 0.065, from: pitch, to: pitch * 0.45, gain: 0.12 });
      this.#noise(o, { dur: 0.047, from: pitch * 3, to: pitch, q: 2, gain: 0.34 });
    }
  }

  update(dt, view, look, game) {
    if (!this.ctx) return;
    const { snap } = view, me = view.actors.get(snap.slot), l = this.ctx.listener, now = this.ctx.currentTime;
    if (!me) return;
    this.game = game;
    const { stage } = view, stand = look.free ?? me;
    this.ear = { x: stand.x, z: stand.z };
    if (look.free) look = look.free;
    if (l.positionX) {
      l.positionX.value = stand.x; l.positionY.value = 1.5; l.positionZ.value = stand.z;
      l.forwardX.value = -Math.sin(look.yaw); l.forwardY.value = 0; l.forwardZ.value = -Math.cos(look.yaw);
    } else { l.setPosition(stand.x, 1.5, stand.z); l.setOrientation(-Math.sin(look.yaw), 0, -Math.cos(look.yaw), 0, 1, 0); }
    const to = (p, v, k = 0.25) => p.setTargetAtTime(v, now, k);
    const hive = me.mimic, blind = hive && snap.me.set > 0.8, fear = hive || !me.alive ? 0 : snap.me.fear / 100;
    const over = snap.outcome > 0;
    this.#molt(me);
    this.#pipe(snap);
    // A muffled knock inside the shell at each turn, felt only by its owner.
    const latch = snap.me.latch >= 0 ? Math.floor(snap.me.latch * PULLS) : -1;
    if (latch >= 0 && latch !== this.latch) {
      const o = this.#out(null, 0.86, 0.22);
      this.#noise(o, { dur: 0.09, from: 1500, to: 340, q: 3, gain: 0.42 });
      this.#voice(o, { dur: 0.19, from: 172 + 26 * latch, to: 52, gain: 0.31 });
    }
    this.latch = latch;
    to(this.air.g, blind ? 0.04 : 0.13); to(this.air.f, blind ? 90 : 190);
    to(this.vent.g, over ? 0 : 0.006 * snap.ambient);
    const buzz = clamp(snap.me.light, 0, 1) * 0.013;
    to(this.hum[0].g, buzz * 0.5); to(this.hum[1].g, buzz);
    const low = over ? 0 : [0.02, 0.05, 0.10][snap.act] + fear * 0.10;
    to(this.dread[0].g, low, 1); to(this.dread[1].g, low, 1); to(this.dread[2].g, low * 0.18 * snap.act, 1);
    // Your own fear: breath first, then the heart.
    to(this.breath.g, fear > 0.35 ? (fear - 0.3) * 0.05 * (0.5 + 0.5 * Math.sin(now * (2.2 + fear * 2.6))) : 0, 0.08);
    if (fear > 0.45 && now > this.beatAt) {
      this.beatAt = now + 1.15 - fear * 0.6;
      const o = this.#out(null, fear * 0.6, 0);
      for (const t of [0, 0.15]) this.#voice(o, { t, dur: 0.13, from: 66, to: 36, gain: 0.8 });
    }
    const burn = hive && !over ? Math.max(me.exposure * (1 - me.set), snap.me.daze) : 0;
    to(this.hiss.g, burn * burn * 0.075, 0.08);
    to(this.hiss.f, 1100 + burn * 2300, 0.08);
    const flare = snap.flares.reduce((level, f) => {
      const d = Math.hypot(f.x - me.x, f.z - me.z);
      return d < 12 ? Math.max(level, f.strength / (1 + d * 0.5)) : level;
    }, 0);
    to(this.flareNoise.g, 0.035 * flare * (0.7 + Math.random() * 0.6), 0.05);
    let fizz = 0, age = 0;
    for (const m of snap.mists) {
      const d = Math.hypot(m.x - me.x, m.z - me.z);
      const level = (1 - m.age ** 2) / (1 + Math.max(0, d - m.radius) ** 2 * 0.5);
      if (d < 8 && level > fizz && game.reach(m.x, m.z, me.x, me.z) > 0.95) {
        fizz = level;
        age = m.age;
      }
    }
    to(this.fizz.g, over ? 0 : fizz * 0.066, 0.07);
    to(this.fizz.f, 3600 - age * 2100, 0.12);
    const descending = !over && snap.lift === LIFT_STATE.called;
    this.#approach(descending ? snap.liftT : 0);
    const distance = Math.hypot(LIFT.x - this.ear.x, LIFT.z - this.ear.z);
    this.#warn(descending ? snap.liftT : 0, snap.eta, distance);
    const progress = descending ? clamp(1 - snap.liftT / snap.eta, 0, 1) : 0;
    const winch = descending ? 0.2 + 0.45 * progress : stage?.motor ?? 0;
    const level = descending ? winch / (1 + distance * 0.1) : winch * (stage?.free ? 0.55 : 1);
    to(this.motor[0].g, 0.34 * level, 0.12); to(this.motor[0].f, 120 + 190 * winch, 0.12);
    to(this.motor[1].g, 0.022 * level, 0.12); to(this.motor[1].f, 34 + 34 * winch, 0.12);
    to(this.motor[2].g, descending ? 0 : 0.016 * level, 0.12); to(this.motor[2].f, 700 + 520 * winch, 0.12);
  }
  quiet() {
    if (!this.ctx) return;
    this.#fadeOut(this.jet);
    this.jet = null;
    this.#fadeOut(this.hoist);
    this.hoist = null;
    for (const p of [this.breath, this.hiss, this.flareNoise, this.fizz, ...this.motor, ...this.dread, ...this.hum]) {
      p.g.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    }
  }
}
