import * as THREE from 'three';

// Freeze the posed suit in the caller's rest frame, including hidden first-person parts.
export function captureSuit(suit, fromWorld) {
  const parts = [suit.torso, suit.head];
  for (const { upper, lower, hand } of suit.arms) parts.push(upper, lower, hand);
  for (const { thigh, shin, boot } of suit.legs) parts.push(thigh, shin, boot);

  const count = parts.reduce((sum, part) => sum + part.geometry.userData.packed.sources.length, 0);
  const indices = parts.reduce((sum, part) => sum + part.geometry.userData.packed.corners.length, 0);
  const triangles = count < 65535 ? new Uint16Array(indices) : new Uint32Array(indices);
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const mat = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
  geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('color', color);
  geometry.setAttribute('mat', mat);

  const matrix = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3(), point = new THREE.Vector3();
  const offsets = new Map();
  let next = 0, index = 0;
  for (const part of parts) {
    offsets.set(part, next * 3);
    const { corners, sources } = part.geometry.userData.packed;
    const source = part.geometry.attributes;
    matrix.multiplyMatrices(fromWorld, part.matrixWorld);
    normalMatrix.getNormalMatrix(matrix);
    const flipped = matrix.determinant() < 0;
    const glow = part === suit.head ? part.material.uniforms.uGlow.value : 1;
    for (let i = 0; i < corners.length; i++) {
      triangles[index++] = next + corners[flipped ? i + 2 - 2 * (i % 3) : i];
    }
    for (let i = 0; i < sources.length; i++, next++) {
      const vertex = sources[i];
      point.fromBufferAttribute(source.position, vertex).applyMatrix4(matrix);
      position.setXYZ(next, point.x, point.y, point.z);
      point.fromBufferAttribute(source.normal, vertex).applyNormalMatrix(normalMatrix);
      normal.setXYZ(next, point.x, point.y, point.z);
      color.setXYZ(next, source.color.getX(vertex), source.color.getY(vertex), source.color.getZ(vertex));
      mat.setXYZW(next, source.mat.getX(vertex), source.mat.getY(vertex), source.mat.getZ(vertex) * glow, source.mat.getW(vertex));
    }
  }
  return { geometry, offsets };
}

const hip = new THREE.Vector3(), knee = new THREE.Vector3(), ankle = new THREE.Vector3();
const axis = new THREE.Vector3(), pole = new THREE.Vector3(), pivot = new THREE.Vector3();
const before = new THREE.Vector3(), after = new THREE.Vector3();
const turn = new THREE.Quaternion(), bootTurn = new THREE.Quaternion();
const { smoothstep } = THREE.MathUtils;
const across = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3();

// Carry one bone along with the trunk and only then apply the smaller
// swing into the solved pose. A single turn from the old direction can
// flip the whole thigh when the hunter lifts the legs over its head.
function carry(matrix, trunk, a, b, start, end) {
  before.subVectors(b, a).transformDirection(trunk);
  after.subVectors(end, start).normalize();
  matrix.makeRotationFromQuaternion(turn.setFromUnitVectors(before, after)).multiply(trunk).setPosition(0, 0, 0);
  matrix.setPosition(pivot.copy(start).sub(before.copy(a).applyMatrix4(matrix)));
}

export class Kick {
  constructor({ thigh, shin, boot }, side, fromWorld) {
    this.side = side;
    this.hip = new THREE.Vector3().setFromMatrixPosition(thigh.matrixWorld).applyMatrix4(fromWorld);
    this.knee = new THREE.Vector3().setFromMatrixPosition(shin.matrixWorld).applyMatrix4(fromWorld);
    this.plant = new THREE.Vector3().setFromMatrixPosition(boot.matrixWorld);
    this.planted = new THREE.Quaternion().setFromRotationMatrix(fromWorld).invert();
    this.ankle = this.plant.clone().applyMatrix4(fromWorld);
    this.upper = this.hip.distanceTo(this.knee);
    this.lower = this.knee.distanceTo(this.ankle);
    this.bend = this.knee.clone().sub(pivot.lerpVectors(this.hip, this.ankle, 0.5));
    if (this.bend.lengthSq() < 0.0001) this.bend.set(0.23 * side, 0, -1);
    this.thigh = new THREE.Matrix4();
    this.shin = new THREE.Matrix4();
    this.boot = new THREE.Matrix4();
  }

  // The first foot sticks while the other sweeps up behind the suit.
  // Once clear, the knee keeps bending against a second, shorter tug.
  solve(t, trunk, fromWorld, toWorld, space) {
    const { side, upper, lower } = this;
    const local = t - (side > 0 ? 0.072 : 0);
    const freed = smoothstep(local, 0, 0.42);
    const kick = Math.sin(15 * local - 2.6) * Math.sin(Math.PI * smoothstep(local, 0.14, 0.82));
    hip.copy(this.hip).applyMatrix4(trunk);
    pivot.set(side * (0.085 + 0.078 * kick), -0.63 + 0.095 * kick, 0.055 + 0.235 * kick);
    pivot.add(this.hip).applyMatrix4(trunk);
    pivot.y += 0.2 * Math.sin(Math.PI * smoothstep(local, 0.07, 0.42));
    // Plant in the room, even as the jaw pitches up. Leave clearance
    // for the toe as the boot starts to rotate at lift-off.
    ankle.copy(this.plant).applyMatrix4(fromWorld);
    up.set(0, 1, 0).transformDirection(fromWorld);
    const rise = before.subVectors(pivot, ankle).dot(up);
    ankle.lerp(pivot, freed).addScaledVector(up, freed * Math.max(0, 0.29 - rise));
    if (space.active) {
      const clearance = smoothstep(local, 0.01, 0.12) * (1 - smoothstep(t, 0.65, 0.79));
      pivot.copy(ankle).applyMatrix4(toWorld);
      space.clear(pivot, 0.233, 0.36, 'miner');
      ankle.lerp(pivot.applyMatrix4(fromWorld), clearance);
      // A heel against a wall has to slide up it. Keep the knee folded
      // below the suit until there's room for the foot to swing behind.
      const span = Math.hypot(ankle.x - hip.x, ankle.z - hip.z);
      const drop = 0.28 * (1 - smoothstep(span, 0.18, 0.5));
      ankle.y -= clearance * Math.max(0, ankle.y - hip.y + drop) * (1 - smoothstep(span, 0.34, 0.56));
    }
    axis.subVectors(ankle, hip);
    const reach = THREE.MathUtils.clamp(axis.length(), 0.075, upper + lower - 0.0001);
    axis.normalize();
    ankle.copy(hip).addScaledVector(axis, reach);
    pole.copy(this.bend).transformDirection(trunk);
    // Turn the bend from the captured kneel towards the front of
    // the shin. The ankle can pass almost directly below the hip.
    pivot.set(side * 0.26, -axis.z, axis.y);
    pole.lerp(pivot, smoothstep(t, 0.035, 0.33));
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
    const height = Math.sqrt(Math.max(0, upper * upper - along * along));
    knee.copy(hip).addScaledVector(axis, along).addScaledVector(pole, height);

    carry(this.thigh, trunk, this.hip, this.knee, hip, knee);
    carry(this.shin, trunk, this.knee, this.ankle, knee, ankle);
    bootTurn.setFromRotationMatrix(fromWorld).multiply(this.planted);
    bootTurn.slerp(turn.setFromRotationMatrix(trunk), freed);
    bootTurn.multiply(turn.setFromAxisAngle(across, 0.64 * kick));
    this.boot.makeRotationFromQuaternion(bootTurn);
    this.boot.setPosition(pivot.copy(ankle).sub(before.copy(this.ankle).applyQuaternion(bootTurn)));
  }
}
