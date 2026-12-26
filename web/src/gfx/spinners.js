// The two rotating beacons over the lift's gate: a red glass dome each, with a mirror going round the
// bulb inside. They are dead until the lift is called, and then turn until it has gone. They run off
// the emergency circuit, so nothing dims them. They are only for show: a beam is past too soon to
// burn, so the rules know nothing of them.
import { LIFT } from '../core.js';
import { ease } from '../session.js';
import { model } from './models.js';
import { SPINNERS, objectMaterial, shared } from './shaders.js';

/**
 * Seconds for one turn, and how bright the beam is. The test bed turns both. Each turn of the two
 * sends two red flashes to anybody in front, and more than three in a second can bring on a fit.
 */
export const SPIN = { turn: 1.3, power: 1, least: 0.8 };
/** Out from the middle of the gate, over the floor, and forward of the middle of the lift. */
const AT = { side: 1.7, y: 2.88, out: LIFT.half + 0.37 };
/** How far below level the middle of a beam points, as a slope. */
const DIP = 0.12;
const RED = [3.4, 0.17, 0.08];
/** What a hunter makes of light that cannot hurt it. Red would look hot. */
const COLD = [0.62, 0.74, 0.90];

export class Spinners {
  constructor(add) {
    const glass = objectMaterial({ dome: true });
    for (let i = 0; i < SPINNERS; i++) {
      const x = LIFT.x + (i ? AT.side : -AT.side), z = LIFT.z + AT.out;
      for (const m of [add(model('beacon.mount'), x, AT.y, z), add(model('beacon.dome'), x, AT.y, z, 0, glass)]) m.layers.disable(1);
      shared.uSpinPos.value[i].set(x, AT.y, z, 0);
    }
    this.turned = this.pace = this.lit = 0;
  }

  /** They turn for whoever asked for less motion as well. One that stands still is no beacon, and the view does not move. */
  update(dt, called, hive) {
    this.lit += ((called ? 1 : 0) - this.lit) * ease(5, dt);
    if (this.lit < 0.004) this.lit = 0;
    // A motor takes a moment to come up to speed.
    this.pace += ((called ? 1 : 0) - this.pace) * ease(1.8, dt);
    this.turned = (this.turned + this.pace * dt / Math.max(SPIN.turn, SPIN.least)) % 1;
    shared.uSpinColor.value.set(...(hive ? COLD : RED)).multiplyScalar(SPIN.power);
    // Half a turn apart, so that one lights the room as the other lights the cage.
    for (let i = 0; i < SPINNERS; i++) {
      const a = (this.turned + i / 2) * 2 * Math.PI;
      shared.uSpinDir.value[i].set(Math.sin(a), -DIP, Math.cos(a));
      shared.uSpinPos.value[i].w = this.lit;
    }
  }
}
