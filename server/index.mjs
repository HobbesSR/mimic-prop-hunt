// Serves web/dist and hosts multiplayer rooms.
//
//   PORT=8080     where to listen, from the environment or an .env.local beside package.json
//   --lan         accept other computers, not just this one
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { WebSocketServer } from 'ws';
import { loadCore } from '../web/src/core.js';
import { Rooms } from './rooms.mjs';

const dist = fileURLToPath(new URL('../web/dist/', import.meta.url));
const readCore = async () => loadCore(await readFile(path.join(dist, 'mimic.wasm')));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.webm': 'video/webm', '.wav': 'audio/wav',
};

export async function serve({ port = 8080, lan = false, log = console.log, ride } = {}) {
  const core = await readCore();
  const http = createServer(async (req, res) => {
    let file;
    try { file = path.join(dist, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))); } catch { res.writeHead(400).end(); return; }
    if (file.endsWith(path.sep)) file += 'index.html';
    const notFound = () => res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    const info = file.startsWith(dist) && await stat(file).catch(() => null);
    if (res.destroyed) return;
    if (!info?.isFile() || (req.method !== 'GET' && req.method !== 'HEAD')) return notFound();
    const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-cache' };
    if (req.method === 'HEAD') return res.writeHead(200, headers).end();

    // A rebuild can remove the file after stat. Wait for open before promising it.
    const source = createReadStream(file);
    res.once('close', () => source.destroy());
    source.once('error', () => {
      if (res.headersSent) res.destroy();
      else if (!res.destroyed) notFound();
    });
    source.once('open', () => {
      if (res.destroyed) return;
      res.writeHead(200, headers);
      source.pipe(res, { end: false });
    });
    source.once('end', () => {
      // A file truncated during a copy can end early without a read error.
      if (source.bytesRead !== info.size) res.destroy();
      else res.end();
    });
  });
  await new Promise((done, fail) => http.once('error', fail).listen(port, lan ? '0.0.0.0' : '127.0.0.1', done));
  const at = http.address().port;
  const urls = lan ? Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${at}`) : [];
  const rooms = new Rooms(core, { urls, log, ride });
  // A page on another site must not be able to drive a player's game server.
  const sockets = new WebSocketServer({
    server: http, path: '/play', maxPayload: 8 * 1024,
    verifyClient: ({ origin, req }) => !origin || URL.canParse(origin) && new URL(origin).host === req.headers.host,
  });
  sockets.on('connection', (socket) => rooms.connect(socket));
  log(`Mimic Hunt is at http://localhost:${at}`);
  for (const u of urls) log(`On your network: ${u}`);
  return {
    port: at,
    rooms,
    // Dev rebuilds affect the next round. Live games retain their own WASM instance.
    async reloadCore() { rooms.core = await readCore(); },
    close() {
      rooms.close();
      for (const c of sockets.clients) c.terminate();
      sockets.close();
      http.closeAllConnections();
      return new Promise((done) => http.close(done));
    },
  };
}

const local = fileURLToPath(new URL('../.env.local', import.meta.url));
/** Each agent's worktree names its own port in the file (docs/34). The environment wins. */
export const portFrom = (env, file) => Number(env.PORT ?? (existsSync(file) ? parseEnv(readFileSync(file, 'utf8')).PORT : undefined) ?? 8080);

export async function host() {
  const port = portFrom(process.env, local);
  try {
    return await serve({ port, lan: process.argv.includes('--lan') });
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is taken. Set PORT to another one.` : error.message);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await host();
