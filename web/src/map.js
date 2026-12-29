// The Tab map uses only public fixtures, depleted veins, loose cells and the viewer's own team.
// It leaves out cradles until one breaks. An empty one has a red ring to find it by.
import { INK } from './palette.js';
import { AWAKE, GAS, LIFT, LIFT_STATE, SIZE, STATION } from './core.js';
import { BROKEN, paint, svg } from './glyphs.js';
import { MACHINES, SECTORS, SECTOR_PAINT, banks, placeName } from './regions.js';
import { NEEDS, callAge, gear, peg } from './workshop.js';
import { picture } from './illustrations.js';
import { reaches, sprayOrder, stoppage, valveNumber } from './spray-line.js';

const BENCHES = { [STATION.bench]: 'vise', [STATION.kitBench]: 'press' };

const artCache = new WeakMap();
// Keep lettering outside the busy lift room. The leader ends at the actual station.
const fixtures = {
  [STATION.lift]: ['Call box', INK.lift, 55.5, 3],
  [STATION.cart]: ['Ore cart', INK.amber, 57.5, 7],
  [STATION.resupply]: ['Resupply', INK.mist, 39.5, 3],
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

// A station in a side passage belongs at its entrance on the trunk.
// Only draw the run between entrances and the connections at both ends.
function trunk(g, at, s, scenery, order) {
  const station = (what, sector) => scenery.stations.find(st => st.what === what && st.sector === sector);
  const deep = station(STATION.valve, 5), base = station(STATION.valve, 0);
  const x = scenery.mouths[0].x - 1.5;
  let from = station(STATION.machine, 5);
  const run = (live, ...points) => {
    g.strokeStyle = live ? INK.mist : '#726c64';
    g.setLineDash(live ? [] : [4, 5]);
    g.beginPath();
    g.moveTo(...at(from.x, from.z));
    for (const p of points) g.lineTo(...at(p.x, p.z));
    g.stroke();
    from = points.at(-1);
  };
  g.save();
  g.lineWidth = 3;
  run(s.regions[5].running, deep);
  run(reaches(s, scenery, 5), { x, z: deep.z });
  for (let i = 1; i < order.length; i++) {
    const { z } = scenery.mouths[order[i]];
    run(reaches(s, scenery, order[i - 1]), { x, z });
  }
  run(reaches(s, scenery, order.at(-2)), { x, z: base.z }, base);
  run(reaches(s, scenery, 0), station(STATION.resupply, 0));
  g.restore();
}

// Read the pump side toward the cabinet. The still has its own inlet at
// the cabinet. Only connectivity is public. There is no tap or tank gauge.
function drawLine(panel, s, scenery, stop) {
  const order = sprayOrder(scenery);
  const pump = s.regions[5].running, still = s.regions[2].running;
  const taps = order.map(sector => {
    const r = s.regions[sector];
    return r.leaking ? 'leak' : r.burst ? 'shut' : r.collar ? 'collar' : 'sound';
  });
  const key = [order, pump, taps, still].join('/');
  if (key === panel.dataset.line) return;
  panel.dataset.line = key;

  const fault = svg('broken');
  const source = (machine, on) => `<span class="source${on ? '' : ' cut'}">${picture(machine)}${on ? '' : fault}</span>`;
  const signs = { leak: svg('leak'), shut: svg('pipeTool'), collar: picture('collar'), sound: svg('valve') };
  const links = [`<div class="head${pump ? ' live' : ' cut first'}">
    <i>${svg('pump')}</i><span>Pump</span>${source('pump', pump)}</div>`];
  const spoken = [pump ? 'Pump running' : 'Pump broken'];
  order.forEach((sector, i) => {
    const state = taps[i];
    const first = stop?.what === STATION.valve && sector === stop.sector;
    const cut = state === 'leak' || state === 'shut';
    const label = placeName(sector);
    const supplied = reaches(s, scenery, sector);
    links.push(`<div class="tap ${state}${supplied ? ' live' : ''}${cut ? ' cut' : ''}${first ? ' first' : ''}" data-sector="${sector}">
      <i><span>${i + 1}</span></i><span>${label}</span><b>${signs[state]}${cut ? fault : ''}</b></div>`);
    const status = cut ? (state === 'leak' ? 'leaking' : 'shut, needs a kit and either a wrench or a crimper') : (supplied ? 'connected' : 'cut off');
    spoken.push(`${i + 1} ${label}, ${status}`);
  });
  links.push(`<div class="inlet${still ? ' live' : ''}">
    <i>${svg('spray')}</i>${picture('refill')}<b></b><span class="still">${svg('still')}</span>${source('still', still)}</div>`);
  spoken.push(still ? 'Still feeding tank directly' : 'Still broken');
  panel.innerHTML = links.join('');
  panel.setAttribute('aria-label', spoken.join('. '));
}

export function drawMap(canvas, panel, scenery, s, me, actors, name, gas, goal) {
  const g = canvas.getContext('2d'), k = canvas.width / SIZE.width;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(floorPlan(scenery), 0, 0, canvas.width, SIZE.depth * k);
  if (gas) g.drawImage(plumePlan(gas), 0, 0, canvas.width, SIZE.depth * k);
  const at = (x, z) => onPlan(x, z).map((v) => v * k);
  const dot = (x, z, r, color) => {
    g.fillStyle = color;
    g.beginPath(); g.arc(...at(x, z), r, 0, 2 * Math.PI); g.fill();
  };
  const labels = [], obstacles = [];
  const label = (text, x, z, color, px = 17, movable = false, origin = null, icon = null) => {
    g.font = `600 ${px}px Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`;
    const [u, v] = at(x, z);
    labels.push({ text, u, v, origin: origin && at(...origin), color, px, icon, width: g.measureText(text).width + (icon ? px : 0),
      priority: color === INK.warning ? 0 : movable ? 1 : px >= 19 ? 2 : 3 });
  };
  const sign = (icon, x, z, color, broken) => {
    const [u, v] = at(x, z);
    obstacles.push({ left: u - 13, right: u + 13, top: v - 13, bottom: v + 13 });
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

  // A sweep gives the whole sector, drawn from where the charge was spent.
  const sweep = s.me.sweep;
  if (sweep?.left > 0 && sweep.bearing !== null) {
    const [x, y] = at(sweep.x, sweep.z);
    const heading = Math.PI / 2 - sweep.bearing;
    g.save();
    g.beginPath();
    g.rect(0, 0, canvas.width, SIZE.depth * k);
    g.clip();
    g.beginPath();
    g.moveTo(x, y);
    g.arc(x, y, sweep.range * k, heading - Math.PI / 8, heading + Math.PI / 8);
    g.closePath();
    g.fillStyle = 'rgba(255, 173, 70, .24)';
    g.fill();
    g.setLineDash([8, 5]);
    g.lineWidth = 3;
    g.strokeStyle = '#ffbb5e';
    g.stroke();
    g.restore();
  }

  // The cage is open at the top, where its gate is.
  const [left, top] = at(LIFT.x + LIFT.half, LIFT.z + LIFT.half), side = LIFT.half * 2 * k;
  g.strokeStyle = '#ffd55a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(left, top); g.lineTo(left, top + side); g.lineTo(left + side, top + side); g.lineTo(left + side, top); g.stroke();
  if (s.lift !== LIFT_STATE.open) {
    g.setLineDash([5, 3]); g.strokeStyle = '#fff0a0';
    g.beginPath(); g.moveTo(left, top); g.lineTo(left + side, top); g.stroke(); g.setLineDash([]);
  }
  // The spray line down the trunk to the tank, solid for as far as the spray gets. The core says who is on it, and in what order.
  const stop = stoppage(s, scenery), order = sprayOrder(scenery);
  drawLine(panel, s, scenery, stop);
  trunk(g, at, s, scenery, order);
  for (const st of scenery.stations) {
    if (st.what === STATION.valve) {
      const { leaking, burst, collar } = s.regions[st.sector];
      const live = reaches(s, scenery, st.sector);
      const ink = collar ? NEEDS.kit.ink : live || leaking ? INK.mist : burst ? INK.bone : INK.unlit;
      sign('valve', st.x, st.z, ink, leaking || burst);
      const [u, v] = at(st.x, st.z);
      const x = u - 16, y = v + 7;
      obstacles.push({ left: x - 13, right: x + 13, top: y - 13, bottom: y + 13 });
      g.beginPath(); g.arc(x, y, 11.5, 0, Math.PI * 2);
      g.fillStyle = live ? INK.mist : '#10191c'; g.fill();
      g.strokeStyle = leaking || burst ? BROKEN : live ? INK.enamel : INK.dust;
      g.lineWidth = 2; g.stroke();
      g.font = '700 18px Bahnschrift, sans-serif'; g.textAlign = 'center';
      g.fillStyle = live ? INK.enamel : INK.bone;
      g.fillText(String(valveNumber(scenery, st.sector)), x, y + 6.5);
      continue;
    }
    if (st.what === STATION.receptacle) {
      const { dead, shorting } = s.regions[st.sector];
      if (dead) sign('power', st.x, st.z, shorting ? INK.lamp : INK.bone, true);
      if (shorting) label('Short', st.x, st.z - 2.6, INK.warning, 15);
      continue;
    }
    if (st.what === STATION.strings) {
      const { cut, lit: online } = s.regions[st.sector], tempting = me.mimic && online && !cut && s.sabotage <= 0;
      sign('lamp', st.x, st.z, online ? INK.lamp : INK.unlit, cut);
      if (cut || tempting) label(cut ? 'Cut · String lights' : 'Cut the string lights', st.x + Math.sin(st.yaw) * 5.2, st.z + Math.cos(st.yaw) * 2.6 - 0.7, cut ? INK.warning : '#d8b8ff', 15);
      continue;
    }
    if (st.what === STATION.machine) {
      const { broken: fault, done } = s.regions[st.sector];
      const { name, sign: icon } = MACHINES[st.sector];
      sign(icon, st.x, st.z, '#d8d3c4', fault);
      const text = st.sector === 1 && done >= 1 ? name + ' · Empty' : name;
      label(text, st.x + Math.sin(st.yaw) * 5.2, st.z + Math.cos(st.yaw) * 2.6 - 0.7,
        fault ? INK.warning : INK.bone, 15);
      continue;
    }
    if (peg[st.what]) {
      // One hook for the whole tool wall, as on the visor.
      if (st.what === STATION.harness) sign('hook', st.x, st.z, INK.lift);
      continue;
    }
    const [text, ink, x = st.x + Math.sin(st.yaw) * 7, z = st.z - 3.4] = fixtures[st.what];
    const cabinet = st.what === STATION.resupply;
    const bench = BENCHES[st.what], broken = bench && s.shop[bench].broken;
    const color = broken ? '#ff7141' : ink;
    const icon = { [STATION.lift]: 'lift', [STATION.cart]: 'cart', [STATION.resupply]: 'spray',
      [STATION.bench]: 'bench', [STATION.kitBench]: 'kitBench' }[st.what];
    sign(icon, st.x, st.z, color, broken);
    let name = text;
    if (cabinet && !me.mimic) name += ` · ${s.stock}`;
    if (st.what === STATION.cart) name += ` · ${s.ore}/${s.quota}`;
    if (st.what === STATION.kitBench && !me.mimic && !broken) name += ` · ×${s.shop.kits}`;
    // Claws do nothing to a steel vise.
    const tempting = me.mimic && st.what === STATION.kitBench && !broken && s.sabotage <= 0;
    label(tempting ? 'Tear up the kit bench' : name, x, z, tempting ? '#d8b8ff' : color, 17, false, [st.x, st.z]);
    if (broken || me.mimic) continue;
    if (st.what === STATION.bench && s.me.wear >= 1) label('Mend your harness', x, z - 2.2, '#ffc372', 15);
    else if (st.what === STATION.bench && s.shop.bench) label(`Mend the ${gear[s.shop.bench].short.toLowerCase()}`, x, z - 2.2, '#ffc372', 15);
  }
  // Only ring a public fixture or the lift's own bank. A job may also name
  // a person to help or an object to look for, whose location stays private.
  if (!me.mimic && goal) {
    const bank = banks(scenery).includes(goal);
    if (bank) sign('power', goal.x, goal.z, INK.cell);
    if (bank || scenery.stations.includes(goal)) {
      const [x, y] = at(goal.x, goal.z);
      obstacles.push({ left: x - 22, right: x + 22, top: y - 22, bottom: y + 22 });
      g.beginPath(); g.arc(x, y, 20, 0, Math.PI * 2);
      g.lineWidth = 8; g.strokeStyle = INK.enamel; g.stroke();
      g.lineWidth = 4; g.strokeStyle = INK.amber; g.stroke();
    }
  }
  sectorLabels(scenery).forEach(([x, z], i) => {
    const dark = i && !s.regions[i].lit;
    label(SECTORS[i], x, z, dark ? INK.warning : INK.bone, 19, false, null, dark ? 'shade' : null);
  });
  const dam = stop && scenery.stations.find((st) => st.what === stop.what && st.sector === stop.sector);
  if (dam) {
    const [u, v] = at(dam.x, dam.z);
    const x = u - (dam.what === STATION.valve ? 5 : 0);
    g.beginPath(); g.arc(x, v, 30, 0, Math.PI * 2);
    g.lineWidth = 7; g.strokeStyle = '#130e08'; g.stroke();
    g.lineWidth = 3; g.strokeStyle = INK.raw; g.stroke();
    obstacles.push({ left: x - 31, right: x + 31, top: v - 31, bottom: v + 31 });
    label('Spray stops here', dam.x, dam.z + 4, INK.warning, 15, true);
  }
  scenery.veins.forEach((v, i) => { if (s.veins[i] > 0) sign('seam', v.x, v.z, INK.amber); });
  for (const core of s.loose) sign('cell', core.x, core.z, INK.cell);
  for (const kit of s.kits) sign('kit', kit.x, kit.z, NEEDS.kit.ink);
  for (const t of s.tools) sign(gear[t.kit].icon, t.x, t.z, gear[t.kit].ink);
  if (!me.mimic) for (const h of s.heaps) sign('heap', h.x, h.z, INK.amber);
  for (const p of s.calls) beacon(p.x, p.z, Math.max(0, 1 - callAge(s, p)));
  if (me.mimic) {
    for (const c of s.clouds) {
      if (c.kind !== GAS.spore || !c.stage) continue;
      sign('spore', c.x, c.z, c.own ? '#89ffe1' : '#c098ff');
      if (c.own) label('Your spore', c.x, c.z, '#89ffe1', 15, true);
    }
  }

  const team = [...actors.values()].filter((a) => a.alive && !a.escaped && a.mimic === me.mimic);
  for (const a of team) {
    if (a.slot !== s.slot) label(name(a), a.x, a.z, INK.bone, 15, true);
  }
  // Keep the viewer's arrow above everyone else's in a crowded lift.
  for (const a of team.sort((a, b) => Number(a.slot === s.slot) - Number(b.slot === s.slot))) {
    const [u, v] = at(a.x, a.z);
    obstacles.push({ left: u - 12, right: u + 12, top: v - 15, bottom: v + 12 });
    g.save(); g.translate(u, v); g.rotate(Math.PI - a.yaw);
    g.fillStyle = a.slot === s.slot ? '#fff' : a.held ? INK.raw : me.mimic ? INK.bruise : '#9fd4ff';
    g.beginPath(); g.moveTo(0, -13); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath();
    g.strokeStyle = '#101014'; g.lineWidth = 3; g.stroke(); g.fill(); g.restore();
  }

  // Resolve all text together, giving warnings and teammates the first choice of space.
  // Move labels in canvas pixels so different seeds retain the same clearance.
  const placed = [...obstacles];
  const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const offsets = [[0, 0]];
  for (const distance of [24, 48, 72, 100, 132]) {
    offsets.push([0, -distance], [0, distance], [-distance, 0], [distance, 0],
      [-distance, -distance], [distance, -distance], [-distance, distance], [distance, distance]);
  }
  const arranged = [];
  for (const item of labels.sort((a, b) => a.priority - b.priority)) {
    const { text, u, v, px, width, color } = item;
    const position = offsets.map(([dx, dy]) => {
      const x = Math.max(width / 2 + 4, Math.min(canvas.width - width / 2 - 4, u + dx));
      const y = Math.max(px + 4, Math.min(795, v + dy));
      return { x, y, left: x - width / 2 - 3, right: x + width / 2 + 3, top: y - px, bottom: y + 4 };
    }).find(box => !placed.some(other => overlaps(box, other)));
    if (!position) continue;
    placed.push(position);
    arranged.push({ ...item, position });
  }
  for (const { u, v, origin, px, position } of arranged) {
    if (origin || Math.hypot(position.x - u, position.y - v) > 30) {
      g.strokeStyle = '#e9dfc788'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(...(origin ?? [u, v])); g.lineTo(position.x, position.y - px / 2); g.stroke();
    }
  }
  for (const { text, px, color, position, icon } of arranged) {
    g.font = `600 ${px}px Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`;
    g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#050607';
    const x = position.x + (icon ? px / 2 : 0);
    if (icon) paint(g, icon, position.left, position.y - px + 2, px, color);
    g.strokeText(text, x, position.y); g.fillStyle = color; g.fillText(text, x, position.y);
  }

  g.fillStyle = '#393733'; g.fillRect(38, 807, canvas.width - 76, 1);
  // Legend signs use the same shapes and colours as the plan.
  const legend = (icon, x, text, color) => {
    paint(g, icon, x, 825, 22, color);
    g.font = '600 17px Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif';
    g.textAlign = 'left'; g.fillStyle = INK.bone; g.fillText(text, x + 28, 842);
  };
  legend('seam', 45, 'Seam', INK.amber);
  legend('heap', 170, 'Richium', INK.amber);
  legend('cell', 315, 'Loose cell', INK.cell);
  legend('machine', 487, 'Machine', '#d8d3c4');
  if ((scenery.awake & AWAKE.caseCalls) && !(scenery.awake & AWAKE.salvage)) {
    beacon(...onPlan(67, 83.6), 0);
    g.fillStyle = INK.bone; g.fillText('Case call', 669, 842);
  } else legend('valve', 630, 'Spray pipe', INK.mist);
  legend('broken', 800, 'Broken', BROKEN);
}
