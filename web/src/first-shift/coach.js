import { lessons } from './course.js';

const $ = s => document.querySelector(s);
const key = 'mimic-first-shift';
const two = n => String(n).padStart(2, '0');
const time = frames => '0:' + two(Math.floor(frames / 30));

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
    $('#film-time').oninput = e => this.film?.seek(e.target.valueAsNumber);
    $('#film-time').onkeydown = e => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      if (!e.repeat) this.control('play');
    };
  }

  catalogue() {
    let count = 0;
    for (const side of ['miner', 'mimic']) {
      const list = $('#' + side + '-lessons');
      list.replaceChildren();
      const entries = lessons.filter(l => l.cast[0].mimic === (side === 'mimic'));
      for (const [i, lesson] of entries.entries()) {
        const item = document.createElement('li');
        const done = this.done.has(lesson.id);
        if (done) count++;
        const button = document.createElement('button');
        button.dataset.filmFor = lesson.id;
        button.classList.toggle('passed', done);
        button.setAttribute('aria-label', lesson.title + ' · ' + lesson.skill + (done ? ' · Complete' : ''));
        const number = document.createElement('span');
        number.textContent = done ? '✓' : two(i + 1);
        const title = document.createElement('b');
        title.textContent = lesson.title;
        const skill = document.createElement('small');
        skill.textContent = lesson.skill;
        button.append(number, title, skill);
        item.append(button);
        list.append(item);
      }
    }
    say('#learned', count ? count + ' / ' + lessons.length + ' complete' : lessons.length + ' drills');
  }

  start(r, film) {
    this.film = film;
    const other = lessons.find(l => l.id === r.lesson.opposite);
    for (const button of [$('#other-view'), $('#other-role')]) {
      button.hidden = !other;
      if (other) {
        button.dataset.filmFor = other.id;
        button.textContent = 'Other side · ' + other.title;
      }
    }
    $('#other-view').hidden = true;
    document.body.classList.add('training');
    document.body.classList.toggle('show-grid', ['cell', 'machine', 'ore', 'repair', 'lift', 'short'].includes(r.lesson.id));
    document.body.classList.toggle('watching', !!film);
    $('#coach').hidden = false;
    $('#coach').className = r.team;
    $('#practice-keys').hidden = !!film;
    $('#projector').hidden = !film;
    if (!film) return;
    $('#film-time').max = film.length;
    $('#film-time').value = 0;
    $('#cuts').replaceChildren(...film.cuts.slice(1).map(n => {
      const tick = document.createElement('i');
      tick.style.left = 100 * n / film.length + '%';
      return tick;
    }));
  }

  stop() {
    this.film = null;
    document.body.classList.remove('training', 'watching', 'wide-shot', 'show-grid');
    $('#coach').hidden = true;
  }

  control(command) {
    const film = this.film;
    if (command === 'back') film.skip(-1);
    if (command === 'forward') film.skip(1);
    if (command === 'replay') film.replay();
    if (command === 'play') {
      if (film.cursor === film.length) film.replay();
      else film.playing = !film.playing;
    }
  }

  update(r, frame) {
    const film = this.film;
    const { title, hint, key: gesture } = frame?.cue ?? r.hint();
    const part = frame?.part ?? r.index;
    const total = r.lesson.steps.length;
    const role = frame?.reverse ? 'Miner’s view' : r.team === 'mimic' ? 'Mimic' : 'Miner';
    const progress = part < 0 ? 'First shift' : part >= total ? 'End' : (part + 1) + ' / ' + total;
    const speed = frame?.speed === 0.5 ? ' ½×' : frame?.speed > 1 ? ' ' + frame.speed + '×' : '';
    const mode = film ? 'Watch' + speed : 'Your turn';
    say('#take', [role, mode, progress].join('   ·   '));
    say('#action', title);
    say('#tip', hint);
    say('#gesture', gesture ?? '');
    $('#gesture').hidden = !gesture;
    document.body.classList.toggle('wide-shot', !!frame?.look.free);
    if (!film) return;
    $('#other-view').hidden = !r.lesson.opposite || part < total;
    $('#film-time').value = film.cursor;
    const readout = time(film.cursor) + ' / ' + time(film.length);
    say('#film-clock', readout);
    $('#film-time').setAttribute('aria-valuetext', readout);
    say('[data-film="play"]', film.playing ? 'Pause' : 'Play');
  }

  debrief(r) {
    this.stop();
    if (r.passed) {
      this.done.add(r.lesson.id);
      try { this.storage?.setItem(key, JSON.stringify([...this.done])); } catch { /* In memory only. */ }
      this.catalogue();
    }
    const next = lessons[lessons.indexOf(r.lesson) + 1];
    say('#verdict', r.passed ? 'Drill complete' : 'Try a different approach');
    say('#drill-name', r.lesson.title);
    say('#lesson-result', r.failure || r.lesson.end);
    $('#continue').hidden = !r.passed || !next;
    if (next) {
      $('#continue').dataset.filmFor = next.id;
      say('#continue', 'Next · ' + next.title);
    }
    $('#retry').classList.toggle('go', !r.passed);
    $('#graduate').dataset.play = r.team;
    say('#graduate', 'Play as a ' + r.team);
  }
}
