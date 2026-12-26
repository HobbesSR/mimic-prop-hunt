// The Tab map uses only public fixtures, depleted veins, loose cells and the viewer's own team.
// It leaves out cradles until one breaks. An empty one has a red ring to find it by.
import { AWAKE, GAS, LIFT, LIFT_STATE, SIZE, STATION } from './core.js';
import { SECTOR_PAINT } from './gfx/renderer.js';
import { BROKEN, paint } from './glyphs.js';
import { MACHINES, SECTORS } from './regions.js';
import { NEEDS, callAge, gear, peg } from './workshop.js';
import { reaches, stoppage } from './spray-line.js';

const BENCHES = { [STATION.bench]: 'vise', [STATION.kitBench]: 'press' };

const artCache = new WeakMap();
// Keep lettering outside the busy lift room. The leader ends at the actual station.
const fixtures = {
  [STATION.lift]: ['Call box', '#ffc05a', 55.5, 3],
  [STATION.cart]: ['Ore cart', '#ffae3d', 57.5, 7],
  [STATION.resupply]: ['Resupply', '#7dffb0', 39.5, 3],
  // These two stand in the first room on either side of the trunk, wherever the seed put it.
  [STATION.bench]: ['Repair bench', NEEDS.harness.ink],
  [STATION.kitBench]: ['Kit bench', NEEDS.kit.ink],
};

/** Plans are drawn with the lift at the bottom, so that going on into the mine is going up. */
export const onPlan = (x, z) => [SIZE.width - x, SIZE.depth - z];

/** Where to write each region's name: the middle of the floor just inside it. */
const labelCache = new WeakMap();
function sectorLabels(scenery) {
  if (labelCache.has(scenery)) return labelCache.get(scenery);
  const sums = SECTORS.map(() => [0, 0, 0]), { tx, gx, gz } = SIZE;
  scenery.sectors.forEach((s, i) => {
    const x = (i % tx + 0.5) / 2, z = (Math.floor(i / tx) + 0.5) / 2;
    const open = scenery.sdf[Math.floor(z * gz / SIZE.depth) * gx + Math.floor(x * gx / SIZE.width)] > 0;
    const from = s ? scenery.mouths[s] : { x: LIFT.x, z: LIFT.z + 5 };
    if (!open || !sums[s] || (s < 5 && Math.hypot(x - from.x, z - from.z) > (s ? 22 : 9))) return;
    sums[s][0] += x; sums[s][1] += z; sums[s][2]++;
  });
  const spots = sums.map(([x, z, n]) => [x / n, z / n]);
  labelCache.set(scenery, spots);
  return spots;
}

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
    img.data.set(d <= 0.3 ? [190, 182, 160, 255] : (colors[scenery.sectors[z * tx + x]] ?? colors[0]), (gx * gz - 1 - i) * 4);
  }
  pen.putImageData(img, 0, 0);
  artCache.set(scenery, art);
  return art;
}

// The same field as the rolling gas on screen. Flip both axes to put
// the cage at the foot of the map and cache it between hazard samples.
const fumes = new WeakMap();
function plumePlan(texture) {
  let chart = fumes.get(texture);
  if (!chart) {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE.tx;
    canvas.height = SIZE.tz;
    const g = canvas.getContext('2d');
    chart = { g, img: g.createImageData(SIZE.tx, SIZE.tz) };
    fumes.set(texture, chart);
  }
  if (chart.version !== texture.version) {
    const level = texture.image.data, pixels = chart.img.data;
    for (let i = 0; i < level.length; i++) {
      const j = 4 * (level.length - i - 1);
      pixels[j] = 238; pixels[j + 1] = 110; pixels[j + 2] = 26;
      pixels[j + 3] = 148 * Math.sqrt(level[i] / 255);
    }
    chart.g.putImageData(chart.img, 0, 0);
    chart.version = texture.version;
  }
  return chart.g.canvas;
}

export function drawMap(canvas, scenery, s, me, actors, name, gas) {
  const g = canvas.getContext('2d'), k = canvas.width / SIZE.width;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(floorPlan(scenery), 0, 0, canvas.width, SIZE.depth * k);
  if (gas) g.drawImage(plumePlan(gas), 0, 0, canvas.width, SIZE.depth * k);
  const at = (x, z) => onPlan(x, z).map((v) => v * k);
  const dot = (x, z, r, color) => {
    g.fillStyle = color;
    g.beginPath(); g.arc(...at(x, z), r, 0, 2 * Math.PI); g.fill();
  };
  const labels = [];
  const label = (text, x, z, color, px = 17, movable = false) => {
    g.font = `600 ${px}px Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`;
    g.textAlign = 'center';
    const width = g.measureText(text).width;
    const busy = (y) => labels.some((l) => Math.abs(l.x - x) * k < (l.width + width) / 2 + 5 && Math.abs(l.z - y) * k < px + 4);
    if (movable) {
      const shift = [2.45, -1.65, 4.6, -3.8, 6.75, -5.95].find((dz) => z - dz > 2 && z - dz < SIZE.depth && !busy(z - dz));
      if (shift === undefined) return;
      z -= shift;
    }
    labels.push({ x, z, width });
    g.lineWidth = 4; g.strokeStyle = '#050607'; g.strokeText(text, ...at(x, z));
    g.fillStyle = color; g.fillText(text, ...at(x, z));
  };
  const sign = (icon, x, z, color, broken) => {
    const [u, v] = at(x, z);
    dot(x, z, 14, '#0b0d10');
    paint(g, icon, u - 11, v - 11, 22, color);
    if (broken) paint(g, 'broken', u + 2, v - 17, 17, BROKEN);
  };
  const beacon = (x, z, pulse) => {
    const [u, v] = at(x, z);
    dot(x, z, 10, '#0a0e10');
    dot(x, z, 4, '#ffe098');
    g.lineWidth = 3;
    g.strokeStyle = '#ffad46';
    for (const a of [0, Math.PI]) {
      g.beginPath();
      g.arc(u, v, 9 + 8 * pulse, a - 0.9, a + 0.9);
      g.stroke();
    }
  };

  // The cage is open at the top, where its gate is.
  const [left, top] = at(LIFT.x + LIFT.half, LIFT.z + LIFT.half), side = LIFT.half * 2 * k;
  g.strokeStyle = '#ffd55a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(left, top); g.lineTo(left, top + side); g.lineTo(left + side, top + side); g.lineTo(left + side, top); g.stroke();
  if (s.lift !== LIFT_STATE.open) {
    g.setLineDash([5, 3]); g.strokeStyle = '#fff0a0';
    g.beginPath(); g.moveTo(left, top); g.lineTo(left + side, top); g.stroke(); g.setLineDash([]);
  }
  // The spray line down the trunk to the tank, solid for as far as the spray gets. The core says who is on it, and in what order.
  const stop = stoppage(s, scenery), wet = (sector) => reaches(s, scenery, sector);
  {
    const tank = scenery.stations.find((st) => st.what === STATION.resupply), pump = scenery.mouths[5].z;
    const run = [[46.5, pump], [46.5, 19.6], [46.5, tank.z], [tank.x + 0.6, tank.z]], cut = !stop ? -1 : stop.what === STATION.machine ? pump : scenery.mouths[stop.sector].z;
    const stroke = (points, ink, dash) => { g.strokeStyle = ink; g.lineWidth = 3; g.setLineDash(dash); g.beginPath(); points.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](...at(x, z))); g.stroke(); g.setLineDash([]); };
    stroke(run, '#6a6358', [4, 5]);
    const flows = run.filter(([, z]) => z >= cut);
    if (stop && flows.length && cut < pump) flows.splice(run.filter(([, z], i) => i < 2 && z >= cut).length, flows.length, [46.5, cut]);
    if (flows.length > 1) stroke(flows, '#7dffb0', []);
  }
  for (const st of scenery.stations) {
    if (st.what === STATION.valve) {
      const { leaking, burst, collar } = s.regions[st.sector];
      if (leaking || burst) {
        sign('valve', st.x, st.z, leaking ? '#7dffb0' : '#e9dfc7', true);
      }
      else dot(st.x, st.z, 5, !wet(st.sector) ? '#5b574e' : collar ? NEEDS.kit.ink : '#7dffb0');
      continue;
    }
    if (st.what === STATION.receptacle) {
      const { dead, shorting } = s.regions[st.sector];
      if (dead) sign('power', st.x, st.z, shorting ? '#ffd27d' : '#e9dfc7', true);
      if (shorting) label('Short', st.x, st.z - 2.6, '#ff9876', 15);
      continue;
    }
    if (st.what === STATION.strings) {
      const { cut, lit: online } = s.regions[st.sector], tempting = me.mimic && online && !cut && s.sabotage <= 0;
      if (cut) sign('lamp', st.x, st.z, '#e9dfc7', true); else dot(st.x, st.z, 5, online ? '#ffd27d' : '#5b574e');
      if (cut || tempting) label(cut ? 'Cut · String lights' : 'Cut the string lights', st.x + Math.sin(st.yaw) * 5.2, st.z + Math.cos(st.yaw) * 2.6 - 0.7, cut ? '#ff9876' : '#d8b8ff', 15);
      continue;
    }
    if (st.what === STATION.machine) {
      const { broken: fault, done } = s.regions[st.sector];
      const { name, sign: icon } = MACHINES[st.sector];
      sign(icon, st.x, st.z, SECTOR_PAINT[st.sector], fault);
      const text = fault ? 'Broken · ' + name : st.sector === 1 && done >= 1 ? name + ' · Empty' : name;
      label(text, st.x + Math.sin(st.yaw) * 5.2, st.z + Math.cos(st.yaw) * 2.6 - 0.7,
        fault ? '#ff9876' : '#e9dfc7', 15);
      continue;
    }
    if (peg[st.what]) continue;
    const [text, ink, x = st.x + Math.sin(st.yaw) * 7, z = st.z - 3.4] = fixtures[st.what];
    const cabinet = st.what === STATION.resupply;
    const bench = BENCHES[st.what], broken = bench && s.shop[bench].broken;
    const color = broken ? '#ff7141' : ink;
    g.lineWidth = 1.5; g.strokeStyle = color;
    g.beginPath(); g.moveTo(...at(st.x, st.z)); g.lineTo(...at(x, z + 1.8)); g.stroke();
    dot(st.x, st.z, 7, color);
    const name = cabinet && !me.mimic ? `${text} · ${s.stock}` : text;
    // Claws do nothing to a steel vise.
    const tempting = me.mimic && st.what === STATION.kitBench && !broken && s.sabotage <= 0;
    label(broken ? `${text} · Broken` : tempting ? `Tear up the ${text.toLowerCase()}` : st.what === STATION.cart ? `${text} · ${s.ore}/${s.quota}` : name, x, z, tempting ? '#d8b8ff' : color);
    if (broken || me.mimic) continue;
    if (st.what === STATION.bench && s.me.wear >= 1) label('Mend your harness', x, z - 2.2, '#ffc372', 15);
    else if (st.what === STATION.bench && s.shop.bench) label(`Mend the ${gear[s.shop.bench].short.toLowerCase()}`, x, z - 2.2, '#ffc372', 15);
    if (st.what === STATION.kitBench) label(`${s.shop.kits} kit${s.shop.kits === 1 ? '' : 's'} on the rack`, x, z - 2.2, NEEDS.kit.ink, 15);
  }
  sectorLabels(scenery).forEach(([x, z], i) => {
    const dark = i && !s.regions[i].lit;
    label(SECTORS[i] + (dark ? ', dark' : ''), x, z, dark ? '#ff7157' : '#e9dfc7', 19);
  });
  const dam = stop && scenery.stations.find((st) => st.what === stop.what && st.sector === stop.sector);
  if (dam) label('Spray stops here', dam.x, dam.z, '#ff9876', 15, true);
  scenery.veins.forEach((v, i) => { if (s.veins[i] > 0) dot(v.x, v.z, 6, '#ffae3d'); });
  for (const core of s.loose) dot(core.x, core.z, 7, '#4fb8ff');
  for (const kit of s.kits) sign('kit', kit.x, kit.z, NEEDS.kit.ink);
  for (const t of s.tools) sign(gear[t.kit].icon, t.x, t.z, gear[t.kit].ink);
  if (!me.mimic) for (const h of s.heaps) { dot(h.x, h.z, 8, '#ffae3d'); dot(h.x, h.z, 4, '#fff3cf'); }
  for (const p of s.calls) beacon(p.x, p.z, Math.max(0, 1 - callAge(s, p)));
  if (me.mimic) {
    for (const c of s.clouds) {
      if (c.kind !== GAS.spore || !c.stage) continue;
      dot(c.x, c.z, 9, '#12101b');
      dot(c.x, c.z, 3 + c.stage, c.own ? '#89ffe1' : '#c098ff');
      if (c.own) label('Your spore', c.x, c.z, '#89ffe1', 15, true);
    }
  }

  const team = [...actors.values()].filter((a) => a.alive && !a.escaped && a.mimic === me.mimic);
  for (const a of team) {
    if (a.slot !== s.slot) label(name(a), a.x, a.z, '#e9dfc7', 15, true);
  }
  // Keep the viewer's arrow above everyone else's in a crowded lift.
  for (const a of team.sort((a, b) => Number(a.slot === s.slot) - Number(b.slot === s.slot))) {
    g.save(); g.translate(...at(a.x, a.z)); g.rotate(Math.PI - a.yaw);
    g.fillStyle = a.slot === s.slot ? '#fff' : a.held ? '#ff5a3c' : me.mimic ? '#b78cff' : '#9fd4ff';
    g.beginPath(); g.moveTo(0, -13); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath();
    g.strokeStyle = '#101014'; g.lineWidth = 3; g.stroke(); g.fill(); g.restore();
  }

  g.fillStyle = '#393733'; g.fillRect(38, 807, canvas.width - 76, 1);
  dot(...onPlan(7, 83.1), 6, '#ffae3d'); label('Richium', ...onPlan(12, 83.7), '#e9dfc7');
  dot(...onPlan(23, 83.1), 7, '#4fb8ff'); label('Loose cell', ...onPlan(29, 83.7), '#e9dfc7');
  sign('machine', ...onPlan(40.6, 83.1), '#d8d3c4'); label('Machine', ...onPlan(47, 83.7), '#e9dfc7');
  if (scenery.awake & AWAKE.caseCalls) { beacon(...onPlan(58, 83.1), 0); label('Case call', ...onPlan(64, 83.7), '#ffe098'); }
  else { sign('valve', ...onPlan(57.4, 83.1), '#7dffb0'); label('Spray pipe', ...onPlan(64, 83.7), '#e9dfc7'); }
  paint(g, 'broken', ...at(...onPlan(76, 83.1)).map((v) => v - 11), 22, BROKEN); label('Broken', ...onPlan(81, 83.7), '#ff9b8a');
}
