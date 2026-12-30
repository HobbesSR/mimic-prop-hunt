import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Mesh, Ray, Raycaster, Triangle, Vector3 } from 'three';
import '../tools/load-models.mjs';
import { GRIP, HELD, JOB, KINDS, SIZE } from '../web/src/core.js';
import { MimicBody, MinerBody } from '../web/src/gfx/creatures.js';
import { RING } from '../web/src/gfx/anatomy.js';
import { anatomy, model, propGeometry } from '../web/src/gfx/models.js';
import { onPlate } from '../web/src/gfx/sockets.js';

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

test('bare legs share edges with the back, including after a broken copy', () => {
  const body = new MimicBody(props);
  const geometry = body.colony.mesh.geometry;
  const { start, rows, sides, count } = geometry.userData.feet;
  const { position, normal } = geometry.attributes;
  const site = i => Math.floor((i - start) / (rows * sides));
  const edge = new Vector3();
  const indices = geometry.index.array;
  function joins() {
    const contacts = Array(count).fill(0);
    const open = new Set();
    const last = geometry.userData.crestCount + (anatomy.mantle.rings - 1) * anatomy.mantle.sides * 6;
    for (let i = geometry.userData.crestCount; i < last; i += 3) {
      for (let side = 0; side < 3; side++) {
        const a = indices[i + side], b = indices[i + (side + 1) % 3];
        if ((a < start) === (b < start)) continue;
        const hip = Math.max(a, b);
        assert.ok((hip - start) % (rows * sides) < sides);
        assert.ok(edge.fromBufferAttribute(normal, hip).length() > 0.99);
        assert.ok(edge.fromBufferAttribute(position, hip).length() > 0);
        if (open.delete(b + '/' + a)) contacts[site(hip)]++;
        else open.add(a + '/' + b);
      }
    }
    assert.equal(open.size, 0);
    return contacts;
  }
  for (const strain of [0, 1, 2]) {
    const bare = { ...pose, native: true, strain, vz: 3.6 };
    body.update(1 / 60, 0, bare, view);
    assert.deepEqual(joins(), Array(count).fill(20 + sides));
    const morph = { kind: 3, tint: 0, used: false };
    body.update(1 / 60, 1, { ...bare, morph, jobT: 0.63 }, view);
    assert.deepEqual(joins(), Array(count).fill(0));
    for (let i = 1; i <= 20; i++) body.update(1 / 60, 1 + i / 60, bare, view);
    assert.deepEqual(joins(), Array(count).fill(20 + sides));
  }
  body.dispose();
});

test('a shed unwinds the same skin, including on a late join and an interrupted change', () => {
  const body = new MimicBody(props);
  const dt = 1 / 60;
  const cart = { ...pose, kind: 4, tint: 2 };
  const bare = { ...pose, native: true };
  body.update(dt, 0, { ...cart, job: JOB.shed, jobT: 0.75 }, view);
  const halfwayOut = body.molt.form;
  assert.ok(body.molt.crest > 0);
  assert.equal(body.molt.nextShell.group.visible, true);
  for (let i = 1; i <= 20; i++) body.update(dt, i * dt, { ...cart, repelled: true }, view);
  assert.equal(body.molt.crest, 0);
  assert.equal(body.molt.baseShell.group.visible, true);
  body.update(dt, 1, { ...bare, morph: cart, jobT: 0.25 }, view);
  assert.deepEqual(body.molt.form, halfwayOut);
  body.update(dt, 2, { ...cart, job: JOB.shed, jobT: 0.99 }, view);
  body.update(dt, 2 + dt, bare, view);
  assert.equal(body.molt.crest, 1);
  assert.equal(body.molt.nextShell, null);
  assert.equal(body.molt.baseShell, null);
  body.dispose();
});

test('the moving back reaches each holdfast on the shell', () => {
  const body = new MimicBody(props);
  const { mantle, crests } = anatomy;
  const start = crests[0].rest.length / 3;
  const skin = Array.from({ length: mantle.rings * mantle.sides }, () => new Vector3());
  const ray = new Ray(), hit = new Vector3(), point = new Vector3();
  function covered(target) {
    // Cast outwards. A holdfast can be well inside a fold.
    ray.direction.copy(target).normalize();
    const { indices } = mantle;
    for (let i = 0; i < indices.length; i += 3) {
      const a = skin[indices[i]], b = skin[indices[i + 1]], c = skin[indices[i + 2]];
      if (ray.intersectTriangle(a, b, c, false, hit) && hit.length() + 0.02 >= target.length()) return true;
    }
    return false;
  }
  for (const [kind, { name }] of KINDS.entries()) {
    body.update(1 / 60, 0.45, { ...pose, kind, vx: 2.4 }, view);
    skin.forEach((p, i) => p.fromBufferAttribute(body.colony.vertices, start + i));
    const { joints, form } = body.molt;
    assert.equal(joints.length, body.molt.baseShell.parts.length, name);
    for (const part of joints) {
      assert.ok(part.pads.length, `${name} plate needs a holdfast`);
      for (const pad of part.pads) {
        assert.ok(!part.rest.hinge?.getX(part.index.getX(pad.i)), name);
        onPlate(point, pad, part, form.seam);
        assert.ok(covered(point), `${name} plate ${pad.plate} triangle ${pad.i / 3}`);
      }
    }
  }
  body.dispose();
});

test('each foot pulls on the cable drum as the hunter runs', () => {
  const body = new MimicBody(props);
  const runner = { ...pose, kind: KINDS.findIndex(k => k.name === 'cable drum'), vz: 3.4 };
  const travel = new Map();
  for (let step = 0; step < 75; step++) {
    runner.z += runner.vz / 60;
    body.update(1 / 60, step / 60, runner, view);
    const { parts, limbs } = body.molt.baseShell;
    for (const limb of limbs) {
      if (!limb) continue;
      const part = parts[limb.joint.plate];
      // Remove the rocking of the whole plate. The metal beneath each
      // hip must flex even in the local frame of its panel.
      const hip = onPlate(new Vector3(), limb.joint, part, 0)
        .sub(part.joint.position).applyQuaternion(part.joint.quaternion.clone().invert());
      if (step === 0) travel.set(limb.site, { rest: hip, span: 0 });
      const data = travel.get(limb.site);
      data.span = Math.max(data.span, hip.distanceTo(data.rest));
    }
  }
  const sites = props[runner.kind].userData.limbs.map(limb => limb.site);
  assert.deepEqual(new Set(travel.keys()), new Set(sites), 'every socket has a moving leg');
  for (const [site, { span }] of travel) {
    assert.ok(span > 0.01 && span < 0.09, `hip ${site} moved ${span} m`);
  }
  body.root.updateMatrixWorld();
  body.colony.mesh.material.onBeforeRender();
  const dye = body.molt.film.dye.image.data;
  assert.ok(dye.some((value, i) => i % 4 === 3 && value > 128), 'the shoulder picks up colour');
  body.dispose();
});

test('on foot a lid moves both ways and only opens fully when the plates meet', () => {
  const body = new MimicBody(props);
  const moving = { ...pose, kind: 0, vx: 1 };
  const open = { ...moving, used: true };
  const sample = (step, frame) => {
    body.update(step, 0, frame, view);
    return body.molt.baseShell.skin.uniforms.uOpen.value;
  };
  assert.equal(sample(0, moving), 0);
  const lifting = sample(1 / 60, open);
  const ajar = sample(0.2, open);
  assert.ok(0 < lifting && lifting < ajar && ajar < 1);
  assert.ok(sample(1 / 60, moving) < ajar);
  assert.equal(sample(0.2, moving), 0);
  assert.equal(sample(0, open), ajar);
  assert.equal(sample(1 / 60, { ...open, set: 1 }), 1);
  assert.equal(sample(1 / 60, { ...moving, set: 1 }), 0);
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
    assert.equal(closing.colony.mesh.material.uniforms.uTransfer.value, 0, name);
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

test('a pivot and a rear strike keep a supporting pad on the same patch of ground', () => {
  const hunter = new MimicBody(props);
  for (const kind of [4, 11]) {
    const shell = { ...pose, kind };
    const feet = [];
    let steps = 0;
    for (let tick = 0; tick < 90; tick++) {
      shell.body = Math.min(tick, 21, Math.max(0, 52 - tick)) * 0.15;
      const prey = tick >= 55 ? { x: 0.04, z: -1.7, held: HELD.snared } : null;
      shell.grip = prey ? GRIP.snare : GRIP.open;
      hunter.update(frame, tick * frame, shell, { ...view, prey });
      const muscle = hunter.colony.mesh;
      muscle.updateWorldMatrix(true, false);
      let grounded = 0;
      for (const leg of hunter.steps.limbs) {
        if (!leg.active) continue;
        const toe = leg.toe.clone().applyMatrix4(muscle.matrixWorld);
        const heel = leg.heel.clone().applyMatrix4(muscle.matrixWorld);
        const previous = feet[leg.site];
        const down = toe.y <= 0.025;
        if (down) grounded++;
        if (previous) {
          assert.ok(previous.toe.distanceTo(toe) < 0.45);
          if (down && previous.down) {
            assert.ok(previous.toe.distanceTo(toe) < 0.025);
            assert.ok(previous.heel.distanceTo(heel) < 0.035);
          } else if (down) steps++;
        }
        feet[leg.site] = { toe, heel, down };
      }
      assert.ok(grounded > 0);
    }
    assert.ok(steps > 0);
    hunter.show(false);
    hunter.show(true);
  }
  hunter.dispose();
});

test('a stowaway unfolds onto the moving deck', () => {
  const hunter = new MimicBody(props);
  const deck = new Mesh(model('lift.platform'));
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  const rider = { ...pose, slot: 4, kind: 3, mimic: true };
  for (let tick = 0; tick < 90; tick++) {
    rider.y = 8 + tick * 0.14;
    rider.set = Math.max(0, 1 - tick / 60);
    hunter.update(frame, tick * frame, rider, view);
    if (rider.set > 0) continue;
    hunter.colony.mesh.updateWorldMatrix(true, false);
    deck.position.y = rider.y;
    deck.updateMatrixWorld();
    const planted = hunter.steps.limbs.filter(leg => leg.active && leg.progress === 1);
    assert.ok(planted.length);
    for (const leg of planted) {
      const toe = leg.toe.clone().applyMatrix4(hunter.colony.mesh.matrixWorld);
      down.ray.origin.set(toe.x, rider.y + 0.5, toe.z);
      const [floor] = down.intersectObject(deck);
      assert.ok(floor && Math.abs(toe.y - floor.point.y) < 0.003, 'the pad rests on the deck');
    }
  }
  hunter.dispose();
  deck.material.dispose();
});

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
      const point = hunter.colony.rim(RING.palm, j === 0 ? 32 : 67, new Vector3());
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
      const edge = hunter.colony.rim(RING.seal, j, new Vector3());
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
  assert.equal(hunter.grasp.meal, null, 'release never swallows the suit');
  hunter.show(false);
  assert.equal(uSeal.value, 0);
  hunter.dispose();
  miner.dispose();
});

test('spray stays on the same fold as the lip comes off the visor', () => {
  const hunter = new MimicBody(props), miner = new MinerBody(1);
  const shell = { ...pose, slot: 4, grip: GRIP.grapple, gripT: 0.81 };
  const target = { ...minerPose, held: HELD.grappled, z: 0.94 };
  for (let i = 0; i < 40; i++) updateCatch(hunter, miner, shell, target, i * frame);

  const { colony } = hunter;
  const mark = colony.mesh.material.uniforms.uImpact.value;
  const point = new Vector3();
  const sprayer = { x: -0.65, z: 2.1 };
  shell.grip = GRIP.open;
  shell.repelled = true;
  let index;
  for (let i = 0; i < 55; i++) {
    shell.body += 0.016;
    shell.z -= 0.035;
    hunter.update(frame, (40 + i) * frame, shell, i ? view : { ...view, sprayer });
    hunter.grasp.update(frame, shell, 0, null);
    assert.equal(!!colony.splash(), i === 0);
    if (i === 0) index = colony.strike.index;
    if (i < 36) {
      colony.mesh.localToWorld(point.fromBufferAttribute(colony.vertices, index));
      assert.ok(point.distanceTo(mark) < 0.001, 'finish the grip solve before wetting the skin');
    }
  }
  assert.ok(mark.w < 0);
  hunter.dispose();
  miner.dispose();
});

test('the last grip takes the actual suit with it and retires after a late spray', () => {
  const hunter = new MimicBody(props), miner = new MinerBody(1);
  const shell = { ...pose, slot: 4, grip: GRIP.grapple, gripT: 0.999 };
  const target = { ...minerPose, held: HELD.grappled, z: 0.933, vx: 0, vz: 0 };
  for (let i = 0; i < 44; i++) {
    hunter.update(frame, i * frame, shell, { ...view, prey: target });
    miner.update(frame, i * frame, target, { threat: shell, sleeves: true });
    hunter.grasp.update(frame, shell, 0, miner);
  }

  const step = (dt, time) => {
    hunter.update(dt, time, shell, view);
    hunter.grasp.update(dt, shell, 0, null);
  };
  shell.grip = GRIP.digest;
  shell.gripT = 0;
  step(0, 43 * frame);
  const { mesh } = hunter.grasp.meal;
  const { position } = mesh.geometry.attributes;
  // Even a hidden first-person suit must be whole at the camera cut.
  // Check the paint splits and the winding of the mirrored glove too.
  const check = new Vector3(), point = new Vector3();
  const parts = [miner.torso, miner.pelvis, miner.head, ...miner.arms.flatMap(a => [a.upper, a.lower, a.hand]),
    ...miner.legs.flatMap(a => [a.thigh, a.shin, a.boot])];
  let first = 0;
  for (const part of parts) {
    const source = part.geometry.attributes;
    const flipped = part.matrixWorld.determinant() < 0;
    for (let i = 0; i < source.position.count; i += 73) {
      const corner = flipped ? i - i % 3 + 2 - i % 3 : i;
      const vertex = mesh.geometry.index.getX(first + corner);
      point.fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld);
      check.fromBufferAttribute(source.position, i).applyMatrix4(part.matrixWorld);
      assert.ok(point.distanceTo(check) < 0.001, 'the point stays put across the cut');
      assert.equal(mesh.geometry.attributes.color.getX(vertex), source.color.getX(i));
    }
    first += source.position.count;
  }
  assert.equal(first, mesh.geometry.index.count);
  miner.dispose();
  for (let i = 0; i < 59; i++) {
    if (i === 20) Object.assign(shell, { grip: GRIP.open, repelled: true, reeling: true });
    step(frame, (i + 44) * frame);
    assert.ok(mesh.visible && mesh.parent);
    for (let j = 0; j < position.count; j += 7) {
      point.fromBufferAttribute(position, j).applyMatrix4(mesh.matrixWorld);
      assert.ok(point.y >= -0.002, 'the boots lift off the floor');
      if (i === 58) assert.ok(position.getZ(j) < 0, 'the last boot has passed the rim');
    }
  }
  for (let i = 59; i < 100; i++) step(frame, (i + 44) * frame);
  assert.equal(mesh.parent, null);
  assert.equal(hunter.grasp.meal, null);

  // Seeing a hunter already digesting gives the viewer no victim.
  shell.grip = GRIP.digest;
  step(frame, 144 * frame);
  assert.equal(hunter.grasp.meal, null);
  hunter.dispose();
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

test('a cart yields to a locker without sliding in place or denting the finished copy', () => {
  const hunter = new MimicBody(props);
  const cart = { ...pose, kind: 4, body: -1.2 };
  const locker = { kind: 2, x: 0.06, z: -0.83, yaw: 0 };
  const scene = { ...view, scenery: { props: [locker] }, snap: { used: [0], disguised: [] } };
  props[locker.kind].computeBoundingBox();
  const solid = props[locker.kind].boundingBox.clone().translate(new Vector3(locker.x, 0, locker.z));
  const point = new Vector3();
  function outside(mesh) {
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      point.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
      assert.ok(!solid.containsPoint(point), 'tissue entered the locker');
    }
  }

  for (let i = 0; i < 80; i++) {
    hunter.update(frame, i * frame, cart, scene);
    if (i > 20) for (const leg of hunter.steps.limbs) {
      if (leg.active) assert.equal(leg.progress, 1, 'step repeated at rest');
    }
  }
  hunter.root.updateMatrixWorld(true);
  outside(hunter.colony.mesh);
  const end = new Vector3(), lip = new Vector3();
  for (const { mesh, web } of hunter.molt.joints) {
    outside(mesh);
    if (!web.mesh.visible) continue;
    outside(web.mesh);
    const plate = mesh.geometry.attributes.position;
    const { position, pattern } = web.mesh.geometry.attributes;
    for (const [i, { first, last, t }] of web.points.entries()) {
      point.fromBufferAttribute(plate, first).lerp(end.fromBufferAttribute(plate, last), t);
      point.applyMatrix4(mesh.matrixWorld);
      lip.fromBufferAttribute(position, i).applyMatrix4(web.mesh.matrixWorld);
      assert.ok(lip.distanceTo(point) < 1e-5, 'the first row left the compressed edge');
      assert.ok(Math.hypot(pattern.getX(i), pattern.getY(i)) > 0.99, 'missing pigment direction');
    }
  }

  hunter.update(frame, 2, { ...cart, set: 1 }, scene);
  for (const { mesh, rest } of hunter.molt.joints) {
    for (const key of ['position', 'normal']) assert.deepEqual(mesh.geometry.attributes[key].array, rest[key].array);
  }
  hunter.dispose();
});

test('a loaded cart props up the catch, even when a second hunter is wearing it', () => {
  // The blocked haul at index 52006. The victim and all four sleeves
  // used to pass through the ore as soon as the knees buckled.
  const shell = { ...pose, name: 1, slot: 5, x: 35.70, z: 64.06, body: -1.95, yaw: -1.62,
    grip: GRIP.grapple, gripT: 0.21, used: true, tint: 2 };
  const target = { ...minerPose, name: 0, x: 37.54, z: 64.22, vx: 0, vz: 0, yaw: -11.08,
    pitch: -0.42, held: HELD.grappled };
  const cart = { kind: 4, x: 36.72, z: 63.93, yaw: -1.66, used: false };
  const toCart = new Matrix4().makeRotationY(cart.yaw).setPosition(cart.x, 0, cart.z).invert();
  const sdf = new Float32Array(SIZE.gx * SIZE.gz).fill(8);
  const model = props[cart.kind];
  model.computeBoundingBox();
  let ordinary;
  for (const disguised of [false, true]) {
    const hunter = new MimicBody(props), miner = new MinerBody(0);
    const scenery = { props: disguised ? [] : [cart], sdf };
    const snap = { used: [0], disguised: disguised ? [cart] : [] };
    for (let i = 0; i < 45; i++) {
      hunter.update(frame, i * frame, shell, { prey: target, watch: target, cutaway: 0, scenery, snap });
      miner.update(frame, i * frame, target, { threat: shell });
      hunter.grasp.update(frame, shell, hunter.fold, miner);
    }
    assert.ok(miner.hips.position.y > 0.8);
    const { position } = hunter.grasp.skin.mesh.geometry.attributes;
    const point = new Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(toCart);
      assert.ok(!model.boundingBox.containsPoint(point), 'sleeve clears the load');
    }
    for (const [i, arm] of hunter.grasp.arms.entries()) {
      const part = arm.site.part(miner);
      assert.ok(distanceToSurface(part, skinCentroid(hunter.grasp, i, part)) < 0.001);
    }
    if (disguised) assert.deepEqual(position.array, ordinary);
    else ordinary = position.array.slice();
    hunter.dispose();
    miner.dispose();
  }
});

test('the miner leans past the second cradle and keeps the thumb outside the visor opening', () => {
  // Late in the catch at index 54100. The base used to deflect the
  // right elbow even though the cage above it is much narrower.
  const hunter = new MimicBody(props), miner = new MinerBody(0);
  const shell = { ...pose, slot: 5, name: 1, kind: 11, x: 27.87178, z: 54.02921,
    body: -2.40037, grip: GRIP.grapple };
  const target = { ...minerPose, name: 0, x: 26.94034, z: 54.0162, yaw: -1.544,
    vx: 0, vz: 0, held: HELD.grappled };
  const scenery = { props: [{ kind: 11, x: 27.228, z: 54.69, yaw: shell.body }] };
  const snap = { used: [0], disguised: [] };
  for (let i = -60; i <= 0; i++) {
    const time = 131.445 + i * frame;
    shell.gripT = 0.969 + i * frame / 6.2;
    hunter.update(frame, time, shell, { prey: target, watch: target, cutaway: 0, scenery, snap });
    miner.update(frame, time, target, { threat: shell, sleeves: true });
    hunter.grasp.update(frame, shell, hunter.fold, miner);
  }
  assert.ok(miner.sway.z < 0, 'lean away from the cage');
  const hand = miner.arms[1].hand;
  const toHead = miner.head.matrixWorld.clone().invert().multiply(hand.matrixWorld);
  const point = new Vector3(), vertices = hand.geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    point.fromBufferAttribute(vertices, i).applyMatrix4(toHead);
    assert.ok(Math.hypot(point.x, point.y - 0.132) > 0.1, 'leave room for the turning lip');
  }
  target.held = HELD.no;
  for (let i = 1; i <= 24; i++) miner.update(frame, 131.445 + i * frame, target, {});
  assert.ok(miner.sway.length() < 0.002, 're-centre after release');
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
