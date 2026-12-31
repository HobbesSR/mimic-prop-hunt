// Capture the named entries from art/stories.json with their listed rules.
// Run after a build: node tools/record-stories.mjs 3349768689
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { strict as assert } from 'node:assert';
import { loadCore, VERSION } from '../web/src/core.js';
import { cutFilm } from '../web/src/footage.js';
import { features } from '../web/src/screening.js';
import { locations, readFilm } from '../web/src/film-file.js';

function pack(game, { report, finalFrame, takes }) {
  const { seed, miners, mimics, awake } = game;
  const chapters = takes.map(({ cut, slot, hunter, frames }) => ({
    cut, slot, hunter: hunter?.slot ?? null, count: frames.length,
  }));
  const header = Buffer.from(JSON.stringify({ format: 1, version: VERSION, seed, miners, mimics, awake, chapters }));
  const rows = [];
  function add(data) {
    const count = Buffer.alloc(4);
    count.writeUInt32LE(data.byteLength / 4);
    rows.push(count, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  }
  add(Buffer.concat([header, Buffer.alloc((4 - header.length % 4) % 4, 32)]));
  for (const which of locations) add(game.table(which));
  add(report);
  add(finalFrame);
  for (const take of takes) {
    for (const frame of take.frames) add(frame);
    if (take.hunter) for (const frame of take.hunter.frames) add(frame);
  }
  return gzipSync(Buffer.concat(rows), { level: 9 });
}

const selected = process.argv.slice(2).map(id => {
  const feature = features.find(f => String(f.seed) === id);
  if (!feature) throw new Error('Unknown film seed ' + id);
  return feature;
});
if (!selected.length) throw new Error('Supply the seed of each film to record from art/stories.json.');
const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
for (const { seed, miners, mimics, awake, recording, cover, title } of selected) {
  assert.ok(Number.isInteger(awake), `Set awake in art/stories.json for ${title}`);
  const game = core.recordedGame(seed, miners, mimics, awake);
  try {
    const film = await cutFilm(core, { game });
    if (!film.takes[cover]) throw new Error('Choose a cover for ' + title);
    const data = pack(game, film);
    const bytes = gunzipSync(data);
    const copy = readFilm(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), game);
    assert.deepEqual(copy.report, film.report);
    assert.deepEqual(copy.finalFrame, film.finalFrame);
    for (const [i, take] of film.takes.entries()) {
      assert.deepEqual(copy.takes[i].frames, take.frames);
      assert.deepEqual(copy.takes[i].hunter, take.hunter);
    }
    await writeFile(new URL('../web/' + recording, import.meta.url), data);
    console.log(title, data.length, 'bytes', film.takes.map(t => t.cut.title).join(' / '));
  } finally {
    game.free();
  }
}
