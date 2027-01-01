// Printed enamel plates and the live tally over the lift. All measurements
// are in the canvas's own pixels, before it goes onto a board in the mine.
import { KIT_RACK, LIFT_STATE } from '../core.js';
import { NEEDS, emptyHook, gear } from '../workshop.js';
import { BROKEN, paint } from '../glyphs.js';
import { INK, SIGN_INK } from '../palette.js';
import { MACHINES, SECTOR_PAINT, SECTORS, sectorAt } from '../regions.js';
import { valveNumber } from '../spray-line.js';

export const lettering = (px, weight = 700) => `${weight} ${px}px "Bahnschrift", "DIN Alternate", "Arial Narrow", sans-serif`;

const home = { text: 'Lift', icons: ['lift'], fill: INK.lift, ink: INK.enamel };
const outward = { text: 'Workings', icons: ['cell', 'seam'] };
const rooms = SECTORS.map((text, sector) => sector
  ? { text, icons: [MACHINES[sector].sign], band: SECTOR_PAINT[sector] }
  : home);

// Read the sector on the far side of the lintel. Across the trunk there
// are two turns, in the order the runner sees them from this side.
export function doorSigns(scenery, { x, z, alongX }) {
  const beyond = distance => sectorAt(scenery, x + (alongX ? distance : 0), z + (alongX ? 0 : distance));
  const near = beyond(-3), far = beyond(3);
  if (near === far && near !== 0) return [];
  function facing(side, to) {
    if (!to && alongX) {
      const deep = rooms[5];
      return { side, destinations: side < 0 ? [home, deep] : [deep, home] };
    }
    if (!to && (near || far)) return { side, destinations: [home] };
    if (side < 0 && !to) return { side, destinations: [outward] };
    return { side, destinations: [rooms[to]], valve: valveNumber(scenery, to) };
  }
  return [facing(-1, far), facing(1, near)];
}

// A paper-coloured badge is just an address. Green on the live plan can
// then be reserved for a connected section of the line.
export function valveBadge(g, x, y, radius, number) {
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fillStyle = INK.bone;
  g.fill();
  g.font = lettering(radius * 1.62);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = INK.enamel;
  g.fillText(String(number), x, y + radius * 0.06);
}

/** A machine, cradle or valve shows what it supplies or needs. Only valves have a number. */
export function servicePlate(g, key, number) {
  const [icon, ...needs] = key.split(' ');
  g.fillStyle = '#0b0d0f'; g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  if (icon === 'broken') {
    g.strokeStyle = BROKEN; g.lineWidth = 8; g.strokeRect(6, 6, 244, 244);
    paint(g, 'broken', 78, 20, 100, BROKEN);
    needs.forEach((need, i) => paint(g, need, 128 + (i - needs.length / 2) * 108 + 9, 138, 90, NEEDS[need].ink));
  } else if (icon === 'dry') {
    // Nothing wrong here. It is what lies between this and the pump.
    paint(g, 'spray', 58, 26, 140, '#46524c');
    paint(g, needs[0], 52, 176, 62, BROKEN); paint(g, 'broken', 142, 176, 62, BROKEN);
  } else if (needs.length) {
    paint(g, icon, 14, 80, 96, INK.mist); paint(g, needs[0], 150, 80, 96, INK.mist);
    g.strokeStyle = INK.mist; g.lineWidth = 10; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(120, 108); g.lineTo(138, 128); g.lineTo(120, 148); g.stroke();
  } else if (icon) paint(g, icon, 48, 48, 160, INK.mist);
  if (number) valveBadge(g, 320, 128, 54, number);
}

function arrow(g, x, y, size, radians, ink) {
  g.save();
  g.translate(x, y);
  g.rotate(radians);
  paint(g, 'rise', -size / 2, -size / 2, size, ink);
  g.restore();
}

function destination(g, place, x, width, turn, valve) {
  g.save();
  g.translate(x, 0);
  const ink = place.ink ?? INK.bone;
  const paper = place.fill ?? INK.enamel;
  g.fillStyle = paper;
  g.fillRect(0, 0, width, 96);
  const end = turn < 0 ? 49 : width - 49;
  arrow(g, end, 48, 72, turn * Math.PI / 2, ink);

  let cursor = turn < 0 ? 93 : 8;
  for (const icon of place.icons) {
    if (place.band) {
      g.fillStyle = place.band;
      g.fillRect(cursor - 8, 0, 96, 96);
    }
    paint(g, icon, cursor + 2, 10, 76, place.band ? INK.enamel : place.ink ?? SIGN_INK[icon], place.band ?? paper);
    cursor += 92;
  }
  const textEnd = width - (turn < 0 ? 14 : 98) - (valve ? 166 : 0);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.font = lettering(turn ? 54 : 61);
  g.fillStyle = ink;
  g.fillText(place.text, cursor + 13, 51, textEnd - cursor - 14);
  if (valve) {
    paint(g, 'valve', 520, 17, 62, ink, paper);
    valveBadge(g, 618, 48, 31, valve);
  }
  g.restore();
}

export function doorBoard(g, { destinations, valve }) {
  if (destinations.length === 1) {
    destination(g, destinations[0], 0, 768, 0, valve);
    return;
  }
  const split = destinations[0] === home ? 306 : 462;
  destination(g, destinations[0], 0, split, -1);
  destination(g, destinations[1], split, 768 - split, 1);
}

/** A solid tool tile means there is one on the hook. A hollow one says where to look. */
export function bayBoard(g, { kit, press, count, wear, broken }, shop) {
  const item = gear[kit];
  const sign = item?.icon ?? (press ? 'kitBench' : 'bench');
  const title = item?.name ?? (press ? 'Repair kits' : 'Repair');
  const ink = broken ? INK.raw : SIGN_INK[sign];
  const filled = !broken && (!item || count > 0);
  g.fillStyle = INK.enamel;
  g.fillRect(0, 0, 448, 128);
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = 5;
  if (filled) g.fillRect(0, 0, 111, 128);
  else g.strokeRect(3, 3, 105, 122);
  paint(g, sign, 12, 20, 88, filled ? INK.enamel : ink, filled ? ink : INK.enamel);
  g.font = lettering(44);
  g.textAlign = 'left';
  g.fillText(title.toUpperCase(), 128, 51, 310);

  const show = (icon, x) => paint(g, icon, x, 65, 53, SIGN_INK[icon] ?? INK.bone, INK.enamel);
  g.font = lettering(44);
  g.fillStyle = INK.bone;
  if (broken) {
    show('broken', 130);
    arrow(g, 223, 92, 43, Math.PI / 2, INK.bone);
    show('wrench', 264);
  } else if (!item) {
    if (press) { g.fillText(`${count}/${KIT_RACK}`, 128, 108); show('crimper', 248); }
    // Everything that comes here to be mended.
    else ['drill', 'crimper', 'harness'].forEach((icon, i) => show(icon, 130 + 62 * i));
    arrow(g, 341, 92, 43, Math.PI / 2, INK.bone);
    show(press ? 'kit' : 'clear', 381);
  } else {
    const start = 440 - 58 * item.uses.length;
    if (count) {
      g.fillStyle = wear >= 1 ? INK.raw : INK.bone;
      const left = wear ? ` · ${Math.ceil((1 - wear) * 100)}%` : '';
      g.fillText('×' + count + left, 128, 108, start - 137);
    } else {
      const from = emptyHook(kit, shop);
      show(from.sign, 122);
      g.font = lettering(32);
      g.fillText(from.label.toUpperCase(), 181, 103, start - 191);
    }
    item.uses.forEach(([icon], i) => show(icon, start + 58 * i));
  }
}

export const gatePlates = {
  call: { text: 'CALL LIFT', icon: 'call', ink: INK.lift, width: 460 },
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
function readyToCall(g, left) {
  // The button is on the right-hand post, below this board.
  paint(g, 'cell', 32, 17, 99, INK.cell);
  paint(g, 'seam', 32, 137, 99, INK.amber);
  paint(g, 'clear', 143, 28, 78, INK.mist);
  paint(g, 'clear', 143, 148, 78, INK.mist);
  g.fillStyle = INK.lift;
  g.fillRect(256, 0, 512, 256);
  paint(g, 'call', 336, 22, 140, INK.enamel, INK.lift);
  g.font = lettering(66);
  g.textAlign = 'center';
  g.fillStyle = INK.enamel;
  g.fillText(left ? `Call lift · ${left}s` : 'Call lift', 406, 225, 262);
  arrow(g, 636, 128, 199, Math.PI * 0.75, INK.enamel);
}

function countdown(g, open, seconds) {
  const ink = open ? INK.mist : INK.lift;
  g.fillStyle = ink;
  g.fillRect(0, 0, 315, 256);
  paint(g, 'wait', 18, 46, 92, INK.enamel, ink);
  g.textAlign = 'center';
  g.fillStyle = INK.enamel;
  g.font = lettering(166);
  g.fillText(String(seconds), 206, 151, 190);
  g.font = lettering(46);
  g.fillText(open ? 'Doors close' : 'Lift arrives', 157, 223, 279);
  paint(g, open ? 'run' : 'spray', 359, 25, 130, open ? ink : INK.mist, INK.enamel);
  arrow(g, 539, 89, 75, Math.PI / 2, INK.bone);
  paint(g, open ? 'lift' : 'mimic', 593, 25, 130, open ? ink : INK.bruise, INK.enamel);
  g.fillStyle = INK.bone;
  g.font = lettering(57);
  g.fillText(open ? 'Get inside' : 'Cover the gate', 541, 224, 395);
}

export function liftBoard({ c, g, texture }, s, charge) {
  const left = Math.ceil(s.lastCall || 0);
  g.fillStyle = INK.enamel;
  g.fillRect(0, 0, c.width, c.height);
  if (s.lift === LIFT_STATE.called || s.lift === LIFT_STATE.open) {
    countdown(g, s.lift === LIFT_STATE.open, Math.ceil(s.liftT));
  } else if (s.canCall) {
    readyToCall(g, left);
  } else {
    tally(g, 25, 'cell', 'Power cells', INK.cell, s.cores, s.coresNeeded);
    tally(g, 145, 'seam', 'Richium', INK.amber, s.ore, s.quota);
    g.fillStyle = '#364346';
    g.fillRect(539, 20, 4, 216);
    const ink = left ? INK.lift : charge < 25 ? INK.raw : INK.mist;
    paint(g, left ? 'wait' : 'power', 619, 16, 72, ink);
    g.textAlign = 'center';
    g.font = lettering(38);
    g.fillStyle = INK.bone;
    g.fillText(left ? 'LAST CALL' : 'GRID', 655, 135, 200);
    g.fillStyle = ink;
    g.font = lettering(70);
    g.fillText(left ? `${left}s` : `${charge}%`, 655, 212, 190);
  }
  texture.needsUpdate = true;
}
