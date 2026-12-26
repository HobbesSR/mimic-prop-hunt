// The voice on the radio, and the one the hive hears. They only say what both sides are already told.
import { KIT, STATION } from './core.js';
import { MACHINES, SECTORS, lastLegs, list } from './regions.js';
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n) => NUMBER[n] ?? String(n);
const small = (n) => count(n).toLowerCase();
const plural = (n, word) => `${small(n)} ${word}${n === 1 ? '' : 's'}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** The first thing anyone hears. */
export const welcome = ({ snap, actors }) => (actors.get(snap.slot)?.mimic
  ? 'They woke us. Find a shell. Stay hidden to grow a spore.'
  : `The lift wants ${plural(snap.coresNeeded - snap.cores, 'cell')} and ${snap.quota} richium. Watch the furniture.`);

/** The second: some of those cells are nowhere on the map, and nothing is making spray. */
export const unfound = ({ snap, actors }) => (actors.get(snap.slot)?.mimic || !snap.toFind ? null
  : `${count(snap.toFind)} of those cells ${snap.toFind === 1 ? 'is' : 'are'} shut in a box somewhere. Mend the pump, or you’ll run dry.`);

/** What the crew has left to live on. */
const tank = (snap) => (snap.stock ? `${cap(plural(snap.stock, 'spray'))} in the tank` : 'The tank’s dry');

/** Something stopped. Say what it was for, and who can mend it. */
function broken(st, snap, hive) {
  if (!st) return null;
  if (st.what === STATION.bench) return hive ? 'Their repair bench is down. A torn harness stays torn.' : 'We’ve lost the repair bench. The wrench alone will mend it.';
  if (st.what === STATION.kitBench) return hive ? 'No more repair kits until they mend that bench.' : 'We’ve lost the kit bench. The wrench alone will mend it.';
  if (st.what === STATION.strings) return hive ? `The diggings are dark. Hunt in ${SECTORS[st.sector]}.` : `They’ve cut the string lights in ${SECTORS[st.sector]}. The wrench and a kit will bring them back.`;
  if (hive) return st.sector === 5 ? 'Their pump’s down. They’ll come for it. Be there first.' : null;
  if (st.sector === 5) return `The pump’s down. ${tank(snap)}, and no more coming until it’s mended.`;
  return `The ${MACHINES[st.sector].name.toLowerCase()} ${st.sector === 4 ? 'are' : 'is'} down. ${MACHINES[st.sector].lost}.`;
}

/** What to say about an event, or `null`. `name` turns a slot into a name. */
export function dispatchLine(e, { snap, actors, stations }, name) {
  const hive = actors.get(snap.slot)?.mimic, left = [...actors.values()].filter((a) => !a.mimic && a.alive).length;
  const cores = Math.max(0, snap.coresNeeded - snap.cores), ore = Math.max(0, snap.quota - snap.ore);
  switch (e.what) {
    case 'gridLost':
      return hive ? 'Their grid is dead. Go and get them.'
        : e.a === 1 ? 'One cradle can’t hold the grid alone. It’s gone. The lift still wants its full load.'
        : 'We’ve lost the grid. The lift still won’t move without its full load.';
    case 'sabotage':
      return broken(stations?.[e.a], snap, hive);
    case 'rupture':
      return hive ? null : `The spray pipe’s burst in ${SECTORS[e.a]}. Nothing gets past it. Shut that valve.`;
    case 'shorted': {
      if (snap.grid === 0) return null;
      const more = snap.regions.filter((r) => r.shorting).length > 1, held = lastLegs(snap)?.map((r) => SECTORS[r]);
      if (held) return hive ? `${list(held)} hold their grid up. Break either cradle and it’s gone.` : `Short in ${SECTORS[e.a]}. The grid’s on its last two cradles. Lose one more and it goes.`;
      return hive ? `Their lights are failing in ${SECTORS[e.a]}. Keep them away from it.`
        : more ? `Another short, in ${SECTORS[e.a]}. The grid won’t stand two for long.` : `There’s a short in ${SECTORS[e.a]}. It’ll take the whole grid. Somebody cut it off.`;
    }
    case 'cutOff':
      if (snap.grid === 0) return null;
      return hive ? null : snap.regions.some((r) => r.shorting) ? 'That’s one of them. There’s still a short out there.' : `Got it. The grid’s settling. ${SECTORS[e.b]} stays dark until that cradle’s mended.`;
    case 'sealed':
      return hive || !snap.regions[e.b].burst ? null : `That’s the leak. ${tank(snap)}, and no more till that pipe’s mended.`;
    case 'repaired':
      return stations?.[e.b]?.what !== STATION.machine || stations[e.b].sector !== 5 ? null
        : hive ? 'They’ve got the pump going. That’s spray for all of them.' : 'The pump’s turning. That’s spray for the wait.';
    case 'coreFed':
      if (hive) return cores === 0 ? 'The lift has its power.' : cores <= 2 ? `They’re loading the lift. ${count(cores)} more cell${cores === 1 ? '' : 's'}.` : null;
      return cores && cores === snap.toFind ? `Cell received. The other ${cores === 1 ? 'one is' : `${small(cores)} are`} still under a lid somewhere.` : cores ? `Cell received. ${count(cores)} to go.` : ore ? `That’s every cell. Now ${ore} more richium.` : 'That’s everything. Call the lift.';
    case 'oreBanked':
      if (hive || ore || e.b <= 0 || snap.ore - e.b >= snap.quota) return null;
      return cores ? `Quota’s met. Still short ${plural(cores, 'cell')}.` : 'That’s everything. Call the lift.';
    case 'kitLost': {
      // Only worth the airtime if nobody else has one that holds.
      if (hive || e.b !== KIT.harness || [...actors.values()].some((a) => a.alive && a.harnessed)) return null;
      return e.a === snap.slot ? 'Your harness has torn. It’s all by hand until the repair bench has seen it.'
        : `${name(e.a)}’s harness has torn. It’s all by hand until that’s mended.`;
    }
    case 'eaten':
      if (e.a === snap.slot) return null;
      if (hive) return left > 1 ? `${count(left)} left.` : left ? 'Only one left. Listen for the heart.' : null;
      if (!actors.get(snap.slot)?.alive) return null;
      return left === 1 ? `We’ve lost ${name(e.a)}. You’re the only signal down there.` : `We’ve lost ${name(e.a)}’s signal.`;
    case 'act':
      if (snap.lift || snap.grid === 0) return null;
      if (e.a === 1) return hive ? 'You’re learning how they move. Press them.' : 'They’re learning how you move. Stay close to each other.';
      return hive ? 'They’re tiring, and our gas bites deeper. Finish it.' : 'That gas is getting into everything. Finish up while things still work.';
    case 'liftCalled':
      if (snap.grid === 0) return hive ? 'They’ve called the lift. Cut them off at the gate.' : 'Lift’s on its way. Hold the gate until it lands.';
      return hive ? 'They’ve called the lift, and they still have lights. Go to the shaft.' : 'Lift’s on its way. Fill your cans and hold the gate until it lands.';
    case 'liftHere': return hive ? 'It’s open. Don’t let them leave.' : 'It’s down. Get in.';
    default: return null;
  }
}
