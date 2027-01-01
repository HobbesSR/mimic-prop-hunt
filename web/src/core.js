// The one loader for the Rust core, used by the browser and by the Node server, and the decoder
// for the snapshots it writes (core/src/snapshot.rs).

export const VERSION = 51;
export const TICK = 1 / 60;
/** The hive can settle while the crew rides down. */
export const DESCENT_STEPS = 432;
export const RIDE = DESCENT_STEPS * TICK;
export const DISGUISED = 1000;
/** The most props of one kind that can be drawn in a match on a server, hunters among them. */
export const ALIKE = 96;
export const SIZE = { width: 96, depth: 80, gx: 384, gz: 320, tx: 192, ty: 8, tz: 160, layer: 0.85, peak: 1.6 };
export const LIFT = { x: 48, z: 8.5, half: 2.3 };
/** How far the ore cart rolls to get aboard: `CART_RIDES` less `CART_WAITS` in core/src/map.rs. */
export const CART_ROLL = -4.65;

/** Rule bits stored in a room’s start message and in films. See Awake in core/src/dormant.rs. */
export const AWAKE = { toolWear: 1, lightBoard: 2, flares: 4, spareCans: 8, fullWall: 32, salvage: 64, shutLids: 128, wallPin: 256 };
/** The bits for a list such as "flares,light-board", or "all". */
export function waking(list) {
  const names = (list ?? '').split(',');
  if (names.includes('all')) return Object.values(AWAKE).reduce((sum, flag) => sum | flag, 0);
  return names.reduce((sum, name) => sum | (AWAKE[name.replace(/-(.)/g, (_, c) => c.toUpperCase())] ?? 0), 0);
}
/** Input bits: `btn` in core/src/sim.rs. */
export const BTN = { sprint: 1, crouch: 2, use: 4, fire: 8, alt: 16, flare: 32, lamp: 64, drop: 128, set: 256, rally: 512, hand: 1024, draw: 2048, sweep: 4096, cycle: 8192 };
export const WHEEL_PAUSE = 0.16;
/** Events: `What` in core/src/sim.rs, in order. */
export const WHAT = ['footstep', 'skitter', 'setDown', 'getUp', 'sonar', 'scanStart', 'scanClear', 'scanMimic', 'spray', 'repelled',
  'snare', 'grapple', 'eaten', 'freed', 'rummage', 'loot', 'pick', 'ore', 'coreTaken', 'coreFed', 'oreBanked', 'blackout', 'relight',
  'act', 'liftCalled', 'liftHere', 'liftGone', 'flareThrown', 'twitch', 'phantom', 'heartbeat', 'resupplied', 'sabotage', 'over',
  'morph', 'rally', 'hatched', 'coreDropped', 'bluffed', 'ratchet', 'seared', 'recovered', 'misted', 'draw', 'ready', 'mirage', 'made',
  'salvaged', 'repaired', 'rebuilt', 'equipped', 'rupture', 'sealed', 'planted', 'sporeHit', 'kitLost', 'gridLost', 'bloom', 'kitMade', 'kitTaken', 'kitDropped', 'collared', 'tookHold', 'strike', 'oreTaken', 'oreDropped', 'shorted', 'cutOff', 'provisioned', 'kitReturned', 'tagAnswered', 'toolDropped', 'tagMatched',
  'shoved', 'wallHit', 'wallPin', 'dazzled', 'firstSight'];
export const JOB = { none: 0, search: 1, mine: 2, resupply: 3, scan: 4, deposit: 6, callLift: 7, spray: 8, draw: 9, sabotage: 10, morph: 11, seat: 12, shed: 14, spring: 15,
  equip: 16, repair: 17, rebuild: 18, seal: 19, assemble: 20, kit: 21, fit: 22, pull: 23, uproot: 24 };
export const changingShape = (job) => job === JOB.morph || job === JOB.shed;
export const TOOL = { hands: 0, spray: 1, pick: 2, scanner: 3 };
export const FOCUS = { none: 0, prop: 1, vein: 2, station: 3, core: 4, kit: 5, heap: 6, root: 7, tool: 8 };
export const STATION = { lift: 0, resupply: 1, machine: 2, wrench: 3, harness: 4, drill: 5, bench: 6, valve: 7, crimper: 8, kitBench: 9, strings: 10, cart: 11, receptacle: 12 };
/** What a cloud is: the crew's spray from a burst pipe, or caustic gas from a root. */
export const GAS = { pipe: 0, spore: 1 };
export const KIT = { none: 0, wrench: 1, harness: 2, drill: 3, crimper: 4 };
/** What a miner found under a lid: `Loot` in core/src/map.rs. */
export const LOOT = { empty: 0, core: 1, collar: 2, wrench: 3, harness: 4, drill: 5, crimper: 6, can: 7, boost: 8 };
export const GRIP = { open: 0, snare: 1, grapple: 2, digest: 3 };
export const HELD = { no: 0, snared: 1, grappled: 2 };
/** Numbers from core/src/tuning.rs that the HUD has to speak of: a full armful, light that sears, hooks for repair kits, lumps loose enough for a pick. */
export const ORE_CAP = 4, SEAR = 0.6, KIT_RACK = 3, CRADLES_LEAST = 2, LOOSE = 2, REFIT_WEAR = 0.2, PULL_ARC = 0.55;
/** Close work in core/src/tuning.rs. Swipe distance in pixels, times in seconds, angles as cosines. */
export const WORK_NUDGE = 2, WORK_SWIPE = 12, WORK_PAUSE = 0.09, WORK_EARLY = 0.14, WORK_AIM = 0.5, WORK_TURN = 0.87;
export const DIAL_SPEED = 2.8, PICK_SPEED = 2.25, PICK_RADIUS = 0.12;
/** The light channel of the red lamps. Nothing dims them. */
export const EMERGENCY = 6;
/** Numbers from core/src/work.rs: pulls to a lock, blows to a lump, and quarter turns to shut a valve. */
export const PULLS = 7, BLOWS = 4, QUARTERS = 6;
/** Lumps somebody can get out of a seam that has this many left: `Vein::yields` in core/src/map.rs. */
export const yields = (left, drill) => (drill ? left : Math.max(0, left - ORE_CAP + LOOSE));
export const LIFT_STATE = { waiting: 0, called: 1, open: 2, gone: 3 };
/** How a hiding spell finished, or how a hunter came at its victim: `End` in core/src/chronicle.rs. */
export const END = { waiting: 0, left: 1, sprang: 2, opened: 3, stripped: 4 };
export const OUTCOME = { playing: 0, escaped: 1, eaten: 2, dark: 3, abandoned: 4 };

export const STRAINS = ['Veil', 'Spindle', 'Bell'];

/**
 * Prop kinds in the order of KINDS in core/src/map.rs, with their half extents and heights. `name` finds the
 * model, and `says` is what players read where that differs: the ore cart is the one that the lift takes up.
 */
export const KINDS = [
  { name: 'crate', hx: 0.5, hz: 0.5, h: 0.95, opens: true },
  { name: 'barrel', hx: 0.34, hz: 0.34, h: 1.05 },
  { name: 'locker', hx: 0.42, hz: 0.32, h: 1.95, opens: true },
  { name: 'toolbox', hx: 0.55, hz: 0.32, h: 0.75, opens: true },
  { name: 'ore cart', says: 'mine cart', hx: 0.75, hz: 0.5, h: 1.05, opens: true },
  { name: 'gas cylinders', hx: 0.42, hz: 0.3, h: 1.4 },
  { name: 'generator', hx: 0.7, hz: 0.45, h: 1.1 },
  { name: 'chair', hx: 0.32, hz: 0.32, h: 1.02 },
  { name: 'vending machine', hx: 0.5, hz: 0.42, h: 2.0 },
  { name: 'boulder', hx: 0.58, hz: 0.5, h: 0.8 },
  { name: 'crate stack', hx: 0.55, hz: 0.52, h: 1.6 },
  { name: 'cell cradle', hx: 0.34, hz: 0.34, h: 1.15, opens: true },
  { name: 'desk', hx: 0.8, hz: 0.42, h: 0.92, opens: true },
  { name: 'cable drum', hx: 0.52, hz: 0.4, h: 1.04 },
].map((kind) => ({ says: kind.name, ...kind }));

export async function loadCore(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const wasm = instance.exports;
  if (wasm.version() !== VERSION) throw new Error(`The core is version ${wasm.version()} and this client speaks ${VERSION}. Rebuild with npm run build.`);
  const known = (ptr, ...of) => (ptr ? new Game(wasm, ptr, ...of) : null);
  return {
    newGame: (seed, miners, mimics, awake = 0) => known(wasm.game_new(seed >>> 0, miners, mimics, awake), seed, miners, mimics),
    /** Restore a saved shift with its original fixtures and rule bits. */
    recordedGame: (seed, miners, mimics, awake) => known(wasm.game_recorded(seed >>> 0, miners, mimics, awake), seed, miners, mimics),
    /** A match for a server. `secret` is four random words that no client may be told. `null` if this seed will not do. */
    privateGame: (seed, miners, mimics, secret, awake = 0) => known(wasm.game_private(seed >>> 0, miners, mimics, awake, ...secret), seed, miners, mimics),
    /** What a client of that server draws and predicts with: its `plan()`, and the rock from the seed. */
    outline: ({ seed, miners, mimics, awake = 0, plan }) => {
      const at = wasm.plan_new(plan.length);
      new Float32Array(wasm.memory.buffer, at, plan.length).set(plan);
      const game = known(wasm.game_outline(seed >>> 0, miners, mimics, awake, at, plan.length), seed, miners, mimics);
      if (!game) throw new Error('The server is playing in a mine this page cannot build. Refresh to get the same version.');
      return Object.assign(game, { outline: true });
    },
  };
}

/** One match in WASM memory. The browser's copy in multiplayer only supplies the map and prediction. */
export class Game {
  constructor(wasm, ptr, seed, miners, mimics) {
    Object.assign(this, { wasm, ptr, seed, miners, mimics });
    // Rules for this particular shift, in bits of AWAKE.
    this.awake = wasm.game_awake(this.ptr);
  }
  free() {
    if (this.ptr) this.wasm.game_free(this.ptr);
    this.ptr = 0;
  }
  descend(steps) {
    this.descent = steps;
    this.wasm.game_descend(this.ptr, steps);
  }
  step() { this.wasm.game_step(this.ptr); }
  join(team) { return this.wasm.game_join(this.ptr, team); }
  leave(slot) { this.wasm.game_leave(this.ptr, slot); }
  possess(slot, hive) { return this.wasm.game_possess(this.ptr, slot, hive ? 1 : 0); }
  input(slot, i) { this.wasm.game_input(this.ptr, slot, i.seq >>> 0, i.buttons >>> 0, i.mx, i.mz, i.yaw, i.pitch); }

  // WASM memory can move whenever it grows, so results are always copied out of a fresh view.
  #out(length) { return new Float32Array(this.wasm.memory.buffer, this.wasm.game_out(this.ptr), length).slice(); }
  snapshot(slot, after = 0) { return this.#out(this.wasm.game_snapshot(this.ptr, slot, after)); }
  /** The newest event, for the next `after`. A private match does not number them truly in a snapshot. */
  events() { return this.wasm.game_events(this.ptr); }
  /** What clients of a private match may know of it besides its seed. */
  plan() { return Array.from(this.table(11)); }
  /** The story of a finished match, for `readReport`. `null` while anyone is still playing. */
  report() {
    const length = this.wasm.game_report(this.ptr);
    return length ? this.#out(length) : null;
  }
  table(which) { return this.#out(this.wasm.game_table(this.ptr, which)); }
  air(x, z) { return this.#out(this.wasm.game_air(this.ptr, x, z)); }
  volume(which) {
    const { tx, ty, tz } = SIZE;
    return new Uint8Array(this.wasm.memory.buffer, this.wasm.game_volume(this.ptr, which), tx * ty * tz * 4).slice();
  }
  reach(ax, az, bx, bz) { return this.wasm.game_reach(this.ptr, ax, az, bx, bz); }
  /** What has changed of the light round a hunter since this was last called for it, for `Harm`. `null` for anyone else. */
  harm(slot, whole = false) {
    const length = this.wasm.game_harm(this.ptr, slot, whole ? 1 : 0);
    return length ? new Uint8Array(this.wasm.memory.buffer, this.wasm.game_news(this.ptr), length).slice() : null;
  }
  /** What a hunter standing here would feel, from 0 to 1. Only whoever runs the match can say. */
  glare(x, z) { return this.wasm.game_glare(this.ptr, x, z); }

  /**
   * Place the cast and lights for the test bed or a local practice scene.
   * `sonar` pulses for that slot and returns the wait that the rules ask for.
   */
  pose({ power, grid = 1, flares = [], actors = [], tick = 0 }) {
    const { wasm, ptr } = this;
    wasm.testbed_clear(ptr, tick);
    power.forEach((p, i) => wasm.testbed_power(ptr, i, p));
    wasm.testbed_grid(ptr, grid);
    for (const f of flares) wasm.testbed_flare(ptr, f.x, f.z, f.left);
    // Hunters last: each feels the light that is there already.
    for (const a of actors.toSorted((p, q) => p.mimic - q.mimic)) {
      const look = (a.kind ?? 0) | (a.tint ?? 0) << 8 | !!a.used << 16 | !!a.native << 17 | !!a.lamp << 18 | !!a.crouch << 19 | Math.round(a.fuel ?? 100) << 20;
      wasm.testbed_put(ptr, a.slot, a.x, a.z, a.vx ?? 0, a.vz ?? 0, a.yaw, a.pitch ?? 0, a.set ?? 0, look);
    }
  }
  sonar(slot) { return this.wasm.testbed_sonar(this.ptr, slot); }
  lastCell(slot) { this.wasm.testbed_last_cell(this.ptr, slot); }
  /** Say whether there is a cell in the cradle with this handle. The lift's own are `scenery().sockets`. */
  cell(handle, full) { this.wasm.testbed_cell(this.ptr, handle, full ? 1 : 0); }
  /** Say how many lumps are in the lift's cart. */
  load(lumps) { this.wasm.testbed_ore(this.ptr, lumps); }
  /** Give a miner a tool, whole or broken, and a load. */
  gear(slot, kit, { core = false, cells = +core, parts = false, ore = 0, broken = false } = {}) {
    this.wasm.testbed_gear(this.ptr, slot, kit, cells | parts << 2 | broken << 3 | ore << 4);
  }
  /** Leave one heap of richium on the floor, and no other. */
  heap(x, z, lumps) { this.wasm.testbed_heap(this.ptr, x, z, lumps); }
  /** Leave one more tool on the floor, or none at all. */
  leaveTool(x, z, kit) { this.wasm.testbed_tool(this.ptr, x, z, kit); }
  /** Empty a miner's can. */
  spend(slot) { this.wasm.testbed_spend(this.ptr, slot); }
  /** Break the fixture at this index in the list of stations. A pipe starts to leak. */
  break(station) { this.wasm.testbed_break(this.ptr, station); }
  /** Say outright whether a fixture is whole. `leak` is how thick a burst pipe's cloud hangs, from 0 to 1. */
  works(station, broken, leak = 0) { this.wasm.testbed_works(this.ptr, station, broken ? 1 : 0, leak); }
  /** One full-grown root and its gas, or none. */
  root(x, z, level) { this.wasm.testbed_root(this.ptr, x, z, level); }
  collar(sector) { this.wasm.testbed_collar(this.ptr, sector); }

  /** Tell a predicting copy what the server says is solid. */
  walls(gateOpen, disguised, players = [], descending = false) {
    this.wasm.walls_reset(this.ptr, gateOpen ? 1 : 0, descending ? 1 : 0);
    for (const p of disguised) this.wasm.walls_add(this.ptr, p.kind, p.x, p.z, p.yaw);
    for (const a of players) this.wasm.walls_player(this.ptr, a.x, a.z);
  }
  hunterStride(me, input, ahead, sprayFall) {
    return this.wasm.hunter_stride(me.walk, me.repelled, me.tag, input.buttons, ahead, sprayFall);
  }
  walk(s, input, speed, mimic, effects, ahead = 1, sprayFall = 0) {
    this.wasm.walk(this.ptr, s.x, s.z, s.vx, s.vz, input.mx, input.mz, input.yaw, speed, mimic ? 1 : 0,
      effects?.repelled ?? 0, effects?.stagger ?? 0, ahead, sprayFall);
    const [x, z, vx, vz] = this.#out(4);
    return { x, z, vx, vz };
  }

  /** The parts of the match that never change. */
  scenery() {
    const rows = (which, keys) => {
      const flat = this.table(which);
      return Array.from({ length: flat.length / keys.length }, (_, i) => Object.fromEntries(keys.map((k, j) => [k, flat[i * keys.length + j]])));
    };
    const props = rows(2, ['kind', 'tint', 'x', 'z', 'yaw']);
    return {
      awake: this.awake,
      /** Whether these props are only the cradles, and every other one comes in the snapshots as it is seen. */
      outline: !!this.outline,
      mesh: this.table(0),
      sdf: this.table(1),
      props,
      /** The lift's own cradles, on the wall behind it: `Map::sockets`. */
      sockets: props.flatMap((p, handle) => (KINDS[p.kind].name === 'cell cradle' && p.z < LIFT.z ? [{ handle, x: p.x, z: p.z }] : [])),

      stations: rows(3, ['what', 'x', 'z', 'yaw', 'sector']),
      veins: rows(4, ['x', 'z', 'yaw']),
      lamps: rows(5, ['x', 'y', 'z', 'sector', 'ceiling', 'power', 'dx', 'dz']),
      doors: rows(6, ['x', 'z', 'half', 'alongX']),
      sectors: this.table(7),
      banks: rows(8, ['which', 'x', 'z']),
      mouths: rows(9, ['x', 'z']),
      fittings: rows(10, ['kind', 'x', 'z', 'yaw']),
      light: [this.volume(0), this.volume(1), this.volume(2)],
    };
  }
}

const HEAD = 94;
const SELF = 61;
const ACTOR = 30;

/** What caught a miner, or `null`. The report carries one for each of the dead. */
const readFate = (f) => (f[0] < 0 ? null : {
  by: f[0], kind: f[1], used: f[2] === 1, native: f[3] === 1, how: f[4], waited: f[5], passes: f[6], yours: f[7], lied: f[8] === 1,
});

// The film can keep packed snapshots and inspect their timing without decoding every actor.
export const snapshotTime = f => f[1];
export const eventSequence = f => f[34];

// A miner's clothing and loads use the same bits in a live suit and a sonar impression.
function equipment(bits) {
  const kit = (bits >> 13) & 7, broken = !!(bits & (1 << 17));
  return {
    kit, broken, harnessed: kit === KIT.harness && !broken, parts: !!(bits & (1 << 16)),
    cells: (bits >> 3 & 1) + (bits >> 18 & 1),
  };
}

export function decode(f) {
  const s = {
    tick: f[0], time: snapshotTime(f), outcome: f[2], act: f[3], clock: f[4], ambient: f[5], landingIn: f[76],
    cores: f[6], coresNeeded: f[7], ore: f[8], quota: f[9], lift: f[10],
    liftT: f[10] === LIFT_STATE.waiting ? 0 : f[11], lastCall: f[10] === LIFT_STATE.waiting ? f[11] : 0,
    slot: f[12], ack: f[13], sabotage: f[14], stowaway: f[15] === 1,
    power: Array.from(f.subarray(16, 24)),
    // A region's cell lights its lamps and does nothing else. Its machine runs whenever it is whole, and `done` is
    // how far along it is with whatever it makes. `cut` is its string lights. `dead` is a cradle that gas has eaten
    // through, and `shorting` one that still drags on the grid. The rest is its length of the spray line.
    regions: Array.from(f.subarray(38, 44), (b, i) => ({
      cell: !!(b & 1), lit: !!(b & 1) && !(b & (32 | 64)) && f[84] > 0, dead: !!(b & 64), shorting: !!(b & 128), broken: !!(b & 2), running: i > 0 && !(b & 2), done: f[44 + i], wear: f[50 + i],
      leaking: !!(b & 4), burst: !!(b & 8), collar: !!(b & 16), cut: !!(b & 32), rust: f[56 + i], tap: f[62 + i],
    })),
    shop: {
      rack: Array.from(f.subarray(68, 72)), wear: Array.from(f.subarray(72, 76)),
      // How many of each tool are still out there under a lid, by `KIT`.
      hidden: { [KIT.harness]: f[92], [KIT.drill]: f[78] }, kits: f[79], collars: f[80],
      vise: { broken: !!(f[81] & 1), wear: f[89] }, press: { broken: !!(f[81] & 2), wear: f[90] },
    },
    /** How steady the grid is, 1 down to 0, and how many cradles are dragging on it. */
    grid: f[84], shorts: f[85], toFind: f[86], cloudReach: f[88],
    eta: f[32], canCall: f[33] === 1, eventSeq: eventSequence(f), stock: f[37],
  };
  const [actors, disguised, loose, flares, cleared, events, props, veins] = f.subarray(24, 32);
  const m = f.subarray(HEAD + 5, HEAD + SELF);
  const [wear, gas, incubation, siteX, siteZ] = f.subarray(HEAD, HEAD + 5);
  s.me = {
    wear, gas, incubation, site: siteX < 0 ? null : { x: siteX, z: siteZ },
    fuel: m[0], charges: m[1], flares: m[2], fear: m[3], ore: m[4], job: m[6], jobT: m[7],
    // `laden` is hands too full for anything else. A harness that holds takes cells and richium off them.
    cells: m[5] & 3, core: !!(m[5] & 3), parts: !!(m[5] & 4), laden: !!(m[5] & 8), harnessed: !!(m[5] & 16),
    focus: m[8], focusId: m[9], offer: m[10], light: m[11], seen: m[12] === 1, set: m[13], setting: m[14] === 1,
    blend: m[15], sonar: m[16], cooldown: m[17], repelled: m[18], tag: m[19], needle: m[20], scanned: m[21] > 0, scanT: m[21],
    walk: m[22], sprint: m[23], held: m[24], heldBy: m[25], squeeze: m[26], grip: m[27], gripT: m[28],
    winded: m[29] === 1, stagger: m[30], prey: m[31], scan: m[32], lamp: m[33] === 1, fullCharges: m[34],
    reeling: !!(m[35] & 1), guarded: !!(m[35] & 2), guarding: !!(m[35] & 4),
    seized: !!(m[35] & 8), inMist: !!(m[35] & 16), noRoom: !!(m[35] & 32),
    canSignal: !!(m[35] & 64), calling: !!(m[35] & 128),
    lowFuel: !!(m[35] & 256), belowSpare: !!(m[35] & 512), still: !!(m[35] & 1024),
    pounce: ['', 'shove', 'pin', 'dazzle'][(m[35] >> 14) & 3], againstWall: ((m[35] >> 16) & 255) / 255,
    latch: m[36], ringing: m[37], breakaway: m[38], daze: m[39], fate: readFate(m.subarray(40, 49)),
  };
  const [hold, hands, side, half, lean, pull, base] = m.subarray(49, 56);

  // Sides run from -1 to 1 and right is more, for whoever is looking.
  s.me.contest = hold < 0 ? null : { hold, hands, side, half, lean, pull, base };
  let o = HEAD + SELF;
  const take = (n, size, read) => Array.from({ length: n }, () => {
    const row = f.subarray(o, o + size);
    o += size;
    return read(row);
  });
  if (f[35]) {
    const [id, stop, x, z] = f.subarray(o, o + 4);
    o += 4;
    s.me.work = { job: s.me.job, id, stop, x, z, track: take(f[35], 2, (p) => ({ x: p[0], z: p[1] })) };
  }
  s.actors = take(actors, ACTOR, (a) => ({
    slot: a[0], mimic: a[1] === 1, alive: a[2] === 1, human: a[3] === 1, name: a[4],
    x: a[5], z: a[6], vx: a[7], vz: a[8], yaw: a[9], pitch: a[10],
    crouch: !!(a[11] & 1), sprint: !!(a[11] & 2), lamp: !!(a[11] & 4), core: !!(a[11] & 8), seen: !!(a[11] & 16),
    repelled: !!(a[11] & 32), reeling: !!(a[11] & 64), setting: !!(a[11] & 128), escaped: !!(a[11] & 256), seared: !!(a[11] & 512),
    tool: (a[11] >> 10) & 3, native: !!(a[11] & 4096), job: a[12], jobT: a[13],
    // What a miner has on and carries shares these bits with a hunter's body and new skin.
    strain: a[1] ? (a[11] >> 13) & 3 : 0, ...equipment(a[1] ? 0 : a[11]),
    sprayRescue: !!(a[11] & (1 << 23)),
    morph: a[1] && (a[11] >> 15) & 31 ? {
      kind: ((a[11] >> 15) & 31) - 1, tint: (a[11] >> 20) & 3, used: !!(a[11] & (1 << 22)),
    } : null,
    kind: a[14], tint: a[15], used: a[16] === 1, body: a[17], set: a[18],
    grip: a[19], gripT: a[20], partner: a[21], tag: a[22], held: a[23], ore: a[24], stats: Array.from(a.subarray(25, 29)), exposure: a[29],
  }));
  s.disguised = take(disguised, 8, (p) => ({ handle: p[0], kind: p[1], tint: p[2], used: p[3] === 1, x: p[4], z: p[5], yaw: p[6], tag: p[7] }));
  s.loose = take(loose, 2, (p) => ({ x: p[0], z: p[1] }));
  s.kits = take(f[82], 2, (p) => ({ x: p[0], z: p[1] }));
  s.heaps = take(f[91], 3, (p) => ({ x: p[0], z: p[1], lumps: p[2] }));
  s.tools = take(f[93], 4, (p) => ({ x: p[0], z: p[1], kit: p[2], wear: p[3] }));
  s.flares = take(flares, 5, (p) => ({ x: p[0], y: p[1], z: p[2], left: p[3], strength: p[4] }));
  s.mists = take(f[36], 4, (p) => ({ x: p[0], z: p[1], radius: p[2], age: p[3] }));
  s.cleared = take(cleared, 2, (p) => ({ handle: p[0], left: p[1] }));
  o += f[83] * 4; // Always zero now. An older recording could hold rows here, from a rule that has gone.
  s.clouds = take(f[87], 6, (p) => {
    const cloud = { kind: p[0], x: p[1], z: p[2], level: p[3] };
    if (p[0] === GAS.pipe) Object.assign(cloud, { station: p[4], leaking: !!p[5] });
    if (p[0] === GAS.spore) Object.assign(cloud, { stage: p[4] & 3, own: !!(p[4] & 4), inCone: !!(p[4] & 8), sighted: !!(p[4] & 16), drilling: !!(p[4] & 32), growth: p[5] });
    return cloud;
  });
  s.events = take(events, 6, (e) => ({ seq: e[0], what: WHAT[e[1]], a: e[2], b: e[3], x: e[4], z: e[5] }));
  const words = f.subarray(o, o += Math.ceil(props / 24));
  s.used = Array.from({ length: props }, (_, i) => (words[Math.floor(i / 24)] >> (i % 24)) & 1);
  s.veins = Array.from(f.subarray(o, o += veins));
  // Films through version 44 end at the veins. The two gases shared
  // a reach and the recorded hunters were repelled above this dose.
  s.burstReach = f[o++] ?? s.cloudReach;
  s.burstBite = f[o++] ?? 0.35;
  s.shop.hidden[KIT.wrench] = f[o++] ?? 0;
  s.shop.hidden[KIT.crimper] = f[o++] ?? 0;
  s.sonarPrints = take(f[o++] ?? 0, 5, (p) => ({ x: p[0], z: p[1], yaw: p[2], crouch: !!p[3], life: p[4] }));
  const recovery = f[o++];
  if (recovery === 1) {
    const [charge, capacity, next, tick, left, angle, x, z, range, boost, boostDuration, boostGain] = f.subarray(o, o += 12);
    const sector = ((m[35] >> 11) & 7) - 1;
    s.me.sweep = { charge, capacity, next, tick, left, bearing: angle < 0 ? null : angle, sector, x, z, range, boost, boostDuration, boostGain };
  } else if (recovery === 2) {
    const [focus, tick, heard] = f.subarray(o, o += 3);
    s.me.lure = { focus, tick, heard };
  }
  // Version 46 films end here and have only standing and crouching silhouettes.
  if (o < f.length) for (const print of s.sonarPrints) {
    const [hit, vx, vz, pitch, bits, job, jobT, held, ore] = f.subarray(o, o += 9);
    Object.assign(print, {
      hit, vx, vz, pitch, job, jobT, held, ore, ...equipment(bits),
      sprint: !!(bits & 2), core: !!(bits & 8), tool: (bits >> 10) & 3,
    });
  }
  return s;
}

/** A prop by the handle a snapshot gives it, with its lid. Those that the scenery does not have are listed with the copies. */
export function propAt(scenery, snap, id) {
  const own = scenery.props[id];
  return own ? { ...own, used: !!snap.used[id] } : snap.disguised.find((p) => p.handle === id);
}

/** Snapshots start with a tick. The report starts with −1 and the light map with −2. */
export const isReport = (f) => f[0] === -1;

/** Unpack `Chronicle::write` from core/src/chronicle.rs. */
export function readReport(f) {
  const [, every, time, actors, samples, hides, beats] = f;
  let o = 7;
  const take = (n, size, read) => Array.from({ length: n }, () => read(f.subarray(o, o += size)));
  return {
    every, time,
    tracks: take(actors, samples * 3, (t) => t),
    fates: take(actors, 9, readFate),
    hides: take(hides, 20, (h) => ({
      slot: h[0], kind: h[1], tint: h[2], used: h[3] === 1, x: h[4], z: h[5], yaw: h[6], from: h[7], to: h[8], end: h[9],
      fooled: h[10], trusted: h[11], passes: Array.from(h.subarray(12, 20)),
    })),
    beats: take(beats, 6, (b) => ({ time: b[0], what: WHAT[b[1]], a: b[2], b: b[3], x: b[4], z: b[5] })),
    length: o,
  };
}
