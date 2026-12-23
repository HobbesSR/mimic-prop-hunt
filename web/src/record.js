// What this browser remembers from one shift to the next.

const PLACES = ['Harrow', 'Blackwater', 'Cold Ash', 'Saltmarsh', 'Hollin', 'Merrow', 'Tallow', 'Grimsdale', 'Low Fell', 'Iron Vale', 'Carrow', 'Dunmoor', 'Pale Hill', 'Ashgill', 'Stannock', 'Wether Law'];
const WORKINGS = ['Deep', 'Main', 'Drift', 'Sump', 'Level', 'East', 'Lower', 'No. 2', 'No. 4', 'No. 7', 'No. 9'];

/** The same seed is the same mine, so it always has the same name. */
export function mineName(seed) {
  const mixed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) >>> 0;
  return `${PLACES[mixed % PLACES.length]} ${WORKINGS[(mixed >>> 8) % WORKINGS.length]}`;
}

export class Record {
  constructor(storage, key = 'mimic-hunt-record') {
    Object.assign(this, { storage, key, shifts: 0 });
    try { Object.assign(this, JSON.parse(storage.getItem(key) ?? '{}')); } catch { /* Private browsing: every shift is the first. */ }
  }
}
