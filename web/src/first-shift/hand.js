import { BTN } from '../core.js';
import { workDirection } from '../work.js';

/** One tick of steering for the mechanism visible to this miner. */
export function hand(work, speed = 1) {
  const input = { buttons: BTN.use, mx: 0, mz: 0 };
  if (!work) return input;

  input.buttons |= BTN.hand;
  const aim = workDirection(work);
  if (aim) {
    input.mx = aim.x * speed;
    input.mz = aim.z * speed;
  }
  return input;
}
