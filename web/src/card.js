// One short card for every place in the mine: what it is, what it belongs to, how it is doing, and what it wants. The
// marks open it when you look at them and the prompt when you stand there, always in that order and in the same signs.
import { INK } from './palette.js';
import { KIT_RACK, ORE_CAP, STATION, yields } from './core.js';
import { BROKEN, markup, svg } from './glyphs.js';
import { MACHINES, SECTORS, SECTOR_PAINT, placeName, sectorAt } from './regions.js';
import { reaches, stoppage, valveNumber } from './spray-line.js';
import { valveTag } from './illustrations.js';
import { NEEDS, benchTool, condition, fault, gear, has, oreRoom, soundTool } from './workshop.js';

export const SPRAY = INK.mist;
const CELL = INK.cell, ORE = INK.amber, LIFT_INK = INK.lift;

const region = (sector) => ({ paint: SECTOR_PAINT[sector], text: placeName(sector) });
const product = { heap: ['Richium', ORE], spray: ['Spray', SPRAY], kit: ['Repair kits', NEEDS.kit.ink], power: ['Grid', INK.lamp] };
const gives = (icon) => ({ icon, text: product[icon][0], ink: product[icon][1] });
const LIFT_OF = { icon: 'lift', text: 'Lift', ink: LIFT_INK };
const good = (text) => ({ tone: 'good', text }), idle = (text) => ({ tone: 'idle', text }), bad = (text) => ({ tone: 'bad', text });
const lumps = (n) => `${n} lump${n === 1 ? '' : 's'}`;

/** What stops the spray, as something that a dry pipe or the tank is waiting for. */
export function culprit(stop) {
  if (stop.what === STATION.machine) return { icon: 'pump', name: 'Pump', flag: 'broken', broken: true, ink: BROKEN, place: SECTORS[5] };
  return { icon: 'valve', number: stop.number, name: 'Pipe', flag: stop.leaking ? 'leak' : 'pipeTool', broken: true, ink: BROKEN, place: placeName(stop.sector) };
}

/** Whether the crew has a collar in store that this whole pipe could wear. */
export function takesCollar(s, sector) {
  const r = s.regions[sector];
  return s.shop.collars > 0 && !r.collar && !r.leaking && !r.burst;
}

/**
 * `at` is a fixture, or a loose thing if `kind` says which. The card has an `icon` with its `ink`, a `name`, up to two
 * things it is `of`, its `state` with a `tone`, and its `needs`, each with whether this miner has it with them.
 */
export function describe(at, s, scenery, me, kind) {
  const m = s.me, r = s.regions[at.sector], wrong = kind ? null : fault(at, s);
  const need = (icon, more) => ({ icon, ...NEEDS[icon], have: has(icon, soundTool(me), m), ...more });
  const card = (icon, ink, name, of, state, needs = []) => ({ icon, ink, name, of, state: wrong ? bad(wrong.state) : state, needs: wrong ? wrong.needs.map((n) => need(n)) : needs, broken: !!wrong });
  const cells = s.coresNeeded - s.cores, ore = Math.max(0, s.quota - s.ore);
  const wantsCells = cells > 0 ? [{ icon: 'cell', name: cells === 1 ? 'Cell' : 'Cells', ink: CELL, count: cells, have: m.cells > 0 }] : [], wantsOre = ore ? [{ icon: 'heap', name: 'Richium', ink: ORE, count: ore, have: m.ore > 0 }] : [];
  if (kind === 'bank') return card('cell', CELL, 'Lift sockets', [LIFT_OF], cells ? idle(`${s.cores} of ${s.coresNeeded}`) : good('Full'), wantsCells);
  if (kind === 'seam') {
    const left = s.veins[scenery.veins.indexOf(at)], deep = !yields(left, false);
    return card('seam', ORE, 'Richium', [region(sectorAt(scenery, at.x + Math.sin(at.yaw), at.z + Math.cos(at.yaw)))], idle(lumps(left)), deep ? [need('drill')] : []);
  }
  if (kind === 'cell') return card('cell', CELL, 'Power cell', [LIFT_OF], idle('Loose'), [need('hand', { have: m.harnessed ? oreRoom(m) >= ORE_CAP : !m.laden })]);
  if (kind === 'heap') return card('heap', '#ffd27a', 'Cut richium', [LIFT_OF], idle(lumps(at.lumps)), [need('hand', { have: oreRoom(m) > 0 })]);
  if (kind === 'kit') return card('kit', NEEDS.kit.ink, 'Repair kit', [], idle('Dropped'), [need('hand')]);
  if (kind === 'tool') {
    const { icon, ink, name, uses } = gear[at.kit];
    return card(icon, ink, name, uses.map(([sign, text]) => ({ icon: sign, text, ink })), at.wear >= 1 ? bad(condition(at.kit, 1)) : idle('Nobody’s'));
  }
  switch (at.what) {
    case STATION.lift: return card('lift', LIFT_INK, 'Lift', [], s.canCall ? good('Ready to call') : s.lift ? good('On its way') : idle('Waiting'), [...wantsCells, ...wantsOre]);
    case STATION.cart: return card('cart', ORE, 'Ore cart', [LIFT_OF], ore ? idle(`${s.ore} of ${s.quota}`) : good('Full'), wantsOre);
    case STATION.resupply: {
      const stop = stoppage(s, scenery), text = s.stock ? `${s.stock} left` : 'Dry';
      return card('spray', SPRAY, 'Spray tank', [region(0)], stop ? (s.stock ? idle(text) : bad(text)) : good(`${text} · Filling`), stop ? [culprit(stop)] : []);
    }
    case STATION.harness: {
      const free = s.shop.rack.filter(Boolean).length;
      return card('hook', '#cfd6d9', 'Tool wall', [], free ? good(`${free} to take`) : idle('Empty'));
    }
    case STATION.bench: {
      const tool = gear[benchTool(me.kit, m.wear)];
      const of = tool ? [{ icon: tool.icon, text: tool.short, ink: tool.ink }] : [];
      return card('bench', NEEDS.harness.ink, 'Repair bench', of, tool ? good(m.wear < 1 ? 'One lead' : 'Can mend yours') : idle('For worn tools'));
    }
    case STATION.kitBench: return card('kitBench', NEEDS.kit.ink, 'Kit bench', [gives('kit')], s.shop.kits ? good(`${s.shop.kits} of ${KIT_RACK}`) : idle('None left'), s.shop.kits ? [] : [need('crimper')]);
    case STATION.machine: {
      const { name, sign, icon } = MACHINES[at.sector], spent = at.sector === 1 && r.done >= 1;
      return card(sign, at.sector === 5 ? SPRAY : SECTOR_PAINT[at.sector], name, [region(at.sector), gives(icon)], spent ? idle('Hopper empty') : good(at.sector === 1 ? `${Math.floor((1 - r.done) * 100)}% left` : 'Running'));
    }
    case STATION.valve: {
      const dry = !reaches(s, scenery, at.sector), worn = r.rust > 0.02 && !r.collar ? `${Math.floor((1 - r.rust) * 100)}% sound` : '';
      const tap = !at.sector ? 'Running' : r.tap >= 1 ? '1 spray' : r.tap > 0 ? `Filling ${Math.floor(r.tap * 100)}%` : 'Filling';
      // Collars belong to the crew, so whoever reads this has one with them.
      const fits = takesCollar(s, at.sector) ? [need('collar', { have: true })] : [];
      return card('valve', SPRAY, 'Spray pipe', [{ ...region(at.sector), number: valveNumber(scenery, at.sector) }, gives('spray')], dry && r.tap < 1 ? idle('Dry') : good([tap, r.collar ? 'Collared' : worn].filter(Boolean).join(' · ')), [...(dry ? [culprit(stoppage(s, scenery))] : []), ...fits]);
    }
    case STATION.receptacle: return card('power', INK.lamp, 'Cradle', [region(at.sector), { icon: 'lamp', text: 'Lamps', ink: INK.lamp }], good('Whole'));
    case STATION.strings: return card('lamp', INK.lamp, 'String lights', [region(at.sector)], r.lit ? good('On') : idle('No power'));
    default: return null;
  }
}

/** The second line of a card. `words` adds the name of everything it wants, where there is room for that. Only fixed words and numbers go in, so it can be markup. */
export function facts({ of = [], state, needs = [] }, words = false) {
  const about = of.map((o) => (o.paint ? `<span>${valveTag(o.number)}<i class="place" style="--ink:${o.paint}"></i>${o.text}</span>` : `<span><i class="sign" style="--ink:${o.ink}">${svg(o.icon)}</i>${words ? o.text : ''}</span>`)).join('');
  const how = state ? `<span class="state ${state.tone}">${state.tone === 'bad' ? svg('broken') : '<i class="dot"></i>'}${state.text}</span>` : '';
  const wants = needs.map((n) => `<i class="need${n.have ? ' have' : ''}${n.broken ? ' down' : ''}" style="--ink:${n.ink}">${svg(n.icon)}${n.broken ? `<svg viewBox="0 0 16 16" class="flag" aria-hidden="true">${markup(n.flag ?? 'broken')}</svg>` : ''}</i>${n.count > 1 ? `<b>${n.count}</b>` : ''}${valveTag(n.number)}${n.place ?? (words ? n.name : '')}`).join('');
  return [about && `<span class="of">${about}</span>`, how, wants && `<span class="wants"><em>Needs</em>${wants}</span>`].filter(Boolean).join('');
}
/** The same in words, for whoever cannot see the signs. */
export const spoken = ({ name, of = [], state, needs = [] }) => [name, ...of.map((o) => o.number ? `Valve ${o.number}, ${o.text}` : o.text), state?.text, needs.length ? `Needs ${needs.map((n) => (n.broken ? `the ${n.name.toLowerCase()}${n.number ? ` ${n.number}` : ''} in ${n.place}` : [n.count, n.name.toLowerCase()].filter(Boolean).join(' '))).join(' and ')}` : ''].filter(Boolean).join('. ');
