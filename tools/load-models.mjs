// Geometry tests and probes use the same GLB decoder as the browser.
import { readFile } from 'node:fs/promises';
import { loadModels } from '../web/src/gfx/models.js';

await loadModels(async file => {
  const bytes = await readFile(new URL('../web/assets/' + file, import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
});
