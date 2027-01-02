// Finds the level of graphics a machine can hold at sixty frames a second, for a player who has not chosen one.

/** Best first. High is only ever chosen. */
const LEVELS = ['medium', 'laptop', 'low'];
/** All in milliseconds. A frame longer than `MISSED` came too late for a screen that shows sixty a second. */
export const MISSED = 19;
const WINDOW = 2000, REST = 8000;
/** A window is bad when more than this share of its frames were late. It takes `PATIENCE` of them in a row to act. */
const SHARE = 0.2, PATIENCE = 3;

export class Pace {
  constructor(level) {
    this.level = level;
    this.rest = REST;
    this.bad = 0;
    this.#clear();
  }
  #clear() { this.time = this.frames = this.missed = 0; }
  #move(level) {
    this.level = level;
    // The first frames after a change are slow whatever the level.
    this.rest = REST;
    return level;
  }

  /** Tell it how long each frame took. Answers with a level when it is time for a different one. */
  frame(ms) {
    // Coming back from another tab is not a slow frame.
    if (this.settled || ms > 250) return undefined;
    if (this.rest > 0) { this.rest -= ms; return undefined; }
    this.time += ms;
    this.frames++;
    if (ms > MISSED) this.missed++;
    if (this.time < WINDOW) return undefined;
    const mean = this.time / this.frames;
    this.bad = this.missed > this.frames * SHARE ? this.bad + 1 : 0;
    this.#clear();
    if (this.bad < PATIENCE) return undefined;
    this.bad = 0;
    const next = LEVELS[LEVELS.indexOf(this.level) + 1];
    if (next) {
      this.from ??= { level: this.level, mean };
      return this.#move(next);
    }
    // Nothing lower to try. If none of it helped, the wait is for something else: a slow processor, a
    // battery saver, a screen that shows fewer frames. Give the picture back.
    this.settled = true;
    return this.from && mean > this.from.mean * 0.9 ? this.#move(this.from.level) : undefined;
  }
}
