// The voice on the radio, and the one the hive hears. They only say what both sides are already told.
import { SECTORS } from './regions.js';
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n) => NUMBER[n] ?? String(n);
const small = (n) => count(n).toLowerCase();
const plural = (n, word) => `${small(n)} ${word}${n === 1 ? '' : 's'}`;

/** The first thing anyone hears. */
export const welcome = ({ snap, actors }) => (actors.get(snap.slot)?.mimic
  ? 'They struck gas. Find a shell. Stay hidden to grow a spore.'
  : `We struck gas in Excavation. Bring ${plural(snap.coresNeeded - snap.cores, 'cell')} and ${snap.quota} richium. Watch the furniture.`);

/** What to say about an event, or `null`. `name` turns a slot into a name. */
export function dispatchLine(e, { snap, actors }, name) {
  const hive = actors.get(snap.slot)?.mimic, left = [...actors.values()].filter((a) => !a.mimic && a.alive).length;
  const cores = Math.max(0, snap.coresNeeded - snap.cores), ore = Math.max(0, snap.quota - snap.ore);
  switch (e.what) {
    case 'gridLost':
      return hive ? 'Grid down. Keep them off the yellow console until the car passes.'
        : 'We lost the grid. The car’s falling. Finish loading and catch it at the yellow console!';
    case 'sabotage':
      return hive ? `They’ll need to fix ${SECTORS[e.a]}. Give them a reason to open you.`
        : `Short in ${SECTORS[e.a]}. Wire up the machine or find an amber case there. Watch for copies.`;
    case 'coreFed':
      if (e.b !== 0) return null;
      if (hive) return cores === 0 ? 'The lift has its power.' : cores <= 2 ? `They’re feeding the lift. ${count(cores)} more.` : null;
      return cores ? `Cell received. ${count(cores)} to go.` : ore ? `Lift has power. Now ${ore} more richium.` : 'That’s everything. Call the lift.';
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
      if (snap.grid === 0) return hive ? 'They caught the lift. Cut them off at the gate.' : 'Brake caught. Hold the gate until the car arrives.';
      return hive ? 'They’ve called the lift. The last lights are dying. Go to the shaft.' : 'Lift’s on its way. It’s drawing on the Shaft’s own lights, and they won’t last.';
    case 'liftHere': return hive ? 'It’s open. Don’t let them leave.' : 'It’s down. Get in.';
    default: return null;
  }
}
