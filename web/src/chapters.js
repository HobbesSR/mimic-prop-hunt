// The map and projection use the same pictures. A future chapter shows the
// setup, the current one follows the action and finished chapters keep the result.
import { suitInk } from './cast.js';
import { clock } from './honours.js';
import { routeArt } from './illustrations.js';
import { svg } from './glyphs.js';

function rescue(actors, slots) {
  const [helper, ...friends] = slots.map(slot => actors.find(a => a.slot === slot));
  if (!helper || friends.some(friend => !friend)) return '';
  const helmet = (actor, mark) => `<span class="subject" style="width:calc(2 * var(--size) / ${slots.length})">
    <span class="example helmet" style="color:${suitInk(actor)}">
      <i>${svg('miner')}</i><span>${svg(mark)}</span>
    </span>
  </span>`;
  return helmet(helper, 'hand') + '<b>→</b>' + friends.map(a => helmet(a, 'clear')).join('');
}

export function chapterStrip(nav, cuts, actors, jump) {
  const buttons = cuts.map((cut, i) => {
    const button = document.createElement('button');
    button.innerHTML = `<span class="route" aria-hidden="true"></span>
      <span><small>${clock(cut.time)}</small><strong></strong></span>`;
    button.onclick = () => jump(i);
    return button;
  });
  nav.replaceChildren(...buttons);

  const shown = [];
  let previous;
  return reel => {
    const current = reel.cue;
    if (current === previous) return;
    previous = current;
    for (const [i, cut] of cuts.entries()) {
      const selected = reel.index === i;
      const button = buttons[i];
      button.setAttribute('aria-current', String(selected));
      const cue = selected ? current : i < reel.index ? cut.cues.at(-1) : cut.cues[0];
      if (shown[i] === cue) continue;
      shown[i] = cue;
      const credits = cue.rescue && rescue(actors, cue.rescue);
      button.querySelector('.route').innerHTML = credits || routeArt(cue.pair);
      const title = cue.title ?? cut.title;
      button.querySelector('strong').textContent = title;
      button.title = `${clock(cut.time)} · ${title}`;
      button.setAttribute('aria-label', button.title);
    }
  };
}
