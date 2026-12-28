// The numbered documentation, a piece at a time, so that nobody has to load all of it.
//
//   npm run docs                             the tree, with the rough cost of each document in tokens
//   npm run docs -- 14.2                     one document
//   npm run docs -- 22.2#snapshot-layout     one section
//   npm run docs -- --check                  fail on anything that would mislead a reader
//
// docs/33-maintenance.md has the rules this enforces. The link and heading handling is adapted from
// the sibling project astra_test (MIT, same author).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const docs = path.join(root, 'docs');
const NAME = /^(\d+(?:\.\d+)*)-[a-z0-9-]+\.md$/;
/** Characters. A document past this is loading things its reader did not come for. */
const LIMIT = 8000;
const ENTRY_LIMIT = 5000;
/** Names that belong to Forgejo's tools and to Git, which the workflow documents may use and our code never will. */
const ELSEWHERE = new Set(['list_assigned_issues', 'assign_issue', 'create_pull_request', 'list_pull_requests', 'get_issue_details', 'get_pull_request_diff',
  'submit_pull_request_review', 'create_comment', 'attach_files', 'APPROVED', 'REQUEST_CHANGES', 'COMMENT', 'gh']);

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const order = (a, b) => {
  const [x, y] = [a, b].map((n) => n.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return (x[i] ?? -1) - (y[i] ?? -1);
  return 0;
};

/** Every numbered document, in order. `51.10` follows `51.9`. */
function load() {
  return readdirSync(docs).filter((f) => NAME.test(f)).map((file) => {
    const text = read(path.join(docs, file)), number = file.match(NAME)[1];
    return { file, number, text, title: text.split('\n')[0].replace(/^# [\d.]+\s*/, ''), parent: number.includes('.') ? number.slice(0, number.lastIndexOf('.')) : null };
  }).sort((a, b) => order(a.number, b.number));
}

/** Lines with fenced code blanked, so that nothing inside a fence counts as a heading or a link. */
function visible(text) {
  let fence = false;
  return text.split('\n').map((line) => {
    if (/^ {0,3}(```|~~~)/.test(line)) { fence = !fence; return ''; }
    return fence ? '' : line;
  });
}

/** GitHub's heading slug. */
const slug = (heading) => heading.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').replace(/ /g, '-');
function headings(text) {
  const seen = new Map();
  return visible(text).flatMap((line, index) => {
    const h = /^(#{1,6}) +(.*?)\s*$/.exec(line);
    if (!h) return [];
    const base = slug(h[2]), n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return [{ id: n ? `${base}-${n}` : base, level: h[1].length, index }];
  });
}

/** From a heading to the next at its level or above. */
function section(text, id) {
  const all = headings(text), at = all.findIndex((h) => h.id === id.toLowerCase());
  if (at < 0) return null;
  const end = all.slice(at + 1).find((h) => h.level <= all[at].level)?.index;
  return text.split('\n').slice(all[at].index, end).join('\n').trimEnd();
}

function print(targets) {
  const all = load();
  for (const target of targets) {
    const [number, id] = target.split('#');
    const doc = all.find((d) => d.number === number);
    if (!doc) { console.error(`There is no document ${number}. Run npm run docs for the tree.`); process.exitCode = 1; continue; }
    const text = id ? section(doc.text, id) : doc.text.trimEnd();
    if (text === null) {
      console.error(`${number} has no heading #${id}. It has: ${headings(doc.text).slice(1).map((h) => `#${h.id}`).join(' ')}`);
      process.exitCode = 1;
    } else console.log(text);
  }
}

function tree() {
  const all = load(), cost = (d) => Math.round(d.text.length / 40) * 10;
  for (const d of all) {
    const depth = d.number.split('.').length - 1;
    console.log(`${`${'  '.repeat(depth)}${d.number}`.padEnd(8)}${d.title.padEnd(44)}${String(cost(d)).padStart(6)} tokens`);
  }
  console.log(`${''.padEnd(8)}${'All of it. Read what your task needs'.padEnd(44)}${String(all.reduce((n, d) => n + cost(d), 0)).padStart(6)} tokens`);
}

// ---- Checking ----

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** Every word in the code, and every source file's name, to check that what a document names is still there. */
function vocabulary() {
  const files = ['core/src', 'core/tests', 'core/examples', 'web/src', 'server', 'tests', 'tools'].flatMap((d) => walk(path.join(root, d)));
  const text = [...files.filter((f) => /\.(rs|m?js)$/.test(f) && !f.endsWith('docs.mjs')), ...['package.json', 'web/index.html', 'web/style.css'].map((f) => path.join(root, f))].map(read).join('\n');
  return { text, words: new Set([...text.match(/[A-Za-z_][A-Za-z0-9_]*/g), ...files.map((f) => path.basename(f).split('.')[0])]) };
}

function check() {
  const problems = [], all = load(), code = vocabulary();
  const numbered = new Map(all.map((d) => [d.number, d]));
  const say = (file, line, what) => problems.push(`${file}${line ? `:${line}` : ''}  ${what}`);

  for (const f of readdirSync(docs)) if (!NAME.test(f) && f !== 'archive') say(`docs/${f}`, 0, 'is not named <number>-<topic>.md');
  if (numbered.size !== all.length) say('docs', 0, 'two documents share a number');
  const links = (from, to) => from.text.includes(`](${to.file})`);
  for (const d of all) {
    const name = `docs/${d.file}`;
    if (!d.text.startsWith(`# ${d.number}. `)) say(name, 1, `the first heading should start "# ${d.number}. "`);
    if (d.number === '00') continue;
    const parent = d.parent ? numbered.get(d.parent) : numbered.get('00');
    if (!parent) { say(name, 0, `has no parent ${d.parent}`); continue; }
    if (!links(parent, d)) say(`docs/${parent.file}`, 0, `does not list ${d.number}`);
    if (d.parent && !links(d, parent)) say(name, 0, `does not link back to ${d.parent}`);
  }

  const pages = [...all.map((d) => ({ name: `docs/${d.file}`, text: d.text })), ...['AGENTS.md', 'CONTRIBUTING.md', 'README.md'].map((name) => ({ name, text: read(path.join(root, name)) }))];
  for (const { name, text } of pages) {
    const limit = name === 'AGENTS.md' || name.startsWith('docs/00-') ? ENTRY_LIMIT : LIMIT;
    if (text.length > limit) say(name, 0, `is ${text.length} characters, over the limit of ${limit}. Split it (docs/33-maintenance.md)`);
    visible(text).forEach((line, i) => {
      // The designer's words are a record, whatever they mention.
      if (line.startsWith('>')) return;
      for (const [, target] of line.replace(/`[^`]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^[a-z]+:/i.test(target)) continue;
        const [to, id] = target.split('#');
        const file = to ? path.resolve(root, path.dirname(name), to) : path.join(root, name);
        if (!existsSync(file)) say(name, i + 1, `links to ${target}, which does not exist`);
        else if (id && !headings(read(file)).some((h) => h.id === id)) say(name, i + 1, `links to ${target}, but there is no such heading`);
      }
      for (const [, span] of line.matchAll(/`([^`]+)`/g)) {
        if (/^(art|core|web|server|tests|tools|docs|media|mimic_hunt)\/[\w./-]*$/.test(span)) {
          // The build makes web/dist, so it may not be there yet.
          if (!/^web\/dist\/?$/.test(span) && !existsSync(path.join(root, span))) say(name, i + 1, `names ${span}, which does not exist`);
        } else if (/^(fn|struct|enum|mod) \w+$/.test(span)) {
          if (!new RegExp(`\\b${span}\\b`).test(code.text)) say(name, i + 1, `names \`${span}\`, which is not in the code`);
        } else if (/^#?[A-Za-z_]\w*((::|\.)\w+)*(\(\))?$/.test(span) && !ELSEWHERE.has(span) && !existsSync(path.join(root, span))) {
          const gone = span.match(/[A-Za-z_]\w*/g).find((w) => !code.words.has(w));
          if (gone && !/\.(rs|m?js|md|html|css|txt|json|lock|wasm)$/.test(span)) say(name, i + 1, `names \`${span}\`, but "${gone}" is not in the code`);
        }
      }
    });
  }
  for (const p of problems) console.log(p);
  console.log(`${problems.length} problem${problems.length === 1 ? '' : 's'} in ${pages.length} documents`);
  process.exitCode = problems.length ? 1 : 0;
}

const args = process.argv.slice(2);
if (args.includes('--check')) check();
else if (args.length) print(args);
else if (statSync(docs).isDirectory()) tree();
