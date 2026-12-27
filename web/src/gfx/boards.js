// Printed enamel plates and the live tally over the lift. All measurements
// are in the canvas's own pixels, before it goes onto a board in the mine.
import { LIFT_STATE } from '../core.js';
import { paint } from '../glyphs.js';
import { INK } from '../palette.js';

export const lettering = (px, weight = 700) => `${weight} ${px}px "Bahnschrift", "DIN Alternate", "Arial Narrow", sans-serif`;

export const gatePlates = {
  call: { text: 'CALL LIFT', icon: 'lift', ink: INK.lift, width: 460 },
  bank: { text: 'LIFT POWER', icon: 'cell', ink: INK.cell, width: 520 },
};

export function label(g, { text, icon, ink, width }) {
  g.fillStyle = ink;
  g.fillRect(0, 0, width, 120);
  paint(g, icon, 10, 14, 92, INK.enamel, ink);
  g.fillStyle = INK.enamel;
  g.font = lettering(81);
  g.fillText(text, 109, 89, width - 125);
}

function tally(g, y, icon, title, ink, amount, required) {
  paint(g, icon, 19, y, 82, ink);
  g.font = lettering(42);
  g.textAlign = 'left';
  g.fillStyle = INK.bone;
  g.fillText(title, 119, y + 34);
  g.textAlign = 'right';
  g.fillStyle = ink;
  g.fillText(`${amount} / ${required}`, 509, y + 34);
  const pitch = 396 / required;
  for (let n = 0; n < required; n++) {
    g.globalAlpha = n < amount ? 1 : 0.22;
    g.fillRect(119 + pitch * n, y + 53, pitch - 5, 28);
  }
  g.globalAlpha = 1;
}

export function liftBoard({ c, g, texture }, s, charge) {
  g.fillStyle = INK.enamel;
  g.fillRect(0, 0, c.width, c.height);
  if (s.lift === LIFT_STATE.called || s.lift === LIFT_STATE.open) {
    const open = s.lift === LIFT_STATE.open;
    const ink = open ? INK.mist : INK.lift;
    paint(g, 'lift', 24, 52, 152, ink);
    g.textAlign = 'left';
    g.fillStyle = ink;
    g.font = lettering(90);
    g.fillText(`${open ? 'Doors close' : 'Lift arrives'} in ${Math.ceil(s.liftT)}`, 200, 124, 530);
    g.fillStyle = INK.bone;
    g.font = lettering(50);
    g.fillText(open ? 'Get inside' : 'Cover the gate', 202, 200);
  } else {
    tally(g, 25, 'cell', 'Power cells', INK.cell, s.cores, s.coresNeeded);
    tally(g, 145, 'seam', 'Richium', INK.amber, s.ore, s.quota);
    g.fillStyle = '#364346';
    g.fillRect(539, 20, 4, 216);
    const ink = charge < 25 ? INK.raw : INK.mist;
    paint(g, 'power', 619, 16, 72, ink);
    g.textAlign = 'center';
    g.font = lettering(38);
    g.fillStyle = INK.bone;
    g.fillText('GRID', 655, 135);
    g.fillStyle = ink;
    g.font = lettering(70);
    g.fillText(charge ? `${charge}%` : 'DOWN', 655, 212, 190);
  }
  texture.needsUpdate = true;
}
