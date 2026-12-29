// Read the cause and its cost side by side before asking for an input.
// Each pair is photographed in tools/loop.mjs with --plates.
import { svg } from './glyphs.js';
import { picture, routeArt } from './illustrations.js';
import { INK, SIGN_INK } from './palette.js';
import { REPAIR_GEAR } from './workshop.js';

const spreads = [
  {
    title: 'One ride out', tab: 'miner',
    left: {
      shot: 'crew', sign: 'miner', label: 'Miners',
      alt: 'Two miners run for the open lift at the bottom of the shaft.',
      riders: '1+', path: ['walker', 'aboard', 'crewWin'],
      line: 'Your crew is stranded in an asteroid mine. Get <strong>one miner out</strong> to win.',
    },
    right: {
      shot: 'hunter', clip: 'change', sign: 'mimic', label: 'Mimics',
      alt: 'A many-legged hunter waits beside a red toolbox.',
      riders: '0', path: ['walker', 'emptyLift', 'hiveWin'],
      line: 'Take the shape of an object and hunt the crew. Win if <strong>nobody escapes</strong>.',
    },
  },
  {
    title: 'The price of a ride', tab: 'cart', join: '+',
    left: {
      shot: 'richium', sign: 'cart', label: 'Richium',
      alt: 'A miner swings a pick at gold crystals in the rock.',
      path: ['seam', 'heap', 'loaded'],
      line: 'The company wants its quota. Mine gold ore and <strong>fill the cart</strong> at the Shaft.',
    },
    right: {
      shot: 'power', sign: 'cell', label: 'Power',
      alt: 'A miner fits a blue cell into the bank behind the lift.',
      path: ['cell', 'cell-hauler', 'fed'],
      line: 'The lift’s out of power. Carry blue cells back to <strong>fill the sockets</strong> behind it.',
    },
  },
  {
    title: 'Borrow the light', tab: 'cell', join: '→',
    left: {
      shot: 'light', clip: null, sign: 'lamp', label: 'Light',
      alt: 'The room is bright as a miner reaches into a glowing cradle.',
      path: ['charged', 'lamp'],
      line: 'The <strong>same cells</strong> light the mine. Look for their blue glow by the walls.',
    },
    right: {
      shot: 'dark', sign: 'shade', label: 'Dark',
      alt: 'Cell in hand, the miner stands in darkness beside an empty red ring.',
      path: ['cell-hauler', 'lampOff', 'swift'],
      line: 'Pull one out. That area goes dark and <strong>mimics speed up</strong>.',
    },
  },
  {
    title: 'Which box bites?', tab: 'box', join: '→',
    left: {
      shot: 'boxes', clip: null, sign: 'box', label: 'Search',
      alt: 'A headlamp picks out two identical toolboxes with amber catches.',
      path: ['box', 'open-box', 'possible'],
      line: 'Need more cells? Search containers with <strong>amber catches</strong>.',
    },
    right: {
      shot: 'change', sign: 'mimic', label: 'Copy',
      alt: 'The nearer box has legs. Its lid folds over a mimic.',
      path: ['mimic', 'shell-box', 'hiding-box'],
      line: 'A mimic can <strong>become the box</strong> and wait for you to turn your back.',
    },
  },
  {
    title: 'Would you trust the scan?', tab: 'scan', join: '↔',
    left: {
      shot: 'scan', sign: 'miner', label: 'Outside the box',
      alt: 'A miner scans the left toolbox. The green trace says Clear.',
      path: ['walker', 'box', 'trusted'],
      line: 'A pulse gives a hunter away. The left toolbox reads <strong>Clear</strong>.',
    },
    right: {
      shot: 'bluff', sign: 'mimic', label: 'Inside the box',
      alt: 'The hunter hears two miners approaching and keeps its needle in the green.',
      path: ['hiding-box', 'trusted', 'grip'],
      line: 'Inside that same box, a mimic <strong>holds its breath</strong> to fool the scanner.',
    },
  },
  {
    title: 'Go in pairs', tab: 'grip', join: '→',
    left: {
      shot: 'catch', sign: 'pinned', label: 'Caught',
      alt: 'A hunter wraps itself around a miner reaching for a toolbox.',
      path: ['back', 'caught', 'lost'],
      line: 'Working at a lock leaves you exposed. A <strong>pinned miner</strong> has seconds to live.',
    },
    right: {
      shot: 'save', sign: 'spray', label: 'Rescue',
      alt: 'A second miner fires green spray. The hunter lets go.',
      path: ['grip', 'spray', 'freed'],
      line: 'Watch your partner’s back. Hit the hunter with <strong>spray</strong> to free them.',
    },
  },
  {
    title: 'Keep the spray flowing', tab: 'spore',
    left: {
      shot: 'spores', sign: 'spore', label: 'Spores · Time lapse',
      alt: 'Amber fog surrounds a purple growth. The cradle beside it spits sparks.',
      path: ['mimic', 'bud', 'grown', 'short'],
      line: 'Hidden mimics plant <strong>spores</strong>. Amber fog can break machines and black out the mine.',
    },
    right: {
      shot: 'pump', sign: 'pump', label: 'Repairs',
      alt: 'A miner repairs the pump with a wrench and kit. Its gauge glows green.',
      path: [REPAIR_GEAR, 'pump', 'spray', 'cleared'],
      line: 'Fix the broken <strong>pump</strong> and pipes for more spray. Hit spores at the root.',
    },
  },
  {
    title: 'Hold the gate', tab: 'lift', join: '→',
    left: {
      shot: 'signal', sign: 'call', label: 'Call',
      alt: 'The cart is full. The call box sets off a red beacon.',
      path: [['loaded', 'fed'], 'call', 'lift'],
      line: 'Both gauges full? <strong>Call the lift</strong> at the Shaft. The siren draws hunters.',
    },
    right: {
      shot: 'riders', sign: 'lift', label: 'Escape',
      alt: 'The lift rises with two miners and a mimic between them.',
      path: ['stowaway', 'crewWin'],
      line: 'Get <strong>one free miner</strong> aboard. The crew wins even if a mimic rides along.',
    },
  },
];

function panel({ shot, sign, label, alt, path, line, riders, clip = shot }) {
  const play = clip ? `<button class="project" data-clip="${clip}" aria-label="Play ${label}">
    <span>${svg('play')}</span></button>` : '';
  return `<figure style="--ink:${SIGN_INK[sign] ?? INK.amber}">
    <div class="scene">
      <img src="assets/shift-${shot}.webp" width="800" height="450" alt="${alt}">
      ${play}
    </div>
    <figcaption>
      <b>${svg(sign)}${label}</b>
      <span class="route" aria-hidden="true">${riders ? `<strong>${riders}</strong>` : ''}${routeArt(path)}</span>
      <p>${line}</p>
    </figcaption>
  </figure>`;
}

// Keep the still for the first frame, unsupported browsers and slow connections.
// The player can stop on a single moment. Only one film can run at a time.
function projector(button) {
  const reel = document.createElement('video');
  if (!reel.canPlayType('video/webm; codecs="vp9"')) {
    button.remove();
    return;
  }
  reel.muted = true;
  reel.playsInline = true;
  reel.hidden = true;
  button.before(reel);
  const label = button.closest('figure').querySelector('figcaption > b').textContent;
  const badge = button.querySelector('span');
  function cue(icon, action) {
    badge.innerHTML = svg(icon);
    button.setAttribute('aria-label', action + ' ' + label);
  }
  reel.onplaying = () => {
    reel.hidden = false;
    cue('pause', 'Pause');
  };
  reel.onpause = () => cue('play', 'Play');
  reel.onended = () => {
    reel.hidden = true;
    cue('replay', 'Replay');
  };
  button.onclick = async () => {
    if (!reel.paused) return reel.pause();
    for (const other of document.querySelectorAll('#briefing video')) other.pause();
    if (!reel.src) reel.src = 'assets/shift-' + button.dataset.clip + '.webm';
    try {
      await reel.play();
    } catch (error) {
      if (error.name === 'AbortError') return;
      reel.remove();
      button.remove();
    }
  };
}

/** The original screen stays in place underneath. Escape returns to its
 * opener, even halfway through a guide article or a list of tutorials. */
export function briefing(destination, enter) {
  const book = document.querySelector('#briefing');
  const previous = book.querySelector('#brief-prev');
  const next = book.querySelector('#brief-next');
  const skip = book.querySelector('#brief-skip');
  const contents = book.querySelector('.chapters');
  const name = destination === 'how' ? 'Field guide' : 'Tutorials';
  const jump = (enter ? 'Skip to ' : 'Back to ') + name;
  const last = spreads.length - 1;
  let page = 0;

  function finish() {
    book.close();
    enter?.();
  }

  function stop() {
    for (const reel of book.querySelectorAll('video')) {
      reel.pause();
      if (reel.src) {
        reel.removeAttribute('src');
        reel.load();
      }
    }
  }

  function turn(index) {
    stop();
    const { title, left, right, join } = spreads[index];
    page = index;
    book.querySelector('h2').textContent = title;
    book.querySelector('output').textContent = `${page + 1} / ${spreads.length}`;
    book.querySelector('.spread').innerHTML = panel(left) +
      (join ? `<b class="link" aria-hidden="true">${join}</b>` : '') + panel(right);
    for (const button of book.querySelectorAll('.project')) projector(button);
    for (const [i, button] of Array.from(contents.children).entries()) {
      button.setAttribute('aria-current', i === page ? 'step' : 'false');
    }
    if (!page && document.activeElement === previous) next.focus({ preventScroll: true });
    previous.disabled = page === 0;
    next.textContent = page === last ? name + ' →' : 'Next →';
    skip.textContent = page === last ? 'Start over' : jump;
    book.querySelector('.reader').scrollTop = 0;
    book.scrollTop = 0;
  }

  contents.replaceChildren(...spreads.map(({ title, tab }, i) => {
    const button = document.createElement('button');
    button.title = title;
    button.setAttribute('aria-label', `${i + 1}. ${title}`);
    button.innerHTML = picture(tab);
    button.onclick = () => turn(i);
    return button;
  }));
  previous.onclick = () => turn(page - 1);
  next.onclick = () => page === last ? finish() : turn(page + 1);
  skip.onclick = () => page === last ? turn(0) : finish();
  book.querySelector('#brief-back').hidden = !enter;
  book.querySelector('#brief-back').onclick = () => book.close();
  book.onclose = stop;
  book.onkeydown = e => {
    e.stopPropagation();
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (e.key === 'ArrowLeft' && page > 0) turn(page - 1);
    if (e.key === 'ArrowRight' && page < last) turn(page + 1);
  };
  turn(0);
  book.showModal();
  book.scrollTop = 0;
}
