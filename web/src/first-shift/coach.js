import { BTN, JOB } from '../core.js';
import { courses, lessons } from './course.js';
import { lessonArt, lessonPreview, routeArt, showPicture, takeaways } from '../illustrations.js';
import { svg } from '../glyphs.js';
import { showGesture } from '../gestures.js';

const cues = {
  'Left mouse': BTN.fire, 'Right mouse': BTN.alt, 'Hold right mouse': BTN.alt,
  Space: BTN.set, R: BTN.draw, F: BTN.lamp, G: BTN.flare, V: BTN.sweep, E: BTN.use, 'Hold E': BTN.use, 'Keep holding E': BTN.use,
};

const $ = s => document.querySelector(s);
const key = 'mimic-first-shift';
const two = n => String(n).padStart(2, '0');
const photo = id => 'assets/guide-' + lessonArt[id].photo + '.webp';
const time = frames => '0:' + two(Math.floor(frames / 30));

function cueImages(key, expected, before, result) {
  if (!key || key.startsWith('Release ') || key.startsWith('Mouse ')) return [before];
  if (key === expected || key === 'Wait' || key.startsWith('E + ')) return [before, result];
  if (key === 'R') return ['miner', 'spray'];
  if (key === 'W' && expected) return ['walker', before];
  if (key === 'Space') return [before];
  return [before, result];
}

function retryCue(r) {
  const [before, after] = lessonArt[r.lesson.id].steps[r.index];
  return [before, r.action.key, after, r.action.title];
}

function say(selector, text) {
  const node = $(selector);
  if (node.textContent !== text) node.textContent = text;
}

// Where the ordinary prompt offers a competing action, use the same
// control and picture as the card. Leave live progress to the HUD.
function signal(cue, view, icon, done) {
  const focus = $('#lesson-focus');
  const me = view?.snap.me;
  focus.hidden = !cue?.signal || !me || me.job !== JOB.none || cue.demo === BTN.alt && me.scan < 0;
  if (focus.hidden) return;
  showGesture(focus.querySelector('kbd'), cue.key);
  showPicture(focus.querySelector('.subject'), icon);
  say('#lesson-focus > b', cue.signal);
  focus.classList.toggle('done', done);
}

/** A coaching card and a line to its subject, in local lessons only. */
export class Coach {
  constructor(storage, awake) {
    this.storage = storage;
    this.lessons = lessons.filter(l => !l.awake || l.awake & awake);
    this.done = new Set();
    try {
      const saved = JSON.parse(storage?.getItem(key) || '[]');
      if (Array.isArray(saved)) this.done = new Set(saved);
    } catch { /* A private window still has the checklist for this visit. */ }
    this.catalogue();
    // Re-read the card when a caption wraps or a tip opens, never for each
    // camera movement. The projected point uses the same CSS pixels.
    const card = $('#instruction'), controls = $('#projector');
    const resize = new ResizeObserver(() => {
      this.card = card.getBoundingClientRect();
      this.controls = controls.getBoundingClientRect();
    });
    resize.observe($('#coach'));
    resize.observe(card);
    resize.observe(controls);
    $('#show-tip').onclick = () => {
      this.expanded = !this.expanded;
      $('#show-tip').setAttribute('aria-expanded', String(this.expanded));
      $('#show-tip').setAttribute('aria-label', this.expanded ? 'Hide the full tip' : 'Show the full tip');
    };
    $('#film-time').oninput = e => this.film?.seek(e.target.valueAsNumber);
    $('#film-time').onkeydown = e => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      if (!e.repeat) this.control('play');
    };
  }

  catalogue() {
    let count = 0;
    for (const [course, path] of Object.entries(courses)) {
      const entries = path.filter(l => this.lessons.includes(l));
      const list = $('#' + course + '-lessons');
      const still = list.previousElementSibling.querySelector('img');
      const first = entries.find(l => !this.done.has(l.id)) ?? entries[0];
      still.src = photo(first.id);
      list.replaceChildren();
      for (const [i, lesson] of entries.entries()) {
        const item = document.createElement('li');
        const done = this.done.has(lesson.id);
        if (done) count++;
        const button = document.createElement('button');
        button.dataset.filmFor = lesson.id;
        button.classList.toggle('passed', done);
        button.setAttribute('aria-label', lesson.title + ' · ' + lesson.skill + (done ? ' · Complete' : ''));
        button.title = lesson.title;
        button.innerHTML = `<span class="number">${done ? svg('clear') : two(i + 1)}</span>
          <span class="route" aria-hidden="true">${routeArt(lessonPreview(lesson.id))}</span>
          <strong>${lesson.skill}</strong>`;
        button.onpointerenter = button.onfocus = () => { still.src = photo(lesson.id); };
        item.append(button);
        list.append(item);
      }
    }
    say('#learned', count + ' / ' + this.lessons.length);
    $('#first-shift').setAttribute('aria-label', `Tutorials · Watch and practise · ${count} of ${this.lessons.length} complete`);
  }

  start(r, film) {
    this.film = film;
    this.part = null;
    this.expanded = false;
    $('#show-tip').setAttribute('aria-expanded', 'false');
    $('#show-tip').setAttribute('aria-label', 'Show the full tip');
    const other = this.lessons.find(l => l.id === r.lesson.opposite);
    for (const button of [$('#other-view'), $('#other-role')]) {
      button.hidden = !other;
      if (other) {
        button.dataset.filmFor = other.id;
        const role = other.cast[0].mimic ? 'mimic' : 'miner';
        button.innerHTML = '⇄ ' + svg(role) + ' Other side';
        button.title = other.skill;
      }
    }
    $('#other-view').hidden = true;
    document.body.classList.add('training');
    document.body.classList.toggle('show-grid', ['cell', 'relight', 'ore', 'repair', 'lift'].includes(r.lesson.id));
    document.body.classList.toggle('watching', !!film);
    $('#coach').hidden = false;
    $('#coach').className = r.team;
    $('#practice-keys').hidden = !!film;
    $('#film-prompt').hidden = !film;
    say('#film-announcement', '');
    $('#projector').hidden = !film;
    if (!film) return;
    const back = $('#projector [data-drills]');
    back.title = film.fromGuide ? 'Field guide' : 'Tutorials';
    back.querySelector('span').textContent = back.title;
    film.continuous = $('#continuous').checked;
    $('#film-time').max = film.length;
    $('#film-time').value = 0;
    $('[data-film="play"]').focus();
    $('#cuts').replaceChildren(...film.cuts.slice(1).map(n => {
      const tick = document.createElement('i');
      tick.style.left = 100 * n / film.length + '%';
      return tick;
    }));
  }

  stop() {
    this.film = null;
    document.body.classList.remove('training', 'watching', 'wide-shot', 'show-grid', 'await-release');
    $('#coach').hidden = true;
    $('#tutorial-lead').setAttribute('hidden', '');
    say('#film-announcement', '');
  }

  control(command) {
    const film = this.film;
    if (command === 'back') film.skip(-1);
    if (command === 'forward') film.skip(1);
    if (command === 'replay') film.replay();
    if (command === 'start') {
      $('[data-film="play"]').focus();
      film.playing = true;
    }
    if (command === 'play') {
      if (film.cursor === film.length) { film.replay(); film.playing = true; }
      else film.playing = !film.playing;
    }
  }

  #point(target, view, renderer) {
    const lead = $('#tutorial-lead');
    const { me } = view?.snap ?? {};
    const at = target && me && !me.work && !me.contest && target(renderer.scenery, view);
    const p = at && renderer.project(at.x, at.y, at.z);
    const box = this.card;
    const eye = view?.actors.get(view.snap.slot);
    const floor = this.controls?.top || innerHeight;
    const visible = p && box && p.x > 10 && p.x < innerWidth - 10 && p.y > 10 && p.y < floor - 12
      && (p.y > box.bottom + 20 || p.x > box.right + 20)
      && eye && renderer.game.reach(eye.x, eye.z, at.x, at.z) > 0.95;
    lead.toggleAttribute('hidden', !visible);
    if (!visible) return;
    const x = Math.round(p.x), y = Math.round(p.y);
    const start = y > box.bottom + 20
      ? `M${Math.round(box.left + box.width * 0.64)} ${Math.round(box.bottom)}v14`
      : `M${Math.round(box.right)} ${Math.round(box.top + box.height / 2)}h14`;
    $('#lead-line').setAttribute('d', `${start}L${x} ${y}`);
    lead.querySelector('g').setAttribute('transform', `translate(${x} ${y})`);
  }

  update(r, frame, view, renderer) {
    const film = this.film;
    const cue = frame?.cue ?? r.hint();
    const { title, hint, key: gesture, completed } = cue;
    const part = frame?.part ?? r.index;
    const total = r.lesson.steps.length;
    const art = lessonArt[r.lesson.id];
    const [before, result] = part >= total ? ['clear'] : art.steps[Math.max(0, part)];
    const step = r.lesson.steps[part];
    const expectedKey = step?.key;
    const done = part >= total;
    this.#point(!completed && !frame?.look.free && (cue.target ?? step?.target), view, renderer);
    if (done) signal(r.lesson.steps.at(-1), view, art.steps.at(-1)[1], true);
    else signal(cue, view, gesture === expectedKey ? result : before, false);
    if (this.part !== part) {
      this.part = part;
      this.accent?.cancel();
      if (step && !renderer.calm) {
        this.accent = $('#instruction').animate([
          { outline: '3px solid var(--ink)' }, { outline: '3px solid transparent' },
        ], { duration: 850, easing: 'ease-out' });
      }
    }
    // Turning back to a missed target or releasing a button is a correction,
    // not the action that earns the pictured result.
    const [from, to] = part < 0 ? lessonPreview(r.lesson.id)
      : cue.pictures ?? cueImages(gesture, expectedKey, completed ? result : before, result);
    $('#film-start').hidden = part >= 0 || film.playing;
    $('#intro-arrow').hidden = part >= 0 || !film.playing;
    showPicture($('#subject'), from);
    showPicture($('#outcome'), to);
    const role = frame?.reverse ? 'Miner’s view' : r.team === 'mimic' ? 'Mimic' : 'Miner';
    const progress = part < 0 ? '▶' : part >= total ? '✓' : (part + 1) + ' / ' + total;
    const speed = frame?.speed === 0.5 ? ' ½×' : frame?.speed > 1 ? ' ' + frame.speed + '×' : '';
    say('#take', (film ? role : 'Tutorial') + '   ·   ' + progress + speed);
    say('#action', title);
    say('#tip', !this.expanded && part < 0 ? art.why : hint);
    $('#tip').hidden = !this.expanded && part >= 0;
    const keys = $('#gesture');
    showGesture(keys, gesture);
    keys.classList.toggle('operation', !$('#outcome').hidden);
    const pressed = frame?.buttons ?? r.buttons;
    const expected = gesture?.startsWith('E + ') ? BTN.use : cues[gesture];
    keys.classList.toggle('press', !!(pressed & expected));
    document.body.classList.toggle('wide-shot', !!frame?.look.free);
    document.body.classList.toggle('await-release', !!completed);
    if (!film) return;
    $('#other-view').hidden = !r.lesson.opposite || part < total;
    $('#film-time').value = film.cursor;
    const readout = time(film.cursor) + ' / ' + time(film.length);
    say('#film-clock', readout);
    $('#film-time').setAttribute('aria-valuetext', readout);
    const prompt = film.playing ? 'Watch the action' : film.cursor === film.length ? 'Ready to practise?' : 'Read the cue, then Continue';
    say('#film-prompt', prompt);
    say('#film-announcement', film.playing ? '' : [title, gesture, hint, prompt].filter(Boolean).join('. '));
    const play = $('[data-film="play"]');
    play.setAttribute('aria-pressed', String(film.playing));
    play.classList.toggle('go', !film.playing && film.cursor < film.length);
    $('#try').classList.toggle('go', film.cursor === film.length);
    $('[data-film="back"]').disabled = film.cursor === 0;
    $('[data-film="forward"]').disabled = film.cursor === film.length;
    say('[data-film="play"] span', film.playing ? 'Pause' : film.cursor === film.length ? 'Play again' : 'Continue');
  }

  debrief(r) {
    this.stop();
    if (r.passed) {
      this.done.add(r.lesson.id);
      try { this.storage?.setItem(key, JSON.stringify([...this.done])); } catch { /* In memory only. */ }
      this.catalogue();
    }
    const [from, gesture, to, caption] = r.passed ? takeaways[r.lesson.id] : retryCue(r);
    $('#lesson-photo').src = photo(r.lesson.id);
    showPicture($('#review-before'), from);
    showPicture($('#review-after'), to);
    const keys = $('#review-key');
    showGesture(keys, gesture);
    keys.hidden = !gesture && !to;
    keys.classList.toggle('operation', !!to);
    say('#review summary', caption);
    $('#review').open = !r.passed;
    const next = this.lessons[this.lessons.indexOf(r.lesson) + 1];
    say('#verdict', r.passed ? 'Drill complete' : 'Try a different approach');
    say('#drill-name', r.lesson.title);
    say('#lesson-result', r.failure || r.lesson.end);
    $('#continue').hidden = !r.passed || !next;
    if (next) {
      $('#continue').dataset.filmFor = next.id;
      say('#continue .skill', 'Next · ' + next.skill);
      $('#continue .route').innerHTML = routeArt(lessonPreview(next.id));
    }
    $('#retry').classList.toggle('go', !r.passed);
    $('#graduate').dataset.play = r.team;
    $('#graduate').innerHTML = svg('play') + ' ' + svg(r.team) + ' Play as a ' + r.team;
  }
}
