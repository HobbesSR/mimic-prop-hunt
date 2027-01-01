// The Shaft's enamel survey and its public tell-tales. Coordinates are panel pixels.
import { LIFT, LIFT_STATE, SIZE, STATION } from '../core.js';
import { paint } from '../glyphs.js';
import { INK } from '../palette.js';
import { MACHINES, SECTOR_PAINT, placeName } from '../regions.js';
import { reaches, sprayOrder, stoppage, valveNumber } from '../spray-line.js';
import { lettering, valveBadge } from './boards.js';

const PAPER = '#e5dcc3', BLUE = '#253f46', FAINT = '#b8b5a2', DARK = '#12262b';
const plans = new WeakMap();
const at = ({ x, z }) => [68 + z * 12.5, 338 + (x - 48) * 3.0];

function text(g, words, x, y, size, ink = BLUE, width) {
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.font = lettering(size);
  g.fillStyle = ink;
  g.fillText(words, x, y, width);
}

function line(g, points, ink, width = 2, dash = []) {
  g.strokeStyle = ink;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.beginPath();
  points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.stroke();
  g.setLineDash([]);
}

// Floor triangles carry the same rockness as the mine shader. Only constructed
// floor goes into the print. Count shared edges to leave its survey outline.
function survey(scenery) {
  if (plans.has(scenery)) return plans.get(scenery);
  const floor = new Path2D(), edges = new Map(), built = new Set();
  const mesh = scenery.mesh;
  for (let i = 0; i < mesh.length; i += 30) {
    if (mesh[i + 6] !== 0 || Math.max(mesh[i + 7], mesh[i + 17], mesh[i + 27]) > 0.1) continue;
    const points = [0, 10, 20].map(j => ({ x: mesh[i + j], z: mesh[i + j + 2] }));
    const middle = points.reduce((sum, p) => ({ x: sum.x + p.x / 3, z: sum.z + p.z / 3 }), { x: 0, z: 0 });
    built.add(`${Math.floor(middle.x * 2)},${Math.floor(middle.z * 2)}`);
    points.forEach((p, n) => n ? floor.lineTo(...at(p)) : floor.moveTo(...at(p)));
    floor.closePath();
    points.forEach((p, n) => {
      const q = points[(n + 1) % 3];
      const a = `${p.x.toFixed(3)},${p.z.toFixed(3)}`, b = `${q.x.toFixed(3)},${q.z.toFixed(3)}`;
      const key = a < b ? `${a}/${b}` : `${b}/${a}`;
      const old = edges.get(key);
      if (old) old.count++;
      else edges.set(key, { p, q, count: 1 });
    });
  }
  const outline = new Path2D();
  for (const { p, q, count } of edges.values()) if (count === 1) {
    outline.moveTo(...at(p));
    outline.lineTo(...at(q));
  }
  const result = { floor, outline, built };
  plans.set(scenery, result);
  return result;
}

function isBuilt(plan, p) {
  const x = Math.floor(p.x * 2), z = Math.floor(p.z * 2);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    if (plan.built.has(`${x + dx},${z + dz}`)) return true;
  }
  return false;
}

function lamp(g, icon, x, y, live, fault = false, size = 28) {
  g.fillStyle = DARK;
  g.fillRect(x - size / 2 - 3, y - size / 2 - 3, size + 6, size + 6);
  g.strokeStyle = fault ? INK.raw : live ? INK.mist : FAINT;
  g.lineWidth = fault ? 3 : 2;
  g.strokeRect(x - size / 2 - 3, y - size / 2 - 3, size + 6, size + 6);
  paint(g, icon, x - size / 2, y - size / 2, size, live ? INK.mist : PAPER, DARK);
  if (fault) paint(g, 'broken', x + size / 2 - 8, y - size / 2 - 12, 22, INK.raw, DARK);
  else if (!live) line(g, [[x - size / 2, y + size / 2], [x + size / 2, y - size / 2]], FAINT, 3);
}

function pipe(g, x, end, y, live, broken) {
  line(g, [[x, y], [end, y]], live ? INK.mist : '#71817b', 5, live ? [] : [8, 7]);
  if (broken) {
    g.fillStyle = DARK;
    g.fillRect((x + end) / 2 - 13, y - 10, 26, 20);
    paint(g, 'broken', (x + end) / 2 - 12, y - 12, 24, INK.raw, DARK);
  } else if (live) {
    const middle = (x + end) / 2;
    line(g, [[middle - 5, y - 6], [middle + 3, y], [middle - 5, y + 6]], INK.mist, 3);
  }
}

function pipeSchedule(g, scenery, s, stop) {
  g.fillStyle = DARK;
  g.fillRect(24, 558, 1488, 186);
  text(g, 'SPRAY RETURN', 44, 587, 22, PAPER);
  const warning = stop ? stop.what === STATION.machine ? 'STOPPED AT PUMP' : `FIRST BREAK  /  VALVE ${stop.number}  /  ${placeName(stop.sector).toUpperCase()}` : 'PUMP LINE CONNECTED';
  text(g, warning, 310, 587, 25, stop ? INK.raw : INK.mist, 870);
  text(g, 'DEEP → SHAFT', 1284, 587, 19, PAPER);
  const y = 639, start = 113, pitch = 168, order = sprayOrder(scenery);
  lamp(g, 'pump', start, y, s.regions[5].running, !s.regions[5].running, 42);
  text(g, 'PUMP', 77, 690, 23, PAPER);
  text(g, s.regions[5].running ? 'RUNNING' : 'STOPPED', 67, 717, 17, s.regions[5].running ? INK.mist : INK.raw);
  let supplied = s.regions[5].running;
  order.forEach((sector, i) => {
    const x = start + pitch * (i + 1), r = s.regions[sector];
    pipe(g, x - pitch + 31, x - 29, y, supplied, false);
    const fault = r.leaking || r.burst, first = stop?.what === STATION.valve && stop.sector === sector;
    if (first) {
      g.strokeStyle = INK.raw;
      g.lineWidth = 4;
      g.strokeRect(x - 42, y - 38, 84, 75);
    }
    valveBadge(g, x, y, 25, i + 1);
    if (fault) paint(g, r.leaking ? 'leak' : 'pipeTool', x + 25, y - 15, 28, INK.raw, DARK);
    else if (r.collar) paint(g, 'collar', x + 25, y - 15, 28, INK.lift, DARK);
    supplied = reaches(s, scenery, sector);
    text(g, placeName(sector).toUpperCase(), x - 75, 690, 18, PAPER, 150);
    const status = r.leaking ? 'LEAKING' : r.burst ? 'SEALED / CUT' : r.collar ? 'COLLARED' : supplied ? 'FLOW →' : 'NO FLOW';
    text(g, status, x - 75, 717, 17, fault ? INK.raw : supplied ? INK.mist : FAINT, 150);
    if (r.burst && !r.leaking) line(g, [[x + 33, y - 15], [x + 33, y + 15]], INK.raw, 5);
  });
  const tankX = 1380;
  pipe(g, start + pitch * 6 + 32, tankX - 36, y, supplied, false);
  lamp(g, 'spray', tankX, y, s.stock > 0, false, 44);
  text(g, `${Math.floor(s.stock)} IN TANK`, 1300, 690, 23, PAPER, 185);
  paint(g, 'still', 1271, 704, 25, s.regions[2].running ? INK.mist : FAINT, DARK);
  text(g, s.regions[2].running ? 'REFINERY →' : 'REFINERY ×', 1306, 723, 17, s.regions[2].running ? INK.mist : FAINT, 175);
  line(g, [[1455, 711], [1476, 711], [1476, y], [1414, y]], s.regions[2].running ? INK.mist : FAINT, 3, s.regions[2].running ? [] : [4, 5]);
}

function shaftInset(g, scenery, s) {
  const left = 1230, right = 1480;
  g.fillStyle = '#d5cfb8';
  g.fillRect(1214, 126, 282, 409);
  text(g, 'THE SHAFT', left, 161, 32);
  text(g, 'CAGE & LOADING', left, 187, 16);
  // Elevation of the raised cage, with the two physical socket banks beside it.
  line(g, [[1324, 202], [1324, 286], [1396, 286], [1396, 202]], BLUE, 4);
  g.strokeStyle = BLUE;
  g.lineWidth = 3;
  g.strokeRect(1333, 221, 54, 53);
  for (let x = 1343; x < 1387; x += 13) line(g, [[x, 224], [x, 271]], BLUE);
  for (const side of [-1, 1]) {
    const row = scenery.sockets.filter(p => (p.x < LIFT.x ? -1 : 1) === side).sort((a, b) => a.x - b.x);
    row.forEach((p, i) => {
      const live = !s.used[p.handle];
      lamp(g, 'cell', side < 0 ? 1264 : 1455, 214 + i * 32, live, false, 20);
    });
  }
  text(g, `${s.cores} / ${s.coresNeeded} CELLS`, 1297, 320, 21, BLUE, 170);
  paint(g, 'cart', left, 341, 38, BLUE, PAPER);
  text(g, `${s.ore} / ${s.quota}`, 1281, 370, 29, BLUE, 190);
  const call = s.lift === LIFT_STATE.waiting ? s.canCall ? 'CALL READY' : 'WAITING' : ['','CALLED','GATE OPEN','DEPARTED'][s.lift];
  paint(g, 'call', left, 394, 38, BLUE, PAPER);
  text(g, call, 1281, 421, 23, BLUE, 190);
  line(g, [[left, 443], [right, 443]], BLUE);
  paint(g, s.shorts ? 'broken' : 'power', left, 458, 30, s.shorts ? '#ab3528' : BLUE, PAPER);
  text(g, s.shorts ? `${s.shorts} SHORT${s.shorts === 1 ? '' : 'S'}` : s.grid > 0 ? 'GRID STEADY' : 'GRID DOWN', 1273, 481, 23, BLUE, 200);
  g.fillStyle = BLUE;
  g.fillRect(left, 501, (right - left) * Math.max(0, Math.min(100, Math.floor(s.grid * 100))) / 100, 9);
  g.strokeStyle = BLUE;
  g.strokeRect(left, 501, right - left, 9);
}

/** Paint a 1536 × 768 panel. Every changing input is public infrastructure. */
export function shaftPlan(g, scenery, s) {
  g.save();
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'miter';
  g.lineCap = 'butt';
  g.fillStyle = BLUE;
  g.fillRect(0, 0, 1536, 768);
  g.fillStyle = PAPER;
  g.fillRect(11, 11, 1514, 746);
  g.strokeStyle = BLUE;
  g.lineWidth = 2;
  g.strokeRect(24, 24, 1488, 720);
  text(g, 'SHAFT / SERVICES', 46, 77, 48);
  text(g, 'SURVEY OF CONSTRUCTED WORKS', 650, 60, 22);
  text(g, 'LIVE INDICATORS  •  RETURN LINE ADDENDUM', 650, 87, 17);
  text(g, '01', 1401, 84, 65);
  line(g, [[44, 103], [1492, 103]], BLUE, 4);
  const plan = survey(scenery), stop = stoppage(s, scenery);
  // Fine survey grid, behind the heavier walls and live equipment.
  g.save();
  g.beginPath(); g.rect(43, 121, 1154, 430); g.clip();
  for (let z = 0; z <= SIZE.depth; z += 10) line(g, [[...at({ x: 0, z })], [...at({ x: 96, z })]], '#d3ceb8', 1);
  for (let x = 0; x <= SIZE.width; x += 10) line(g, [[...at({ x, z: 0 })], [...at({ x, z: 80 })]], '#d3ceb8', 1);
  g.fillStyle = '#faf0d4';
  g.fill(plan.floor);
  g.strokeStyle = BLUE;
  g.lineWidth = 2;
  g.stroke(plan.outline);
  const trunkX = scenery.mouths[0].x - 1.5;
  const order = sprayOrder(scenery);
  for (let i = 0; i < order.length - 1; i++) {
    const sector = order[i], next = order[i + 1];
    line(g, [at({ x: trunkX, z: scenery.mouths[sector].z }), at({ x: trunkX, z: scenery.mouths[next].z })], reaches(s, scenery, sector) ? '#268b65' : '#8b8f7f', 4, reaches(s, scenery, sector) ? [] : [7, 5]);
  }
  scenery.mouths.forEach((mouth, sector) => {
    if (!sector) return;
    const [x, y] = at(mouth);
    line(g, [[x, y - 7], [x, y + 7]], BLUE, 5);
  });
  const occupied = [];
  for (const st of scenery.stations) {
    if (![STATION.machine, STATION.receptacle, STATION.valve].includes(st.what)) continue;
    const anchor = at(st), r = s.regions[st.sector];
    const shifts = [[0, 0], [0, -36], [0, 36], [-36, 0], [36, 0], [-36, -36], [36, 36]];
    const shift = shifts.find(([dx, dy]) => occupied.every(([u, v]) => Math.hypot(anchor[0] + dx - u, anchor[1] + dy - v) > 34)) ?? [0, 50];
    const [x, y] = [anchor[0] + shift[0], anchor[1] + shift[1]];
    occupied.push([x, y]);
    if (shift[0] || shift[1]) line(g, [anchor, [x, y]], BLUE, 1);
    const raw = !isBuilt(plan, st), mouth = scenery.mouths[st.sector];
    if (raw) {
      line(g, [at(mouth), [x, at(mouth)[1]], [x, y]], '#6e766d', 2, [7, 4, 2, 4]);
      text(g, '↓ DIG', x + 19, y + 31, 13, BLUE);
    }
    if (st.what === STATION.valve) {
      if (!raw) line(g, [at({ x: trunkX, z: mouth.z }), at(mouth), [x, at(mouth)[1]], [x, y]], '#6b897b', 2);
      const first = stop?.what === STATION.valve && stop.sector === st.sector;
      if (first) {
        g.strokeStyle = '#b63829'; g.lineWidth = 5;
        g.strokeRect(x - 22, y - 22, 44, 44);
      }
      valveBadge(g, x, y, 15, valveNumber(scenery, st.sector));
      if (r.leaking || r.burst) paint(g, 'broken', x + 8, y - 27, 21, '#bd3529', PAPER);
    } else if (st.what === STATION.machine) {
      lamp(g, MACHINES[st.sector].sign, x, y, r.running, !r.running, 24);
    } else {
      lamp(g, 'cell', x, y, r.cell && !r.dead, r.dead, 21);
      if (r.shorting) paint(g, 'power', x - 10, y - 34, 22, '#bd3529', PAPER);
    }
  }
  // Big place names sit outside the print. Leaders retain their real entrances.
  const sides = [-1, 1].map(side => [1, 2, 3, 4].filter(k => (scenery.stations.find(st => st.what === STATION.machine && st.sector === k).x < scenery.mouths[0].x ? -1 : 1) === side).sort((a, b) => scenery.mouths[a].z - scenery.mouths[b].z));
  sides.forEach((sectors, side) => sectors.forEach((sector, i) => {
    const x = 245 + i * 395, y = side ? 500 : 155, mouth = at(scenery.mouths[sector]);
    line(g, [[x + 94, y + (side ? -14 : 31)], [x + 94, mouth[1]], mouth], FAINT, 1);
    g.fillStyle = PAPER; g.fillRect(x - 5, y - 25, 251, 66);
    g.fillStyle = SECTOR_PAINT[sector]; g.fillRect(x - 5, y - 25, 5, 60);
    text(g, placeName(sector).toUpperCase(), x + 9, y, 27, BLUE, 233);
    const r = s.regions[sector];
    text(g, `${MACHINES[sector].name.toUpperCase()} ${r.running ? '●' : '×'}   CELL ${r.dead ? r.shorting ? 'ϟ' : '×' : r.cell ? '●' : '○'}`, x + 9, y + 24, 16, BLUE, 233);
  }));
  paint(g, 'lift', 131, 313, 44, BLUE, PAPER);
  text(g, 'SHAFT', 111, 381, 24);
  text(g, 'YOU ARE HERE', 90, 405, 15);
  text(g, 'EXCAVATION', 920, 185, 26, BLUE, 260);
  text(g, 'PUMP / RAW WORKINGS', 920, 209, 15, BLUE, 260);
  text(g, 'CONSTRUCTED FLOOR', 49, 545, 13);
  text(g, '● WHOLE   ○ EMPTY   × FAULT   ϟ SHORT', 334, 545, 13);
  text(g, '┄  CHALK SPUR INTO DIGGINGS', 764, 545, 13, BLUE, 430);
  g.restore();
  shaftInset(g, scenery, s);
  pipeSchedule(g, scenery, s, stop);
  for (const x of [18, 1518]) for (const y of [18, 750]) {
    g.fillStyle = FAINT; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
    line(g, [[x - 2, y + 2], [x + 2, y - 2]], BLUE, 1);
  }
  g.restore();
}



