// A spectator sees the job and the aim on approach. The operator alone
// knows the exact mechanism. Use the same footprint for every lookalike.
import { Box3, Ray, Vector3 } from 'three';
import { BLOWS, GAS, HELD, JOB, KINDS, STATION } from '../core.js';
import { model, stationGeometry } from './models.js';

const stations = {
  [JOB.deposit]: [STATION.cart], [JOB.callLift]: [STATION.lift],
  [JOB.resupply]: [STATION.resupply, STATION.valve],
  [JOB.repair]: [STATION.machine, STATION.bench, STATION.kitBench, STATION.valve, STATION.strings, STATION.receptacle],
  [JOB.rebuild]: [STATION.bench], [JOB.assemble]: [STATION.kitBench],
  [JOB.seal]: [STATION.valve, STATION.receptacle], [JOB.fit]: [STATION.valve],
};
const box = new Box3();

export function worksite(pose, scenery, snap) {
  if (!scenery) return null;
  if (pose.job === JOB.pull) {
    const caught = snap?.actors.filter((a) => a.held === HELD.grappled && a.slot !== pose.slot) ?? [];
    const away = (a) => Math.hypot(a.x - pose.x, a.z - pose.z);
    return caught.length ? caught.reduce((a, b) => (away(b) < away(a) ? b : a)) : null;
  }
  const prop = pose.job === JOB.search || pose.job === JOB.seat;
  const mine = pose.job === JOB.mine;
  const root = pose.job === JOB.uproot;
  const fixtures = stations[pose.job];
  if (!prop && !mine && !root && !fixtures) return null;
  const fx = -Math.sin(pose.yaw), fz = -Math.cos(pose.yaw);
  let best = Infinity, site = null;
  function consider(p) {
    if (fixtures && !fixtures.includes(p.what)) return;
    const dx = p.x - pose.x, dz = p.z - pose.z;
    if (dx * dx + dz * dz > 16) return;
    const distance = Math.hypot(dx, dz);
    let gap = distance;
    if (prop) {
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw), { hx, hz, h } = KINDS[p.kind];
      const x = s * dz - c * dx, z = -s * dx - c * dz;
      gap = Math.hypot(Math.max(0, Math.abs(x) - hx), Math.max(0, Math.abs(z) - hz));
      // A hand can start a job mid-turn on a farther lid. Prefer a
      // direct sighting, falling back to the footprint between packets.
      box.min.set(-hx - 0.08, -0.08, -hz - 0.08);
      box.max.set(hx + 0.08, h + 0.08, hz + 0.08);
      ray.origin.set(x, pose.crouch ? 1.05 : 1.62, z);
      ray.direction.set(fx, Math.tan(pose.pitch), fz).normalize().applyAxisAngle(up, -p.yaw);
      if (ray.intersectBox(box, hit)) gap = hit.distanceTo(ray.origin) - 4;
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
  else if (root) snap?.clouds.filter((c) => c.kind === GAS.spore && c.stage).forEach(consider);
  else scenery.stations.forEach(consider);
  return site;
}

// Cast from the side where the miner is standing. Work in the coordinates
// of the exported mesh so a side panel or a rim can stop a hand too.
const up = new Vector3(0, 1, 0);
const ray = new Ray(), hit = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3();

function surface(site, geometry, yaw, x, height, slope) {
  const p = geometry.attributes.position;
  const point = new Vector3(x, height, 0).applyAxisAngle(up, yaw - site.yaw);
  ray.direction.set(0, -slope, -1).normalize().applyAxisAngle(up, yaw - site.yaw);
  ray.origin.copy(point).addScaledVector(ray.direction, -2);
  let best = Infinity;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
    const d = hit.distanceToSquared(ray.origin);
    if (d < best) {
      point.copy(hit);
      best = d;
    }
  }
  return point.applyAxisAngle(up, site.yaw).add(a.set(site.x, 0, site.z));
}

// Pick a different glint for each of the blows. Prefer the near
// face of the ore, high enough to swing at it from this side of the seam.
function crystals(site, geometry, yaw, distance) {
  const { position, mat } = geometry.attributes;
  const points = [];
  for (const [x, y] of [[0.21, 1.2], [0.07, 0.95], [0.34, 1.04], [0.16, 1.07]]) {
    let best = Infinity;
    const point = new Vector3();
    for (let i = 0; i < position.count; i++) {
      if (mat.getZ(i) <= 0.1) continue;
      a.fromBufferAttribute(position, i).applyAxisAngle(up, site.yaw - yaw);
      const depth = distance - a.z;
      const repeat = points.some(other => other.distanceToSquared(a) < 0.011);
      const stretch = Math.max(0, Math.abs(a.x - 0.22) - 0.29, Math.abs(a.y - 1.11) - 0.33);
      const cost = (a.x - x) ** 2 + (a.y - y) ** 2 + (depth - 0.79) ** 2 + 6 * stretch ** 2 + (repeat ? 0.096 : 0);
      if (cost < best) {
        best = cost;
        point.copy(a);
      }
    }
    points.push(point);
  }
  for (const p of points) p.applyAxisAngle(up, yaw).add(a.set(site.x, 0, site.z));
  return points;
}

// A dial may have a crank on more than one face. Put the free hand on the
// fixed bezel and follow the rotating pin with the other.
function regulator(site, position) {
  const { cranks } = stationGeometry(site).userData;
  const local = a.set(position.x - site.x, 0, position.z - site.z).applyAxisAngle(up, -site.yaw);
  const { pivot, pin, sweep } = cranks.find(c => local.z * c.pin.z > 0) ?? cranks[0];
  const front = site.yaw + (pin.z < 0 ? Math.PI : 0);
  const centre = pivot.clone().applyAxisAngle(up, site.yaw).add(b.set(site.x, 0, site.z));
  const yaw = Math.atan2(position.x - centre.x, position.z - centre.z);
  const support = new Vector3(-0.136, 0.06, -0.092).applyAxisAngle(up, front).add(centre);
  const shaft = new Vector3(0, 0, 1).applyAxisAngle(up, site.yaw);
  const radius = pin.clone().sub(pivot).applyAxisAngle(up, site.yaw);
  return { yaw, support, control: centre.clone(), wheel: { centre, radius, shaft, sweep, front } };
}

// There is one kit bench. Pair its leads with the operators in order across
// the worktop, so two miners approaching from opposite sides never cross arms.
export function rightLead(site, pose, actors) {
  const cos = Math.cos(site.yaw), sin = Math.sin(site.yaw);
  const along = p => (p.x - site.x) * cos - (p.z - site.z) * sin;
  const x = along(pose);
  let balance = 0;
  for (const other of actors ?? []) {
    if (other.slot === pose.slot || other.job !== JOB.assemble) continue;
    const offset = x - along(other);
    balance += Math.sign(offset || other.slot - pose.slot);
  }
  return balance ? balance > 0 : x > 0;
}

export function contacts(job, site, scenery, position, helping) {
  const dx = position.x - site.x, dz = position.z - site.z;
  const yaw = Math.atan2(dx, dz);
  if (job === JOB.pull) {
    // Under the arms of somebody on their knees.
    const [support, control] = [-0.19, 0.19].map((x) => new Vector3(x, 0.98, 0.17).applyAxisAngle(up, yaw).add(new Vector3(site.x, 0, site.z)));
    return { yaw, haul: site.slot, support, control };
  }
  if (site.what != null) {
    if (job === JOB.assemble) {
      // The ferrules at the front of the press are a mirrored pair.
      const control = stationGeometry(site).userData.dock.clone();
      if (helping) control.x = -control.x;
      control.applyAxisAngle(up, site.yaw).add(a.set(site.x, 0, site.z));
      // At the edge of reach the operator draws out a flexible lead.
      const x = position.x - control.x, z = position.z - control.z;
      const depth = Math.hypot(x, z);
      const span = depth > 1.54 ? depth - 1.4 : 0;
      if (span) control.addScaledVector(a.set(x, 0, z), span / depth);
      return { yaw: Math.atan2(x, z), control, support: control, crimp: true, span };
    }
    if (!helping && job === JOB.seal && site.what === STATION.valve) {
      const { wheel, brace } = stationGeometry(site).userData.mounts;
      const shaft = new Vector3(0, 0, 1).applyQuaternion(wheel.rotation);
      const local = a.set(dx, wheel.position.y, dz).applyAxisAngle(up, -site.yaw);
      if (local.sub(wheel.position).dot(shaft) > 0) {
        const origin = new Vector3(site.x, 0, site.z);
        const centre = wheel.position.clone().applyAxisAngle(up, site.yaw).add(origin);
        const support = brace.position.clone().applyAxisAngle(up, site.yaw).add(origin);
        const radius = model('valve.wheel').userData.handle.clone()
          .multiply(wheel.scale).applyQuaternion(wheel.rotation).applyAxisAngle(up, site.yaw);
        shaft.applyAxisAngle(up, site.yaw);
        const front = Math.atan2(shaft.x, shaft.z);
        return { yaw, support, control: centre.clone(), wheel: { centre, radius, shaft, front, valve: true } };
      }
    }
    if (!helping && stationGeometry(site).userData.cranks?.length) return regulator(site, position);
    // A second operator can brace the casing without reaching through
    // the first operator's wrist for the same crank.
    const geometry = stationGeometry(site);
    // A collar goes on above the wheel.
    // The rim of the cart is lower than a workbench.
    const raise = job === JOB.fit ? 0.5 : site.what === STATION.cart ? -0.11 : site.what === STATION.receptacle ? KINDS.find((k) => k.name === 'cell cradle').h - 1.33 : 0;
    return {
      yaw,
      support: surface(site, geometry, yaw, -0.23, 1.15 + raise, 0),
      control: surface(site, geometry, yaw, 0.24, 1.07 + raise, 0),
    };
  }
  if (job === JOB.uproot) {
    // The drill goes in at the foot of it.
    const foot = new Vector3(site.x, 0.14, site.z);
    return { yaw, strikes: Array(BLOWS).fill(foot), support: foot };
  }
  if (job === JOB.mine) {
    const vein = scenery.veins.indexOf(site);
    const geometry = model(`vein.${vein}`);
    return {
      yaw, vein, strikes: crystals(site, geometry, yaw, Math.hypot(dx, dz)),
      support: surface(site, geometry, yaw, -0.28, 1.07, 0),
    };
  }
  const kind = KINDS[site.kind], geometry = model(kind.name);
  const y = Math.min(1.16, kind.h - 0.15);
  const slope = kind.h < 1.3 ? 0.23 : 0;
  return {
    yaw,
    support: surface(site, geometry, yaw, -0.19, y + 0.07, slope),
    control: surface(site, geometry, yaw, 0.09, y, slope),
  };
}
