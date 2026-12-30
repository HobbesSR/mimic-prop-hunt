// Every test, with the slow suites side by side:
//
//   npm test                      all of them
//   npm test -- core browser      only the suites named
//   npm test -- --built core      without building first, to run beside another
//   npm test -- --no-wait         fail at once if the computer is busy with other test runs
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';
import { takePlace } from './machine-lock.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (name, command, args, options) => new Promise((done) => {
  const started = Date.now();
  let text = '';
  const p = spawn(command, args, { cwd: root, ...options });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { text += d; });
  p.on('error', (e) => done({ name, ok: false, text: e.message }));
  p.on('close', (code) => done({ name, ok: code === 0, text, seconds: ((Date.now() - started) / 1000).toFixed(1) }));
});

/** Cargo runs a crate's test programs one after another. They share nothing, so build them all and then start them together. */
async function rust(name, ...profile) {
  const started = Date.now();
  const built = await run(name, 'cargo', ['test', ...profile, '--tests', '--no-run', '--message-format=json-render-diagnostics', '--manifest-path', 'core/Cargo.toml']);
  if (!built.ok) return built;
  const programs = built.text.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).filter((m) => m.executable && m.profile.test);
  if (!programs.length) return { ...built, ok: false, text: `Cargo named no test programs.\n${built.text}` };
  const threads = `--test-threads=${Math.max(2, availableParallelism() >> 2)}`;
  const ran = await Promise.all(programs.map((m) => run(m.target.name, m.executable, [threads], { cwd: `${root}core` })));
  return { name, ok: ran.every((r) => r.ok), text: ran.filter((r) => !r.ok).map((r) => `${r.name}\n${r.text}`).join('\n'), seconds: ((Date.now() - started) / 1000).toFixed(1) };
}

const node = (file) => [process.execPath, ['--test', `tests/${file}.test.mjs`]];
// A browser and a server for each file, a few at a time.
const browser = [process.execPath, ['--test', '--test-concurrency=6', 'tests/browser/*.test.mjs']];
const suites = {
  rules: (name) => rust(name, '--release'),
  // A second build with overflow checks and debug assertions on.
  'rules-debug': (name) => rust(name),
  // A few mines of the survey, so that it cannot go stale unseen.
  routes: ['cargo', ['run', '--release', '--manifest-path', 'core/Cargo.toml', '--example', 'routes', '--', '24', '0']],
  ...Object.fromEntries(['core', 'first-shift', 'stage', 'honours', 'score', 'record', 'pace', 'grounding', 'art', 'morph', 'crew', 'waymarks', 'struggle', 'showcase', 'private'].map((f) => [f, node(f)])),
  browser,
  licences: [process.execPath, ['tools/notices.mjs', '--check']],
  docs: [process.execPath, ['tools/docs.mjs', '--check']],
  identity: node('identity'),
  server: node('server'),
};
const args = process.argv.slice(2), wanted = args.filter((a) => a !== '--built' && a !== '--no-wait');
const unknown = wanted.filter((name) => !Object.hasOwn(suites, name));
if (unknown.length) {
  console.error(`There is no suite called ${unknown.join(' or ')}. There are: ${Object.keys(suites).join(' ')}`);
  process.exit(1);
}
const names = Object.keys(suites).filter((name) => !wanted.length || wanted.includes(name));
// These read the source alone and use next to no CPU, so on their own they neither build nor wait.
const light = ['licences', 'docs', 'identity'], heavy = names.some((name) => !light.includes(name));
if (heavy) {
  try { await takePlace({ wait: !args.includes('--no-wait') }); } catch (e) { console.error(e.message); process.exit(1); }
}
if (heavy && !args.includes('--built')) await build();
const start = (name) => (typeof suites[name] === 'function' ? suites[name](name) : run(name, ...suites[name]));
const results = await Promise.all(names.filter((name) => name !== 'server').map(start));
// The socket tests send real-time input packets against a wall clock.
// Give them their own turn after the browsers and native workers exit.
if (names.includes('server')) results.push(await start('server'));
for (const r of results) {
  console.log(`${r.ok ? 'passed' : 'FAILED'}  ${r.name}  ${r.seconds ?? 0} s  ${r.text.match(/skipped [1-9].*/)?.[0] ?? ''}`);
  if (!r.ok) console.log(r.text.split('\n').filter((l) => !/^\s+(duration_ms|type:)/.test(l)).slice(-60).join('\n'));
}
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
