// The same key faces appear on the card, at a stopped cue and over the job.
// A filled bar is a hold. An upstroke releases the key.
import { markup } from './glyphs.js';

const mouse = button => `<svg viewBox="2 0 12 16" class="mouse" aria-hidden="true">
  ${markup('mouse')}
  <path d="M3.5 6.6V6A4.5 4.5 0 0 1 7.5 1.5V6.6Z" fill="currentColor" transform="${button === 'right' ? 'translate(16 0) scale(-1 1)' : ''}"/>
</svg>`;

const faces = new Map([
  ['Left mouse', mouse('left')], ['Right mouse', mouse('right')],
  ['Mouse', `<svg viewBox="0 0 16 16" class="mouse steer">${markup('steer')}</svg>`],
  ['Aim', `<svg viewBox="2 0 12 16" class="mouse">${markup('mouse')}</svg>`],
  ['Space', '<span class="space-bar">Space</span>'], ['A or D', 'A ↔ D'], ['Wait', `<svg viewBox="0 0 16 16" class="wait">${markup('wait')}</svg>`], ['Tab', 'Tab'],
]);
for (const name of ['A', 'C', 'D', 'S', 'Shift', 'E', 'F', 'G', 'Q', 'R', 'T', 'V', 'W', '←', '↑', '→', '↓']) faces.set(name, name);

function key(face, mode) {
  return `<b class="key-face ${mode}" aria-hidden="true">${faces.get(face)}</b>`;
}

// Only render the authored gestures. A new binding keeps its literal fallback.
export function gesture(name) {
  if (!name) return '';
  let face = name, mode = 'tap';
  if (face === 'W A S D') {
    return '<span class="movement">' + face.split(' ').map(n => key(n, 'move')).join('') + '</span>';
  }
  if (/^Mouse [←↑→↓]$/.test(face)) {
    const arrow = `<b aria-hidden="true" class="look">${face.at(-1)}</b>`;
    const aim = key('Aim', 'move');
    return face.endsWith('←') ? arrow + aim : aim + arrow;
  }
  if (face.startsWith('E + ')) {
    const using = face.slice(4);
    const other = using.startsWith('mouse') ? 'Mouse' : using;
    if (!faces.has(other)) return '';
    return key('E', 'hold') + '<b aria-hidden="true">+</b>' + key(other, other === 'Mouse' ? 'move' : 'tap');
  }
  if (/^(Keep holding|Hold) /.test(face)) {
    mode = 'hold';
    face = face.replace(/^(Keep holding|Hold) /, '').replace('left mouse', 'Left mouse').replace('right mouse', 'Right mouse');
  } else if (face.startsWith('Release ')) {
    mode = 'release';
    face = face.slice(8).replace('left mouse', 'Left mouse').replace('right mouse', 'Right mouse');
  }
  if (mode === 'tap' && (face === 'Mouse' || face === 'A or D' || face === 'Wait')) mode = 'move';
  return faces.has(face) ? key(face, mode) : '';
}

export function showGesture(node, name) {
  name ??= '';
  if (node.dataset.gesture === name) return;
  node.dataset.gesture = name;
  node.hidden = !name;
  node.title = name;
  const art = gesture(name);
  if (!art) {
    node.textContent = name;
    return;
  }
  node.innerHTML = art;
  const words = document.createElement('small');
  words.className = 'spoken';
  words.textContent = name;
  node.append(words);
}
