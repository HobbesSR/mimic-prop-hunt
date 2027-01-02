// The marks over places: what gets one, what a tool lights up, and where they sit on the screen.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { AWAKE, JOB, KIT, KIT_RACK, LIFT, LOOSE, ORE_CAP, STATION, decode, loadCore } from '../web/src/core.js';
import { doorSigns } from '../web/src/gfx/boards.js';
import { shaftReadings } from '../web/src/gfx/shaft-plan.js';
import { GLYPHS } from '../web/src/glyphs.js';
import { MACHINES, banks, lastLegs } from '../web/src/regions.js';
import { describe, facts, spoken } from '../web/src/card.js';
import { readings } from '../web/src/dashboard.js';
import { cause, reaches, sprayOrder, stoppage } from '../web/src/spray-line.js';
import { TOP, arrange, hang, toolWork, waymarks } from '../web/src/waymarks.js';
import { NEEDS, bayPrompt, fault, gear, has, oreRoom } from '../web/src/workshop.js';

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
    assert.ok(!['disguised', 'used', 'cleared', 'actors', 'calls', 'clouds', 'events', 'focusId', 'scan', 'work'].includes(k), `waymarks looked at ${String(k)}`);
    return o[k];
  } });
  for (const seed of [3, 11, 42]) {
    const game = core.newGame(seed, 4, 3), whole = game.scenery();
    const scenery = new Proxy(whole, { get(o, k) { assert.notEqual(k, 'props'); return o[k]; } });
    for (let i = 0; i < 40; i++) {
      for (let t = 0; t < 120; t++) game.step();
      for (let slot = 0; slot < 4; slot++) {
        const s = decode(game.snapshot(slot));
        s.me = blind(s.me);
        const known = new Set([...whole.stations, ...whole.veins, ...banks(whole), ...s.loose, ...s.kits, ...s.heaps, ...s.tools]);
        for (const kit of Object.values(KIT)) {
          for (const mark of waymarks(blind(s), scenery, { ...mine(s), kit })) assert.ok(known.has(mark.at), mark.card.name);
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
  agree(pipe, KIT.crimper, { parts: true }, true);
  agree(machine, KIT.crimper, { parts: true }, false);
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
  const short = find(STATION.receptacle, 4), burnt = find(STATION.receptacle, 5);
  const loads = [{}, { parts: true }, { cells: 1 }];
  const whole = at(scenery.stations[burst], KIT.wrench);
  for (const id of [burst, leak, press, vise, short, burnt]) assert.equal(fault(scenery.stations[id], whole), null);
  game.break(press); game.break(vise); game.works(burst, true, 0); game.break(leak);
  // An empty cradle, so that there is no cell to pull in place of the work.
  for (const [id, leaking] of [[short, 1], [burnt, 0]]) {
    const { x, z } = scenery.stations[id];
    game.cell(scenery.props.findIndex((p) => p.x === x && p.z === z), false);
    game.works(id, true, leaking);
  }
  for (const [id, job] of [[machine, JOB.repair], [burst, JOB.repair], [leak, JOB.seal], [short, JOB.seal], [burnt, JOB.repair], [press, JOB.repair], [vise, JOB.repair]]) {
    const place = scenery.stations[id];
    for (const kit of Object.values(KIT)) for (const load of loads) {
      const s = at(place, kit, load), wrong = fault(place, s), ready = wrong.needs.every((need) => has(need, kit, s.me));
      // A bench is mended with nothing in hand but the wrench, and the prompt says to put the rest down.
      if (ready && s.me.laden && [press, vise].includes(id)) { assert.notEqual(s.me.offer, job); continue; }
      assert.equal(s.me.offer === job, ready, `station ${id} with tool ${kit} and ${JSON.stringify(load)}`);
      const mark = waymarks(s, scenery, { ...mine(s), kit }).find((m) => m.at === place);
      if (!mark) continue;
      assert.ok(mark.broken);
      assert.deepEqual(mark.card.needs.map((n) => [n.icon, n.have]), wrong.needs.map((need) => [need, has(need, kit, s.me)]));
    }
  }
  const s = at(scenery.stations[press], KIT.none);
  for (const what of [STATION.kitBench, STATION.bench]) assert.deepEqual(bayPrompt(what, s.shop, { kit: KIT.none })[3], fault({ what }, s), 'the prompt and the mark agree');
  game.free();
});

test('a short is marked for everybody and from anywhere, and a burnt-out cradle only from nearby', () => {
  const { game, scenery, at, find } = bench();
  const far = scenery.stations[find(STATION.lift)], id = find(STATION.receptacle, 5), place = scenery.stations[id];
  const mark = (kit) => { const s = at(far, kit); return [s, waymarks(s, scenery, { ...mine(s), kit }).find((m) => m.at === place)]; };
  assert.equal(mark(KIT.none)[1], undefined, 'a whole one has no mark');
  // Mending one with no cell in it brings no light back, so the wrench isn't sent to those.
  game.cell(scenery.props.findIndex((p) => p.x === place.x && p.z === place.z), true);
  game.works(id, true, 1);
  for (const kit of Object.values(KIT)) {
    const [s, m] = mark(kit);
    assert.equal(s.shorts, 1);
    assert.ok(m.urgent && m.broken && m.card.name === 'Cradle' && m.card.state.text === 'Shorting' && m.card.of[0].text === 'Excavation', `with tool ${kit}`);
  }
  game.works(id, true, 0);
  const [s, m] = mark(KIT.none);
  assert.equal(s.shorts, 0);
  assert.equal(m, undefined);
  assert.equal(mark(KIT.wrench)[1].urgent, false, 'the wrench is for it, and nothing hurries');
  // With none to spare, even a burnt-out cradle with no cell in it is worth the wrench.
  game.cell(scenery.props.findIndex((p) => p.x === place.x && p.z === place.z), false);
  assert.equal(mark(KIT.wrench)[1], undefined);
  assert.equal(lastLegs(mark(KIT.none)[0]), null);
  for (const sector of [1, 2]) game.works(find(STATION.receptacle, sector), true, 0);
  assert.deepEqual(lastLegs(mark(KIT.none)[0]), [3, 4]);
  assert.equal(mark(KIT.wrench)[1].card.state.text, 'Burnt out');
  game.free();
});

test('the Shaft survey responds to public fittings and ignores the contents of the mine', () => {
  const { game, scenery } = bench();
  const s = decode(game.snapshot(0)), key = () => shaftReadings(scenery, s);
  const first = key(), sockets = new Set(scenery.sockets.map(p => p.handle));
  s.disguised = [{ x: 42, z: 14, used: true }];
  s.used = s.used.map((used, i) => sockets.has(i) ? used : 1 - used);
  s.stock++;
  for (const r of s.regions) { r.wear += 0.1; r.tap++; }
  assert.equal(key(), first, 'a disguise, a lid, wear and the amount of spray stay off the board');
  for (const handle of sockets) {
    s.used[handle] ^= 1;
    assert.notEqual(key(), first, 'every socket has its own lamp');
    s.used[handle] ^= 1;
  }
  for (const field of ['cell', 'dead', 'shorting', 'running', 'leaking', 'burst', 'collar']) {
    s.regions[1][field] = !s.regions[1][field];
    assert.notEqual(key(), first, field);
    s.regions[1][field] = !s.regions[1][field];
  }
  game.free();
});

test('door signs point back to the lift from both sides and follow this mine’s valve order', () => {
  for (const seed of [4, 33]) {
    const { game, scenery } = bench(0, seed);
    const taps = [], exits = [], trunk = [];
    for (const door of scenery.doors) {
      for (const { destinations, valve } of doorSigns(scenery, door)) {
        if (valve) taps.push([valve, destinations[0].icons[0]]);
        else if (destinations.length === 2) {
          const icons = destinations.map(place => place.icons[0]);
          assert.deepEqual(icons, door.x < LIFT.x ? ['lift', 'pump'] : ['pump', 'lift']);
          exits.push(door.x);
        } else trunk.push(destinations[0].icons);
      }
    }
    assert.equal(exits.length, 4);
    assert.deepEqual(trunk.sort(), [['cell', 'seam'], ['lift']]);
    assert.deepEqual(taps.sort(([a], [b]) => a - b), sprayOrder(scenery).map((sector, i) => [i + 1, MACHINES[sector]?.sign ?? 'lift']));
    game.free();
  }
});

test('the spray gets just as far down the line as the screen says, and the mark for what stops it can be seen from anywhere', () => {
  for (const seed of [7, 4]) for (const wrong of [null, 'pump', [1], [2], [3], [4], [5], [1, 4], ['pump', 3]]) {
    const { game, scenery, at, find } = bench(0, seed), pump = find(STATION.machine, 5), faults = [wrong ?? []].flat();
    at(scenery.stations[find(STATION.cart)], KIT.none);
    game.works(pump, faults.includes('pump'));
    for (const r of faults) if (r !== 'pump') game.works(find(STATION.valve, r), true);
    const read = () => decode(game.snapshot(0)), before = read();
    // Long enough for every tap on the way and then some of the tank.
    for (let i = 0; i < 60 * 45; i++) game.step();
    const s = read(), stop = stoppage(s, scenery), order = sprayOrder(scenery), said = `mine ${seed} with ${wrong ?? 'nothing'} broken`;
    for (const r of order.slice(0, -1)) assert.equal(s.regions[r].tap > before.regions[r].tap, reaches(s, scenery, r), `${said}: the tap in region ${r}`);
    assert.equal(s.stock > before.stock, !stop, `${said}: the tank`);
    assert.equal(stop?.sector, faults.includes('pump') ? 5 : order.find((r) => faults.includes(r)), said);
    const marks = waymarks(s, scenery, { ...mine(s), kit: KIT.none });
    if (stop) assert.match(cause(stop), stop.what === STATION.machine ? /^The pump in Excavation is broken$/ : /^The pipe has burst in \w+$/);
    if (stop?.what === STATION.valve) {
      const mark = marks.find(m => m.at === scenery.stations[find(STATION.valve, stop.sector)]);
      assert.ok(mark?.broken && mark.stops && !mark.quiet, said);
      const number = order.indexOf(stop.sector) + 1;
      assert.equal(readings(s, scenery).tank.stop.number, number, said);
      assert.equal(mark.card.of[0].number, number, said);
    }
    game.free();
  }
});

test('each leak appears once, including one in the pump room, and a shut leak still needs repair', () => {
  const { game, scenery, find } = bench(0, 33);
  const valve = find(STATION.valve, 5), pump = find(STATION.machine, 5);
  const read = hive => readings(decode(game.snapshot(0)), scenery, hive);
  game.break(valve);
  game.break(find(STATION.valve, 3));
  const leaks = hive => read(hive).lamps.map(lamp => lamp.number).sort();
  assert.deepEqual(leaks(false), [1, 4]);
  game.works(pump, false);
  assert.deepEqual(leaks(false), [4]);
  assert.deepEqual(leaks(true), [1, 4]);
  assert.equal(read(false).tank.stop.flag, 'leak');
  game.works(valve, true, 0);
  assert.equal(read(false).tank.stop.flag, 'pipeTool');
  game.works(valve, false);
  assert.equal(read(false).tank.stop.number, 4);
  assert.deepEqual(leaks(false), []);
  game.free();
});

test('every pipe has a mark, and only a broken one or one with the spray you are short of stands out', () => {
  const { game, scenery, at, find } = bench(), tap = scenery.stations[find(STATION.valve, 2)];
  const mark = (charges) => { const s = decode(game.snapshot(0)); return waymarks({ ...s, me: { ...s.me, charges } }, scenery, { ...mine(s), kit: KIT.none }).find((m) => m.at === tap); };
  at(scenery.stations[find(STATION.cart)], KIT.none);
  assert.deepEqual([mark(0).quiet, mark(0).card.state.text, mark(0).card.needs.map((n) => [n.icon, n.place])], [true, 'Dry', [['pump', 'Excavation']]], 'nobody is sent to a dry one, and it says what it is waiting for');
  game.works(find(STATION.machine, 5), false);
  for (let i = 0; i < 60 * 40; i++) game.step();
  assert.deepEqual([mark(0).quiet, mark(9).quiet, mark(0).card.state.text, mark(0).card.needs], [false, true, '1 spray', []]);
  // The crew's collars make a whole pipe worth a look from close by, and no other.
  const store = (collars, more = {}) => {
    const s = decode(game.snapshot(0)), me = { ...mine(s), x: tap.x + 9, z: tap.z, kit: KIT.none, ...more };
    s.shop.collars = collars;
    s.me.charges = 9;
    const { quiet, card } = waymarks(s, scenery, me).find((m) => m.at === tap);
    return [quiet, card.needs.map((n) => [n.icon, n.have])];
  };
  assert.deepEqual(store(0), [true, []]);
  assert.deepEqual(store(1), [false, [['collar', true]]]);
  assert.equal(store(1, { x: tap.x + 60 })[0], true, 'a distant one stays quiet');
  game.collar(2);
  assert.deepEqual(store(1), [true, []], 'it has one on already');
  game.works(find(STATION.valve, 2), true);
  assert.deepEqual([mark(9).quiet, mark(9).broken], [false, true]);
  const valves = scenery.stations.filter(st => st.what === STATION.valve);
  const marked = s => waymarks(s, scenery, mine(s)).filter(m => m.at.what === STATION.valve).map(m => m.at);
  assert.deepEqual(marked(decode(game.snapshot(0))), valves, 'the Shaft has its own valve too');
  assert.deepEqual(marked(at(tap, KIT.none)), valves.filter(st => st.sector), 'each regional valve can be found from afar');
  game.free();
});

test('every place says what it is, what it belongs to, how it is and what it wants, in that order', () => {
  const { game, scenery, at, find } = bench();
  at(scenery.stations[find(STATION.cart)], KIT.wrench, { parts: true });
  for (const st of scenery.stations) for (const broken of [false, true]) {
    if (broken && [STATION.lift, STATION.cart, STATION.resupply, STATION.harness, STATION.wrench, STATION.drill, STATION.crimper].includes(st.what)) continue;
    if (broken) game.works(scenery.stations.indexOf(st), true);
    const s = decode(game.snapshot(0)), card = describe(st, s, scenery, { ...mine(s), kit: KIT.wrench });
    if (!card) { assert.ok([STATION.wrench, STATION.drill, STATION.crimper].includes(st.what), `no card for a fixture of kind ${st.what}`); continue; }
    assert.ok(card.name && card.state.text && ['good', 'idle', 'bad'].includes(card.state.tone), card.name);
    for (const icon of [card.icon, ...card.of.map((o) => o.icon), ...card.needs.map((n) => n.icon)]) assert.ok(!icon || GLYPHS[icon], `no sign called ${icon}`);
    const wrong = fault(st, s);
    assert.equal(card.broken, !!wrong);
    if (wrong) assert.deepEqual([card.state.text, card.needs.map((n) => [n.icon, n.have])], [wrong.state, wrong.needs.map((n) => [n, has(n, KIT.wrench, s.me)])], card.name);
    const line = facts(card, true), order = ['class="of"', 'class="state', 'class="wants"'].map((part) => line.indexOf(part)).filter((k) => k >= 0);
    assert.deepEqual(order, order.toSorted((a, b) => a - b));
    assert.doesNotMatch(line + spoken(card), /undefined|NaN|null/);
  }
  game.free();
});

test('both dashboards count down the last call, then show the ordinary ride', () => {
  const { game, scenery } = bench();
  const frame = game.snapshot(0);
  assert.equal(readings(decode(frame), scenery).lastCall, '');
  frame[11] = 2.25;
  const waiting = decode(frame);
  assert.equal(waiting.liftT, 0);
  for (const hive of [false, true]) {
    const r = readings(waiting, scenery, hive);
    assert.match(r.lastCall, /Winch shuts down in 3 s/);
    assert.ok(r.says.includes(r.lastCall));
  }
  frame[10] = 1;
  const called = readings(decode(frame), scenery);
  assert.deepEqual([called.lastCall, called.lift, called.seconds], ['', 'coming', 3]);
  game.free();
});

test('the dashboard tells the crew what the lift wants, how the grid is and what stops the spray, and the hive less', () => {
  const { game, scenery, at, find } = bench();
  at(scenery.stations[find(STATION.cart)], KIT.none);
  const s = decode(game.snapshot(0)), r = readings(s, scenery);
  assert.equal(r.cells.length, s.coresNeeded);
  assert.equal(r.cells.filter((k) => k === 'box').length, s.toFind);
  assert.equal(r.cells.filter((k) => k === 'in').length, s.cores);
  assert.equal(r.cells.filter((k) => k === 'out').length, s.coresNeeded - s.cores - s.toFind);
  assert.deepEqual([r.ore.length, r.lift, r.tank.stock, r.tank.stop.icon, r.tank.stop.place], [s.quota, 'waiting', s.stock, 'pump', 'Excavation']);
  assert.equal(readings(s, scenery, true).tank, null, 'the hive is not told what is in the tank');
  assert.doesNotMatch(readings(s, scenery, true).says, /tank|pump/i);
  const stocked = { ...s, shop: { ...s.shop, collars: 2 } };
  assert.deepEqual([r.tank.collars, readings(stocked, scenery).tank.collars], [0, 2]);
  assert.match(readings(stocked, scenery).says, /2 pipe collars to fit$/);
  assert.equal(readings({ ...s, cores: s.coresNeeded, toFind: 0, ore: s.quota }, scenery).lift, 'ready');
  const lost = readings({ ...s, grid: 0 }, scenery);
  assert.deepEqual([lost.state, lost.lamps.length], ['dead', 0]);
  game.works(find(STATION.receptacle, 3), true, 1);
  assert.deepEqual(readings(decode(game.snapshot(0)), scenery).lamps.map((l) => [l.icon, l.text]), [['power', 'Maintenance']]);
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
  asked.push('broken', ...Object.keys(NEEDS), ...Object.values(MACHINES).flatMap((m) => [m.icon, m.sign]), 'box');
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
  assert.match(waymarks(s, scenery, me).find((m) => m.at === s.heaps[0]).card.state.text, /^3 lumps$/);
  // What is still in the rock is no use to anybody once the floor holds enough.
  const plenty = { ...s, heaps: [{ ...s.heaps[0], lumps: s.quota }] };
  const drill = toolWork(plenty, scenery, { ...me, kit: KIT.drill });
  assert.equal(drill.line, 'Enough is cut. It needs carrying');
  assert.equal(drill.spots.length, 0);
  const full = { ...s, ore: s.quota };
  assert.ok(!waymarks(full, scenery, me).some((m) => m.at === s.heaps[0]));
  game.free();
});

test('a tool left on the floor is marked from anywhere for bare hands, and from nearby for the rest', () => {
  const { game, scenery, at, find } = bench();
  const hook = scenery.stations[find(STATION.harness)], far = scenery.veins.toSorted((a, b) => Math.hypot(b.x - hook.x, b.z - hook.z) - Math.hypot(a.x - hook.x, a.z - hook.z))[0];
  const marked = (s) => waymarks(s, scenery, mine(s)).find((m) => m.at === s.tools[0]);
  assert.deepEqual(at(hook, KIT.none).tools, []);
  assert.equal(at(hook, KIT.none).shop.rack[KIT.harness - 1], 0, 'the last shift never brought it back');
  game.leaveTool(far.x + Math.sin(far.yaw) * 1.6, far.z + Math.cos(far.yaw) * 1.6, KIT.drill);
  const bare = at(hook, KIT.none);
  assert.equal(bare.tools[0].kit, KIT.drill);
  assert.equal(marked(bare).card.name, gear[KIT.drill].name);
  assert.ok(!marked(at(hook, KIT.wrench)), 'whoever wears one has no need to cross the mine');
  assert.ok(marked(at(far, KIT.wrench)));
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
  const vise = { ...s.shop, vise: { broken: false } };
  const harness = { kit: KIT.harness, ready: true };
  assert.match(bayPrompt(STATION.bench, vise, { ...harness, wear: 0.19 })[1], /harness is sound/);
  assert.match(bayPrompt(STATION.bench, vise, { ...harness, wear: 0.2 })[1], /tighten your harness/);
  for (const [kit, name] of [[KIT.harness, 'harness'], [KIT.drill, 'drill'], [KIT.crimper, 'crimper']]) {
    const worn = { kit, ready: true, wear: 0.2 };
    const action = kit === KIT.harness ? 'tighten' : 'refurbish';
    assert.deepEqual(bayPrompt(STATION.bench, vise, worn).slice(0, 2), ['E', `Hold to ${action} your ${name} · One lead`]);
    assert.equal(bayPrompt(STATION.bench, vise, { ...worn, wear: 0.19 })[0], '');
    const spot = toolWork({ ...s, shop: vise, me: { ...s.me, wear: worn.wear } }, scenery, { ...me, kit })
      .spots.find(p => p.at.what === STATION.bench);
    assert.equal(spot.text.toLowerCase(), `${action} your ${name}`);
    assert.deepEqual(bayPrompt(STATION.bench, vise, { kit, ready: true, wear: 1 }).slice(0, 2), ['E', `Hold to mend your ${name}`]);
    assert.match(bayPrompt(STATION.bench, vise, { kit, wear: 1 })[1], /Empty your hands/);
  }
  for (const kit of [KIT.none, KIT.wrench, KIT.drill]) assert.equal(bayPrompt(STATION.bench, vise, { kit })[0], '');
  assert.equal(bayPrompt(STATION.kitBench, { ...s.shop, kits: 0, press: { broken: false } }, { kit: KIT.crimper, wear: 1 })[0], '', 'a broken crimper makes nothing');
  assert.match(bayPrompt(STATION.kitBench, { ...s.shop, kits: 1, press: { broken: false } }, { kit: KIT.crimper })[1], /Tap to take.*Hold to make/);
  assert.match(bayPrompt(STATION.kitBench, { ...s.shop, kits: 0, press: { broken: false } }, { kit: KIT.crimper })[1], /Hold to make/);
  assert.match(bayPrompt(STATION.kitBench, { ...s.shop, kits: KIT_RACK, press: { broken: false } }, { kit: KIT.crimper })[1], /Take/);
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

test('the cell card and the harness mark agree with how much the core lets a miner load', () => {
  const { game, scenery, at, find } = bench();
  const vise = scenery.stations[find(STATION.bench)];
  const cell = { x: vise.x + 2, z: vise.z };
  for (const load of [{}, { ore: ORE_CAP }, { ore: ORE_CAP + 1 }, { cells: 1 }, { cells: 1, ore: 1 }, { cells: 2 }, { parts: true }]) {
    const s = at(vise, KIT.harness, load), why = JSON.stringify(load);
    // Ask for more than fits. The core stops at the last lump the hooks will take.
    const full = at(vise, KIT.harness, { ...load, ore: 99 });
    const room = full.me.ore - s.me.ore;
    assert.equal(oreRoom(s.me), room, why);
    const me = mine(s), card = describe(cell, s, scenery, me, 'cell');
    const marked = toolWork({ ...s, loose: [cell] }, scenery, me).spots.some((p) => p.at === cell);
    assert.equal(card.needs[0].have, room >= ORE_CAP, why);
    assert.equal(marked, card.needs[0].have, why);
  }
  game.free();
});

test('a broken tool wants the repair bench and nothing else', () => {
  const { game, scenery, at, find } = bench();
  const vise = scenery.stations[find(STATION.bench)], floor = scenery.stations[find(STATION.cart)];
  game.heap(floor.x + 6, floor.z + 6, 3);
  const sound = at(vise, KIT.harness), torn = at(vise, KIT.harness, { broken: true });
  assert.ok(sound.me.harnessed && !mine(sound).broken && sound.me.offer === JOB.none);
  assert.ok(!torn.me.harnessed && mine(torn).broken && torn.me.offer === JOB.rebuild);
  assert.deepEqual(toolWork(torn, scenery, mine(torn)).spots.map((p) => p.at), [vise]);
  assert.ok(waymarks(torn, scenery, mine(torn)).find((m) => m.at === vise).lead);
  for (const kit of [KIT.drill, KIT.crimper]) {
    const s = at(vise, kit, { broken: true });
    assert.ok(mine(s).kit === kit && mine(s).broken && s.me.wear === 1 && s.me.offer === JOB.rebuild);
    assert.deepEqual(toolWork(s, scenery, mine(s)).spots.map((p) => p.at), [vise]);
  }
  // One that holds has two hooks. Each takes a cell or an armful, and neither fills the hands.
  const cell = at(vise, KIT.harness, { cells: 1, ore: ORE_CAP }), arms = at(vise, KIT.harness, { cells: 1, ore: ORE_CAP, broken: true });
  assert.deepEqual([cell.me.cells, cell.me.ore, cell.me.laden, mine(cell).cells], [1, ORE_CAP, false, 1]);
  assert.deepEqual([arms.me.cells, arms.me.ore, arms.me.laden], [1, 0, true]);
  assert.equal(mine(at(vise, KIT.harness, { cells: 2 })).cells, 2);
  game.free();
});

test('a mark stays on its place in the mine however high you look, and the one you look at keeps still', () => {
  const [width, height, eye] = [1280, 720, 1.62], camera = new PerspectiveCamera(72, width / height, 0.05, 200);
  camera.rotation.order = 'YXZ';
  const look = (marks, pitch, yaw = 0) => {
    camera.position.set(0, eye, 0); camera.rotation.set(pitch, yaw, 0); camera.updateMatrixWorld();
    const see = ({ x, y, z, d, seen = 0 }) => {
      const v = new Vector3(x, hang(y, d, seen), z).project(camera);
      return { p: v.z > 1 ? null : { x: (v.x + 1) * width / 2, y: (1 - v.y) * height / 2 }, seen, left: x < 0 };
    };
    return [arrange(marks, width, height, see), (m) => see(m).p];
  };
  const mark = (x, z, more = {}) => ({ at: {}, x, y: 2.3, z, d: Math.hypot(x, z), card: { name: 'Batteries' }, ...more });
  const far = mark(0, -40), near = mark(3, -5, { y: 0.7, seen: 1 }), lead = mark(-12, -30, { lead: true });
  for (const pitch of [-0.35, -0.2, -0.05, 0.1, 0.25, 0.4]) {
    const [out, true_] = look([far, near, lead], pitch);
    for (const m of out) if (!m.side) assert.ok(Math.abs(m.py - m.aside - (true_(m).y - 14)) < 1e-6, `${m.d} m off, looking ${pitch}: ${m.py}`);
    assert.ok(out.some((m) => m.lead), 'your tool always has one');
  }
  // Look at it and it opens up. Look at the floor and it closes, and leaves the screen where the wall does.
  const [at] = look([far], 0.05), [under] = look([far], -0.7), [floor] = look([lead], -0.8);
  assert.ok(at[0].open);
  assert.equal(under.length, 0);
  assert.deepEqual([floor[0].side, Math.round(floor[0].py)], ['up', Math.round(TOP * height)], 'what your tool is for waits at the top');
  // Two in one line of sight. The one you look at stays, and the other gives way, whichever is nearer.
  const pair = [mark(0.2, -22), mark(1.6, -25)];
  for (const [k, yaw] of [[0, 0], [1, -Math.atan2(1.6, 25)]]) {
    const [out, true_] = look(pair, 0.04, yaw), faced = out.find((m) => m.open);
    assert.equal(faced.at, pair[k].at);
    assert.ok(Math.abs(faced.py - (true_(faced).y - 14)) < 1e-6);
  }
  // Behind rock they hang over the horizon, where they hide nobody, and at the same height for near and far.
  for (let d = 10; d < 80; d += 5) for (const y of [0.7, 1.5, 2.3]) {
    const angle = Math.atan2(hang(y, d) - eye, d) * 180 / Math.PI;
    assert.ok(angle > 3.4 && angle < 5, `${angle} degrees up at ${d} m`);
    assert.ok(Math.abs(hang(y, d, 1) - y) < 1e-9, 'in plain view it is on the thing');
  }
});

test('a sign stacked over another opens where it is drawn and its card clears the sight', () => {
  const signs = [{ x: 320, d: 21 }, { x: 310, d: 38, quiet: true }];
  const look = (y, expand = true) => arrange(signs, 640, 460, m => ({ p: { x: m.x, y } }), expand);
  const stack = look(200);
  assert.ok(stack[1].aside < 0);
  assert.ok(!stack.some(m => m.open));
  const aimed = 200 + 230 - stack[1].py;
  const open = look(aimed).find(m => m.open);
  assert.ok(open.quiet, 'the sign the sight is over');
  assert.equal(open.py, 230);
  assert.ok(!open.flip && open.to <= 640, 'the card has room to the right of the sight');
  assert.ok(!look(aimed, false).some(m => m.open), 'a lid or a root in reach has priority');
});

test('none of the marks covers another or leaves the screen, and only the one you look at opens', () => {
  const mark = (px, d, more = {}) => ({ d, card: { name: 'Pump' }, tool: false, lead: false, px, ...more });
  const [width, height] = [1040, 640];
  for (const seen of [0, 1]) {
    const marks = [520, 530, 540, 700, 1000, 60, 2000].map((x, i) => mark(x, 20 + i));
    marks.push(mark(3000, 50, { tool: true, lead: true }), mark(-900, 60, { urgent: true }), mark(2500, 30, { goal: true }));
    const out = arrange(marks, width, height, (m) => ({ p: { x: m.px, y: 330 }, seen, left: false }));
    for (const [key, side] of [['lead', 'right'], ['urgent', 'left'], ['goal', 'right']]) assert.deepEqual(out.filter((m) => m[key]).map((m) => m.side), [side], `${key} waits at the edge`);
    assert.ok(!out.some((m) => m.px === 2000), 'and nothing else does');
    assert.deepEqual(out.filter((m) => m.open).map((m) => m.d), [20]);
    for (const a of out) {
      assert.ok(a.from > -20 && a.to < width + 20, `${a.from} to ${a.to}`);
      for (const b of out) if (a !== b) assert.ok(a.from >= b.to || b.from >= a.to || Math.abs(a.py - b.py) >= 25, `${a.px} covers ${b.px}`);
    }
  }
});
