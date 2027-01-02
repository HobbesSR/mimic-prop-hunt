import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Mesh, PerspectiveCamera, Quaternion, Raycaster, Vector3 } from 'three';
import '../tools/load-models.mjs';
import { BLOWS, GAS, HELD, JOB, KINDS, KIT, QUARTERS, STATION, TICK, TOOL } from '../web/src/core.js';
import { MinerBody } from '../web/src/gfx/creatures.js';
import { CRADLE, Transfers } from '../web/src/gfx/cell.js';
import { atHandle } from '../web/src/gfx/crew.js';
import { BootShadows } from '../web/src/gfx/fx.js';
import { CrewSpacing } from '../web/src/gfx/crew-spacing.js';
import { holds } from '../web/src/gfx/grasp.js';
import { MinerKit } from '../web/src/gfx/kit.js';
import { fixedShare } from '../web/src/gfx/limb.js';
import { model, propGeometry } from '../web/src/gfx/models.js';
import { Wrap } from '../web/src/gfx/wrap.js';
import { kitGeometry, toolGeometry } from '../web/src/gfx/workshop.js';

const miner = {
  slot: 1, name: 1, alive: true, x: 0, z: 0, vx: 0, vz: 0, pitch: 0, yaw: 0,
  held: 0, job: JOB.none, jobT: 0, tool: TOOL.hands, cells: 0,
};

test('crew spacing follows the same moving lid for ordinary and disguised props', () => {
  const locker = { x: 0, z: 0, yaw: 0, kind: KINDS.findIndex(({ name }) => name === 'locker'), handle: 42, used: true };
  function positions(disguised, opening) {
    const crew = new CrewSpacing(propGeometry());
    const a = { ...miner, x: 0.15, z: 0.9, yaw: Math.PI / 2 }, b = { ...a, slot: 2 };
    const view = { actors: new Map([[1, a], [2, b]]), snap: { disguised: disguised ? [locker] : [] } };
    const scenery = { props: disguised ? [] : [locker] };
    const shells = new Map([[locker.handle, opening]]);
    for (let i = 0; i < 30; i++) crew.place(TICK, view, scenery, [opening], shells);
    return [crew.position(1), crew.position(2)];
  }
  const partial = positions(false, 0.5), open = positions(false, 1);
  assert.ok(partial.some((position, i) => position.distanceTo(open[i]) > 0.05), 'the moving door affects spacing');
  const disguised = positions(true, 0.5);
  for (let i = 0; i < partial.length; i++) assert.ok(partial[i].distanceTo(disguised[i]) < 1e-6);
});

test('a helper leaning into another rescuer’s view clears the lens', () => {
  const suit = new MinerBody(2);
  const caught = { ...miner, slot: 3, x: -0.47, z: 0.24, held: HELD.grappled };
  const helper = { ...miner, slot: 2, x: -0.27, z: -0.66, yaw: 2.91, pitch: -0.71, partner: 3, job: JOB.pull, jobT: 0.4 };
  // The boots have room behind the viewer, the helmet leans across the lens.
  const position = { x: -0.6, z: -0.48 };
  const context = { position, scenery: { props: [] }, snap: { actors: [helper, caught] } };
  const pullEye = new Vector3(0, 1.62, 0);
  for (let j = 0; j < 60; j++) suit.update(TICK, j * TICK, helper, { ...context, pullEye });
  const centre = suit.head.localToWorld(suit.head.geometry.boundingSphere.center.clone());
  assert.ok(Math.hypot(position.x, position.z) > 0.7);
  assert.ok(centre.distanceTo(pullEye) < 0.55);
  const fade = suit.head.material.uniforms.uCutaway.value;
  assert.ok(fade >= 0.25 && fade < 1, 'open the middle of the helmet and keep the edges');
  assert.equal(suit.material.uniforms.uCutaway.value, fade);
  suit.update(TICK, 1, helper, context);
  assert.equal(suit.head.material.uniforms.uCutaway.value, 0, 'a free camera sees the whole suit');
  suit.dispose();
});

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
  pose.cells = 1;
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

test('a free glove takes a different way back past the belt and turns at the cuff', () => {
  for (const speed of [3.1, 4.75]) {
    const suit = new MinerBody(1), { hand } = suit.arms[1];
    const crossings = [], first = new Quaternion();
    let last, turn = 0;
    for (let i = 0; i < 180; i++) {
      const pose = { ...miner, z: -i * speed * TICK, vz: -speed, sprint: speed > 4 };
      suit.update(TICK, i * TICK, pose, { seen: false });
      if (i < 60) continue;
      // Compare passages through the same plane just ahead of the hips. A straight
      // pendulum can travel a long way sideways and still retrace its path exactly.
      const now = suit.hips.worldToLocal(hand.localToWorld(new Vector3(0, 0.12, 0)));
      now.z += 0.2;
      if (!last) first.copy(hand.quaternion);
      else if (last.z * now.z < 0) crossings.push(last.x + (now.x - last.x) * last.z / (last.z - now.z));
      turn = Math.max(turn, first.angleTo(hand.quaternion));
      last = now;
    }
    assert.ok(crossings.length >= 4 && Math.max(...crossings) - Math.min(...crossings) > 0.05, `flat swing at ${speed} m/s`);
    assert.ok(turn > 0.1, `fixed wrist at ${speed} m/s`);
    suit.dispose();
  }
});

test('a tool on the back and a cell out front tip the ribs in opposite directions', () => {
  const stand = (load) => {
    const suit = new MinerBody(1);
    for (let i = 0; i < 120; i++) suit.update(TICK, i * TICK, { ...miner, ...load }, { seen: false });
    suit.dispose();
    return suit.chest.rotation.x;
  };
  const empty = stand({});
  assert.ok(stand({ kit: KIT.harness }) < empty && empty < 0);
  assert.ok(stand({ cells: 1 }) > empty);
});

test('each tool carried at rest sits in the glove by its own grip', () => {
  const palm = new Vector3(), grip = new Vector3(), rotation = new Quaternion();
  for (const [kit, tool, broken = false] of [
    [KIT.none, TOOL.pick], [KIT.none, TOOL.spray],
    [KIT.wrench, TOOL.pick], [KIT.crimper, TOOL.pick],
    [KIT.wrench, TOOL.hands], [KIT.crimper, TOOL.hands], [KIT.drill, TOOL.hands],
    [KIT.drill, TOOL.hands, true], [KIT.drill, TOOL.pick, true], [KIT.crimper, TOOL.hands, true],
  ]) {
    const suit = new MinerBody(1);
    for (let i = 0; i < 90; i++) suit.update(TICK, i * TICK, { ...miner, kit, tool, broken }, { seen: false });
    suit.root.updateMatrixWorld(true);
    const item = tool === TOOL.spray ? suit.spray : suit.pick;
    assert.ok(item.visible && !suit.stowed.visible);
    if (kit) assert.equal(item.geometry, toolGeometry({ kit, broken }));
    // The shaft runs through the closed hand, a little in front of the wrist and across it.
    const arm = suit.arms[1];
    arm.hand.getWorldQuaternion(rotation).multiply(arm.grip.clone().invert());
    palm.set(-0.055, 0, -0.092).applyQuaternion(rotation).add(arm.hand.getWorldPosition(new Vector3()));
    item.localToWorld(grip.copy(item.geometry.userData.handle));
    assert.ok(grip.distanceTo(palm) < 1e-3, `kit ${kit}, tool ${tool}, broken ${broken} misses the palm by ${grip.distanceTo(palm)} m`);
    suit.dispose();
  }
});

test('the waist follows the belt even on a pure shift, while the capture band stays rigid', () => {
  const suit = new MinerBody(1), torso = suit.torso;
  const { attributes: { position }, userData: { flex: { first, share } } } = torso.geometry;
  const belt = share.indexOf(fixedShare(1));
  assert.ok(belt >= 0);
  const at = first + belt, rest = new Vector3().fromBufferAttribute(position, at);
  const { height, pitch } = holds.find(h => h.part(suit) === torso);
  const bottom = Math.min(height, height + pitch), top = Math.max(height, height + pitch);
  for (let i = 0; i < position.count; i += 3) {
    if (Math.max(position.getY(i), position.getY(i + 1), position.getY(i + 2)) < bottom) continue;
    if (Math.min(position.getY(i), position.getY(i + 1), position.getY(i + 2)) > top) continue;
    assert.ok(!share[i - first] && !share[i + 1 - first] && !share[i + 2 - first], 'a fold crosses the grip');
  }
  const version = position.version;
  suit.update(TICK, 0, { ...miner, crouch: true }, { seen: false });
  assert.equal(position.version, version);
  for (const shift of [0, 0.017]) {
    suit.chest.position.z += shift;
    suit.skin();
    const actual = torso.localToWorld(new Vector3().fromBufferAttribute(position, at));
    assert.ok(actual.distanceTo(suit.pelvis.localToWorld(rest.clone())) < 1e-5);
  }
  suit.skin();
  assert.equal(position.version, version + 2);
  suit.dispose();
});

test('a sprint can stop on either foot without a sudden drop at the hips', () => {
  const suit = new MinerBody(1);
  for (let stop = 120; stop < 156; stop += 3) {
    suit.resetMotion();
    for (let i = 0; i < stop + 45; i++) {
      const before = suit.hips.position.y;
      const pose = { ...miner, z: -Math.min(i, stop) * 4.75 * TICK, vz: i < stop ? -4.75 : 0, sprint: i < stop };
      suit.update(TICK, i * TICK, pose, { seen: false });
      if (i >= stop) assert.ok(Math.abs(suit.hips.position.y - before) < 0.03, `stop at ${stop}, frame ${i}`);
    }
  }
  suit.dispose();
});

test('a miner backs away from a stand without standing the front boot on its heel', () => {
  // The flick this looks for was worst on a fast screen.
  for (const dt of [TICK, 1 / 144]) for (let phase = 0; phase < 6; phase++) {
    const suit = new MinerBody(1), start = 1 + phase * 0.11;
    let z = 0, vz = 0;
    for (let t = 0; t < start + 0.8; t += dt) {
      if (t >= start) vz += (3.1 - vz) * Math.min(1, 13 * dt);
      z += vz * dt;
      const before = suit.hips.position.y;
      suit.update(dt, t, { ...miner, z, vz }, { seen: false });
      if (t < start) continue;
      const tip = Math.max(...suit.legs.map((leg) => leg.pitch)), fall = (before - suit.hips.position.y) / dt;
      assert.ok(tip < 0.38, `a toe comes up ${tip} radians, ${t - start} s after setting off`);
      assert.ok(fall < 1, `the hips drop at ${fall} m/s, ${t - start} s after setting off`);
    }
    suit.dispose();
  }
});

test('boots plant in the mine and roll off over a toe that stays on the floor', () => {
  const suit = new MinerBody(1);
  const ball = new Vector3(), heel = new Vector3(), tread = new Vector3();
  const under = suit.legs.map(({ boot }) => {
    const { position } = boot.geometry.attributes, points = [];
    for (let i = 0; i < position.count; i++) if (position.getY(i) < -0.09) points.push(i);
    return points;
  });
  for (const [speed, crouch = false] of [[1], [1.55], [1.55, true], [3.1], [4.75]]) {
    const last = [null, null];
    let planted = 0, rolling = 0;
    for (let i = 0; i < 180; i++) {
      const pose = { ...miner, z: -i * speed * TICK, vz: -speed, sprint: speed > 4, crouch };
      suit.update(TICK, i * TICK, pose, {});
      if (i < 60) continue;
      if (crouch) assert.ok(suit.steps.feet.some(foot => foot.progress === 1), 'a miner hops while creeping');
      for (const [j, { boot }] of suit.legs.entries()) {
        boot.updateWorldMatrix(true, false);
        ball.set(0, -0.125, -0.083).applyMatrix4(boot.matrixWorld);
        heel.set(0, -0.125, 0.09).applyMatrix4(boot.matrixWorld);
        // The rubber really bends, so measure the boot that is drawn.
        let low = Infinity;
        for (const k of under[j]) low = Math.min(low, tread.fromBufferAttribute(boot.geometry.attributes.position, k).applyMatrix4(boot.matrixWorld).y);
        assert.ok(low > -0.004, `a boot sinks ${low} at ${speed} m/s`);
        const down = ball.y < 0.001;
        if (down && last[j]) {
          const slid = last[j].distanceTo(ball);
          assert.ok(slid < 0.002, `a boot slides ${slid} at ${speed} m/s`);
          planted++;
          if (heel.y > 0.04) rolling++;
        }
        last[j] = down ? ball.clone() : null;
      }
    }
    assert.ok(planted > 20 && rolling > 5, `${planted} planted, ${rolling} rolling at ${speed} m/s`);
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
  for (let strike = 1; strike <= BLOWS; strike++) {
    let high = 0;
    for (let frame = 1; frame <= 60; frame++) {
      pose.jobT = (strike - 1 + Math.max(0, frame - 42) / 18) / BLOWS;
      const hit = frame === 60 ? { b: strike } : null;
      if (hit && strike === BLOWS) pose.job = JOB.none;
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

test('a root is drilled at its foot, by somebody leaning over it', () => {
  const suit = new MinerBody(1), standing = new MinerBody(1);
  const root = { kind: GAS.spore, stage: 2, x: 0, z: -1.1 }, edge = new Vector3(), head = new Vector3();
  const pose = { ...miner, job: JOB.uproot, tool: TOOL.pick, kit: KIT.drill, jobT: 0.5 };
  for (let i = 0; i < 90; i++) {
    suit.update(TICK, i * TICK, pose, { scenery: {}, snap: { clouds: [root], actors: [] } });
    standing.update(TICK, i * TICK, { ...pose, job: JOB.none }, { scenery: {} });
  }
  suit.pick.localToWorld(edge.copy(suit.pick.geometry.userData.tip));
  assert.ok(Math.hypot(edge.x - root.x, edge.z - root.z) < 0.05 && edge.y < 0.3);
  const top = (body) => body.head.getWorldPosition(head).y;
  assert.ok(top(suit) < top(standing) - 0.15);
  for (const body of [suit, standing]) body.dispose();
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

test('the two press leads stay on their own side and both gloves follow the crimper', () => {
  const bench = { x: 2, z: 1, yaw: Math.PI / 2, what: STATION.kitBench };
  const local = (x, z) => ({ ...miner, x: bench.x + z, z: bench.z - x, yaw: bench.yaw, kit: KIT.crimper, job: JOB.assemble });
  const operators = [{ ...local(0.38, 2.48), slot: 2, crouch: true }, local(-0.38, 1.24)];
  const context = { scenery: { stations: [bench] }, snap: { actors: operators }, wheels: new Map() };
  const suits = operators.map(pose => new MinerBody(pose.slot));
  for (let i = 0; i < 90; i++) {
    context.wheels.clear();
    for (const [index, pose] of operators.entries()) {
      const suit = suits[index];
      suit.update(TICK, i * TICK, { ...pose, jobT: i / 90 }, context);
      const tool = suit.wrench;
      const tip = tool.localToWorld(tool.geometry.userData.tip.clone());
      const dock = model('station.9').userData.dock.clone();
      if (index === 0) dock.x = -dock.x;
      dock.applyAxisAngle(new Vector3(0, 1, 0), bench.yaw).add(new Vector3(bench.x, 0, bench.z));
      assert.equal(suit.plug.visible, index === 0);
      if (suit.plug.visible) {
        assert.ok(suit.lead.localToWorld(new Vector3(0, 0, -1)).distanceTo(dock) < 0.001);
        assert.ok(suit.plug.getWorldPosition(new Vector3()).distanceTo(tip) < 0.001);
      } else assert.ok(dock.distanceTo(tip) < 0.001);
      if (i < 24) continue;
      for (const [j, arm] of suit.arms.entries()) {
        const wrist = tool.localToWorld(atHandle(new Vector3(), tool, j ? 1 : -1));
        assert.ok(wrist.distanceTo(arm.hand.getWorldPosition(new Vector3())) < 0.001);
      }
    }
  }
  suits[0].update(TICK, 1.5, miner, context);
  assert.equal(suits[0].plug.visible, false);
  for (const suit of suits) suit.dispose();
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
    // The supporting glove on the helper must actually reach the housing.
    const glove = second.arms[0].hand, vertices = glove.geometry.attributes.position;
    const brace = glove.worldToLocal(second.work.marks.support.clone());
    let gap = Infinity;
    for (let j = 0; j < vertices.count; j++) gap = Math.min(gap, pin.fromBufferAttribute(vertices, j).distanceTo(brace));
    assert.ok(gap < 0.03, `helper's glove is ${gap} m from its brace`);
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
      assert.equal(wheels.get(valve), -pose.jobT * Math.PI / 2 * (kit === KIT.wrench ? QUARTERS / 2 : QUARTERS));
      const mark = suit.work.marks.control;
      const phase = (pose.jobT * (kit === KIT.wrench ? QUARTERS / 2 : QUARTERS)) % 1;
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

test('a harness hangs each load on its own side of the pack, and lets go of the right one', () => {
  const suit = new MinerBody(1), pose = { ...miner, kit: KIT.harness, harnessed: true, cells: 1, ore: 0 };
  const walk = (frames) => { for (let i = 0; i < frames; i++) suit.update(TICK, i * TICK, pose, { scenery: { props: [] }, snap: { disguised: [] } }); };
  const shown = () => suit.hooks.slots.filter((s) => s.pivot.visible).map((s) => s.lumps);
  const place = (slot) => suit.torso.worldToLocal(slot.load.getWorldPosition(new Vector3()));
  walk(60);
  assert.deepEqual(shown(), [0]);
  assert.ok(!suit.core.visible, 'nothing in the arms');
  const [cell] = suit.hooks.slots.filter((s) => s.lumps === 0), side = cell.side;
  // An armful takes the other hook, and the cell keeps its own.
  Object.assign(pose, { ore: 4 });
  walk(60);
  assert.deepEqual(shown().sort(), [0, 4]);
  assert.equal(cell.side, side);
  const [left, right] = suit.hooks.slots.map(place);
  assert.ok(left.x < -0.15 && right.x > 0.15 && left.z > 0.25 && right.z > 0.25, 'one each side, and behind');
  // The cell goes into a socket from the hands, and the richium stays where it was.
  pose.job = JOB.seat;
  walk(2);
  assert.ok(suit.core.visible);
  assert.deepEqual(shown(), [4]);
  // What falls starts from where it hung.
  Object.assign(pose, { job: JOB.none, cells: 1 });
  walk(60);
  assert.equal(suit.release(true), suit.hooks.slots.find((s) => s.lumps === 4).load);
  assert.deepEqual(shown(), [0]);
  assert.equal(suit.release(true), null);
  // Torn, it holds nothing, and what they pick up is in their arms like anybody else's.
  Object.assign(pose, { harnessed: false, broken: true, ore: 0 });
  walk(60);
  assert.deepEqual(shown(), []);
  assert.ok(suit.core.visible);
  suit.dispose();
});
