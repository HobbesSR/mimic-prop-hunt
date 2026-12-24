// The two sides see the same field call. Everything about its presentation
// comes from the snapshot position and time, never the identity of the source.
import { KIT, STATION } from './core.js';

export const gear = {
  [KIT.wrench]: { name: 'Line wrench', short: 'Wrench', perk: 'Faster repairs, dials and valves', ink: '#ff9966' },
  [KIT.harness]: { name: 'Haul harness', short: 'Harness', perk: 'Full speed with cells and ore', ink: '#74f7cf' },
  [KIT.drill]: { name: 'Rock drill', short: 'Drill', perk: 'Mine two richium at once', ink: '#ffd563' },
};
export const peg = { [STATION.wrench]: KIT.wrench, [STATION.harness]: KIT.harness, [STATION.drill]: KIT.drill };

export function bayPrompt(what, shop, kit) {
  if (what === STATION.bench) {
    if (shop.bench) return ['E', `Rebuild ${gear[shop.bench].name.toLowerCase()} · Returns to wall`, 0];
    return ['', shop.unfound ? 'Repair bench · Find a broken drill in an amber case' : 'Repair bench · All tools in service', 0];
  }
  const id = peg[what], item = gear[id];
  if (kit === id) return ['E', `Return ${item.name.toLowerCase()} to the wall`, 0];
  if (shop.rack[id - 1]) {
    const wear = shop.wear[id - 1];
    const condition = wear ? ` · ${Math.ceil(100 * (1 - wear))}% left` : '';
    return ['E', `${kit ? 'Swap for' : 'Take'} ${item.name.toLowerCase()}${condition} · ${item.perk}`, 0];
  }
  if (shop.bench === id) return ['', `${item.name} · Rebuild it at the bench`, 0];
  if (id === KIT.drill && shop.unfound) return ['', 'Rock drill · Search amber cases for parts', 0];
  return ['', `${item.name} · All copies checked out`, 0];
}

export const callPeriod = (s, p) => p.sector === s.fault ? 3.2 : 6.4;

export function callAge(s, p) {
  return (s.time + 0.71 * p.x + 0.39 * p.z) % callPeriod(s, p);
}

// Cross each beat once, even when several frames use the same packet.
// Both clicks are on the recording. Each sends its own short echo.
export function fieldCalls({ snap, events }, previous) {
  if (!previous || snap.outcome || previous.slot !== snap.slot) return;
  const elapsed = Math.min(0.25, snap.time - previous.time);
  if (elapsed <= 0) return;
  for (const p of snap.calls) {
    const age = callAge(snap, p);
    if (age < elapsed) events.push({ what: 'fieldCall', a: -1, b: 0, x: p.x, z: p.z });
    if (age >= 0.3 && age < 0.3 + elapsed) events.push({ what: 'fieldCall', a: -1, b: 1, x: p.x, z: p.z });
  }
}

export const atCall = (s, p) => s.calls.find((c) => c.x === p.x && c.z === p.z);
