import { BTN } from '../core.js';
import { courses, lessons } from './course.js';
import { lessonArt, lessonPreview, routeArt, showPicture, takeaways } from '../illustrations.js';
import { svg } from '../glyphs.js';
import { showGesture } from '../gestures.js';

const cues = {
  'Left mouse': BTN.fire, 'Right mouse': BTN.alt, 'Hold right mouse': BTN.alt,
  Space: BTN.set, R: BTN.draw, F: BTN.lamp, G: BTN.flare, E: BTN.use, 'Hold E': BTN.use, 'Keep holding E': BTN.use,
};

const $ = s => document.querySelector(s);
const key = 'mimic-first-shift';
const two = n => String(n).padStart(2, '0');
const photo = id => 'assets/guide-' + lessonArt[id].photo + '.webp';
const time = frames => '0:' + two(Math.floor(frames / 30));

function cueImages(key, expected, before, result) {
  if (!key || key.startsWith('Release ') || key.startsWith('Mouse ')) return [before];
  if (key === expected || key === 'Wait' || key.startsWith('E + ')) return [before, result];
  if (key === 'Hold Tab') return ['plan', 'lift'];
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

/** Only the local checklist survives closing a drill. */
export class Coach {
  constructor(storage) {
    this.storage = storage;
    this.done = new Set();
    try {
      const saved = JSON.parse(storage?.getItem(key) || '[]');
      if (Array.isArray(saved)) this.done = new Set(saved);
    } catch { /* A private window still has the checklist for this visit. */ }
    this.catalogue();
    $('#show-tip').onclick = () => {
      this.expanded = !this.expanded;
      $('#show-tip').setAttribute('aria-expanded', String(this.expanded));
      $('#show-tip').setAttribute('aria-label', this.expanded ? 'Hide the full tip' : 'Show the full tip');
    };
    $('#continuous').onchange = e => { if (this.film) this.film.continuous = e.target.checked; };
    $('#film-time').oninput = e => this.film?.seek(e.target.valueAsNumber);
    $('#film-time').onkeydown = e => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      if (!e.repeat) this.control('play');
    };
  }

  catalogue() {
    let count = 0;
    for (const [course, entries] of Object.entries(courses)) {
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
    say('#learned', count + ' / ' + lessons.length);
    $('#first-shift').setAttribute('aria-label', `First shift · Watch and practise · ${count} of ${lessons.length} complete`);
  }

  start(r, film) {
    this.film = film;
    this.expanded = false;
    $('#show-tip').setAttribute('aria-expanded', 'false');
    $('#show-tip').setAttribute('aria-label', 'Show the full tip');
    const other = lessons.find(l => l.id === r.lesson.opposite);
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
    back.title = film.fromGuide ? 'Field guide' : 'All drills';
    back.querySelector('span').textContent = back.title;
    $('#continuous').checked = film.continuous;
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

  update(r, frame) {
    const film = this.film;
    const { title, hint, key: gesture, completed } = frame?.cue ?? r.hint();
    const part = frame?.part ?? r.index;
    const total = r.lesson.steps.length;
    const art = lessonArt[r.lesson.id];
    const [before, result] = part >= total ? ['clear'] : art.steps[Math.max(0, part)];
    const expectedKey = r.lesson.steps[part]?.key;
    // Turning back to a missed target or releasing a button is a correction,
    // not the action that earns the pictured result.
    const [from, to] = part < 0 ? lessonPreview(r.lesson.id) : cueImages(gesture, expectedKey, completed ? result : before, result);
    $('#film-start').hidden = part >= 0 || film.playing;
    $('#intro-arrow').hidden = part >= 0 || !film.playing;
    showPicture($('#subject'), from);
    showPicture($('#outcome'), to);
    const role = frame?.reverse ? 'Miner’s view' : r.team === 'mimic' ? 'Mimic' : 'Miner';
    const progress = part < 0 ? '▶' : part >= total ? '✓' : (part + 1) + ' / ' + total;
    const speed = frame?.speed === 0.5 ? ' ½×' : frame?.speed > 1 ? ' ' + frame.speed + '×' : '';
    say('#take', (film ? role : 'Your turn') + '   ·   ' + progress + speed);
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
    const next = lessons[lessons.indexOf(r.lesson) + 1];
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
