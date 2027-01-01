// What a shift was like for each person in it, worked out from the core's report. No page needed.
import { END, KINDS, KIT, OUTCOME } from './core.js';
import { gear } from './workshop.js';
import { propPicture } from './illustrations.js';
import { aboard } from './stage.js';
import { crewState } from './cast.js';

/** One ending for the last suit or hunter you controlled. Stowaway belongs to the whole match. */
export function result(snap, me) {
  const { outcome, stowaway } = snap;
  const [scene, note] = {
    [OUTCOME.escaped]: [stowaway ? 'stowaway' : 'aboard', stowaway ? 'A mimic rode up with the crew.' : ''],
    [OUTCOME.eaten]: ['emptyLift', me.mimic ? 'Nobody left.' : 'The company is already hiring.'],
    [OUTCOME.dark]: ['lampOff', 'The winch shut down before the crew called the lift.'],
    [OUTCOME.abandoned]: ['emptyLift', 'The lift left empty.'],
  }[outcome];
  if (!me.mimic) {
    const [title, portrait, how] = {
      aboard: ['You got out', 'rider', 'Got out'],
      lost: ['You were eaten', 'lost', 'Eaten'],
      behind: ['Left behind', 'stranded', 'Left behind'],
    }[crewState(me, outcome)];
    const others = !me.escaped && outcome === OUTCOME.escaped && !stowaway;
    return { title, portrait, how, scene, note: others ? 'The crew got out.' : note };
  }
  if (outcome !== OUTCOME.escaped) {
    const how = { [OUTCOME.eaten]: 'Nobody left', [OUTCOME.dark]: 'Missed the lift', [OUTCOME.abandoned]: 'Nobody got out' }[outcome];
    return { title: 'The mine is yours', portrait: 'hiveWin', how, scene, note };
  }
  if (stowaway && me.alive && aboard(me)) {
    return { title: 'You rode up', portrait: 'hitchhiker', how: 'Rode up with them', scene, note: 'There’s a whole town up there.' };
  }
  return { title: 'They got away', portrait: 'missed', how: 'They got away', scene, note };
}

export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const a = (word) => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
export const shape = h => {
  const prop = KINDS[h.kind].says;
  return prop === 'gas cylinders' ? 'a pair of gas cylinders' : a(`${h.used ? 'open ' : ''}${prop}`);
};
const total = (list) => list.reduce((n, x) => n + x, 0);

/** Every hiding place worth a mark, with who it caught. A shell that never settled is not one. */
export function hidingPlaces(report) {
  const victims = new Map();
  for (const { what, time, a: victim, b: hunter } of report.beats) {
    if (what !== 'eaten') continue;
    const fate = report.fates[victim];
    if (!fate || fate.native || fate.by !== hunter) continue;
    // A hunter cannot hide again while holding someone. Equal waits can belong to different catches.
    const hide = report.hides.findLast((h) => h.slot === hunter && h.to <= time);
    if (hide && hide.kind === fate.kind && hide.end === fate.how) victims.set(hide, victim);
  }
  const places = report.hides.map((h) => ({
    ...h, time: h.to - h.from, walked: total(h.passes), caught: victims.get(h) ?? -1,
  })).filter((h) => h.time >= 3 || h.caught >= 0);
  const worth = (h) => (h.caught >= 0 ? 40 : 0) + h.walked * 25 + h.fooled * 35 + h.time;
  return places.sort((p, q) => worth(q) - worth(p));
}

/** One line on a hiding place, in the order it matters. */
export function tell(h, name) {
  const parts = [`${clock(h.time)} as ${shape(h)}`];
  if (h.walked) parts.push(`walked past ${times(h.walked)}`);
  if (h.fooled) parts.push(h.fooled === 1 ? 'fooled a scan' : `fooled ${h.fooled} scans`);
  if (h.caught >= 0) parts.push(`${h.end === END.opened ? 'opened by' : 'took'} ${name(h.caught)}`);
  else if (h.end === END.stripped) parts.push('driven out');
  return parts.join(', ');
}

/** How a miner was caught, for the words over their body and the report. `name` turns a slot into a name. */
export function fateLine(f, name, yours = true) {
  const them = name(f.by), you = yours ? 'you' : 'them';
  if (f.native) return `${them} came up behind ${you}.`;
  const what = shape(f), waited = f.waited >= 3 ? ` for ${clock(f.waited)}` : '';
  const line = f.how === END.opened ? `${them} was the ${what.replace(/^an? /, '')} ${yours ? 'you' : 'they'} reached into. It had been waiting${waited || ' there'}.`
    : `${them} had been ${what}${waited}.`;
  if (f.lied) return `${line} ${yours ? 'You' : 'They'} scanned it, and it held its breath.`;
  if (f.yours > 0) return `${line} ${yours ? 'You' : 'They'} had walked past it ${times(f.yours)}.`;
  if (f.passes > 0) return `${line} The crew had walked past it ${times(f.passes)}.`;
  return line;
}

/**
 * Titles for the shift. Each goes to one person, and the players' own come first.
 * `actors` are the last snapshot's, and `name` turns a slot into a name.
 */
export function honours(report, actors, name, mine = new Set()) {
  const places = hidingPlaces(report), out = [];
  const miners = actors.filter((x) => !x.mimic), hive = actors.filter((x) => x.mimic);
  const walked = (slot) => {
    const t = report.tracks[slot];
    let far = 0;
    for (let i = 3; i < t.length; i += 3) if (t[i - 1] >= 0 && t[i + 2] < 4) { const d = Math.hypot(t[i] - t[i - 3], t[i + 1] - t[i - 2]); if (d < 4) far += d; }
    return far;
  };
  /** The title goes to whoever scores highest, if that is enough. Between equals, to a player. */
  const give = (title, subject, from, score, least, text) => {
    const best = from.map((x) => ({ x, n: score(x) })).filter((c) => c.n >= least).sort((p, q) => q.n - p.n || mine.has(q.x.slot) - mine.has(p.x.slot))[0];
    if (best) out.push({ slot: best.x.slot, title, subject, text: text(best.n, best.x) });
  };
  const met = (slot, test) => total(report.hides.filter(test).map((h) => h.passes[slot] ?? 0));
  const opened = report.fates.map((f, slot) => ({ f, slot })).filter(({ f }) => f?.how === END.opened);
  const deaths = report.beats.filter((b) => b.what === 'eaten');
  const grabbed = new Set(report.beats.filter((b) => b.what === 'grapple').map((b) => b.a));

  give('Straight face', 'trusted', hive, (x) => x.stats[2], 1, (n) => `Scanned ${times(n)}, and read clear.`);
  const longest = [...places].sort((p, q) => q.time - p.time)[0];
  give('Part of the furniture', propPicture(longest?.kind), hive, (x) => (longest?.slot === x.slot ? longest.time : 0), 20, () => `${clock(longest.time)} as ${shape(longest)}.`);
  give('Open invitation', 'grip', hive, (x) => opened.filter(({ f }) => f.by === x.slot).length, 1, (n, x) => `${name(opened.find(({ f }) => f.by === x.slot).slot)} reached right in.`);
  give('In plain sight', 'eye', hive, (x) => total(report.hides.filter((h) => h.slot === x.slot).map((h) => total(h.passes))), 2, (n) => `The crew walked past ${times(n)}.`);
  give('Big appetite', 'lost', hive, (x) => x.stats[0], 2, (n) => `Ate ${n} of them.`);
  give('Never sat still', 'mimic', hive, (x) => x.stats[3], 150, (n) => `Crawled ${Math.round(n)} metres.`);

  give('Took its word', 'scan', miners, (x) => report.hides.filter((h) => h.trusted & (1 << x.slot)).length, 1, (n, x) => `Scanned ${name(report.hides.find((h) => h.trusted & (1 << x.slot)).slot)} and believed it.`);
  give('Walked right past', 'walk', miners, (x) => met(x.slot, () => true), 2, (n) => `Missed a hunter ${times(n)}.`);
  give('Good neighbour', 'freed', miners, (x) => x.stats[2], 1, (n) => `Pulled ${n === 1 ? 'someone' : `${n} people`} loose.`);
  give('Not today', 'aboard', miners, (x) => (x.escaped && !grabbed.has(x.slot) ? 1 + x.stats[1] : 0), 1, () => 'Got out without being touched.');
  give('Power hungry', 'cell', miners, (x) => x.stats[0], 2, (n) => `Brought in ${n} cells.`);
  give('Pack mule', 'heap', miners, (x) => x.stats[1], 6, (n) => `Banked ${n} richium.`);
  give('Pest control', 'spray', miners, (x) => x.stats[3], 2, (n) => `Drove off ${n} hunters.`);
  give('First to go', 'lost', miners, (x) => (deaths[0]?.a === x.slot ? 1 : 0), 1, () => `Eaten at ${clock(deaths[0].time)}.`);
  give('The long way round', 'walker', miners, (x) => walked(x.slot), 250, (n) => `Walked ${Math.round(n)} metres.`);

  // Two each at most, and the best of everyone's before anyone's second.
  const rank = new Map(), counted = out.map((h) => { const n = rank.get(h.slot) ?? 0; rank.set(h.slot, n + 1); return { ...h, n }; }).filter((h) => h.n < 2);
  return counted.sort((p, q) => mine.has(q.slot) - mine.has(p.slot) || p.n - q.n).map(({ n, ...h }) => h);
}

/** The moments worth stopping at, in words. */
export function moments(report, name) {
  const say = {
    coreFed: (b) => `${name(b.a)} loads a cell into the lift`,
    eaten: (b) => { const f = report.fates[b.a]; return `${name(b.b)} eats ${name(b.a)}${f && !f.native ? `, ${f.waited >= 3 ? `after ${clock(f.waited)} as` : 'from inside'} ${shape(f)}` : ''}`; },
    freed: (b) => (b.a === b.b ? `${name(b.a)} gets loose` : `${name(b.b)} gets ${name(b.a)} free`),
    bluffed: (b) => `${name(b.a)} scans ${name(b.b)} and reads it as clear`,
    scanMimic: (b) => `${name(b.a)} finds ${name(b.b)} with the scanner`,
    tagAnswered: (b) => `${name(b.b)} answers ${name(b.a)}’s gear sweep with a fake tag`,
    salvaged: (b) => `${name(b.a)} finds a servo boost`,
    kitLost: (b) => `${name(b.a)}’s ${gear[b.b].short.toLowerCase()} ${b.b === KIT.harness ? 'tears' : 'breaks'}`,
    rebuilt: (b) => `${name(b.a)} mends a ${gear[b.b].short.toLowerCase()} at the repair bench`,
    act: (b) => (b.a === 1 ? 'The hive grows bolder' : 'The gas gets into everything'),
    liftCalled: () => 'The lift is called', liftHere: () => 'The lift is here', liftGone: () => 'The lift leaves',
  };
  return report.beats.filter((b) => say[b.what]).map((b) => ({ ...b, text: say[b.what](b) }));
}
