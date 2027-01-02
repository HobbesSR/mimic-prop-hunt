// Builds the Rust core to WASM and bundles the client into web/dist.
//
//   node tools/build.mjs            build once
//   node tools/build.mjs --serve    build, then host the game
//   node tools/build.mjs --watch    rebuild as sources change
//   node tools/build.mjs --measure  include the live laptop check on ?debug pages
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, unlinkSync, watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { NOTICES, checkBundled } from './notices.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const at = (...p) => path.join(root, ...p);
const dist = at('web/dist');
const pages = ['index.html', 'style.css', 'testbed.html'];

function buildCore() {
  const run = spawnSync('cargo', ['build', '--release', '--lib', '--target', 'wasm32-unknown-unknown'], { cwd: at('core'), stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' });
  if (run.error) throw new Error(`Cannot run cargo (${run.error.message}). Install Rust from https://rustup.rs.`);
  if (run.status !== 0) {
    const hint = /can't find crate for `(core|std)`|target may not be installed/.test(run.stderr) ? '\nRun: rustup target add wasm32-unknown-unknown' : '';
    throw new Error(`The core did not build:\n${run.stderr}${hint}`);
  }
  mkdirSync(dist, { recursive: true });
  copyFileSync(at('core/target/wasm32-unknown-unknown/release/mimic_core.wasm'), path.join(dist, 'mimic.wasm'));
}

function assets(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(glb|svg|webp|webm|wav|film)$/.test(entry.name))
    .map(entry => entry.name);
}

function copyStatic() {
  for (const file of pages) copyFileSync(at('web', file), path.join(dist, file));
  const source = at('web/assets'), target = path.join(dist, 'assets');
  const files = new Set(assets(source));
  mkdirSync(target, { recursive: true });
  // Clear the old spelling first for case-only renames on Windows.
  for (const file of assets(target)) {
    if (!files.has(file)) unlinkSync(path.join(target, file));
  }
  for (const file of files) copyFileSync(path.join(source, file), path.join(target, file));
  // Whoever receives the game receives the licences with it.
  for (const file of ['LICENSE', NOTICES]) copyFileSync(at(file), path.join(dist, file.replace(/^LICENSE$/, 'LICENSE.txt')));
}

const bundle = {
  // The game, and the page for looking at one thing at a time without playing it.
  entryPoints: { main: at('web/src/main.js'), testbed: at('web/src/testbed/main.js') },
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outdir: dist,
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
  if (flags.has('--measure')) {
    const revision = spawnSync('git', ['describe', '--always', '--dirty', '--exclude=*'], { cwd: root, encoding: 'utf8' });
    bundle.entryPoints.main = at('web/src/laptop.js');
    bundle.define = { MEASURED_BUILD: JSON.stringify(revision.stdout?.trim() || 'unknown commit') };
    console.log('Open /?debug&power=mains&seed=7 or /?debug&power=battery&seed=7. Play solo and press F8 to save the readings.');
  }
  try {
    await build();
    console.log('Built web/dist.');
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  let server;
  if (flags.has('--serve')) {
    const { host } = await import('../server/index.mjs');
    server = await host();
  }
  if (flags.has('--watch')) {
    const context = await esbuild.context(bundle);
    await context.watch();
    let timer;
    // A Blender export writes both the Rust plan and a GLB. Coalesce events
    // without letting one half of the export cancel the other.
    let coreChanged = false;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          if (coreChanged) buildCore();
          copyStatic();
          if (coreChanged) {
            coreChanged = false;
            await server?.reloadCore();
          }
          console.log('Rebuilt.');
        } catch (error) { console.error(error.message); }
      }, 150);
    };
    watch(at('core/src'), { recursive: true }, () => { coreChanged = true; again(); });
    watch(at('web'), (_, name) => { if (!name || pages.includes(name)) again(); });
    watch(at('web/assets'), again);
  }
}
