// Builds the Rust core to WASM and bundles the client into web/dist.
//
//   node tools/build.mjs            build once
//   node tools/build.mjs --serve    build, then host the game
//   node tools/build.mjs --watch    rebuild as sources change
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { NOTICES, checkBundled } from './notices.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const at = (...p) => path.join(root, ...p);
const dist = at('web/dist');

export function buildCore() {
  const run = spawnSync('cargo', ['build', '--release', '--lib', '--target', 'wasm32-unknown-unknown'], { cwd: at('core'), stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' });
  if (run.error) throw new Error(`Cannot run cargo (${run.error.message}). Install Rust from https://rustup.rs.`);
  if (run.status !== 0) {
    const hint = /can't find crate for `(core|std)`|target may not be installed/.test(run.stderr) ? '\nRun: rustup target add wasm32-unknown-unknown' : '';
    throw new Error(`The core did not build:\n${run.stderr}${hint}`);
  }
  mkdirSync(dist, { recursive: true });
  copyFileSync(at('core/target/wasm32-unknown-unknown/release/mimic_core.wasm'), path.join(dist, 'mimic.wasm'));
}

function copyStatic() {
  for (const file of ['index.html', 'style.css']) copyFileSync(at('web', file), path.join(dist, file));
  mkdirSync(path.join(dist, 'assets'), { recursive: true });
  for (const file of readdirSync(at('web/assets'))) {
    if (/\.(glb|svg)$/.test(file)) copyFileSync(at('web/assets', file), path.join(dist, 'assets', file));
  }
  // Whoever receives the game receives the licences with it.
  for (const file of ['LICENSE', NOTICES]) copyFileSync(at(file), path.join(dist, file.replace(/^LICENSE$/, 'LICENSE.txt')));
}

const bundle = {
  entryPoints: [at('web/src/main.js')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: path.join(dist, 'main.js'),
  sourcemap: true,
  logLevel: 'warning',
};

export async function build() {
  buildCore();
  copyStatic();
  const { metafile } = await esbuild.build({ ...bundle, minify: true, metafile: true });
  checkBundled(Object.keys(metafile.inputs));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flags = new Set(process.argv.slice(2));
  try {
    await build();
    console.log('Built web/dist.');
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (flags.has('--watch')) {
    const context = await esbuild.context(bundle);
    await context.watch();
    let timer;
    const again = (what) => () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        try { what(); console.log('Rebuilt.'); } catch (error) { console.error(error.message); }
      }, 150);
    };
    watch(at('core/src'), again(buildCore));
    watch(at('web'), again(copyStatic));
    watch(at('web/assets'), again(copyStatic));
  }
  if (flags.has('--serve')) await import('../server/index.mjs');
}
