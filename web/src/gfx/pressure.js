// The creature swells into the miner's reach. The glove checks that
// movement locally, so the skin rises around the edges of the hand.
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp } from '../session.js';
import { brace, tuck } from './crew.js';
import { RING } from './anatomy.js';
import { anatomy } from './models.js';

const { smoothstep } = MathUtils;
const lip = RING.palm;
const pad = new Vector3(0, 0.064, -0.027);
const toChest = new Matrix4(), toSkin = new Matrix4(), basis = new Matrix4();
const anchor = new Vector3(), wrist = new Vector3(), point = new Vector3();
const offset = new Vector3(), facing = new Quaternion();

// Follow the underside of the cupped fingers. Taper the displacement
// past the edges of the glove so a passing knuckle cannot cut the skin.
function indent(x, y, z, flex) {
  const thumb = 1 - smoothstep(Math.abs(y) + Math.abs(x + 0.078), 0.028, 0.073);
  const tips = smoothstep(y, 0.02, 0.09);
  const limit = -Math.max(thumb * (0.01 + flex * 0.074), tips * (flex * 0.112 + 0.007), 0);
  const dx = Math.max(0, x - 0.072, -x - 0.072 - thumb * 0.045);
  const dy = Math.max(0, y - 0.149, -y - 0.046);
  const border = Math.sqrt(dx * dx + dy * dy);
  return Math.max(0, z - limit - border * 0.85);
}

// Keep a handprint in material coordinates. The fingers can let go
// before the muscle has sprung back, even if the miner leaves the scene.
export class Handprint {
  constructor(index) {
    this.index = index;
    this.side = index ? 1 : -1;
    this.column = index ? 67 : 32;
    this.pull = new Vector3();
    this.across = new Vector3();
    this.up = new Vector3();
    this.outward = new Vector3();
    this.pressure = 0;
    this.depth = 0;
  }

  fit(suit, vertices, centre, fold, space) {
    const { side, index, across, up, outward, pull } = this;
    const arm = suit.arms[index];
    const weight = smoothstep(suit.fall, 0.1 + index * 0.25, 0.77 + index * 0.1) * (1 - fold);
    const effort = 0.5 + side * suit.effort * 0.5;
    // Work in chest space. Keep the thumbs inwards as each wrist turns.
    anchor.fromBufferAttribute(vertices, centre).applyMatrix4(toChest);
    // The turning sleeve parts the two hands. Carry the handprint
    // along with the palm, even on a jaw narrower than the visor.
    const part = weight * smoothstep(suit.squeeze, 0.18, 0.66);
    const spread = side * part * Math.max(0, 0.204 - side * anchor.x);
    anchor.x += spread;
    outward.set(0, 0, 1).transformDirection(toChest);
    outward.lerp(offset.subVectors(arm.upper.position, anchor).normalize(), 0.42).normalize();
    up.set(side * (0.23 + effort * 0.18), 1, 0);
    across.crossVectors(up, outward).normalize();
    up.crossVectors(outward, across);
    facing.setFromRotationMatrix(basis.makeBasis(across, up, outward));
    wrist.copy(anchor).sub(offset.copy(pad).applyQuaternion(facing));

    // Trade distance for a bend at the elbow. Beyond the last few
    // centimetres of stretch the miner can reach out but cannot push.
    pull.subVectors(arm.upper.position, wrist);
    const reach = -arm.lower.position.y - arm.hand.position.y;
    const excess = pull.length() - reach + 0.045 - 0.023 * effort;
    const distance = weight * clamp(excess, 0, 0.245) * (1 - smoothstep(excess, 0.26, 0.65));
    pull.setLength(distance);
    wrist.add(pull);
    brace(arm, wrist, facing, side, weight);

    this.pressure = weight * (1 - smoothstep(excess, 0.23, 0.29));
    if (space.active) {
      tuck(arm, space);
      // Push with the glove that actually reached the skin. If it hits
      // a lid first it can only draw the near folds part of the way.
      arm.hand.localToWorld(point.copy(pad));
      suit.chest.worldToLocal(point);
      point.sub(anchor).sub(pull);
      this.pressure *= 1 - smoothstep(point.length(), 0.19, 0.4);
      pull.addScaledVector(point, this.pressure);
    }
    this.depth = this.pressure * (0.015 + effort * 0.027);
    this.flex = arm.flex;
    pull.x += spread;
    const travel = pull.length();
    pull.transformDirection(toSkin).multiplyScalar(travel);
    outward.transformDirection(toSkin);
    across.transformDirection(toSkin);
    up.transformDirection(toSkin);
  }

  press(colony, start, suit, fold, dt, space) {
    const { vertices, mesh } = colony;
    const { sides } = anatomy.mantle;
    const { index, column, pull, across, up, outward } = this;
    const centre = start + lip * sides + column;
    const { uPalm, uFingers } = mesh.material.uniforms;
    if (suit) {
      this.fit(suit, vertices, centre, fold, space);
    } else {
      const recovery = Math.exp(-19 * dt);
      this.pressure *= recovery;
      this.depth *= recovery;
      pull.multiplyScalar(recovery);
    }
    if (this.pressure < 0.002 && pull.lengthSq() < 1e-7) {
      uPalm.value[index].w = 0;
      return false;
    }
    anchor.fromBufferAttribute(vertices, centre).add(pull);
    point.copy(anchor).applyMatrix4(mesh.matrixWorld);
    uPalm.value[index].set(point.x, point.y, point.z, this.pressure);
    uFingers.value[index].copy(up).transformDirection(mesh.matrixWorld);

    // Spread the load along the sleeve and around the lip. The two
    // footprints taper to zero before they meet or reach the throat.
    for (let row = lip - 7; row <= lip + 7; row++) {
      const along = 1 - smoothstep(Math.abs(row - lip), 0, 8);
      for (let k = -16; k <= 16; k++) {
        const load = along * (1 - smoothstep(Math.abs(k), 0, 17));
        const id = start + row * sides + (column + sides + k) % sides;
        point.fromBufferAttribute(vertices, id).addScaledVector(pull, load);
        offset.subVectors(point, anchor);
        const x = this.side * offset.dot(across), y = offset.dot(up), z = offset.dot(outward);
        const mask = smoothstep(load, 0, 0.26) * (1 - smoothstep(Math.abs(z), 0.16, 0.26));
        const rise = this.depth * load;
        const press = indent(x, y, z + rise, this.flex) * this.pressure * mask;
        point.addScaledVector(outward, rise - press);
        vertices.setXYZ(id, point.x, point.y, point.z);
      }
    }
    return true;
  }
}

export function resist(prints, colony, suit, fold, dt, space) {
  if (suit) {
    suit.chest.updateWorldMatrix(true, false);
    toChest.copy(suit.chest.matrixWorld).invert().multiply(colony.mesh.matrixWorld);
    toSkin.copy(toChest).invert();
  }
  const start = anatomy.crests[0].rest.length / 3;
  let changed = false;
  for (const print of prints) {
    if (print.press(colony, start, suit, fold, dt, space)) changed = true;
  }
  return changed;
}
