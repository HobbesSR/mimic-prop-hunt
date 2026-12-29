// A trackpad with no buttons is enough: hold Shift or Ctrl and move, and let Space press.
//
// Some trackpads go dead while an ordinary key is held, so a tap of Space picks a thing up and
// another puts it down. A click does whatever Space does.
import { clamp } from '../session.js';

/** Keys that walk or strafe: how far ahead, to the right and up each one goes. */
const WALK = {
  KeyW: [1, 0, 0], KeyS: [-1, 0, 0], KeyD: [0, 1, 0], KeyA: [0, -1, 0], KeyE: [0, 0, 1], KeyQ: [0, 0, -1],
  ArrowUp: [1, 0, 0], ArrowDown: [-1, 0, 0], ArrowRight: [0, 1, 0], ArrowLeft: [0, -1, 0],
};
/** A press this short that barely moved is a tap: in milliseconds, and in pixels. */
const TAP = 300, STILL = 8;

/**
 * `on` answers: `turn(dx, dy)`, `move(dx, dy)`, `zoom(amount)`, `hover(x, y)`, `grab(x, y)` (true if
 * there was something), `drag(x, y)`, `twist(dx)`, `drop()` and `key(code)`. While `away()` says that the
 * game's own hands have the page, these do nothing but `go()`, for Space or a click.
 */
export class Hands {
  constructor(canvas, on) {
    Object.assign(this, { canvas, on, x: innerWidth / 2, y: innerHeight / 2, shift: false, ctrl: false, held: null, stuck: false, tabbed: false, down: new Set() });
    addEventListener('pointermove', (e) => { if (on.away()) return; this.tabbed = false; this.#mods(e); this.#moved(e.clientX, e.clientY); });
    canvas.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; if (on.away()) { on.go(); return; } this.#to(e); this.press(); });
    addEventListener('pointerup', (e) => { if (e.button === 0 && !this.space) this.release(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => this.#key(e, true));
    addEventListener('keyup', (e) => this.#key(e, false));
    addEventListener('blur', () => this.rest());
    // Ctrl moves and W walks, and the two together close the tab. Have the browser ask first.
    addEventListener('beforeunload', (e) => { if (this.ctrl) e.preventDefault(); });
    // Ctrl with a scroll, and a pinch, would enlarge the whole page.
    addEventListener('wheel', (e) => {
      const over = e.target === canvas;
      if (over || e.ctrlKey) e.preventDefault();
      if (over) on.zoom(clamp((e.deltaY || e.deltaX) * (e.deltaMode ? 30 : 1) * (e.ctrlKey ? 5 : 1), -300, 300));
    }, { passive: false });
  }

  /** Which edge of the window the pointer is stuck at while turning: -1, 0 or 1. */
  get edge() {
    if (this.held === 'thing' || this.held === 'slider' || this.ctrl || !(this.shift || this.held === 'view')) return 0;
    return this.x <= 1 ? -1 : this.x >= innerWidth - 2 ? 1 : 0;
  }

  /** Which way the keys ask to go: ahead, right and up, each from -1 to 1. */
  get walk() {
    const way = [0, 0, 0];
    for (const code of this.down) WALK[code].forEach((v, i) => { way[i] += v; });
    return way.map(Math.sign);
  }

  #to(e) { this.x = e.clientX; this.y = e.clientY; }
  #mods(e) { this.shift = e.shiftKey; this.ctrl = e.ctrlKey; }

  /** Let go of everything, as if nothing were pressed. */
  rest() { this.shift = this.ctrl = this.space = false; this.down.clear(); this.#letGo(); }

  #key(e, down) {
    if (this.on.away()) {
      if (e.code === 'Space') e.preventDefault();
      if (e.code === 'Space' && down && !e.repeat) this.on.go();
      return;
    }
    this.#mods(e);
    if (e.code === 'Tab') this.tabbed = true;
    // Arrows belong to a slider that has the focus.
    if (WALK[e.code] && !(this.tabbed && e.code.startsWith('Arrow'))) {
      if (!down) this.down.delete(e.code);
      else if (!e.ctrlKey && !e.altKey && !e.metaKey) { this.down.add(e.code); e.preventDefault(); }
      return;
    }
    // Whoever is going round the panel with Tab wants Space to press what has the focus.
    if (e.code === 'Space' && !this.tabbed) {
      e.preventDefault();
      if (e.repeat) return;
      this.space = down;
      if (down) this.press(); else this.release();
    } else if (down && e.code === 'Escape') this.#letGo();
    else if (down && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) this.on.key(e.code);
  }

  #moved(x, y) {
    const dx = x - this.x, dy = y - this.y, { on, held } = this;
    Object.assign(this, { x, y });
    this.far += Math.abs(dx) + Math.abs(dy);
    if (held === 'slider') this.#slide();
    else if (this.ctrl && this.shift) on.zoom(dy * 4);
    else if (this.ctrl) on.move(dx, dy);
    else if (held === 'thing') { if (this.shift) on.twist(dx); else on.drag(x, y); }
    else if (this.shift || held === 'view') on.turn(dx, dy);
    else on.hover(x, y);
  }

  press() {
    if (this.held) { this.#letGo(); return; }
    const over = document.elementFromPoint(this.x, this.y);
    if (over && over !== this.canvas) {
      this.slider = over.closest('input[type="range"]');
      if (this.slider) { this.held = 'slider'; this.#slide(); } else over.closest('button, a')?.click();
      return;
    }
    this.held = this.on.grab(this.x, this.y) ? 'thing' : 'view';
    this.since = performance.now();
    this.far = 0;
  }

  release() {
    if (!this.held || this.stuck) return;
    if (this.held === 'thing' && performance.now() - this.since < TAP && this.far < STILL) this.stuck = true;
    else this.#letGo();
  }

  #letGo() {
    const { held } = this;
    this.held = null;
    this.stuck = false;
    if (held === 'thing') this.on.drop();
  }

  #slide() {
    const { left, width } = this.slider.getBoundingClientRect(), { min, max } = this.slider, thumb = 16;
    this.slider.value = +min + (max - min) * clamp((this.x - left - thumb / 2) / (width - thumb), 0, 1);
    this.slider.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
