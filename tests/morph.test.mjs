import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Triangle, Vector3 } from 'three';
import '../tools/load-models.mjs';
import { GRIP, HELD, KINDS } from '../web/src/core.js';
import { MimicBody, MinerBody } from '../web/src/gfx/creatures.js';
import { anatomy, propGeometry } from '../web/src/gfx/models.js';

const props = propGeometry();
const pose = {
  kind: 0, name: 0, strain: 1, x: 0, z: 0, body: 0, vx: 0, vz: 0,
  native: false, set: 0, tint: 0, used: false, grip: 0, jobT: 0,
};
const view = { prey: null, watch: null, cutaway: 0 };

test('a first copy at zero progress draws just the hatchling', () => {
  const body = new MimicBody(props);
  const morph = { kind: 4, tint: 0, used: false };
  const meshes = [];
  body.update(1 / 60, 0, { ...pose, native: true, morph }, view);
  body.root.traverseVisible(node => { if (node.isMesh) meshes.push(node); });
  assert.equal(meshes.length, 1);
  assert.equal(meshes[0], body.colony.mesh);
  body.dispose();
});

test('closing each shell restores its panels even while another hunter wears it', () => {
  const closing = new MimicBody(props), moving = new MimicBody(props);
  for (const [kind, { name }] of KINDS.entries()) {
    const open = { ...pose, kind, used: true };
    closing.update(1 / 60, 0, open, view);
    closing.update(1 / 60, 0.6, { ...open, set: 1 }, view);
    moving.update(1 / 60, 0.6, { ...pose, kind, vx: 2 }, view);

    const { skin, parts } = closing.molt.baseShell;
    assert.equal(skin.uniforms.uExposure.value, 0, name);
    assert.equal(skin.uniforms.uOpen.value, 1, name);
    assert.equal(closing.colony.mesh.visible, false, name);
    for (const { joint, mesh, rest, web } of parts) {
      assert.equal(web.mesh.visible, false, name);
      assert.ok(joint.position.clone().add(mesh.position).lengthSq() < 1e-10, name);
      assert.ok(joint.quaternion.w === 1, name);
      for (const key of ['position', 'normal']) {
        const live = mesh.geometry.attributes[key].array;
        const original = rest[key].array;
        assert.ok(live.every((v, i) => v === original[i]), name + ' ' + key);
      }
    }
    closing.show(false);
    closing.show(true);
  }
  closing.dispose();
  moving.dispose();
});

const frame = 1 / 60;
const minerPose = {
  name: 1, x: 0, z: 1.5, vx: 0.55, vz: -0.24, yaw: 0, pitch: 0,
  held: HELD.snared, job: 0, tool: 1, slot: 0, crouch: false,
};

function updateCatch(hunter, miner, shell, target, time, wasSet = false) {
  const holding = shell.grip === GRIP.snare || shell.grip === GRIP.grapple;
  hunter.update(frame, time, shell, { prey: holding ? target : null, watch: target, cutaway: 0, wasSet });
  miner.update(frame, time, target, { threat: shell.grip === GRIP.grapple ? shell : null });
  hunter.grasp.update(frame, shell, hunter.fold, holding ? miner : null);
}

function skinCentroid(grasp, armIndex, part) {
  const { rings, sides } = anatomy.grasp;
  const position = grasp.skin.mesh.geometry.attributes.position;
  const first = (armIndex * rings + rings - 1) * sides;
  const centre = new Vector3(), point = new Vector3();
  for (let i = first; i < first + sides; i++) centre.add(point.fromBufferAttribute(position, i));
  return centre.divideScalar(sides).applyMatrix4(new Matrix4().copy(part.matrixWorld).invert());
}

function distanceToSurface(part, point) {
  const vertices = part.geometry.attributes.position;
  const triangle = new Triangle(), nearest = new Vector3();
  let distance = Infinity;
  for (let i = 0; i < vertices.count; i += 3) {
    triangle.a.fromBufferAttribute(vertices, i);
    triangle.b.fromBufferAttribute(vertices, i + 1);
    triangle.c.fromBufferAttribute(vertices, i + 2);
    triangle.closestPointToPoint(point, nearest);
    distance = Math.min(distance, nearest.distanceTo(point));
  }
  return distance;
}

test('both gloves brace on the tall moving lip and the dents relax after a rescue', () => {
  const hunter = new MimicBody(props), miner = new MinerBody(1);
  const shell = { ...pose, kind: KINDS.findIndex(k => k.name === 'locker'), grip: GRIP.grapple, gripT: 0, slot: 4 };
  const target = { ...minerPose, held: HELD.grappled, z: 0.94 };
  const palms = hunter.colony.mesh.material.uniforms.uPalm.value;
  for (let i = 0; i < 100; i++) {
    shell.gripT = i / 400;
    updateCatch(hunter, miner, shell, target, i * frame, i === 0);
    if (i < 30 || i % 5) continue;
    for (const [j, { hand }] of miner.arms.entries()) {
      const point = hunter.colony.rim(15, j === 0 ? 32 : 67, new Vector3());
      hand.worldToLocal(point);
      assert.ok(distanceToSurface(hand, point) < 0.002, 'lip touches the glove mesh');
      assert.ok(point.distanceTo(new Vector3(0, 0.064, -0.027)) < 0.002, 'contact stays on the palm pad');
      assert.ok(palms[j].w > 0.9);
    }
  }
  shell.grip = GRIP.open;
  target.held = HELD.no;
  updateCatch(hunter, miner, shell, target, 100 * frame);
  assert.ok(palms.every(mark => mark.w > 0 && mark.w < 1));
  for (let i = 101; i <= 128; i++) updateCatch(hunter, miner, shell, target, i * frame);
  assert.ok(palms.every(mark => mark.w === 0));
  hunter.dispose();
  miner.dispose();
});

test('the turning lip finds the visor and stays on the same glass as the miner struggles', () => {
  const hunter = new MimicBody(props), miner = new MinerBody(1);
  const shell = { ...pose, kind: KINDS.findIndex(k => k.name === 'locker'), grip: GRIP.grapple, slot: 4 };
  const target = { ...minerPose, held: HELD.grappled, z: 0.95, pitch: -0.72 };
  const { uSeal } = hunter.colony.mesh.material.uniforms;
  const marks = [];
  for (let i = 0; i < 60; i++) {
    target.x = Math.sin(i * 0.05) * 0.12;
    shell.gripT = 0.85 + i * 0.0025;
    updateCatch(hunter, miner, shell, target, i * frame);
    if (shell.gripT < 0.98) continue;
    for (let j = 0; j < anatomy.mantle.sides; j++) {
      const edge = hunter.colony.rim(30, j, new Vector3());
      miner.head.worldToLocal(edge);
      if (!marks[j]) {
        assert.ok(distanceToSurface(miner.head, edge) < 0.001, 'touches the actual visor');
        marks.push(edge);
      } else {
        assert.ok(marks[j].distanceTo(edge) < 0.001, 'stays on the original mark');
      }
    }
  }
  assert.equal(marks.length, anatomy.mantle.sides);
  assert.ok(uSeal.value > 0.98);
  shell.grip = GRIP.open;
  target.held = HELD.no;
  updateCatch(hunter, miner, shell, target, 60 * frame);
  assert.ok(uSeal.value > 0 && uSeal.value < 0.9);
  hunter.show(false);
  assert.equal(uSeal.value, 0);
  hunter.dispose();
  miner.dispose();
});

test('grasp skin follows real suit surfaces through a moving catch and peels on release', () => {
  const hunter = new MimicBody(props), miner = new MinerBody(1);
  const shell = { ...pose, grip: GRIP.snare, gripT: 0, slot: 4 };
  const target = { ...minerPose };
  const anchors = [];
  for (let i = 0; i < 90; i++) {
    shell.grip = i < 50 ? GRIP.snare : GRIP.grapple;
    shell.gripT = i < 50 ? i / 50 : (i - 50) / 320;
    target.held = i < 50 ? HELD.snared : HELD.grappled;
    target.x = 0.25 * Math.sin(i * 0.06);
    target.y = 0.15 * Math.sin(i * 0.04);
    target.yaw = 0.6 * Math.sin(i * 0.062);
    target.pitch = 0.55 * Math.sin(i * 0.073);
    updateCatch(hunter, miner, shell, target, i * frame);
    if (i < 40) continue;
    assert.equal(hunter.grasp.skin.mesh.visible, true);
    const { position, normal } = hunter.grasp.skin.mesh.geometry.attributes;
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(normal.array.every(Number.isFinite));
    for (const [j, arm] of hunter.grasp.arms.entries()) {
      const part = arm.site.part(miner);
      const centre = skinCentroid(hunter.grasp, j, part);
      assert.ok(distanceToSurface(part, centre) < 0.001, `arm ${j} touches its suit surface`);
      if (!anchors[j]) anchors[j] = centre.clone();
      assert.ok(centre.distanceTo(anchors[j]) < 0.001, `arm ${j} follows its suit part`);
    }
  }
  shell.grip = GRIP.open;
  target.held = HELD.no;
  updateCatch(hunter, miner, shell, target, 90 * frame);
  assert.equal(hunter.grasp.skin.mesh.visible, true);
  for (let i = 1; i < 25; i++) updateCatch(hunter, miner, shell, target, (90 + i) * frame);
  assert.equal(hunter.grasp.skin.mesh.visible, false);
  hunter.dispose();
  miner.dispose();
});

test('grasp appears on a late join and resets immediately when the body hides', () => {
  for (const wasSet of [false, true]) {
    const hunter = new MimicBody(props), miner = new MinerBody(1);
    const shell = { ...pose, grip: GRIP.grapple, gripT: 0.8, slot: 4 };
    const target = { ...minerPose, held: HELD.grappled };
    for (let i = 0; i < 45; i++) updateCatch(hunter, miner, shell, target, i * frame, wasSet && i === 0);
    assert.equal(hunter.grasp.skin.mesh.visible, true);
    for (const name of ['position', 'normal']) {
      assert.ok(hunter.grasp.skin.mesh.geometry.attributes[name].array.every(Number.isFinite));
    }
    hunter.show(false);
    assert.equal(hunter.grasp.skin.mesh.visible, false);
    hunter.dispose();
    miner.dispose();
  }
});
