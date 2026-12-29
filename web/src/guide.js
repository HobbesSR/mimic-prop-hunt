import { markup, svg } from './glyphs.js';
import { INK, SIGN_INK } from './palette.js';
import { MACHINES } from './regions.js';
import { NEEDS } from './workshop.js';
import { plates, pointers } from './field-plates.js';
import { diagram, picture } from './illustrations.js';
import { showGesture } from './gestures.js';

const $ = selector => document.querySelector(selector);
const pages = { miner: null, mimic: null };
let side, articles, second;

function point(at) {
  if (!at) return '';
  const [sign, x, y, side] = at;
  const cx = 8 * x, cy = 4.5 * y;
  const bx = cx + side * 120, by = Math.max(48, cy - 98);
  const ink = SIGN_INK[sign] ?? INK.bone;
  const line = `M${cx} ${cy}L${bx} ${by}`;
  return `<g style="color:${ink};--back:${INK.enamel}">
    <path d="${line}" stroke="#080b0e" stroke-width="9"/>
    <path d="${line}" stroke="currentColor" stroke-width="4"/>
    <circle cx="${cx}" cy="${cy}" r="8" fill="currentColor" stroke="#080b0e" stroke-width="4"/>
    <circle cx="${bx}" cy="${by}" r="35" fill="${INK.enamel}" stroke="currentColor" stroke-width="4"/>
    <g transform="translate(${bx - 23} ${by - 23}) scale(2.875)">${markup(sign)}</g></g>`;
}

function frame(other) {
  second = other;
  const [before, after] = pages[side].dataset.scenes.split(' ');
  const id = second ? after : before;
  $('#field-plate img').src = `assets/guide-${id}.webp`;
  $('#pointer').innerHTML = point(pointers[id]);
  $('#field-plate figcaption span').textContent = plates[id].caption;
  $('#flip').setAttribute('aria-pressed', String(second));
  $('#flip').textContent = second ? '← 2 / 2' : '1 / 2 →';
}

// The third column points to the mark in the corner of the teaching card.
// Prefer the reader's own side when a subject has two perspectives.
const sections = {
  'Out on shift': [
    ['miner', 'Miner'], ['mimic', 'Mimic'], ['box', 'Searchable'], ['scan', 'Scanner'],
    ['sonar', 'Sonar'], ['pinned', 'Pinned'], ['spray', 'Spray'], ['spore', 'Spore'], ['flare', 'Flare'], ['servo', 'Servo boost'],
  ],
  'Bring it home': [
    ['lift', 'Lift'], ['call', 'Call box', 'lift'], ['cell', 'Power cell'], ['lamp', 'Light'], ['power', 'Grid'],
    ['seam', 'Richium'], ['heap', 'Heap', 'cart'], ['cart', 'Ore cart'], ['hand', NEEDS.hand.name],
  ],
  'At the wall': [
    ['hook', 'Tool hook', 'wrench'], ['wrench', NEEDS.wrench.name], ['crimper', NEEDS.crimper.name, 'wrench'],
    ['drill', NEEDS.drill.name], ['harness', NEEDS.harness.name, 'cart'], ['bench', 'Repair bench', 'cart'],
    ['kitBench', 'Kit bench', 'pump'], ['kit', NEEDS.kit.name, 'pump'], ['collar', 'Pipe collar', 'valve'],
  ],
  'Keep it running': [
    ['broken', 'Broken', 'wrench'], ['valve', 'Pipe valve'], ['leak', 'Leak', 'valve'], ['pipeTool', NEEDS.pipeTool.name, 'valve'], ['machine', 'Machine'],
    ...Object.values(MACHINES).map(({ sign, name }) => [sign, name, sign === 'pump' ? 'pump' : 'machine']),
  ],
};

// Match a painted sign to the object as the player sees it.
const specimens = {
  miner: 'walker', box: 'case', sonar: 'echo', lamp: 'bulb', power: 'socket',
  hand: 'glove', hook: 'rack', broken: 'short', machine: 'pump', pinned: 'grip', leak: 'leaking', pipeTool: 'valve',
};

function signIndex() {
  for (const [title, signs] of Object.entries(sections)) {
    const group = document.createElement('div');
    const heading = document.createElement('h3');
    heading.textContent = title;
    group.append(heading);
    for (const [sign, label, mark = sign] of signs) {
      const button = document.createElement('button');
      if (sign === 'servo') button.className = 'salvage-only';
      button.innerHTML = svg(sign);
      button.firstChild.style.color = SIGN_INK[sign] ?? INK.bone;
      button.insertAdjacentHTML('beforeend', `<span class="subject" aria-hidden="true">${picture(specimens[sign] ?? sign)}</span>`);
      button.append(label);
      button.onclick = () => {
        const selector = `article[data-mark="${mark}"]`;
        const page = articles.find(card => card.matches(selector)) ?? $('#how ' + selector);
        const team = page.parentElement.id === 'how-miner' ? 'miner' : 'mimic';
        if (team !== side) guide(team);
        turn(articles.indexOf(page));
        $('#guide-index').focus({ preventScroll: true });
      };
      group.append(button);
    }
    $('#signs').append(group);
  }
}

function reference(open) {
  for (const button of document.querySelectorAll('.guide-foot [aria-controls]')) {
    const panel = document.getElementById(button.getAttribute('aria-controls'));
    panel.hidden = panel !== open;
    button.setAttribute('aria-expanded', String(!panel.hidden));
  }
  open?.scrollIntoView({ block: 'nearest' });
}

function turn(index) {
  reference();
  const current = articles[index];
  pages[side] = current;
  if (!current.querySelector('.diagram')) {
    const steps = document.createElement('ol');
    steps.className = 'diagram';
    steps.innerHTML = diagram(current.dataset.scenes);
    current.querySelector('h3').after(steps);
  }
  readRules(false);
  for (const card of articles) card.hidden = card !== current;
  $('#folio').innerHTML = `${svg(current.dataset.mark)}${index + 1} / ${articles.length}`;
  $('#folio .glyph').style.color = SIGN_INK[current.dataset.mark] ?? '';
  $('#chapter').selectedIndex = 0;
  $('#watch-topic').dataset.filmFor = current.dataset.film;
  $('#guide-prev').disabled = index === 0;
  $('#guide-next').textContent = index + 1 < articles.length ? 'Next →' : side === 'miner' ? 'Meet the hive →' : 'Meet the crew →';
  frame(false);
  $('#menu').scrollTop = 0;
}

export function guide(team, canPractise) {
  side = team === 'mimic' ? 'mimic' : 'miner';
  $('#how').dataset.team = side;
  if (canPractise !== undefined) {
    $('#watch-topic').hidden = $('#how [data-drills]').hidden = !canPractise;
  }
  for (const tab of document.querySelectorAll('[data-guide]')) {
    const selected = tab.dataset.guide === side;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $('#' + tab.getAttribute('aria-controls')).hidden = !selected;
    $(`[data-keys="${tab.dataset.guide}"]`).hidden = !selected;
  }
  // A room can use different rules from the menu. Keep the selected topic by identity.
  const salvage = document.body.classList.contains('salvage');
  articles = [...document.querySelectorAll(`#how-${side} article`)].filter(card => salvage || !card.classList.contains('salvage-only'));
  const label = new Option('Jump to topic');
  label.disabled = true;
  $('#chapter').replaceChildren(label, ...articles.map((card, i) => new Option(`${i + 1} · ${card.querySelector('h3').textContent}`, i)));
  turn(Math.max(0, articles.indexOf(pages[side])));
}

function readRules(on) {
  $('#how').classList.toggle('reading', on);
  $('#guide-read').setAttribute('aria-pressed', String(on));
  $('#guide-read').innerHTML = on ? svg('photo') + 'Pictures' : svg('guide') + 'Full rules';
}

export function bindGuide() {
  $('#guide-read').onclick = () => readRules(!$('#how').classList.contains('reading'));
  for (const el of document.querySelectorAll('[data-mark]:not(article)')) el.insertAdjacentHTML('afterbegin', svg(el.dataset.mark));
  $('#flip').onclick = () => frame(!second);
  $('#chapter').onchange = e => turn(e.target.selectedIndex - 1);
  $('#guide-prev').onclick = () => turn(articles.indexOf(pages[side]) - 1);
  $('#guide-next').onclick = () => {
    const next = articles.indexOf(pages[side]) + 1;
    if (next < articles.length) turn(next);
    else guide(side === 'miner' ? 'mimic' : 'miner');
  };
  signIndex();
  for (const action of document.querySelectorAll('#controls dd')) {
    const keys = action.previousElementSibling;
    showGesture(keys, keys.textContent);
    action.insertAdjacentHTML('afterbegin', `<span class="subject" aria-hidden="true">${picture(action.dataset.picture)}</span>`);
  }
  for (const button of document.querySelectorAll('.guide-foot [aria-controls]')) {
    const panel = document.getElementById(button.getAttribute('aria-controls'));
    button.onclick = () => reference(panel.hidden ? panel : null);
  }
  document.addEventListener('keydown', e => {
    if ($('#how').hidden || e.target instanceof HTMLSelectElement || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      const expanded = $('.guide-foot [aria-expanded=true]');
      if (expanded) {
        reference();
        expanded.focus();
      } else if ($('#how').classList.contains('reading')) readRules(false);
      else $('#how [data-open]').click();
    }
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    if (e.target.matches('[data-guide]')) {
      const other = $('#how [role=tab][aria-selected="false"]');
      other.click();
      other.focus();
    } else {
      $(e.key === 'ArrowLeft' ? '#guide-prev' : '#guide-next').click();
    }
  });
}
