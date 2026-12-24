import { BTN, JOB } from '../core.js';

/** One tick of steering for the mechanism visible to this miner. */
export function hand(work, speed = 1) {
  const input = { buttons: BTN.use, mx: 0, mz: 0 };
  if (!work) return input;

  input.buttons |= BTN.hand;
  const target = work.track[work.stop + 1];
  if (!target) return input;
  const dx = target.x - work.x;
  const dz = target.z - work.z;

  if ([JOB.feed, JOB.deposit, JOB.resupply, JOB.operate, JOB.callLift].includes(work.job)) {
    // On a dial, the second coordinate is the width of the contact.
    if (Math.abs(dx) > target.z) input.mx = Math.sign(dx) * speed;
  } else {
    // A mouse can trace the diagonal to a crystal or socket in one pull.
    const distance = Math.hypot(dx, dz);
    if (distance) {
      input.mx = dx / distance * speed;
      input.mz = dz / distance * speed;
    }
  }
  return input;
}
