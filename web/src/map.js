// The Tab map uses only public fixtures, depleted veins, loose cells and the viewer's own team.
// A cradle is a prop, and one of them may be lying, so none of them is ever marked.
import { LIFT, LIFT_STATE, SIZE, STATION } from './core.js';
import { SECTOR_PAINT } from './gfx/renderer.js';
import { MACHINES, SECTORS } from './regions.js';

const artCache = new WeakMap();
const sectorLabels = [[48, 53.6], [22, 6.6], [74, 6.6], [19, 68.4], [77, 67.4], [48, 37.9]];
// Keep lettering outside the busy lift approaches. The leader ends at the actual station.
const fixtures = {
  [STATION.lift]: ['Lift console', '#ffc05a', 59.5, 71.5],
  [STATION.resupply]: ['Resupply', '#7dffb0', 36.5, 73.5],
};

export function floorPlan(scenery) {
  if (artCache.has(scenery)) return artCache.get(scenery);
  const { gx, gz, tx, tz } = SIZE;
  const art = document.createElement('canvas');
  [art.width, art.height] = [gx, gz];
  const pen = art.getContext('2d'), img = pen.createImageData(gx, gz);
  const colors = SECTOR_PAINT.map((hex) => hex.match(/\w\w/g).map((v) => 24 + parseInt(v, 16) * 0.17).concat(255));
  for (let i = 0; i < gx * gz; i++) {
    const d = scenery.sdf[i];
    if (d <= 0) continue;
    const x = Math.floor(i % gx * tx / gx), z = Math.floor(Math.floor(i / gx) * tz / gz);
    img.data.set(d <= 0.3 ? [190, 182, 160, 255] : (colors[scenery.sectors[z * tx + x]] ?? colors[0]), i * 4);
  }
  pen.putImageData(img, 0, 0);
  artCache.set(scenery, art);
  return art;
}

export function drawMap(canvas, scenery, s, me, actors, name) {
  const g = canvas.getContext('2d'), k = canvas.width / SIZE.width;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(floorPlan(scenery), 0, 0, canvas.width, SIZE.depth * k);
  const dot = (x, z, r, color) => {
    g.fillStyle = color;
    g.beginPath(); g.arc(x * k, z * k, r, 0, 2 * Math.PI); g.fill();
  };
  const labels = [];
  const label = (text, x, z, color, px = 17, movable = false) => {
    g.font = `600 ${px}px Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`;
    g.textAlign = 'center';
    const width = g.measureText(text).width;
    const busy = (y) => labels.some((l) => Math.abs(l.x - x) * k < (l.width + width) / 2 + 5 && Math.abs(l.z - y) * k < px + 4);
    if (movable) {
      const shift = [2.45, -1.65, 4.6, -3.8, 6.75, -5.95].find((dz) => z + dz > 2 && z + dz < SIZE.depth && !busy(z + dz));
      if (shift === undefined) return;
      z += shift;
    }
    labels.push({ x, z, width });
    g.lineWidth = 4; g.strokeStyle = '#050607'; g.strokeText(text, x * k, z * k);
    g.fillStyle = color; g.fillText(text, x * k, z * k);
  };
  const node = (x, z, color) => {
    g.fillStyle = color;
    g.fillRect(x * k - 8, z * k - 8, 16, 16);
    g.fillStyle = '#151619';
    g.fillRect(x * k - 4, z * k - 4, 8, 8);
  };

  const left = (LIFT.x - LIFT.half) * k, top = (LIFT.z - LIFT.half) * k, side = LIFT.half * 2 * k;
  g.strokeStyle = '#ffd55a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(left, top + side); g.lineTo(left, top); g.lineTo(left + side, top); g.lineTo(left + side, top + side); g.stroke();
  if (s.lift !== LIFT_STATE.open) {
    g.setLineDash([5, 3]); g.strokeStyle = '#fff0a0';
    g.beginPath(); g.moveTo(left, top + side); g.lineTo(left + side, top + side); g.stroke(); g.setLineDash([]);
  }
  for (const st of scenery.stations) {
    if (st.what === STATION.machine) {
      const { cell, ran } = s.regions[st.sector];
      node(st.x, st.z, cell && !ran ? SECTOR_PAINT[st.sector] : '#5b574e');
      label(MACHINES[st.sector].name, st.x + (st.x < 48 ? 6 : -6), st.z + 0.7, cell && !ran ? '#e9dfc7' : '#8f897b', 15);
      continue;
    }
    const [text, color, x, z] = fixtures[st.what];
    g.lineWidth = 1.5; g.strokeStyle = color;
    g.beginPath(); g.moveTo(st.x * k, st.z * k); g.lineTo(x * k, z * k + (z > st.z ? -18 : 6)); g.stroke();
    dot(st.x, st.z, 7, color);
    label(st.what === STATION.resupply && !me.mimic ? `${text} · ${s.stock}` : text, x, z, color);
  }
  sectorLabels.forEach(([x, z], i) => {
    const at = s.regions[i], dark = i && !at.cell;
    label(SECTORS[i] + (dark ? ', dark' : i && at.key ? ', unlocked' : ''), x, z, dark ? '#ff7157' : '#e9dfc7', 19);
  });
  scenery.veins.forEach((v, i) => { if (s.veins[i] > 0) dot(v.x, v.z, 6, '#ffae3d'); });
  for (const core of s.loose) dot(core.x, core.z, 7, '#4fb8ff');

  const team = [...actors.values()].filter((a) => a.alive && !a.escaped && a.mimic === me.mimic);
  for (const a of team) {
    if (a.slot !== s.slot) label(name(a), a.x, a.z, '#e9dfc7', 15, true);
  }
  // Keep the viewer's arrow above everyone else's in a crowded lift.
  for (const a of team.sort((a, b) => Number(a.slot === s.slot) - Number(b.slot === s.slot))) {
    g.save(); g.translate(a.x * k, a.z * k); g.rotate(-a.yaw);
    g.fillStyle = a.slot === s.slot ? '#fff' : a.held ? '#ff5a3c' : me.mimic ? '#b78cff' : '#9fd4ff';
    g.beginPath(); g.moveTo(0, -13); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath();
    g.strokeStyle = '#101014'; g.lineWidth = 3; g.stroke(); g.fill(); g.restore();
  }

  g.fillStyle = '#393733'; g.fillRect(38, 807, canvas.width - 76, 1);
  dot(24, 83.1, 6, '#ffae3d'); label('Richium', 29, 83.7, '#e9dfc7');
  dot(41, 83.1, 7, '#4fb8ff'); label('Loose cell', 47.2, 83.7, '#e9dfc7');
  node(61, 83.1, '#d8d3c4'); label('Machine', 67, 83.7, '#e9dfc7');
}
