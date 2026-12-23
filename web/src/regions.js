// What each region is for, in the words the HUD, the map and the signs share.
import { SIZE } from './core.js';

export const SECTORS = ['The Shaft', 'Processing', 'Refinery', 'Maintenance', 'Quarters', 'Excavation'];
/** The machine in each region: `Sim::run_machine` in core/src/sim.rs. The caves have seams instead. */
export const MACHINES = {
  1: { name: 'Press', offer: 'Hold to run the press for richium', why: 'The press will send a last batch of richium to the lift.', done: 'The press has run. More richium at the lift' },
  2: { name: 'Still', offer: 'Hold to run the still for spray', why: 'The still will put spray in the crew’s cabinet.', done: 'The still has run. More spray in the cabinet' },
  3: { name: 'Winch', offer: 'Hold to service the winch', why: 'Service the winch and the lift will come down sooner.', done: 'The winch is serviced. The lift will come sooner' },
  4: { name: 'Batteries', offer: 'Hold to connect the batteries', why: 'The batteries will put a minute back on the clock.', done: 'The batteries are in. Another minute of light' },
};

export const sectorAt = (scenery, x, z) => {
  const s = scenery.sectors[Math.floor(z * 2) * SIZE.tx + Math.floor(x * 2)];
  return s < SECTORS.length ? s : 0;
};
/** Names in a sentence: "Processing, Refinery and Quarters". */
export const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** Where a doorway leads once you are through it: on to other regions, or back to the lift. */
export function beyond(links, from, to) {
  if (links[from] === to && from) return to ? 'Lift' : '';
  return links.slice(0, SECTORS.length).flatMap((parent, s) => (s && parent === to && s !== from ? [SECTORS[s]] : [])).join(', ');
}
