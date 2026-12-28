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
  quiet: [['M1.2 6h2.4L8 2.5v11L3.6 10H1.2Z'], ['M11 6l3.6 4m0-4-3.6 4', 1.45]],
  plan: [['M1.4 3.7l4.4-2 4.4 2 4.4-2v10.6l-4.4 2-4.4-2-4.4 2ZM5.8 2.1v10m4.4-8.2V14', 1.5]],
  drop: [['M8 1.8V10M4.5 6.8 8 10.3l3.5-3.5M2 10.6v3.3h12v-3.3', 1.8]],
  rally: [['M3.1 2v12.5', 1.8], ['M3 2q3.2-1.8 6.1 0 2.1 1 5-.2v7.1Q11.3 10 9 9 6.2 7.3 3 9Z']],
  call: [['M3.5 14V2.5h9V14ZM6 5h4', THIN], ['M8 8a1.9 1.9 0 1 0 .01 0Z']],
  eye: [['M1 8Q8-1 15 8Q8 17 1 8Z', THIN], ['M8 5.6a2.4 2.4 0 1 0 .01 0Z']],
  wait: [['M8 2A6 6 0 1 0 8.01 2ZM8 4.5V8l2.7 1.5', THIN]],
  shade: [['M8.1 1.1a6.9 6.9 0 1 0 6.7 9.1A6.5 6.5 0 0 1 8.1 1.1Z']],
  target: [['M8 3a5 5 0 1 0 .01 0ZM8 1v4M1 8h4M8 11v4M11 8h4', THIN]],
  clear: [['M2 8l4.1 4.2L14 4', 2.1]],
  pinned: [['M3.9 5a4.1 4.1 0 1 1 8.2 0h.7v3.7l-1.4 1.5H4.6L3.2 8.7V5Z'],
    ['M8 3.3v.1', 1.8, 'back'], ['M5.8 6.6h4.4', 1.9, 'back'],
    ['M1.1 6.3 4 10.8l8.1 2.6-2.3 2.1L2 12ZM14.9 6.3 12 10.8l-1.8.7 2.6 1L14 12ZM4 14.3l2.6-1 2.1 1-2.7 1.3Z']],
  bolt: [['M1 5.2h4.2v5.6h5.6V5.2H15', 1.8], ['M13.3 8.3h2v3h-2Z']],
  fuel: [['M3 3.6h6v10H3ZM4.2 5h3.6v2H4.2Z'], ['M1.6 14h8.8M9 8.2h1.2c2 .1.1 4 2.5 4 1 0 1.3-.9 1.3-2V5.1l-2-2.2', THIN]],
  scan: [['M1.8 5V2h3M11.2 2h3v3M14.2 11v3h-3M4.8 14h-3v-3M1.6 8H5l1.3-2.5L9 11l1.6-3h3.8', 1.6]],
  sonar: [['M2 8h.1', 2.8], ['M5.3 5.9a3 3 0 0 1 0 4.2M8 3.6a6 6 0 0 1 0 8.8M10.8 1.5a9 9 0 0 1 0 13', 1.6]],
  flare: [['M6 7.5h4v7.3H6Z'], ['M8 5.3V1M5.3 5.9 2.7 3.4M10.7 5.9l2.6-2.5M4 8.4H1.5M12 8.4h2.5', 1.6]],
  // What a miner wears or holds. The silhouettes follow the things on the wall.
  wrench: [['M13.9 5.5A3.1 3.1 0 1 1 10.5 2.1', 2.3], ['M8.7 7.3 3 13', 3]],
  crimper: [['M4 1h2.5v2l-1 1L8 6l2.5-2-1-1V1H12l1 3.5-3.4 3.3h-3.2L3 4.5Z'],
    ['M6.9 7.6 4.1 14M9.1 7.6l2.8 6.4', 2.6], ['M8 7.5v.1', 1.65, 'back']],
  drill: [['M1 2.3h4.1V1.2h5.8v1.1H15v3h-2.1V4.2h-2v4.7H9.7v1.6H6.3V8.9H5.1V4.2h-2v1.1H1Z'],
    ['M7 10.1h2V14l-1 1.7L7 14Z'], ['M7 3.6h2', 1.25, 'back']],
  harness: [['M5.1 2v7M10.9 2v7', 2.3], ['M2.4 8.8h11.2', 2.3], ['M5.1 4.9h5.8', 1.4], ['M4.9 9.6v2.9a1.5 1.5 0 0 1-3 0M11.1 9.6v2.9a1.5 1.5 0 0 0 3 0', 1.5]],
  kit: [['M5.4 5V3.1h5.2V5', 1.5], ['M1.8 5h12.4v3.2H9.6v-.7H6.4v.7H1.8Z'], ['M1.8 9.2h4.6v1h3.2v-1h4.6v4.4H1.8Z']],
  hand: [['M5 8.4V4.6M7 7.6V2.9M9 7.6V2.9M11 8.4V4.2M2.9 8.3 5 11', 1.6], ['M4.2 7.4h7.6v3.4a3.4 3.4 0 0 1-3.4 3.4h-.9a3.4 3.4 0 0 1-3.3-3.4Z']],
  // Where they are used.
  machine: [[cog(8, 7, 5.1, 2.1)]],
  leak: [['M8 1C6.2 4 2.8 7.2 2.8 10a5.2 5.2 0 0 0 10.4 0C13.2 7.2 9.8 4 8 1Z'],
    ['M5.4 10A2.6 2.6 0 0 0 8 12.6', 1.55, 'back']],
  collar: [['M1 6a7 3.8 0 0 1 14 0v4a7 3.8 0 0 1-14 0ZM3.4 6a4.6 1.9 0 1 0 9.2 0 4.6 1.9 0 1 0-9.2 0Z'],
    ['M4.6 10.1v3.2M11.4 10.1v3.2', 1.25, 'back']],
  valve: [['M5.4 1.3h5.2M5.4 14.7h5.2', 1.7], ['M8 1.8v2M8 12.5v2', 3.6],
    ['M8 3.1a4.9 4.9 0 1 1 0 9.8 4.9 4.9 0 1 1 0-9.8Z', 1.9],
    ['M3.6 8h8.8M5.8 4.2l4.4 7.6M10.2 4.2l-4.4 7.6', 1.25]],
  bench: [['M1.8 9.6h12.4M3.6 9.6v4.6M12.4 9.6v4.6', 1.7], ['M4.2 3h2.4v5.2H4.2ZM9.4 3h2.4v5.2H9.4Z'], ['M6.6 5.4h2.8M11.8 5.4h2.4', 1.3]],
  kitBench: [['M1.8 10.6h12.4M3.6 10.6v3.6M12.4 10.6v3.6', 1.7], ['M6.3 4V2.4h3.4V4', 1.2], ['M3.8 4h8.4v5H3.8Z']],
  seam: [['M5 2.5h6l3 4-6 7.5-6-7.5zM2 6.5h12M8 14 5.5 6.5 8 2.5l2.5 4z', THIN]],
  heap: [['M4.6 6.1 6 2.8l4.6-.9 1.3 3.6-3.3 3ZM.6 10.4l3-3 3.6 2.2-.5 4-4.4-.1ZM8.2 10.3l4.3-3.6 2.9 3.2-1.6 4.2-4.8.2Z'],
    ['M7.3 3.8 9 3.5m-6.2 7.1 1-.8m6.6 1 2-1.6', 1.1, 'back']],
  spore: [['M3.6 11.7C3.1 7 4.7 1.1 7.6 1.1c2.6 0 3.8 3.8 3.5 7.6l-2.3 3.6H5Z'],
    ['M6 5.5c.1-3.1 3.3-3.2 3.3 0Z', 1.2, 'back'], ['M9 12.3C9 7.2 11 6 12.5 6c2 0 3.2 5.6.2 6.3Z', 1.25, 'back'],
    ['M10.2 12.3c0-3.8 1.3-5.4 2.4-5.4s2.7 5.4-.3 5.4Z'], ['M5.5 11.5 2 14m5.5-2L7 15m3-3 3.3 2', 1.55]],
  cell: [['M4.5 4h7v10h-7zM6.5 4V2h3v2M8.5 6.5 7 9h2l-1.5 2.5', THIN]],
  spray: [['M1.4 8.6a1.9 1.9 0 0 1 1.9-1.9h3a1.9 1.9 0 0 1 1.9 1.9v6H1.4Z'], ['M2.9 2h3.8v3.3H2.9ZM3.8 5h2v2h-2Z'], ['M9.2 2.7 14.4 1.1M9.4 4.2h5.4M9.2 5.7l5.2 1.7', 1.6]],
  headlamp: [['M.6 9.2h.7V7.5a4.5 4.5 0 0 1 8.7-1.6v3.3h.9v2H9.8L8 14H3.1l-1.4-2.8H.6Z'],
    ['M4.4 10.2h4.3', 2, 'back'], ['M9.6 4.2v3', 1.3, 'back'],
    ['M12 4.2 14.5 2m-2.2 3.8h3M12 7.4l2.5 2.2', 1.3]],
  lamp: [['M8 2a4 4 0 0 0-2 7.4V11h4V9.4A4 4 0 0 0 8 2zM6.3 13.5h3.4', THIN]],
  power: [['M9.4 1.4 3.6 9h3.6l-1 5.6L12.4 7H8.6Z']],
  hook: [['M8 2v5M8 7c4 0 4 6 0 6-2 0-3-1-3-2.5', THIN]],
  lift: [['M3 14V2h10v12M8 11V5M5.5 7.5 8 5l2.5 2.5', THIN]],
  cart: [['M2 4.5h12l-1.6 6H3.6zM5.5 13.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM10.5 13.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2z', THIN]],
  // Each region's machine, by what it does.
  pump: [['M5.3 5.9a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 1 0 0-8.4ZM5.3 8.3a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 1 1 0-3.6Z'],
    ['M5.3 6.5V2.1h7v2.3', 2.1], ['M10.4 6.3a2.2 2.2 0 0 1 4.4 0v5.6h-4.4Z'], ['M2 14h12', 1.8]],
  press: [['M2.6 1.6h10.8v3H2.6Z'], ['M8 4.6v2.6', 2.4], ['M5 7.6h6', 1.7], ['M5.6 9.6h4.8l2.6 2.4-1.6 3H4.6L3 12Z']],
  still: [['M6 1.6h4', 1.7], ['M6.9 2v4.2L2.9 12.4a1.4 1.4 0 0 0 1.2 2.2h7.8a1.4 1.4 0 0 0 1.2-2.2L9.1 6.2V2', 1.5], ['M5.3 10h5.4l1.8 2.9a.6.6 0 0 1-.5.9H4a.6.6 0 0 1-.5-.9Z']],
  maker: [['M5.6 4.4V2.4h4.8v2', 1.5], ['M1.6 4.6h12.8v9.6H1.6Z', 1.6], [cog(7, 3.7, 2.6, 1, 9.4)]],
  battery: [['M1.4 4.2h11.2v7.6H1.4Z', 1.6], ['M14.8 6.8v2.4', 1.8], ['M3.4 6.2h1.9v3.6H3.4ZM6.1 6.2H8v3.6H6.1ZM8.8 6.2h1.9v3.6H8.8Z']],
  // Something with a lid that nobody has opened.
  box: [['M1 5.9 2.6 2.5h10.8L15 5.9Z'], ['M2 7.4v6.1h12V7.4', 1.7], ['M5.1 6.2v3.5m5.8-3.5v3.5', 2.1, 'butt']],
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
