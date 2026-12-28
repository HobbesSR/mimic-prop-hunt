// One of two places on this computer for a heavy test run, shared with astra_test. Agents work at the
// same time in several worktrees, and tests that keep real time fail when too many run together.
//
// A place is a listening port, so it comes free the moment its holder exits or is killed. The ports,
// the variable and the reply match astra_test's own lock (MIT, same author), which this is cut down
// from. A benchmark there takes the first port to have the computer to itself, and is waited for.
import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const ALONE = 47913, PLACES = [47914, 47915], HELD = 'MACHINE_LOCK_HELD', HOST = '127.0.0.1';

/** The listening server, or null when the port is taken. It never keeps a finished script alive. */
const listen = (port) => new Promise((done, fail) => {
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.unref();
    socket.end(JSON.stringify({ pid: process.pid, cwd: process.cwd(), mode: 'shared', name: 'mimic-hunt' }));
  });
  server.once('error', (e) => (e.code === 'EADDRINUSE' ? done(null) : fail(e)));
  server.listen({ port, host: HOST, exclusive: true }, () => { server.unref(); done(server); });
});

/**
 * Who has a port: null if nobody. The system accepts or refuses a connection however busy the holder
 * is, so only the answer is timed. A slow refusal on a loaded computer is still a refusal.
 */
const holder = (port) => new Promise((done) => {
  let text = '';
  const socket = net.connect({ port, host: HOST });
  const finish = () => {
    socket.destroy();
    try { const { pid, cwd } = JSON.parse(text); done(`pid ${pid} in ${cwd}`); } catch { done('something that did not say what it was'); }
  };
  socket.on('connect', () => socket.setTimeout(1000, finish));
  socket.on('data', (d) => { text += d; });
  socket.on('end', finish);
  socket.on('error', (e) => { if (e.code === 'ECONNREFUSED') { socket.destroy(); done(null); } else finish(); });
});

/**
 * Waits for a place and returns the function that gives it back. A run inside one that already has a
 * place shares it, and CI has a container to itself.
 */
export async function takePlace({ alone = ALONE, places = PLACES, wait = true, patience = 30 * 60_000, poll = 2000, env = process.env, log = console.error } = {}) {
  if (env[HELD] || env.CI || env.FORGEJO_ACTIONS) return () => {};
  const started = Date.now();
  for (let told = false; ; await sleep(poll)) {
    let blocker = await holder(alone);
    if (!blocker) {
      for (const port of places) {
        const server = await listen(port);
        if (!server) continue;
        env[HELD] = 'shared';
        if (told) log(`Started after ${Math.round((Date.now() - started) / 1000)} s.`);
        return () => { delete env[HELD]; server.close(); };
      }
      blocker = (await Promise.all(places.map(holder))).filter(Boolean).join(' and ') || 'a run that has just finished';
    }
    if (!wait) throw new Error(`The computer is busy with ${blocker}.`);
    if (Date.now() - started > patience) throw new Error(`Gave up waiting for ${blocker}.`);
    if (!told) log(`Waiting for ${blocker}.`);
    told = true;
  }
}
