// Selected bot shifts. The cameras still run in the game. Only the
// witnessed snapshots and the edit are frozen. See tools/record-stories.mjs.
import { VERSION, snapshotTime } from './core.js';

// The marks that a hand or a camera can be pointing at: props, stations and veins.
export const locations = [2, 3, 4];

export async function loadFilm(file, game, signal) {
  const response = await fetch(file, { signal });
  if (!response.ok) throw new Error('The recording could not be loaded.');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  signal.throwIfAborted();
  return readFilm(buffer, game);
}

/** A padded UTF-8 edit followed by length-prefixed rows. All lengths
 * count 32-bit words. Each frame is a view into the same buffer. */
export function readFilm(buffer, game) {
  const mismatch = 'This recording needs a different version of the mine.';
  const incomplete = 'This recording is incomplete.';
  const words = new Uint32Array(buffer);
  let cursor = 0;
  function row() {
    const length = words[cursor++];
    if (!length || cursor + length > words.length) throw new Error(incomplete);
    const data = new Float32Array(buffer, cursor * 4, length);
    cursor += length;
    return data;
  }

  const header = JSON.parse(new TextDecoder().decode(row()));
  // 44 added an event. Later fields have defaults. 48 introduced private matches and 49 restores recorded rules.
  const compatible = header.version === VERSION || VERSION === 51 && [43, 44, 45, 46, 47, 48, 49, 50].includes(header.version);
  if (header.format !== 1 || !compatible || header.seed !== game.seed
    || header.miners !== game.miners || header.mimics !== game.mimics || header.awake !== game.awake) {
    throw new Error(mismatch);
  }
  for (const which of locations) {
    const current = game.table(which), recorded = row();
    if (current.length !== recorded.length || current.some((v, i) => v !== recorded[i])) throw new Error(mismatch);
  }
  function frame() {
    const data = row();
    // 50 reuses a repair queue field for the seconds left in the descent.
    if (header.version < 50) data[76] = 0;
    return data;
  }
  const report = row(), finalFrame = frame();
  const takes = header.chapters.map(({ cut, slot, hunter, count }) => {
    if (!Number.isInteger(count) || count < 1 || count > words.length - cursor) throw new Error(incomplete);
    const frames = Array.from({ length: count }, frame);
    const other = hunter === null ? null : { slot: hunter, frames: Array.from({ length: count }, frame) };
    if (snapshotTime(frames[0]) > cut.time || snapshotTime(frames.at(-1)) < cut.time) throw new Error(incomplete);
    return { cut, slot, frames, hunter: other };
  });
  if (!takes.length || cursor !== words.length) throw new Error(incomplete);
  return { report, finalFrame, takes };
}
