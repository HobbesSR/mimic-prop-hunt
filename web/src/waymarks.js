// Marks over the places worth walking to, on a miner's own screen. No map, only what lies that way.
//
// Everything here is a fixture, a seam, or something the crew put down, and all of it is on the Tab
// plan already. Nothing that can be a disguise gets a mark. Nor does a cradle, which has a red ring of its own.
import { KIT, KIT_RACK, LIFT, ORE_CAP, STATION, yields } from './core.js';
import { SECTOR_PAINT } from './gfx/renderer.js';
import { BROKEN, markup } from './glyphs.js';
import { MACHINES, SECTORS, banks, sectorAt } from './regions.js';
import { NEEDS, fault, gear, has, haul, oreRoom } from './workshop.js';

/** How worn a harness is before the bench is worth a walk. */
const LOOSE = 0.5;
/** Metres. Small things are only worth a mark from nearby, unless your tool is for them. A tap is only worth one to somebody short of spray. */
const NEARBY = 28, TAPS = 16;

const away = (p, me) => Math.hypot(p.x - me.x, p.z - me.z);
const nearest = (list, me) => list.toSorted((a, b) => away(a, me) - away(b, me))[0];

/** Whether what is in the cart, on the floor and in your own arms is all that the lift wants. */
const allCut = (s) => s.ore + s.me.ore + s.heaps.reduce((n, h) => n + h.lumps, 0) >= s.quota;

/** Seams with something in them that this tool can reach, while there is more to cut. */
const seams = (s, scenery, me) => (allCut(s) ? [] : scenery.veins.filter((_, i) => yields(s.veins[i], me.kit === KIT.drill) > 0));

/** Richium that somebody has cut or put down, while the lift still wants any. */
const heaps = (s) => (s.ore >= s.quota ? [] : s.heaps);

/** The sign for each kind of fixture that a tool can work on. */
const SIGNS = { [STATION.machine]: 'machine', [STATION.valve]: 'valve', [STATION.strings]: 'lamp', [STATION.bench]: 'bench', [STATION.kitBench]: 'kitBench' };

/**
 * What the tool on this suit is for right now: the spots it works on, the best one first,
 * and a line that says so, with a sign for the first of them. `spots` is empty when there is nothing for it to do.
 */
export function toolWork(s, scenery, me) {
  const spots = [], add = (rank, at, text, icon = SIGNS[at.what]) => spots.push({ rank, at, text, icon });
  let idle = '';
  if (me.kit === KIT.wrench) {
    idle = 'Nothing needs the wrench';
    for (const st of scenery.stations) {
      const r = s.regions[st.sector];
      const kit = s.me.parts ? '' : ' · Needs a kit';
      if (st.what === STATION.bench) {
        if (s.shop.vise.broken) add(0, st, 'Mend the repair bench');
        else if (s.shop.bench) add(3, st, `Mend the ${gear[s.shop.bench].short.toLowerCase()} · Half the work`);
      } else if (st.what === STATION.kitBench && s.shop.press.broken) add(0, st, 'Mend the kit bench');
      else if (st.what === STATION.machine) {
        // Nobody gets far without spray, so the pump comes before the rest.
        if (r.broken) add(st.sector === 5 ? 1 : 2, st, `Mend the ${MACHINES[st.sector].name.toLowerCase()}${kit}`);
      } else if (st.what === STATION.valve && r.leaking) add(0, st, 'Shut the valve · Half the work');
      else if (st.what === STATION.valve && r.burst) add(1, st, `Mend the pipe${kit}`);
      else if (st.what === STATION.strings && r.cut) add(1, st, `Mend the lights${kit}`);
    }
  } else if (me.kit === KIT.crimper) {
    const press = scenery.stations.find((st) => st.what === STATION.kitBench);
    idle = s.shop.press.broken ? 'The kit bench is broken' : 'The rack is full of kits';
    if (!s.shop.press.broken && s.shop.kits < KIT_RACK) add(0, press, 'Make a repair kit');
  } else if (me.kit === KIT.drill) {
    idle = s.ore >= s.quota ? 'Dig out the roots in the fog' : allCut(s) ? 'Enough is cut. It needs carrying' : 'Every seam is cut out';
    for (const v of seams(s, scenery, me)) add(0, v, 'Drill the seam', 'seam');
  } else if (me.kit === KIT.harness) {
    const { wear } = s.me, load = haul(s.me), bench = scenery.stations.find((st) => st.what === STATION.bench);
    idle = wear >= 1 ? 'Torn, and the repair bench is broken' : !load ? 'Two hooks, for cells and richium' : oreRoom(s.me) >= ORE_CAP ? 'One hook free' : 'Both hooks full';
    if (bench && !s.shop.vise.broken && wear >= LOOSE) add(wear >= 1 ? 0 : 2, bench, wear >= 1 ? 'Mend your harness' : 'Tighten your harness');
    if (wear < 1) {
      if (oreRoom(s.me) >= ORE_CAP) for (const c of s.loose) add(1, c, 'Carry the cell', 'cell');
      if (oreRoom(s.me)) for (const h of heaps(s)) add(1, h, 'Carry the richium', 'heap');
    }
  }
  spots.sort((a, b) => a.rank - b.rank || away(a.at, me) - away(b.at, me));
  const [first] = spots;
  return { spots, icon: first?.icon, line: first ? `${first.text} · ${Math.ceil(away(first.at, me))} m` : idle };
}

/**
 * Every mark for this miner. `tool` is whether their tool is for it, and `lead` is the best of those.
 * One that is `broken` lists what it `needs`, and which of that they have with them.
 */
export function waymarks(s, scenery, me) {
  const marks = [], home = sectorAt(scenery, me.x, me.z) === 0;
  const { spots } = toolWork(s, scenery, me), ink = gear[me.kit]?.ink;
  const add = (icon, at, text, color, always = true, y = 2.3, short = '') => {
    const use = spots.find((p) => p.at === at);
    if (!always && !use) return;
    const wrong = at.what === undefined ? null : fault(at, s);
    marks.push({ icon, at, x: at.x, y, z: at.z, d: away(at, me), text, short, ink: use ? ink : color, tool: !!use, lead: !!use && use === spots[0],
      broken: !!wrong, needs: (wrong?.needs ?? []).map((need) => ({ icon: need, ink: NEEDS[need].ink, have: has(need, me.kit, s.me) })) });
  };
  for (const st of scenery.stations) {
    const r = s.regions[st.sector];
    if (st.what === STATION.lift) add('lift', st, home ? 'Call box' : SECTORS[0], '#ffc05a', true, 2.3, home ? '' : SECTORS[0]);
    else if (st.what === STATION.cart) add('cart', st, `Ore cart · ${s.ore} of ${s.quota}`, '#ffae3d', home, 1.6);
    else if (st.what === STATION.resupply) add('spray', st, `Resupply · ${s.stock} spray${s.stock === 1 ? '' : 's'}`, '#7dffb0', home);
    else if (st.what === STATION.harness) add('hook', st, 'Tool wall', '#cfd6d9', home);
    else if (st.what === STATION.bench) add('bench', st, s.shop.vise.broken ? 'Repair bench · Broken' : 'Repair bench', NEEDS.harness.ink, home);
    else if (st.what === STATION.kitBench) add('kitBench', st, s.shop.press.broken ? 'Kit bench · Broken' : `Kit bench · ${s.shop.kits} kit${s.shop.kits === 1 ? '' : 's'}`, NEEDS.kit.ink, home);
    else if (st.what === STATION.machine) {
      const { name } = MACHINES[st.sector];
      add('machine', st, `${SECTORS[st.sector]} · ${name}${r.broken ? ' · Broken' : ''}`, SECTOR_PAINT[st.sector], true, 2.3, SECTORS[st.sector]);
    } else if (st.what === STATION.valve) {
      const down = r.leaking || r.burst, short = st.sector > 0 && s.me.charges < s.me.fullCharges;
      add('valve', st, r.leaking ? 'Leak · Valve' : r.burst ? 'Burst pipe' : 'Spray tap', down ? BROKEN : '#7dffb0', down ? away(st, me) < NEARBY : short && away(st, me) < TAPS, 1.6);
    } else if (st.what === STATION.strings) add('lamp', st, 'Cut lights', BROKEN, r.cut && away(st, me) < NEARBY, 1.8);
  }

  // One mark for each end of the lift's wall, or it would be a row of them.
  const empty = s.coresNeeded - s.cores;
  if (home && empty > 0) for (const b of banks(scenery)) add('cell', b, `Lift sockets · ${empty} empty`, '#6cc4ff', s.me.core || b.x < LIFT.x === me.x < LIFT.x, 1.9);
  // One for each region's seams, or a rock face would be a row of them.
  const left = seams(s, scenery, me);
  for (let i = 0; i < SECTORS.length; i++) {
    const seam = nearest(left.filter((v) => sectorAt(scenery, v.x + Math.sin(v.yaw), v.z + Math.cos(v.yaw)) === i), me);
    if (seam) add('seam', seam, 'Richium', '#ffae3d', away(seam, me) < NEARBY, 1.5);
  }
  for (const c of s.loose) add('cell', c, 'Power cell', '#6cc4ff', true, 0.7);
  for (const h of heaps(s)) add('heap', h, `Cut richium · ${h.lumps}`, '#ffd27a', true, 0.7);
  for (const k of s.kits) add('kit', k, 'Repair kit', NEEDS.kit.ink, me.kit === KIT.wrench || away(k, me) < NEARBY, 0.7);
  return marks;
}

/**
 * Where the marks go on a screen. `see(mark)` gives its projected point, or null if it is behind,
 * and how far it has come into plain view, from 0 to 1. A mark behind rock rides above the crosshair, where nobody is
 * looking for a hunter. One in view sits on the thing. A region always has its name. The rest wait
 * until you face them, except what your tool is for next.
 */
export function arrange(marks, width, height, see) {
  const edge = Math.min(86, width * 0.25), out = [];
  for (const m of marks) {
    if (m.d < 2.4) continue;
    const { p, seen, left } = see(m);
    const off = !p || p.x < edge * 0.4 || p.x > width - edge * 0.4;
    if (off && !m.lead) continue;
    // What it takes to mend is for whoever is close enough to see it, or looks that way.
    const close = !off && seen > 0.5;
    if (off) {
      const west = p ? p.x < width / 2 : left;
      out.push({ ...m, px: west ? edge : width - edge, py: height * 0.4, side: west ? 'left' : 'right', named: true, close });
      continue;
    }
    const low = 0.2 + 0.04 * seen, high = 0.31 + 0.39 * seen;
    out.push({ ...m, px: p.x, py: Math.max(low * height, Math.min(high * height, p.y - 14)), side: '', named: m.lead, close });
  }
  out.sort((a, b) => b.lead - a.lead || b.tool - a.tool || a.d - b.d);
  // The one you face, if it is near enough to the middle to mean it.
  const facing = out.filter((m) => !m.side).sort((a, b) => Math.abs(a.px - width / 2) - Math.abs(b.px - width / 2))[0];
  if (facing && Math.abs(facing.px - width / 2) < Math.max(46, width * 0.07)) facing.named = true;
  // Whoever comes later in the order moves up out of the way. A name takes room on one side of its icon.
  const placed = [];
  for (const m of out) {
    m.label = m.named ? m.text : m.short;
    m.wants = m.named || m.close ? m.needs ?? [] : [];
    const wide = (!m.label ? 0 : (m.named ? 60 : 12) + m.label.length * 7.5) + m.wants.length * 27;
    m.flip = m.side === 'right' || m.px + wide > width - 12;
    [m.from, m.to] = m.flip ? [m.px - 14 - wide, m.px + 14] : [m.px - 14, m.px + 14 + wide];
    for (let tries = 0; tries < 5; tries++) {
      const hit = placed.find((o) => o.from < m.to && m.from < o.to && Math.abs(o.py - m.py) < 25);
      if (!hit) break;
      m.py = hit.py - 26;
    }
    if (m.py < height * 0.13 && !m.lead) continue;
    placed.push(m);
  }
  return placed;
}

export class Waymarks {
  constructor(box) { this.box = box; this.pool = []; }

  /** `list` is what `arrange` returned, or nothing at all to clear the screen. `reading` is while a fixture in reach has the floor. */
  draw(list = [], reading = false) {
    this.box.classList.toggle('reading', reading);
    while (this.pool.length < list.length) {
      const make = (name, ...inside) => { const e = document.createElement(name); e.append(...inside); return e; };
      const sign = (name) => {
        const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        e.setAttribute('viewBox', '0 0 16 16');
        if (name) e.innerHTML = markup(name);
        return e;
      };
      const icon = sign(), flag = sign('broken'), name = make('span'), range = make('b');
      const needs = [0, 1].map(() => { const tile = make('i', sign()); tile.className = 'need'; return tile; });
      const root = make('div', make('i', icon, flag), name, ...needs, range);
      flag.classList.add('flag');
      this.box.append(root);
      this.pool.push({ root, icon, name, needs, range });
    }
    this.pool.forEach((e, i) => {
      const m = list[i];
      e.root.hidden = !m;
      if (!m) return;
      if (e.kind !== m.icon) { e.kind = m.icon; e.icon.innerHTML = markup(m.icon); }
      const key = [m.tool && 'tool', m.lead && 'lead', m.named && 'named', m.broken && 'broken', m.side, m.flip && 'flip', m.d > 45 && 'far'].filter(Boolean).join(' ');
      if (e.key !== key) e.root.className = e.key = key;
      if (e.text !== m.label) e.name.textContent = e.text = m.label;
      const range = m.named ? `${Math.ceil(m.d)} m` : '';
      if (e.at !== range) e.range.textContent = e.at = range;
      const wants = m.wants.map((n) => n.icon + n.have).join();
      if (e.wants !== wants) {
        e.wants = wants;
        e.needs.forEach((tile, k) => {
          const need = m.wants[k];
          tile.hidden = !need;
          if (!need) return;
          tile.firstChild.innerHTML = markup(need.icon);
          tile.classList.toggle('have', need.have);
          tile.style.setProperty('--ink', need.ink);
        });
      }
      e.root.style.setProperty('--ink', m.ink);
      e.root.style.translate = `${m.px}px ${m.py}px`;
    });
  }
}
