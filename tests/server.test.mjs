// Multiplayer rooms, over real sockets.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { WebSocket } from 'ws';
import { portFrom, serve } from '../server/index.mjs';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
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
function client(options = {}, port = server.port) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/play`, options);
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

test('the descent advances the hive while the crew waits for landing', async (t) => {
  const riding = await serve({ port: 0, log: () => {}, ride: 3 });
  const miner = client({}, riding.port), hive = client({}, riding.port), late = client({}, riding.port);
  t.after(async () => {
    for (const p of [miner, hive, late]) p.socket.close();
    await riding.close();
  });
  await Promise.all([miner.open, hive.open, late.open]);
  miner.send({ t: 'host' });
  const code = (await miner.told('lobby')).code;
  hive.send({ t: 'join', code });
  await hive.told('lobby');
  hive.send({ t: 'side', team: 'mimic' });
  await hive.told('lobby', (m) => m.players.find((p) => p.id === m.you).team === 'mimic');
  miner.send({ t: 'begin' });
  miner.start = await miner.told('start');
  hive.start = await hive.told('start');
  assert.equal(miner.start.wait, 3);
  assert.equal(hive.start.wait, miner.start.wait);
  await Promise.all([miner.until(() => miner.snaps.length, 'the crew view'), hive.until(() => hive.snaps.length, 'the hive view')]);
  const first = miner.snaps[0], hiveFirst = hive.snaps[0];
  // These rows must neither act during the ride nor remain queued for release.
  miner.send({ t: 'input', i: Array.from({ length: 12 }, (_, i) => [i + 1, BTN.rally | BTN.lamp, 0, 1, 1, 0]) });
  const turn = hive.body().yaw + 1;
  hive.send({ t: 'input', i: [[1, 0, 0, 1, turn, 0], [2, 0, 0, 1, turn, 0]] });
  await hive.until(() => hive.snaps.at(-1).ack >= 2, 'hive input during descent');
  await miner.until(() => miner.snaps.at(-1).landingIn < first.landingIn - 0.3, 'the lift to descend');
  late.send({ t: 'join', code });
  late.start = await late.told('start');
  assert.ok(late.start.wait > 0 && late.start.wait < miner.start.wait);
  await late.until(() => late.snaps.length, 'the late view');
  assert.ok(late.snaps[0].landingIn <= late.start.wait + 0.001);
  const during = miner.snaps.filter((s) => s.landingIn > 0);
  for (const s of during) {
    assert.equal(s.clock, first.clock);
    assert.equal(s.act, first.act);
    assert.equal(s.sabotage, first.sabotage);
    assert.equal(s.ack, 0);
    assert.ok(s.actors.every((a) => !a.mimic));
    assert.equal(s.events.length, 0);
  }
  assert.ok(hive.snaps.filter((s) => s.landingIn > 0).every((s) => s.actors.every((a) => a.mimic)));
  assert.notEqual(hive.body().yaw, hiveFirst.actors.find((a) => a.slot === hive.start.slot).yaw);
  await miner.until(() => miner.snaps.at(-1).landingIn === 0 && miner.snaps.at(-1).tick > first.tick, 'landing');
  assert.equal(miner.snaps.at(-1).ack, 0);
  assert.equal(miner.snaps.flatMap((s) => s.events).some((e) => e.what === 'rally'), false);
  await hive.until(() => hive.snaps.at(-1).landingIn === 0 && hive.snaps.at(-1).actors.some((a) => !a.mimic), 'the hive to see the crew after landing');
  const yaw = miner.body().yaw;
  miner.send({ t: 'input', i: [[13, 0, 0, 0, yaw + 1, 0], [14, 0, 0, 0, yaw + 1, 0]] });
  await miner.until(() => miner.snaps.at(-1).ack >= 14, 'crew input after landing');
  assert.notEqual(miner.body().yaw, yaw);
});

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

test('hosted shifts give every seat gear search and tool wear, including late joiners', async (t) => {
  const host = client(), joiner = client();
  t.after(() => { host.socket.close(); joiner.socket.close(); });
  await Promise.all([host.open, joiner.open]);
  host.send({ t: 'host' });
  const code = (await host.told('lobby')).code;
  joiner.send({ t: 'join', code, awake: 63 });
  await joiner.told('lobby');
  host.send({ t: 'begin', awake: 63 });
  const first = await host.told('start');
  assert.equal(first.awake, AWAKE.salvage | AWAKE.toolWear | AWAKE.shutLids | AWAKE.wallPin);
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

test('a host cannot override the standard rules', async (t) => {
  for (const awake of [0, AWAKE.salvage, 63, 65, '64', -1]) {
    const host = client();
    t.after(() => host.socket.close());
    await host.open;
    host.send({ t: 'host', awake });
    await host.told('lobby');
    host.send({ t: 'begin', awake: AWAKE.salvage });
    assert.equal((await host.told('start')).awake, AWAKE.salvage | AWAKE.toolWear | AWAKE.shutLids | AWAKE.wallPin);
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

// The hunter in mine 323 starts in complete darkness. A whole map can be just the header.
for (const [seed, lit] of [[1, true], [323, false]]) test(`only the hunter receives the light, first whole and then in changes (mine ${seed})`, async (t) => {
  const deal = server.rooms.core.privateGame;
  t.mock.method(server.rooms.core, 'privateGame', (_seed, miners, mimics, _secret, awake) => {
    const game = deal(seed, miners, mimics, [2, 3, 5, 7], awake);
    assert.ok(game, `mine ${seed} could be furnished`);
    return game;
  });
  const [miner, hunter] = await match(['miner', 'mimic']);
  for (const player of [miner, hunter]) t.after(() => player.socket.close());
  await hunter.until(() => hunter.harm.length > 9, 'ten maps');
  assert.deepEqual(hunter.harm.slice(0, 10).map((m) => m[6]), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const harm = new Harm(), { x, z } = hunter.body();
  for (const m of hunter.harm) harm.hear(m);
  // Near the edge of the mine the square stops there, with the hunter off centre.
  const first = (v, tiles) => Math.min(Math.max(Math.floor(v * 2) - Harm.SIDE / 2, 0), tiles - Harm.SIDE);
  assert.deepEqual(harm.square, [first(x, SIZE.tx), first(z, SIZE.tz)], `the ground round a hunter at ${x}, ${z}`);
  assert.equal(harm.told.some((v) => v > 0), lit);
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

test('events reach each player once and in order', async (t) => {
  const players = await match(['miner', 'mimic']);
  for (const p of players) t.after(() => p.socket.close());
  const [miner] = players;
  // Each tap reaches both sides. Wait for its release so the jitter queue never skips a tap.
  for (let seq = 1; seq <= 12; seq += 2) {
    miner.send({ t: 'input', i: [[seq, BTN.rally, 0, 0, 0, 0], [seq + 1, 0, 0, 0, 0, 0]] });
    await miner.until(() => miner.snaps.at(-1).ack === seq + 1, 'the host to release the button');
  }
  const through = miner.snaps.at(-1).tick;
  for (const p of players) {
    await p.until(() => p.snaps.at(-1).tick > through, 'both sides to hear the last call');
    const events = p.snaps.flatMap((s) => s.events);
    assert.equal(events.filter((e) => e.what === 'rally' && e.a === miner.start.slot).length, 6);
    // A gap would say that somebody else had been told something.
    assert.deepEqual(events.map((e) => e.seq), events.map((_, i) => i + 1));
    assert.equal(p.snaps.at(-1).eventSeq, events.length);
  }
});

test('a friend who comes late hears nothing from before they came', async (t) => {
  const [a] = await match(['miner']);
  t.after(() => a.socket.close());
  const code = a.heard.find((m) => m.t === 'lobby').code;
  // Both sounds go to everyone. Only the second belongs to the newcomer's shift.
  const heard = (player, what) => player.snaps.some((s) => s.events.some((e) => e.what === what && e.a === a.start.slot));
  await a.forward(BTN.rally, 2);
  await a.until(() => heard(a, 'rally'), 'the host to call');
  const late = client();
  t.after(() => late.socket.close());
  await late.open;
  late.send({ t: 'join', code });
  await late.told('start');
  await a.forward(BTN.fire, 2);
  await late.until(() => heard(late, 'spray'), 'the newcomer to hear the host spray');
  assert.equal(heard(late, 'rally'), false, 'the call came before the newcomer joined');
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

test('invalid rows are skipped and extreme input leaves the match playable', async (t) => {
  const [a] = await match(['miner']);
  t.after(() => a.socket.close());
  for (const m of ['{', 'null', '7', '[]', '{"t":"input"}', '{"t":"input","i":[["a",null,0,0,0,0]]}', '{"t":"possess","hive":true}', '{"t":"begin"}', '{"t":"side","team":"both"}']) a.send(m);
  a.send({ t: 'input', i: [[2, 2], [3, null, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0]] });
  await a.until(() => a.snaps.at(-1).ack, 'the first valid input');
  assert.equal(a.snaps.at(-1).ack, 1, 'malformed rows cannot advance the sequence');
  a.send({ t: 'input', i: [[1e9, 4294967295, 1e30, -1e30, 1e30, 1e30]] });
  const at = a.snaps.at(-1).tick;
  await a.until(() => a.snaps.at(-1).tick > at + 60, 'the match to carry on');
  assert.ok(a.snaps.at(-1).actors.every((o) => Number.isFinite(o.x) && Number.isFinite(o.z)));
  const lost = client();
  t.after(() => lost.socket.close());
  await lost.open;
  lost.send({ t: 'join', code: '0000' });
  assert.match((await lost.told('refused')).why, /No game/);
});

test('a file lost between stat and open gets the usual 404 and the room keeps playing', { timeout: 10000 }, async (t) => {
  const [player] = await match(['miner']);
  t.after(() => player.socket.close());
  const { open } = fs;
  t.mock.method(fs, 'open', (file, ...args) => open(file + '.gone', ...args), { times: 1 });
  const head = await fetch(http, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const lost = await fetch(http);
  assert.equal(lost.status, 404);
  assert.equal(lost.headers.get('content-type'), 'text/plain');
  assert.equal(await lost.text(), 'Not found');
  const retry = await fetch(http);
  assert.equal(retry.status, 200);
  assert.equal(retry.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal((await retry.arrayBuffer()).byteLength, Number(head.headers.get('content-length')));
  await player.forward(0, 2);
});

for (const fault of ['read error', 'early EOF']) test(`${fault} after the first byte cuts off only that response`, { timeout: 5000 }, async (t) => {
  const [player] = await match(['miner']);
  t.after(() => player.socket.close());
  // Send one byte, then hold the next read until the client has the headers.
  const { read } = fs;
  const waiting = Promise.withResolvers();
  const reads = t.mock.method(fs, 'read').mock;
  reads.mockImplementationOnce((fd, buffer, offset, length, position, done) => read(fd, buffer, offset, 1, position, done));
  reads.mockImplementationOnce((fd, buffer, offset, length, position, done) => waiting.resolve(done), 1);
  const partial = await fetch(http);
  assert.equal(partial.status, 200);
  const finish = await waiting.promise;
  if (fault === 'read error') finish(new Error('interrupted read'));
  else finish(null, 0);
  await assert.rejects(partial.arrayBuffer());
  const retry = await fetch(http);
  assert.equal(retry.status, 200);
  assert.equal((await retry.arrayBuffer()).byteLength, Number(retry.headers.get('content-length')));
  await player.forward(0, 2);
});

test('only the built game is served and a page on another host is refused', async () => {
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

test('the socket accepts a message at its size limit and closes on a larger one', async (t) => {
  const host = client({ origin: http });
  t.after(() => host.socket.close());
  await host.open;
  const limit = 8 * 1024;
  host.send('{"t":"host"}'.padEnd(limit));
  await host.told('lobby');
  const closed = once(host.socket, 'close', { signal: AbortSignal.timeout(5000) });
  host.send('{"t":"name"}'.padEnd(limit + 1));
  const [code] = await closed;
  assert.equal(code, 1009);
});

/** Rooms without a network. A named seed gets a fixed secret too, so the whole match repeats. */
async function quickRooms({ seed, ...options }) {
  const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
  const quick = {
    privateGame(any, miners, mimics, secret, awake) {
      const game = seed === undefined ? core.privateGame(any, miners, mimics, secret, awake) : core.privateGame(seed, miners, mimics, [2, 3, 5, 7], awake);
      if (seed !== undefined) assert.ok(game, `mine ${seed} could be furnished`);
      if (!game) return null;
      const step = game.step.bind(game);
      // Checking a snapshot here would count events that the room never sent to that seat.
      game.step = () => { for (let i = 0; i < 400 && !game.report(); i++) step(); };
      return game;
    },
  };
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

test('everyone gets a view on the way down and one report at the end', async () => {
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
