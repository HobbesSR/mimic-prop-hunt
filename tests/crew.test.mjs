import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Mesh, PerspectiveCamera, Quaternion, Raycaster, Vector3 } from 'three';
import '../tools/load-models.mjs';
import { HELD, JOB, KIT, STATION, TICK, TOOL } from '../web/src/core.js';
import { MinerBody } from '../web/src/gfx/creatures.js';
import { CRADLE, Transfers } from '../web/src/gfx/cell.js';
import { atHandle } from '../web/src/gfx/crew.js';
import { BootShadows } from '../web/src/gfx/fx.js';
import { CrewSpacing } from '../web/src/gfx/crew-spacing.js';
import { holds } from '../web/src/gfx/grasp.js';
import { MinerKit } from '../web/src/gfx/kit.js';
import { model, propGeometry } from '../web/src/gfx/models.js';
import { Wrap } from '../web/src/gfx/wrap.js';

const miner = {
  slot: 1, name: 1, alive: true, x: 0, z: 0, vx: 0, vz: 0, pitch: 0, yaw: 0,
  held: 0, job: JOB.none, jobT: 0, tool: TOOL.hands, core: false,
};

test('two miners can work from the same spot and a catch stays at its real position', () => {
  const crew = new CrewSpacing(propGeometry());
  const a = { ...miner, job: JOB.search }, b = { ...a, slot: 2 };
  const view = { actors: new Map([[1, a], [2, b]]), snap: { disguised: [] } };
  const cradle = { x: 0, z: -1.15, kind: CRADLE, yaw: 0 };
  const place = () => crew.place(TICK, view, { props: [cradle] }, [0]);
  for (let i = 0; i < 60; i++) place();
  assert.ok(crew.position(1).distanceTo(crew.position(2)) > 0.7);
  const suits = [new MinerBody(1), new MinerBody(2)];
  const heads = suits.map((suit, i) => {
    const pose = { ...[a, b][i], jobT: 0.95 };
    const context = { position: crew.position(pose.slot), scenery: { props: [cradle] }, snap: view.snap };
    for (let j = 0; j < 60; j++) suit.update(TICK, j * TICK, pose, context);
    return suit.head.localToWorld(new Vector3(0, 0.18, 0));
  });
  assert.ok(heads[0].distanceTo(heads[1]) > 0.49);
  for (const first of suits[0].arms) for (const second of suits[1].arms) {
    const left = first.hand.getWorldPosition(new Vector3()), right = second.hand.getWorldPosition(new Vector3());
    assert.ok(left.distanceTo(right) > 0.12);
  }
  for (const suit of suits) suit.dispose();
  assert.deepEqual([a.x, a.z, b.x, b.z], [0, 0, 0, 0]);
  a.held = HELD.grappled;
  place();
  assert.equal(crew.position(1).length(), 0);
  assert.ok(crew.position(2).length() > 0.35);
  view.actors.delete(1);
  for (let i = 0; i < 60; i++) place();
  assert.ok(crew.position(2).length() < 0.001);
});

test('the cell fits the cradle and both gloves on the way out and back in', () => {
  const suit = new MinerBody(1), cell = suit.core;
  const { attributes, userData } = model('cell cradle');
  const contents = new Box3(), point = new Vector3();
  for (let i = 0; i < attributes.position.count; i++) {
    if (attributes.hinge.getX(i) === 4) contents.expandByPoint(point.fromBufferAttribute(attributes.position, i));
  }
  const fitted = new Box3().setFromBufferAttribute(cell.geometry.attributes.position).translate(userData.dock);
  assert.ok(fitted.min.distanceTo(contents.min) < 0.001 && fitted.max.distanceTo(contents.max) < 0.001);

  const cradle = { x: 0, z: -1.12, yaw: 0.3, kind: CRADLE };
  const dock = userData.dock.clone().add(new Vector3(cradle.x, 0, cradle.z));
  const pose = { ...miner, job: JOB.search, jobT: 1 };
  function frame() {
    suit.update(TICK, 0, pose, { scenery: { props: [cradle] }, snap: { disguised: [] } });
  }
  for (let i = 0; i < 60; i++) frame();
  assert.equal(cell.visible, false);
  pose.core = true;
  pose.job = JOB.none;
  for (let i = 0; i < 45; i++) {
    frame();
    assert.equal(cell.visible, true);
    if (i === 0) assert.ok(cell.getWorldPosition(point).distanceTo(dock) < 0.001);
    for (const [j, arm] of suit.arms.entries()) {
      const grip = cell.localToWorld(atHandle(point, cell, j ? 1 : -1));
      assert.ok(arm.hand.getWorldPosition(new Vector3()).distanceTo(grip) < 0.001);
    }
  }
  assert.ok(cell.getWorldPosition(point).distanceTo(dock) > 0.4);
  pose.job = JOB.seat;
  for (let i = 0; i < 45; i++) frame();
  assert.ok(cell.getWorldPosition(point).distanceTo(dock) < 0.001);
  suit.dispose();
});

test('the next carrier can catch a falling cell even when the loose list swaps indices', () => {
  const meshes = [new Mesh(), new Mesh()], transfers = new Transfers(meshes, {
    rest: ({ snap }) => snap.loose, took: 'coreTaken', dropped: 'coreDropped', from: () => null,
  });
  const first = { x: 1, z: 2 }, second = { x: 5, z: 8 };
  const held = new Mesh();
  held.position.set(0, 1, 2);
  function frame(loose, events) {
    transfers.update(TICK, { snap: { slot: 1, loose }, events }, new Map(), held);
  }
  frame([first, second], [{ what: 'coreDropped', a: 1, ...first }]);
  assert.ok(meshes[0].position.equals(held.position));
  frame([first, second], []);
  const falling = meshes[0].position.clone();
  assert.ok(falling.y > 0.9 && falling.y < 1);
  frame([second], [{ what: 'coreTaken', a: 2, x: 1.2, z: 2 }]);
  assert.equal(meshes[1].visible, false);
  assert.equal(meshes[0].position.x, second.x);
  assert.ok(falling.equals(transfers.taken.get(2)));
});

test('boots plant in the mine and leave the ground heel first', () => {
  const suit = new MinerBody(1);
  const ankle = new Vector3(), heel = new Vector3(), toe = new Vector3();
  for (const speed of [1, 2.6, 4.75]) {
    const last = [null, null];
    let planted = 0, rolling = 0;
    for (let i = 0; i < 180; i++) {
      const pose = { ...miner, z: -i * speed * TICK, vz: -speed, sprint: speed > 3 };
      suit.update(TICK, i * TICK, pose, {});
      if (i < 60) continue;
      for (const [j, { boot }] of suit.legs.entries()) {
        boot.getWorldPosition(ankle);
        heel.set(0, -0.125, 0.1).applyMatrix4(boot.matrixWorld);
        toe.set(0, -0.125, -0.19).applyMatrix4(boot.matrixWorld);
        assert.ok(Math.min(heel.y, toe.y) > -0.001);
        if (heel.y > toe.y + 0.04) rolling++;
        const down = heel.y < 0.001 && toe.y < 0.001;
        if (down && last[j]) {
          assert.ok(last[j].distanceTo(ankle) < 0.001);
          planted++;
        }
        last[j] = down ? ankle.clone() : null;
      }
    }
    assert.ok(planted > 10 && rolling > 10);
  }
  suit.dispose();
});

test('boots have a shadow each on the floor they stand on, and mimics have none under their feet', () => {
  const suit = new MinerBody(1), shadows = new BootShadows(), rider = { ...miner, y: 8 };
  suit.update(TICK, 0, rider, {});
  // Whatever a mimic's body is, nothing here may ask for it.
  shadows.update([{ slot: 4, mimic: true, set: 0, y: 8 }, rider], new Map([['1', suit]]));
  const { attributes, instanceCount } = shadows.mesh.geometry;
  assert.equal(instanceCount, 2);
  for (let i = 0; i < 2; i++) assert.equal(attributes.shade.getZ(i), 8);
  suit.dispose();
  shadows.mesh.geometry.dispose();
  shadows.mesh.material.dispose();
});

test('each blow reaches the seam, including the one that ends the job', () => {
  const suit = new MinerBody(1);
  const pose = { ...miner, job: JOB.mine, tool: TOOL.pick };
  const scenery = { veins: [{ x: 0, z: -1.24, yaw: 0.2 }] };
  const edge = new Vector3();
  const targets = [];
  for (let strike = 1; strike <= 3; strike++) {
    let high = 0;
    for (let frame = 1; frame <= 60; frame++) {
      pose.jobT = (strike - 1 + Math.max(0, frame - 42) / 18) / 3;
      const hit = frame === 60 ? { b: strike } : null;
      if (hit && strike === 3) pose.job = JOB.none;
      suit.update(TICK, strike + frame * TICK, pose, { scenery, hit });
      suit.pick.localToWorld(edge.copy(suit.pick.geometry.userData.tip));
      high = Math.max(high, edge.y);
    }
    assert.ok(high > 1.9);
    const target = suit.work.marks.strikes[strike - 1];
    assert.ok(target.distanceTo(edge) < 0.001);
    targets.push(target);
  }
  assert.ok(targets[0].distanceTo(targets[1]) > 0.08);
  suit.dispose();
});

test('the last strike keeps the cut end of the sleeve out of the widest view', () => {
  const kit = new MinerKit(), suit = new MinerBody(1);
  const camera = new PerspectiveCamera(95 + 7, 21 / 9, 0.05, 120);
  const pose = { ...miner, tool: TOOL.pick, charges: 1, fullCharges: 2 };
  const sleeve = kit.pick.geometry, end = [], point = new Vector3();
  sleeve.computeBoundingBox();
  for (let i = 0; i < sleeve.attributes.position.count; i++) {
    point.fromBufferAttribute(sleeve.attributes.position, i);
    if (point.z > sleeve.boundingBox.max.z - 0.001) end.push(point.clone());
  }
  assert.ok(end.length);
  for (let frame = 0; frame < 48; frame++) {
    suit.work.age = frame * TICK;
    suit.run = Math.min(1, frame / 10);
    suit.swing = Math.sin(frame * 0.18);
    kit.update(TICK, frame * TICK, camera, 0, false, pose, pose, suit);
    kit.pick.updateMatrix();
    assert.ok(kit.pick.visible);
    for (const vertex of end) {
      point.copy(vertex).applyMatrix4(kit.pick.matrix).project(camera);
      assert.ok(point.z < -1 || Math.abs(point.x) > 1 || point.y < -1, `sleeve at frame ${frame}`);
    }
  }
});

test('one operator turns the actual crank and a helper braces the casing', () => {
  const wheels = new Map(), first = new MinerBody(1), second = new MinerBody(2);
  const desk = { x: 0, z: -1.07, yaw: 0, what: STATION.lift };
  const context = { scenery: { stations: [desk] }, wheels };
  const pose = { ...miner, job: JOB.callLift };
  const pin = new Vector3(), rotation = new Quaternion();
  for (let i = 0; i < 90; i++) {
    pose.jobT = i / 90;
    wheels.clear();
    first.update(TICK, i * TICK, pose, context);
    second.update(TICK, i * TICK, { ...pose, slot: 2, x: -0.69 }, context);
    if (i < 24) continue;
    const arm = first.arms[1];
    arm.hand.getWorldQuaternion(rotation).multiply(arm.grip.clone().invert());
    pin.set(-0.055, 0, -0.092).applyQuaternion(rotation).add(arm.hand.getWorldPosition(new Vector3()));
    assert.ok(first.work.marks.control.distanceTo(pin) < 0.001);
    assert.equal(wheels.get(desk), first.work.open);
    assert.equal(second.work.marks.wheel, undefined);
  }
  first.dispose();
  second.dispose();
});


test('valve work turns the wheel from public progress and reaches its rim', () => {
  const valve = { x: 0, z: -1.07, yaw: 0, what: STATION.valve };
  const wheels = new Map(), suit = new MinerBody(1);
  const context = { scenery: { stations: [valve] }, wheels };
  const point = new Vector3(), rotation = new Quaternion();
  for (const kit of [KIT.none, KIT.wrench]) {
    for (let i = 0; i < 90; i++) {
      const pose = { ...miner, job: JOB.seal, jobT: i / 90, kit };
      wheels.clear();
      suit.update(TICK, i * TICK, pose, context);
      assert.equal(wheels.get(valve), -pose.jobT * Math.PI * (kit === KIT.wrench ? 1 : 2));
      const mark = suit.work.marks.control;
      const phase = (pose.jobT * (kit === KIT.wrench ? 2 : 4)) % 1;
      if (phase <= 0.8) assert.ok(Math.abs(mark.distanceTo(suit.work.marks.wheel.centre) - 0.246) < 1e-6);
      if (i < 24) continue;
      if (kit === KIT.wrench) {
        point.copy(suit.wrench.geometry.userData.tip);
        suit.wrench.localToWorld(point);
      } else {
        const arm = suit.arms[1];
        arm.hand.getWorldQuaternion(rotation).multiply(arm.grip.clone().invert());
        point.set(-0.055, 0, -0.092).applyQuaternion(rotation).add(arm.hand.getWorldPosition(new Vector3()));
      }
      assert.ok(mark.distanceTo(point) < 0.001, `kit ${kit} frame ${i} distance ${mark.distanceTo(point)}`);
    }
  }
  suit.dispose();
});

test('an arm takes hold of the very triangles a ray through the whole suit would find', () => {
  const suit = new MinerBody(1), cast = new Raycaster(), out = new Vector3();
  suit.update(TICK, 0, { ...miner, x: 3, z: -2, yaw: 0.7 }, { position: new Vector3(3, 0, -2) });
  suit.root.updateWorldMatrix(true, true);
  for (const hold of holds) for (const bearing of [0, 1.1, 2.9, 4.4]) {
    const part = hold.part(suit), band = new Wrap(), points = part.geometry.attributes.position;
    assert.equal(part.geometry.index, null, 'a suit part is loose triangles');
    band.imprint(part, new Vector3(Math.sin(bearing), 0, Math.cos(bearing)).applyMatrix4(part.matrixWorld), hold);
    for (const mark of band.marks) {
      assert.ok(mark.hit);
      // Back out along the level ray that made this mark, and look in again at the whole part.
      out.set(mark.local.x, 0, mark.local.z).normalize();
      cast.ray.origin.set(0, mark.local.y, 0).addScaledVector(out, 0.55).applyMatrix4(part.matrixWorld);
      cast.ray.direction.copy(out).negate().transformDirection(part.matrixWorld);
      const [first] = cast.intersectObject(part, false);
      assert.ok(first && part.worldToLocal(first.point).distanceTo(mark.local) < 1e-6, `${points.count / 3} triangles`);
    }
  }
  suit.dispose();
});
