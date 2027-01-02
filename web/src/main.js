// Menus, the frame loop, and the socket.
import { AWAKE, DESCENT_STEPS, HELD, LIFT_STATE, RIDE, isReport, loadCore, readReport, waking } from './core.js';
import { isHarm } from './harm.js';
import { LocalSession, NetSession, clamp, ease, wrap } from './session.js';
import { Renderer } from './gfx/renderer.js';
import { loadModels } from './gfx/models.js';
import { loadSurfaces } from './gfx/shaders.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Hud } from './hud.js';
import { Record, mineName } from './record.js';
import { Pace } from './pace.js';
import { hidingPlaces } from './honours.js';
import { Report, results } from './report.js';
import { Screening, shelf, storyFrom } from './screening.js';
import { endingScene, reportScene } from './score.js';
import { RideDown, arrivalCues, ending } from './stage.js';
import { recoveryCues } from './workshop.js';
import { Lock, grip } from './struggle.js';
import { svg } from './glyphs.js';
import { routeArt } from './illustrations.js';
import { applyPalette, SIGN_INK } from './palette.js';
import { bindGuide, guide } from './guide.js';
import { briefing } from './briefing.js';
import { Practice } from './first-shift/practice.js';
import { signsTrial } from './first-shift/course.js';
import { Film } from './first-shift/film.js';
import { Coach } from './first-shift/coach.js';

applyPalette();
const $ = (s) => document.querySelector(s);
const query = new URLSearchParams(location.search);
const awake = waking(query.get('wake'));
if (awake & AWAKE.wallPin) for (const hint of document.querySelectorAll('[data-wall-pin]')) hint.hidden = false;

const settings = { sensitivity: 1, volume: 0.8, music: 0.7, quality: 'medium', crew: 4, hive: 3, name: '', invert: false, fov: 74, ride: true, calm: false, continuous: false, briefed: false };
try {
  const saved = JSON.parse(localStorage.getItem('mimic-hunt') ?? '{}');
  // Older saves can carry a skipped ride from the system's motion setting. The first save with calm ends this check.
  if (!('calm' in saved) && matchMedia('(prefers-reduced-motion: reduce)').matches) delete saved.ride;
  Object.assign(settings, saved);
} catch { /* Missing storage or unreadable settings leave the defaults in place. */ }
const remember = () => { try { localStorage.setItem('mimic-hunt', JSON.stringify(settings)); } catch { /* As above. */ } };

const input = new Input($('#view'));
const audio = new Audio();
const hud = new Hud();
let storage;
try { storage = localStorage; } catch { /* As above. */ }
const record = new Record(storage);
const coach = new Coach(storage);
const told = new Report();
const screening = new Screening(audio, closeStory);
let core, renderer;

/** `menu` shows a bot match behind the title. */
const game = { mode: 'menu', session: null, view: null, paused: false, team: 'miner', ended: 0, net: null, lobby: null, time: 0, shot: null, stage: null, down: null, veil: 0 };

// ---- Screens ----

const screens = [...document.querySelectorAll('#menu > section')];
const overview = $('#briefing');
for (const e of document.querySelectorAll('[data-sign]')) {
  e.innerHTML = svg(e.dataset.sign);
  e.style.color = SIGN_INK[e.dataset.sign] ?? '';
}
$('#home [data-play=miner] .route').innerHTML = routeArt([['cell', 'heap'], 'aboard']);
$('#home [data-play=mimic] .route').innerHTML = routeArt(['hiding', 'grip', 'emptyLift']);
bindGuide();
shelf(setup => {
  audio.start();
  watchStory(setup);
});
let back = 'home';
function show(id) {
  // A menu can take the Tab release while play is stopped.
  hud.closeMap();
  if (overview.open) overview.close();
  $('#menu').hidden = !id;
  for (const s of screens) s.hidden = s.id !== id;
  if (id && id !== 'how' && id !== 'settings') back = id;
  if (id === 'how') guide(game.team, back === 'home');
  if (id === 'home') remembered();
}
/** The home screen's memory of the last few shifts. */
function remembered() {
  const el = (tag, text, cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
  const lines = record.lines().map(({ side, title, text }) => { const p = el('p', ''); p.append(el('b', title, side), ` ${text}`); return p; });
  const list = el('ul', '');
  for (const s of record.last) {
    const li = el('li', ''), b = el('button', mineName(s.seed));
    b.addEventListener('click', () => solo(s.side, s.seed));
    b.setAttribute('aria-label', `Go back to ${mineName(s.seed)} as a ${s.side}`);
    li.append(b, el('span', s.how));
    list.append(li);
  }
  $('#record').hidden = !record.shifts;
  $('#record').replaceChildren(...lines, el('h3', 'Go back to'), list);
}
const notice = (text) => { $('#notice').textContent = text; };

// ---- Matches ----

const seed = () => (query.has('seed') ? Number(query.get('seed')) >>> 0 : (Math.random() * 2 ** 32) >>> 0);

/** `down` is the rest of the ride: when it began, and whether it can be cut short. */
function enter(session, mode, down = null) {
  if (game.mode === 'practice') {
    coach.stop();
    audio.quiet();
    input.keys.clear();
    input.taps = input.mouse = 0;
  }
  game.session?.close();
  Object.assign(game, { session, mode, view: null, paused: false, ended: 0, pull: null, stage: null, down, veil: down ? 1 : 0, watch: null, report: null, seats: new Set() });
  told.close();
  const scenery = session.game.scenery();
  renderer.load(scenery, session.game);
  input.active = mode !== 'menu';
  input.guide(null);
  if (mode === 'menu') { hud.stop(); audio.quiet(); } else hud.start(scenery, session.names);
  aimAsActor(session);
}
function aimAsActor(session) {
  const a = session.now?.actors.find(a => a.slot === session.slot);
  if (!a) return;
  input.yaw = a.yaw;
  input.pitch = a.native ? -0.16 : 0;
}
function attract(as = seed()) { enter(new LocalSession(core, { seed: as, miners: 5, mimics: 3, team: 'spectate', awake }), 'menu'); }
function watchStory(setup) {
  if (setup) {
    enter(new LocalSession(core, { ...setup, team: 'spectate', descent: setup.recording ? 0 : DESCENT_STEPS }), 'menu');
  } else {
    told.playing = false;
    told.seek(told.t);
  }
  show(null);
  const original = setup ?? { data: game.session.game.report(), ...told.film() };
  screening.open(core, game.session, original);
}
function closeStory() {
  screening.close();
  if (game.mode === 'solo') {
    show('over');
    $('#watch-film').focus({ preventScroll: true });
  } else {
    attract();
    show('stories');
    $('#shelf a').focus({ preventScroll: true });
  }
}

function solo(team, as = seed(), recording = false) {
  game.team = team;
  audio.start();
  const descent = recording ? 0 : DESCENT_STEPS;
  const down = settings.ride && team === 'miner' ? { skip: true } : null;
  enter(new LocalSession(core, { seed: as, miners: settings.crew, mimics: settings.hive, team, record: true, awake, recording, descent }), 'solo', down);
  show(null);
  input.lock();
}
function home(text = '') {
  game.net?.close();
  game.net = game.lobby = null;
  input.release();
  attract();
  show('home');
  notice(text);
}

function drills() {
  const lesson = game.session?.lesson;
  const returnToGuide = coach.film?.fromGuide;
  if (game.mode === 'practice') {
    input.active = false;
    input.release();
    attract();
  }
  if (returnToGuide) {
    back = 'home';
    show('how');
    $('#watch-topic').focus();
  } else {
    show('drills');
    if (lesson) $('#drills [data-film-for="' + lesson.id + '"]').focus();
  }
}

function practise(id, watch) {
  startPractice(id ? coach.lessons.find(l => l.id === id) : game.session.lesson, watch);
}

function startPractice(lesson, watch = false) {
  let session, film;
  try {
    session = new Practice(core, lesson);
    if (watch) {
      film = new Film(session, renderer.calm);
      film.fromGuide = !$('#how').hidden;
    }
  } catch (error) {
    session?.close();
    console.error(error);
    home('Could not set up this drill. Try another from Tutorials.');
    return;
  }
  game.team = session.team;
  // The signs trial uses the ordinary solo HUD and pause menu, without a coach.
  const guided = lesson !== signsTrial;
  enter(session, guided ? 'practice' : 'solo');
  if (guided) coach.start(session, film);
  input.active = !watch;
  show(null);
  if (watch) input.release();
  else {
    faceMark(session);
    if (!input.locked) input.lock();
  }
  last = performance.now();
}

function faceMark(session) {
  if (!session.aim) return;
  input.yaw = session.aim.yaw;
  input.pitch = session.aim.pitch;
  input.guide(null);
  session.aim = null;
}

function debrief(session) {
  game.paused = true;
  input.active = false;
  input.release();
  audio.quiet();
  hud.stop();
  coach.debrief(session);
  show('debrief');
}

function pause() {
  if (game.mode === 'menu' || game.ended) return;
  game.paused = true;
  input.active = false;
  const training = game.mode === 'practice';
  for (const b of document.querySelectorAll('#pause :is([data-practise], [data-film-for], [data-drills])')) b.hidden = !training;
  $('#pause-note').textContent = training ? game.session.lesson.title : game.mode === 'net' ? 'The match carries on without you.' : '';
  if (training) {
    input.keys.clear();
    input.mouse = input.taps = 0;
    input.guide(null);
    $('#coach').hidden = true;
  }
  if (training || game.mode === 'solo') audio.quiet();
  show('pause');
}
function resume() {
  game.paused = false;
  input.active = true;
  if (game.mode === 'practice') $('#coach').hidden = false;
  show(null);
  input.lock();
}
input.onLock = (locked) => { if (!locked && input.active && !game.ended) pause(); };

function finish(view) {
  // The outcome and the chronicle travel separately. Write the shift just once, honours included.
  if (game.mode === 'net' && !game.report) {
    if (game.stage) Object.assign(game.stage, { t: game.stage.length, skip: false });
    drawStage(0, { fade: 0.6, title: { main: 'Shift over', note: 'Waiting for the report.' } });
    return;
  }
  const { snap, actors } = view, all = [...actors.values()];
  const story = game.report ?? game.session.game.report();
  const report = story && readReport(story);
  const how = results(snap, all, a => hud.name(a), report);
  const titles = !story ? [] : told.open({ report, scenery: renderer.scenery, actors: all, name: (slot) => hud.name(actors.get(slot)), mine: game.seats });
  written(view, report, titles, how);
  $('.report').classList.toggle('untold', !story);
  $('#watch-film').hidden = !story || !game.session.inputLog || !told.cuts.length;
  nextShift();
  input.active = false;
  input.release();
  hud.stop();
  audio.quiet();
  closeStage();
  show('over');
}

function nextShift() {
  const online = game.mode === 'net';
  $('#swap').hidden = online;
  if (online) {
    $('#same').hidden = true;
    $('#again').innerHTML = svg('host') + 'Lobby';
    return;
  }
  const side = game.team, other = side === 'miner' ? 'mimic' : 'miner';
  const fixed = query.has('seed') && game.session.game.seed === seed();
  const play = (team, mine) => `<span class="start-as ${team}">${svg(team)}${svg(mine)}</span>`;
  const roll = fixed ? 'replay' : 'dice';
  $('#again').innerHTML = play(side, roll) + (fixed ? 'Same mine' : 'New mine');
  $('#same').hidden = fixed;
  $('#same').innerHTML = play(side, 'replay') + 'Same mine';
  $('#swap').innerHTML = play(other, roll) + (other === 'mimic' ? 'Be a mimic' : 'Be a miner');
}

/** Put the shift on record. What a player did is what their first body did, and how it ended is their last's. */
function written({ snap, actors }, report, titles, how) {
  const first = actors.get([...game.seats][0]), me = actors.get(snap.slot), side = first.mimic ? 'mimic' : 'miner', at = game.session.game.seed;
  const hide = report ? hidingPlaces(report).filter((h) => h.slot === first.slot).sort((p, q) => q.time - p.time)[0] : null;
  const news = record.add({ seed: at, side, score: first.mimic ? first.stats[0] : +(!me.mimic && me.escaped), how, hide, titles: titles.filter((h) => game.seats.has(h.slot)).map((h) => h.title) });
  $('#over-record').textContent = [`Shift ${record.shifts}, ${mineName(at)}.`, ...news].join(' ');
}

// ---- Multiplayer ----

function connect(first) {
  notice('Connecting');
  game.net?.close();
  const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/play`);
  socket.binaryType = 'arraybuffer';
  game.net = socket;
  const mine = () => game.net === socket;
  socket.onopen = () => socket.send(JSON.stringify({ ...first, name: settings.name }));
  socket.onclose = () => { if (mine()) { game.net = null; home('Lost the connection to the server.'); } };
  socket.onmessage = ({ data }) => {
    if (!mine()) return;
    if (typeof data !== 'string') {
      if (game.mode !== 'net') return;
      if (isHarm(data)) { game.session.harm.hear(new Uint8Array(data)); return; }
      const flat = new Float32Array(data);
      if (isReport(flat)) game.report = flat; else game.session.receive(flat);
      return;
    }
    const m = JSON.parse(data);
    if (m.t === 'refused') { game.net = null; socket.close(); show('home'); notice(m.why); }
    if (m.t === 'lobby') lobby(m);
    if (m.t === 'names' && game.mode === 'net') hud.names = m.names;
    if (m.t === 'start') {
      // A quick reader can be back in the lobby before the server opens it again.
      lobbyControls(true);
      // Building the mine takes a moment, and the server's lift is already moving.
      const down = m.team === 'miner' && m.wait > 0 ? { until: performance.now() + m.wait * 1000 } : null;
      const session = new NetSession(core, socket, m);
      session.names = m.names;
      game.team = m.team;
      enter(session, 'net', down);
      show(null);
      input.lock();
    }
  };
}
const send = (m) => { if (game.net?.readyState === 1) game.net.send(JSON.stringify(m)); };
function lobby(m) {
  game.lobby = m;
  // A background tab may receive the outcome, report and lobby before drawing a single frame.
  const watching = game.mode === 'net' && game.session.now?.outcome;
  if (game.mode === 'net' && !watching) attract();
  if (!watching && (screens.find((s) => s.id === 'home' && !s.hidden) || $('#menu').hidden || !$('#pause').hidden)) show('lobby');
  notice('');
  $('#lobby-code').textContent = m.code;
  $('#lobby-url').textContent = m.urls.length ? m.urls.join(' or ') : `${location.origin} (this computer only; run “npm run lan” to let others in)`;
  if (document.activeElement !== $('#name')) $('#name').value = m.players.find((p) => p.id === m.you)?.name ?? '';
  for (const team of ['miner', 'mimic']) {
    $(`#${team}s`).replaceChildren(...m.players.filter((p) => p.team === team).map((p) => {
      const li = document.createElement('li');
      li.textContent = p.name + (p.id === m.you ? ' (you)' : '');
      return li;
    }));
  }
  lobbyControls(m.playing, m.host === m.you);
}
function lobbyControls(playing, host) {
  for (const button of document.querySelectorAll('#lobby [data-side]')) button.disabled = playing;
  $('#begin').disabled = !host || playing;
  $('#begin').textContent = playing ? 'Waiting for the next shift' : host ? 'Start' : 'Waiting for the host';
}

// ---- Buttons ----

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !core) return;
  audio.start();
  const { play, open, side } = b.dataset;
  if (b.dataset.guide) guide(b.dataset.guide);
  if (play) solo(play);
  else if (b.id === 'start-trial') startPractice(signsTrial);
  else if ('briefing' in b.dataset) briefing(b.closest('section').id);
  else if (!settings.briefed && (open === 'how' || 'drills' in b.dataset) && b.closest('#home')) {
    const destination = open ?? 'drills';
    briefing(destination, () => {
      settings.briefed = true;
      remember();
      show(destination);
      $(destination === 'drills' ? '#drills [data-film-for]' : '#chapter').focus({ preventScroll: true });
    });
  } else if ('drills' in b.dataset) drills();
  else if ('filmFor' in b.dataset) practise(b.dataset.filmFor, true);
  else if ('practise' in b.dataset) practise(b.dataset.practise, false);
  else if (b.dataset.film) coach.control(b.dataset.film);
  else if (b.id === 'watch-film') watchStory();
  else if (open) show(open === 'home' ? back : open);
  else if (side) send({ t: 'side', team: side });
  else if ('host' in b.dataset) connect({ t: 'host' });
  else if ('leave' in b.dataset || 'quit' in b.dataset) home();
  else if (b.id === 'begin') send({ t: 'begin' });
  else if (b.id === 'resume') resume();
  else if (b.id === 'swap') solo(game.team === 'miner' ? 'mimic' : 'miner');
  else if (b.id === 'same') solo(game.team, game.session.game.seed);
  else if (b.id === 'again') { if (game.mode === 'net') { attract(); show('lobby'); } else solo(game.team); }
});
$('#join').addEventListener('submit', (e) => {
  e.preventDefault();
  audio.start();
  const code = $('#code').value.trim().toUpperCase();
  if (code.length === 4) connect({ t: 'join', code }); else notice('A game code is four letters.');
});
const bind = (id, key, apply = () => {}) => {
  const el = $(id), number = typeof settings[key] === 'number';
  el.value = settings[key];
  el.addEventListener('input', () => { settings[key] = number ? Number(el.value) : el.value; remember(); apply(settings[key]); });
  apply(settings[key]);
};
bind('#sensitivity', 'sensitivity', (v) => { input.sensitivity = v; });
bind('#fov', 'fov', (v) => { if (renderer) renderer.fov = v; });
bind('#volume', 'volume', (v) => audio.setVolume(v));
bind('#music', 'music', (v) => audio.setMusic(v));
bind('#quality', 'quality', (v) => renderer?.setQuality(v));
$('#invert').value = settings.invert ? 'on' : 'off';
input.invert = settings.invert;
$('#invert').addEventListener('input', () => { input.invert = settings.invert = $('#invert').value === 'on'; remember(); });
const still = () => { document.body.classList.toggle('calm', settings.calm); if (renderer) renderer.calm = settings.calm; };
$('#calm').value = settings.calm ? 'on' : 'off';
$('#calm').addEventListener('input', () => { settings.calm = $('#calm').value === 'on'; remember(); still(); });
$('#ride').value = settings.ride ? 'on' : 'off';
$('#ride').addEventListener('input', () => { settings.ride = $('#ride').value === 'on'; remember(); });
const continuous = $('#continuous');
continuous.checked = settings.continuous;
continuous.addEventListener('change', () => {
  settings.continuous = continuous.checked;
  if (coach.film) coach.film.continuous = continuous.checked;
  remember();
});
bind('#crew', 'crew');
bind('#hive', 'hive');
bind('#name', 'name', (v) => send({ t: 'name', name: v }));

input.onKey = (code, down) => {
  if (screening.active) { if (down) screening.key(code); return; }
  if (game.mode === 'menu' || game.paused) return;
  if (input.active && code === 'Tab') hud.mapOn = down;
  // With no lock to release, Escape reaches us as a key instead.
  if (input.active && down && code === 'Escape' && !input.locked) { pause(); return; }
  if (game.mode === 'practice') {
    if (!down) return;
    if (code === 'KeyH') $('#show-tip').click();
    else if (coach.film) {
      if (code === 'Escape') drills();
      if (code === 'ArrowLeft') coach.control('back');
      if (code === 'ArrowRight') coach.control('forward');
      if (code === 'Space' && !(document.activeElement instanceof HTMLButtonElement)) coach.control('play');
    } else if (code === 'Backspace') practise('', false);
    return;
  }
  if (game.stage) { if (down && (code === 'Space' || code === 'Enter')) skip(); return; }
  const me = game.view?.actors.get(game.view.snap.slot);
  if (down && me && !me.alive && !game.ended && (code === 'Digit1' || code === 'Digit2')) {
    game.session.possess(code === 'Digit2');
    if (game.mode === 'solo') aimAsActor(game.session);
  }
};
addEventListener('blur', () => { if (input.active) hud.closeMap(); });
$('#quality').addEventListener('input', () => { settings.chosen = true; remember(); });
addEventListener('resize', () => renderer?.resize());

// ---- The loop ----

/** The menu's camera circles whoever is having the most interesting time. */
function cinema(view, dt) {
  const c = game.camera ??= { t: 0, until: 0, who: -1, angle: 0 };
  c.t += dt;
  const alive = [...view.actors.values()].filter((a) => !a.mimic && a.alive);
  let who = view.actors.get(c.who);
  if (!who?.alive || c.t > c.until) {
    who = alive.find((a) => a.held) ?? alive[Math.floor(Math.random() * alive.length)] ?? view.actors.get(0);
    Object.assign(c, { who: who.slot, until: c.t + 14, angle: who.yaw + 0.5 + Math.random() * 0.9 });
  }
  c.angle += dt * 0.05;
  const [dx, dz] = [Math.sin(c.angle), Math.cos(c.angle)], g = game.session.game;
  const dist = Math.max(0.9, 3.9 * g.reach(who.x, who.z, who.x + dx * 3.9, who.z + dz * 3.9) - 0.3);
  const k = c.free ? ease(4, dt) : 1;
  const want = { x: who.x + dx * dist, y: 1.75, z: who.z + dz * dist };
  const f = c.free && Math.hypot(c.free.x - want.x, c.free.z - want.z) < 6 ? c.free : want;
  // The title sits on the left, so the subject is held right of centre.
  c.free = { x: f.x + (want.x - f.x) * k, y: want.y, z: f.z + (want.z - f.z) * k };
  return { ...c.free, yaw: Math.atan2(c.free.x - who.x, c.free.z - who.z) + 0.3, pitch: -0.12 };
}

function witness(snap, hunter, miner) {
  return renderer.chase.witness(snap, hunter, miner, renderer.calm);
}

/** After a catch: look at what did it, then over the shoulders of whoever is left. */
function mourn(view, dt) {
  const { snap, actors } = view, me = actors.get(snap.slot), g = game.session.game;
  const w = game.watch ??= { t: 0, who: null, free: null, dist: 1 };
  w.t += dt;
  const hunter = actors.get(snap.me.fate?.by), left = [...actors.values()].filter((a) => !a.mimic && a.alive && !a.escaped);
  const mourning = !w.moved && w.t < 5.5;
  if (mourning && !w.shot && hunter && Math.hypot(hunter.x - me.x, hunter.z - me.z) < 2.5) {
    w.shot = witness(snap, hunter, me);
  }
  if (mourning && w.shot) return w.shot(w.t);
  let who = mourning ? (hunter && Math.hypot(hunter.x - me.x, hunter.z - me.z) < 9 ? hunter : me) : actors.get(w.who);
  if (!mourning && !left.includes(who)) {
    // Someone in trouble first, then the nearest.
    who = left.find((a) => a.held) ?? left.sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0] ?? me;
    w.who = who.slot;
  }
  w.name = mourning || who === me ? '' : hud.name(who);
  if (w.shown !== who.slot) { w.shown = who.slot; w.angle = mourning ? w.angle ?? who.yaw + 2.4 : who.yaw; w.free = null; }
  // Round the hunter slowly, and settle in behind a miner.
  w.angle = mourning ? w.angle + dt * 0.22 : w.angle + wrap(who.yaw - w.angle) * ease(2.2, dt);
  const [dx, dz] = [Math.sin(w.angle), Math.cos(w.angle)], want = mourning ? 2.9 : 2.7;
  const room = Math.max(0.7, want * g.reach(who.x, who.z, who.x + dx * want, who.z + dz * want) - 0.25);
  w.dist = Math.min(room, w.dist + dt * 2);
  const y = mourning ? 1.55 : 2.05, at = { x: who.x + dx * w.dist, y, z: who.z + dz * w.dist };
  const k = w.free ? ease(9, dt) : 1, f = w.free ?? at;
  w.free = { x: f.x + (at.x - f.x) * k, y: f.y + (y - f.y) * k, z: f.z + (at.z - f.z) * k };
  return { ...w.free, yaw: Math.atan2(w.free.x - who.x, w.free.z - who.z), pitch: mourning ? -0.2 : -0.24, fov: 68 };
}
/** The next one along, for a click. */
function watchNext(step) {
  const w = game.watch, view = game.view;
  if (!w || !view || game.stage) return;
  const left = [...view.actors.values()].filter((a) => !a.mimic && a.alive && !a.escaped).sort((a, b) => a.slot - b.slot);
  if (!left.length) return;
  const at = left.findIndex((a) => a.slot === w.who);
  Object.assign(w, { moved: true, who: left[(at + step + left.length) % left.length].slot });
}
$('#view').addEventListener('mousedown', (e) => { if (e.button === 0 || e.button === 2) watchNext(e.button ? -1 : 1); });

let last = 0;
const pace = new Pace(settings.quality);
/** Step the graphics down on a machine that cannot keep up, unless the player chose them. */
function watchPace(ms) {
  const level = settings.chosen || document.hidden ? undefined : pace.frame(ms);
  if (!level) return;
  settings.quality = $('#quality').value = level;
  renderer.setQuality(level);
  remember();
}
function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = now - last;
  last = now;
  // Spare the GPU the attract match behind a full-screen picture book.
  if (overview.open && game.mode === 'menu') return;
  watchPace(elapsed);
  tick(clamp(elapsed / 1000, 0, 0.1));
  score();
}

// A bite pulls the miner round once. Turn the actual view so the lamp, spray and
// sound agree, and the camera stays where you aimed when the grip lets go.
function faceBite(dt, { snap, actors }) {
  const me = actors.get(snap.slot);
  const hunter = snap.me.held && actors.get(snap.me.heldBy);
  if (!me?.human || !hunter || !me.alive) {
    game.pull = null;
    return;
  }
  const turn = game.pull?.by !== hunter.slot;
  if (turn || game.pull.held !== snap.me.held) {
    const dx = me.x - hunter.x, dz = me.z - hunter.z;
    const yaw = turn ? wrap(Math.atan2(dx, dz) - input.yaw) : 0;
    const aim = renderer.bitePitch(hunter, me, snap.me.held);
    const pitch = aim - (turn ? input.pitch : game.pull.aim);
    game.pull = { by: hunter.slot, held: snap.me.held, yaw, pitch, aim, t: 0 };
  }
  const pull = game.pull;
  // A long pull can take the miner over a cart and then to their knees.
  // Compensate only for the change in elevation so mouse input survives.
  if (pull.held === HELD.grappled) {
    const aim = renderer.bitePitch(hunter, me, pull.held);
    const shift = (aim - pull.aim) * ease(8, dt);
    input.pitch = clamp(input.pitch + shift, -1.45, 1.45);
    pull.aim += shift;
  }
  if (pull.t >= 1) return;
  const t = renderer.calm ? 1 : Math.min(1, pull.t + dt / 0.18);
  const smooth = (x) => x * x * (3 - 2 * x);
  const step = smooth(t) - smooth(pull.t);
  input.yaw += pull.yaw * step;
  input.pitch = clamp(input.pitch + pull.pitch * step, -1.45, 1.45);
  pull.t = t;
}

/** A grip leaves you only so far to look round, and in a pull that is what swings it. */
const lock = new Lock();
function holdView(dt, { snap, actors }) {
  const me = actors.get(snap.slot);
  // The bite turns you to face it first.
  if (!me?.human || !me.alive || snap.outcome || game.pull?.t < 1) return lock.hold(dt, input, null);
  const hunter = snap.me.held && actors.get(snap.me.heldBy);
  if (snap.me.contest && !snap.me.held) input.yaw -= input.sideways * SWING * dt;
  lock.hold(dt, input, grip(snap, me, hunter, hunter && renderer.bitePitch(hunter, me, snap.me.held)), renderer.calm);
}
/** How fast A and D swing a pull, for want of a mouse. */
const SWING = 1.5;

// Private trails live for one crossing. Keep them outside the actor list used for labels and aim.
function falseEchoes(dt, view) {
  const { snap, events } = view;
  if (snap.outcome || snap.me.set < 1 || snap.me.ringing <= 0 || game.shot || game.mode === 'menu') return;
  const last = game.view;
  const trails = last?.snap.slot === snap.slot ? last.echoes : null;
  const echoes = trails?.filter((e) => e.age < 1.35) ?? [];
  for (const e of events) {
    if (e.what !== 'mirage') continue;
    const vx = e.a - e.x, vz = e.b - e.z;
    echoes.push({ from: e, vx, vz, yaw: Math.atan2(-vx, -vz), age: -0.14 - (e.seq % 3) * 0.11, steps: 0 });
  }
  for (const echo of echoes) {
    echo.age += dt;
    const t = clamp(echo.age, 0, 1);
    echo.x = echo.from.x + echo.vx * t;
    echo.z = echo.from.z + echo.vz * t;
    if (echo.steps < 2 && echo.age >= echo.steps * 0.55) {
      events.push({ what: 'falseStep', x: echo.x, z: echo.z, a: -1, b: echo.steps++ });
    }
  }
  view.echoes = echoes;
}

/** Which music fits what is on screen. Inside a shift there is none until the lift is called. */
function score() {
  const s = audio.score;
  if (!s) return;
  const snap = game.view?.snap, hive = snap && game.view.actors.get(snap.slot)?.mimic;
  let scene = null, fade = 1.6;
  if (game.mode === 'menu') scene = 'menu';
  else if (game.stage?.opening) scene = 'ride';
  else if (hive && snap.landingIn && (game.mode === 'net' || settings.ride)) scene = 'rideHive';
  else if (snap?.outcome) {
    scene = !$('#over').hidden ? reportScene(snap, hive) : game.stage ? endingScene(snap.outcome) : null;
    // What was in the lift with them does not wait for the end of the bar.
    if (game.stage?.twist && game.stage.t > 3.1 && scene === 'escaped') [scene, fade] = [null, 0.12];
  } else if (snap && (snap.lift === LIFT_STATE.called || snap.lift === LIFT_STATE.open)) {
    scene = 'siege';
    s.tension = snap.lift === LIFT_STATE.open ? 1 : clamp(1 - snap.liftT / snap.eta, 0, 1) * 0.6;
  }
  if (screening.active || game.mode === 'practice' || game.paused && game.mode === 'solo') scene = null;
  s.play(scene, fade);
  s.update();
}

// ---- The parts nobody plays ----

const reach = (...line) => game.session.game.reach(...line);
/** A miner sees the ride down while the hive gets ready. An ending holds the match at its last moment. */
function stageFor(live) {
  if (game.mode === 'menu') return null;
  if (game.down) {
    const { until, skip } = game.down;
    const stage = new RideDown(live, reach, { mine: mineName(game.session.game.seed), shift: record.shifts + 1 });
    if (until) stage.t = clamp(RIDE - (until - performance.now()) / 1000, 0, RIDE);
    Object.assign(stage, { opening: true, skip });
    game.down = null;
    Object.assign(input, { yaw: stage.facing, pitch: -0.05 });
    return stage;
  }
  if (live.snap.outcome && settings.ride && !game.ended) return Object.assign(ending(live, reach, witness), { skip: true });
  return null;
}
function skip() {
  const { stage } = game;
  if (!stage.skip || game.paused || stage.t < 0.4) return;
  if (stage.opening) { closeStage(1); aimAsActor(game.session); } else finish(game.view);
}
function closeStage(fade = 0) {
  game.stage = null;
  game.veil = fade;
  input.taps = input.mouse = 0;
  // The report stops the world clock. Clear the curtain before a replay can take over.
  drawStage(0);
}
function drawStage(dt, stage) {
  game.veil = Math.max(0, game.veil - dt * 2.5);
  document.body.classList.toggle('staged', !!stage);
  $('#veil').style.opacity = Math.max(stage?.fade ?? 0, game.veil);
  const title = stage?.title;
  $('#stage-title').classList.toggle('on', !!title);
  if (title) { $('#stage-title b').textContent = title.main; $('#stage-title span').textContent = title.note; }
  $('#stage-skip').hidden = !game.stage?.skip;
}

function tick(dt) {
  if (screening.active) return screening.draw(dt, renderer);
  const { session } = game;
  const training = game.mode === 'practice';
  if (!session || (game.paused && (game.mode === 'solo' || training))) return;
  // The report covers everything, and nothing moves behind it.
  if (game.ended && !$('#over').hidden) return;
  // frame samples and sends input. Aim before the first packet for this body.
  if (game.mode === 'net' && session.slot !== game.view?.snap.slot) aimAsActor(session);
  const frame = coach.film?.frame(dt);
  if (frame) hud.mapOn = !!frame.cue.map;
  const live = frame?.view ?? session.frame(game.down || game.stage?.opening ? 0 : dt, input);
  if (!live) return;
  if (!training) game.stage ??= stageFor(live);
  else if (!frame) faceMark(session);
  if (frame?.history) hud.seek(live, frame.history);
  if (frame?.quiet) audio.quiet();
  if (frame && !coach.film.playing && game.view?.snap === live.snap) dt = 0;
  let view = live;
  if (game.stage) {
    view = game.stage.dress(dt, live);
    // The stage has a lift of its own.
    view.events.push(...live.events.filter((e) => e.what !== 'liftGone'));
    const { turn } = view.stage;
    input.yaw += typeof turn === 'number' ? turn : wrap(turn.to - input.yaw) * turn.part;
  }
  drawStage(dt, view.stage);
  falseEchoes(dt, view);
  if (!game.stage && !frame) {
    if (game.team === 'mimic') arrivalCues(view, game.view?.snap);
    recoveryCues(view, game.view?.snap);
  }
  game.view = view;
  game.seats.add(view.snap.slot);
  game.time += dt;
  faceBite(dt, view);
  if (!frame) holdView(dt, view);
  const look = frame?.look ?? { yaw: input.yaw, pitch: input.pitch };
  if (game.shot) look.free = game.shot;
  else if (view.stage?.free) look.free = view.stage.free;
  else if (game.mode === 'menu') look.free = cinema(view, dt);
  // With the lift scenes off, they go on watching until the results.
  else if (!view.actors.get(view.snap.slot)?.alive && !game.stage) look.free = mourn(view, dt);
  else game.watch = null;
  renderer.draw(dt, view, look, frame?.history);
  if (game.mode === 'menu') { if (view.snap.outcome) attract(); return; }
  if (!frame) input.guide(view.snap.me.work);
  if (!game.stage) {
    // After a wait in the lobby, a guest may need a fresh click in this tab.
    const needsMouse = input.active && !input.locked;
    hud.update(dt, view, renderer, game.watch, needsMouse);
  }
  if (!frame || coach.film.playing) audio.update(dt, view, look, session.game);
  const hive = view.actors.get(view.snap.slot)?.mimic;
  for (const e of view.events) audio.play(e, view.snap.slot, hive);
  if (session.lesson === signsTrial) {
    if (session.readyForDebrief) home(session.passed ? 'The pipe is holding again.' : 'The shift ended.');
    return;
  }
  if (training) {
    coach.update(session, frame, hud.mapOn ? null : view, renderer);
    if (!frame && session.readyForDebrief) debrief(session);
    return;
  }
  if (game.stage?.opening) {
    if (game.mode === 'net' ? !live.snap.landingIn : game.stage.done) closeStage();
    return;
  }
  if (view.snap.outcome) {
    // Let the last moment play out before the results.
    game.ended += dt;
    if ((game.stage ? game.stage.done : game.ended > 3.2) && $('#over').hidden) finish(live);
  }
}

try {
  const [engine, surfaces] = await Promise.all([
    fetch('mimic.wasm').then(response => response.arrayBuffer()).then(loadCore),
    loadSurfaces(),
    loadModels(),
  ]);
  core = engine;
  renderer = new Renderer($('#view'), settings.quality, surfaces);
  renderer.fov = settings.fov;
  still();
  const story = storyFrom(query);
  if (story) watchStory(story);
  else {
    attract();
    show(query.get('trial') === signsTrial.id ? 'field-test' : 'home');
    if (query.has('film')) notice('That film is missing from Shift stories.');
    else if (query.has('story')) notice('Choose a valid seed, 1–8 miners and 1–4 mimics.');
  }
  requestAnimationFrame(frame);
  $('#boot').classList.add('done');
} catch (error) {
  console.error(error);
  $('#boot').textContent = /WebGL/i.test(error.message) ? 'This game needs WebGL 2. Turn on hardware acceleration in your browser’s settings.' : `The game could not start. ${error.message}`;
}

// Handles for tools/shots.mjs and the browser test.
if (query.has('debug')) Object.assign(globalThis, { mh: { game, input, hud, audio, settings, solo, show, attract, coach, screening, get renderer() { return renderer; }, tick, skip } });
