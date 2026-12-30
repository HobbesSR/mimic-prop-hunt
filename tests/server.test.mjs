// Multiplayer rooms, over real sockets.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { WebSocket } from 'ws';
import { portFrom, serve } from '../server/index.mjs';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Rooms } from '../server/rooms.mjs';
import { AWAKE, BTN, SIZE, decode, isReport, loadCore, readReport } from '../web/src/core.js';
import { Harm, isHarm } from '../web/src/harm.js';

const server = await serve({ port: 0, log: () => {}, ride: 0 });
after(() => server.close());
const http = `http://127.0.0.1:${server.port}`;

/** A client that remembers what it was told. */
function client(options = {}) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/play`, options);
  socket.binaryType = 'arraybuffer';
  const c = { socket, heard: [], snaps: [], harm: [], waiting: [] };
  const wake = () => { c.waiting = c.waiting.filter((w) => !w()); };
  socket.on('message', (data, binary) => {
    if (binary && isHarm(data)) c.harm.push(new Uint8Array(data));
    else if (binary) c.snaps.push(decode(new Float32Array(data))); else c.heard.push(JSON.parse(data));
    wake();
  });
  c.until = (test, what) => new Promise((done, fail) => {
    const check = () => { const v = test(); if (v) { clearTimeout(timer); done(v); } return !!v; };
    const timer = setTimeout(() => fail(new Error(`waited too long for ${what}`)), 5000);
    if (!check()) c.waiting.push(check);
  });
  c.told = (t, extra = () => true) => c.until(() => c.heard.findLast((m) => m.t === t && extra(m)), t);
  c.send = (m) => socket.send(typeof m === 'string' ? m : JSON.stringify(m));
  c.body = () => c.snaps.at(-1).actors.find((o) => o.slot === c.start.slot);
  // Send two forward steps per packet, as the browser does. Stop even if the server falls silent.
  let seq = 0;
  c.forward = async (buttons, steps) => {
    const target = seq + steps;
    const { yaw } = c.body();
    const sending = setInterval(() => {
      const input = () => [++seq, buttons, 0, 1, yaw, 0];
      c.send({ t: 'input', i: [input(), input()] });
    }, 33);
    try { await c.until(() => c.snaps.at(-1).ack >= target, 'inputs to be used'); }
    finally { clearInterval(sending); }
  };
  c.open = new Promise((done, fail) => { socket.on('open', done); socket.on('error', fail); });
  return c;
}
async function match(teams) {
  const crew = [];
  let code;
  for (const [i, team] of teams.entries()) {
    const c = client();
    await c.open;
    c.send(i ? { t: 'join', code, name: `P${i}` } : { t: 'host', name: 'P0' });
    code = (await c.told('lobby')).code;
    c.send({ t: 'side', team });
    await c.told('lobby', (m) => m.players.find((p) => p.id === m.you).team === team);
    crew.push(c);
  }
  crew[0].send({ t: 'begin' });
  for (const c of crew) { c.start = await c.told('start'); await c.until(() => c.snaps.length, 'a snapshot'); }
  return crew;
}

test('hosted salvage rules reach every start and cannot be changed by joiners', async (t) => {
  const host = client(), joiner = client();
  t.after(() => { host.socket.close(); joiner.socket.close(); });
  await Promise.all([host.open, joiner.open]);
  host.send({ t: 'host', awake: AWAKE.salvage });
  const code = (await host.told('lobby')).code;
  joiner.send({ t: 'join', code, awake: 63 });
  await joiner.told('lobby');
  host.send({ t: 'begin', awake: 63 });
  const first = await host.told('start');
  assert.equal(first.awake, AWAKE.salvage);
  assert.equal((await joiner.told('start')).awake, first.awake);
  host.start = first;
  await host.until(() => host.snaps.length, 'the first miner snapshot');
  await host.forward(BTN.sweep, 4);
  const reading = host.snaps.at(-1).me.sweep;
  assert.ok(reading.tick && reading.charge < reading.capacity);
  await joiner.until(() => joiner.snaps.at(-1)?.tick >= reading.tick, 'the other miner’s view');
  assert.equal(joiner.snaps.at(-1).me.sweep.tick, 0);

  const late = client();
  t.after(() => late.socket.close());
  await late.open;
  late.send({ t: 'join', code, awake: 63 });
  assert.equal((await late.told('start')).awake, first.awake);
  await late.until(() => late.snaps.length, 'the newly seated hunter’s view');
  assert.ok(late.snaps[0].me.lure);
  assert.equal(late.snaps[0].me.sweep, undefined);

  server.rooms.rooms.get(code).stop();
  host.send({ t: 'begin', awake: 63 });
  await host.until(() => host.heard.filter((m) => m.t === 'start').length === 2, 'the next start');
  assert.equal(host.heard.filter((m) => m.t === 'start')[1].awake, first.awake);
});

test('room creation accepts only the salvage flag', async (t) => {
  for (const awake of [undefined, 63, 65, '64', -1]) {
    const host = client();
    t.after(() => host.socket.close());
    await host.open;
    host.send({ t: 'host', awake });
    await host.told('lobby');
    host.send({ t: 'begin', awake: AWAKE.salvage });
    assert.equal((await host.told('start')).awake, 0);
  }
});

test('friends share a match, each on the side they chose', async (t) => {
  const [a, b, c] = await match(['miner', 'mimic', 'miner']);
  for (const player of [a, b, c]) t.after(() => player.socket.close());
  assert.equal(a.start.seed, b.start.seed);
  assert.equal(new Set([a, b, c].map((x) => x.start.slot)).size, 3);
  assert.deepEqual([a, b, c].map((x) => x.body().mimic), [false, true, false]);
  await a.told('names', (m) => Object.values(m.names).sort().join() === 'P0,P1,P2');

  const from = a.body();
  await a.forward(BTN.sprint, 50);
  const to = a.body();
  assert.ok(Math.hypot(to.x - from.x, to.z - from.z) > 1, 'the player moved');
  await c.until(() => { const o = c.snaps.at(-1).actors.find((p) => p.slot === a.start.slot); return Math.hypot(o.x - to.x, o.z - to.z) < 0.5; }, 'the other player to see it');
  c.send({ t: 'input', i: [[1, BTN.lamp, 0, 0, 0, -1], [2, 0, 0, 0, 0, -1]] });
  await b.until(() => b.snaps.at(-1).actors.find((p) => p.slot === c.start.slot).lamp, 'the hunter to see a headlamp come on');
});

test('a hunter is told about the light, all of it once and then what changes, and a miner never is', async (t) => {
  const [miner, hunter] = await match(['miner', 'mimic']);
  for (const player of [miner, hunter]) t.after(() => player.socket.close());
  await hunter.until(() => hunter.harm.length > 9, 'ten maps');
  assert.deepEqual(hunter.harm.slice(0, 10).map((m) => m[6]), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const harm = new Harm(), { x, z } = hunter.body();
  for (const m of hunter.harm) harm.hear(m);
  // Every match here is a new mine. Near its edge the square stops there, with the hunter off centre.
  const first = (v, tiles) => Math.min(Math.max(Math.floor(v * 2) - Harm.SIDE / 2, 0), tiles - Harm.SIDE);
  assert.deepEqual(harm.square, [first(x, SIZE.tx), first(z, SIZE.tz)], `the ground round a hunter at ${x}, ${z}`);
  assert.ok(harm.told.some((v) => v > 0));
  assert.ok(hunter.snaps.length > 2 * hunter.harm.length, 'less often than the snapshots');
  assert.equal(miner.harm.length, 0);
});

test('hand input stays rooted over the socket and movement resumes on release', async (t) => {
  const [a] = await match(['miner']);
  t.after(() => a.socket.close());
  const from = a.body();
  await a.forward(BTN.hand, 30);
  const rooted = a.body();
  assert.ok(Math.hypot(rooted.x - from.x, rooted.z - from.z) < 0.05, 'hand axes must not move the miner');
  await a.forward(0, 60);
  const to = a.body();
  assert.ok(Math.hypot(to.x - rooted.x, to.z - rooted.z) > 0.5, 'movement resumes after release');
});

test('events reach each player once and in order', async () => {
  const [a] = await match(['miner']);
  const seqs = () => a.snaps.flatMap((s) => s.events.map((e) => e.seq));
  await a.until(() => a.snaps.at(-1).time > 3 && seqs().length > 5, 'three seconds and six events');
  // A gap would say that somebody else had been told something.
  assert.deepEqual(seqs(), seqs().map((_, i) => i + 1));
  a.socket.close();
});

test('a friend who comes late hears nothing from before they came', async () => {
  const [a] = await match(['miner']);
  const code = a.heard.find((m) => m.t === 'lobby').code;
  const told = () => a.snaps.flatMap((s) => s.events).length;
  // The server deals every match at random, and a few start quietly.
  await a.until(() => a.snaps.at(-1).time > 3 && told() > 5, 'three seconds and six events');
  const late = client();
  await late.open;
  late.send({ t: 'join', code });
  await late.until(() => late.snaps.length > 3, 'a look at the mine');
  // Everything a newcomer hears of happened in the few steps since they sat down.
  const { events } = late.snaps[0];
  assert.ok(events.length < 3, `${events.length} events at once: ${events.map((e) => e.what)}`);
  a.socket.close();
  late.socket.close();
});

test('leaving hands the body to a bot, and an empty room closes', async () => {
  const [a, b] = await match(['miner', 'miner']);
  const code = a.heard.find((m) => m.t === 'lobby').code;
  b.socket.close();
  await a.until(() => !a.snaps.at(-1).actors.find((o) => o.slot === b.start.slot).human, 'a bot to take over');
  a.socket.close();
  for (let i = 0; i < 100 && server.rooms.rooms.has(code); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(!server.rooms.rooms.has(code));
});

test('nonsense from a client is ignored', async () => {
  const [a] = await match(['miner']);
  for (const m of ['{', 'null', '7', '[]', '{"t":"input"}', '{"t":"input","i":[[1,2]]}', '{"t":"input","i":[["a",null,0,0,0,0]]}', '{"t":"input","i":[[1e9,4294967295,1e30,-1e30,1e30,1e30]]}', '{"t":"possess","hive":true}', '{"t":"begin"}', '{"t":"side","team":"both"}']) a.send(m);
  const at = a.snaps.at(-1).tick;
  await a.until(() => a.snaps.at(-1).tick > at + 60, 'the match to carry on');
  assert.ok(a.snaps.at(-1).actors.every((o) => Number.isFinite(o.x) && Number.isFinite(o.z)));
  a.socket.close();
  const lost = client();
  await lost.open;
  lost.send({ t: 'join', code: 'ZZZZ' });
  assert.match((await lost.told('refused')).why, /No game/);
  lost.socket.close();
});

test('only the built game is served, and only its own page may play', async () => {
  assert.equal((await fetch(`${http}/`)).status, 200);
  assert.equal((await fetch(`${http}/mimic.wasm`)).headers.get('content-type'), 'application/wasm');
  const library = await fetch(`${http}/assets/props.glb`);
  assert.equal(library.headers.get('content-type'), 'model/gltf-binary');
  assert.equal(Buffer.from(await library.arrayBuffer()).toString('ascii', 0, 4), 'glTF');
  const panel = await fetch(`${http}/assets/panel.svg`);
  assert.equal(panel.headers.get('content-type'), 'image/svg+xml');
  assert.match(await panel.text(), /<svg\b/);
  const hands = await fetch(`${http}/assets/hands.webp`);
  assert.equal(hands.headers.get('content-type'), 'image/webp');
  assert.equal(Buffer.from(await hands.arrayBuffer()).toString('ascii', 8, 12), 'WEBP');
  assert.equal((await fetch(`${http}/art/props.blend`)).status, 404);
  const notices = await fetch(`${http}/THIRD-PARTY-NOTICES.txt`);
  assert.match(notices.headers.get('content-type'), /text\/plain/);
  assert.match(await notices.text(), /three\.js authors/);
  for (const path of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/..%5c..%5cpackage.json', '/nothing.js']) assert.equal((await fetch(http + path)).status, 404, path);
  assert.equal((await fetch(`${http}/%`)).status, 400);
  await assert.rejects(client({ origin: 'http://elsewhere.example' }).open);
});

/** Rooms without a network, where a whole match takes a second or so. `seed` settles which match it is. */
async function quickRooms({ seed, ...options }) {
  const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
  // The same rules, a few hundred steps at a time.
  // The seed alone no longer settles a match, so a test that names one has a secret to go with it.
  const deal = (any, miners, mimics, secret, awake) => (seed === undefined ? core.privateGame(any, miners, mimics, secret, awake) : core.privateGame(seed, miners, mimics, [2, 3, 5, 7], awake));
  const quick = { privateGame: (...of) => { const game = deal(...of), step = game.step.bind(game); game.step = () => { for (let i = 0; i < 400 && !decode(game.snapshot(0)).outcome; i++) step(); }; return game; } };
  const rooms = new Rooms(quick, options);
  const player = () => {
    const socket = Object.assign(new EventEmitter(), { readyState: 1, bufferedAmount: 0, terminate() {}, told: [], got: [], order: [] });
    socket.send = (m) => {
      if (typeof m === 'string') { const said = JSON.parse(m); socket.told.push(said); socket.order.push(said.t); return; }
      // The light map is bytes. Everything else is floats.
      const f = Float32Array.from(m);
      socket.got.push({ at: performance.now(), f });
      if (!(m instanceof Uint8Array)) socket.order.push(isReport(f) ? 'report' : decode(f).outcome ? 'outcome' : 'playing');
      socket.onsent?.();
    };
    rooms.connect(socket);
    socket.say = (m) => socket.emit('message', JSON.stringify(m), false);
    socket.count = (what) => socket.order.filter((o) => o === what).length;
    return socket;
  };
  return { rooms, player };
}
async function eventually(test, what) {
  for (let i = 0; i < 400; i++) { if (test()) return; await new Promise((done) => setTimeout(done, 25)); }
  assert.fail(`waited too long for ${what}`);
}

test('the match waits for the lift, and everyone gets one report once it is over', async () => {
  const { rooms, player } = await quickRooms({ ride: 0.4 });
  try {
    const [a, b] = [player(), player()];
    a.say({ t: 'host' });
    b.say({ t: 'join', code: a.told[0].code });
    a.say({ t: 'begin' });
    const start = b.told.find((m) => m.t === 'start');
    assert.ok(start.wait > 0.3 && start.wait <= 0.4);
    assert.equal(decode(b.got[0].f).tick, 0, 'a first look at the mine comes straight away');
    for (let i = 0; i < 200 && !(a.got.some(({ f }) => isReport(f)) && b.got.some(({ f }) => isReport(f))); i++) await new Promise((done) => setTimeout(done, 25));
    for (const p of [a, b]) {
      assert.ok(p.got[1].at - p.got[0].at > 300, 'nothing moves until the ride is over');
      const stories = p.got.filter(({ f }) => isReport(f));
      assert.equal(stories.length, 1);
      assert.ok(readReport(stories[0].f).tracks.length >= 7);
      const before = p.got.slice(0, p.got.indexOf(stories[0]));
      assert.ok(decode(before.at(-1).f).outcome > 0, 'and it comes after the outcome');
    }
  } finally {
    rooms.close();
  }
});

test('a player who has fallen behind still sees the outcome before the report', async () => {
  const { rooms, player } = await quickRooms({ seed: 33, ride: 0, linger: 0.4 });
  try {
    const [a, b, c] = [player(), player(), player()];
    a.say({ t: 'host' });
    const { code } = a.told[0];
    for (const p of [b, c]) p.say({ t: 'join', code });
    // One queue fills partway through the match and drains some snapshots after the end. The other never drains.
    let after = 0;
    a.onsent = () => {
      if (a.count('playing') === 3) b.bufferedAmount = c.bufferedAmount = 300000;
      if (a.count('outcome') && ++after === 5) b.bufferedAmount = 0;
    };
    a.say({ t: 'begin' });
    await eventually(() => a.order.at(-1) === 'lobby' && a.count('report'), 'the lobby to open again');
    assert.ok(b.count('playing') < a.count('playing'), 'the slow player missed ordinary snapshots');
    for (const p of [a, b, c]) {
      assert.equal(p.count('report'), 1);
      const at = p.order.indexOf('outcome');
      assert.ok(at >= 0 && at < p.order.indexOf('report'), p.order.join(' '));
      assert.equal(p.order.at(-1), 'lobby');
    }
    assert.equal(c.count('outcome'), 1, 'a full queue is given only the one it must have');
  } finally {
    rooms.close();
  }
});

test('a friend who arrives after the result waits for the next shift', async () => {
  const { rooms, player } = await quickRooms({ seed: 33, ride: 0, linger: 0.4 });
  try {
    const [a, b, late, later] = [player(), player(), player(), player()];
    a.say({ t: 'host' });
    const { code } = a.told[0], host = a.told[0].you;
    b.say({ t: 'join', code });
    a.say({ t: 'begin' });
    await eventually(() => a.count('report') && b.count('report'), 'both reports');
    late.say({ t: 'join', code });
    assert.equal(late.told.at(-1).playing, true, 'told that a match is still ending');
    await eventually(() => late.told.at(-1).playing === false, 'the lobby to open again');
    assert.equal(late.count('start'), 0);
    assert.equal(late.got.length, 0, 'nothing of a match they were not in');
    for (const p of [a, b, late]) {
      const { code: same, host: still, players } = p.told.at(-1);
      assert.deepEqual([same, still, players.length], [code, host, 3]);
    }

    a.say({ t: 'begin' });
    await eventually(() => [a, b, late].every((p) => p.order.at(-1) === 'playing'), 'the next shift');
    assert.deepEqual([a, b, late].map((p) => p.count('start')), [2, 2, 1]);
    // A match that is still running has a bot to spare.
    later.say({ t: 'join', code });
    assert.equal(later.count('start'), 1);
    await eventually(() => later.count('playing'), 'the late arrival to see the mine');
  } finally {
    rooms.close();
  }
});

test('the room opens again when everyone who played has gone', async () => {
  const { rooms, player } = await quickRooms({ seed: 33, ride: 0, linger: 0.4 });
  try {
    const [a, late] = [player(), player()];
    a.say({ t: 'host' });
    const { code } = a.told[0];
    a.say({ t: 'begin' });
    await eventually(() => a.count('report'), 'the report');
    late.say({ t: 'join', code });
    a.emit('close');
    await eventually(() => late.told.at(-1).playing === false, 'the lobby to open again');
    const { host, you } = late.told.at(-1);
    assert.equal(host, you, 'and whoever is left can start');
    late.say({ t: 'begin' });
    await eventually(() => late.count('playing'), 'a new shift');
  } finally {
    rooms.close();
  }
});

test('the port comes from the environment, then the worktree, then the usual one', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mimic-port-')), file = path.join(dir, '.env.local');
  try {
    assert.equal(portFrom({}, file), 8080);
    await writeFile(file, 'PORT=8110\n');
    assert.equal(portFrom({}, file), 8110);
    assert.equal(portFrom({ PORT: '9000' }, file), 9000);
    await writeFile(file, '# nothing here\n');
    assert.equal(portFrom({}, file), 8080);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
