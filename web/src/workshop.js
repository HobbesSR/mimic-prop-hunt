// The tool wall, the two benches, and what a broken fixture wants. The wall and the prompts read the
// same rows of the snapshot.
//
// The two sides see the same field call. Everything about its presentation
// comes from the snapshot position and time, never the identity of the source.
import { INK } from './palette.js';
import { JOB, KIT, KIT_RACK, LOOT, ORE_CAP, STATION } from './core.js';

/** Each tool: its sign in glyphs.js, the colour it is painted, and the signs of what it is for. */
export const gear = {
  [KIT.wrench]: { name: 'Line wrench', short: 'Wrench', perk: 'Mends whatever breaks', ink: INK.wrench, icon: 'wrench',
    uses: [['machine', 'Machines'], ['valve', 'Pipes'], ['kitBench', 'Benches']] },
  [KIT.harness]: { name: 'Haul harness', short: 'Harness', perk: 'Two loads, at a run', ink: INK.harness, icon: 'harness',
    uses: [['cell', 'Cells'], ['heap', 'Cut richium']] },
  [KIT.drill]: { name: 'Rock drill', short: 'Drill', perk: 'Cuts whole seams, digs out roots', ink: INK.drill, icon: 'drill',
    uses: [['seam', 'Seams'], ['spore', 'Spore roots']] },
  [KIT.crimper]: { name: 'Crimper', short: 'Crimper', perk: 'Makes kits and mends pipes', ink: INK.crimper, icon: 'crimper',
    uses: [['kit', 'Repair kits'], ['valve', 'Pipes']] },
};

const mending = new Set([JOB.repair, JOB.rebuild, JOB.seal, JOB.fit]);
/** The tool a job puts to use, if this miner wears the right one. */
export function inUse({ job, kit }) {
  return kit === KIT.wrench && mending.has(job) || kit === KIT.crimper && (job === JOB.assemble || job === JOB.repair) ? kit : KIT.none;
}

/** Everything a job can ask of a miner, by its sign. A repair kit is the colour of the tool that makes it. */
export const NEEDS = {
  ...Object.fromEntries(Object.values(gear).map(({ icon, short, ink }) => [icon, { name: short, ink }])),
  kit: { name: 'Repair kit', ink: gear[KIT.crimper].ink },
  hand: { name: 'Free hands', ink: INK.bone },
  pipeTool: { name: 'Wrench or crimper', ink: INK.bone },
};

/** Pair on the repair plate, on the radio and in the lessons. Benches need just the wrench. */
export const REPAIR_GEAR = Object.freeze(['wrench', 'kit']);
export const PIPE_REPAIR_GEAR = Object.freeze(['pipeTool', 'kit']);

/**
 * What is wrong with a fixture and what it takes to put it right, or null if it is sound. The marks, the
 * prompts, the plates on the machines and the plan all ask here.
 */
export function fault({ what, sector }, { regions, shop }) {
  const r = regions[sector];
  if (what === STATION.machine) return r.broken ? { state: 'Broken', needs: REPAIR_GEAR } : null;
  if (what === STATION.valve) return r.leaking ? { state: 'Leaking', needs: ['hand'] } : r.burst ? { state: 'Burst', needs: PIPE_REPAIR_GEAR } : null;
  if (what === STATION.receptacle) return r.shorting ? { state: 'Shorting', needs: ['hand'] } : r.dead ? { state: 'Burnt out', needs: REPAIR_GEAR } : null;
  if (what === STATION.strings) return r.cut ? { state: 'Cut', needs: REPAIR_GEAR } : null;
  // A broken bench must never stop the way back, so neither asks for a kit.
  if (what === STATION.bench) return shop.vise.broken ? { state: 'Broken', needs: ['wrench'] } : null;
  if (what === STATION.kitBench) return shop.press.broken ? { state: 'Broken', needs: ['wrench'] } : null;
  return null;
}
/** Whether this miner has it with them. `m` is their own row of the snapshot. A kit goes under one arm, and leaves a hand for a valve. */
export function has(need, kit, m) {
  if (need === 'kit') return !!m.parts;
  if (need === 'hand') return !m.laden || !!m.parts;
  if (need === 'pipeTool') return kit === KIT.wrench || kit === KIT.crimper;
  return gear[kit]?.icon === need;
}
export const peg = { [STATION.wrench]: KIT.wrench, [STATION.harness]: KIT.harness, [STATION.drill]: KIT.drill, [STATION.crimper]: KIT.crimper };
/** An empty hook can point to a kind of place, never to an individual box. */
export function emptyHook(kit, shop) {
  if (shop.bench === kit) return { sign: 'bench', picture: 'bench', label: 'At bench', hint: 'Mend it at the bench' };
  if (shop.hidden[kit]) return { sign: 'box', picture: 'case', label: 'In boxes', hint: 'Search the diggings' };
  return { sign: 'hook', label: 'Away', hint: 'Off the wall' };
}

/** The tool in a lid, by what was found. */
export const foundTool = { [LOOT.wrench]: KIT.wrench, [LOOT.harness]: KIT.harness, [LOOT.drill]: KIT.drill, [LOOT.crimper]: KIT.crimper };

/** Room for more richium: `Actor::ore_room` in core/src/sim.rs. A harness has two hooks, and arms take one load. */
export const oreRoom = (m) => (m.parts ? 0 : ((m.harnessed ? 2 : 1) - m.cells) * ORE_CAP - m.ore);

/** What a miner is hauling, in words. */
export function haul({ cells, ore }) {
  return [cells === 1 ? 'a cell' : cells ? `${cells} cells` : '', ore ? `${ore} richium` : ''].filter(Boolean).join(' and ');
}

/** How a harness is holding up, from its wear. */
export const condition = (wear) => (wear >= 1 ? 'Torn' : `${Math.ceil((1 - wear) * 100)}%`);

/**
 * `wear` is what running has done to this miner's own harness, and `ready` whether the bench would take it.
 * After the key, the words and the progress comes what the signs under them should say.
 */
export function bayPrompt(what, shop, { kit, parts, wear = 0, ready = false }) {
  const mend = (name) => {
    const wrong = { state: 'Broken', needs: ['wrench'] };
    if (kit !== KIT.wrench) return ['', name, 0, wrong];
    return parts ? ['', 'Put down the repair kit first', 0, wrong] : ['E', `Hold to mend the ${name.toLowerCase()}`, 0, wrong];
  };
  if (what === STATION.bench) {
    if (shop.vise.broken) return mend('Repair bench');
    if (kit === KIT.harness && ready) return ['E', wear >= 1 ? 'Hold to put your harness back together' : `Hold to tighten your harness · ${condition(wear)}`, 0];
    if (kit === KIT.harness && wear >= 1) return ['', 'Empty your hands to mend your harness', 0];
    if (shop.bench && kit === KIT.crimper) return ['', 'Swap to a wrench or put the crimper back to mend the tool', 0];
    if (shop.bench) return parts ? ['', 'Put down the repair kit first', 0] : ['E', `Mend the ${gear[shop.bench].name.toLowerCase()} · Returns to wall`, 0];
    return ['', kit === KIT.harness ? 'Repair bench · Your harness is sound' : 'Repair bench · For whoever wears the harness', 0];
  }
  if (what === STATION.kitBench) {
    if (shop.press.broken) return mend('Kit bench');
    const rack = (text, from, to) => ['E', text, 0, { rack: [from, to], kits: shop.kits }];
    if (parts) return shop.kits < KIT_RACK ? rack('Put the kit back', 'kit', 'kitBench') : ['', 'The rack is full', 0];
    if (kit === KIT.crimper && shop.kits < KIT_RACK) return rack(shop.kits ? 'Tap to take · Hold to make' : 'Hold to make a repair kit', 'crimper', 'kit');
    if (shop.kits) return rack('Take a repair kit', 'kitBench', 'kit');
    return ['', 'No repair kits on the rack', 0, { needs: ['crimper'] }];
  }
  const id = peg[what], item = gear[id];
  if (parts) return ['', 'Put down the repair kit first', 0];
  if (kit === id) return ['E', `Return the ${item.name.toLowerCase()} to the wall`, 0];
  if (shop.rack[id - 1]) {
    const wear = shop.wear[id - 1];
    const take = `${kit ? 'Swap for the' : 'Take the'} ${item.name.toLowerCase()}`, uses = { uses: id };
    if (id === KIT.harness && wear >= 1) return ['E', `${take} · Torn. The repair bench mends it`, 0, uses];
    return ['E', `${take}${wear ? ` · ${Math.ceil(100 * (1 - wear))}% left` : ''} · ${item.perk}`, 0, uses];
  }
  const from = emptyHook(id, shop);
  return ['', `${item.name} · ${from.hint}`, 0, { uses: id, from: from.picture }];
}

/** Seconds between the double clicks of a field case. */
export const CALL_PERIOD = 6.4;

export function callAge(s, p) {
  return (s.time + 0.71 * p.x + 0.39 * p.z) % CALL_PERIOD;
}

// Cross each beat once, even when several frames use the same packet.
// Both clicks are on the recording. Each sends its own short echo.
export function fieldCalls({ snap, events }, previous) {
  if (!previous || snap.outcome || previous.slot !== snap.slot) return;
  const elapsed = Math.min(0.25, snap.time - previous.time);
  if (elapsed <= 0) return;
  // The suit plays a private response once per reading, even if the server repeats the frame.
  // A hunter hears only that their reply reached a scanner.
  const reader = snap.me?.sweep ?? snap.me?.lure;
  const last = previous.me?.sweep ?? previous.me?.lure;
  if (reader?.tick && reader.tick !== last?.tick && (reader.left > 0 || reader.heard > 0)) {
    events.push({ what: 'recovery', a: snap.slot, b: reader.bearing === null ? 0 : 1 });
  }
  for (const p of snap.calls) {
    const age = callAge(snap, p);
    if (age < elapsed) events.push({ what: 'fieldCall', a: -1, b: 0, x: p.x, z: p.z });
    if (age >= 0.3 && age < 0.3 + elapsed) events.push({ what: 'fieldCall', a: -1, b: 1, x: p.x, z: p.z });
  }
}

export const atCall = (s, p) => s.calls.find((c) => c.x === p.x && c.z === p.z);
