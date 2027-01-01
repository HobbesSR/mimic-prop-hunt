// The shift, told back: a map that replays where everyone went, and every place something hid.
import { paint, svg } from './glyphs.js';
import { crewState, crewStates, suitInk } from './cast.js';
import { propPicture, showPicture } from './illustrations.js';
import { chapterStrip, helmet } from './chapters.js';
import { INK } from './palette.js';
import { KINDS, LIFT, SIZE, STRAINS } from './core.js';
import { clock, hidingPlaces, honours, moments, result, tell } from './honours.js';
import { hidingShot, highlights, Reel } from './stories.js';
import { clamp } from './session.js';
import { floorPlan, onPlan } from './map.js';

const $ = (s) => document.querySelector(s);
const el = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
const MINER = INK.amber, MIMIC = INK.bruise, CATCH = INK.raw, CORE = INK.cell, BONE = INK.bone;
/** Trails sit a step deeper than the dots at the end of them. */
const TRAIL = { miner: '217 138 36', mimic: '154 107 255' };
/** Seconds a whole match takes to play back, and seconds of trail behind each dot. */
const LENGTH = 26, TAIL = 16;
const FONT = 'Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif';

function subject(key) {
  const icon = el('span', '', 'subject');
  icon.setAttribute('aria-hidden', 'true');
  showPicture(icon, key);
  return icon;
}

export function results(snap, actors, name, report) {
  const me = snap.actors.find(a => a.slot === snap.slot);
  const ending = result(snap, me);
  showPicture($('#over-picture'), ending.portrait);
  showPicture($('#over-scene'), ending.scene);
  $('#over-title').textContent = ending.title;
  $('#over-note').hidden = !ending.note;
  $('#over-note').textContent = ending.note;
  const crew = actors.filter(a => !a.mimic);
  const out = crew.filter(a => a.escaped).length;
  $('#over-count').textContent = `${out}/${crew.length}`;
  $('#over-count').setAttribute('aria-label', `${out} of ${crew.length} miners escaped`);
  $('#over-crew').replaceChildren(...crew.map(a => {
    const seat = el('span', '', a.slot === me.slot ? 'subject you' : 'subject');
    const state = crewState(a, snap.outcome);
    const [mark, label] = crewStates[state];
    seat.dataset.state = state;
    seat.innerHTML = helmet(a, mark);
    seat.title = `${name(a)} · ${label}`;
    seat.setAttribute('role', 'img');
    seat.setAttribute('aria-label', seat.title);
    return seat;
  }));
  scoreboard(actors, me.slot, name, report);
  return ending.how;
}

export function scoreboard(actors, me, name, report) {
  function header(team, stats) {
    const row = el('tr');
    row.append(el('th', team));
    for (const [sign, label] of stats) {
      const th = el('th');
      th.scope = 'col';
      th.title = label;
      th.append(subject(sign), el('span', label, 'stat-name'));
      row.append(th);
    }
    row.append(el('th'));
    return row;
  }
  const rows = hive => actors.filter(a => a.mimic === hive).map(a => {
    const row = el('tr', '', a.slot === me ? 'you' : '');
    const person = el('td', name(a));
    if (hive && report) {
      const fold = report.hides.find(h => h.slot === a.slot)?.from;
      const sight = report.beats.find(b => b.what === 'firstSight' && b.a === a.slot)?.time;
      const when = t => t == null ? 'never' : `${t.toFixed(2)} s`;
      person.title = `First fold ${when(fold)} · First in a miner’s view ${when(sight)}`;
      person.setAttribute('aria-label', `${person.textContent} · ${person.title}`);
    }
    const id = el('span', '', 'suit');
    id.style.color = hive ? MIMIC : suitInk(a);
    id.innerHTML = svg(hive ? 'mimic' : 'miner');
    person.prepend(id);
    row.append(person);
    for (const n of a.stats) row.append(el('td', Math.round(n)));
    const [sign, label] = hive
      ? (a.native ? ['mimic', STRAINS[a.strain]] : [propPicture(a.kind), KINDS[a.kind].says])
      : crewStates[crewState(a, true)];
    const last = el('td');
    last.title = label;
    last.append(subject(sign), el('span', label, 'stat-name'));
    row.append(last);
    return row;
  });
  $('#over-table').replaceChildren(
    header('Miners', [['cell', 'Cells'], ['heap', 'Richium'], ['hand', 'Rescues'], ['spray', 'Driven off']]),
    ...rows(false),
    header('Mimics', [['skull', 'Eaten'], ['grip', 'Ambushes'], ['trusted', 'Scans fooled'], ['walk', 'Metres crawled']]),
    ...rows(true),
  );
}

export class Report {
  constructor() {
    this.canvas = $('#replay-map');
    this.bar = $('#replay-time');
    this.t = 0;
    this.playing = false;
    this.bar.addEventListener('input', () => {
      this.#mode(false);
      this.playing = false;
      this.seek(Number(this.bar.value));
    });
    $('#watch-cuts').addEventListener('click', () => this.#play(0));
    $('#watch-whole').addEventListener('click', () => this.#play(null));
    $('#replay-play').addEventListener('click', () => {
      if (this.reel?.ended) this.reel.select(0);
      else if (!this.reel && this.t >= this.report.time - 0.1) this.t = 0;
      this.playing = !this.playing;
      if (this.pick) this.#mode(false);
      this.#start();
    });
    this.canvas.addEventListener('pointermove', (e) => this.#hover(e));
    this.canvas.addEventListener('pointerleave', () => { this.over = null; if (this.report) this.seek(this.t); });
  }

  /** `mine` holds every slot this player has been in, because the dead come back as someone else. */
  open({ report, scenery, actors, name, mine }) {
    Object.assign(this, { report, scenery, actors, mine, name, over: null, pick: null, t: 0, playing: true });
    this.cuts = highlights(report, name, mine);
    $('#edit-mode').hidden = !this.cuts.length;
    this.showChapters = chapterStrip($('#chapters'), this.cuts, actors, index => this.#play(index));
    this.places = hidingPlaces(report);
    this.moments = moments(report, name);
    this.deaths = this.moments.filter((m) => m.what === 'eaten');
    this.bar.max = report.time;
    const titles = honours(report, actors, name, mine);
    $('#honours').replaceChildren(...titles.slice(0, 5).map((h) => {
      const li = el('li', '', mine.has(h.slot) ? 'you' : ''), who = this.#mimic(h.slot) ? 'mimic' : 'miner';
      const copy = el('div');
      copy.append(el('b', h.title), el('span', name(h.slot), who), el('p', h.text));
      li.append(subject(h.subject), copy);
      return li;
    }));
    const best = this.places.slice(0, 3);
    $('#hides').replaceChildren(...best.map((h) => {
      const li = el('li'), b = el('button');
      b.title = name(h.slot) + ' · ' + tell(h, name);
      b.setAttribute('aria-label', b.title);
      b.append(subject(propPicture(h.kind)), el('span', name(h.slot), 'mimic'), el('span', clock(h.time)));
      if (h.walked) b.append(subject('walk'), el('span', h.walked));
      if (h.fooled) b.append(subject('trusted'), el('span', h.fooled));
      if (h.caught >= 0) b.append(subject('lost'), el('span', name(h.caught), 'miner'));
      b.addEventListener('click', () => {
        this.#mode(false);
        this.playing = false;
        const shot = hidingShot(this.report, h, name);
        this.pick = { place: h, shot };
        b.setAttribute('aria-pressed', 'true');
        this.seek(Math.max(h.from, Math.min(h.to, shot.contact ?? shot.time)));
      });
      li.append(b);
      return li;
    }));
    $('#hides-title').hidden = !best.length;
    this.#marks();
    this.#play(null);
    return titles;
  }
  close() {
    cancelAnimationFrame(this.frame);
    this.playing = false;
    this.report = null;
  }

  /** Project the chosen place, the current chapter, or the complete edit. */
  film() {
    if (this.pick) return { cuts: [this.pick.shot], index: 0, hiding: true };
    return { cuts: this.cuts, index: this.reel && !this.reel.ended ? this.reel.index : 0 };
  }

  #mode(edited) {
    this.over = this.pick = null;
    for (const button of $('#hides').querySelectorAll('button')) button.setAttribute('aria-pressed', 'false');
    this.reel = edited ? new Reel(this.cuts) : null;
    $('#watch-cuts').setAttribute('aria-pressed', String(edited));
    $('#watch-whole').setAttribute('aria-pressed', String(!edited));
    $('#chapters').hidden = !edited;
  }
  #play(index) {
    this.#mode(index !== null);
    this.reel?.select(index);
    this.t = this.reel?.time ?? 0;
    this.playing = true;
    this.#start();
  }
  #start() {
    cancelAnimationFrame(this.frame);
    this.#step(performance.now(), true);
  }

  #mimic(slot) { return this.actors.find((a) => a.slot === slot)?.mimic; }
  #step(now, first) {
    if (!this.report) return;
    // The first animation frame can predate the click that started this chapter.
    const dt = first ? 0 : clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    if (this.reel) {
      if (this.playing) this.reel.step(dt);
      this.t = this.reel.time;
      if (this.reel.ended) this.playing = false;
    } else if (this.playing) {
      this.t += dt * this.report.time / LENGTH;
      if (this.t >= this.report.time) { this.t = this.report.time; this.playing = false; }
    }
    this.seek(this.t);
    if (this.playing) this.frame = requestAnimationFrame((n) => this.#step(n));
  }
  seek(t) {
    this.t = t;
    this.bar.value = t;
    this.bar.setAttribute('aria-valuetext', clock(t));
    const ended = this.reel ? this.reel.ended : t >= this.report.time - 0.1;
    const play = $('#replay-play'), label = this.playing ? 'Pause' : ended ? 'Replay' : 'Play';
    if (play.textContent !== label) play.innerHTML = svg(label.toLowerCase()) + label;
    const cut = this.reel?.current;
    const cue = this.reel?.cue;
    const place = this.pick?.place;
    showPicture($('#replay-cue'), place ? propPicture(place.kind) : cue?.subject);
    $('#replay-title').textContent = cue?.title ?? cut?.title ?? '';
    if (cut) this.showChapters(this.reel);
    $('#replay-clock').textContent = clock(t);
    const last = this.moments.findLast((m) => m.time <= t && t - m.time < 14);
    $('#replay-note').textContent = place ? `${this.name(place.slot)} · ${tell(place, this.name)}` : this.reel?.caption ?? last?.text ?? '';
    this.draw();
  }

  /** What happened, along the bar. Height and shape tell the kinds apart as well as colour does. */
  #marks() {
    const c = $('#replay-marks'), g = c.getContext('2d'), at = (t) => 8 + (c.width - 16) * t / this.report.time;
    g.clearRect(0, 0, c.width, c.height);
    for (const m of this.moments) {
      const x = at(m.time);
      if (m.what === 'eaten') { g.strokeStyle = CATCH; g.lineWidth = 4; g.beginPath(); g.moveTo(x - 7, 8); g.lineTo(x + 7, 22); g.moveTo(x + 7, 8); g.lineTo(x - 7, 22); g.stroke(); }
      if (m.what === 'coreFed') { g.fillStyle = CORE; g.fillRect(x - 2, 12, 4, 16); }
      if (m.what === 'act' || m.what === 'liftCalled' || m.what === 'liftHere') { g.fillStyle = BONE; g.fillRect(x - 1, 2, 2, 28); }
    }
  }

  /** Where someone was, or `null` before they arrived. */
  #at(slot, t) {
    const track = this.report.tracks[slot], last = track.length / 3 - 1, f = Math.min(last, t / this.report.every), i = Math.floor(f), j = Math.min(last, i + 1);
    const [x, z, doing] = track.subarray(i * 3, i * 3 + 3);
    if (doing < 0) return null;
    const jump = track[j * 3 + 2] < 0 || Math.hypot(track[j * 3] - x, track[j * 3 + 1] - z) > 4, k = jump ? 0 : f - i;
    return { x: x + (track[j * 3] - x) * k, z: z + (track[j * 3 + 1] - z) * k, doing };
  }

  draw() {
    if (!this.report) return;
    const { canvas, t, report } = this, g = canvas.getContext('2d'), k = canvas.width / SIZE.width, at = (p) => onPlan(p.x, p.z).map((v) => v * k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#0b0d0f'; g.fillRect(0, 0, canvas.width, canvas.height);
    // Hold the plan still for the duration of a chapter. The full timeline
    // and individual hiding places use the complete mine.
    const cut = this.reel?.current;
    const zoom = cut ? 2 : 1;
    const width = canvas.width / zoom, height = canvas.height / zoom;
    const [x, y] = cut ? at(cut) : [0, 0];
    const left = clamp(x - width / 2, 0, canvas.width - width);
    const top = clamp(y - height / 2, 0, canvas.height - height);
    this.window = { left, top, width, height };
    g.scale(zoom, zoom);
    g.translate(-left, -top);
    g.globalAlpha = 0.62;
    g.drawImage(floorPlan(this.scenery), 0, 0, canvas.width, SIZE.depth * k);
    g.globalAlpha = 1;
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = MINER; g.lineWidth = 2;
    g.strokeRect(...onPlan(LIFT.x + LIFT.half, LIFT.z + LIFT.half).map((v) => v * k), LIFT.half * 2 * k, LIFT.half * 2 * k);

    const over = !cut && t >= report.time - 0.1, focus = this.over ?? this.pick?.place;
    if (cut) {
      const [x, y] = at(cut);
      g.fillStyle = '#fff1bc11';
      g.strokeStyle = '#f3dc9fa0';
      g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 4 * k, 0, 2 * Math.PI); g.fill(); g.stroke();
    }
    // At the end the best places stand out and the rest are a pattern behind them.
    this.places.forEach((h, i) => {
      if (h.from > t) return;
      const now = !over && t <= h.to;
      this.#place(g, k, h, h === focus || now ? 1 : i < 6 ? 0.5 : 0.18, h === focus || now || (over && i < 3));
    });
    for (const a of this.actors) this.#trail(g, k, a, t, over);
    const dots = [];
    this.occupied = [];
    if (!over) {
      for (const actor of this.actors) {
        const p = this.#at(actor.slot, t);
        if (!p || p.doing >= 4) continue;
        const [x, y] = at(p), mine = this.mine.has(actor.slot), featured = cut?.cast.includes(actor.slot);
        const priority = (featured ? 2 : 0) + mine;
        dots.push({ actor, x, y, mine, featured, priority });
        const radius = featured ? 13 : 9;
        this.occupied.push({ x, half: radius, top: y - radius, bottom: y + radius });
      }
      dots.sort((a, b) => b.priority - a.priority);
    }
    if (cut?.type === 'ending' && t >= cut.time) this.#riders(g, ...at(LIFT));
    if (focus) this.#label(g, `${this.name(focus.slot)}, ${KINDS[focus.kind].says}`, at(focus)[0], at(focus)[1], '#fff', 21, true);
    for (const m of this.deaths) {
      if (m.time > t) continue;
      const [x, y] = at(m);
      for (const [color, width] of [['#0b0d0f', 8], [CATCH, 4]]) { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(x - 7, y - 7); g.lineTo(x + 7, y + 7); g.moveTo(x + 7, y - 7); g.lineTo(x - 7, y + 7); g.stroke(); }
      if (over || t - m.time < 14) this.#label(g, this.name(m.a), x, y, BONE, 19, true);
    }
    for (const { actor, x, y, priority, featured } of dots) {
      if (!cut || priority) {
        this.#label(g, this.name(actor.slot), x, y, priority ? '#fff' : BONE, featured ? 21 : 19,
          actor.mimic, featured ? actor : null);
      }
    }
    // Keep a catch visible when two dots occupy the same doorway.
    for (const { actor, x, y, mine, featured } of dots.reverse()) {
      if (featured) {
        g.strokeStyle = '#fff'; g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, 12, 0, 2 * Math.PI); g.stroke();
      }
      g.fillStyle = actor.mimic ? MIMIC : MINER; g.strokeStyle = mine ? '#fff' : '#0b0d0f'; g.lineWidth = mine ? 3 : 2;
      g.beginPath();
      // Two shapes, so the sides can be told apart without the colours.
      if (actor.mimic) { g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.closePath(); } else g.arc(x, y, 6.5, 0, 2 * Math.PI);
      g.fill(); g.stroke();
    }
  }
  /** A row below the gate stays countable even when two dots overlap. */
  #riders(g, x, y) {
    const riders = this.actors.filter(a => a.escaped);
    const size = 24, half = size * (riders.length + 1) / 2;
    y += 43;
    this.occupied.push({ x, half: half + 4, top: y - 4, bottom: y + size + 4 });
    g.fillStyle = '#0b0d0fee';
    g.fillRect(x - half - 4, y - 4, 2 * half + 8, size + 8);
    riders.forEach((a, i) => paint(g, 'miner', x - half + i * size, y, size, suitInk(a)));
    paint(g, riders.length ? 'rise' : 'barred', x + half - size, y, size, riders.length ? INK.mist : INK.raw);
  }

  /** The shape it wore, at three times its size so that it can be seen. */
  #place(g, k, h, alpha, bright) {
    const { hx, hz } = KINDS[h.kind], s = 2.6 * k;
    g.save();
    g.translate(...onPlan(h.x, h.z).map((v) => v * k)); g.rotate(Math.PI - h.yaw); g.globalAlpha = alpha;
    g.fillStyle = bright ? `rgb(${TRAIL.mimic} / 0.55)` : `rgb(${TRAIL.mimic} / 0.25)`; g.strokeStyle = MIMIC; g.lineWidth = bright ? 2.5 : 1.5;
    g.beginPath(); g.rect(-hx * s, -hz * s, hx * 2 * s, hz * 2 * s); g.fill(); g.stroke();
    g.restore();
  }
  #trail(g, k, a, t, over) {
    const track = this.report.tracks[a.slot], { every } = this.report, end = Math.min(track.length / 3 - 1, Math.floor(t / every));
    const from = over ? 0 : Math.max(0, end - Math.round(TAIL / every)), mine = this.mine.has(a.slot);
    g.lineWidth = mine ? 3 : 2;
    const color = TRAIL[a.mimic ? 'mimic' : 'miner'];
    for (let i = from; i < end; i++) {
      const [x, z, doing, x2, z2, next] = track.subarray(i * 3, i * 3 + 6);
      if (doing < 0 || next >= 4 || Math.hypot(x2 - x, z2 - z) > 4) continue;
      g.strokeStyle = `rgb(${color} / ${over ? (mine ? 0.75 : 0.22) : 0.1 + 0.8 * (i - from) / (end - from)})`;
      const [[u, v], [u2, v2]] = [onPlan(x, z), onPlan(x2, z2)];
      g.beginPath(); g.moveTo(u * k, v * k); g.lineTo(u2 * k, v2 * k); g.stroke();
    }
  }
  #label(g, text, x, y, color, px, above, actor = null) {
    const { left, top, width, height } = this.window;
    if (x < left || x > left + width || y < top || y > top + height) return;
    const icon = actor ? px + 3 : 0;
    g.font = `600 ${px}px ${FONT}`; g.textAlign = 'center';
    const half = (g.measureText(text).width + icon) / 2 + 4;
    x = clamp(x, left + half, left + width - half);
    // Prefer opposite sides of a grab. Keep every dot and earlier name visible.
    const up = y - 19, down = y + px + 15, row = px + 6;
    const places = above ? [up, down, up - row, down + row] : [down, up, down + row, up - row];
    if (actor) places.push(up - 2 * row, down + 2 * row);
    y = places.find(at => at >= top + px && at <= top + height - 5 &&
      !this.occupied.some(l => l.bottom > at - px && l.top < at + 5 && Math.abs(l.x - x) < l.half + half));
    if (y === undefined) return;
    this.occupied.push({ x, half, top: y - px, bottom: y + 5 });
    if (actor) {
      g.fillStyle = '#0b0d0fde';
      g.fillRect(x - half, y - px, 2 * half, px + 4);
      paint(g, actor.mimic ? 'mimic' : 'miner', x - half + 3, y - px + 1, px, actor.mimic ? MIMIC : suitInk(actor));
      x += icon / 2;
    }
    g.lineWidth = 4; g.strokeStyle = '#0b0d0f'; g.strokeText(text, x, y);
    g.fillStyle = color; g.fillText(text, x, y);
  }
  #hover(e) {
    const box = this.canvas.getBoundingClientRect(), k = SIZE.width / this.canvas.width;
    const { left, top, width, height } = this.window;
    const [x, z] = onPlan((left + (e.clientX - box.left) * width / box.width) * k,
      (top + (e.clientY - box.top) * height / box.height) * k);
    const near = this.places.filter((h) => h.from <= this.t).map((h) => ({ h, d: Math.hypot(h.x - x, h.z - z) })).sort((p, q) => p.d - q.d)[0];
    const over = near && near.d < 2.4 ? near.h : null;
    if (over === this.over) return;
    this.over = over;
    if (over) $('#replay-note').textContent = `${this.name(over.slot)}: ${tell(over, this.name)}`;
    if (!this.playing) { if (!over) this.seek(this.t); else this.draw(); }
  }
}
