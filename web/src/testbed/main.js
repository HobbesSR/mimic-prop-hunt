// The test bed: one thing to look at, a question about it, and a few dials. docs/31.1.3-test-bed.md
import { applyPalette } from '../palette.js';
import * as THREE from 'three';
import { Audio } from '../audio.js';
import { JOB, KINDS, TOOL, loadCore } from '../core.js';
import { Dashboard } from '../dashboard.js';
import { loadModels } from '../gfx/models.js';
import { QUALITY } from '../gfx/quality.js';
import { Renderer } from '../gfx/renderer.js';
import { loadSurfaces, shared } from '../gfx/shaders.js';
import { Input } from '../input.js';
import { Mechanism } from '../mechanism.js';
import { clamp } from '../session.js';
import { Hands } from './hands.js';
import { DIALS, PLACES, SCENES } from './scenes.js';
import { EYE_PITCH, Eye, ORBIT_LIMITS, Stage } from './stage.js';

applyPalette();

const $ = (s) => document.querySelector(s);
const VIEWS = { eyes: 'Their own eyes', round: 'Round a point' };
const LEVELS = Object.keys(QUALITY);
const STEP = 0.01;
const dash = new Dashboard($('#top')), audio = new Audio();
/** The game's own hands, close-up and prompt, for a scene that is played. */
const input = new Input($('#view')), mechanism = new Mechanism($('#work canvas'));

const bench = { scene: SCENES[0], region: 0, values: {}, level: 'medium', stage: null, renderer: null, shared, eye: null, held: null, foot: null, trial: null };
let core;

// ---- Scenes ----

const button = (text, pressed, click) => {
  const b = document.createElement('button');
  b.textContent = text;
  if (pressed !== null) b.setAttribute('aria-pressed', pressed);
  b.addEventListener('click', click);
  return b;
};

/** Start a scene, or go on from what a link says of it. */
function start(scene, { region = scene.region ?? 0, seed = bench.stage?.seed ?? 7, values = {}, view, yaw, pitch, orbit, things } = {}) {
  if (bench.stage?.seed !== seed) {
    const old = bench.stage;
    bench.stage = new Stage(core, seed);
    bench.renderer.load(bench.stage.scenery, bench.stage.game);
    old?.free();
  }
  const { stage } = bench;
  halt();
  stage.clear();
  Object.assign(bench, { scene, region, held: null, values: { ...scene.dials, ...values } });
  // Dials a scene leaves out go back to how the game has them.
  for (const [key, dial] of Object.entries(DIALS)) if (dial.game !== undefined && !(key in scene.dials)) dial.turn(dial.game, bench);
  // The lamps come first, because a scene may look for light.
  for (const key of ['lamps', 'emergency']) if (key in bench.values) DIALS[key].turn(bench.values[key], bench);
  stage.pose();
  const set = scene.set(stage, region, bench.values);
  stage.things = set.things;
  bench.trial = scene.trial ? new scene.trial(core, stage, set.things) : null;
  things?.forEach((t, i) => { if (stage.things[i]) [stage.things[i].x, stage.things[i].z, stage.things[i].yaw] = t; });
  stage.pose();
  bench.eye = new Eye(stage, { ...set, view: view ?? scene.view, yaw: yaw ?? stage.me.yaw, pitch: pitch ?? set.pitch, orbit: orbit ?? set.orbit });
  // Whatever was ringing belonged to the last scene, and the eyes start as they mean to go on.
  bench.renderer.pings.length = 0;
  bench.renderer.lastSlot = null;
  listen();
  panel();
}
/** Only a scene about sound makes any. A browser holds it back until something has been pressed. */
function listen() {
  if (bench.scene.sound && !document.hidden) audio.start();
  else audio.ctx?.suspend();
}
for (const when of ['pointerdown', 'keydown', 'visibilitychange']) document.addEventListener(when, listen);

// ---- A scene that is played ----

let wanted = false;
/** Start a round. The page needs hold of the mouse first, because turning is what is being judged. */
function play() {
  if (bench.trial.round) return;
  if (!input.locked) { wanted = true; input.lock(); return; }
  wanted = false;
  // A slider that still had the focus would swallow the keys.
  document.activeElement?.blur();
  hands.rest();
  bench.trial.begin();
  const { yaw, pitch } = bench.trial.cast[0];
  Object.assign(input, { yaw, pitch, active: true, taps: 0 });
  input.guide(null);
  cut();
}
/** Give the page back, and leave any round unfinished. */
function halt() {
  wanted = input.active = false;
  input.guide(null);
  input.release();
  bench.trial?.stop();
  hands.rest();
  cut();
}
/** The eyes jump between a round and the picture before it, and neither should ring with the other's sounds. */
function cut() { bench.renderer.lastSlot = null; bench.renderer.pings.length = 0; mechanism.key = null; }
input.onLock = (locked) => {
  if (!bench.trial) return;
  if (locked && wanted) play();
  else if (!locked && bench.trial.round) halt();
};

/** One frame of a round, just as the game draws one. */
function playOn(dt) {
  const { trial, stage, renderer } = bench, view = bench.view = trial.frame(dt, input), look = { yaw: input.yaw, pitch: input.pitch };
  const { snap } = view, { me } = snap, body = view.actors.get(snap.slot);
  renderer.draw(dt, view, look);
  input.guide(me.work);
  $('#hud').hidden = false;
  $('#hud').className = me.work ? 'miner working' : 'miner';
  if (me.work?.job === JOB.search) mechanism.draw(view.work, KINDS[stage.scenery.props[me.work.id].kind].says, me.charges > 0 && body.tool !== TOOL.spray && !me.laden, me.kit);
  dash.draw(snap, stage.scenery, false);
  if (audio.ctx) {
    audio.update(dt, view, look, trial.round.game);
    for (const e of view.events) audio.play(e, snap.slot, false);
  }
  if (!trial.settle()) return;
  input.active = false;
  input.guide(null);
  cut();
  if (trial.done) input.release();
}
/** What stands on the picture between rounds. */
function card() {
  const { trial } = bench, shown = trial && !trial.round;
  $('#card').hidden = !shown;
  if (!shown) return;
  const { title, text } = trial.card;
  if ($('#card h2').textContent !== title) $('#card h2').textContent = title;
  if ($('#card p').textContent !== text) $('#card p').textContent = text;
  // Nobody can point at a button while the page has the mouse.
  $('#notes').hidden = input.locked || !trial.results.length;
}
$('#notes').addEventListener('click', async () => {
  const text = `${link()}\n\n${bench.trial.notes(audio.ctx)}`;
  try { await navigator.clipboard.writeText(text); say('Copied. Paste it with what you heard, and what you listened on.'); } catch { say(text); }
});

// ---- The panel ----

const pick = (box, list, now, choose) => $(box).replaceChildren(...list.map(([id, text]) => button(text, id === now, () => choose(id))));
const say = (text) => { $('#said').textContent = text; if (text) $('#said').scrollIntoView({ block: 'nearest' }); };

function panel() {
  const { scene, eye, stage, values } = bench;
  pick('#scenes', SCENES.map((s) => [s, s.title]), scene, (s) => start(s));
  $('#title').textContent = scene.title;
  $('#ask').textContent = scene.ask;
  pick('#views', Object.entries(VIEWS), eye.view, (view) => {
    if (view !== eye.view) Object.assign(eye.orbit, { x: stage.me.x, z: stage.me.z }, view === 'round' && scene.view === 'eyes' ? { yaw: eye.yaw, pitch: -0.35, dist: 5 } : {});
    eye.view = view;
    panel();
  });
  // A scene that is played says for itself what the hands do.
  $('#help').hidden = !!scene.trial;
  $('#moves').textContent = eye.view === 'eyes' ? 'walk' : 'slide the floor';
  $('#lift').hidden = eye.view === 'eyes';
  $('#where').hidden = scene.region === undefined;
  pick('#places', PLACES.map((p) => [p.region, p.name]), bench.region, (region) => start(scene, { region, values, view: eye.view }));
  pick('#levels', LEVELS.map((l) => [l, l[0].toUpperCase() + l.slice(1)]), bench.level, (level) => { bench.level = level; bench.renderer.setQuality(level); panel(); });
  const keys = Object.keys(scene.dials), slides = (key) => DIALS[key].max !== undefined;
  $('#switches').replaceChildren(...keys.filter((key) => !slides(key)).map((key) => {
    const b = button(DIALS[key].label, values[key], () => { values[key] = !values[key]; readings(); });
    b.dataset.switch = key;
    return b;
  }));
  $('#dials').replaceChildren(...keys.filter(slides).map((key) => {
    const dial = DIALS[key];
    const label = document.createElement('label'), out = document.createElement('output'), input = document.createElement('input');
    Object.assign(input, { type: 'range', min: dial.min ?? 0, max: dial.max, step: dial.step ?? STEP });
    input.dataset.dial = key;
    // The game's own setting is easy to find again.
    input.addEventListener('input', () => { values[key] = Math.abs(input.value - dial.game) < 0.04 ? dial.game : +input.value; });
    label.append(dial.label, out, input);
    return label;
  }));
  say('');
}
/** Sliders and switches follow their values, which a scene may set for itself. */
function readings() {
  for (const b of document.querySelectorAll('[data-switch]')) b.setAttribute('aria-pressed', bench.values[b.dataset.switch]);
  for (const input of document.querySelectorAll('[data-dial]')) {
    const dial = DIALS[input.dataset.dial], v = bench.values[input.dataset.dial];
    if (v === null) continue;
    input.value = v;
    input.previousElementSibling.textContent = dial.show?.(v, bench) ?? (v === dial.game ? 'as in the game' : v.toFixed(2));
  }
}

/** Everything on screen, as a link that brings it back. */
function link() {
  const { scene, region, values, level, stage, eye } = bench, n = (x) => Math.round(x * 1000) / 1000;
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, n(v)]));
  const state = {
    scene: scene.id, seed: stage.seed, region, level, values, view: eye.view, yaw: n(eye.yaw), pitch: n(eye.pitch), orbit: round(eye.orbit),
    things: stage.things.map((t) => [n(t.x), n(t.z), n(t.yaw)]),
  };
  return `${location.href.split('#')[0]}#${encodeURIComponent(JSON.stringify(state))}`;
}

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const within = (v, low, high) => Number.isFinite(v) && v >= low && v <= high;
// Yaw may go round many times but must fit in the core's floats.
const validYaw = (v) => typeof v === 'number' && Number.isFinite(Math.fround(v));

function validDial(scene, key, value) {
  if (!Object.hasOwn(scene.dials, key)) return false;
  if (value === null) return scene.dials[key] === null; // Sonar waits for the first pulse.
  const dial = DIALS[key];
  if (dial.max === undefined) return typeof value === 'boolean';
  return within(value, dial.min ?? 0, dial.max) && (dial.step !== 1 || Number.isInteger(value));
}

function validOrbit(orbit) {
  return isRecord(orbit) && Object.entries(orbit).every(([key, value]) => {
    if (key === 'yaw') return validYaw(value);
    return Object.hasOwn(ORBIT_LIMITS, key) && within(value, ...ORBIT_LIMITS[key]);
  });
}

/** Older links can omit fields. Check what is present before start clears the stage. */
function validLink(scene, { seed, region, level, view, yaw, pitch, values = {}, orbit = {}, things = [] }) {
  if (seed !== undefined && (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)) return false;
  if (region !== undefined) {
    const allowed = scene.region === undefined ? region === 0 : PLACES.some((p) => p.region === region);
    if (!allowed) return false;
  }
  if (level !== undefined && !LEVELS.includes(level)) return false;
  if (view !== undefined && (typeof view !== 'string' || !Object.hasOwn(VIEWS, view))) return false;
  if (yaw !== undefined && !validYaw(yaw)) return false;
  if (pitch !== undefined && !within(pitch, ...EYE_PITCH)) return false;
  if (!validOrbit(orbit)) return false;
  if (!isRecord(values) || !Object.entries(values).every(([key, value]) => validDial(scene, key, value))) return false;
  return Array.isArray(things) && things.every((t) => Array.isArray(t) && t.length === 3
    && within(t[0], ...ORBIT_LIMITS.x) && within(t[1], ...ORBIT_LIMITS.z) && validYaw(t[2]));
}

function follow() {
  let state;
  try { state = JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch { return false; }
  const scene = SCENES.find((s) => s.id === state?.scene);
  if (!scene || !validLink(scene, state)) return false;
  if (state.level !== undefined) bench.renderer.setQuality(bench.level = state.level);
  start(scene, state);
  return true;
}

/** How long this view takes to draw, waiting for the graphics card each time. */
function time() {
  const { renderer } = bench, gl = renderer.gl.getContext(), pixel = new Uint8Array(4), times = [];
  for (let i = 0; i < 70; i++) {
    const from = performance.now();
    draw(1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (i >= 10) times.push(performance.now() - from);
  }
  times.sort((a, b) => a - b);
  const card = gl.getExtension('WEBGL_debug_renderer_info'), name = card ? gl.getParameter(card.UNMASKED_RENDERER_WEBGL).replace(/^ANGLE \((.*)\)$/, '$1') : 'an unnamed graphics card';
  say(`At most ${times[30].toFixed(1)} ms for a typical frame and ${times[57].toFixed(1)} for a slow one, at ${gl.drawingBufferWidth} by ${gl.drawingBufferHeight} on ${name}. Sixty a second needs under 16.7.`);
}

// ---- Hands ----

/** The thing under the pointer, unless a wall is in the way or it is whoever we are looking out of. */
function under(x, y) {
  const { stage, renderer, eye } = bench, cam = renderer.camera.position;
  let best = null;
  for (const t of stage.things) {
    if (t === stage.me && eye.view === 'eyes') continue;
    const foot = renderer.project(t.x, 0, t.z), top = renderer.project(t.x, stage.tall(t), t.z);
    if (!foot || !top) continue;
    const [dx, dy] = [top.x - foot.x, top.y - foot.y], long = Math.hypot(dx, dy) || 1;
    const part = clamp(((x - foot.x) * dx + (y - foot.y) * dy) / long ** 2, 0, 1);
    const off = Math.hypot(x - foot.x - dx * part, y - foot.y - dy * part), far = Math.hypot(t.x - cam.x, t.z - cam.z);
    if (off > Math.max(18, 0.45 * long / stage.tall(t)) || (best && best.far < far) || stage.game.reach(cam.x, cam.z, t.x, t.z) < 0.97) continue;
    best = { t, far, foot };
  }
  return best;
}
/** The floor under the pointer, no further than the first wall. */
function floor(x, y) {
  const { renderer, stage } = bench, { camera } = renderer, from = camera.position;
  const { clientWidth, clientHeight } = $('#view');
  const way = new THREE.Vector3(x / clientWidth * 2 - 1, 1 - y / clientHeight * 2, 0.5).unproject(camera).sub(from);
  const flat = Math.hypot(way.x, way.z) || 1e-6, far = Math.min(way.y < 0 ? from.y * flat / -way.y : Infinity, 24);
  const to = { x: from.x + way.x / flat * far, z: from.z + way.z / flat * far }, open = stage.game.reach(from.x, from.z, to.x, to.z);
  return { x: from.x + (to.x - from.x) * open, z: from.z + (to.z - from.z) * open };
}
/** Where on the thing it was taken hold of, so that it does not jump to the pointer. */
const hold = (t, x, y) => { const foot = bench.renderer.project(t.x, 0, t.z); bench.foot = foot ? { x: foot.x - x, y: foot.y - y } : { x: 0, y: 0 }; };

const act = {
  away: () => !!bench.trial && input.locked,
  go: () => play(),
  turn: (dx, dy) => bench.eye.turn(dx, dy),
  move: (dx, dy) => bench.eye.move(dx, dy),
  zoom: (amount) => bench.eye.zoom(amount),
  hover(x, y) {
    const over = document.elementFromPoint(x, y) === $('#view') ? under(x, y)?.t : null;
    $('#view').classList.toggle('thing', !!over);
    $('#tag').hidden = !over;
    if (over) { $('#tag').textContent = over.name; $('#tag').style.left = `${x}px`; $('#tag').style.top = `${y}px`; }
  },
  grab(x, y) {
    if (bench.trial) { play(); return false; }
    const { t } = under(x, y) ?? {};
    $('#tag').hidden = true;
    $('#view').classList.add('held');
    if (!t) return false;
    bench.held = t;
    hold(t, x, y);
    return true;
  },
  drag(x, y) { const at = floor(x + bench.foot.x, y + bench.foot.y); bench.stage.place(bench.held, at.x, at.z); },
  twist(dx) { bench.held.yaw += dx * 0.012; hold(bench.held, hands.x, hands.y); },
  drop() { bench.held = null; },
  key(code) {
    if (code === 'KeyH') hide();
    if (code === 'KeyR') $('#reset').click();
  },
};
const hands = new Hands($('#view'), act);

const hide = () => { document.body.classList.toggle('bare'); bench.renderer.resize(); };
$('#hide').addEventListener('click', hide);
$('#reset').addEventListener('click', () => start(bench.scene, { region: bench.region }));
$('#mine').addEventListener('click', () => start(bench.scene, { region: bench.region, values: bench.values, seed: (Math.random() * 2 ** 32) >>> 0 }));
$('#copy').addEventListener('click', async () => {
  history.replaceState(null, '', link());
  try { await navigator.clipboard.writeText(location.href); say('Copied. Paste it wherever you say what you think.'); } catch { say('The address of this page is now the link.'); }
});
$('#time').addEventListener('click', time);

// ---- Frames ----

function draw(dt) {
  const { stage, renderer, scene, eye, values, trial } = bench;
  trial?.deal(values);
  card();
  if (trial?.round) { playOn(dt); return; }
  if (hands.edge) eye.turn(hands.edge * 420 * dt, 0);
  // Whoever stands at the lock stays there between rounds.
  if (!trial) eye.stroll(hands.walk, dt);
  if (!hands.held) $('#view').classList.remove('held');
  for (const key of Object.keys(scene.dials)) if (values[key] !== null) DIALS[key].turn?.(values[key], bench);
  // The mine can run slowly while the camera does not. It never quite stops, or walkers would freeze upright.
  const film = dt * Math.max(0.03, values.film ?? 1);
  scene.play?.(bench, film);
  const look = eye.look(dt, { torch: !!values.torch });
  stage.pose(film);
  bench.view = stage.view(film, { told: values.told ?? true });
  scene.tell?.(bench.view.snap, values);
  renderer.draw(film, bench.view, look);
  $('#hud').hidden = !scene.dash;
  $('#hud').className = 'miner';
  if (scene.dash) dash.draw(scene.dash(values, bench.view.snap), stage.scenery, values.hive ?? stage.me.what === 'mimic');
  if (!scene.sound || !audio.ctx) return;
  audio.update(film, bench.view, look, stage.game);
  for (const e of bench.view.events) audio.play(e, stage.me.slot, stage.me.what === 'mimic');
}

let last = 0, frames = [];
function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last;
  last = now;
  draw(clamp(ms / 1000, 0, 0.1));
  readings();
  frames.push(ms);
  if (frames.reduce((a, b) => a + b, 0) < 500) return;
  const { stage, view } = bench, me = view.actors.get(stage.me.slot), pace = `${Math.round(1000 * frames.length / frames.reduce((a, b) => a + b, 0))} frames a second`;
  $('#facts').textContent = me.mimic ? `Light here, by the rules: ${Math.round(100 * stage.game.glare(me.x, me.z))}%\nFelt: ${Math.round(100 * me.exposure)}%${me.seared ? ', seared' : ''}\n${pace}` : pace;
  frames = [];
}

try {
  const [engine, surfaces] = await Promise.all([fetch('mimic.wasm').then((r) => r.arrayBuffer()).then(loadCore), loadSurfaces(), loadModels()]);
  core = engine;
  bench.renderer = new Renderer($('#view'), bench.level, surfaces);
  addEventListener('resize', () => bench.renderer.resize());
  if (!follow()) start(SCENES[0]);
  addEventListener('hashchange', follow);
  requestAnimationFrame(frame);
  $('#boot').remove();
} catch (error) {
  console.error(error);
  $('#boot').textContent = /WebGL/i.test(error.message) ? 'The test bed needs WebGL 2. Turn on hardware acceleration in your browser’s settings.' : `The test bed could not start. ${error.message}`;
}

// A handle for the browser test and for scripts.
if (new URLSearchParams(location.search).has('debug')) Object.assign(globalThis, { tb: { bench, audio, hands, input, start, draw, link, SCENES } });
