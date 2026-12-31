// Dispatch and the hive each speak from what their own side already knows.
import { fixturePicture, searchForCell, tapPicture } from './illustrations.js';
import { KIT, STATION } from './core.js';
import { PIPE_REPAIR_GEAR, condition, gear } from './workshop.js';
import { MACHINES, SECTORS, lastLegs, list } from './regions.js';
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n) => NUMBER[n] ?? String(n);
const small = (n) => count(n).toLowerCase();
const plural = (n, word) => `${small(n)} ${word}${n === 1 ? '' : 's'}`;

/** The first thing anyone hears. */
export const welcome = ({ snap, actors }) => (actors.get(snap.slot)?.mimic
  ? 'Copy a prop. Fold into it and wait for a hand.'
  : `The lift wants ${plural(snap.coresNeeded - snap.cores, 'cell')} and ${snap.quota} richium. Call it from the gate.`);

/** A second cue for the cells that cannot be found by following the blue glow. */
export const unfound = ({ snap, actors }) => actors.get(snap.slot)?.mimic || !snap.toFind ? null
  : snap.toFind === 1 ? '1 cell under a lid' : `${snap.toFind} cells under lids`;

function broken(st, snap, hive) {
  if (!st) return null;
  if (st.what === STATION.bench) return hive ? 'Bench down. Their harness stays torn.' : 'Repair bench down. Bring the wrench.';
  if (st.what === STATION.kitBench) return hive ? 'Kit rack shut.' : 'Kit bench down. Bring the wrench.';
  if (st.what === STATION.strings) return `${SECTORS[st.sector]} · Lights cut`;
  if (hive) return st.sector === 5 ? 'Pump down. Ambush the repair.' : null;
  if (st.sector === 5) return `Pump down · ${snap.stock} left in the tank`;
  return `${MACHINES[st.sector].name} down in ${SECTORS[st.sector]}`;
}

/** Only the latest call about the same job belongs on the radio. */
const calls = {
  gridLost: ['grid', ['power', 'barred']],
  repaired: ['pump', ['pump', 'clear']],
  shorted: ['grid', ['short', 'power']],
  cutOff: ['grid', ['short', 'clear']],
  eaten: ['loss', ['lost']],
  liftCalled: ['order', ['call', 'lift']],
};
export function radioCue(e, snap, scenery, hive) {
  if (e.what === 'kitLost') return ['tool', [gear[e.b].icon, 'bench']];
  if (e.what === 'rupture') return ['line', [tapPicture(scenery, e.a), 'hand']];
  if (e.what === 'sealed') return ['line', [tapPicture(scenery, e.b), PIPE_REPAIR_GEAR]];
  if (e.what === 'sabotage') {
    const st = scenery.stations[e.a], subject = fixturePicture(st, scenery);
    return [st.what === STATION.valve ? 'line' : subject, [subject, 'broken']];
  }
  if (e.what === 'coreFed' || e.what === 'oreBanked') {
    if (hive) return ['order', ['cell', 'socket']];
    if (snap.cores < snap.coresNeeded) return ['order', snap.toFind === snap.coresNeeded - snap.cores ? searchForCell() : ['cell', 'socket']];
    if (snap.ore < snap.quota) return ['order', ['heap', 'cart']];
    return ['order', ['call', 'lift']];
  }
  if (e.what === 'liftHere') return ['order', hive ? ['grip', 'emptyLift'] : ['walker', 'aboard']];
  if (e.what === 'act') return ['act', e.a === 1 ? ['mimic', 'run'] : ['spore', 'short']];
  return calls[e.what];
}

/** What to say about an event, or `null`. `name` turns a slot into a name. */
export function dispatchLine(e, { snap, actors, stations }, name) {
  const hive = actors.get(snap.slot)?.mimic, left = [...actors.values()].filter(a => !a.mimic && a.alive).length;
  const cores = Math.max(0, snap.coresNeeded - snap.cores), ore = Math.max(0, snap.quota - snap.ore);
  switch (e.what) {
    case 'gridLost':
      return hive ? 'Lights out. Hunt them down.' : e.a === 1 ? 'One cradle left. Grid lost.' : 'Grid lost. Finish the load.';
    case 'sabotage':
      return broken(stations?.[e.a], snap, hive);
    case 'rupture':
      return hive ? null : `${SECTORS[e.a]} · Shut the leak`;
    case 'shorted': {
      if (!snap.grid) return null;
      const held = lastLegs(snap)?.map(r => SECTORS[r]);
      if (held) return hive ? `Break either · ${list(held)}` : `${SECTORS[e.a]} · Last two cradles`;
      const more = snap.regions.filter(r => r.shorting).length > 1;
      return `${SECTORS[e.a]} · ${hive ? 'Guard the short' : more ? 'Another short!' : 'Cut the short'}`;
    }
    case 'cutOff':
      if (hive || !snap.grid) return null;
      return snap.regions.some(r => r.shorting) ? 'Another short is still live.' : 'Grid settling. Repair the cradle.';
    case 'sealed':
      return hive || !snap.regions[e.b].burst ? null : 'Leak shut · Mend the pipe';
    case 'repaired':
      return stations?.[e.b]?.what === STATION.machine && stations[e.b].sector === 5 ? 'Pump repaired.' : null;
    case 'coreFed':
      if (hive) return cores === 0 ? 'They have every cell.' : cores <= 2 ? `They need ${plural(cores, 'cell')}.` : null;
      if (cores && cores === snap.toFind) return unfound({ snap, actors });
      if (cores) return `${cores} more cell${cores === 1 ? '' : 's'}`;
      return ore ? `Cells full · ${ore} more richium` : 'Call the lift!';
    case 'oreBanked':
      if (hive || ore || e.b <= 0 || snap.ore - e.b >= snap.quota) return null;
      return cores ? `Cart full · ${cores} more cell${cores === 1 ? '' : 's'}` : 'Call the lift!';
    case 'kitLost':
      if (e.a === snap.slot) return `Your ${gear[e.b].short.toLowerCase()} is ${condition(e.b, 1).toLowerCase()}. Take it to the bench.`;
      if (hive || e.b !== KIT.harness || [...actors.values()].some(a => a.alive && a.harnessed)) return null;
      return `${name(e.a)} tore the last harness.`;
    case 'eaten':
      if (e.a === snap.slot) return null;
      if (hive) return left > 1 ? `${left} left` : left ? 'Last heart. Listen.' : null;
      if (!actors.get(snap.slot)?.alive) return null;
      return left === 1 ? `${name(e.a)} lost. You’re alone.` : `${name(e.a)} lost`;
    case 'act':
      if (snap.lift || !snap.grid) return null;
      if (e.a === 1) return hive ? 'You’re getting faster.' : 'Hunters are faster. Pair up.';
      return hive ? 'Your gas bites deeper.' : 'Gas bites deeper. Finish up.';
    case 'liftCalled':
      return hive ? 'Cut them off at the gate.' : 'Lift coming. Hold the gate.';
    case 'liftHere': return hive ? 'Stop every rider.' : 'Doors open. Get in!';
    default: return null;
  }
}
