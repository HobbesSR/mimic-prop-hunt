// What this browser remembers from one shift to the next. Nothing here changes a match.
import { KINDS } from './core.js';
import { clock } from './honours.js';

const PLACES = ['Harrow', 'Blackwater', 'Cold Ash', 'Saltmarsh', 'Hollin', 'Merrow', 'Tallow', 'Grimsdale', 'Low Fell', 'Iron Vale', 'Carrow', 'Dunmoor', 'Pale Hill', 'Ashgill', 'Stannock', 'Wether Law'];
const WORKINGS = ['Deep', 'Main', 'Drift', 'Sump', 'Level', 'East', 'Lower', 'No. 2', 'No. 4', 'No. 7', 'No. 9'];

/** The same seed is the same mine, so it always has the same name. */
export function mineName(seed) {
  const mixed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) >>> 0;
  return `${PLACES[mixed % PLACES.length]} ${WORKINGS[(mixed >>> 8) % WORKINGS.length]}`;
}

/** Miners rise by getting out, and mimics by eating. */
const LADDER = {
  miner: [[0, 'New starter'], [1, 'Hand'], [4, 'Shotfirer'], [10, 'Deputy'], [20, 'Overman'], [40, 'Manager']],
  mimic: [[0, 'Hatchling'], [2, 'Lurker'], [8, 'Fixture'], [20, 'Old furniture'], [40, 'Heirloom'], [80, 'Part of the mine']],
};
/** How many recent shifts to keep. */
const KEPT = 3;
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const whole = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export class Record {
  constructor(storage, key = 'mimic-hunt-record') {
    Object.assign(this, { storage, key });
    let was = {};
    try { was = JSON.parse(storage.getItem(key)) ?? {}; } catch { /* Private browsing, or not ours: every shift is the first. */ }
    this.miner = { shifts: whole(was.miner?.shifts), score: whole(was.miner?.score) };
    this.mimic = { shifts: whole(was.mimic?.shifts), score: whole(was.mimic?.score) };
    this.titles = Array.isArray(was.titles) ? was.titles.filter((t) => typeof t === 'string') : [];
    this.hide = KINDS[was.hide?.kind] && was.hide.time > 0 ? { time: was.hide.time, kind: was.hide.kind } : null;
    this.last = Array.isArray(was.last) ? was.last.filter((s) => Number.isInteger(s?.seed) && Object.hasOwn(LADDER, s.side) && typeof s.how === 'string').slice(0, KEPT) : [];
  }
  get shifts() { return this.miner.shifts + this.mimic.shifts; }

  /** The rank on one side, and what the next one takes. */
  rank(side) {
    const { score } = this[side], at = LADDER[side].findLastIndex(([least]) => score >= least), next = LADDER[side][at + 1];
    return { title: LADDER[side][at][1], next: next?.[1], need: next ? next[0] - score : 0 };
  }

  /**
   * Write a shift down, and return what was new about it in words. `score` is how many of them got
   * out, or were eaten. `hide` is the longest they sat still, and `titles` are theirs alone.
   */
  add({ seed, side, score, how, hide = null, titles = [] }) {
    const before = this.rank(side).title, news = [];
    this[side].shifts++;
    this[side].score += score;
    const { title } = this.rank(side);
    if (title !== before) news.push(`You’re now ${/^[AEIOU]/.test(title) ? 'an' : 'a'} ${title}.`.replace('a Part', 'Part').replace('an Old furniture', 'Old furniture'));
    if (hide && hide.time >= 20 && hide.time > (this.hide?.time ?? 0)) {
      if (this.hide) news.push(`${clock(hide.time)} is the longest you’ve ever hidden.`);
      this.hide = { time: hide.time, kind: hide.kind };
    }
    const first = titles.filter((t) => !this.titles.includes(t));
    if (first.length && this.titles.length) news.push(`Your first ${first.map((t) => `“${t}”`).join(' and ')}.`);
    this.titles.push(...first);
    this.last = [{ seed, side, how }, ...this.last.filter((s) => s.seed !== seed || s.side !== side)].slice(0, KEPT);
    const { miner, mimic, last } = this;
    try { this.storage.setItem(this.key, JSON.stringify({ miner, mimic, titles: this.titles, hide: this.hide, last })); } catch { /* As above. */ }
    return news;
  }

  /** One line for each side that has been played. */
  lines() {
    const line = (side, did) => {
      const { title, next, need } = this.rank(side);
      return { side, title, text: `${did}${next ? ` ${need} more to make ${next}.` : ''}` };
    };
    return [
      this.miner.shifts && line('miner', `Out alive ${this.miner.score} of ${some(this.miner.shifts, 'shift')}.`),
      this.mimic.shifts && line('mimic', `${some(this.mimic.score, 'miner')} eaten in ${some(this.mimic.shifts, 'shift')}.`),
    ].filter(Boolean);
  }
}
