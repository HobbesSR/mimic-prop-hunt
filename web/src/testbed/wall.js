// A short playable encounter. The hunter makes two clicks. Only the live simulation
// decides if they hit, where the player ends up and what the light stopped.
import { AWAKE, BTN, SIZE, TICK } from '../core.js';
import { LocalSession } from '../session.js';

/** Put a wall a step behind the miner, with room at either side. Prefer a pair
 * of positions where pulling one cell makes a big difference to the light. */
export function atWall(stage) {
  const { game } = stage, spots = new Map();
  for (let z = 2; z < SIZE.depth - 2; z += 0.5) for (let x = 2; x < SIZE.width - 2; x += 0.5) {
    const wall = stage.wall(x, z);
    if (wall < 0.65 || wall > 0.95 || stage.room(x, z) < 0.6) continue;
    const me = { x, z }, region = stage.regionOf(me);
    if (!region) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (stage.wall(x - dx, z - dz) > 0) continue;
      const hunter = { x: x + 1.55 * dx, z: z + 1.55 * dz };
      if (stage.regionOf(hunter) !== region || stage.room(hunter.x, hunter.z) < 0.8 || stage.room(x + dx * 0.7, z + dz * 0.7) < 0.55) continue;
      if (stage.room(x - dz, z + dx) < 0.55 || stage.room(x + dz, z - dx) < 0.55) continue;
      if (!spots.has(region)) spots.set(region, []);
      spots.get(region).push({ me, hunter });
    }
  }
  let best;
  for (const [region, pairs] of spots) {
    const power = stage.power.slice();
    power[region] = 0;
    game.pose({ power });
    for (const p of pairs) p.dark = stage.glare(p.hunter.x, p.hunter.z);
    power[region] = 1;
    game.pose({ power });
    for (const p of pairs) {
      const score = stage.glare(p.hunter.x, p.hunter.z) - 2 * p.dark;
      if (!best || score > best.score) best = { ...p, score };
    }
  }
  const { me, hunter } = best, pitch = -0.4;
  return { things: [
    stage.miner(me, { yaw: stage.facing(me, hunter), pitch, lamp: false }),
    stage.mimic(hunter, { yaw: stage.facing(hunter, me) }),
  ], pitch };
}

class Round extends LocalSession {
  constructor(core, stage, cast, { unlit, headlamps }) {
    super(core, { seed: stage.seed, miners: 8, mimics: 4, team: 'miner', awake: AWAKE.wallPin });
    const [miner, hunter] = cast, region = stage.regionOf(miner);
    this.hunter = { ...hunter, slot: this.game.join(1), mimic: true };
    this.game.cell(stage.cradle(region).handle, !unlit);
    const power = [];
    power[region] = unlit ? 0 : 1;
    this.game.pose({ power, actors: [{ ...miner, lamp: headlamps, slot: this.slot, mimic: false }, this.hunter] });
    this.hits = [];
    this.tick = 0;
    this.step({ buttons: 0, mx: 0, mz: 0, yaw: miner.yaw, pitch: miner.pitch });
    this.before = this.now;
  }
  step(input) {
    if (this.over) return;
    const { slot, yaw } = this.hunter;
    this.tick++;
    const buttons = this.tick === 60 || this.tick === 126 ? BTN.fire : 0;
    this.game.input(slot, { seq: this.seq + 1, buttons, mx: 0, mz: 0, yaw, pitch: 0 });
    super.step(input);
    for (const e of this.now.events) {
      if (['shoved', 'wallHit', 'wallPin', 'dazzled', 'repelled', 'snare', 'grapple'].includes(e.what)) this.hits.push(e.what);
    }
  }
  get over() { return this.tick * TICK >= 3.2; }
}

export class WallTrial {
  constructor(core, stage, things) {
    Object.assign(this, { core, stage, cast: things.map((t) => ({ ...t })), round: null, results: [] });
  }
  deal({ unlit, headlamps }) {
    if (this.unlit === unlit && this.headlamps === headlamps) return;
    this.stop();
    Object.assign(this, { unlit, headlamps, results: [] });
  }
  get done() { return !this.round; }
  begin() { this.round = new Round(this.core, this.stage, this.cast, this); }
  stop() { this.round?.close(); this.round = null; }
  frame(dt, input) { return this.round.frame(dt, input); }
  settle() {
    if (!this.round?.over) return false;
    this.results.push(this.round.hits);
    this.stop();
    return true;
  }
  get card() {
    const last = this.results.at(-1);
    if (!last) return { title: 'Two lunges', text: 'Keep the hunter in sight. Can you stay free? Press Space to begin.' };
    const title = last.includes('wallPin') ? 'Pinned to rock' : last.includes('grapple') || last.includes('snare') ? 'Caught' : 'Clear';
    return { title, text: 'What made the difference? Press Space to try again, or change the light.' };
  }
  notes() {
    return this.results.map((hits, i) => `Round ${i + 1}: ${hits.join(', ') || 'missed'}`).join('\n');
  }
}
