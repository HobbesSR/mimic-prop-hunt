// One last pull. The suit and the pads bonded to it go through the
// same narrowing passage. Its rim is a pose of the living mantle.
import { MathUtils, Matrix4, Mesh, Vector3 } from 'three';
import { RING } from './anatomy.js';
import { captureSuit, Kick } from './catch.js';
import { foldNormals } from './colony.js';
import { anatomy } from './models.js';
import { objectMaterial } from './shaders.js';

const { smoothstep } = MathUtils;
const { sin, cos, sqrt, max, min, PI } = Math;
const point = new Vector3(), goal = new Vector3(), delta = new Vector3();

export class Swallow {
  constructor(grasp, suit) {
    const { colony, siphon, skin } = grasp;
    this.time = 0;
    this.lamp = suit.head.material.uniforms.uGlow.value;
    this.marks = colony.mesh.material.uniforms.uPalm.value.map(palm => palm.w);
    this.target = suit.root.position.clone().add(suit.sway);
    this.start = siphon.ringCentre(RING.seal, new Vector3());
    this.gate = this.start.clone();
    const fromWorld = new Matrix4().makeTranslation(-this.start.x, -this.start.y, -this.start.z)
      .multiply(colony.mesh.matrixWorld.clone().invert());

    // Keep the very last bends and dents. The actor itself can retire
    // now, even when the new camera is looking at the whole suit.
    const { geometry, offsets } = captureSuit(suit, fromWorld);
    this.fromWorld = fromWorld;
    this.trunk = new Matrix4();
    this.tanks = [-1, 1].map(side => new Vector3(side * 0.145, 0.146, 0.257)
      .applyMatrix4(suit.torso.matrixWorld).applyMatrix4(fromWorld));
    this.legs = suit.legs.map((leg, i) => new Kick(leg, i === 0 ? -1 : 1, fromWorld));
    this.sections = [{ first: 0, matrix: this.trunk }];
    const bones = new Map();
    for (const [i, leg] of suit.legs.entries()) {
      for (const name of ['thigh', 'shin', 'boot']) {
        const matrix = this.legs[i][name];
        this.sections.push({ first: offsets.get(leg[name]), matrix });
        bones.set(leg[name], matrix);
      }
    }
    this.grips = grasp.arms.map(arm => bones.get(arm.site.part(suit)) ?? this.trunk);
    this.bind = geometry.attributes.position.array.slice();
    this.normals = geometry.attributes.normal.array.slice();
    this.depth = -this.legs[0].hip.y;
    this.mesh = new Mesh(geometry, objectMaterial());
    this.mesh.layers.enable(1);
    this.mesh.frustumCulled = false;
    colony.mesh.add(this.mesh);

    this.first = anatomy.crests[0].rest.length / 3;
    this.held = colony.vertices.array.slice(this.first * 3, this.first * 3 + anatomy.mantle.rest.length);
    this.sleeves = skin.mesh.geometry.attributes.position.clone().applyMatrix4(fromWorld);
    this.roots = skin.seams[0].map(() => new Vector3());
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  advance(dt) {
    const t = this.time += dt;
    this.hold = 1 - smoothstep(t, 0.58, 1.18);
    if (t > 1.04) this.target = null;
    // Hook the helmet, hoist the hips, then take the boots on a second
    // contraction. Let the extra weight pull the creature down afterwards.
    const lift = sin(PI * smoothstep(t, 0.03, 0.83));
    this.weight = 0.085 * sin(PI * smoothstep(t, 0.75, 1.53)) - 0.048 * lift;
    this.pitch = -0.16 * lift + 0.13 * sin(PI * smoothstep(t, 0.74, 1.42));
    this.open = smoothstep(t, 0, 0.18);
    this.radius = 0.39 + 0.055 * lift - 0.19 * smoothstep(t, 0.64, 0.97);
    this.radius *= 1 - 0.87 * smoothstep(t, 0.94, 1.17);
    const angle = PI * 0.5 * smoothstep(t, 0.015, 0.58);
    const draw = 0.23 * smoothstep(t, 0.06, 0.26) + this.depth * smoothstep(t, 0.23, 0.59)
      + 1.04 * smoothstep(t, 0.55, 0.99);
    this.trunk.makeRotationX(-angle);
    this.trunk.setPosition(0, -0.23 * sin(angle), 0.23 * (1 - cos(angle)) - draw);
    this.legsIn = smoothstep(t, 0.31, 0.58);
    this.aboveKnees = 1 - smoothstep(t, 0.45, 0.77);
    this.wave = 46 - 41 * smoothstep(t, 0.51, 1.51);
    return t < 1.55;
  }

  pressure(row) {
    const span = (row - this.wave) / 10;
    return max(0, 1 - span * span) ** 2 * smoothstep(this.time, 0.25, 0.63)
      * (1 - smoothstep(this.time, 1.1, 1.54));
  }

  // In the frame of the opening, +z points back out into the room.
  // Only gather material as it actually enters the throat. On the
  // floor a folded knee can be well ahead of the visor.
  haul(p, matrix) {
    p.applyMatrix4(matrix);
    const { x, y, z } = p;
    if (z >= 0.17) return p;
    const low = 1 - smoothstep(-y, 0.32, 0.62) * this.aboveKnees;
    const gather = matrix === this.trunk ? this.open : this.legsIn;
    const squeeze = gather * low * (1 - smoothstep(z, -0.035, 0.17));
    const r = this.radius * 0.82;
    const narrow = r / sqrt(r * r + x * x + y * y);
    const scale = 1 + squeeze * (narrow * (1 - 0.91 * smoothstep(-z, 0, 0.33)) - 1);
    return p.set(x * scale, y * scale, z / (1 - min(0, z) * 3 * squeeze));
  }

  #suit(space) {
    this.mesh.visible = this.time < 0.99;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(this.gate);
    this.mesh.updateWorldMatrix(false, false);
    this.fromWorld.copy(this.mesh.matrixWorld).invert();
    for (const leg of this.legs) leg.solve(this.time, this.trunk, this.fromWorld, this.mesh.matrixWorld, space);
    const { position, normal } = this.mesh.geometry.attributes;
    for (let j = 0; j < this.sections.length; j++) {
      const { first, matrix } = this.sections[j];
      const end = this.sections[j + 1]?.first ?? this.bind.length;
      const m = matrix.elements;
      for (let i = first; i < end; i += 3) {
        this.haul(point.fromArray(this.bind, i), matrix);
        position.array[i] = point.x;
        position.array[i + 1] = point.y;
        position.array[i + 2] = point.z;
        const x = this.normals[i], y = this.normals[i + 1], z = this.normals[i + 2];
        normal.array[i] = m[0] * x + m[4] * y + m[8] * z;
        normal.array[i + 1] = m[1] * x + m[5] * y + m[9] * z;
        normal.array[i + 2] = m[2] * x + m[6] * y + m[10] * z;
      }
    }
    this.mesh.material.uniforms.uGlow.value = 1 - smoothstep(this.time, 0.06, 0.26);
    position.needsUpdate = normal.needsUpdate = true;
  }

  #lip({ colony, siphon, space }) {
    const { vertices } = colony;
    const { rings, sides, rest, shapes: { Gorge } } = anatomy.mantle;
    const t = this.time;
    // The outermost fold travels up over the helmet, then shortens.
    // Return through the current cheek as the bolus moves underneath.
    siphon.ringCentre(RING.arms, goal);
    goal.z += 0.13;
    this.gate.lerpVectors(this.start, goal, smoothstep(t, 0.09, 0.93));
    this.gate.z += 0.115 * sin(PI * smoothstep(t, 0, 0.51));
    // As the miner tips up, the two cylinders can swing past a corner
    // before the hips follow. Take up that load through the entire lip.
    if (space.active && t < 0.52) {
      const follow = smoothstep(t, 0, 0.033) * (1 - smoothstep(t, 0.29, 0.52));
      for (const tank of this.tanks) {
        point.copy(tank).applyMatrix4(this.trunk).add(this.gate);
        goal.copy(point).applyMatrix4(colony.mesh.matrixWorld);
        space.clear(goal, 0.115, 0.18, 'miner');
        delta.copy(goal).applyMatrix4(colony.inverse).sub(point);
        this.gate.addScaledVector(delta.clampLength(0, 0.14), follow);
      }
    }
    const recovery = smoothstep(t, 1.01, 1.36);
    const { uSeal, uPalm } = colony.mesh.material.uniforms;
    uSeal.value = 1 - recovery;
    for (const [i, palm] of uPalm.value.entries()) palm.w = this.marks[i] * (1 - this.open);
    for (let row = RING.cheek; row < rings; row++) {
      const blend = this.open * smoothstep(row, RING.cheek, RING.arms + 5);
      const load = (1 - recovery) * smoothstep(row, RING.cheek, RING.palm);
      for (let j = 0; j < sides; j++) {
        const index = row * sides + j, i = index * 3;
        point.fromArray(this.held, i);
        goal.fromArray(rest, i).add(delta.fromArray(Gorge, i));
        goal.set(goal.x * this.radius, goal.y * this.radius, (goal.z - 1.73) * 0.57).add(this.gate);
        point.lerp(goal, blend);
        point.lerp(delta.fromBufferAttribute(vertices, this.first + index), 1 - load);
        vertices.setXYZ(this.first + index, point.x, point.y, point.z);
      }
    }
  }

  #arms({ colony, skin, arms }) {
    const { position, normal } = skin.mesh.geometry.attributes;
    const { sides, rings } = anatomy.grasp;
    const peel = smoothstep(this.time, 0.61, 0.96);
    if (peel === 1) {
      skin.mesh.visible = false;
      return;
    }
    for (const [k, arm] of arms.entries()) {
      const first = k * sides * rings;
      const seam = skin.seams[k];
      colony.rim(RING.arms, arm.site.pore, arm.root);
      // Translate the curling base by the movement of its actual pore.
      for (let j = 0; j < sides; j++) {
        point.fromBufferAttribute(this.sleeves, first + j);
        this.roots[j].fromBufferAttribute(colony.vertices, this.first + seam[j]).sub(point);
      }
      for (let row = 0; row < rings; row++) {
        const anchor = 1 - smoothstep(row, 0, rings * 0.64);
        for (let j = 0; j < sides; j++) {
          const index = first + row * sides + j;
          delta.fromBufferAttribute(this.sleeves, index);
          this.haul(point.copy(delta), this.grips[k]).add(this.gate);
          point.lerp(delta.add(this.roots[j]), anchor);
          point.lerp(goal.fromBufferAttribute(colony.vertices, this.first + seam[j]), peel);
          point.applyMatrix4(colony.mesh.matrixWorld);
          position.setXYZ(index, point.x, point.y, point.z);
        }
      }
      foldNormals(position.array, normal.array, first * 3, rings, sides);
    }
    skin.finish();
  }

  pose(grasp) {
    const { colony, space } = grasp;
    colony.mesh.updateWorldMatrix(true, false);
    this.#lip(grasp);
    if (space.active) colony.press(space);
    colony.refreshMantleNormals();
    this.#suit(space);
    this.#arms(grasp);
  }
}
