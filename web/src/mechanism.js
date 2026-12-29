// Close-ups of the hardware under a miner's hands. Only the simulation moves a part.
import miniatures from '../../art/miniatures.json' with { type: 'json' };
import { JOB, KIT, STATION } from './core.js';
import { gear, inUse } from './workshop.js';
import { INK, SIGN_INK } from './palette.js';
import { paint } from './glyphs.js';
import { examples } from './illustrations.js';
import { seam, pick } from './seam.js';

const WIDTH = 1000, HEIGHT = 590;
const amber = INK.amber, mint = INK.mist;
const scale = 414;
const px = (p) => 500 + p.x * scale;
const py = (p) => 291 - p.z * scale;

function wash(g, x, y, u, v, ...colours) {
  const gradient = g.createLinearGradient(x, y, u, v);
  colours.forEach((c, i) => gradient.addColorStop(i / (colours.length - 1), c));
  return gradient;
}

function plate(g, x, y, w, h, bevel, fill) {
  g.beginPath();
  g.moveTo(x + bevel, y);
  g.lineTo(x + w - bevel, y);
  g.lineTo(x + w, y + bevel);
  g.lineTo(x + w, y + h - bevel);
  g.lineTo(x + w - bevel, y + h);
  g.lineTo(x + bevel, y + h);
  g.lineTo(x, y + h - bevel);
  g.lineTo(x, y + bevel);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

function circle(g, x, y, r, fill) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
}

function type(g, text, x, y, size, fill, align = 'left') {
  g.font = 'bold ' + size + 'px "Bahnschrift", "Arial", sans-serif';
  g.fillStyle = fill;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(text, x, y);
}

function screw(g, x, y, r) {
  const steel = wash(g, x, y - r, x, y + r, '#eee2c8', '#716d63', '#3e3d3a');
  circle(g, x, y + 1, r + 3, '#b9a78c55');
  circle(g, x, y, r + 2, '#161719');
  circle(g, x, y, r, steel);
  g.save();
  g.translate(x, y);
  g.rotate(Math.sin(x * 4 + y) * 2);
  g.fillStyle = '#191c1c';
  g.fillRect(-r * 0.77, -r * 0.19, r * 1.54, r * 0.38);
  g.restore();
}

function grain(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Thin scratches cluster near the edges and around the heavy latch.
function patina(g, seed) {
  const rand = grain(seed);
  for (let i = 0; i < 8500; i++) {
    const x = 45 + rand() * 910, y = 39 + rand() * 503;
    const scuffed = Math.min(Math.abs(y - 110), Math.abs(y - 479), Math.abs(x - 82), Math.abs(x - 918)) < 12;
    g.fillStyle = rand() < 0.58 ? '#120c071c' : '#ffedb912';
    g.fillRect(x, y, rand() ** 5 * (scuffed ? 20 : 4) + 0.7, scuffed ? 1.9 : 1);
  }
}

// Use the same shaft and head as the release mark, on the key and on the panel.
function point(g, x, y, direction, size, ink) {
  g.save();
  g.translate(x, y);
  g.rotate(direction);
  paint(g, 'rise', -size / 2, -size / 2, size, ink);
  g.restore();
}

const up = 0, right = Math.PI / 2, down = Math.PI, left = -Math.PI / 2;
const arrows = [left, up, down, right], horizontal = [left, right];
const back = '#111819';

function controls(g, draw) {
  const face = (x, key, ink, y = 505) => {
    plate(g, x, y, 38, 34, 5, ink);
    type(g, key, x + 19, y + 18, 25, back, 'center');
  };
  // This key is still down. Letting go lifts the cover and returns to the room.
  face(103, 'E', mint, 502);
  plate(g, 103, 539, 38, 5, 1, mint);
  type(g, 'Hold', 151, 523, 22, mint);
  type(g, '+', 224, 522, 30, INK.bone, 'center');
  paint(g, 'steer', 242, 497, 49, INK.bone, back);
  type(g, '/', 308, 523, 26, INK.dust, 'center');
  const release = draw ? 535 : 681;
  face(release, 'E', INK.bone);
  point(g, release + 54, 521, up, 30, INK.bone);
  type(g, 'Release', release + 75, 523, 20, INK.bone);
  arrow(g, release + 165, 522, 0, 8, INK.bone);
  paint(g, 'eye', release + 182, 502, 40, INK.bone, back);
  if (draw) {
    face(784, 'R', INK.bone);
    arrow(g, 839, 522, 0, 8, INK.bone);
    paint(g, 'spray', 857, 503, 38, mint, back);
  }
}

// Show one pull at a time. A diagonal cannot round a corner. Free movements
// across a seam or a patch bay keep all four keys available.
function arrowKeys(g, work, dial, free) {
  const target = work.track[work.stop + 1];
  const dx = target.x - work.x;
  const keys = dial ? horizontal : arrows;
  let next;
  if (dial) {
    if (Math.abs(dx) > target.z) next = dx > 0 ? right : left;
  } else if (!free) {
    next = dx ? (dx > 0 ? right : left) : (target.z > work.z ? up : down);
  }
  for (const [i, direction] of keys.entries()) {
    const x = 330 + i * 44;
    const active = next === direction;
    const y = active ? 501 : 505;
    plate(g, x, y, 38, 34, 5, active ? amber : INK.bone);
    if (active) plate(g, x, 539, 38, 5, 1, amber);
    point(g, x + 19, y + 17, direction, 29, back);
  }
  return next;
}

function housing(g, title, part, seed, sign, draw) {
  g.clearRect(0, 0, WIDTH, HEIGHT);
  plate(g, 16, 18, 968, 564, 45, '#0c1011');
  plate(g, 18, 9, 964, 560, 43, wash(g, 0, 9, 0, 569, '#b6af94', '#3e494b', '#222625', '#6e6456'));
  plate(g, 23, 16, 954, 547, 40, wash(g, 198, 10, 553, 532, '#4e5c5e', '#323b3d', '#242b2c'));
  for (const x of [34, 935]) {
    plate(g, x, 91, 31, 409, 9, '#090f12');
    for (let y = 105; y < 488; y += 19) {
      plate(g, x + 2, y, 27, 12, 3, wash(g, 0, y, 0, y + 12, '#5c6361', '#343836', '#212324'));
    }
  }
  plate(g, 72, 99, 856, 389, 22, '#131614');
  plate(g, 74, 101, 852, 381, 20, wash(g, 20, 104, 80, 485, '#eed393', '#4b3625', '#130f0b'));
  plate(g, 78, 106, 844, 372, 17, wash(g, 89, 105, 538, 550, '#827969', '#5b554b', '#3c3833'));
  for (const x of [50, 950]) for (const y of [62, 522]) screw(g, x, y, 10);
  for (const x of [102, 898]) for (const y of [130, 454]) screw(g, x, y, 7);
  // A recessed strip of hazard paint runs down the edge of the equipment.
  for (const x of [90, 892]) {
    g.fillStyle = '#201e19';
    g.fillRect(x, 158, 18, 268);
    for (let y = 159; y < 411; y += 26) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 18, y + 12);
      g.lineTo(x + 18, y + 25);
      g.lineTo(x, y + 13);
      g.fillStyle = '#daa13c';
      g.fill();
    }
  }
  patina(g, seed);
  g.shadowColor = '#100f11';
  g.shadowOffsetY = 2;
  paint(g, sign, 90, 42, 39, SIGN_INK[sign] ?? INK.bone, '#31393a');
  type(g, title, 142, 62, 33, '#fff3da');
  type(g, part.toUpperCase(), 620, 63, 18, '#cdc6b6', 'right');
  g.shadowOffsetY = 0;
  plate(g, 650, 41, 263, 41, 6, '#616967');
  plate(g, 650, 39, 263, 41, 6, '#101516');
  plate(g, 85, 500, 830, 48, 7, '#59605a');
  plate(g, 85, 498, 830, 48, 7, '#111819');
  controls(g, draw);
}

function rail(g, points, thickness, stroke, offset = 0) {
  g.beginPath();
  for (const p of points) g.lineTo(px(p), py(p) + offset);
  g.strokeStyle = stroke;
  g.lineWidth = thickness;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.stroke();
}

function keyway(g, track, returning) {
  rail(g, track, 73, '#e5d0a572', 3);
  rail(g, track, 71, '#1a1814');
  rail(g, track, 66, wash(g, 60, 120, 212, 420, '#e0cfad', '#84765e', '#b5a485', '#645640'));
  rail(g, track, 53, '#1e1913', -2);
  rail(g, track, 48, '#090d0c');
  rail(g, track, 27, '#1d2220', 3);
  rail(g, track, 5, '#080c0c');
  for (const p of track) {
    circle(g, px(p), py(p), 16, '#080b0b');
    circle(g, px(p), py(p), 9, '#535b54');
    circle(g, px(p), py(p), 6, '#191e1c');
  }
  const end = track.at(-1), x = px(end), y = py(end);
  circle(g, x, y, 41, '#161814');
  circle(g, x, y, 37, '#566c5d');
  circle(g, x, y, 33, '#112520');
  g.strokeStyle = mint;
  if (returning) {
    g.fillStyle = mint;
    g.beginPath();
    g.moveTo(x + 3, y - 23);
    g.lineTo(x - 15, y + 3);
    g.lineTo(x - 2, y + 3);
    g.lineTo(x - 6, y + 22);
    g.lineTo(x + 15, y - 5);
    g.lineTo(x + 1, y - 5);
    g.closePath();
    g.fill();
    type(g, 'POWER', x, y + (end.z > 0 ? 61 : -60), 17, '#e3fcea', 'center');
    return;
  }
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(x - 10, y + 2);
  g.lineTo(x - 10, y - 10);
  g.arc(x, y - 10, 10, Math.PI, 0);
  g.stroke();
  plate(g, x - 15, y, 30, 19, 3, mint);
  circle(g, x, y + 9, 4, '#162922');
  type(g, 'OPEN', x, y + (end.z > 0 ? 61 : -60), 17, '#e3fcea', 'center');
}

function arrow(g, x, y, angle, size, colour) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(size, size);
  g.beginPath();
  g.moveTo(-0.6, -1);
  g.lineTo(0.5, 0);
  g.lineTo(-0.6, 1);
  g.strokeStyle = colour;
  g.lineWidth = 0.45;
  g.lineCap = 'square';
  g.stroke();
  g.restore();
}

function drawBolt(g, work) {
  const { track, stop } = work;
  const x = px(work), y = py(work);
  const target = track[stop + 1];
  const dx = px(target) - x, dy = py(target) - y;
  const angle = Math.atan2(dy, dx);
  rail(g, [...track.slice(0, stop + 1), work], 8, '#6fbc9d');
  for (let i = 0; i <= stop; i++) circle(g, px(track[i]), py(track[i]), 7, mint);
  const length = Math.hypot(dx, dy);
  for (let d = 70; d < length - 47; d += 32) {
    arrow(g, x + d * dx / length, y + d * dy / length, angle, 9, amber);
  }
  // Ridged pull, with a deeply recessed direction mark.
  g.save();
  g.shadowColor = '#0e0807cc';
  g.shadowOffsetY = 11;
  g.shadowBlur = 12;
  circle(g, x, y, 49, '#181810');
  g.restore();
  circle(g, x, y, 47, wash(g, x, y - 46, x, y + 45, '#fff1b1', '#bd751f', '#543314'));
  circle(g, x, y - 3, 43, '#281707');
  for (let i = 0; i < 28; i++) {
    const a = i * Math.PI / 14;
    circle(g, x + Math.cos(a) * 40, y - 3 + Math.sin(a) * 40, 3.8, '#daa344');
  }
  circle(g, x, y - 5, 38, wash(g, x, y - 45, x, y + 35, '#fff089', '#ffa11c', '#c9570b'));
  circle(g, x, y - 4, 31, '#ffcf63');
  circle(g, x, y - 6, 30, '#231c13');
  arrow(g, x + Math.cos(angle) * 6, y - 6 + Math.sin(angle) * 6, angle, 14, '#ffcf55');
  arrow(g, x - Math.cos(angle) * 8, y - 6 - Math.sin(angle) * 8, angle, 14, '#ffcf55');
}

// A moving-coil meter. The pivot sits low enough to keep the needle out of the instruction window.
const needleAngle = (reading) => reading * 1.25 - Math.PI / 2;

function dialFace(g, notch) {
  plate(g, 122, 122, 756, 345, 22, '#b19f7d');
  plate(g, 122, 119, 756, 345, 22, '#100f0e');
  plate(g, 127, 124, 746, 331, 19, wash(g, 500, 124, 500, 455, '#2e3333', '#4f5554', '#77786c'));
  plate(g, 137, 135, 726, 311, 15, wash(g, 0, 135, 0, 446, '#938163', '#fff3ca', '#e0ca9e', '#b4a781'));
  g.save();
  g.translate(500, 412);
  function arc(radius, a, b, width, colour) {
    g.beginPath();
    g.arc(0, 0, radius, needleAngle(a), needleAngle(b));
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.stroke();
  }
  g.lineCap = 'butt';
  arc(256, -1, 1, 6, '#37382e');
  for (const side of [-1, 1]) arc(249, side < 0 ? -1 : 0.94, side < 0 ? -0.94 : 1, 20, '#a73e27');
  for (let i = -40; i <= 40; i++) {
    const value = i / 40;
    g.save();
    g.rotate(needleAngle(value));
    g.fillStyle = '#383832';
    g.fillRect(255, -1.3, i % 5 === 0 ? -24 : -10, i % 5 === 0 ? 4 : 2);
    g.restore();
  }
  const lo = notch.x - notch.z, hi = notch.x + notch.z;
  arc(225, lo, hi, 77, '#17412f');
  arc(225, lo, hi, 69, '#329969');
  for (let i = 1; i < 9; i++) {
    g.save();
    g.rotate(needleAngle(lo + (hi - lo) * i / 9));
    g.fillStyle = '#a4edb880';
    g.transform(1, 0.18, 0, 1, 0, -40);
    g.fillRect(192, -2, 66, 4);
    g.restore();
  }
  arc(178, lo, hi, 6, '#17412f');
  for (const n of [-1, 0, 1]) {
    const a = needleAngle(n);
    type(g, n < 0 ? '−' : n > 0 ? '+' : '0', Math.cos(a) * 207, Math.sin(a) * 207, 26, '#484534', 'center');
  }
  g.restore();
  for (const x of [162, 838]) screw(g, x, 160, 8);
  plate(g, 155, 375, 207, 53, 5, '#322f29');
  plate(g, 638, 375, 207, 53, 5, '#322f29');
  paint(g, 'target', 192, 380, 43, INK.bone);
  arrow(g, 265, 401, 0, 9, INK.bone);
}

// The fill is measured by the simulation, so slipping off a contact or
// scrubbing a film also moves the ring back.
function contactRing(g, x, y, radius, progress) {
  if (progress <= 0) return;
  g.beginPath();
  g.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + Math.min(1, progress) * Math.PI * 2);
  g.lineWidth = 5;
  g.strokeStyle = mint;
  g.stroke();
}

function drawNeedle(g, work, direction) {
  const notch = work.track[work.stop + 1];
  const matched = direction === undefined;
  const angle = needleAngle(work.x);
  g.save();
  g.translate(500, 412);
  g.rotate(angle);
  g.shadowColor = '#25170b88';
  g.shadowBlur = 5;
  g.shadowOffsetY = 6;
  g.beginPath();
  g.moveTo(-18, -8);
  g.lineTo(254, -3);
  g.lineTo(265, 0);
  g.lineTo(254, 3);
  g.lineTo(-18, 8);
  g.closePath();
  g.fillStyle = '#b82817';
  g.fill();
  g.shadowColor = 'transparent';
  g.fillStyle = '#ffab72';
  g.fillRect(20, -3, 231, 2);
  g.restore();
  const target = needleAngle(notch.x);
  const x = 500 + 141 * Math.cos(target), y = 412 + 141 * Math.sin(target);
  circle(g, x, y, 26, '#17412f');
  paint(g, 'wait', x - 21, y - 21, 42, matched ? mint : '#e0fce1');
  contactRing(g, x, y, 24, work.z);
  circle(g, 500, 416, 36, '#30221990');
  circle(g, 500, 412, 34, '#211e19');
  circle(g, 500, 412, 30, wash(g, 480, 392, 526, 426, '#afaa95', '#5b5d58', '#282a27'));
  screw(g, 500, 412, 11);
  circle(g, 319, 401, 17, '#100f0b');
  if (matched) {
    g.save();
    g.shadowColor = mint;
    g.shadowBlur = 18;
    circle(g, 319, 401, 12, mint);
    g.restore();
    g.fillStyle = mint;
    g.fillRect(645, 418, 193 * work.z, 4);
  } else circle(g, 319, 401, 12, '#485446');
  circle(g, 316, 397, 4, '#ffffff66');
  if (matched) {
    paint(g, 'wait', 648, 380, 39, mint);
    type(g, 'Hold still', 760, 401, 24, mint, 'center');
  } else {
    point(g, 742, 401, direction, 48, amber);
  }
}

/** Where a loose lead hangs. `LEAD_GAP` in core/src/work.rs. */
const LEAD_GAP = 0.19;
const lead = (i, n) => ({ x: -0.67, z: ((n - 1) / 2 - i) * LEAD_GAP });

// A service patch bay. Socket numbers carry the routing even in low light.
function patchBay(g, work) {
  const targets = work.track.slice(1);
  const n = targets.length;
  plate(g, 116, 120, 768, 342, 14, '#171d1c');
  plate(g, 121, 124, 758, 332, 12, wash(g, 0, 124, 0, 456, '#4b5550', '#242c2b', '#3e4540'));
  plate(g, 138, 137, 724, 306, 9, '#171e1d');
  for (const x of [151, 849]) for (const y of [150, 430]) screw(g, x, y, 6);
  for (let i = 0; i < targets.length; i++) {
    const source = lead(i, n);
    const target = targets[i];
    const y1 = py(source), y2 = py(target);
    const complete = i < work.stop;
    if (complete) patchCable(g, px(source), y1, px(target), y2, '#829e85');
    patchSocket(g, px(source), y1, i + 1, complete, false);
    patchSocket(g, px(target), y2, i + 1, complete, i === work.stop);
  }
}

function patchCable(g, x1, y1, x2, y2, colour) {
  const sag = Math.min(48, Math.abs(x2 - x1) * 0.12);
  for (const [width, stroke, offset] of [[22, '#090d0d', 4], [17, colour, 0], [3, '#c4d0b080', -4]]) {
    g.beginPath();
    g.moveTo(x1, y1 + offset);
    g.bezierCurveTo(x1 + 75, y1 + sag + offset, x2 - 75, y2 + sag + offset, x2, y2 + offset);
    g.lineWidth = width;
    g.lineCap = 'round';
    g.strokeStyle = stroke;
    g.stroke();
  }
}

function patchSocket(g, x, y, number, complete, active) {
  circle(g, x, y + 3, 37, '#080c0c');
  circle(g, x, y, 34, wash(g, x, y - 34, x, y + 34, '#a7aa94', '#58635a', '#282f2d'));
  circle(g, x, y, 26, '#101716');
  circle(g, x, y, 20, complete ? '#759e7e' : '#303b37');
  circle(g, x, y, 15, '#121a18');
  if (complete) paint(g, 'clear', x - 13, y - 13, 26, mint);
  else type(g, String(number), x, y, 25, '#f6e7c1', 'center');
  if (active) {
    g.beginPath();
    g.arc(x, y, 43, 0, Math.PI * 2);
    g.lineWidth = 4;
    g.setLineDash([8, 6]);
    g.strokeStyle = amber;
    g.stroke();
    g.setLineDash([]);
  }
}

function drawPatchLead(g, work, hand, tool, bite) {
  const targets = work.track.slice(1);
  if (work.stop >= targets.length) return;
  const source = lead(work.stop, targets.length);
  const x = px(work), y = py(work);
  patchCable(g, px(source), py(source), x, y, '#c2964c');
  patchSocket(g, px(source), py(source), work.stop + 1, false, false);
  const target = targets[work.stop];
  const dx = px(target) - x, dy = py(target) - y;
  const distance = Math.hypot(dx, dy);
  reachIn(g, hand, work, bite, tool);
  if (distance > 120) {
    // Broken amber is the way to pull. A connected cable is solid.
    g.save();
    g.translate(x, y);
    g.rotate(Math.atan2(dy, dx));
    g.shadowColor = '#070b0b';
    g.shadowBlur = 4;
    g.beginPath();
    g.setLineDash([4, 13]);
    g.strokeStyle = amber;
    g.lineWidth = 4;
    g.moveTo(36, 0);
    g.lineTo(distance - 84, 0);
    g.stroke();
    g.setLineDash([]);
    arrow(g, distance - 67, 0, 0, 10, amber);
    g.restore();
  }
  // The loose plug is centered on the simulation's moving point.
  g.save();
  g.translate(x, y);
  g.shadowColor = '#000b';
  g.shadowBlur = 10;
  g.shadowOffsetY = 5;
  circle(g, 0, 0, 28, '#111816');
  circle(g, 0, 0, 24, wash(g, 0, -24, 0, 24, '#e4c77d', '#a6712d', '#563d20'));
  circle(g, 0, 0, 19, '#252b25');
  if (distance === 0) {
    paint(g, 'wait', -17, -17, 34, mint);
    contactRing(g, 0, 0, 33, bite);
  } else type(g, String(work.stop + 1), 0, 0, 25, '#ffe9b6', 'center');
  g.restore();
}

const splices = (job) => job === JOB.repair || job === JOB.rebuild || job === JOB.assemble;

// One column per grip. The crimper crosses two levers behind one pin.
// Contact time closes both jaws on the same plug, even in a paused film.
function drawTool(g, image, tool, work, bite) {
  const [x, y] = tool.tip;
  g.translate(px(work), py(work));
  if (tool.pin) {
    g.rotate(work.x * (0.73 - work.z * 1.34));
    g.scale(0.7, 0.7);
    g.translate(0, tool.pin - y);
    const spread = 0.12 - bite * 0.2;
    for (let i = 0; i < 2; i++) {
      g.save();
      g.rotate(i ? -spread : spread);
      g.drawImage(image, (tool.column + i) * 512, 0, 512, 640, -x, -tool.pin, 512, 640);
      g.restore();
    }
    return;
  }
  if (work.job === JOB.mine) {
    g.translate(0, (1 - bite) * 6);
    g.rotate(0.22 * work.x);
    g.scale(0.74, 0.74);
  } else {
    g.rotate(-0.13 + 0.12 * work.x + bite * 0.4);
    g.scale(0.75, 0.75);
  }
  g.drawImage(image, tool.column * 512, 0, 512, 640, -x, -y, 512, 640);
}

// Orthographic views of the actual kit. Keep the hand inside the recess,
// clear of the instructions and the progress lights on the outside frame.
function reachIn(g, image, work, bite, tool) {
  if (!image.naturalWidth) return;
  const mining = work.job === JOB.mine;
  const latch = work.job === JOB.search || work.job === JOB.seat;
  g.save();
  g.beginPath();
  g.roundRect(79, 107, 842, 370, 16);
  g.clip();
  g.shadowOffsetY = 9;
  g.shadowBlur = 15;
  g.shadowColor = '#070a0bd4';
  if (tool) {
    drawTool(g, image, tool, work, bite);
  } else if (mining) {
    const wind = Math.sin(Math.min(1, bite * 1.85) * Math.PI / 2);
    // Bite resets on the hit. Reach the rock just before that last tick.
    const cut = Math.min(1, Math.max(0, (bite - 0.51) / 0.39)) ** 2;
    const lift = (1 - cut) * (1 + wind);
    // At the far right the haft has to cross the body to fit in the seam.
    const across = Math.min(0.70, Math.max(0, work.x) ** 2 * 1.8);
    g.translate(px(work) + (42 - 35 * across) * lift, py(work) - 34 * lift);
    g.rotate(-0.28 + 0.22 * lift + across);
    g.scale(0.67, 0.67);
    // The point of the pick is at (587, 72) in the tool plate.
    g.drawImage(image, 512, 0, 512, 640, -75, -72, 512, 640);
  } else {
    if (splices(work.job)) {
      g.translate(px(work), py(work));
      g.rotate(-0.46 + work.x * 0.23);
      g.scale(0.75, 0.75);
      g.drawImage(image, 0, 0, 512, 640, -234, -95, 512, 640);
    } else if (latch) {
      g.translate(px(work), py(work));
      g.rotate(-0.64 - work.x * 0.22 + work.z * 0.26);
      g.scale(0.79, 0.79);
      g.drawImage(image, 0, 0, 512, 640, -246, -68, 512, 640);
    } else {
      g.translate(500, 408);
      g.rotate(-0.54 + 0.62 * work.x);
      g.scale(0.74, 0.74);
      g.drawImage(image, 0, 0, 512, 640, -246, -104, 512, 640);
    }
  }
  g.restore();
}

// The picture is the fixture in the mine. Read the same two status stamps
// used in the guide and First shift, even when the captions are covered.
const wheels = {
  valve: { title: 'Shut the valve', sign: 'valve', model: 'valve', before: 'leaking', after: 'shut' },
  isolate: { title: 'Cut off the short', sign: 'power', model: 'socket', before: 'short', after: 'isolated' },
  fit: { title: 'Fit the collar', sign: 'collar', model: 'collar' },
};

function wheelPlate(g, action, picture) {
  plate(g, 145, 183, 166, 219, 13, '#aa9679');
  plate(g, 145, 180, 166, 219, 13, '#201d17');
  plate(g, 150, 185, 156, 209, 10, back);
  if (picture.naturalWidth) g.drawImage(picture, 159, 187, 138, 138);
  else paint(g, action.sign, 176, 202, 104, SIGN_INK[action.sign], back);
  g.fillStyle = '#454a44';
  g.fillRect(167, 326, 122, 2);
  if (action.before) {
    const [, mark, ink] = examples[action.after];
    const [, from, colour] = examples[action.before];
    paint(g, from, 161, 337, 46, colour, back);
    arrow(g, 228, 360, 0, 9, INK.bone);
    paint(g, mark, 248, 337, 46, ink, back);
  } else {
    type(g, '+', 202, 362, 37, INK.bone, 'center');
    paint(g, 'valve', 231, 337, 46, INK.mist, back);
  }
}

// Extend the last strip of cloth to the lip of the recess, even at the top
// of the arc. Both grip plates end on the straight part of the sleeve.
function grip(g, image, column, x, y) {
  g.drawImage(image, column * 512, 620, 512, 20, -x, 620 - y, 512, 340);
  g.drawImage(image, column * 512, 0, 512, 640, -x, -y, 512, 640);
}

// The square work track drives a circular grip. The bright arc marks the
// quarter-turn currently being worked, regardless of its starting corner.
function drawValve(g, work, image, tool, direction) {
  const electric = work.what === STATION.receptacle;
  const rim = electric ? '#bf4332' : '#bd7936';
  const edge = electric ? '#ff8e64' : '#f0bd72';
  const cx = 500, cy = 291, radius = 133;
  const angle = Math.atan2(-work.z, work.x);
  const start = work.track[work.stop];
  const startAngle = Math.atan2(-start.z, start.x);
  const x = cx + Math.cos(angle) * radius, y = cy + Math.sin(angle) * radius;

  circle(g, cx, cy + 8, 166, '#100d0a');
  circle(g, cx, cy, 163, wash(g, cx, 125, cx, 455, '#c2a575', '#584b39', '#282822'));
  circle(g, cx, cy, 150, '#202623');
  circle(g, cx, cy, 145, wash(g, cx, 146, cx, 436, '#4b5146', '#242b28', '#3a3b30'));
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    screw(g, cx + Math.cos(a) * 155, cy + Math.sin(a) * 155, 5);
  }
  // The active sweep sits beneath the moving wheel and its glove.
  g.beginPath();
  g.arc(cx, cy, 151, startAngle, startAngle + Math.PI / 2);
  g.strokeStyle = '#ffbc4a';
  g.lineWidth = 6;
  g.stroke();

  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  g.shadowColor = '#080907bb';
  g.shadowBlur = 10;
  g.shadowOffsetY = 7;
  g.lineCap = 'round';
  const spokes = electric ? 4 : 6;
  for (let i = 0; i < spokes; i++) {
    const a = i * 2 * Math.PI / spokes;
    g.beginPath();
    g.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
    g.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    g.lineWidth = 24;
    g.strokeStyle = '#49301a';
    g.stroke();
    g.lineWidth = 14;
    g.strokeStyle = rim;
    g.stroke();
  }
  g.beginPath();
  g.arc(0, 0, radius, 0, Math.PI * 2);
  g.lineWidth = 25;
  g.strokeStyle = '#402a1b';
  g.stroke();
  g.shadowColor = 'transparent';
  g.lineWidth = 16;
  g.strokeStyle = rim;
  g.stroke();
  g.lineWidth = 4;
  g.strokeStyle = edge;
  g.stroke();
  circle(g, 0, 0, 39, '#362519');
  circle(g, 0, 0, 33, wash(g, 0, -33, 0, 33, '#f2c683', '#a35d29', '#56321c'));
  circle(g, 0, 0, 22, '#34312a');
  if (!electric) screw(g, 0, 0, 12);
  g.restore();
  if (electric) paint(g, 'power', cx - 21, cy - 21, 42, INK.lamp);

  if (image.naturalWidth) {
    g.save();
    g.beginPath();
    g.roundRect(79, 107, 842, 370, 16);
    g.clip();
    g.shadowColor = '#070a0bd4';
    g.shadowOffsetY = 9;
    g.shadowBlur = 15;
    if (tool) {
      // A ratchet grips the hub, returning to its start at each click.
      const turn = (angle - startAngle + Math.PI * 2) % (Math.PI * 2);
      g.translate(cx, cy);
      g.rotate(turn - 0.63);
      g.scale(0.54, 0.54);
      grip(g, image, tool.column, ...tool.tip);
    } else {
      g.translate(x, y);
      g.rotate(-0.44 + (x - cx) / radius * 0.40);
      g.scale(0.74, 0.74);
      grip(g, image, 0, 256, 174);
    }
    g.restore();
  }
  // Keep the key above the sleeve throughout the turn.
  plate(g, 692, 198, 156, 189, 13, '#aa9679');
  plate(g, 692, 195, 156, 189, 13, '#201d17');
  plate(g, 697, 200, 146, 179, 10, back);
  plate(g, 714, 221, 112, 103, 13, '#8a4919');
  plate(g, 714, 214, 112, 103, 13, amber);
  point(g, 770, 265, direction, 91, back);
  type(g, `${work.stop} / ${work.track.length - 1}`, 770, 353, 30, mint, 'center');
}

export class Mechanism {
  constructor(canvas) {
    this.canvas = canvas;
    const load = (name) => {
      const image = new Image();
      image.onload = () => { this.key = null; };
      image.src = 'assets/' + name + '.webp';
      return image;
    };
    this.hands = load('hands');
    this.tools = load('workshop');
    this.pictures = {};
    for (const { model } of Object.values(wheels)) this.pictures[model] = load('item-' + model);
    this.back = document.createElement('canvas');
    for (const c of [canvas, this.back]) {
      c.width = WIDTH * 1.5;
      c.height = HEIGHT * 1.5;
      c.getContext('2d').scale(1.5, 1.5);
    }
  }

  draw(work, part, canDraw, kit) {
    const { job } = work;
    const returning = job === JOB.seat;
    const latch = job === JOB.search || returning;
    const mine = job === JOB.mine;
    const patch = splices(job);
    const valve = job === JOB.seal || job === JOB.fit;
    const active = patch || valve ? inUse({ job, kit }) : mine && kit === KIT.drill ? kit : KIT.none;
    const tool = active && miniatures.workshop[gear[active].icon];
    const image = tool ? this.tools : this.hands;
    const steps = work.track.length - 1;
    const bite = mine || patch ? work.track[0].z : 0;
    const notch = work.track[work.stop + 1];
    // A prop handle can move to a new room and return with a different lid.
    let key = [part, job, work.id, work.stop, notch.x, notch.z].join('/');
    if (latch || valve) key = [part, job, work.id, work.what, work.stop, ...work.track.map((p) => p.x + ',' + p.z)].join('/');
    if (mine || patch) key = [part, job, work.id, work.stop, ...work.track.slice(1).map((p) => p.x + ',' + p.z)].join('/');
    key += canDraw ? '-draw' : '';
    if (tool) key += '-' + tool.column;
    if (this.key === key && this.x === work.x && this.z === work.z && this.bite === bite) return;
    if (this.key !== key) {
      const bg = this.back.getContext('2d');
      if (latch) {
        housing(bg, returning ? 'Slide the cell back' : 'Slide the bolt', part, work.id, returning ? 'cell' : 'bolt', canDraw);
        keyway(bg, work.track, returning);
      } else if (valve) {
        const action = job === JOB.fit ? wheels.fit : work.what === STATION.receptacle ? wheels.isolate : wheels.valve;
        housing(bg, action.title, part, work.id, action.sign, canDraw);
        wheelPlate(bg, action, this.pictures[action.model]);
      } else if (mine) {
        housing(bg, tool ? 'Drill the gold' : 'Aim at the gold', part, work.id, 'seam', canDraw);
        const points = work.track.slice(1).map((p) => [px(p), py(p)]);
        seam(bg, points, work.stop, grain(work.id));
      } else if (patch) {
        housing(bg, { [JOB.repair]: 'Mend it', [JOB.rebuild]: 'Mend the tool', [JOB.assemble]: 'Make a repair kit' }[job], part, work.id, active === KIT.crimper ? 'crimper' : 'wrench', canDraw);
        patchBay(bg, work);
      } else {
        housing(bg, 'Steady in green', part, work.id, job === JOB.callLift ? 'call' : 'spray', canDraw);
        dialFace(bg, notch);
      }
      this.key = key;
    }
    const g = this.canvas.getContext('2d');
    this.x = work.x;
    this.z = work.z;
    this.bite = bite;
    g.clearRect(0, 0, WIDTH, HEIGHT);
    g.drawImage(this.back, 0, 0, WIDTH, HEIGHT);
    const dial = job === JOB.callLift || job === JOB.resupply;
    const direction = arrowKeys(g, work, dial, mine || patch);
    const spacing = 240 / steps;
    const partial = mine || patch ? bite : latch || valve ? 0 : work.z;
    for (let i = 0; i < steps; i++) {
      const colour = i < work.stop ? mint : i === work.stop ? amber : '#343b3a';
      const x = 664 + i * spacing;
      plate(g, x, 51, spacing - 5, 17, 2, colour);
      if (i === work.stop && partial > 0) plate(g, x, 51, (spacing - 5) * partial, 17, 2, mint);
    }
    if (valve) {
      drawValve(g, work, image, tool, direction);
      return;
    }
    if (patch) {
      drawPatchLead(g, work, image, tool, bite);
      return;
    }
    if (latch) drawBolt(g, work);
    else if (!mine) drawNeedle(g, work, direction);
    reachIn(g, image, work, bite, tool);
    if (mine) pick(g, px(work), py(work), bite, px(notch), py(notch), work.track[0].x * scale);
  }
}
