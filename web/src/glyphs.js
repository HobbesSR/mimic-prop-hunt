// One small set of signs for tools, for what they work on and for what is broken. The marks, the prompts,
// the plates in the mine and the plan all draw these, so a thing looks the same wherever you meet it.
//
// Drawn here, on a grid of 16. A stroke is a path and its width, and may end square. A path alone is filled.

/** A cog, with a hole in it. */
function cog(teeth, out, root, hole) {
  const at = (r, a) => `${(8 + r * Math.sin(a)).toFixed(2)} ${(8 - r * Math.cos(a)).toFixed(2)}`, step = 2 * Math.PI / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    for (const [r, k] of [[root, -0.3], [out, -0.19], [out, 0.19], [root, 0.3]]) d += `${d ? 'L' : 'M'}${at(r, (i + k) * step)}`;
  }
  return `${d}ZM8 ${8 - hole}a${hole} ${hole} 0 1 0 0 ${2 * hole}a${hole} ${hole} 0 1 0 0 ${-2 * hole}Z`;
}

const THIN = 1.5;
export const GLYPHS = {
  // What a miner wears or holds. The silhouettes follow the things on the wall.
  wrench: [['M13.9 5.5A3.1 3.1 0 1 1 10.5 2.1', 2.3], ['M8.7 7.3 3 13', 3]],
  crimper: [['M9.5 2.1A2.3 2.3 0 1 0 10.3 4.3', 1.7], ['M6.2 6.2h3.6v2.6H6.2Z'], ['M7.1 8.4 4 14.2M8.9 8.4 12 14.2', 1.9]],
  drill: [['M2 3.4h12', 2.2], ['M5.2 4.4h5.6v4.8H9.6v1.5H6.4V9.2H5.2Z'], ['M8 10.4v4.2', 1.5]],
  harness: [['M5.1 2v7M10.9 2v7', 2.3], ['M2.4 8.8h11.2', 2.3], ['M5.1 4.9h5.8', 1.4], ['M4.9 9.6v2.9a1.5 1.5 0 0 1-3 0M11.1 9.6v2.9a1.5 1.5 0 0 0 3 0', 1.5]],
  kit: [['M5.4 5V3.1h5.2V5', 1.5], ['M1.8 5h12.4v3.2H9.6v-.7H6.4v.7H1.8Z'], ['M1.8 9.2h4.6v1h3.2v-1h4.6v4.4H1.8Z']],
  hand: [['M5 8.4V4.6M7 7.6V2.9M9 7.6V2.9M11 8.4V4.2M2.9 8.3 5 11', 1.6], ['M4.2 7.4h7.6v3.4a3.4 3.4 0 0 1-3.4 3.4h-.9a3.4 3.4 0 0 1-3.3-3.4Z']],
  // Where they are used.
  machine: [[cog(8, 7, 5.1, 2.1)]],
  valve: [['M.8 10.6h14.4', 3.4, 'butt'], ['M3.4 7.6v6M12.6 7.6v6', 1.7], ['M8 9V4.4', 1.7], ['M4.4 3.2h7.2', 2.3]],
  bench: [['M1.8 9.6h12.4M3.6 9.6v4.6M12.4 9.6v4.6', 1.7], ['M4.2 3h2.4v5.2H4.2ZM9.4 3h2.4v5.2H9.4Z'], ['M6.6 5.4h2.8M11.8 5.4h2.4', 1.3]],
  kitBench: [['M1.8 10.6h12.4M3.6 10.6v3.6M12.4 10.6v3.6', 1.7], ['M6.3 4V2.4h3.4V4', 1.2], ['M3.8 4h8.4v5H3.8Z']],
  seam: [['M5 2.5h6l3 4-6 7.5-6-7.5zM2 6.5h12M8 14 5.5 6.5 8 2.5l2.5 4z', THIN]],
  heap: [['M2 6.5c0 9 12 9 12 0M4.6 9.6 5.5 6l3-1 1.7 3.4M9.3 6.6l2-1 .8 3.6M6.6 5.4 7.5 2.5l2.4.6.2 2.8', THIN]],
  root: [['M2.6 7.6a5.4 5.6 0 0 1 10.8 0Z'], ['M4.4 8.6c0 2-2 2-1.8 5M6.8 8.6c0 2.4-1 3.4-.6 6M9.2 8.6c0 2.4 1 3.4.6 6M11.6 8.6c0 2 2 2 1.8 5', 1.4]],
  spore: [['M8 1.4C11.2 4 12.6 6.2 12.6 8.5a4.6 4.6 0 0 1-9.2 0C3.4 6.2 4.8 4 8 1.4Z'], ['M5.3 12.4 3.4 15M8 13.1v2.2M10.7 12.4 12.6 15', 1.4], ['M8 5.2v4.4', 1.5, 'back']],
  cell: [['M4.5 4h7v10h-7zM6.5 4V2h3v2M8.5 6.5 7 9h2l-1.5 2.5', THIN]],
  spray: [['M1.4 8.6a1.9 1.9 0 0 1 1.9-1.9h3a1.9 1.9 0 0 1 1.9 1.9v6H1.4Z'], ['M2.9 2h3.8v3.3H2.9ZM3.8 5h2v2h-2Z'], ['M9.2 2.7 14.4 1.1M9.4 4.2h5.4M9.2 5.7l5.2 1.7', 1.6]],
  lamp: [['M8 2a4 4 0 0 0-2 7.4V11h4V9.4A4 4 0 0 0 8 2zM6.3 13.5h3.4', THIN]],
  power: [['M9.4 1.4 3.6 9h3.6l-1 5.6L12.4 7H8.6Z']],
  hook: [['M8 2v5M8 7c4 0 4 6 0 6-2 0-3-1-3-2.5', THIN]],
  lift: [['M3 14V2h10v12M8 11V5M5.5 7.5 8 5l2.5 2.5', THIN]],
  cart: [['M2 4.5h12l-1.6 6H3.6zM5.5 13.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM10.5 13.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2z', THIN]],
  // Each region's machine, by what it does.
  pump: [['M8 5.2a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8ZM8 7.6a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z'], ['M8 6.3H13.6V2.6', 2.2], ['M11.2 2.2h4.8', 1.7], ['M3 14.6h10', 1.8]],
  press: [['M2.6 1.6h10.8v3H2.6Z'], ['M8 4.6v2.6', 2.4], ['M5 7.6h6', 1.7], ['M5.6 9.6h4.8l2.6 2.4-1.6 3H4.6L3 12Z']],
  still: [['M6 1.6h4', 1.7], ['M6.9 2v4.2L2.9 12.4a1.4 1.4 0 0 0 1.2 2.2h7.8a1.4 1.4 0 0 0 1.2-2.2L9.1 6.2V2', 1.5], ['M5.3 10h5.4l1.8 2.9a.6.6 0 0 1-.5.9H4a.6.6 0 0 1-.5-.9Z']],
  maker: [['M5.6 4.4V2.4h4.8v2', 1.5], ['M1.6 4.6h12.8v9.6H1.6Z', 1.6], [cog(7, 3.7, 2.6, 1).replace(/([ML])([\d.]+) ([\d.]+)/g, (_, c, x, y) => `${c}${x} ${(+y + 1.4).toFixed(2)}`).replace('ZM8 7', 'ZM8 8.4')]],
  battery: [['M1.4 4.2h11.2v7.6H1.4Z', 1.6], ['M14.8 6.8v2.4', 1.8], ['M3.4 6.2h1.9v3.6H3.4ZM6.1 6.2H8v3.6H6.1ZM8.8 6.2h1.9v3.6H8.8Z']],
  // Something with a lid that nobody has opened.
  box: [['M1.6 5.6 3.2 2.6h9.6l1.6 3Z'], ['M2.3 6.8h11.4v6.9H2.3Z', 1.6], ['M8 6.4v3', 2.4]],
  // Broken. Nothing else has this shape.
  broken: [['M8 1.2 15.4 14.4H.6Z'], ['M8 5.6v3.2M8 12.1v.01', 1.8, 'back']],
};
export const BROKEN = '#ff5a3c';

/** The inside of an `<svg viewBox="0 0 16 16">` that inherits its colour. What is cut out of a sign shows `--back`. */
export const markup = (name) => GLYPHS[name].map(([d, width, back]) => {
  const ink = back === 'back' ? 'var(--back, #14110c)' : 'currentColor', end = back === 'butt' ? ';stroke-linecap:butt' : '';
  return `<path d="${d}" style="${width ? `fill:none;stroke:${ink};stroke-width:${width}${end}` : `fill:${ink};fill-rule:evenodd;stroke:none`}"/>`;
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
