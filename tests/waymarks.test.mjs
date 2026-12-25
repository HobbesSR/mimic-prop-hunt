// The marks over places: what gets one, what a tool lights up, and where they sit on the screen.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { AWAKE, JOB, KIT, KIT_RACK, LOOSE, ORE_CAP, STATION, decode, loadCore } from '../web/src/core.js';
import { GLYPHS } from '../web/src/glyphs.js';
import { MACHINES, banks } from '../web/src/regions.js';
import { arrange, toolWork, waymarks } from '../web/src/waymarks.js';
import { NEEDS, bayPrompt, fault, gear, has } from '../web/src/workshop.js';

const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
const mine = (s) => ({ ...s.actors.find((a) => a.slot === s.slot) });

/** One miner alone in a lit mine, with every way to put them somewhere holding something. */
function bench(awake = 0, seed = 7) {
  const game = core.newGame(seed, 2, 1, awake), scenery = game.scenery(), slot = game.join(0);
  const at = (place, kit, hands) => {
    game.pose({ power: Array(8).fill(1), actors: [{ slot, x: place.x + Math.sin(place.yaw) * 1.1, z: place.z + Math.cos(place.yaw) * 1.1, yaw: place.yaw, pitch: -0.3 }] });
    game.gear(slot, kit, hands);
    game.input(slot, { seq: 0, buttons: 0, mx: 0, mz: 0, yaw: place.yaw, pitch: -0.3 });
    game.step();
    return decode(game.snapshot(slot));
  };
  return { game, scenery, slot, at, find: (what, sector) => scenery.stations.findIndex((st) => st.what === what && (sector === undefined || st.sector === sector)) };
}

test('a mark never depends on a prop, a disguise or a hunter', () => {
  const blind = (s) => new Proxy(s, { get(o, k) {
    assert.ok(!['disguised', 'used', 'actors', 'calls', 'clouds', 'events'].includes(k), `waymarks looked at ${String(k)}`);
    return o[k];
  } });
  for (const seed of [3, 11, 42]) {
    const game = core.newGame(seed, 4, 3), whole = game.scenery();
    const scenery = new Proxy(whole, { get(o, k) { assert.notEqual(k, 'props'); return o[k]; } });
    for (let i = 0; i < 40; i++) {
      for (let t = 0; t < 120; t++) game.step();
      for (let slot = 0; slot < 4; slot++) {
        const s = decode(game.snapshot(slot));
        const known = new Set([...whole.stations, ...whole.veins, ...banks(whole), ...s.loose, ...s.kits, ...s.heaps]);
        for (const kit of Object.values(KIT)) {
          for (const mark of waymarks(blind(s), scenery, { ...mine(s), kit })) assert.ok(known.has(mark.at), mark.text);
        }
      }
    }
    game.free();
  }
});

test('a tool lights up a place exactly when the rules let it work there', () => {
  const { game, scenery, at, find } = bench(AWAKE.toolWear);
  const press = find(STATION.kitBench), vise = find(STATION.bench), machine = find(STATION.machine, 1), pipe = find(STATION.valve, 2);
  const lit = (s, kit, place) => toolWork(s, scenery, { ...mine(s), kit }).spots.some((p) => p.at === place);
  const work = [JOB.repair, JOB.assemble, JOB.mine];
  const agree = (id, kit, hands, want) => {
    const place = scenery.stations[id], s = at(place, kit, hands);
    assert.equal(work.includes(s.me.offer), want, `the rules, for tool ${kit} at station ${id}: ${s.me.offer}`);
    assert.equal(lit(s, kit, place), want, `the mark, for tool ${kit} at station ${id}`);
  };
  agree(press, KIT.crimper, {}, true);
  for (const id of [press, vise, machine]) agree(id, KIT.drill, {}, false);
  for (const id of [press, vise]) agree(id, KIT.wrench, {}, false);
  game.break(press); game.break(vise); game.break(machine);
  game.works(pipe, true, 0);
  for (const id of [press, vise]) { agree(id, KIT.wrench, {}, true); agree(id, KIT.crimper, {}, false); agree(id, KIT.harness, {}, false); }
  for (const id of [machine, pipe]) agree(id, KIT.wrench, { parts: true }, true);
  // Without a kit it is still the wrench's job. The mark stays and says what is missing.
  const bare = at(scenery.stations[machine], KIT.wrench);
  assert.notEqual(bare.me.offer, JOB.repair);
  assert.match(toolWork(bare, scenery, mine(bare)).spots.find((p) => p.at === scenery.stations[machine]).text, /Needs a kit/);

  const seam = scenery.veins.find((v, i) => { const s = at(v, KIT.drill); return s.veins[i] > 0 && s.me.offer === JOB.mine; });
  assert.ok(seam && lit(at(seam, KIT.drill), KIT.drill, seam));
  assert.ok(!lit(at(seam, KIT.crimper), KIT.crimper, seam));
  game.free();
});

test('a broken thing asks for exactly what the rules ask for, and says so on its mark', () => {
  const { game, scenery, at, find } = bench();
  const machine = find(STATION.machine, 1), burst = find(STATION.valve, 2), leak = find(STATION.valve, 3), press = find(STATION.kitBench), vise = find(STATION.bench);
  const loads = [{}, { parts: true }, { cells: 1 }];
  const whole = at(scenery.stations[burst], KIT.wrench);
  for (const id of [burst, leak, press, vise]) assert.equal(fault(scenery.stations[id], whole), null);
  game.break(press); game.break(vise); game.works(burst, true, 0); game.break(leak);
  for (const [id, job] of [[machine, JOB.repair], [burst, JOB.repair], [leak, JOB.seal], [press, JOB.repair], [vise, JOB.repair]]) {
    const place = scenery.stations[id];
    for (const kit of Object.values(KIT)) for (const load of loads) {
      const s = at(place, kit, load), wrong = fault(place, s), ready = wrong.needs.every((need) => has(need, kit, s.me));
      // A bench is mended with nothing in hand but the wrench, and the prompt says to put the rest down.
      if (ready && s.me.laden && [press, vise].includes(id)) { assert.notEqual(s.me.offer, job); continue; }
      assert.equal(s.me.offer === job, ready, `station ${id} with tool ${kit} and ${JSON.stringify(load)}`);
      const mark = waymarks(s, scenery, { ...mine(s), kit }).find((m) => m.at === place);
      if (!mark) continue;
      assert.ok(mark.broken);
      assert.deepEqual(mark.needs.map((n) => [n.icon, n.have]), wrong.needs.map((need) => [need, has(need, kit, s.me)]));
    }
  }
  const s = at(scenery.stations[press], KIT.none);
  for (const what of [STATION.kitBench, STATION.bench]) assert.deepEqual(bayPrompt(what, s.shop, { kit: KIT.none })[3], fault({ what }, s), 'the prompt and the mark agree');
  game.free();
});

test('every sign that anything asks for has been drawn', async () => {
  const page = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const { game, scenery, at } = bench();
  const s = at(scenery.stations[0], KIT.none);
  const asked = [...page.matchAll(/data-sign="(\w+)"/g)].map((m) => m[1]);
  assert.ok(asked.length > 9);
  for (const { icon, uses } of Object.values(gear)) asked.push(icon, ...uses.map(([name]) => name));
  for (const kit of Object.values(KIT)) asked.push(...waymarks(s, scenery, { ...mine(s), kit }).map((m) => m.icon), ...toolWork(s, scenery, { ...mine(s), kit }).spots.map((p) => p.icon));
  asked.push('broken', ...Object.keys(NEEDS), ...Object.values(MACHINES).map((m) => m.icon));
  for (const name of new Set(asked)) assert.ok(GLYPHS[name], `no sign called ${name}`);
  game.free();
});

test('richium on the floor is marked for whoever can carry it, until enough has been cut', () => {
  const { game, scenery, at } = bench();
  const spot = scenery.stations.find((st) => st.what === STATION.cart), heap = { x: spot.x + 6, z: spot.z + 6 };
  game.heap(heap.x, heap.z, 3);
  const s = at(spot, KIT.harness), me = mine(s);
  assert.equal(s.heaps.length, 1);
  assert.equal(s.heaps[0].lumps, 3);
  assert.ok(toolWork(s, scenery, me).spots.some((p) => p.at === s.heaps[0]));
  assert.match(waymarks(s, scenery, me).find((m) => m.at === s.heaps[0]).text, /3/);
  // What is still in the rock is no use to anybody once the floor holds enough.
  const plenty = { ...s, heaps: [{ ...s.heaps[0], lumps: s.quota }] };
  const drill = toolWork(plenty, scenery, { ...me, kit: KIT.drill });
  assert.equal(drill.line, 'Enough is cut. It needs carrying');
  assert.equal(drill.spots.length, 0);
  const full = { ...s, ore: s.quota };
  assert.ok(!waymarks(full, scenery, me).some((m) => m.at === s.heaps[0]));
  game.free();
});

test('a pick is only sent to seams with something loose in them', () => {
  const { game, scenery, at } = bench();
  const s = at(scenery.veins[0], KIT.none), me = mine(s);
  const deep = { ...s, veins: s.veins.map(() => ORE_CAP - LOOSE) };
  assert.ok(waymarks(s, scenery, me).some((m) => m.icon === 'seam'));
  assert.ok(!waymarks(deep, scenery, me).some((m) => m.icon === 'seam'));
  assert.ok(waymarks(deep, scenery, { ...me, kit: KIT.drill }).some((m) => m.icon === 'seam'));
  game.free();
});

test('an armful is as many lumps as one pair of arms will take', () => {
  const { game, scenery, at } = bench();
  const seam = scenery.veins[0];
  const s = at(seam, KIT.drill, { ore: ORE_CAP });
  assert.equal(s.me.ore, ORE_CAP);
  assert.ok(s.me.laden);
  assert.notEqual(s.me.offer, JOB.mine);
  game.free();
});

test('a tool with nothing to do says so, and lights nothing', () => {
  const { game, scenery, at, find } = bench();
  const s = at(scenery.stations[find(STATION.kitBench)], KIT.crimper), me = mine(s);
  const idle = (kit, change, line) => {
    const found = toolWork({ ...s, ...change }, scenery, { ...me, kit });
    assert.equal(found.line, line);
    assert.equal(found.spots.length, 0);
    assert.ok(waymarks({ ...s, ...change }, scenery, { ...me, kit }).every((m) => !m.tool));
  };
  idle(KIT.crimper, { shop: { ...s.shop, kits: KIT_RACK } }, 'The rack is full of kits');
  idle(KIT.crimper, { shop: { ...s.shop, press: { broken: true } } }, 'The kit bench is broken');
  idle(KIT.drill, { ore: s.quota }, 'Dig out the roots in the fog');
  idle(KIT.drill, { veins: s.veins.map(() => 0) }, 'Every seam is cut out');
  const worn = { ...s.me, harnessed: true };
  idle(KIT.harness, { me: worn }, 'Two hooks, for cells and richium');
  idle(KIT.harness, { me: { ...worn, cells: 1 } }, 'One hook free');
  idle(KIT.harness, { me: { ...worn, cells: 1, ore: 3 } }, 'Both hooks full');
  idle(KIT.harness, { me: { ...worn, wear: 1 }, shop: { ...s.shop, vise: { broken: true } } }, 'Torn, and the repair bench is broken');
  idle(KIT.wrench, { regions: s.regions.map((r) => ({ ...r, broken: false })) }, 'Nothing needs the wrench');
  // Every machine starts broken, and the pump is the one that everybody's spray comes from.
  const [first] = toolWork(s, scenery, { ...me, kit: KIT.wrench }).spots;
  assert.equal(first.at, scenery.stations[find(STATION.machine, 5)]);
  game.free();
});

test('a torn harness wants the repair bench and nothing else', () => {
  const { game, scenery, at, find } = bench();
  const vise = scenery.stations[find(STATION.bench)], floor = scenery.stations[find(STATION.cart)];
  game.heap(floor.x + 6, floor.z + 6, 3);
  const sound = at(vise, KIT.harness), torn = at(vise, KIT.harness, { torn: true });
  assert.ok(sound.me.harnessed && !mine(sound).torn && sound.me.offer === JOB.none);
  assert.ok(!torn.me.harnessed && mine(torn).torn && torn.me.offer === JOB.rebuild);
  assert.deepEqual(toolWork(torn, scenery, mine(torn)).spots.map((p) => p.at), [vise]);
  assert.ok(waymarks(torn, scenery, mine(torn)).find((m) => m.at === vise).lead);
  // One that holds has two hooks. Each takes a cell or an armful, and neither fills the hands.
  const cell = at(vise, KIT.harness, { cells: 1, ore: ORE_CAP }), arms = at(vise, KIT.harness, { cells: 1, ore: ORE_CAP, torn: true });
  assert.deepEqual([cell.me.cells, cell.me.ore, cell.me.laden, mine(cell).cells], [1, ORE_CAP, false, 1]);
  assert.deepEqual([arms.me.cells, arms.me.ore, arms.me.laden], [1, 0, true]);
  assert.equal(mine(at(vise, KIT.harness, { cells: 2 })).cells, 2);
  game.free();
});

test('marks behind rock ride over the crosshair, and none covers another or leaves the screen', () => {
  const mark = (px, d, more = {}) => ({ d, text: 'Excavation · Pump', short: 'Excavation', tool: false, lead: false, px, ...more });
  const [width, height] = [1040, 640];
  for (const seen of [0, 1]) {
    const marks = [520, 530, 540, 700, 1000, 60, 2000].map((x, i) => mark(x, 20 + i));
    marks.push(mark(3000, 50, { tool: true, lead: true, needs: [{}, {}] }));
    marks[0].needs = [{}, {}];
    const out = arrange(marks, width, height, (m) => ({ p: { x: m.px, y: 330 }, seen, left: false }));
    assert.equal(out.filter((m) => m.lead).length, 1);
    assert.equal(out.find((m) => m.lead).side, 'right', 'the one your tool is for waits at the edge');
    assert.ok(!out.some((m) => m.px === 2000), 'and nothing else does');
    assert.equal(out.filter((m) => m.named && !m.lead).length, 1, 'only the one you face says more than its name');
    for (const a of out) {
      assert.ok(a.from > -20 && a.to < width + 20, `${a.from} to ${a.to}`);
      if (!seen && !a.lead) assert.ok(a.py <= 0.31 * height, `clear of the crosshair at ${a.py}`);
      for (const b of out) if (a !== b) assert.ok(a.from >= b.to || b.from >= a.to || Math.abs(a.py - b.py) >= 25, `${a.px} covers ${b.px}`);
    }
  }
});
