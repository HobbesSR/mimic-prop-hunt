// The Shaft's enamel survey and its public tell-tales. Coordinates are panel pixels.
import { LIFT, SIZE, STATION } from '../core.js';
import { paint } from '../glyphs.js';
import { INK } from '../palette.js';
import { MACHINES, SECTOR_PAINT, placeName } from '../regions.js';
import { reaches, sprayOrder, stoppage, valveNumber } from '../spray-line.js';
import { lettering, valveBadge } from './boards.js';

const PAPER = '#d9cfad', BLUE = '#142f38', FAINT = '#a1a28e', DARK = '#091b21';
const plans = new WeakMap();
const at = ({ x, z }) => [68 + z * 13.5, 332 + (x - LIFT.x) * 3.0];

function text(g, words, x, y, size, ink = BLUE, width, align = 'left') {
  g.textAlign = align;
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

// Print the constructed floor on the mine's half-metre grid. Floor triangles
// carry the same rockness as the shader. A digging leaves no printed outline.
function survey(scenery) {
  if (plans.has(scenery)) return plans.get(scenery);
  const { tx, tz } = SIZE;
  const floor = new Path2D(), outline = new Path2D(), built = new Uint8Array(tx * tz);
  const mesh = scenery.mesh;
  for (let i = 0; i < mesh.length; i += 30) {
    if (mesh[i + 6] !== 0 || Math.max(mesh[i + 7], mesh[i + 17], mesh[i + 27]) > 0.1) continue;
    const x = Math.floor((mesh[i] + mesh[i + 10] + mesh[i + 20]) * 2 / 3);
    const z = Math.floor((mesh[i + 2] + mesh[i + 12] + mesh[i + 22]) * 2 / 3);
    built[z * tx + x] = 1;
  }
  // Combine a row of tiles into a single strip.
  for (let x = 0; x < tx; x++) {
    let z = 0;
    while (z < tz) {
      if (!built[z * tx + x]) { z++; continue; }
      const [left, top] = at({ x: x / 2, z: z / 2 });
      while (z < tz && built[z * tx + x]) z++;
      const [right, bottom] = at({ x: (x + 1) / 2, z: z / 2 });
      floor.rect(left, top, right - left, bottom - top);
      outline.moveTo(left, top);
      outline.lineTo(left, bottom);
      outline.moveTo(right, top);
      outline.lineTo(right, bottom);
    }
  }
  // The ends of each column supply the other two sides of the outline.
  for (let z = 0; z < tz; z++) {
    for (let x = 1; x < tx; x++) {
      const i = z * tx + x;
      if (built[i] === built[i - 1]) continue;
      outline.moveTo(...at({ x: x / 2, z: z / 2 }));
      outline.lineTo(...at({ x: x / 2, z: (z + 1) / 2 }));
    }
  }
  const fixtures = placeLamps(scenery, built);
  const sides = [-1, 1].map(side => fixtures
    .filter(({ st }) => st.what === STATION.machine && st.sector !== 5 && Math.sign(st.x - LIFT.x) === side)
    .map(({ st }) => st.sector)
    .sort((a, b) => scenery.mouths[a].z - scenery.mouths[b].z));
  const result = { floor, outline, fixtures, sides };
  plans.set(scenery, result);
  return result;
}

function isBuilt(built, p) {
  const x = Math.floor(p.x * 2), z = Math.floor(p.z * 2);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    if (built[(z + dz) * SIZE.tx + x + dx]) return true;
  }
  return false;
}

/** Two nearby fixtures can share a wall. Give each lamp a clear place and run
 * a leader to its true position. The biggest mark is the warning triangle. */
function placeLamps(scenery, built) {
  const spots = [];
  for (let y = 221; y <= 441; y += 55) {
    for (let x = 220; x <= 1155; x += 55) spots.push({ x, y });
  }
  const fixtures = [];
  for (const st of scenery.stations) {
    if (![STATION.machine, STATION.receptacle, STATION.valve].includes(st.what)) continue;
    const anchor = at(st), [u, v] = anchor;
    const distance = p => (p.x - u) ** 2 + (p.y - v) ** 2;
    const spot = spots.reduce((best, p) => distance(p) < distance(best) ? p : best);
    spots.splice(spots.indexOf(spot), 1);
    fixtures.push({ st, anchor, ...spot, raw: !isBuilt(built, st) });
  }
  return fixtures;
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

function pipe(g, x, end, y, live) {
  line(g, [[x, y], [end, y]], live ? INK.mist : '#71817b', 7, live ? [] : [10, 8]);
  if (live) {
    const middle = (x + end) / 2;
    line(g, [[middle - 6, y - 9], [middle + 5, y], [middle - 6, y + 9]], INK.mist, 5);
  }
}

// A warning triangle with the same valve number as the wheel. Even with the
// words too small to read, the first break stands out from the round badges.
function warningValve(g, x, y, size, number) {
  g.beginPath();
  g.moveTo(x, y - size);
  g.lineTo(x + size, y + 0.65 * size);
  g.lineTo(x - size, y + 0.65 * size);
  g.closePath();
  g.fillStyle = INK.raw;
  g.fill();
  g.strokeStyle = DARK;
  g.lineWidth = 3;
  g.stroke();
  text(g, String(number), x, y + 0.45 * size, size, DARK, size, 'center');
}

function pipeSchedule(g, scenery, s, stop) {
  g.fillStyle = DARK;
  g.fillRect(24, 558, 1488, 186);
  const y = 628, start = 109, pitch = 175, order = sprayOrder(scenery);
  lamp(g, 'pump', start, y, s.regions[5].running, !s.regions[5].running, 53);
  text(g, 'PUMP', start, 697, 24, PAPER, 130, 'center');
  text(g, s.regions[5].running ? 'RUNNING' : 'STOPPED', start, 725, 19, s.regions[5].running ? INK.mist : INK.raw, 135, 'center');
  let supplied = s.regions[5].running;
  order.forEach((sector, i) => {
    const x = start + pitch * (i + 1), r = s.regions[sector];
    const fault = r.leaking || r.burst, first = stop?.what === STATION.valve && stop.sector === sector;
    pipe(g, x - pitch + 42, x - 41, y, supplied);
    if (first) warningValve(g, x, y, 55, i + 1);
    else valveBadge(g, x, y, 35, i + 1);
    if (fault) paint(g, r.leaking ? 'leak' : 'pipeTool', x + 36, y - 52, 34, INK.raw, DARK);
    else if (r.collar) paint(g, 'collar', x + 36, y - 52, 34, INK.lift, DARK);
    supplied = reaches(s, scenery, sector);
    text(g, placeName(sector).toUpperCase(), x, 697, 21, PAPER, 160, 'center');
    const status = r.leaking ? 'LEAKING' : r.burst ? 'SEALED' : r.collar ? 'COLLARED' : supplied ? 'FLOW →' : 'NO FLOW';
    text(g, status, x, 725, 19, fault ? INK.raw : supplied ? INK.mist : FAINT, 150, 'center');
    if (r.burst && !r.leaking) line(g, [[x + 46, y - 16], [x + 46, y + 16]], INK.raw, 8);
  });
  const tankX = 1380;
  pipe(g, start + pitch * order.length + 47, tankX - 36, y, supplied);
  lamp(g, 'spray', tankX, y, supplied || s.regions[2].running, false, 44);
  text(g, 'TANK', tankX, 688, 23, PAPER, 160, 'center');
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
  const call = [s.canCall ? 'CALL READY' : 'WAITING', 'CALLED', 'GATE OPEN', 'DEPARTED'][s.lift];
  paint(g, 'call', left, 394, 38, BLUE, PAPER);
  text(g, call, 1281, 421, 23, BLUE, 190);
  line(g, [[left, 443], [right, 443]], BLUE);
  paint(g, s.shorts ? 'broken' : 'power', left, 458, 30, s.shorts ? '#ab3528' : BLUE, PAPER);
  const grid = s.shorts ? `${s.shorts} SHORT${s.shorts === 1 ? '' : 'S'}` : `GRID ${Math.ceil(s.grid * 100)}%`;
  text(g, s.grid > 0 ? grid : 'GRID DOWN', 1273, 481, 23, BLUE, 200);
  g.fillStyle = BLUE;
  g.fillRect(left, 501, (right - left) * Math.ceil(s.grid * 100) / 100, 9);
  g.strokeStyle = BLUE;
  g.strokeRect(left, 501, right - left, 9);
}

/** The cabinet gauge stays on the cabinet. Only socket handles count here, never loose props. */
export function shaftReadings(scenery, s) {
  const sockets = scenery.sockets.map(p => s.used[p.handle]).join('');
  const regions = s.regions.map(r => +r.cell | r.dead << 1 | r.shorting << 2 | r.running << 3
    | r.leaking << 4 | r.burst << 5 | r.collar << 6);
  return [sockets, ...regions, s.cores, s.coresNeeded, s.ore, s.quota, s.lift, s.canCall, s.shorts,
    Math.ceil(s.grid * 100)].join();
}

/** Paint a 1536 × 768 panel. Every changing input is public infrastructure. */
export function shaftPlan(g, scenery, s) {
  const stop = stoppage(s, scenery);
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
  text(g, 'SHAFT PLAN', 49, 84, 61);
  const fault = stop?.what === STATION.valve;
  const status = fault ? placeName(stop.sector).toUpperCase() : stop ? 'PUMP OFFLINE' : 'LINE CONNECTED';
  g.fillStyle = DARK;
  g.fillRect(683, 26, 827, 78);
  text(g, 'SPRAY RETURN', 713, 57, 24, PAPER);
  text(g, fault ? 'FIRST BREAK' : 'DEEP → SHAFT', 713, 86, 21, stop ? INK.raw : INK.mist);
  text(g, status, 950, 81, 45, stop ? INK.raw : INK.mist, 419);
  if (fault) warningValve(g, 1442, 70, 44, stop.number);
  else paint(g, stop ? 'broken' : 'clear', 1410, 37, 55, stop ? INK.raw : INK.mist, DARK);
  line(g, [[44, 103], [1492, 103]], BLUE, 4);
  diagram(g, scenery, s, stop);
  shaftInset(g, scenery, s);
  pipeSchedule(g, scenery, s, stop);
  for (const x of [18, 1518]) for (const y of [18, 750]) {
    g.fillStyle = FAINT;
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.fill();
    line(g, [[x - 2, y + 2], [x + 2, y - 2]], BLUE, 1);
  }
  g.restore();
}

function diagram(g, scenery, s, stop) {
  const plan = survey(scenery);
  // Fine survey grid, behind the heavier walls and live equipment.
  g.save();
  g.beginPath(); g.rect(43, 121, 1154, 430); g.clip();
  for (let z = 0; z <= SIZE.depth; z += 10) line(g, [at({ x: 0, z }), at({ x: SIZE.width, z })], '#c9c19f', 1);
  for (let x = 0; x <= SIZE.width; x += 10) line(g, [at({ x, z: 0 }), at({ x, z: SIZE.depth })], '#c9c19f', 1);
  g.fillStyle = '#faf0d4';
  g.fill(plan.floor);
  g.strokeStyle = BLUE;
  g.lineWidth = 3;
  g.stroke(plan.outline);
  const trunk = k => at({ x: scenery.mouths[0].x - 1.5, z: scenery.mouths[k].z });
  const order = sprayOrder(scenery);
  for (let i = 0; i < order.length - 1; i++) {
    const sector = order[i], next = order[i + 1];
    const live = reaches(s, scenery, sector);
    line(g, [trunk(sector), trunk(next)], live ? '#268b65' : '#8b8f7f', 4, live ? [] : [7, 5]);
  }
  scenery.mouths.forEach((mouth, sector) => {
    if (!sector) return;
    const [x, y] = at(mouth);
    line(g, [[x, y - 7], [x, y + 7]], BLUE, 5);
  });
  // Draw the leaders before the lamps so no stroke runs through a number.
  for (const { st, anchor, x, y, raw } of plan.fixtures) {
    const mouth = at(scenery.mouths[st.sector]);
    if (raw) {
      line(g, [mouth, [x, mouth[1]], [x, y]], '#545952', 3, [8, 5, 2, 5]);
    } else {
      if (st.what === STATION.valve) line(g, [mouth, [anchor[0], mouth[1]], anchor], '#557567', 2);
      line(g, [anchor, [x, y]], BLUE, 2);
      g.fillStyle = BLUE;
      g.fillRect(anchor[0] - 3, anchor[1] - 3, 6, 6);
    }
  }
  plan.sides.forEach((sectors, side) => sectors.forEach((sector, i) => {
    const x = 245 + i * 395, y = side ? 500 : 155, mouth = at(scenery.mouths[sector]);
    line(g, [[x + 94, y + (side ? -14 : 31)], [x + 94, mouth[1]], mouth], FAINT, 1);
    g.fillStyle = SECTOR_PAINT[sector];
    g.fillRect(x - 5, y - 25, 7, 54);
    text(g, placeName(sector).toUpperCase(), x + 9, y, 29, BLUE, 245);
    const r = s.regions[sector];
    const cell = r.dead ? r.shorting ? 'ϟ' : '×' : r.cell ? '●' : '○';
    text(g, `${MACHINES[sector].name.toUpperCase()} ${r.running ? '●' : '×'}   CELL ${cell}`, x + 9, y + 24, 18, BLUE, 233);
  }));
  for (const { st, x, y } of plan.fixtures) {
    const r = s.regions[st.sector];
    if (st.what === STATION.valve) {
      const first = stop?.what === STATION.valve && stop.sector === st.sector;
      if (first) warningValve(g, x, y, 24, stop.number);
      else {
        g.beginPath();
        g.arc(x, y, 19, 0, Math.PI * 2);
        g.fillStyle = BLUE;
        g.fill();
        valveBadge(g, x, y, 16, valveNumber(scenery, st.sector));
        if (r.leaking || r.burst) paint(g, 'broken', x + 8, y - 27, 21, '#bd3529', PAPER);
      }
    } else if (st.what === STATION.machine) {
      lamp(g, MACHINES[st.sector].sign, x, y, r.running, !r.running, 24);
    } else {
      lamp(g, 'cell', x, y, r.cell && !r.dead, r.dead, 21);
      if (r.shorting) paint(g, 'power', x - 10, y - 34, 22, '#bd3529', PAPER);
    }
  }
  paint(g, 'lift', 131, 313, 44, BLUE, PAPER);
  text(g, 'SHAFT', 111, 381, 24);
  text(g, 'YOU ARE HERE', 90, 405, 15);
  text(g, 'EXCAVATION', 920, 155, 29, BLUE, 260);
  text(g, 'PUMP / RAW WORKINGS', 920, 179, 18, BLUE, 260);
  text(g, 'CONSTRUCTED FLOOR', 49, 545, 13);
  text(g, '● WHOLE   ○ EMPTY   × FAULT   ϟ SHORT', 334, 545, 13);
  text(g, '┄  CHALK SPUR INTO DIGGINGS', 764, 545, 13, BLUE, 430);
  g.restore();
}
