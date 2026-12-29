// One small set of signs for tools, for what they work on and for what is broken. The marks, the prompts,
// the plates in the mine and the plan all draw these, so a thing looks the same wherever you meet it.
//
// Drawn here, on a grid of 16. A stroke is a path and its width, and may end square. A path alone is filled.

import { INK } from './palette.js';
/** A cog, with a hole in it. */
function cog(teeth, out, root, hole, y = 8) {
  const at = (r, a) => `${(8 + r * Math.sin(a)).toFixed(2)} ${(y - r * Math.cos(a)).toFixed(2)}`, step = 2 * Math.PI / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    for (const [r, k] of [[root, -0.3], [out, -0.19], [out, 0.19], [root, 0.3]]) d += `${d ? 'L' : 'M'}${at(r, (i + k) * step)}`;
  }
  return `${d}ZM8 ${y - hole}a${hole} ${hole} 0 1 0 0 ${2 * hole}a${hole} ${hole} 0 1 0 0 ${-2 * hole}Z`;
}

const THIN = 1.5;
export const GLYPHS = {
  // Helmet and eye identify the two perspectives even with the colours turned off.
  miner: [['M1.9 7.3a6.1 6.1 0 0 1 12.2 0h1v4.6h-1.8l-1.6 2.5H4.3l-1.6-2.5H.9V7.3Z'],
    ['M8 4.1v.1', 3.3, 'back'], ['M4.7 8.9h6.6', 3.3, 'back']],
  mimic: [['M1 2.3 4.5 5C6 2.7 10 2.7 11.5 5L15 2.3l-1.4 7L10 14l-.6-3.2H6.6L6 14 2.4 9.3Z'],
    ['M3.8 7.3Q8 3.1 12.2 7.3Q8 11.6 3.8 7.3Z', 1.3, 'back'], ['M8 6.1v2.5', 1.6, 'back']],
  host: [['M8.6 5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0ZM1 14q0-4.7 4.8-4.7Q10.6 9.3 10.6 14Z'], ['M12.4 2.8v5.4M9.7 5.5h5.4', 1.6]],
  join: [['M8.4 1.6h5.8v12.8H8.4M1.2 8H10M6.4 4.4 10 8l-3.6 3.6', 1.65]],
  play: [['M4 1.7 14 8 4 14.3Z']],
  step: [['M2 2 11 8 2 14ZM11.5 2H14V14H11.5Z']],
  sequence: [['M1.5 2.5 8 8 1.5 13.5ZM8.5 2.5 15 8 8.5 13.5Z']],
  return: [['M6.8 2 1.5 7l5.3 5M2 7h9a3.5 3.5 0 0 1 0 7h-1', 1.7]],
  keys: [['M1 3.4h14v9.2H1Z', 1.4], ['M3.6 6h.1m2.8 0h.1m2.8 0h.1m2.8 0h.1M3.6 8.1h.1m2.8 0h.1m2.8 0h.1m2.8 0h.1M5.5 10.4h5', 1.25]],
  signs: [['M8 1.5V15', 1.6], ['M2 2h10l3 2.3-3 2.3H2ZM14 8H4l-3 2.3 3 2.3h10Z']],
  photo: [['M1.2 2.3h13.6v11.4H1.2Z', 1.45], ['M1.5 11.4 5 7.6l2.4 2.2 2.5-3.4L14.5 12H1.5ZM5 4.1a1.3 1.3 0 1 0 .01 0Z']],
  guide: [['M1.4 3Q5 1.8 8 4Q11 1.8 14.6 3v10Q11 11.8 8 14Q5 11.8 1.4 13ZM8 4V14', 1.5]],
  projector: [['M1 7.4h9.3v6.4H1ZM10.4 9.4 15 7v7l-4.6-2.4Z'],
    ['M5.8 4a2.1 2.1 0 1 1-4.2 0 2.1 2.1 0 0 1 4.2 0ZM11.1 4a2.1 2.1 0 1 1-4.2 0 2.1 2.1 0 0 1 4.2 0Z', 1.4]],
  wide: [['M5 2H1.3v3.7M11 2h3.7v3.7M5 14H1.3v-3.7M11 14h3.7v-3.7', 1.6], ['M4 5.5h8v5H4Z']],
  film: [['M1.4 2.2h13.2v11.6H1.4ZM4.6 2.2v11.6m6.8 0V2.2M2 6h2m8 0h2M2 10h2m8 0h2', 1.35], ['M6.5 5.5 10 8l-3.5 2.5Z']],
  pause: [['M3 2h3.5v12H3ZM9.5 2H13v12H9.5Z']],
  dice: [['M2 3.5Q2 2 3.5 2h9Q14 2 14 3.5v9Q14 14 12.5 14h-9Q2 14 2 12.5Z', 1.45],
    ['M5 5h.04M11 5h.04M8 8h.04M5 11h.04M11 11h.04', 2.35]],
  replay: [['M3.2 5A5.6 5.6 0 1 1 2.9 10M2 1.8v4h4', 1.8]],
  steer: [['M8 2.5A3.8 3.8 0 0 1 11.8 6.3v3.4a3.8 3.8 0 0 1-7.6 0V6.3A3.8 3.8 0 0 1 8 2.5ZM4.2 7.1h7.6M8 2.5v4.6', 1.05],
    ['M2.4 5.8L.55 8l1.85 2.2m11.2-4.4L15.45 8l-1.85 2.2', 1.1]],
  mouse: [['M8 1a5 5 0 0 1 5 5v4a5 5 0 0 1-10 0V6a5 5 0 0 1 5-5ZM3 7h10M8 1v6', 1.1]],
  rise: [['M8 14V2.5M2.8 7.4 8 2.2l5.2 5.2', 2.15]],
  trophy: [['M3.7 1.6h8.6v3.1q0 5-3.3 5.8V13h2.7v1.8H4.3V13H7v-2.5q-3.3-.8-3.3-5.8Z'],
    ['M4.6 3.3H1.3q0 4.5 4.5 4.9m5.6-4.9h3.3q0 4.5-4.5 4.9', THIN]],
  unknown: [['M4.3 5A3.7 3.5 0 1 1 10 7.8L8 9v1.3M8 13.8v.1', 2.25]],
  barred: [['M8 1.6a6.4 6.4 0 1 0 .01 0ZM3.7 3.7l8.6 8.6', 1.9]],
  skull: [['M2 7a6 6 0 0 1 12 0q0 3.5-3 4v3.3H5V11q-3-.5-3-4Z'],
    ['M5.4 6.1a1.55 1.55 0 1 0 .01 0ZM10.6 6.1a1.55 1.55 0 1 0 .01 0ZM7 14.5V12m2 0v2.5', 1.15, 'back']],
  walk: [['M2.4 7.6C1.2 3.5 2.5.8 4.4.8c1.9 0 2.3 2.8 2.1 5.8ZM3.2 9l3.6-.8v2.1q-2.7 1.8-3.6-1.3ZM9.5 10.6C9 6.5 10 4.2 12 4.4q3 .3 1.4 7.1ZM9.6 12.1l3.3.8q-1.2 3.2-3.5 1.4Z']],
  run: [['M10.6 1.1a1.6 1.6 0 1 0 .01 0Z'], ['M3 6.5 5.2 4.6 9 5.7 6.6 9l4.6 1.4 1.2 4M9 5.7l2.6 2L14.4 6M6.6 9l-2.3 3H1.6', 1.9]],
  servo: [['M.7 2.8h3.8L8.4 8l-3.9 5.2H.7L4.6 8Zm7 0h3.8L15.4 8l-3.9 5.2H7.7L11.6 8Z']],
  quiet: [['M1.2 6h2.4L8 2.5v11L3.6 10H1.2Z'], ['M11 6l3.6 4m0-4-3.6 4', 1.45]],
  plan: [['M1.4 3.7l4.4-2 4.4 2 4.4-2v10.6l-4.4 2-4.4-2-4.4 2ZM5.8 2.1v10m4.4-8.2V14', 1.5]],
  drop: [['M8 1.8V10M4.5 6.8 8 10.3l3.5-3.5M2 10.6v3.3h12v-3.3', 1.8]],
  rally: [['M3.1 2v12.5', 1.8], ['M3 2q3.2-1.8 6.1 0 2.1 1 5-.2v7.1Q11.3 10 9 9 6.2 7.3 3 9Z']],
  call: [['M2.4 2.8h11.2V15H2.4ZM1.2 1h13.6v1.8H1.2Z'], ['M5.6 5.2h4.8', 1.3, 'back'],
    ['M8 7.7a2.9 2.9 0 1 0 .01 0Z', 1.27, 'back'], ['M8 8v2.6L5.7 12M8 10.6l2.3 1.4', 1.17, 'back']],
  eye: [['M1 8Q8-1 15 8Q8 17 1 8Z', THIN], ['M8 5.6a2.4 2.4 0 1 0 .01 0Z']],
  wait: [['M8 2A6 6 0 1 0 8.01 2ZM8 4.5V8l2.7 1.5', THIN]],
  shade: [['M8.1 1.1a6.9 6.9 0 1 0 6.7 9.1A6.5 6.5 0 0 1 8.1 1.1Z']],
  target: [['M8 3a5 5 0 1 0 .01 0ZM8 1v4M1 8h4M8 11v4M11 8h4', THIN]],
  clear: [['M2 8l4.1 4.2L14 4', 2.1]],
  pinned: [['M3.6 5a4.4 4.4 0 0 1 8.8 0h.5v2.4l-2.1 2.3H5.2L3.1 7.4V5Z'],
    ['M8 3v.1', 2, 'back'], ['M5.6 6.2h4.8', 2.2, 'back'],
    ['M.7 3Q1.6 9.1 6 11L3.3 13Q-.6 10 .7 3ZM15.3 3q.8 10.4-11.4 12.3L1.7 14Q13 11.6 15.3 3ZM9.8 14.4l2.7-1.8 2.3 1.3-2.1 1.5Z']],
  bolt: [['M1 5.2h4.2v5.6h5.6V5.2H15', 1.8], ['M13.3 8.3h2v3h-2Z']],
  fuel: [['M3 3.6h6v10H3ZM4.2 5h3.6v2H4.2Z'], ['M1.6 14h8.8M9 8.2h1.2c2 .1.1 4 2.5 4 1 0 1.3-.9 1.3-2V5.1l-2-2.2', THIN]],
  scan: [['M1.8 5V2h3M11.2 2h3v3M14.2 11v3h-3M4.8 14h-3v-3M1.6 8H5l1.3-2.5L9 11l1.6-3h3.8', 1.6]],
  sonar: [['M2 8h.1', 2.8], ['M5.3 5.9a3 3 0 0 1 0 4.2M8 3.6a6 6 0 0 1 0 8.8M10.8 1.5a9 9 0 0 1 0 13', 1.6]],
  flare: [['M.8 12.9 7.7 5.4l3 3L3.3 15Z'], ['M6.6 6.7l2.7 2.6M3.8 9.9l2.3 2.3', 1, 'back'],
    ['M8.6 4.7 8.7.3l1.6 3L14.8.5l-2.5 4.6 3.3 1-4.2 1.1Z'], ['M5.7 4.1 4.2 2.6m7.9 6.9 2 1.1', 1.45]],
  // What a miner wears or holds. The silhouettes follow the things on the wall.
  wrench: [['M13.9 5.5A3.1 3.1 0 1 1 10.5 2.1', 2.3], ['M8.7 7.3 3 13', 3]],
  crimper: [['M4 1h2.5v2l-1 1L8 6l2.5-2-1-1V1H12l1 3.5-3.4 3.3h-3.2L3 4.5Z'],
    ['M6.9 7.6 4.1 14M9.1 7.6l2.8 6.4', 2.6], ['M8 7.5v.1', 1.65, 'back']],
  pipeTool: [['M2 2a2.2 2.2 0 0 0 2.6 3L2 8', 1.4], ['M6.5 13.5 10 2.5', 1], ['M11 2v2l1 1 1-1V2M12 5l-2 8M12 5l2 8', 1.4]],
  drill: [['M1 2.3h4.1V1.2h5.8v1.1H15v3h-2.1V4.2h-2v4.7H9.7v1.6H6.3V8.9H5.1V4.2h-2v1.1H1Z'],
    ['M7 10.1h2V14l-1 1.7L7 14Z'], ['M7 3.6h2', 1.25, 'back']],
  harness: [['M1.9 10V5.4L4.7 2h6.6L14 5.4V10M4.9 3.2v2.6L8 9l3.1-3.2V3.2', 1.72],
    ['M5.7.3h4.6V2H5.7ZM1 9h14v2.8H1ZM.6 12.8h4.2v2.1H.6ZM11.2 12.8h4.2v2.1h-4.2Z'],
    ['M7.4 10.3h1.2', 1.6, 'back']],
  kit: [['M5.4 5V3.1h5.2V5', 1.5], ['M1.8 5h12.4v3.2H9.6v-.7H6.4v.7H1.8Z'], ['M1.8 9.2h4.6v1h3.2v-1h4.6v4.4H1.8Z']],
  hand: [['M5 8.4V4.6M7 7.6V2.9M9 7.6V2.9M11 8.4V4.2M2.9 8.3 5 11', 1.6], ['M4.2 7.4h7.6v3.4a3.4 3.4 0 0 1-3.4 3.4h-.9a3.4 3.4 0 0 1-3.3-3.4Z']],
  // Where they are used.
  machine: [[cog(8, 7, 5.1, 2.1)]],
  leak: [['M.5 2h4.9L7 4.7 4.9 7.6H.5ZM15.5 2v5.6h-5.4L9 4.6 11.2 2Z'],
    ['M2.4 1.4v6.8M13.6 1.4v6.8', 1.8], ['M8 7.4q5.4 7.8 0 7.8t0-7.8Z']],
  collar: [['M.7 5.3q7.3-7 14.6 0v5.4q-7.3 6.8-14.6 0ZM2.9 5.5q5.1-4 10.2 0-5.1 3.6-10.2 0Z'],
    ['M5.6 11h4.8M3 7.5v4M13 7.5v4', 1.4, 'back']],
  valve: [['M8 1.8a6.2 6.2 0 1 1 0 12.4 6.2 6.2 0 1 1 0-12.4Z', 2.05],
    ['M2 8h12M5 2.8l6 10.4M11 2.8 5 13.2', 1.45]],
  bench: [['M1.4 10.5h13.2M3 10.5v3.7M13 10.5v3.7', 1.9],
    ['M12.7 4.2a2.45 2.45 0 1 1-2.5-2.1', 1.95], ['M8.7 5.8 4 7.6', 2.2]],
  kitBench: [['M1.8 10.6h12.4M3.6 10.6v3.6M12.4 10.6v3.6', 1.7], ['M6.3 4V2.4h3.4V4', 1.2], ['M3.8 4h8.4v5H3.8Z']],
  seam: [['M5 2.5h6l3 4-6 7.5-6-7.5zM2 6.5h12M8 14 5.5 6.5 8 2.5l2.5 4z', THIN]],
  heap: [['M4.6 6.1 6 2.8l4.6-.9 1.3 3.6-3.3 3ZM.6 10.4l3-3 3.6 2.2-.5 4-4.4-.1ZM8.2 10.3l4.3-3.6 2.9 3.2-1.6 4.2-4.8.2Z'],
    ['M7.3 3.8 9 3.5m-6.2 7.1 1-.8m6.6 1 2-1.6', 1.1, 'back']],
  spore: [['M1.4 8C1 5.2 3.3.4 5.4.4c3.2 0 4.5 5.1 2.9 8.3C7 11.2 2.1 11 1.4 8Z'],
    ['M4.5 4.2Q4.9 3 5.5 3.2', 1.54, 'back'], ['M9.6 8.3c.3-2.4 1.9-4.7 3.3-4.3s2.7 4.1 1 6.1c-1.9 1.7-4.7.7-4.3-1.8Z'],
    ['M11.4 8.4l.6-1.2', 1.2, 'back'], ['M4 8.7 6 11 3.8 12.5H.2l3.1 1.4L7 13l-.6 2.7 2.9-2.2 3.3 1.7 3.3-.8-3.1-.8-2-1.9 1.9-2.5-2.1-.8-2.4 2.7-2.5-2.7Z']],
  cell: [['M4.5 4h7v10h-7zM6.5 4V2h3v2M8.5 6.5 7 9h2l-1.5 2.5', THIN]],
  spray: [['M1.4 8.6a1.9 1.9 0 0 1 1.9-1.9h3a1.9 1.9 0 0 1 1.9 1.9v6H1.4Z'], ['M2.9 2h3.8v3.3H2.9ZM3.8 5h2v2h-2Z'], ['M9.2 2.7 14.4 1.1M9.4 4.2h5.4M9.2 5.7l5.2 1.7', 1.6]],
  headlamp: [['M.6 9.2h.7V7.5a4.5 4.5 0 0 1 8.7-1.6v3.3h.9v2H9.8L8 14H3.1l-1.4-2.8H.6Z'],
    ['M4.4 10.2h4.3', 2, 'back'], ['M9.6 4.2v3', 1.3, 'back'],
    ['M12 4.2 14.5 2m-2.2 3.8h3M12 7.4l2.5 2.2', 1.3]],
  lamp: [['M8 2a4 4 0 0 0-2 7.4V11h4V9.4A4 4 0 0 0 8 2zM6.3 13.5h3.4', THIN]],
  power: [['M9.4 1.4 3.6 9h3.6l-1 5.6L12.4 7H8.6Z']],
  hook: [['M8 2v5M8 7c4 0 4 6 0 6-2 0-3-1-3-2.5', THIN]],
  lift: [['M3 14V2h10v12M8 11V5M5.5 7.5 8 5l2.5 2.5', THIN]],
  cart: [['M.6 3H15.4L12.8 10H3.2Z'], ['M.7 2.6h14.6', 1.4], ['M4 5.2h8M4.7 6.3h6.6', 1.2, 'back'],
    ['M4.4 11.3a1.8 1.8 0 1 0 .01 0ZM11.6 11.3a1.8 1.8 0 1 0 .01 0Z']],
  // Each region's machine, by what it does.
  pump: [['M5.3 5.9a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 1 0 0-8.4ZM5.3 8.3a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 1 1 0-3.6Z'],
    ['M5.3 6.5V2.1h7v2.3', 2.1], ['M10.4 6.3a2.2 2.2 0 0 1 4.4 0v5.6h-4.4Z'], ['M2 14h12', 1.8]],
  press: [['M1.4 1.2h13.2V5h-1v8h1v1.8H1.4V13h1V5h-1ZM4 5v7.6h8V5Z'],
    ['M7 4.6h2v3.1H7ZM5.1 7h5.8v2H5.1ZM5.2 13l1.1-2.5h3.4l1.1 2.5Z']],
  still: [['M6 1.6h4', 1.7], ['M6.9 2v4.2L2.9 12.4a1.4 1.4 0 0 0 1.2 2.2h7.8a1.4 1.4 0 0 0 1.2-2.2L9.1 6.2V2', 1.5], ['M5.3 10h5.4l1.8 2.9a.6.6 0 0 1-.5.9H4a.6.6 0 0 1-.5-.9Z']],
  maker: [['M5.6 4.4V2.4h4.8v2', 1.5], ['M1.6 4.6h12.8v9.6H1.6Z', 1.6], [cog(7, 3.7, 2.6, 1, 9.4)]],
  battery: [['M1.4 4.2h11.2v7.6H1.4Z', 1.6], ['M14.8 6.8v2.4', 1.8], ['M3.4 6.2h1.9v3.6H3.4ZM6.1 6.2H8v3.6H6.1ZM8.8 6.2h1.9v3.6H8.8Z']],
  // Something with a lid that nobody has opened.
  box: [['M.6 4.3 4 1.5h11.4l-3.5 2.8ZM.6 5.4h10.7v8.7H.6ZM12.4 5.4l3-2.5v8.7l-3 2.5Z'],
    ['M.6 8h10.7m1.1 0 3-2.5', 1.1, 'back'], ['M3.2 6.8v2.5m5.6-2.5v2.5', 1.9, 'butt']],
  // Broken. Nothing else has this shape.
  broken: [['M8 1.2 15.4 14.4H.6Z'], ['M8 5.6v3.2M8 12.1v.01', 1.8, 'back']],
};
export const BROKEN = INK.raw;

/** The inside of an `<svg viewBox="0 0 16 16">` that inherits its colour. What is cut out of a sign shows `--back`. */
export const markup = (name) => GLYPHS[name].map(([d, width, back]) => {
  const ink = back === 'back' ? 'var(--back, #14110c)' : 'currentColor';
  const end = back === 'butt' ? 'butt' : 'round';
  return `<path d="${d}" style="${width ? `fill:none;stroke:${ink};stroke-width:${width};stroke-linejoin:round;stroke-linecap:${end}` : `fill:${ink};fill-rule:evenodd;stroke:none`}"/>`;
}).join('');
export const svg = (name) => `<svg viewBox="0 0 16 16" class="glyph" aria-hidden="true">${markup(name)}</svg>`;

const paths = new Map();
/** The same sign on a canvas, `size` across, with its top left corner at `x`, `y`. */
export function paint(g, name, x, y, size, ink, back = '#0b0d0f') {
  if (!paths.has(name)) paths.set(name, GLYPHS[name].map(([d, ...rest]) => [new Path2D(d), ...rest]));
  g.save();
  g.translate(x, y); g.scale(size / 16, size / 16);
  g.lineJoin = g.lineCap = 'round';
  for (const [path, width, cut] of paths.get(name)) {
    g.fillStyle = g.strokeStyle = cut === 'back' ? back : ink;
    g.lineCap = cut === 'butt' ? 'butt' : 'round';
    if (width) { g.lineWidth = width; g.stroke(path); } else g.fill(path, 'evenodd');
  }
  g.restore();
}
