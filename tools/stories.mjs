// Rank playable bot shifts with the same WebAssembly build and editor as the browser.
import { readFile } from 'node:fs/promises';
import { DESCENT_STEPS, decode, loadCore, readReport } from '../web/src/core.js';
import { castNames } from '../web/src/cast.js';
import { highlights } from '../web/src/stories.js';
import { finishBots } from '../web/src/footage.js';
import { clock } from '../web/src/honours.js';
import { mineName } from '../web/src/record.js';

const [count = 20, start = 0, miners = 4, mimics = 3] = process.argv.slice(2).map(Number);
if (![count, start, miners, mimics].every(Number.isSafeInteger) || count < 1 || start < 0 || start + count > 542363
  || miners < 1 || miners > 8 || mimics < 1 || mimics > 4) {
  throw new Error('Expected count, start index, miners and mimics. Choose indices 0–542362, 1–8 miners and 1–4 mimics.');
}
const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const results = [];
for (let i = start; i < start + count; i++) {
  const seed = i * 7919 + 13;
  const game = core.newGame(seed, miners, mimics);
  try {
    game.descend(DESCENT_STEPS);
    const data = await finishBots(game);
    if (!data) {
      console.warn(`Skipping #${i} · ${mineName(seed)} · still playing at the film limit.`);
      continue;
    }
    const cuts = highlights(readReport(data), castNames(decode(game.snapshot(0)).actors));
    const score = cuts.reduce((sum, cut) => sum + cut.score, 0);
    results.push({ i, seed, score, cuts });
    results.sort((a, b) => b.score - a.score);
    if (results.length > 8) results.pop();
  } finally {
    game.free();
  }
}
for (const { i, seed, cuts, score } of results) {
  console.log(`#${i} · ${mineName(seed)} · ${Math.round(score)} · ?story=${seed}&miners=${miners}&mimics=${mimics}`);
  for (const c of cuts) console.log(`  ${clock(c.time)}  ${c.title} · ${c.lead} ${c.result}`);
}
