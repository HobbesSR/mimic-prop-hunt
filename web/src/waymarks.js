// Marks over the places worth walking to, on a miner's own screen. No map, only what lies that way.
//
// Everything here is a fixture, a seam, or something the crew put down, and all of it is on the Tab
// plan already. Nothing that can be a disguise gets a mark. A cradle has a red ring of its own, and
// gets a mark only once it breaks.
import { KIT, KIT_RACK, LIFT, ORE_CAP, STATION, yields } from './core.js';
import { describe, facts, spoken, takesCollar } from './card.js';
import { markup } from './glyphs.js';
import { MACHINES, SECTORS, banks, lastLegs, sectorAt } from './regions.js';
import { stoppage } from './spray-line.js';
import { condition, gear, haul, oreRoom, soundTool } from './workshop.js';

/** How worn a harness is before the bench is worth a walk. */
const LOOSE = 0.5;
/** Metres. Small things are only worth a mark from nearby, unless your tool is for them. */
const NEARBY = 28;

const away = (p, me) => Math.hypot(p.x - me.x, p.z - me.z);
const nearest = (list, me) => list.toSorted((a, b) => away(a, me) - away(b, me))[0];

/** Whether what is in the cart, on the floor and in your own arms is all that the lift wants. */
const allCut = (s) => s.ore + s.me.ore + s.heaps.reduce((n, h) => n + h.lumps, 0) >= s.quota;

/** Seams with something in them that this tool can reach, while there is more to cut. */
const seams = (s, scenery, me) => (allCut(s) ? [] : scenery.veins.filter((_, i) => yields(s.veins[i], soundTool(me) === KIT.drill) > 0));

/** Richium that somebody has cut or put down, while the lift still wants any. */
const heaps = (s) => (s.ore >= s.quota ? [] : s.heaps);

/**
 * What the tool on this suit is for right now: the spots it works on, the best one first,
 * and a line that says so, with a sign for the first of them. `spots` is empty when there is nothing for it to do.
 */
export function toolWork(s, scenery, me) {
  const spots = [], add = (rank, at, text, icon = describe(at, s, scenery, me)?.icon) => spots.push({ rank, at, text, icon });
  let idle = '';
  if (me.kit && s.me.wear >= 1) {
    const bench = scenery.stations.find((st) => st.what === STATION.bench);
    idle = `${condition(me.kit, 1)}, and the repair bench is broken`;
    if (bench && !s.shop.vise.broken) add(0, bench, `Mend your ${gear[me.kit].short.toLowerCase()}`);
  } else if (me.kit === KIT.wrench) {
    idle = 'Nothing needs the wrench';
    for (const st of scenery.stations) {
      const r = s.regions[st.sector];
      const kit = s.me.parts ? '' : ' · Needs a kit';
      if (st.what === STATION.bench) {
        if (s.shop.vise.broken) add(0, st, 'Mend the repair bench');
      } else if (st.what === STATION.kitBench && s.shop.press.broken) add(0, st, 'Mend the kit bench');
      else if (st.what === STATION.machine) {
        // Nobody gets far without spray, so the pump comes before the rest.
        if (r.broken) add(st.sector === 5 ? 1 : 2, st, `Mend the ${MACHINES[st.sector].name.toLowerCase()}${kit}`);
      } else if (st.what === STATION.valve && r.leaking) add(0, st, 'Shut the valve · Half the work');
      else if (st.what === STATION.valve && r.burst) add(1, st, `Mend the pipe${kit}`);
      else if (st.what === STATION.receptacle && r.shorting) add(0, st, 'Cut off the short · Half the work');
      else if (st.what === STATION.receptacle && r.dead && s.grid && (r.cell || lastLegs(s))) add(1, st, `Mend the cradle${kit}`);
      else if (st.what === STATION.strings && r.cut) add(1, st, `Mend the lights${kit}`);
    }
  } else if (me.kit === KIT.crimper) {
    const press = scenery.stations.find((st) => st.what === STATION.kitBench);
    idle = s.me.parts ? 'Share the kit or mend a pipe' : s.shop.press.broken ? 'The kit bench is broken' : 'The rack is full of kits';
    if (!s.me.parts && !s.shop.press.broken && s.shop.kits < KIT_RACK) add(s.shop.kits ? 2 : 0, press, 'Make a repair kit');
    for (const st of scenery.stations) {
      const r = s.regions[st.sector];
      if (st.what === STATION.valve && r.burst && !r.leaking) add(1, st, `Mend the pipe${s.me.parts ? '' : ' · Needs a kit'}`);
    }
  } else if (me.kit === KIT.drill) {
    idle = s.ore >= s.quota ? 'Dig out the roots in the fog' : allCut(s) ? 'Enough is cut. It needs carrying' : 'Every seam is cut out';
    for (const v of seams(s, scenery, me)) add(0, v, 'Drill the seam', 'seam');
  } else if (me.kit === KIT.harness) {
    const { wear } = s.me, load = haul(s.me), bench = scenery.stations.find((st) => st.what === STATION.bench);
    idle = !load ? 'Two hooks, for cells and richium' : oreRoom(s.me) >= ORE_CAP ? 'One hook free' : 'Both hooks full';
    if (bench && !s.shop.vise.broken && wear >= LOOSE) add(2, bench, 'Tighten your harness');
    if (oreRoom(s.me) >= ORE_CAP) for (const c of s.loose) add(1, c, 'Carry the cell', 'cell');
    if (oreRoom(s.me)) for (const h of heaps(s)) add(1, h, 'Carry the richium', 'heap');
  }
  spots.sort((a, b) => a.rank - b.rank || away(a.at, me) - away(b.at, me));
  const [first] = spots;
  return { spots, icon: first?.icon, line: first ? `${first.text} · ${Math.ceil(away(first.at, me))} m` : idle };
}

/**
 * Every mark for this miner, each with the `card` it opens. `tool` is whether their tool is for it, and `lead` is the best
 * of those. `goal` is the one that the task in the corner is about. `quiet` is a sound pipe, which is there to be found
 * and has nothing to say.
 */
export function waymarks(s, scenery, me, goal) {
  const marks = [], home = sectorAt(scenery, me.x, me.z) === 0;
  const { spots } = toolWork(s, scenery, me), ink = gear[me.kit]?.ink;
  // The burst that stops the spray dries out the whole crew, so it is everybody's, however far off they are.
  const stop = stoppage(s, scenery), stops = (st) => stop?.what === st.what && stop.sector === st.sector;
  const add = (at, always = true, y = 2.3, kind = undefined, more = {}) => {
    const use = spots.find((p) => p.at === at), wanted = !!goal && (goal === at || (goal.kit === true && kind === 'kit' && goal.x === at.x && goal.z === at.z));
    if (!always && !use && !wanted) return;
    const card = describe(at, s, scenery, me, kind);
    marks.push({ at, card, icon: card.icon, x: at.x, y, z: at.z, d: away(at, me), ink: use ? ink : card.ink, tool: !!use, lead: !!use && use === spots[0], goal: wanted, broken: card.broken, urgent: false, quiet: false, ...more });
  };
  for (const st of scenery.stations) {
    const r = s.regions[st.sector];
    if (st.what === STATION.lift || st.what === STATION.machine) add(st);
    else if (st.what === STATION.cart) add(st, home, 1.6);
    else if ([STATION.resupply, STATION.harness, STATION.bench, STATION.kitBench].includes(st.what)) add(st, home);
    else if (st.what === STATION.valve) {
      // Every pipe has a place on the screen, and one stands out when it is broken, has the spray that you are short of,
      // or is close by and could wear a collar that the crew has.
      const short = st.sector > 0 && s.me.charges < s.me.fullCharges && r.tap >= 1, torn = r.leaking || r.burst;
      add(st, st.sector > 0 || home || torn, 1.6, undefined, { quiet: !torn && !short && !(takesCollar(s, st.sector) && away(st, me) < NEARBY) });
    } else if (st.what === STATION.receptacle) {
      // The whole mine depends on it, so everybody gets the mark, however far off they are.
      // It’s no use to anybody once the grid is gone.
      if (r.dead && s.grid) add(st, r.shorting || away(st, me) < NEARBY, 1.9, undefined, { urgent: r.shorting });
    } else if (st.what === STATION.strings) add(st, r.cut && away(st, me) < NEARBY, 1.8);
  }
  for (const m of marks) m.stops = stops(m.at);

  // One mark per bank, just above the sockets so the open card clears the sign on the wall.
  const empty = s.coresNeeded - s.cores;
  for (const b of banks(scenery)) add(b, home && empty > 0 && (s.me.core || b.x < LIFT.x === me.x < LIFT.x), 1.4, 'bank');
  // One for each region's seams, or a rock face would be a row of them.
  const left = seams(s, scenery, me);
  for (let i = 0; i < SECTORS.length; i++) {
    const seam = nearest(left.filter((v) => sectorAt(scenery, v.x + Math.sin(v.yaw), v.z + Math.cos(v.yaw)) === i), me);
    if (seam) add(seam, away(seam, me) < NEARBY, 1.5, 'seam');
  }
  for (const c of s.loose) add(c, true, 0.7, 'cell');
  for (const h of heaps(s)) add(h, true, 0.7, 'heap');
  for (const k of s.kits) add(k, me.kit === KIT.wrench || away(k, me) < NEARBY, 0.7, 'kit');
  // Whoever wears nothing can use any of them. The rest see one when they are near.
  for (const t of s.tools) add(t, !me.kit || away(t, me) < NEARBY, 0.7, 'tool');
  return marks;
}

/**
 * How high in the mine a mark hangs. It is a place in the world and never one on the visor, so that you can look
 * straight at it. One in view sits on the thing. Behind rock they all hang a few degrees over the horizon, whatever the
 * distance, because at eye level they would cover whoever is coming down the tunnel.
 */
export const hang = (y, d, seen = 0) => { const over = Math.max(y, 2.3) + 0.08 * Math.max(0, d - 10); return over + (y - over) * seen; };

/** The part of the screen's height that a mark may use. One you always need stops at the edge, and points the way. */
export const TOP = 0.15, FOOT = 0.84;

/** Room for an open card beside its icon, in pixels. */
const CARD = { wide: 324, over: 32, under: 110 };

/**
 * Where the marks go on a screen. `see(mark)` gives its projected point, or null if it is behind,
 * and how far it has come into plain view, from 0 to 1. Point at a sign to open it, unless a prompt is already in reach.
 * The next use of your tool, the task in hand and a short wait at the edge with their distances.
 */
export function arrange(marks, width, height, see, expand = true) {
  const edge = 36, out = [];
  for (const m of marks) {
    if (m.d < 2.4) continue;
    const { p, left, seen = 0 } = see(m), kept = m.lead || m.urgent || m.goal;
    const off = !p || p.x < edge || p.x > width - edge;
    if (off && !kept) continue;
    if (off) {
      const west = p ? p.x < width / 2 : left;
      out.push({ ...m, px: west ? edge : width - edge, py: height * 0.33, side: west ? 'left' : 'right' });
      continue;
    }
    const y = p.y - 14, py = Math.max(TOP * height, Math.min(FOOT * height, y));
    if (py !== y && !kept) continue;
    out.push({ ...m, px: p.x, py, seen, side: y < py ? 'up' : y > py ? 'down' : '' });
  }
  // Pile the signs before aiming. Even a pipe raised above another sign
  // must open under the sight, and stay there as its card appears.
  const rank = m => m.goal ? 0 : m.lead ? 1 : m.urgent || m.stops ? 2 : m.tool ? 3 : m.quiet ? 5 : 4;
  out.sort((a, b) => rank(a) - rank(b) || a.d - b.d);
  for (const m of out) {
    const span = m.side || m.goal || m.lead ? 46 : 0;
    reserve(m, span, m.side === 'right' || m.px + span > width - 12);
  }
  const placed = settle(out, height);
  if (!expand) return placed;

  // Look at a nearby machine anywhere on its face. Behind rock, look up
  // at the sign itself so reading the tunnel ahead leaves the view clear.
  const wide = Math.max(46, width * 0.07), aim = Math.max(28, height * 0.045);
  let facing, nearest = Infinity;
  for (const m of placed) {
    if (m.side) continue;
    // A stacked sign can slide back to its anchor as you turn towards it.
    // Accept either point, preferring the sign itself on a close call.
    const dx = Math.abs(m.px - width / 2);
    const icon = Math.abs(m.py - height / 2);
    if (dx <= 12 && icon <= 12) {
      facing = m;
      break;
    }
    const dy = Math.min(icon, Math.abs(m.py - m.aside - height / 2) + 6);
    if (dx >= wide || dy >= height * 0.2) continue;
    if (m.seen < 0.5 && Math.max(dx, dy) >= aim) continue;
    const miss = Math.hypot(dx, dy / 4);
    if (miss < nearest) { facing = m; nearest = miss; }
  }
  if (!facing) return placed;
  facing.open = true;
  // Pass this allowance to the DOM as well, including the gap by the icon.
  facing.room = Math.max(0, Math.min(CARD.wide, width / 2 - wide - 24));
  reserve(facing, facing.room, facing.px < width / 2 - 12);
  return settle(placed, height, facing);
}

function reserve(m, span, flip) {
  m.flip = flip;
  m.from = m.px - 13 - (flip ? span : 0);
  m.to = m.px + 13 + (flip ? 0 : span);
}

function behindCard(m, open) {
  const left = open.flip ? open.from : open.px + 15;
  const right = open.flip ? open.px - 15 : open.to;
  return m.to > left && m.from < right && m.py > open.py - CARD.over && m.py < open.py + CARD.under;
}

function settle(marks, height, open) {
  const placed = open ? [open] : [];
  for (const m of marks) {
    if (m === open) continue;
    const own = m.py - (m.aside ?? 0);
    if (open && behindCard(m, open)) {
      if (!m.goal && !m.lead && !m.urgent) continue;
      m.py = open.py - CARD.over - 4;
    }
    // Always move in the same direction, clearing at least one sign a step.
    for (;;) {
      const hit = placed.find(o => o.from < m.to && m.from < o.to && Math.abs(o.py - m.py) < 25);
      if (!hit) break;
      m.py = hit.py + (m.side === 'up' ? 26 : -26);
    }
    if (m.py < height * 0.1 && !m.lead && !m.goal && !m.urgent) continue;
    m.aside = m.py - own;
    placed.push(m);
  }
  return placed;
}

export class Waymarks {
  constructor(box) { this.box = box; this.pool = []; this.aside = new Map(); }

  /** `list` is what `arrange` returned, or nothing at all to clear the screen. `reading` is while a fixture in reach has the floor. */
  draw(list = [], reading = false, dt = 1) {
    // They glide out of each other's way. A jump would look as if the place itself had moved.
    this.aside = new Map(list.map((m) => { const was = this.aside.get(m.at) ?? m.aside; return [m.at, was + (m.aside - was) * Math.min(1, dt * 14)]; }));
    this.box.classList.toggle('reading', reading);
    while (this.pool.length < list.length) {
      const make = (name, kind, ...inside) => { const e = document.createElement(name); if (kind) e.className = kind; e.append(...inside); return e; };
      const sign = (name) => {
        const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        e.setAttribute('viewBox', '0 0 16 16');
        if (name) e.innerHTML = markup(name);
        return e;
      };
      const icon = sign(), flag = sign('broken'), range = make('b', 'range'), name = make('strong'), far = make('b'), line = make('p');
      const card = make('div', 'card', make('header', '', name, far), line), root = make('div', '', make('i', '', icon, flag), range, card);
      flag.classList.add('flag');
      this.box.append(root);
      this.pool.push({ root, icon, range, name, far, line, card });
    }
    this.pool.forEach((e, i) => {
      const m = list[i];
      e.root.hidden = !m;
      if (!m) return;
      if (e.kind !== m.icon) { e.kind = m.icon; e.icon.innerHTML = markup(m.icon); }
      const key = [m.tool && 'tool', m.goal && 'goal', m.lead && 'lead', m.open && 'open', m.broken && 'broken', m.quiet && 'quiet', m.side, m.flip && 'flip', m.d > 45 && 'far'].filter(Boolean).join(' ');
      if (e.key !== key) e.root.className = e.key = key;
      const off = `${Math.ceil(m.d)} m`, range = !m.open && (m.side || m.goal || m.lead) ? off : '';
      if (e.at !== range) e.range.textContent = e.at = range;
      if (m.open) {
        e.card.style.maxWidth = `calc(${m.room}px - .35rem)`;
        const more = facts(m.card);
        if (e.said !== m.card.name) e.name.textContent = e.said = m.card.name;
        if (e.gap !== off) e.far.textContent = e.gap = off;
        if (e.more !== more) { e.line.innerHTML = e.more = more; e.card.setAttribute('aria-label', spoken(m.card)); }
      }
      e.root.style.setProperty('--ink', m.ink);
      e.root.style.translate = `${m.px}px ${m.py - m.aside + this.aside.get(m.at)}px`;
    });
  }
}
