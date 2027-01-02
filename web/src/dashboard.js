// What the whole crew shares, on a pane of glass at the top of the screen: what the lift wants, how the grid is, and what
// is in the spray tank. Signs and gauges, in the same signs as the marks and the plates in the mine.
import { CRADLES_LEAST, LIFT_STATE } from './core.js';
import { culprit } from './card.js';
import { markup, svg } from './glyphs.js';
import { lastLegs, placeName } from './regions.js';
import { cause, stoppage, valveNumber } from './spray-line.js';
import { valveTag } from './illustrations.js';

/** Below this the gauge is in the red, and below `UNEASY` in the amber, where the dips go all the way down. */
const FAILING = 0.25, UNEASY = 0.45;

/** Everything on the glass, worked out from the snapshot. `tank` is null for the hive, which is never told. */
export function readings(s, scenery, hive = false) {
  // In the lift, then those somebody knows of, then those still shut in a box.
  const cells = Array.from({ length: s.coresNeeded }, (_, i) => (i < s.cores ? 'in' : i >= s.coresNeeded - s.toFind ? 'box' : 'out'));
  const ore = Array.from({ length: s.quota }, (_, i) => i < s.ore), full = s.cores >= s.coresNeeded && s.ore >= s.quota;
  const lift = s.lift === LIFT_STATE.called ? 'coming' : s.lift === LIFT_STATE.open ? 'leaving' : full ? 'ready' : 'waiting';
  const grid = Math.max(0, Math.min(1, s.grid)), shorts = s.grid ? s.regions.flatMap((r, i) => (r.shorting ? [i] : [])) : [];
  const stop = hive ? null : stoppage(s, scenery), last = !!lastLegs(s);
  const leak = i => `Spray leaking at valve ${valveNumber(scenery, i)} in ${placeName(i)}`;
  // On the crew's glass the first obstruction already has a place beside the tank.
  const lamps = [
    ...shorts.map((i) => ({ icon: 'power', text: placeName(i), says: `Short in ${placeName(i)}` })),
    ...(last ? [{ icon: 'power', text: `Last ${CRADLES_LEAST} cradles`, says: `On its last ${CRADLES_LEAST} cradles` }] : []),
    ...s.regions.flatMap((r, i) => r.leaking && !(stop?.leaking && stop.sector === i)
      ? [{ icon: 'valve', flag: 'leak', number: valveNumber(scenery, i), text: placeName(i), says: leak(i) }] : []),
  ];
  const collars = s.shop?.collars ?? 0;
  const tank = hive ? null : { stock: s.stock, collars, stop: stop && {
    ...culprit(stop),
    says: stop.leaking ? leak(stop.sector) : cause(stop),
  } };
  const seconds = Math.ceil(s.liftT);
  const lastCall = s.landingIn > 0 ? `Crew lands in ${Math.ceil(s.landingIn)} s`
    : s.lastCall > 0 ? `Winch shuts down in ${Math.ceil(s.lastCall)} s` : '';
  return {
    cells, ore, lift, seconds, lastCall, lamps, tank, grid, shorting: shorts.length > 0,
    state: !s.grid ? 'dead' : grid < FAILING ? 'failing' : grid < UNEASY ? 'uneasy' : 'steady',
    says: [lift === 'coming' ? `Lift in ${seconds}` : lift === 'leaving' ? `Lift leaving in ${seconds}` : lift === 'ready' ? 'The lift can be called' : `Lift: ${s.cores} of ${s.coresNeeded} cells${s.toFind ? `, ${s.toFind} to find` : ''}, ${s.ore} of ${s.quota} richium`,
      lastCall, s.grid ? `Grid ${Math.ceil(grid * 100)}%` : 'Grid down', ...lamps.map((l) => l.says), tank && `Tank ${tank.stock ? `has ${tank.stock}` : 'dry'}${tank.stop ? `. ${tank.stop.says}` : ''}${collars ? `. ${collars} pipe collar${collars > 1 ? 's' : ''} to fit` : ''}`].filter(Boolean).join('. '),
  };
}

const svgOf = (inside, box, kind) => `<svg viewBox="${box}" class="${kind}" aria-hidden="true">${inside}</svg>`;
const CELL = svgOf(`<path class="fill" d="M4.5 4h7v10h-7z"/>${markup('cell')}`, '3 1 10 14', 'chip');
const LUMP = svgOf('<path d="M5 2.5h6l3 4-6 7.5-6-7.5z"/><path class="cut" d="M2.6 6.5h10.8M8 13 5.6 6.5 7 2.8M8 13l2.4-6.5L9 2.8"/>', '1 1.5 14 13.5', 'lump');
const ticks = Array.from({ length: 11 }, (_, i) => { const a = Math.PI * (1 - i / 10), r = i % 5 ? 41 : 38; return `M${(60 + 46 * Math.cos(a)).toFixed(1)} ${(58 - 46 * Math.sin(a)).toFixed(1)}L${(60 + r * Math.cos(a)).toFixed(1)} ${(58 - r * Math.sin(a)).toFixed(1)}`; }).join('');
const ARC = 'M8 58A52 52 0 0 1 112 58';
const flagged = (icon, flag = 'broken') => `<i class="lampsign">${svg(icon)}${svgOf(markup(flag), '0 0 16 16', 'flag')}</i>`;

export class Dashboard {
  constructor(root) {
    this.root = root;
    root.setAttribute('role', 'img');
    root.innerHTML = `<div class="glass"><div class="wing"><i class="call">${svg('lift')}</i><b class="count"></b><span class="cells"></span><span class="ore"></span></div>
      <div class="dial">${svgOf(`<path class="track" d="${ARC}"/><path class="red" pathLength="100" d="${ARC}"/><path class="level" pathLength="100" d="${ARC}"/><path class="ticks" d="${ticks}"/><path class="needle" d="M58.4 58 60 15l1.6 43z"/>`, '0 0 120 64', 'gauge')}<i class="grid">${svg('power')}</i></div>
      <div class="wing tank"><i class="can">${svg('spray')}</i><b class="stock"></b><span class="collars"></span><span class="stop"></span></div></div>
      <div class="last-call"></div><div class="lamps"></div>`;
    this.was = {};
  }
  #at(sel) { return (this.was[sel] ??= { e: this.root.querySelector(sel) }); }
  #put(sel, html) { const p = this.#at(sel); if (p.html !== html) p.e.innerHTML = p.html = html; }
  /** One chip for each, kept from frame to frame, so that only the one that changes lights up. */
  #row(sel, list, make) {
    const p = this.#at(sel);
    if (p.n !== list.length) { p.n = list.length; p.e.innerHTML = list.map(() => '<i></i>').join(''); p.kinds = []; }
    list.forEach((kind, i) => {
      if (p.kinds[i] === kind) return;
      const e = p.e.children[i];
      e.innerHTML = make(kind);
      e.className = `${kind}${p.kinds[i] === undefined ? '' : ' new'}`;
      p.kinds[i] = kind;
    });
  }

  draw(s, scenery, hive = false) {
    const r = readings(s, scenery, hive), busy = r.lift === 'coming' || r.lift === 'leaving';
    const kind = `${hive ? 'hive ' : ''}${r.lift} grid-${r.state}${r.shorting ? ' shorting' : ''}${r.ore.length > 8 ? ' many' : ''}`;
    if (this.kind !== kind) this.root.className = this.kind = kind;
    if (this.says !== r.says) this.root.setAttribute('aria-label', this.says = r.says);
    this.#put('.count', busy ? String(r.seconds) : '');
    this.#put('.last-call', r.lastCall);
    this.#row('.cells', r.cells, (kind) => (kind === 'box' ? svg('box') : CELL));
    this.#row('.ore', r.ore.map((got) => (got ? 'in' : 'out')), () => LUMP);
    if (this.grid !== r.grid) this.root.style.setProperty('--grid', this.grid = r.grid);
    this.#put('.grid', svg('power') + (r.state === 'dead' ? svgOf(markup('broken'), '0 0 16 16', 'flag') : ''));
    this.#put('.lamps', r.lamps.map((l) => `<span>${flagged(l.icon, l.flag)}${valveTag(l.number)}${l.text}</span>`).join(''));
    if (!r.tank) return;
    const { stock, stop, collars } = r.tank;
    this.#at('.tank').e.classList.toggle('dry', !stock);
    this.#at('.tank').e.classList.toggle('stopped', !!stop);
    this.#put('.stock', String(stock));
    this.#put('.collars', collars ? `${svg('collar')}<b>${collars}</b>` : '');
    this.#put('.stop', stop ? `${flagged(stop.icon, stop.flag)}${valveTag(stop.number)}${stop.place}` : '<em></em>');
  }
}
