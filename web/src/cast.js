// Suit colours are linear RGB for the mesh, separate from the inks on the signs.
export const SUITS = [
  { name: 'Okafor', color: [0.78, 0.36, 0.08] }, { name: 'Vance', color: [0.12, 0.42, 0.66] },
  { name: 'Ruiz', color: [0.52, 0.58, 0.14] }, { name: 'Lindqvist', color: [0.62, 0.62, 0.60] },
  { name: 'Tanaka', color: [0.55, 0.12, 0.16] }, { name: 'Abara', color: [0.36, 0.22, 0.52] },
  { name: 'Moss', color: [0.12, 0.46, 0.38] }, { name: 'Petrov', color: [0.68, 0.52, 0.18] },
];
export const HIVE = ['Skitter', 'Lurch', 'Hush', 'Gullet'];
export const actorName = a => a.mimic ? HIVE[a.name % HIVE.length] : SUITS[a.name % SUITS.length].name;

export const suitInk = actor => `color(srgb-linear ${SUITS[actor.name % SUITS.length].color.join(' ')})`;

// The film, final crew and score table all read the same fate.
export const crewStates = {
  free: ['miner', 'Free'], held: ['pinned', 'Caught'], lost: ['skull', 'Eaten'],
  aboard: ['rise', 'Escaped'], behind: ['barred', 'Left behind'],
};

export function crewState(actor, outcome) {
  if (actor.escaped) return 'aboard';
  if (!actor.alive) return 'lost';
  if (outcome) return 'behind';
  return actor.held ? 'held' : 'free';
}

export function castNames(actors) {
  const names = new Map(actors.map(a => [a.slot, actorName(a)]));
  return slot => names.get(slot) ?? 'Someone';
}
