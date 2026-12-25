// What a haul harness carries: a cell or an armful of richium on each side of the pack, hanging by a strap.
// The arms have nothing to do with it, so these are the same loads as in `cell.js` with none of the reaching.
import { BoxGeometry, BufferAttribute, Group, MathUtils, Vector3 } from 'three';
import { JOB, ORE_CAP } from '../core.js';
import { ease } from '../session.js';
import { sling } from './cell.js';
import { model } from './models.js';

const { smoothstep } = MathUtils;
/** Where a strap leaves the harness, in the frame of the torso, and how far below that a load hangs. */
const OUT = 0.275, HIGH = 0.43, BACK = 0.41, DROP = 0.09;
/** Where a strap is sewn on, on the side of the harness it hangs from. */
const SEAM = { x: 0.13, y: 0.56, z: 0.335 };
const from = new Vector3(), home = new Vector3(), along = new Vector3(), down = new Vector3(0, -1, 0);

let webbing;
function strapGeometry() {
  if (webbing) return webbing;
  webbing = new BoxGeometry(0.052, 1, 0.014).translate(0, -0.5, 0).toNonIndexed();
  const n = webbing.attributes.position.count;
  webbing.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).map((_, i) => [0.05, 0.14, 0.11][i % 3]), 3));
  webbing.setAttribute('mat', new BufferAttribute(new Float32Array(n * 4).map((_, i) => [0, 0.85, 0, 0][i % 4]), 4));
  webbing.computeBoundingSphere();
  return webbing;
}

/** The loads on a harness, as lumps of richium, with 0 for a cell. One that is going into its socket is in the arms. */
export function slung({ harnessed, cells = 0, ore = 0, job }) {
  if (!harnessed) return [];
  const loads = Array(Math.max(0, cells - (job === JOB.seat ? 1 : 0))).fill(0);
  for (let left = ore; left > 0; left -= ORE_CAP) loads.push(Math.min(left, ORE_CAP));
  return loads;
}

export class Hooks {
  constructor(torso, mesh) {
    this.torso = torso;
    this.slots = [-1, 1].map((side) => {
      const pivot = new Group();
      torso.add(pivot);
      const load = mesh(model('core'), pivot, 0, 0, 0), strap = mesh(strapGeometry(), torso, side * SEAM.x, SEAM.y, SEAM.z);
      pivot.visible = strap.visible = false;
      return { side, pivot, load, strap, lumps: null, age: 1, start: new Vector3() };
    });
    this.weight = this.sway = this.lag = 0;
  }

  /** Sort what is carried onto the hooks. A load stays on the side it went up on. */
  sort(pose, take) {
    const loads = slung(pose), { slots } = this;
    this.weight = loads.reduce((sum, lumps) => sum + (lumps ? 3 + 3 * lumps : 15), 0);
    const kept = new Set();
    for (const slot of slots) {
      if (slot.lumps === null) continue;
      const same = loads.findIndex((l, i) => !kept.has(i) && (l === 0) === (slot.lumps === 0));
      if (same < 0) slot.lumps = null;
      else {
        kept.add(same);
        slot.lumps = loads[same];
      }
    }
    loads.forEach((lumps, i) => {
      const slot = !kept.has(i) && slots.find((s) => s.lumps === null);
      if (!slot) return;
      // Up over the hip from wherever it was, or from between the hands.
      if (take) this.torso.worldToLocal(slot.start.set(take.x, take.y ?? model('cell cradle').userData.dock.y, take.z));
      else slot.start.set(0, 0, -0.42);
      slot.lumps = lumps;
      slot.age = 0;
    });
  }

  update(dt, { swing, run, chest }) {
    // The two of them trail the stride together, and hang still in a stop.
    this.sway += (swing * (0.1 + 0.09 * run) - this.sway) * ease(9, dt);
    this.lag += (0.2 * run - this.lag) * ease(5, dt);
    for (const slot of this.slots) {
      const { side, pivot, load, strap, lumps } = slot;
      pivot.visible = strap.visible = lumps !== null;
      if (!pivot.visible) continue;
      slot.age = Math.min(1, slot.age + dt / 0.55);
      load.geometry = lumps ? sling(lumps) : model('core');
      if (!load.geometry.boundingBox) load.geometry.computeBoundingBox();
      const top = load.geometry.boundingBox.max.y, t = smoothstep(slot.age, 0, 1);
      home.set(side * OUT, HIGH, BACK);
      pivot.position.copy(from.copy(slot.start)).lerp(home, t);
      // Round the outside of the arm, not through the ribs.
      pivot.position.x += side * 0.34 * Math.sin(Math.PI * t);
      pivot.rotation.set(-0.85 * chest.rotation.x - this.lag - 0.35 * Math.abs(this.sway) * run, side * 0.3, this.sway + side * 0.05);
      load.position.y = -DROP - top;
      // The strap follows the load, and comes tight as it reaches the hook.
      strap.visible = t > 0.6;
      along.set(0, -DROP - 0.04, 0).applyEuler(pivot.rotation).add(pivot.position).sub(strap.position);
      strap.scale.y = along.length();
      strap.quaternion.setFromUnitVectors(down, along.normalize());
    }
  }

  /** Let go of one, for whatever draws it falling. */
  release(ore) {
    const slot = this.slots.find((s) => s.lumps !== null && (s.lumps > 0) === ore && s.pivot.visible);
    if (!slot) return null;
    slot.pivot.visible = slot.strap.visible = false;
    return slot.load;
  }

  /** Where the loads of one sort are in the room, for the light they give. */
  at(ore) {
    return this.slots.filter((s) => s.pivot.visible && s.lumps !== null && (s.lumps > 0) === ore)
      .map((s) => s.load.localToWorld(new Vector3(0, 0.2, 0)));
  }
}
