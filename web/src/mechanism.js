// Close-ups of the hardware under a miner's hands. Only the simulation moves a part.
const WIDTH = 1000, HEIGHT = 590;
const amber = '#ffb340', mint = '#82ffcd';
const px = (p) => 500 + p.x * 414;
const py = (p) => 291 - p.z * 414;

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

// Thin scratches cluster near the edges and around the heavy latch.
function patina(g, seed) {
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 8500; i++) {
    const x = 45 + rand() * 910, y = 39 + rand() * 503;
    const scuffed = Math.min(Math.abs(y - 110), Math.abs(y - 479), Math.abs(x - 82), Math.abs(x - 918)) < 12;
    g.fillStyle = rand() < 0.58 ? '#120c071c' : '#ffedb912';
    g.fillRect(x, y, rand() ** 5 * (scuffed ? 20 : 4) + 0.7, scuffed ? 1.9 : 1);
  }
}

function housing(g, title, part, seed) {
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
  type(g, title, 90, 62, 33, '#fff3da');
  type(g, part.toUpperCase(), 620, 63, 18, '#cdc6b6', 'right');
  g.shadowOffsetY = 0;
  plate(g, 650, 41, 263, 41, 6, '#616967');
  plate(g, 650, 39, 263, 41, 6, '#101516');
  plate(g, 85, 500, 830, 48, 7, '#59605a');
  plate(g, 85, 498, 830, 48, 7, '#111819');
  plate(g, 104, 506, 33, 31, 4, amber);
  type(g, 'E', 120, 523, 21, '#291b0b', 'center');
  type(g, 'Hold', 149, 523, 20, '#ffe7b6');
  type(g, 'Move mouse or arrow keys', 236, 523, 20, '#f4f2df');
  type(g, 'Release E to back out', 891, 523, 18, '#babcb5', 'right');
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

function keyway(g, track) {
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

export class Mechanism {
  constructor(canvas) {
    this.canvas = canvas;
    this.back = document.createElement('canvas');
    for (const c of [canvas, this.back]) {
      c.width = WIDTH * 1.5;
      c.height = HEIGHT * 1.5;
      c.getContext('2d').scale(1.5, 1.5);
    }
  }

  draw(work, part) {
    if (this.id === work.id && this.x === work.x && this.z === work.z) return;
    if (this.id !== work.id) {
      const bg = this.back.getContext('2d');
      housing(bg, 'Slide the bolt', part, work.id);
      keyway(bg, work.track);
      this.id = work.id;
    }
    const g = this.canvas.getContext('2d');
    this.x = work.x;
    this.z = work.z;
    g.clearRect(0, 0, WIDTH, HEIGHT);
    g.drawImage(this.back, 0, 0, WIDTH, HEIGHT);
    const steps = work.track.length - 1;
    const spacing = 240 / steps;
    for (let i = 0; i < steps; i++) {
      const colour = i < work.stop ? mint : i === work.stop ? amber : '#343b3a';
      plate(g, 664 + i * spacing, 51, spacing - 5, 17, 2, colour);
    }
    drawBolt(g, work);
  }
}
