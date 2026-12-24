// The lamp picks out facets in the rock. Only the current pocket is bright enough to strike.
const turn = Math.PI * 2;

function facet(g, points, shade) {
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.closePath();
  g.fillStyle = shade;
  g.fill();
}

function rock(g, rand) {
  // Broken rows of slate, with a glancing highlight along the upper cleavage.
  let row;
  for (let y = 54; y < 566; y += 46) {
    const next = Array.from({ length: 16 }, (_, i) => [22 + i * 68 + rand() * 51, y + rand() * 42]);
    if (row) for (let i = 1; i < row.length; i++) {
      const a = row[i - 1], b = row[i], c = next[i], d = next[i - 1];
      const shade = 12 + rand() * 13;
      facet(g, [a, b, c], `hsl(208 8% ${shade}%)`);
      facet(g, [a, c, d], `hsl(217 11% ${shade * 0.7}%)`);
      facet(g, [a, b, [a[0] + 14, a[1] + 7]], '#d7e0df16');
    }
    row = next;
  }
  for (let i = 0; i < 3200; i++) {
    g.fillStyle = i % 2 === 0 ? '#0003' : '#e9d6b318';
    g.fillRect(117 + rand() * 766, 115 + rand() * 353, 1 + rand() ** 4 * 8, 1.5);
  }
  const shadow = g.createRadialGradient(493, 232, 34, 500, 290, 412);
  shadow.addColorStop(0, '#d6cbba17');
  shadow.addColorStop(1, '#020810c9');
  g.fillStyle = shadow;
  g.fillRect(117, 115, 766, 353);
}

function fracture(g, rand, a, b, lit) {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 14);
  g.beginPath();
  g.moveTo(...a);
  for (let i = 1; i < steps; i++) {
    const x = a[0] + (b[0] - a[0]) * i / steps, y = a[1] + (b[1] - a[1]) * i / steps;
    g.lineTo(x + rand() * 14 - 7, y + rand() * 22 - 11);
  }
  g.lineTo(...b);
  g.strokeStyle = '#100f0d';
  g.lineWidth = 7;
  g.stroke();
  g.strokeStyle = lit ? '#eda737' : '#705033';
  g.lineWidth = 1.8;
  g.stroke();
}

function crystal(g, x, y, angle, scale, gold) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(scale, scale);
  const tip = [1, -37], a = [-19, -18], b = [-6, -10], c = [16, -19];
  const low = [9, 26];
  facet(g, [a, tip, b], gold ? '#fffceb' : '#ae9473');
  facet(g, [tip, c, b], gold ? '#fff37e' : '#70583c');
  facet(g, [a, b, low, [-12, 18]], gold ? '#ffc629' : '#795329');
  facet(g, [b, c, [20, 12], low], gold ? '#ca5f0e' : '#4c3525');
  facet(g, [b, c, low], gold ? '#ff941d' : '#613e1f');
  facet(g, [a, [-14, -16], [-12, 17]], gold ? '#fffbb6' : '#ae7542');
  g.restore();
}

export function seam(g, points, stop, rand) {
  g.save();
  g.beginPath();
  g.roundRect(117, 115, 766, 353, 15);
  g.clip();
  rock(g, rand);
  for (let i = 1; i < points.length; i++) fracture(g, rand, points[i - 1], points[i], i <= stop);
  points.forEach(([x, y], i) => {
    const active = i === stop;
    for (let k = 0; k < 6; k++) {
      const a = k * turn / 6 + rand() * 0.7, d = 65 + rand() * 66;
      fracture(g, rand, [x, y], [x + Math.cos(a) * d, y + Math.sin(a) * d], active && k % 2 === 0);
    }
    const pool = g.createRadialGradient(x, y, 9, x, y, active ? 109 : 67);
    pool.addColorStop(0, active ? '#ffdf3d' : '#080709');
    pool.addColorStop(1, active ? '#ff860000' : '#0a060300');
    g.fillStyle = pool;
    g.fillRect(x - 110, y - 110, 220, 220);
    if (i < stop) {
      for (let k = 0; k < 7; k++) {
        const a = k * turn / 7;
        crystal(g, x + 38 * Math.cos(a), y + 34 * Math.sin(a), a, 0.26, false);
      }
      return;
    }
    crystal(g, x - 21, y + 6, -0.67, 0.86, active);
    crystal(g, x + 26, y + 5, 0.98, 0.74, active);
    crystal(g, x + 1, y - 4, 0.19, 1.17, active);
  });
  g.restore();
}

export function pick(g, x, y, bite, targetX, targetY, radius) {
  g.save();
  // Keep the sight on the next crystal even when the sleeve passes over it.
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    const start = (k + 0.2) * turn / 4;
    g.moveTo(targetX + Math.cos(start) * radius, targetY + Math.sin(start) * radius);
    g.arc(targetX, targetY, radius, start, (k + 0.8) * turn / 4);
  }
  g.strokeStyle = '#fff7b5';
  g.lineWidth = 4;
  g.stroke();
  g.translate(x, y);
  const hot = bite > 0;
  if (hot) {
    // A fan of chips drawn from the actual depth of the blow.
    for (let i = 0; i < 19; i++) {
      const a = i * 2.4, distance = 26 + (11 * i + bite * 54) % 51;
      const cx = Math.cos(a) * distance, cy = Math.sin(a) * distance;
      g.fillStyle = i % 3 ? '#ffb134' : '#fff7ac';
      g.fillRect(cx, cy, 3, 4);
    }
  }
  g.rotate(bite * 0.78);
  for (const [width, colour] of [[11, '#0a1013'], [5, '#9cffee']]) {
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.beginPath();
    g.arc(0, 0, 25, 0, turn);
    for (let i = 0; i < 4; i++) {
      g.moveTo(14, 0);
      g.lineTo(37, 0);
      g.rotate(turn / 4);
    }
    g.stroke();
  }
  if (hot) {
    g.beginPath();
    g.arc(0, 0, 40, -Math.PI / 2, -Math.PI / 2 + turn * bite);
    g.strokeStyle = '#acffeb';
    g.lineWidth = 6;
    g.stroke();
  }
  g.restore();
}
