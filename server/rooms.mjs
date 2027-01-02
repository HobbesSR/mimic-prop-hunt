// Multiplayer rooms. The server runs the only simulation that counts; clients send inputs and
// receive the same flat snapshots that solo play reads out of WASM memory.
import { randomFillSync, randomInt } from 'node:crypto';
import { RIDE, TICK } from '../web/src/core.js';

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const MAX_ROOMS = 40;
const MAX_PLAYERS = 12;
const SNAPSHOT_EVERY = 2;
/** Ticks between maps of the light for each hunter. They take turns. */
const HARM_EVERY = 6;
/** Seconds the last scene and the report have before the lobby opens again. */
const LINGER = 12;
/** Inputs held against network jitter before the server starts skipping to catch up. */
const QUEUE = 5;

const clean = (name) => String(name ?? '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 14);

export class Rooms {
  /** `ride` is how long the hive has while the crew rides down, and `linger` how long a finished match stays. */
  constructor(core, { urls = [], log = () => {}, ride = RIDE, linger = LINGER } = {}) {
    Object.assign(this, { core, urls, log, ride, linger, rooms: new Map(), ids: 0 });
  }

  connect(socket) {
    const player = { id: ++this.ids, socket, name: `Player ${this.ids}`, team: 'miner', room: null, slot: -1, queue: [], last: 0, seen: 0 };
    socket.on('message', (data, binary) => {
      if (binary) return;
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m && typeof m === 'object') this.#hear(player, m);
    });
    socket.on('close', () => player.room?.leave(player));
    socket.on('error', () => socket.terminate());
  }
  #hear(p, m) {
    if (!p.room) {
      if (m.t !== 'host' && m.t !== 'join') return;
      p.name = clean(m.name) || p.name;
      if (m.t === 'host') {
        if (this.rooms.size >= MAX_ROOMS) return say(p, { t: 'refused', why: 'The server is full.' });
        let code;
        do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
        const room = new Room(this, code);
        this.rooms.set(code, room);
        room.enter(p);
        return;
      }
      const room = this.rooms.get(String(m.code).toUpperCase());
      if (!room) return say(p, { t: 'refused', why: 'No game has that code.' });
      if (room.players.length >= MAX_PLAYERS) return say(p, { t: 'refused', why: 'That game is full.' });
      room.enter(p);
      return;
    }
    p.room.hear(p, m);
  }
  close() { for (const room of this.rooms.values()) room.stop(); }
}

const say = (p, m) => { if (p.socket.readyState === 1) p.socket.send(JSON.stringify(m)); };

class Room {
  constructor(rooms, code) {
    Object.assign(this, { rooms, code, players: [], host: 0, game: null, story: null, timer: null, ticks: 0 });
  }
  enter(p) {
    p.room = this;
    this.players.push(p);
    this.host ||= p.id;
    const mimics = this.players.filter((o) => o.team === 'mimic').length;
    if (mimics === 0 && this.players.length > 2) p.team = 'mimic';
    this.rooms.log(`${this.code}: ${this.players.length} here`);
    this.lobby();
    // A finished match has no place for anyone new. They wait here for the next one.
    if (this.game && !this.story) this.#seat(p);
  }
  leave(p) {
    this.players = this.players.filter((o) => o !== p);
    p.room = null;
    if (this.game && p.slot >= 0) this.game.leave(p.slot);
    if (!this.players.length) { this.stop(); this.rooms.rooms.delete(this.code); return; }
    if (this.host === p.id) this.host = this.players[0].id;
    this.lobby();
    if (this.game) this.#names();
  }
  lobby() {
    const players = this.players.map(({ id, name, team }) => ({ id, name, team }));
    // People in a match are left alone until it ends.
    for (const p of this.players) if (!this.game || p.slot < 0) say(p, { t: 'lobby', code: this.code, players, you: p.id, host: this.host, playing: !!this.game, urls: this.rooms.urls });
  }
  hear(p, m) {
    if (m.t === 'input') return this.#input(p, m.i);
    if (m.t === 'side' && !this.game && (m.team === 'miner' || (m.team === 'mimic' && this.players.filter((o) => o.team === 'mimic' && o !== p).length < 4))) { p.team = m.team; this.lobby(); }
    if (m.t === 'name') { p.name = clean(m.name) || p.name; this.lobby(); }
    if (m.t === 'begin' && p.id === this.host && !this.game) this.begin();
    if (m.t === 'possess' && this.game && p.slot >= 0) {
      const slot = this.game.possess(p.slot, !!m.hive);
      if (slot >= 0) { Object.assign(p, { slot, queue: [] }); this.#names(); }
    }
  }
  #input(p, rows) {
    if (!Array.isArray(rows) || this.ticks < this.descent && p.team === 'miner') return;
    for (const r of rows.slice(0, 12)) {
      if (!Array.isArray(r) || r.length !== 6 || !r.every(Number.isFinite) || r[0] <= p.last) continue;
      p.last = r[0];
      p.queue.push({ seq: r[0], buttons: r[1], mx: r[2], mz: r[3], yaw: r[4], pitch: r[5] });
    }
    if (p.queue.length > 60) p.queue.splice(0, p.queue.length - 60);
  }

  begin() {
    const count = (team) => this.players.filter((p) => p.team === team).length;
    const miners = Math.min(8, Math.max(4, count('miner')));
    const mimics = Math.min(4, Math.max(Math.round(miners * 0.7), count('mimic')));
    // The furniture and the finds come from a secret that stays here. Hardly any rock refuses them.
    do this.game = this.rooms.core.privateGame(randomInt(2 ** 32), miners, mimics, randomFillSync(new Uint32Array(4))); while (!this.game);
    this.plan = this.game.plan();
    this.ticks = 0;
    this.descent = Math.max(0, Math.round(this.rooms.ride / TICK));
    this.game.descend(this.descent);
    this.due = performance.now();
    for (const p of this.players) p.slot = -1;
    for (const p of this.players) this.#seat(p, true);
    this.#names();
    this.rooms.log(`${this.code}: match ${this.game.seed}, ${miners} miners and ${mimics} mimics`);
    this.timer = setInterval(() => {
      // Timers are coarse, so run however many steps are owed; after a stall, let the time go.
      const now = performance.now();
      if (now - this.due > 250) this.due = now;
      while (now >= this.due && this.game) { this.due += TICK * 1000; this.#tick(); }
    }, 4);
  }
  #seat(p, quiet = false) {
    let slot = this.game.join(p.team === 'mimic' ? 1 : 0);
    if (slot < 0) { p.team = p.team === 'mimic' ? 'miner' : 'mimic'; slot = this.game.join(p.team === 'mimic' ? 1 : 0); }
    if (slot < 0) return;
    // Whoever comes late did not hear what happened before.
    Object.assign(p, { slot, queue: [], last: 0, seen: this.ticks ? this.game.events() : 0, told: -1 });
    const { seed, miners, mimics, awake } = this.game;
    const wait = Math.max(0, this.descent - this.ticks) * TICK;
    say(p, { t: 'start', seed, miners, mimics, awake, plan: this.plan, slot, team: p.team, names: this.#named(), wait });
    // Show late arrivals where the cage is before the next regular update.
    if (wait > 0) this.#show(p);
    if (!quiet) this.#names();
  }
  #named() { return Object.fromEntries(this.players.filter((p) => p.slot >= 0).map((p) => [p.slot, p.name])); }
  #names() { const names = this.#named(); for (const p of this.players) say(p, { t: 'names', names }); }

  #tick() {
    for (const p of this.players) {
      if (p.slot < 0) continue;
      let next = p.queue.shift();
      // Catching up must not lose a tap, so skipped buttons are carried into the input that is used.
      while (next && p.queue.length > QUEUE) { const skipped = next; next = p.queue.shift(); next.buttons |= skipped.buttons; }
      if (next) this.game.input(p.slot, next);
    }
    this.game.step();
    // The core has no story to tell until the match is finished.
    this.story ??= this.game.report();
    if (++this.ticks % SNAPSHOT_EVERY) return;
    const ending = this.story && !this.ending;
    for (const p of this.players) {
      if (p.slot < 0 || p.socket.readyState !== 1) continue;
      // A connection that has fallen behind misses ordinary snapshots, but never the one with the outcome.
      if (!ending && p.socket.bufferedAmount > 256 * 1024) continue;
      this.#show(p);
      // A client keeps what it was told, so a new body has to be told everything.
      const news = (this.ticks + 2 * p.slot) % HARM_EVERY === 0 && this.game.harm(p.slot, p.told !== p.slot);
      if (news) { p.socket.send(news); p.told = p.slot; }
    }
    if (!ending) return;
    // The match is finished, so there is nobody left to give away.
    for (const p of this.players) if (p.slot >= 0 && p.socket.readyState === 1) p.socket.send(this.story);
    this.ending = setTimeout(() => { this.stop(); this.lobby(); }, this.rooms.linger * 1000);
  }
  /** Send a player their view. */
  #show(p) {
    const f = this.game.snapshot(p.slot, p.seen);
    p.seen = this.game.events();
    p.socket.send(f);
  }
  stop() {
    clearInterval(this.timer);
    clearTimeout(this.ending);
    this.game?.free();
    Object.assign(this, { game: null, story: null, timer: null, ending: null });
    for (const p of this.players) p.slot = -1;
  }
}
