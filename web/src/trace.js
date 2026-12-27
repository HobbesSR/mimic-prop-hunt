// Use the match clock so a frozen film keeps the exact same reading.
import { JOB } from './core.js';
import { svg } from './glyphs.js';
import { INK } from './palette.js';

const labels = { scan: 'Scanning', mimic: 'Mimic', clear: 'Clear' };

/** The other side of the scanner, in play and in the finished film. */
export function drawBreath(panel, me) {
  const steady = Math.abs(me.needle) < 1;
  panel.classList.toggle('steady', steady);
  panel.querySelector('kbd:first-child').classList.toggle('press', me.needle >= 1);
  panel.querySelector('kbd:last-child').classList.toggle('press', me.needle <= -1);
  const cue = panel.querySelector('strong');
  const text = steady ? 'Let go' : me.needle > 0 ? 'Move left' : 'Move right';
  if (cue.textContent !== text) cue.textContent = text;
  panel.querySelector('i').style.left = `${(me.needle + 3) / 6 * 100}%`;
  panel.style.setProperty('--remaining', 1 - me.scanT);
}

export function drawTrace(panel, snap, reading) {
  const busy = snap.me.job === JOB.scan;
  const state = busy ? 'scan' : reading.result;
  if (panel.dataset.state !== state) {
    panel.dataset.state = state;
    panel.classList.toggle('found', state === 'mimic');
    panel.querySelector('p').innerHTML = svg(state) + labels[state];
  }
  const c = panel.querySelector('canvas'), g = c.getContext('2d'), now = snap.time;
  g.clearRect(0, 0, c.width, c.height);
  const ink = state === 'mimic' ? INK.raw : INK.mist;
  g.fillStyle = ink;
  g.globalAlpha = 0.14;
  for (let x = 10; x < c.width; x += 20) g.fillRect(x, 0, 1, c.height);
  for (let y = 15; y < c.height; y += 20) g.fillRect(0, y, c.width, 1);
  if (busy) {
    const head = snap.me.jobT * c.width;
    const trail = g.createLinearGradient(head - 55, 0, head, 0);
    trail.addColorStop(0, '#7dffb000');
    trail.addColorStop(1, ink);
    g.fillStyle = trail;
    g.fillRect(head - 55, 0, 55, c.height);
    g.globalAlpha = 0.8;
    g.fillStyle = '#ffbc55';
    g.fillRect(head, 0, 2, c.height);
  }
  g.globalAlpha = 1;
  g.strokeStyle = ink;
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= c.width; x += 2) {
    const u = x / c.width;
    const noise = 0.5 + 0.5 * Math.sin(347 * u + 22 * now) * Math.cos(727 * u - 64 * now);
    let y = Math.sin(u * 40 + now * 9) * 1.5;
    if (busy) y += Math.sin(u * 90 + now * 31) * 9 * noise * (u < snap.me.jobT ? 1 : 0.15);
    else if (reading.result === 'mimic') y += Math.sin(u * 25 - now * 14) * 22 * Math.exp(-Math.pow((u - 0.5) * 3, 2)) + (noise - 0.5) * 9;
    // Something held its breath. The line is almost flat.
    else if (reading.shiver) y += Math.sin(u * 60 + now * 6) * 5 * Math.exp(-Math.pow((u - 0.62) * 12, 2));
    g.lineTo(x, c.height / 2 + y);
  }
  g.stroke();
}
