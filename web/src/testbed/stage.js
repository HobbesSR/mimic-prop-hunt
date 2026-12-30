// A mine that is never played. Scenes put people, flares and props in it, and the core says what the
// rules make of them, so the light and what a hunter feels are the game's own.
import { KINDS, KIT, LIFT, SIZE, STATION, TICK, decode } from '../core.js';
import { cameraRoom, wallDistance } from '../gfx/surfaces.js';
import { Harm } from '../harm.js';
import { SECTORS, sectorAt } from '../regions.js';
import { clamp, ease, wrap } from '../session.js';

const CREW = 8, HIVE = 4;
/** Handles for props a scene brings, past any the mine or a hunter could have. */
const EXTRA = 1100;
const TALL = { miner: 1.8, flare: 0.3 };

/** The lowest the roof comes over each half-metre tile, from the mine's own mesh: ten floats a corner, the seventh 2 for a ceiling. */
function roofs({ mesh, doors }) {
  const low = new Float32Array(SIZE.tx * SIZE.tz).fill(Infinity);
  for (let i = 0; i < mesh.length; i += 10) {
    if (mesh[i + 6] < 1.9) continue;
    const at = Math.floor(mesh[i + 2] * 2) * SIZE.tx + Math.floor(mesh[i] * 2);
    low[at] = Math.min(low[at], mesh[i + 1]);
  }
  // The beam over a doorway, and its sign.
  for (const d of doors) for (let a = -d.half; a <= d.half; a += 0.25) for (let b = -0.5; b <= 0.5; b += 0.25) {
    const [x, z] = d.alongX ? [d.x + b, d.z + a] : [d.x + a, d.z + b];
    low[Math.floor(z * 2) * SIZE.tx + Math.floor(x * 2)] = 2.4;
  }
  return low;
}

export class Stage {
  constructor(core, seed) {
    this.seed = seed;
    this.game = core.newGame(seed, CREW, HIVE);
    this.scenery = this.game.scenery();
    // A shift starts with every machine broken. A scene breaks what it needs to.
    this.scenery.stations.forEach((s, i) => { if (s.what === STATION.machine) this.game.works(i, false); });
    this.roofs = roofs(this.scenery);
    this.clear();
  }

  clear() {
    this.power = [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.4, 0.4];
    this.grid = 1;
    // Whatever the last scene broke is whole again.
    for (const station of (this.wrecks ??= new Map()).keys()) this.game.works(station, false);
    this.wrecks.clear();
    // And every region has its cell.
    for (let region = 1; region < SECTORS.length; region++) this.game.cell(this.cradle(region).handle, true);
    this.fog(0);
    this.game.heap(0, 0, 0);
    this.game.leaveTool(0, 0, KIT.none);
    /** The first is whoever is looking. */
    this.things = [];
    this.events = [];
    this.harm = new Harm();
    this.seen = this.since = this.time = 0;
    /** Seconds to the next sonar pulse, and between pulses by the rules. */
    this.wait = 1;
    this.rule = null;
  }
  get me() { return this.things[0]; }

  // ---- For setting a scene ----

  miner(at, more) { return { what: 'miner', name: 'Miner', yaw: 0, lamp: true, ...at, ...more }; }
  mimic(at, more) { return { what: 'mimic', name: 'Mimic', yaw: 0, set: 0, kind: 0, tint: 0, ...at, ...more }; }
  flare(at, more) { return { what: 'flare', name: 'Flare', yaw: 0, left: 20, ...at, ...more }; }
  prop(at, more) { const p = { what: 'prop', yaw: 0, kind: 0, tint: 0, used: false, ...at, ...more }; return { name: KINDS[p.kind].name, ...p }; }

  /** The index of a region's fixture, and where to stand to use it. */
  fixture(what, sector) {
    const station = this.scenery.stations.findIndex((s) => s.what === what && s.sector === sector), { x, z, yaw } = this.scenery.stations[station];
    return { station, x, z, yaw, front: (far, side = 0) => ({ x: x + Math.sin(yaw + side) * far, z: z + Math.cos(yaw + side) * far }) };
  }
  /** The cradle that lights a region. */
  cradle(region) {
    const { props } = this.scenery;
    const handle = props.findIndex((p) => KINDS[p.kind].name === 'cell cradle' && p.z > LIFT.z && sectorAt(this.scenery, p.x, p.z) === region);
    return { ...props[handle], handle };
  }
  /** Break a fixture or put it right. `leak` hangs a cloud from a pipe, from 0 to 1. */
  wreck(station, broken, leak = 0) {
    const state = broken ? 1 + leak : 0;
    if ((this.wrecks.get(station) ?? 0) === state) return;
    this.wrecks.set(station, state);
    this.game.works(station, broken, leak);
  }
  /** Spore gas from one root, from 0 to 1. */
  fog(level, at = this.root) {
    if (this.root === at && this.foggy === level) return;
    [this.root, this.foggy] = [at, level];
    this.game.root(at?.x ?? 0, at?.z ?? 0, at ? level : 0);
  }

  /** The light a hunter here would feel from the lamps, 0 to 1. */
  glare(x, z) { return this.game.glare(x, z); }
  /** Metres to the nearest rock, prop, machine or rack. */
  room(x, z) {
    const { props, stations, sdf } = this.scenery, gap = (o, r) => Math.hypot(o.x - x, o.z - z) - r;
    const rock = props.reduce((d, p) => Math.min(d, gap(p, Math.max(KINDS[p.kind].hx, KINDS[p.kind].hz))), wallDistance(sdf, x, z));
    return stations.filter((s) => s.what !== STATION.receptacle).reduce((d, s) => Math.min(d, gap(s, 0.5)), rock);
  }
  /** Metres to the nearest rock alone, and the region something stands in. */
  wall(x, z) { return wallDistance(this.scenery.sdf, x, z); }
  regionOf({ x, z }) { return sectorAt(this.scenery, x, z); }
  roof(x, z) { return this.roofs[Math.floor(z * 2) * SIZE.tx + Math.floor(x * 2)] ?? Infinity; }
  /** How many props stand within `r`. */
  crowd(x, z, r) { return this.scenery.props.filter((p) => Math.hypot(p.x - x, p.z - z) < r).length; }
  /** The clear place in a region with the best score. */
  find(region, score, room = 0.6) {
    let best = null;
    for (let z = 1; z < 80; z += 0.5) for (let x = 1; x < 96; x += 0.5) {
      if (wallDistance(this.scenery.sdf, x, z) < room || sectorAt(this.scenery, x, z) !== region || this.room(x, z) < room) continue;
      const s = score({ x, z });
      if (!best || s > best.s) best = { s, x, z };
    }
    return { x: best.x, z: best.z };
  }
  /** The way to the furthest wall, as the angle of (sin, cos). Look along it with half a turn more. */
  longest({ x, z }, far = 24) {
    let best = { d: -1 };
    for (let i = 0; i < 48; i++) {
      const t = i * Math.PI / 24, d = far * this.game.reach(x, z, x + Math.sin(t) * far, z + Math.cos(t) * far);
      if (d > best.d) best = { d, t };
    }
    return best.t;
  }
  /** A clear place in sight of `from`, about `far` away and as near to the angle `t` as there is. */
  beside(from, far, t, room = 0.5) {
    for (let k = 0; k < 6; k++) for (let i = 0; i < 24; i++) {
      const a = t + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.13, d = far * (1 - k * 0.14);
      const at = { x: from.x + Math.sin(a) * d, z: from.z + Math.cos(a) * d };
      if (this.room(at.x, at.z) > room && this.game.reach(from.x, from.z, at.x, at.z) >= 1) return at;
    }
    return { x: from.x, z: from.z };
  }
  /** The yaw that faces `to`. */
  facing(from, to) { return Math.atan2(from.x - to.x, from.z - to.z); }

  // ---- Moving things ----

  tall(t) { return TALL[t.what] ?? (t.native ? 1 : KINDS[t.kind].h); }
  #solids(but) {
    const set = this.things.filter((t) => t !== but && (t.what === 'prop' || t.what === 'mimic' && t.set >= 1));
    this.game.walls(false, set);
  }
  /** Walk there, sliding along whatever is in the way. */
  walk(t, x, z) {
    const { game } = this, [dx, dz] = [x - t.x, z - t.z], far = Math.hypot(dx, dz);
    if (far < 1e-4) return;
    this.#solids(t);
    const n = Math.ceil(far / 0.2), pace = far / n / TICK, yaw = Math.atan2(-dx, -dz);
    let at = { x: t.x, z: t.z };
    for (let i = 0; i < n; i++) at = game.walk({ ...at, vx: dx / n / TICK, vz: dz / n / TICK }, { mx: 0, mz: 1, yaw }, pace, t.what !== 'miner');
    Object.assign(t, { x: at.x, z: at.z });
  }
  /** Set down as near there as it fits. */
  place(t, x, z) {
    this.#solids(t);
    let at = { x, z };
    for (let i = 0; i < 4; i++) at = this.game.walk({ x: at.x, z: at.z, vx: 0, vz: 0 }, { mx: 0, mz: 0, yaw: 0 }, 0, t.what !== 'miner');
    if (wallDistance(this.scenery.sdf, at.x, at.z) > 0.1) Object.assign(t, { x: at.x, z: at.z });
  }

  // ---- A frame ----

  /** Pose the core. The first thing on each side takes that side's first slot. */
  pose(dt = 0) {
    let [crew, hive] = [0, CREW];
    for (const t of this.things) {
      if (t.what === 'miner') t.slot = crew++;
      if (t.what === 'mimic') t.slot = hive++;
      // Legs go by how fast it was moved.
      const k = ease(12, dt), v = (now, was, old) => (dt ? (old ?? 0) + (clamp((now - was) / dt, -8, 8) - (old ?? 0)) * k : 0);
      [t.vx, t.vz] = [v(t.x, t.px ?? t.x, t.vx), v(t.z, t.pz ?? t.z, t.vz)];
      if (Math.hypot(t.vx, t.vz) < 0.05) t.vx = t.vz = 0;
      [t.px, t.pz] = [t.x, t.z];
    }
    const actors = this.things.filter((t) => t.slot !== undefined).map((t) => ({ ...t, mimic: t.what === 'mimic' }));
    this.game.pose({ power: this.power, grid: this.grid, flares: this.things.filter((t) => t.what === 'flare'), actors, tick: Math.floor(this.time / TICK) });
    for (const t of this.things) if (t.what === 'miner') this.game.gear(t.slot, t.kit ?? KIT.none, t);
  }

  /** A sonar pulse from whoever is looking. Returns the wait that the rules ask for. */
  pulse() { return this.rule = this.game.sonar(this.me.slot); }

  /** What a session's `frame()` would give the renderer. `told` is whether the hive gets its light map. */
  view(dt, { told = true } = {}) {
    const { game, me } = this;
    this.time += dt;
    const snap = decode(game.snapshot(me.slot, this.seen));
    this.seen = snap.eventSeq;
    this.things.forEach((t, i) => {
      if (t.what === 'prop') snap.disguised.push({ handle: EXTRA + i, kind: t.kind, tint: t.tint, used: t.used, x: t.x, z: t.z, yaw: t.yaw, tag: 0 });
    });
    this.since += dt;
    if (me.what === 'mimic' && (this.since > 0.05 || !this.harm.at)) {
      const news = game.harm(me.slot, !this.harm.at);
      if (news) this.harm.hear(news);
      this.since = 0;
    }
    const events = [...snap.events, ...this.events];
    this.events = [];
    return { snap, actors: new Map(snap.actors.map((a) => [a.slot, a])), events, harm: told && me.what === 'mimic' ? this.harm : null };
  }

  free() { this.game.free(); }
}

/** The hands and saved views use the same limits. Yaw can go round as often as we like. */
export const EYE_PITCH = [-1.45, 1.45];
export const ORBIT_LIMITS = {
  x: [0, SIZE.width], z: [0, SIZE.depth], y: [0.1, 3.5], pitch: [-1.5, 0.35], dist: [0.9, 18],
};

/** Where we look from: the eyes of whoever is looking, or a camera that goes round a point. */
export class Eye {
  constructor(stage, { view, orbit, yaw = stage.me.yaw, pitch = 0 }) {
    const { x, z } = stage.me;
    Object.assign(this, { stage, view, yaw, pitch, owed: { x: 0, z: 0 } });
    this.orbit = { x, z, y: 0.9, yaw: 0, pitch: -0.4, dist: 5, ...orbit };
    this.shown = { ...this.orbit };
  }

  turn(dx, dy) {
    if (this.view === 'eyes') {
      this.yaw = wrap(this.yaw - dx * 0.0032);
      this.pitch = clamp(this.pitch - dy * 0.0032, ...EYE_PITCH);
    } else {
      // The scene follows the pointer round, so the camera goes the other way.
      this.orbit.yaw -= dx * 0.0055;
      this.orbit.pitch = clamp(this.orbit.pitch - dy * 0.0045, ...ORBIT_LIMITS.pitch);
    }
  }
  move(dx, dy) {
    const eyes = this.view === 'eyes', yaw = eyes ? this.yaw : this.orbit.yaw, k = eyes ? 0.013 : 0.0016 * this.orbit.dist;
    // Pushing up walks forward. Round a point, the floor follows the pointer instead.
    const [ahead, right] = eyes ? [-dy * k, dx * k] : [dy * k, -dx * k];
    this.#go(-Math.sin(yaw) * ahead + Math.cos(yaw) * right, -Math.cos(yaw) * ahead - Math.sin(yaw) * right);
  }
  #go(x, z) {
    if (this.view === 'eyes') { this.owed.x += x; this.owed.z += z; return; }
    const { sdf } = this.stage.scenery, o = this.orbit, clear = (x, z) => wallDistance(sdf, x, z) > 0.3;
    if (clear(o.x + x, o.z)) o.x += x;
    if (clear(o.x, o.z + z)) o.z += z;
  }
  /** Go on for one frame the way the keys ask: ahead, right and up. */
  stroll([ahead, right, up], dt) {
    if (!ahead && !right && !up) return;
    const eyes = this.view === 'eyes', yaw = eyes ? this.yaw : this.orbit.yaw, k = (eyes ? 4.2 : 1.5 + 0.6 * this.orbit.dist) * dt / (Math.hypot(ahead, right) || 1);
    this.#go((-Math.sin(yaw) * ahead + Math.cos(yaw) * right) * k, (-Math.cos(yaw) * ahead - Math.sin(yaw) * right) * k);
    if (!eyes) this.orbit.y = clamp(this.orbit.y + up * 1.6 * dt, ...ORBIT_LIMITS.y);
  }
  zoom(amount) {
    if (this.view === 'eyes') this.move(0, amount * 0.4);
    else this.orbit.dist = clamp(this.orbit.dist * Math.exp(amount * 0.0016), ...ORBIT_LIMITS.dist);
  }

  /** The renderer's `look`. */
  look(dt, { torch = false } = {}) {
    const { stage, owed } = this, { me } = stage;
    if (this.view === 'eyes') {
      // Never faster than a sprint, so that the legs and the ground read as they do in play.
      const far = Math.hypot(owed.x, owed.z), part = far > 1e-3 ? Math.min(ease(14, dt), 6.5 * dt / far) : 0;
      stage.walk(me, me.x + owed.x * part, me.z + owed.z * part);
      owed.x *= 1 - part;
      owed.z *= 1 - part;
      // A folded hunter looks round without turning the prop.
      if (!me.set) me.yaw = this.yaw;
      me.pitch = this.pitch;
      return { yaw: this.yaw, pitch: this.pitch };
    }
    const s = this.shown, k = ease(20, dt);
    for (const key of Object.keys(s)) s[key] += (this.orbit[key] - s[key]) * k;
    const { scenery } = stage, flat = Math.max(0.05, s.dist * Math.cos(s.pitch)), [dx, dz] = [Math.sin(s.yaw), Math.cos(s.yaw)];
    const part = cameraRoom(scenery.sdf, s.x, s.z, dx, dz, flat) / flat;
    const x = s.x + dx * flat * part, z = s.z + dz * flat * part;
    // Under the lowest roof on the way out, or a doorway would come between us and what we look at.
    let roof = 8;
    for (let i = 0; i <= 24; i++) roof = Math.min(roof, stage.roof(s.x + (x - s.x) * i / 24, s.z + (z - s.z) * i / 24));
    const y = clamp(s.y - Math.sin(s.pitch) * s.dist * part, 0.15, roof - 0.2);
    return { free: { x, y, z, yaw: s.yaw, pitch: Math.atan2(s.y - y, Math.max(flat * part, 0.01)), fov: 62, lamp: torch, sight: me.what === 'mimic' } };
  }
}
