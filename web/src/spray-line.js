// The spray line, for whoever has to find out why nothing comes out of it. One pipe runs from the pump through every
// region to the crew's tank, so whatever stops it dries out all that lies beyond. This finds the one place to go.
import { STATION } from './core.js';
import { SECTORS } from './regions.js';

const orders = new WeakMap();
/** The regions in the order the spray reaches them, ending at the Shaft: `Map::line` in core/src/map.rs. */
export function sprayOrder(scenery) {
  if (!orders.has(scenery)) orders.set(scenery, [1, 2, 3, 4, 5].sort((a, b) => scenery.mouths[b].z - scenery.mouths[a].z).concat(0));
  return orders.get(scenery);
}
/** One-based addresses on the pipe, shared by the plan, alerts and physical signs. */
export const valveNumber = (scenery, sector) => sprayOrder(scenery).indexOf(sector) + 1;

const torn = (r) => r.burst || r.leaking;

/** Where the spray stops: the pump, or else the first burst after it. `null` while it runs all the way to the tank. */
export function stoppage(s, scenery) {
  if (!s.regions[5].running) return { what: STATION.machine, sector: 5 };
  const sector = sprayOrder(scenery).find((k) => torn(s.regions[k]));
  return sector === undefined ? null : { what: STATION.valve, sector, number: valveNumber(scenery, sector), leaking: s.regions[sector].leaking };
}
/** Whether what the pump makes gets as far as this region's tap. */
export function reaches(s, scenery, sector) {
  const stop = stoppage(s, scenery);
  return !stop || stop.what === STATION.valve && valveNumber(scenery, sector) < stop.number;
}
const place = (sector) => SECTORS[sector].replace('The', 'the');
/** What has stopped it, as a sentence without its full stop. */
export const cause = (stop) => (stop.what === STATION.machine ? `The pump in ${place(5)} is broken` : `The pipe has burst in ${place(stop.sector)}`);
