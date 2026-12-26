// Every test, with the slow suites side by side:
//
//   npm test                      all of them
//   npm test -- core browser      only the suites named
//   npm test -- --built core      without building first, to run beside another
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (name, command, args) => new Promise((done) => {
  const started = Date.now();
  let text = '';
  const p = spawn(command, args, { cwd: root });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { text += d; });
  p.on('error', (e) => done({ name, ok: false, text: e.message }));
  p.on('close', (code) => done({ name, ok: code === 0, text, seconds: ((Date.now() - started) / 1000).toFixed(1) }));
});

const node = (file) => [process.execPath, ['--test', `tests/${file}.test.mjs`]];
// A browser and a server for each file, a few at a time.
const browser = [process.execPath, ['--test', '--test-concurrency=6', 'tests/browser/*.test.mjs']];
const suites = {
  rules: ['cargo', ['test', '--release', '--tests', '--manifest-path', 'core/Cargo.toml']],
  // A second build with overflow checks and debug assertions on.
  'rules-debug': ['cargo', ['test', '--tests', '--manifest-path', 'core/Cargo.toml']],
  ...Object.fromEntries(['core', 'first-shift', 'stage', 'honours', 'score', 'record', 'pace', 'grounding', 'art', 'morph', 'crew', 'waymarks', 'struggle'].map((f) => [f, node(f)])),
  browser,
  licences: [process.execPath, ['tools/notices.mjs', '--check']],
  docs: [process.execPath, ['tools/docs.mjs', '--check']],
  server: node('server'),
};
const args = process.argv.slice(2), wanted = args.filter((a) => a !== '--built'), unknown = wanted.filter((name) => !suites[name]);
if (unknown.length) {
  console.error(`There is no suite called ${unknown.join(' or ')}. There are: ${Object.keys(suites).join(' ')}`);
  process.exit(1);
}
const names = Object.keys(suites).filter((name) => !wanted.length || wanted.includes(name));
if (!args.includes('--built')) await build();
const results = await Promise.all(names.filter((name) => name !== 'server').map((name) => run(name, ...suites[name])));
// The socket tests send real-time input packets against a wall clock.
// Give them their own turn after the browsers and native workers exit.
if (names.includes('server')) results.push(await run('server', ...suites.server));
for (const r of results) {
  console.log(`${r.ok ? 'passed' : 'FAILED'}  ${r.name}  ${r.seconds ?? 0} s  ${r.text.match(/skipped [1-9].*/)?.[0] ?? ''}`);
  if (!r.ok) console.log(r.text.split('\n').filter((l) => !/^\s+(duration_ms|type:)/.test(l)).slice(-60).join('\n'));
}
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
