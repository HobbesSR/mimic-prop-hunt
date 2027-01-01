// Opt-in entry point for node tools/build.mjs --serve --measure. Run the game first, on its own frame clock.
import './main.js';
import { GRIP, KINDS, changingShape, propAt } from './core.js';
import { sectorAt } from './regions.js';
import { MISSED } from './pace.js';

const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
const duration = (ms) => ms == null ? 'unseen' : `${Math.round(ms)} ms`;

function row(name, frames) {
  if (!frames.length) return `${name} | 0 | — | — | — | — | —`;
  const times = frames.map(f => f.ms).sort((a, b) => a - b);
  const percentile = p => times[Math.floor(times.length * p)].toFixed(1);
  const late = times.filter(t => t > MISSED).length;
  return `${name} | ${times.length} | ${percentile(.5)} | ${percentile(.95)} | ${percentile(.99)} | ${times.at(-1).toFixed(1)} | ${(100 * late / times.length).toFixed(1)}%`;
}

function measure({ game, settings, renderer }) {
  const menu = performance.now();
  const power = new URLSearchParams(location.search).get('power');
  const supply = ['mains', 'battery'].includes(power) ? power : 'unspecified';
  const canvas = renderer.gl.domElement;
  const frames = [], changes = [];
  const first = { 'Folded into a prop': null, 'Unfold reported': null, 'Opened a case': null, 'Spray cloud': null };
  let menuDraw, click, match, picture, control, previous, graphics, through;
  document.title = 'F8 to save timings · ' + document.title;
  document.addEventListener('click', event => {
    if (!match && event.target.closest('button[data-play]')) click = event.timeStamp;
  }, true);
  document.addEventListener('visibilitychange', () => { previous = null; });

  function observe(stamp) {
    const { session, view } = game;
    const solo = game.mode === 'solo';
    if (match && (!solo || session !== match || game.ended)) return;
    requestAnimationFrame(observe);
    const level = settings.quality;
    const { width, height } = canvas;
    if (!graphics || level !== graphics.level || settings.chosen !== graphics.chosen || width !== graphics.width || height !== graphics.height) {
      graphics = { level, chosen: settings.chosen, width, height };
      const mode = settings.chosen ? 'manual' : 'auto';
      changes.push(`${seconds(performance.now())} · ${game.mode} · ${mode} ${level}, ${innerWidth}×${innerHeight} window, ${width}×${height} drawn`);
    }
    if (game.mode === 'menu' && view) menuDraw ??= performance.now();
    if (!solo || !view) return;
    if (!match) {
      match = session;
      if (click != null) picture = performance.now() - click;
    }
    const { snap, actors, events } = view;
    const me = actors.get(snap.slot);
    if (document.hidden || game.paused || view.stage || snap.outcome || !me?.alive || me.escaped) {
      previous = null;
      return;
    }
    through = performance.now();
    if (click != null) control ??= through - click;
    // This callback follows the game's. The interval just ended belongs to the preceding picture.
    if (previous) {
      previous.ms = stamp - previous.stamp;
      frames.push(previous);
    }
    const sector = sectorAt(renderer.scenery, me.x, me.z);
    previous = {
      stamp, level, shaft: sector === 0, dark: sector !== 0 && !snap.regions[sector].lit,
      grabbed: me.held || me.grip === GRIP.snare || me.grip === GRIP.grapple,
      changing: changingShape(me.job) || (me.set > 0 && me.set < 1),
    };
    if (me.mimic && snap.me.set >= 1) first['Folded into a prop'] ??= stamp;
    if (snap.mists.length) first['Spray cloud'] ??= stamp;
    for (const e of events) {
      if (e.what === 'getUp') first['Unfold reported'] ??= stamp;
      if (e.what === 'loot') {
        const prop = propAt(renderer.scenery, snap, e.b);
        if (prop && KINDS[prop.kind].name !== 'cell cradle') first['Opened a case'] ??= stamp;
      }
    }
  }
  requestAnimationFrame(observe);

  function report() {
    const gl = renderer.gl.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const card = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    const { seed, miners, mimics } = match.game;
    const rows = [
      `# Solo · ${supply} · ${MEASURED_BUILD} · seed ${seed} · ${miners}v${mimics} · ${match.inputLog.team}`,
      '', navigator.userAgent, '', card, '',
      `Screen ${screen.width}×${screen.height} CSS pixels at ${devicePixelRatio}× density.`, '',
      `Menu ready in ${duration(menu)}, first menu draw ${duration(menuDraw)}. From Play to first draw ${duration(picture)}, to controls ${duration(control)}.`,
      '', `## Graphics since navigation · last live frame at ${through == null ? '—' : seconds(through)}`, '',
      ...changes.map(c => '- ' + c),
      '', `## Live play · ${seconds(frames.reduce((sum, f) => sum + f.ms, 0))} · frame intervals in ms`, '',
      `Where | Frames | Median | p95 | p99 | Worst | Over ${MISSED} ms`, '---|---:|---:|---:|---:|---:|---:',
      row('All', frames),
      row('Shaft', frames.filter(f => f.shaft)),
      row('Dark region', frames.filter(f => f.dark)),
      row('In a grab', frames.filter(f => f.grabbed)),
      row('Changing disguise', frames.filter(f => f.changing)),
      ...[...new Set(frames.map(f => f.level))].map(level => row(level, frames.filter(f => f.level === level))),
      '', '## First events · worst adjacent interval through the next half second', '',
    ];
    for (const [name, at] of Object.entries(first)) {
      if (at == null) {
        rows.push(`- ${name} · unseen`);
        continue;
      }
      const nearby = frames.filter(f => f.stamp + f.ms >= at && f.stamp < at + 500);
      const worst = nearby.length ? duration(Math.max(...nearby.map(f => f.ms))) : 'no adjacent frames';
      rows.push(`- ${name} · ${seconds(at)} · ${worst}`);
    }
    rows.push('', 'Machine and display refresh rate', '', 'How it played and where it hitched', '', 'Signs and hunters on Low', '');
    return rows.join('\n');
  }

  addEventListener('keydown', event => {
    if (event.code !== 'F8' || event.repeat || !match) return;
    previous = null;
    const save = document.createElement('a');
    save.download = `shift-${supply}-${match.game.seed}.md`;
    save.href = URL.createObjectURL(new Blob([report()], { type: 'text/markdown' }));
    save.click();
    setTimeout(() => URL.revokeObjectURL(save.href), 1000);
  });
}

if (globalThis.mh?.renderer) measure(globalThis.mh);
