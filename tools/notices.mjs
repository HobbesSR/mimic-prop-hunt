// Writes THIRD-PARTY-NOTICES.txt, the licences of everything the built game carries to a player.
//
//   npm run notices                  write it again
//   node tools/notices.mjs --check   fail if it is out of date or a dependency is undeclared
//
// docs/21.1-licences.md says when to change the lists below.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n').trim();
export const NOTICES = 'THIRD-PARTY-NOTICES.txt';

/** Third-party code inside web/dist. `npm` or `crate` names the package it comes from. */
const SHIPPED = [
  { name: 'three.js', npm: 'three', inside: 'main.js, testbed.js', license: 'MIT', source: 'https://github.com/mrdoob/three.js', texts: ['node_modules/three/LICENSE'] },
  {
    name: 'The Rust standard library, and the dlmalloc crate it allocates with', inside: 'mimic.wasm',
    license: 'Apache-2.0, chosen from "MIT OR Apache-2.0"', source: 'https://github.com/rust-lang/rust and https://github.com/alexcrichton/dlmalloc-rs',
    texts: ['tools/third-party/apache-2.0.txt'],
  },
  { name: 'Unicode data in the Rust standard library', inside: 'mimic.wasm', license: 'Unicode-3.0', source: 'https://www.unicode.org', texts: ['tools/third-party/unicode-3.0.txt'] },
  { name: 'libm, the Rust compiler\'s maths routines', inside: 'mimic.wasm', license: 'MIT, with notices for the works it derives from', source: 'https://github.com/rust-lang/compiler-builtins', texts: ['tools/third-party/libm.txt', 'tools/third-party/sun-msun.txt'] },
];
/** Installed from npm by whoever runs the project, and never passed on by it. */
const NOT_SHIPPED = { ws: 'runs in the server', esbuild: 'builds the client', 'playwright-core': 'drives the browser tests' };

/** Refuse to bundle a package whose licence nobody has recorded. `files` are esbuild's inputs. */
export function checkBundled(files) {
  const packages = new Set(files.map((f) => f.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean));
  const unknown = [...packages].filter((p) => !SHIPPED.some((s) => s.npm === p));
  if (unknown.length) throw new Error(`The client bundles ${unknown.join(', ')}, which tools/notices.mjs does not list as shipped. See docs/21.1-licences.md.`);
}

function render() {
  const rule = '='.repeat(80);
  const entries = SHIPPED.map((s) => {
    const version = s.npm ? ` ${JSON.parse(read(`node_modules/${s.npm}/package.json`)).version}` : '';
    return `${rule}\n${s.name}${version}\nIn: ${s.inside}\nLicence: ${s.license}\nSource: ${s.source}\n${rule}\n\n${s.texts.map(read).join('\n\n')}\n`;
  });
  return `Mimic Hunt's own code is under the MIT licence in LICENSE. The built game also carries the\nthird-party code below, under these licences.\n\n${entries.join('\n\n')}`;
}

function check() {
  const problems = [];
  const { dependencies, devDependencies } = JSON.parse(read('package.json'));
  const installed = Object.keys({ ...dependencies, ...devDependencies });
  const known = [...SHIPPED.map((s) => s.npm).filter(Boolean), ...Object.keys(NOT_SHIPPED)];
  for (const p of installed) if (!known.includes(p)) problems.push(`package.json depends on ${p}, which tools/notices.mjs does not list`);
  for (const p of known) if (!installed.includes(p)) problems.push(`tools/notices.mjs lists ${p}, which package.json no longer uses`);
  for (const [, crate] of read('core/Cargo.lock').matchAll(/^name = "([^"]+)"/gm)) {
    if (crate !== 'mimic-core' && !SHIPPED.some((s) => s.crate === crate)) problems.push(`core/Cargo.lock has the crate ${crate}, which tools/notices.mjs does not list`);
  }
  let written = '';
  try { written = read(NOTICES); } catch { /* Reported as out of date. */ }
  if (written !== render().trim()) problems.push(`${NOTICES} is out of date. Run: npm run notices`);
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const problems = check();
    for (const p of problems) console.log(p);
    process.exitCode = problems.length ? 1 : 0;
  } else {
    writeFileSync(path.join(root, NOTICES), render());
    console.log(`Wrote ${NOTICES}.`);
  }
}
