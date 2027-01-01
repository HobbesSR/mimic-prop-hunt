// A pictured instruction reads from left to right: object, input, outcome.
// The card's two photographs identify it even when the reader switches sides.
import miniatures from '../../art/miniatures.json' with { type: 'json' };
import { KINDS, STATION } from './core.js';
import { MACHINES } from './regions.js';
import { valveNumber } from './spray-line.js';
import { svg } from './glyphs.js';
import { INK, SIGN_INK } from './palette.js';
import { gesture } from './gestures.js';
import { PIPE_REPAIR_GEAR, REPAIR_GEAR } from './workshop.js';

const objects = new Set([...Object.keys(miniatures.models), ...Object.keys(miniatures.portraits)]);

const props = new Map(Object.entries(miniatures.models)
  .filter(([, recipe]) => recipe.library === 'props' && !recipe.variant)
  .map(([key, recipe]) => [recipe.models[0], key]));

export const propPicture = kind => props.get(KINDS[kind]?.name);
export const searchForCell = (lid = 'case') => [lid, 'E + mouse', 'cell'];

const fixtures = {
  [STATION.bench]: 'bench', [STATION.kitBench]: 'kitBench', [STATION.receptacle]: 'socket',
  [STATION.strings]: 'strings',
};
export const tapPicture = (scenery, sector) => 'valve-' + valveNumber(scenery, sector);
export const valveTag = number => number ? `<strong class="valve-number">${number}</strong>` : '';
export function fixturePicture(st, scenery) {
  if (st?.what === STATION.valve) return tapPicture(scenery, st.sector);
  return st?.what === STATION.machine ? MACHINES[st.sector].sign : fixtures[st?.what] ?? 'machine';
}

// The same load, creature or plant can change state during an instruction.
export const examples = {
  aboard: ['lift', 'rise', INK.mist],
  stowaway: ['lift', 'mimic', INK.bruise],
  fed: ['charged', 'clear', INK.mist],
  loaded: ['full-cart', 'clear', INK.mist],
  possible: ['cell', 'unknown', INK.lamp],
  isolated: ['socket', 'barred', INK.bone],
  emptyLift: ['lift', 'barred', INK.raw],
  hiding: ['case', 'mimic', INK.bruise],
  dry: ['spray', 'barred', INK.raw],
  short: ['socket', 'broken', INK.raw],
  brokenPump: ['pump', 'broken', INK.raw],
  lampOff: ['lamp', 'barred', INK.raw],
  freed: ['walker', 'clear', INK.mist],
  echo: ['locker', 'sonar', INK.bruise],
  leaking: ['valve', 'leak', INK.mist],
  shut: ['valve', 'barred', INK.bone],
  collared: ['valve', 'collar', SIGN_INK.collar],
  trusted: ['scan', 'clear', INK.mist],
  lost: ['miner', 'skull', INK.raw],
  rider: ['walker', 'rise', INK.mist],
  stranded: ['walker', 'barred', INK.warning],
  caught: ['grip', 'wait', INK.warning],
  crewWin: ['miner', 'trophy', INK.lamp],
  hiveWin: ['mimic', 'trophy', INK.lamp],
  swift: ['mimic', 'run', INK.bruise],
  missed: ['mimic', 'barred', INK.raw],
  hitchhiker: ['mimic', 'rise', INK.bruise],
};
// The owner sees the legs while moving and the hive mark once folded.
const disguises = new Map();
for (const prop of props.values()) {
  if (prop === 'socket') continue;
  const folded = 'hiding-' + prop;
  const calling = 'calling-' + prop;
  examples[folded] = [prop, 'mimic', INK.bruise];
  examples[calling] = [prop, 'sonar', INK.amber];
  const walking = prop === 'case' ? 'shell' : 'shell-' + prop;
  objects.add(walking);
  const open = miniatures.models[prop].opens ? 'open-' + prop : null;
  const foldedOpen = open && 'hiding-' + open;
  if (open) {
    objects.add(open);
    examples[foldedOpen] = [open, 'mimic', INK.bruise];
  }
  disguises.set(prop, { prop, open, walking, folded, foldedOpen, calling });
}
export const disguise = kind => disguises.get(propPicture(kind));

const stages = { grown: 3, smaller: 2, bud: 1, cleared: 0 };

export function pips(n, of) {
  return `<span class="pips">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
}

export function picture(name) {
  if (Array.isArray(name)) return name.map(picture).join('<b>+</b>');
  const tap = /^valve-(\d+)$/.exec(name);
  if (tap) return `<span class="example">${picture('valve')}${valveTag(tap[1])}</span>`;
  if (Object.hasOwn(stages, name)) {
    const stage = stages[name];
    return `<span class="growth stage-${stage}">${picture('spore')}${stage ? '' : svg('clear')}${pips(stage, 3)}</span>`;
  }
  if (examples[name]) {
    const [model, mark, ink] = examples[name];
    return `<span class="example ${name}">${picture(model)}${name === 'aboard' || name === 'stowaway' ? picture('walker') : ''}
      <span style="color:${ink}">${svg(mark)}</span></span>`;
  }
  if (objects.has(name)) return `<img class="mini" src="assets/item-${name}.webp" alt="">`;
  return `<i style="color:${SIGN_INK[name] ?? INK.bone}">${svg(name)}</i>`;
}

// An arrow always leads to the next physical step. Keep names and chat out of this markup.
export function routeArt(steps) {
  return steps.map(item => {
    const keys = typeof item === 'string' && gesture(item);
    return `<span class="subject">${keys || picture(item)}</span>`;
  }).join('<b>→</b>');
}

export function showPicture(element, subject) {
  const key = String(subject ?? '');
  if (element.dataset.subject === key) return;
  element.hidden = !subject;
  element.dataset.subject = key;
  element.innerHTML = subject ? picture(subject) : '';
}

// Each step pairs its subject with the visible result of the input. A shot
// with no input (such as an approaching rescue) only needs the subject.
export const lessonArt = {
  search: { photo: 'search', steps: [['case', 'scan'], ['bolt', 'harness']], why: 'Keep a friend watching your back.' },
  sweep: { photo: 'sweep', preview: ['scan', 'drill'],
    steps: [['scan', 'target'], ['walker', 'case'], ['case', 'scan'], ['bolt', 'drill'], ['scan', 'target'], ['case', 'servo']],
    why: 'A drill can answer. So can a hunter.' },
  cell: { photo: 'cell', preview: ['cell', 'lampOff'], steps: [['walker', 'cell'], ['cell', 'lampOff'], ['lampOff', 'headlamp']], why: 'Take the cell, then switch on your headlamp.' },
  relight: { photo: 'empty', preview: ['cell', 'lamp'], steps: [['cell-hauler', 'socket'], ['cell', 'lamp']], why: 'Light the way for a teammate.' },
  ore: { photo: 'ore', preview: ['heap', 'cart'], steps: [['seam', 'heap'], ['heap', 'ore-hauler'], ['ore-hauler', 'cart'], ['heap', 'cart'], ['miner', 'spray']], why: 'The cart pays for your ride.' },
  kit: { photo: 'wall', preview: ['crimper', 'kit'], steps: [['hook', 'crimper'], ['crimper', 'kit'], ['kitBench', 'kit-hauler']], why: 'Hold to make a kit. Tap to take one.' },
  bench: { photo: 'vise', preview: ['bench', 'drill'], steps: [['bench', 'drill'], ['drill', 'drop']], why: 'A broken tool stays with you. The bench is where it gets mended.' },
  repair: { photo: 'repair', preview: [REPAIR_GEAR, 'pump'], steps: [['kitBench', 'kit-hauler'], [REPAIR_GEAR, 'pump']], why: 'Get spray flowing to the tank.' },
  valve: { photo: 'leak', preview: ['leaking', 'valve'], steps: [['leaking', 'shut'], [['crimper', 'kit'], 'valve']], why: 'Stop the leak, then splice the pipe.' },
  isolate: { photo: 'sparks', steps: [['short', 'isolated']], why: 'One short can darken the mine.' },
  prune: { photo: 'bud', preview: ['spray', 'cleared'], steps: [['smaller', 'bud'], ['bud', 'cleared']], why: 'A surviving bud grows back.' },
  drill: { photo: 'crown', preview: ['drill', 'cleared'], steps: [['drill', 'smaller'], ['smaller', 'cleared']], why: 'Save spray. Spend time.' },
  rescue: { photo: 'rescue', preview: ['spray', 'freed'], steps: [['miner', 'spray'], ['walker', 'grip'], ['spray', 'freed']], why: 'A single hit can save them.' },
  haul: { photo: 'pull', preview: ['hand', 'freed'], steps: [['grip', 'hand'], ['hand', 'freed']], why: 'Follow the swing to break the grip.' },
  decoy: { photo: 'locker', preview: ['locker', 'mimic'], steps: [['locker', 'scan'], ['spray', 'mimic']], why: 'A pulse exposes the hunter.' },
  lift: { photo: 'gate', preview: ['call', 'aboard'], steps: [['cell', 'fed'], ['call', 'lift'], ['lift', 'rise'], ['walker', 'aboard']], why: 'The crew needs just one free miner aboard.' },
  copy: { photo: 'copy', preview: ['shell', 'hiding'], steps: [['open-case', 'shell'], ['open-case', 'case'], ['shell', 'hiding'], ['hiding', 'sonar']], why: 'Become the box they need.' },
  lure: { photo: 'lure', preview: ['hiding-locker', 'scan'], steps: [['shell-locker', 'hiding-locker'], ['hiding-locker', 'scan'], ['scan', 'calling-locker'], ['calling-locker', 'walk']], why: 'Let a miner’s scanner lead them to you.' },
  root: { photo: 'root', preview: ['hiding-barrel', 'bud'], steps: [['shell-barrel', 'hiding-barrel'], ['hiding-barrel', 'sonar'], ['hiding-barrel', 'spore'], ['target', 'bud']], why: 'Make their next repair expensive.' },
  short: { photo: 'short', steps: [['kitBench', 'broken']], why: 'Stop the crew making repair kits.' },
  spring: { photo: 'spring', preview: ['back', 'grip'], steps: [['miner', 'back'], ['back', 'grip']], why: 'Face the back of the helmet.' },
  retreat: { photo: 'retreat', preview: ['shell', 'mimic'], steps: [['back', 'grip'], ['spray'], ['mimic', 'shade'], ['shade'], ['shell', 'mimic']], why: 'Darkness helps you recover.' },
  clutch: { photo: 'clutch', preview: ['hand', 'grip'], steps: [['back', 'grip'], ['hand'], ['grip', 'lost']], why: 'Pull the other way.' },
  call: { photo: 'latch', steps: [['scan', 'trusted'], ['bolt', 'grip']], why: 'Make a hunter read clear.' },
};

export function lessonPreview(id) {
  const art = lessonArt[id];
  return art.preview ?? art.steps[0];
}

// A successful drill leaves one field-guide diagram to use on the next shift.
export const takeaways = {
  search: ['miner', 'R', 'spray', 'Cover the opener'],
  sweep: ['servo', '', 'run', 'Your speed boost counts down'],
  decoy: ['trusted', '', 'spray', 'A clear scan can lie'],
  cell: ['lampOff', 'F', 'headlamp', 'Switch on your headlamp'],
  ore: [['fed', 'loaded'], '', 'call', 'Both unlock the call'],
  rescue: ['walker', 'W', 'freed', 'Run together'],
  haul: ['hand', 'Mouse', 'freed', 'Follow the swing'],
  lift: ['walker', 'W', 'aboard', 'One free miner wins'],
  relight: ['cell', 'E + mouse', 'lift', 'Take it home later'],
  kit: ['kitBench', 'E', 'kit-hauler', 'Tap to take a kit'],
  bench: ['drill', 'Q', 'drop', 'Leave it for a partner'],
  repair: ['valve', 'E + mouse', 'spray', 'Refill at a full tap'],
  valve: [PIPE_REPAIR_GEAR, 'E + mouse', 'valve', 'Mend the pipe'],
  isolate: [REPAIR_GEAR, 'E + mouse', 'lamp', 'Restore the cradle'],
  prune: ['grown', 'Left mouse', 'smaller', 'One shot per stage'],
  drill: ['bud', 'Keep holding E', 'cleared', 'Finish the root'],
  copy: ['hiding', 'Wait', 'grip', 'Catch the opener'],
  lure: ['calling-locker', 'Wait', 'walk', 'Listen for a reply'],
  spring: ['bolt', 'Left mouse', 'grip', 'Busy hands are exposed'],
  retreat: ['shell', 'R', 'mimic', 'Run bare in darkness'],
  clutch: ['grip', 'Mouse', 'lost', 'Swing against the pull'],
  root: ['bud', 'Wait', 'grown', 'Gas eats nearby machines'],
  short: ['spore', 'Wait', 'brokenPump', 'Gas cuts the supply'],
  call: ['bolt', 'Wait', 'grip', 'Wait for the last pull'],
};

export const rows = {
  'lift cart': [
    ['cell', 'E + mouse', 'charged', 'Fill the sockets'],
    ['heap', 'Hold E', 'cart', 'Load the cart'],
    takeaways.ore,
    ['call', 'E + mouse', 'lift', 'Call the lift'],
    takeaways.lift,
  ],
  'search bolt': [
    takeaways.search,
    ['case', 'E + mouse', 'bolt', 'One opens'],
    ['bolt', 'Release E', 'eye', 'Check before the last pull'],
  ],
  'scan expose': [
    ['case', 'Hold right mouse', 'scan', 'Costs time and fuel'],
    ['scan', '', 'mimic', 'A pulse exposes it'],
    takeaways.decoy,
  ],
  'sweep servo': [
    ['scan', 'V', 'target', 'Spend a sweep'],
    ['target', 'Hold Tab', 'plan', 'See the search area'],
    ['case', 'Hold right mouse', 'scan', 'Check before you open'],
    ['bolt', 'E + mouse', 'drill', 'A drill carries a tag'],
    ['case', 'E + mouse', 'servo', 'Try a quiet lid too'],
    takeaways.sweep,
  ],
  'rescue spray': [
    ['mimic', 'Mouse', 'eye', 'Face the lunge'],
    ['miner', 'R', 'spray', 'Draw before it grabs'],
    ['spray', 'Hold left mouse', 'target', 'Fire before the grip closes'],
  ],
  'retreat spray': [
    ['miner', 'R', 'spray', 'A friend draws'],
    ['spray', 'Left mouse', 'mimic', 'Hit the arms'],
    takeaways.rescue,
  ],
  'rescue pull': [
    ['grip', 'E', 'hand', 'Take hold'],
    takeaways.haul,
    ['grip', 'F', 'headlamp', 'Light makes it easier'],
  ],
  'search find': [
    [...searchForCell(), 'Find a cell…'],
    ['harness', '', 'fuel', '…or gear and fuel'],
    ['case', 'E + mouse', 'pipeTool', 'Find a spare wrench or crimper'],
    ['flare', 'G', 'lamp', 'Tank full? Throw a flare'],
  ],
  'cell carry': [
    ['cell', 'E + mouse', 'cell-hauler', 'Take it. Lights out.'],
    takeaways.cell,
    ['cell', 'E + mouse', 'charged', 'Seat it at the lift'],
  ],
  'empty relit': [
    ['shade', 'Mouse', 'socket', 'Look for a red ring'],
    ['cell', 'E + mouse', 'lamp', 'Relight this route'],
    takeaways.relight,
  ],
  'ore pick': [
    ['pick', 'E + mouse', 'seam', 'Aim at the gold'],
    ['drill', 'Hold E', 'heap', 'Drill the whole seam'],
    ['heap', 'E', 'ore-hauler', 'Look down. Pick up.'],
  ],
  'heap cart': [
    ['heap', 'Q', 'hand', 'Drop a load'],
    ['harness', 'E', ['heap', 'cell'], 'Carry two at speed'],
    ['heap', 'Hold E', 'cart', 'Unload at the gate'],
    ['bench', 'E + mouse', 'harness', 'Mend worn straps'],
  ],
  'wall kit': [
    ['hook', 'E', 'crimper', 'Take one tool'],
    ['crimper', 'E + mouse', 'kit', 'Make a kit'],
    takeaways.kit,
    takeaways.valve,
  ],
  'vise mend': [
    ['drill', 'Hold E', 'heap', 'Each cut wears the bit'],
    ['spore', '', ['crimper', 'drill'], 'Gas eats tools too'],
    ['bench', 'E + mouse', 'harness', 'Tighten worn straps'],
    ['bench', 'E + mouse', 'drill', 'Mend it without a kit'],
    takeaways.bench,
  ],
  'wire pump': [
    ['crimper', 'E + mouse', 'kit', 'Match the numbers'],
    ['kitBench', 'E', 'kit-hauler', 'Take it off the rack'],
    [REPAIR_GEAR, 'E + mouse', 'pump', 'Mend the pump'],
  ],
  'leak valve': [
    ['leak', 'Hold Tab', 'leaking', 'Find the leak'],
    ['leaking', 'E + mouse', 'shut', 'Stop the drain'],
    takeaways.valve,
    takeaways.repair,
    [['collar', 'valve'], 'E + mouse', 'collared', 'Protect a sound pipe'],
  ],
  'repair kit': [
    ['press', '', 'heap', 'Processing makes ore'],
    ['still', '', 'spray', 'Refinery adds spray'],
    ['maker', '', 'kit', 'Maintenance makes kits'],
    ['battery', '', 'power', 'Quarters slows shorts'],
  ],
  'bud crown': [
    ['walker', 'R', 'spray', 'Aim at the root'],
    takeaways.prune,
    ['smaller', 'Left mouse', 'bud', 'Keep it shrinking'],
    ['bud', 'Left mouse', 'cleared', 'Kill the root'],
  ],
  'crown cut': [
    ['drill', 'Mouse', 'target', 'Aim at the foot'],
    ['grown', 'Hold E', 'smaller', 'Spin up and cut'],
    ['smaller', 'Keep holding E', 'bud', 'Keep holding'],
    takeaways.drill,
  ],
  'sparks isolate': [
    ['broken', '', 'power', 'A short drains the grid'],
    ['short', 'E + mouse', 'isolated', 'Cut off the short'],
    takeaways.isolate,
  ],
  'dial gate': [
    ['spray', 'R', 'target', 'Cover the caller'],
    ['call', 'E + mouse', 'wait', 'Steer into green'],
    ['wait', 'Hold E', 'lift', 'Keep the needle still'],
    ['walker', 'W', 'aboard', 'Board before it leaves'],
  ],
  'copy shell': [
    [['mimic', 'open-case'], 'E', 'shell', 'Copy the crate'],
    ['open-case', 'F', 'case', 'Shut an open lid'],
    ['shell', 'Space', 'hiding', 'Fold into cover'],
    takeaways.copy,
    ['grip', 'Wait', 'lost', 'Eat every miner'],
  ],
  'echo sonar': [
    ['hiding-locker', 'Wait', 'walk', 'Listen for steps'],
    ['echo', 'Right mouse', 'walker', 'Freeze every miner’s pose'],
    ['sonar', '', 'cell-hauler', 'Gold shows tools and loads'],
    ['sonar', '', 'eye', 'They hear the pulse too'],
  ],
  'lure reply': [
    ['open-locker', 'F', 'locker', 'Shut the door outside the Shaft'],
    ['shell-locker', 'Space', 'hiding-locker', 'Fold all the way in'],
    ['hiding-locker', 'E', 'calling-locker', 'Tap, then stay folded'],
    takeaways.lure,
    ['calling-locker', 'E', 'hiding-locker', 'Tap again to go quiet'],
  ],
  'bluff latch': [
    ['scan', 'A or D', 'clear', 'Steer into green'],
    ['clear', 'Wait', 'locker', 'Let go. Correct drift.'],
    takeaways.call,
  ],
  'spring lunge': [
    ['hiding', 'Wait', 'back', 'Wait for their back'],
    ['mimic', 'Left mouse', 'grip', 'Spring from behind'],
    takeaways.spring,
  ],
  'catch clutch': [
    ['grip', '', 'hand', 'Watch the rescuer'],
    takeaways.clutch,
    [['mimic', 'mimic'], 'Left mouse', 'back', 'Partner grabs rescuer'],
  ],
  'root crown': [
    ['hiding-barrel', 'Wait', 'spore', 'Stay folded to ripen'],
    ['target', 'G', 'bud', 'Plant on clear floor'],
    takeaways.root,
  ],
  'short pump': [
    takeaways.short,
    ['spore', '', 'short', 'Start a short'],
    ['kitBench', 'Hold E', 'broken', 'Wreck the kit bench'],
  ],
  'retreat shade': [
    ['spray', 'A or D', 'shade', 'Steer into shade'],
    ['mimic', 'Wait', 'clear', 'Let the ringing fade'],
    ['shell', 'R', 'mimic', 'Shed to run'],
  ],
  'shell short': [
    ['hiding', 'Wait', 'grip', 'Ambush the opener'],
    takeaways.retreat,
    ['harness', 'Left mouse', 'heap', 'Pin them to spill cargo'],
  ],
  'console gate': [
    ['call', 'Wait', 'lift', 'Watch the gate'],
    ['walker', '', 'aboard', 'They need one free miner'],
    ['back', 'Left mouse', 'grip', 'Stop them boarding'],
    ['grip', 'Wait', 'emptyLift', 'Leave the cage empty'],
  ],
};

export function diagram(scenes) {
  return rows[scenes].map(([from, key, to, caption]) =>
    `<li><span class="subject" aria-hidden="true">${picture(from)}</span>
      <span class="operation" title="${key}">${gesture(key)}<span class="spoken">${key}</span></span>
      <span class="subject" aria-hidden="true">${picture(to)}</span><span>${caption}</span></li>`).join('');
}
