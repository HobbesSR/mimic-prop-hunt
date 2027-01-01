// The projection owns neither the current match nor the player's record.
// Returning to a debrief leaves the original map and its playhead in place.
import programme from '../../art/stories.json' with { type: 'json' };
import { OUTCOME, TOOL, JOB, decode } from './core.js';
import { drawBreath, drawTrace } from './trace.js';
import { Mechanism } from './mechanism.js';
import { routeArt, showPicture } from './illustrations.js';
import { chapterStrip } from './chapters.js';
import { svg } from './glyphs.js';
import { clock } from './honours.js';
import { actorName, castNames, crewState, crewStates, suitInk } from './cast.js';
import { mineName } from './record.js';
import { Reel } from './stories.js';
import { ending } from './stage.js';
import { cutFilm, tripod, picture } from './footage.js';
import { loadFilm } from './film-file.js';
import { recoveryCues, soundTool, sweepLabel } from './workshop.js';

const $ = s => document.querySelector(s);

export const features = programme.map(film => ({ ...film, recording: `assets/story-${film.seed}.film` }));

export function storyFrom(query) {
  if (query.has('film')) return features.find(film => String(film.seed) === query.get('film'));
  const read = (key, fallback) => {
    const s = query.get(key);
    if (s === null) return fallback;
    return /^\d+$/.test(s) ? Number(s) : NaN;
  };
  const seed = read('story'), miners = read('miners', 4), mimics = read('mimics', 3);
  if (seed >= 0 && seed <= 0xffffffff && miners >= 1 && miners <= 8 && mimics >= 1 && mimics <= 4) {
    return { seed, miners, mimics };
  }
}

export function shelf(watch) {
  const cards = features.map(feature => {
    const { seed, miners, mimics, title, hook, preview } = feature;
    const card = document.createElement('a');
    card.href = `?film=${seed}`;
    card.innerHTML = `<img alt="" loading="lazy" src="assets/story-${seed}.webp">${svg('play')}
      <small>${mineName(seed)}<span>${svg('miner')}${miners} <em>v</em> ${svg('mimic')}${mimics}</span></small>
      <b>${title}</b><span class="route" aria-hidden="true">${routeArt(preview)}</span><p>${hook}</p>`;
    card.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      watch(feature);
    });
    return card;
  });

  const perPage = 3;
  const pages = Math.ceil(cards.length / perPage);
  let page = 0;
  function turn(delta) {
    page = (page + delta + pages) % pages;
    const start = page * perPage;
    $('#shelf').replaceChildren(...cards.slice(start, start + perPage));
    $('#shelf-count').textContent = `${page + 1} / ${pages}`;
  }
  $('#shelf-pages').hidden = pages < 2;
  $('#shelf-back').onclick = () => turn(-1);
  $('#shelf-next').onclick = () => turn(1);
  turn(0);
}

function verdict(snap) {
  const escaped = snap.actors.filter(a => !a.mimic && a.escaped).length;
  return {
    [OUTCOME.escaped]: `${escaped} of ${snap.actors.filter(a => !a.mimic).length} miners escaped.${snap.stowaway ? ' A mimic rode up with them.' : ''}`,
    [OUTCOME.eaten]: 'The hive ate the entire crew.',
    [OUTCOME.dark]: 'The crew missed the last call for the lift.',
    [OUTCOME.abandoned]: 'The lift left empty.',
  }[snap.outcome];
}

// Carry the suit colours across the gaps between shots. Read the sampled
// frame on every seek so a rescue or a death can also play backwards.
function updateCrew(seats, snap) {
  for (const a of snap.actors) {
    if (a.mimic) continue;
    const seat = seats[a.slot];
    const state = crewState(a, snap.outcome);
    if (seat.dataset.state === state) continue;
    seat.dataset.state = state;
    const [icon, label] = crewStates[state];
    seat.innerHTML = svg(icon);
    seat.title = `${actorName(a)} · ${label}`;
    seat.setAttribute('aria-label', seat.title);
  }
}

// Read the selected seat's own instruments directly so a seek is as good as playing through.
function signalText({ sweep, lure }, yaw) {
  if (lure?.heard) return 'A miner heard your tag';
  if (sweep?.left) return `${sweepLabel(sweep, yaw)}\n${Math.floor(sweep.charge)} / ${sweep.capacity} charges`;
  if (sweep?.boost) return `Servo boost · ${Math.ceil(sweep.boost)}s`;
  return '';
}

export class Screening {
  constructor(audio, onExit) {
    this.audio = audio;
    this.breath = $('#breath').cloneNode(true);
    this.breath.id = 'story-breath';
    $('#story-controls').prepend(this.breath);
    this.range = $('#story-time');
    this.range.addEventListener('input', () => {
      this.reel.seek(Number(this.range.value));
      this.play(false);
      this.frame = null;
    });
    $('#story-previous').onclick = () => this.select(this.reel.index - 1);
    $('#story-next').onclick = () => this.select(this.reel.index + 1);
    $('#story-pause').onclick = () => this.toggle();
    $('#story-wide').onclick = () => this.changeView('wide');
    $('#story-camera').onclick = () => this.changeView('miner');
    $('#story-hunter').onclick = () => this.changeView('hunter');
    $('#story-exit').onclick = onExit;
  }

  async open(core, session, original) {
    const { game, inputLog } = session;
    const job = this.active = new AbortController();
    $('#screening').hidden = false;
    $('#story-controls').hidden = true;
    $('#story-crew').replaceChildren();
    $('#projecting').hidden = false;
    $('#story-source').textContent = inputLog ? 'Your shift' : 'Shift stories';
    $('#story-mine').textContent = `${mineName(game.seed)} · ${game.miners} v ${game.mimics}`;
    $('#story-exit span').textContent = inputLog ? 'Back to report' : 'All stories';
    $('#story-exit').focus({ preventScroll: true });
    const progress = $('#projecting progress');
    progress.hidden = false;
    progress.removeAttribute('value');
    $('#projecting span').textContent = '';
    const pause = async (t, fraction) => {
      $('#projecting span').textContent = fraction === undefined
        ? 'Finding the turning points · ' + clock(t)
        : 'Cutting the film · ' + Math.floor(100 * fraction) + '%';
      if (fraction !== undefined) progress.value = fraction;
      await new Promise(resolve => setTimeout(resolve, 0));
      if (job !== this.active) throw new Error('Closed');
    };
    try {
      const { finalFrame, takes } = original?.recording
        ? await loadFilm(original.recording, game, job.signal)
        : await cutFilm(core, session, original, pause);
      if (job !== this.active) return;
      const last = decode(finalFrame);
      const name = castNames(last.actors);
      const cuts = takes.map(take => take.cut);
      this.ending = original?.hiding ? null : verdict(last);
      for (const id of ['#story-index', '#story-previous', '#story-next']) $(id).hidden = takes.length === 1;
      this.crew = last.actors.filter(a => !a.mimic).map(a => {
        const seat = document.createElement('span');
        seat.setAttribute('role', 'img');
        seat.style.setProperty('--suit', suitInk(a));
        return seat;
      });
      $('#story-crew').replaceChildren(...this.crew);
      this.takes = takes;
      this.game = game;
      for (const take of takes) {
        take.camera = tripod(game, take);
        take.witness = take.cut.cast.length === 1 && take.hunter ? null : name(take.slot);
        if (take.hunter) take.hunter.name = name(take.hunter.slot);
      }
      this.reel = new Reel(cuts);
      this.showChapters = chapterStrip($('#story-index'), cuts, last.actors, index => this.select(index));
      $('#projecting').hidden = true;
      $('#story-controls').hidden = false;
      this.lens = 'wide';
      this.select(original?.index ?? 0);
      $('#story-pause').focus({ preventScroll: true });
    } catch (error) {
      if (job === this.active) {
        progress.hidden = true;
        $('#projecting span').textContent = error.message;
        console.error(error);
      }
    }
  }

  close() {
    this.active?.abort();
    this.active = this.frame = this.reel = this.takes = this.game = this.showChapters = null;
    this.audio.quiet();
    $('#screening').hidden = true;
  }

  key(code) {
    if (code === 'Escape') $('#story-exit').click();
    if (!this.reel || document.activeElement === this.range) return;
    if (code === 'ArrowLeft') this.select(this.reel.index - 1);
    if (code === 'ArrowRight') this.select(this.reel.index + 1);
    if (code === 'Space' && !(document.activeElement instanceof HTMLButtonElement)) this.toggle();
  }
  select(index) {
    if (!this.takes[index]) return;
    this.reel.select(index);
    this.#chapter();
    this.play(true);
  }
  #chapter() {
    // A scrub can arrive in the same frame as the chapter change. Let
    // the browser clamp it to the new shot, even before the first draw.
    const { from, to, cues } = this.reel.current;
    $('#story-events').replaceChildren(...cues.slice(1).map(cue => {
      const tick = document.createElement('i');
      tick.style.left = 100 * (cue.time - from) / (to - from) + '%';
      return tick;
    }));
    this.range.min = from;
    this.range.max = to;
    this.range.value = this.reel.time;
    this.showChapters(this.reel);
    this.frame = null;
  }
  changeView(lens) {
    if (lens === this.lens) return;
    this.lens = lens;
    this.frame = null;
    this.audio.quiet();
  }
  toggle() {
    if (this.reel.ended) this.select(0);
    else this.play(!this.playing);
  }
  play(on) {
    this.playing = on;
    if (!on) this.audio.quiet();
    const label = on ? 'Pause' : this.reel.ended ? 'Replay' : 'Play';
    $('#story-pause').innerHTML = svg(label.toLowerCase()) + label;
  }
  draw(dt, renderer) {
    const reel = this.reel;
    if (!reel) return;
    const before = reel.index;
    if (this.playing) reel.step(dt);
    if (this.playing && reel.ended) this.play(false);
    if (reel.index !== before) this.#chapter();
    const take = this.takes[reel.index];
    if (this.lens === 'hunter' && !take.hunter) this.lens = 'wide';
    const wide = this.lens === 'wide', hunter = this.lens === 'hunter';
    const { title } = reel.current;
    if (!this.frame) {
      this.audio.quiet();
      $('#story-previous').disabled = !reel.index;
      $('#story-next').disabled = reel.index === this.takes.length - 1;
      $('#story-wide').setAttribute('aria-pressed', String(wide));
      const showSeat = (button, name, active) => {
        button.hidden = !name;
        if (!name) return;
        button.querySelector('span').textContent = name;
        button.setAttribute('aria-label', `${name}’s view`);
        button.setAttribute('aria-pressed', String(active));
      };
      showSeat($('#story-camera'), take.witness, this.lens === 'miner');
      $('#story-camera').style.setProperty('--suit', this.crew[take.slot].style.getPropertyValue('--suit'));
      showSeat($('#story-hunter'), take.hunter?.name, hunter);
      const viewpoint = wide ? 'Wide shot' : hunter ? take.hunter.name : take.witness;
      $('#story-count').textContent = this.takes.length === 1
        ? viewpoint : `Moment ${reel.index + 1} / ${this.takes.length} · ${viewpoint}`;
      this.crew.forEach((seat, slot) => seat.classList.toggle('watching', this.lens === 'miner' && slot === take.slot));
    }
    this.showChapters(reel);
    const cue = reel.cue;
    showPicture($('#story-cue'), cue.subject);
    const heading = cue.title ?? title;
    if ($('#story-title').textContent !== heading) $('#story-title').textContent = heading;
    this.range.value = reel.time;
    const stamp = clock(reel.time);
    this.range.setAttribute('aria-valuetext', stamp);
    if ($('#story-clock').textContent !== stamp) $('#story-clock').textContent = stamp;
    const text = reel.ended && this.ending ? (reel.current.type === 'ending' ? this.ending : `${reel.caption}  ${this.ending}`) : reel.caption;
    if ($('#story-line').textContent !== text) $('#story-line').textContent = text;
    // A paused film needs a fresh WebGL frame when resizing clears the canvas.
    if (this.frame?.time === reel.time) {
      if (this.size === renderer.size) return;
      this.frame = null;
    }
    const next = picture(hunter ? take.hunter : take, reel.time, this.frame, wide);
    if (take.cut.type === 'ending' && next.view.snap.outcome === OUTCOME.escaped) {
      // Escape removes riders from the mine. Hold the opening frame of
      // their actual departure, in the selected camera, before the gate shuts.
      const departure = ending(next.view, (...line) => this.game.reach(...line));
      const still = departure.dress(0, next.view);
      still.events = next.view.events;
      next.view = still;
    }
    const { view, look } = next;
    renderer.draw(this.playing && this.frame ? dt : 0, view, look, next.history);
    updateCrew(this.crew, view.snap);
    const { me, slot } = view.snap;
    const trace = $('#story-trace');
    const { reading } = reel.current;
    const showing = reading && reel.time >= reading.time && reel.time < reading.time + 2.2;
    trace.hidden = hunter || (me.job !== JOB.scan && !showing);
    if (!trace.hidden) drawTrace(trace, view.snap, reading);
    const signal = $('#story-signal');
    const message = !wide && !me.work && !me.held ? signalText(me, look.yaw) : '';
    signal.hidden = !message;
    if (signal.textContent !== message) signal.textContent = message;
    this.breath.classList.toggle('on', hunter && me.scanned);
    if (hunter && me.scanned) drawBreath(this.breath, me);
    const panel = $('#story-work');
    panel.hidden = this.lens !== 'miner' || !me.work;
    if (!panel.hidden) {
      this.mechanism ??= new Mechanism(panel);
      const actor = view.actors.get(slot);
      const what = me.job === JOB.seal ? renderer.scenery.stations[me.work.id].what : undefined;
      const ready = me.charges > 0 && actor.tool !== TOOL.spray && !me.laden;
      this.mechanism.draw({ ...me.work, what }, take.witness, ready, soundTool(actor));
    }
    this.size = renderer.size;
    if (this.playing && !wide) recoveryCues(view, this.frame?.view.snap);
    this.frame = next;
    if (this.playing) {
      this.audio.update(dt, view, look, this.game);
      for (const event of view.events) this.audio.play(event, view.snap.slot, false);
    }
  }
}
