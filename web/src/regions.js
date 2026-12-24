// What each region is for, in the words the HUD, the map and the signs share.
import { SIZE } from './core.js';

export const SECTORS = ['The Shaft', 'Processing', 'Refinery', 'Maintenance', 'Quarters', 'Excavation'];
/** The machine in each region, and what finishing its job is worth: `Sim::finish_job` in core/src/sim.rs. */
export const MACHINES = {
  1: { name: 'Press', offer: 'Hold to start the press', why: 'It sends a last batch of richium to the lift.', done: 'The press has finished. More richium at the lift' },
  2: { name: 'Still', offer: 'Hold to start the still', why: 'It puts spray in the crew’s tank.', done: 'The still has finished. More spray in the tank' },
  3: { name: 'Winch', offer: 'Hold to start the winch', why: 'Once it’s wound, the lift comes down sooner.', done: 'The winch is wound. The lift will come sooner' },
  4: { name: 'Batteries', offer: 'Hold to start the batteries charging', why: 'They give the grid some charge back.', done: 'Batteries charged · Grid topped up' },
  5: { name: 'Pump', offer: 'Hold to start the pump', why: 'It fills the crew’s tank for as long as it runs.', done: 'The pump has finished its job. It fills the tank while it has a cell' },
};

export const sectorAt = (scenery, x, z) => {
  const s = scenery.sectors[Math.floor(z * 2) * SIZE.tx + Math.floor(x * 2)];
  return s < SECTORS.length ? s : 0;
};
/** Names in a sentence: "Processing, Refinery and Quarters". */
export const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
