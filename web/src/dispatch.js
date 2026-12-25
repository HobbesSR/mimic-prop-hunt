// The voice on the radio, and the one the hive hears. They only say what both sides are already told.
import { STATION } from './core.js';
import { MACHINES, SECTORS } from './regions.js';
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n) => NUMBER[n] ?? String(n);
const small = (n) => count(n).toLowerCase();
const plural = (n, word) => `${small(n)} ${word}${n === 1 ? '' : 's'}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** The first thing anyone hears. */
export const welcome = ({ snap, actors }) => (actors.get(snap.slot)?.mimic
  ? 'They woke us. Find a shell. Stay hidden to grow a spore.'
  : `${cap(plural(snap.regions.filter((r) => r.needed).length, 'machine'))} to run, then ${plural(snap.coresNeeded - snap.cores, 'cell')} and ${snap.quota} richium for the lift. Watch the furniture.`);

/** The second: some of those cells are nowhere on the map. */
export const unfound = ({ snap, actors }) => (actors.get(snap.slot)?.mimic || !snap.toFind ? null
  : `${count(snap.toFind)} of those cells ${snap.toFind === 1 ? 'is' : 'are'} still shut in a box somewhere. Listen for a double click.`);

/** What the crew has left to live on. */
const tank = (snap) => (snap.stock ? `${cap(plural(snap.stock, 'spray'))} in the tank` : 'The tank’s dry');

/** Something stopped. Say what it was for, and who can mend it. */
function broken(st, snap, hive) {
  if (!st) return null;
  if (st.what === STATION.bench) return hive ? 'Their repair bench is down. Broken tools stay broken.' : 'We’ve lost the repair bench. The wrench alone will mend it.';
  if (st.what === STATION.kitBench) return hive ? 'No more repair kits until they mend that bench.' : 'We’ve lost the kit bench. The wrench alone will mend it.';
  if (st.what === STATION.strings) return hive ? `The diggings are dark. Hunt in ${SECTORS[st.sector]}.` : `They’ve cut the string lights in ${SECTORS[st.sector]}. The wrench and a kit will bring them back.`;
  const at = snap.regions[st.sector], name = MACHINES[st.sector].name.toLowerCase();
  if (!hive && st.sector === 5 && (at.ran || !at.needed)) return `The pump’s down. ${tank(snap)}, and no more coming until it’s mended.`;
  if (hive) return `They’ll need the ${name} in ${SECTORS[st.sector]}. Be there first.`;
  return at.needed && !at.ran ? `The ${name}’s down, and we need it. Take the wrench and a repair kit.` : `The ${name}’s down in ${SECTORS[st.sector]}. It’s pulling on the grid.`;
}

/** What to say about an event, or `null`. `name` turns a slot into a name. */
export function dispatchLine(e, { snap, actors, stations }, name) {
  const hive = actors.get(snap.slot)?.mimic, left = [...actors.values()].filter((a) => !a.mimic && a.alive).length;
  const cores = Math.max(0, snap.coresNeeded - snap.cores), ore = Math.max(0, snap.quota - snap.ore);
  switch (e.what) {
    case 'gridLost':
      return hive ? 'Their grid is dead. Go and get them.'
        : 'We’ve lost the grid. The lift still won’t move until it has everything.';
    case 'sabotage':
      return broken(stations?.[e.a], snap, hive);
    case 'rupture':
      return hive ? null : `The line’s burst in ${SECTORS[e.a]}. Get that valve shut before the tank runs dry.`;
    case 'sealed':
      return hive || snap.lift || !snap.regions[e.b].burst ? null : `That’s the leak. ${tank(snap)}, and no more till that pipe’s mended.`;
    case 'operated': {
      const left = snap.regions.filter((r) => r.needed && !r.ran).length;
      if (hive || !snap.regions[e.b].needed || snap.lift) return null;
      return left ? `The ${MACHINES[e.b].name.toLowerCase()} is done. ${count(left)} to go.` : 'That’s the last machine. Pull the cells and load the lift.';
    }
    case 'coreFed':
      if (e.b !== 0) return null;
      if (hive) return cores === 0 ? 'The lift has its power.' : cores <= 2 ? `They’re feeding the lift. ${count(cores)} more.` : null;
      return cores && cores === snap.toFind ? `Cell received. The other ${cores === 1 ? 'one is' : `${small(cores)} are`} still under a lid somewhere.` : cores ? `Cell received. ${count(cores)} to go.` : ore ? `Lift has power. Now ${ore} more richium.` : 'That’s everything. Call the lift.';
    case 'oreBanked':
      if (hive || ore || e.b <= 0 || snap.ore - e.b >= snap.quota) return null;
      return cores ? `Quota’s met. Still short ${plural(cores, 'cell')}.` : 'That’s everything. Call the lift.';
    case 'eaten':
      if (e.a === snap.slot) return null;
      if (hive) return left > 1 ? `${count(left)} left.` : left ? 'Only one left. Listen for the heart.' : null;
      if (!actors.get(snap.slot)?.alive) return null;
      return left === 1 ? `We’ve lost ${name(e.a)}. You’re the only signal down there.` : `We’ve lost ${name(e.a)}’s signal.`;
    case 'act':
      if (snap.lift) return null;
      if (e.a === 1) return hive ? 'Their lights are starting to go.' : 'The grid’s failing. It only gets darker from here.';
      return hive ? 'It’s almost dark.' : 'That’s nearly all the power we have. Finish up.';
    case 'liftCalled':
      if (snap.grid === 0) return hive ? 'They’ve called the lift. Cut them off at the gate.' : 'Lift’s on its way. Hold the gate until it lands.';
      return hive ? 'They’ve called the lift. The last lights are dying. Go to the shaft.' : 'Lift’s on its way. It’s drawing on the Shaft’s own lights, and they won’t last.';
    case 'liftHere': return hive ? 'It’s open. Don’t let them leave.' : 'It’s down. Get in.';
    default: return null;
  }
}
