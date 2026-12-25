// One small set of signs for tools, for what they work on and for what is broken. The marks, the prompts,
// the plates in the mine and the plan all draw these, so a thing looks the same wherever you meet it.
//
// Drawn here, on a grid of 16. A stroke is a path and its width. A path alone is filled.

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
  valve: [['M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 2.5v11M2.5 8h11', THIN]],
  bench: [['M1.8 9.6h12.4M3.6 9.6v4.6M12.4 9.6v4.6', 1.7], ['M4.2 3h2.4v5.2H4.2ZM9.4 3h2.4v5.2H9.4Z'], ['M6.6 5.4h2.8M11.8 5.4h2.4', 1.3]],
  kitBench: [['M1.8 10.6h12.4M3.6 10.6v3.6M12.4 10.6v3.6', 1.7], ['M6.3 4V2.4h3.4V4', 1.2], ['M3.8 4h8.4v5H3.8Z']],
  seam: [['M5 2.5h6l3 4-6 7.5-6-7.5zM2 6.5h12M8 14 5.5 6.5 8 2.5l2.5 4z', THIN]],
  heap: [['M2 6.5c0 9 12 9 12 0M4.6 9.6 5.5 6l3-1 1.7 3.4M9.3 6.6l2-1 .8 3.6M6.6 5.4 7.5 2.5l2.4.6.2 2.8', THIN]],
  root: [['M2.6 7.6a5.4 5.6 0 0 1 10.8 0Z'], ['M4.4 8.6c0 2-2 2-1.8 5M6.8 8.6c0 2.4-1 3.4-.6 6M9.2 8.6c0 2.4 1 3.4.6 6M11.6 8.6c0 2 2 2 1.8 5', 1.4]],
  cell: [['M4.5 4h7v10h-7zM6.5 4V2h3v2M8.5 6.5 7 9h2l-1.5 2.5', THIN]],
  spray: [['M5 14V7l1.5-2h3L11 7v7zM8 5V2.5M10 2.5H6M5 10h6', THIN]],
  lamp: [['M8 2a4 4 0 0 0-2 7.4V11h4V9.4A4 4 0 0 0 8 2zM6.3 13.5h3.4', THIN]],
  power: [['M9.4 1.4 3.6 9h3.6l-1 5.6L12.4 7H8.6Z']],
  hook: [['M8 2v5M8 7c4 0 4 6 0 6-2 0-3-1-3-2.5', THIN]],
  lift: [['M3 14V2h10v12M8 11V5M5.5 7.5 8 5l2.5 2.5', THIN]],
  cart: [['M2 4.5h12l-1.6 6H3.6zM5.5 13.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM10.5 13.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2z', THIN]],
  // Broken. Nothing else has this shape.
  broken: [['M8 1.2 15.4 14.4H.6Z'], ['M8 5.6v3.2M8 12.1v.01', 1.8, 'back']],
};
export const BROKEN = '#ff5a3c';

/** The inside of an `<svg viewBox="0 0 16 16">` that inherits its colour. What is cut out of a sign shows `--back`. */
export const markup = (name) => GLYPHS[name].map(([d, width, back]) => {
  const ink = back ? 'var(--back, #14110c)' : 'currentColor';
  return `<path d="${d}" style="${width ? `fill:none;stroke:${ink};stroke-width:${width}` : `fill:${ink};fill-rule:evenodd;stroke:none`}"/>`;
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
    g.fillStyle = g.strokeStyle = cut ? back : ink;
    if (width) { g.lineWidth = width; g.stroke(path); } else g.fill(path, 'evenodd');
  }
  g.restore();
}
