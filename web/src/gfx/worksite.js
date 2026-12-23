// A spectator sees the job and the aim on approach. The operator alone
// knows the exact mechanism. Use the same footprint for every lookalike.
import { JOB, KINDS } from '../core.js';

const stations = [JOB.feed, JOB.deposit, JOB.resupply, JOB.callLift, JOB.operate];

export function worksite(pose, scenery, snap) {
  if (!scenery) return null;
  const prop = pose.job === JOB.search || pose.job === JOB.seat;
  const mine = pose.job === JOB.mine;
  if (!prop && !mine && !stations.includes(pose.job)) return null;
  const fx = -Math.sin(pose.yaw), fz = -Math.cos(pose.yaw);
  let best = Infinity, site = null;
  function consider(p) {
    const dx = p.x - pose.x, dz = p.z - pose.z;
    if (dx * dx + dz * dz > 16) return;
    const distance = Math.hypot(dx, dz);
    let gap = distance;
    if (prop) {
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw), { hx, hz } = KINDS[p.kind];
      gap = Math.hypot(Math.max(0, Math.abs(c * dx - s * dz) - hx), Math.max(0, Math.abs(s * dx + c * dz) - hz));
    }
    const aim = (fx * dx + fz * dz) / Math.max(0.001, distance);
    const score = gap + 0.5 * (1 - aim);
    if (score < best) {
      best = score;
      site = p;
    }
  }
  if (prop) {
    scenery.props.forEach(consider);
    snap.disguised.forEach(consider);
  } else if (mine) scenery.veins.forEach(consider);
  else scenery.stations.forEach(consider);
  return site;
}
