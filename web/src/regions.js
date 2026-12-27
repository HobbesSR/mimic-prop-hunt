// What each region is for, in the words the HUD, the map and the signs share.
import { CRADLES_LEAST, LIFT, SIZE } from './core.js';

export const SECTORS = ['The Shaft', 'Processing', 'Refinery', 'Maintenance', 'Quarters', 'Excavation'];
/** A region's name where there is no sentence round it. */
export const placeName = (sector) => SECTORS[sector].replace('The ', '');
/** Paint, for wall bands, signs and the map. */
export const SECTOR_PAINT = ['#d8d3c4', '#e0912a', '#3fae86', '#4f8fd0', '#c9627e', '#c8542a'];
/** `sign` is the machine's own in glyphs.js, and `icon` that of what it makes. The machine in each region, and what the crew gets while it is whole: `run_machines` in core/src/workshop.rs. */
export const MACHINES = {
  1: { name: 'Press', sign: 'press', icon: 'heap', does: 'Presses richium', gives: 'It sends one armful of richium to the lift’s cart, a lump at a time.', lost: 'No more richium from Processing' },
  2: { name: 'Still', sign: 'still', icon: 'spray', does: 'Adds spray to the tank', gives: 'It adds spray to the crew’s tank, a little at a time.', lost: 'It won’t top up the tank' },
  3: { name: 'Kit maker', sign: 'maker', icon: 'kit', does: 'Makes repair kits', gives: 'It hangs a repair kit on the rack at once, and goes on making them.', lost: 'No more kits from Maintenance' },
  4: { name: 'Batteries', sign: 'battery', icon: 'power', does: 'Steady the grid', gives: 'They soak up half of every short.', lost: 'A short will take the grid twice as fast' },
  5: { name: 'Pump', sign: 'pump', icon: 'spray', does: 'Fills the spray tank', gives: 'It fills the crew’s tank, and a tap in every region on the way.', lost: 'The line stops filling the taps and tank' },
};

const rows = new WeakMap();
/** The two banks of the lift's sockets, one either side of the cage. */
export function banks(scenery) {
  const { sockets } = scenery;
  if (!rows.has(sockets)) {
    const sides = [sockets.filter((k) => k.x < LIFT.x), sockets.filter((k) => k.x > LIFT.x)];
    rows.set(sockets, sides.filter((row) => row.length).map((row) => ({ row, x: row.reduce((sum, k) => sum + k.x, 0) / row.length, z: row[0].z })));
  }
  return rows.get(sockets);
}

export const sectorAt = (scenery, x, z) => {
  const s = scenery.sectors[Math.floor(z * 2) * SIZE.tx + Math.floor(x * 2)];
  return s < SECTORS.length ? s : 0;
};
/** Names in a sentence: "Processing, Refinery and Quarters". */
export const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** The regions whose cradles are still whole, when there is none to spare, or null. One more and the grid fails: `run_grid` in core/src/sim.rs. */
export function lastLegs({ regions, grid }) {
  const whole = regions.flatMap((r, i) => (i && !r.dead ? [i] : []));
  return grid && whole.length <= CRADLES_LEAST ? whole : null;
}
