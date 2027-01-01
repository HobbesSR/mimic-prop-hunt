// Keyboard and mouse. `sample()` is called once per simulation step.
import { BTN, WHEEL_PAUSE } from './core.js';
import { clamp } from './session.js';
import { WorkInput } from './work.js';

// Ctrl is deliberately unused: Ctrl+W would close the tab mid-chase.
const KEYS = {
  ShiftLeft: BTN.sprint, ShiftRight: BTN.sprint, KeyC: BTN.crouch, KeyE: BTN.use, KeyG: BTN.flare,
  KeyF: BTN.lamp, KeyQ: BTN.drop, KeyR: BTN.draw, Space: BTN.set, KeyT: BTN.rally, KeyV: BTN.sweep,
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = 0;
    this.taps = 0;
    this.hand = new WorkInput();
    this.yaw = 0;
    this.pitch = 0;
    this.sensitivity = 1;
    this.invert = false;
    this.active = false;
    this.onKey = () => {};
    this.onLock = () => {};
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement && e.code !== 'Escape') return;
      if (this.active && (e.code === 'Tab' || e.code === 'Space' || KEYS[e.code])) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (this.active && this.hand.work && this.keys.has('KeyE')) this.hand.tap(e.code);
      // A tap shorter than one step still counts.
      if (this.active && KEYS[e.code]) this.taps |= KEYS[e.code];
      this.onKey(e.code, true);
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyE') this.hand.clear();
      this.onKey(e.code, false);
    });
    addEventListener('blur', () => { this.keys.clear(); this.mouse = this.taps = 0; this.guide(null); });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (!this.locked) { this.lock(); return; }
      const bit = e.button === 0 ? BTN.fire : e.button === 2 ? BTN.alt : 0;
      this.mouse |= bit;
      this.taps |= bit;
    });
    addEventListener('mouseup', (e) => { this.mouse &= ~(e.button === 0 ? BTN.fire : e.button === 2 ? BTN.alt : 0); });
    addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    let lastWheel = -Infinity;
    addEventListener('wheel', (e) => {
      if (!this.active || !this.locked || e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      // Either direction advances. Include the tail of a trackpad swipe in the same gesture.
      if (e.timeStamp - lastWheel >= WHEEL_PAUSE * 1000) this.taps |= BTN.cycle;
      lastWheel = e.timeStamp;
    }, { passive: false });
    addEventListener('mousemove', (e) => {
      if (!this.active || !this.locked) return;
      // Browsers sometimes report one enormous jump just after locking.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      if (this.hand.work && this.keys.has('KeyE')) {
        this.hand.move(e.movementX, -e.movementY, this.sensitivity, e.timeStamp);
        return;
      }
      const k = 0.0021 * this.sensitivity;
      this.yaw -= e.movementX * k;
      this.pitch = clamp(this.pitch - e.movementY * k * (this.invert ? -1 : 1), -1.45, 1.45);
    });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) {
        this.mouse = 0;
        this.hand.clear();
      }
      this.onLock(this.locked);
    });
  }
  get locked() { return document.pointerLockElement === this.canvas; }
  /** Left or right on the keys, for a pull that has no feet in it. */
  get sideways() {
    const down = (c) => (this.active && this.keys.has(c) ? 1 : 0);
    return clamp(down('KeyD') + down('ArrowRight') - down('KeyA') - down('ArrowLeft'), -1, 1);
  }
  guide(work) { this.hand.guide(work); }
  lock() { this.canvas.requestPointerLock()?.catch?.(() => {}); }
  release() { if (this.locked) document.exitPointerLock(); }
  sample(pending) {
    const down = (c) => (this.active && this.keys.has(c) ? 1 : 0);
    let buttons = this.mouse | this.taps;
    this.taps = 0;
    if (this.active) for (const [code, bit] of Object.entries(KEYS)) if (this.keys.has(code)) buttons |= bit;
    let mx = down('KeyD') + down('ArrowRight') - down('KeyA') - down('ArrowLeft');
    let mz = down('KeyW') + down('ArrowUp') - down('KeyS') - down('ArrowDown');
    if (this.active && this.hand.work && (buttons & BTN.use)) {
      buttons = (buttons | BTN.hand) & ~BTN.set;
      const pull = this.hand.sample(this.keys, pending);
      mx = pull?.x ?? 0;
      mz = pull?.z ?? 0;
    }
    return { buttons: this.active ? buttons : 0, mx, mz, yaw: this.yaw, pitch: this.pitch };
  }
}
