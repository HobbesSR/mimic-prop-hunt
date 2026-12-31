import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import '../tools/load-models.mjs';
import { GRIP, KINDS, KIT_RACK, STATION, loadCore } from '../web/src/core.js';
import { disguise, picture, propPicture } from '../web/src/illustrations.js';
import { Chase } from '../web/src/gfx/chase.js';
import { wallDistance } from '../web/src/gfx/surfaces.js';
import { anatomy, model, propGeometry, stationGeometry } from '../web/src/gfx/models.js';
import { sculpt, shellParts } from '../web/src/gfx/shells.js';
import { SITES } from '../web/src/gfx/sockets.js';
import { plumb } from '../web/src/gfx/spray-line.js';
import { stringLights, ceilingBounds } from '../web/src/gfx/strings.js';

const props = propGeometry();

test('plates share a corner only when the paint, crease and hinge agree', () => {
  const prop = new BufferGeometry();
  prop.userData.split = { plane: [1, 0, 0, 0], below: { band: 1 }, above: { band: 1 } };
  const panel = [0.1, 0, 0, 0.1, 0.1, 0, 0.1, 0, 0.1];
  const repeat = (name, values) => prop.setAttribute(name, new Float32BufferAttribute(
    Array.from({ length: 4 }, () => values).flat(), 3));
  repeat('position', panel);
  repeat('normal', [1, 0, 0, 1, 0, 0, 1, 0, 0]);
  repeat('color', Array(9).fill(1));
  prop.setAttribute('hinge', new Float32BufferAttribute(Array(12 * 4).fill(0), 4));
  prop.attributes.normal.setX(3, -1);
  prop.attributes.color.setY(7, 0.5);
  for (let i = 9; i < 12; i++) prop.attributes.hinge.setX(i, 1);

  const [{ geometry }] = shellParts(prop);
  assert.equal(geometry.attributes.position.count, 8);
  const expanded = geometry.toNonIndexed();
  for (const [name, attribute] of Object.entries(prop.attributes)) {
    assert.deepEqual(expanded.attributes[name].array, attribute.array, name);
  }

  // A painted overlay can share two points without growing a second lip.
  prop.userData.trim = [0, 0, 1, 0];
  const [trimmed] = shellParts(prop);
  assert.equal(trimmed.geometry.userData.panelCount, 9);
  assert.equal(trimmed.geometry.index.count, 12);
  const paint = trimmed.geometry.toNonIndexed().attributes.color;
  assert.equal(paint.getY(10), 0.5);
});

test('a cut through a panel follows the same lattice as its fittings', () => {
  // The game axes run across U, up W and back along V. A point beyond
  // the cage takes the edge displacement, like a protruding bolt in Blender.
  const grid = [1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 0, 0, 0, 0, 0, 1];
  const offsets = Array(3 * 2 * 2 * 3).fill(0);
  offsets.splice(3 * (1 + 3 + 6), 3, 1, 2, -3);
  const position = new Float32BufferAttribute([0, 1, 0, -0.5, 0.5, 0.5, 0, 2, -1], 3);
  const delta = sculpt(position, { size: [3, 2, 2], grid, offsets });
  assert.deepEqual([...delta], [1, 2, -3, 0.125, 0.25, -0.375, 1, 2, -3]);
});

test('every copyable shape and the cell cradle have a distinct picture of their own model', async () => {
  const subjects = new Set();
  const pictures = new Map();
  for (const [kind, { name, opens }] of KINDS.entries()) {
    const key = propPicture(kind);
    assert.ok(key && !subjects.has(key), name);
    subjects.add(key);
    const shell = disguise(kind);
    assert.equal(!!shell, name !== 'cell cradle', name);
    if (shell) {
      assert.equal(!!shell.open, !!opens, name);
      assert.ok(picture(shell.folded).includes(`item-${key}.webp`), name);
      assert.ok(picture(shell.calling).includes(`item-${key}.webp`), name);
    }
    for (const image of [key, shell?.walking, shell?.open].filter(Boolean)) {
      assert.ok(picture(image).includes(`item-${image}.webp`), name);
      const data = await readFile(new URL(`../web/assets/item-${image}.webp`, import.meta.url));
      assert.equal(data.toString('ascii', 8, 12), 'WEBP', name);
      for (const [other, bytes] of pictures) assert.ok(!bytes.equals(data), `${image} repeats ${other}`);
      pictures.set(image, data);
    }
  }
});

test('each repair kit rests on its own pad and clears the shelf above', () => {
  const rack = new Mesh(stationGeometry({ what: STATION.kitBench }), new MeshBasicMaterial({ side: DoubleSide }));
  const kit = new Mesh(model('repair.kit'));
  for (let i = 0; i < KIT_RACK; i++) {
    const { position, rotation, scale } = rack.geometry.userData.mounts[`shelf.${i}`];
    kit.position.copy(position);
    kit.quaternion.copy(rotation);
    kit.scale.copy(scale);
    const box = new Box3().setFromObject(kit, true);
    const centre = box.getCenter(new Vector3());
    const surface = y => new Raycaster(centre, new Vector3(0, y, 0)).intersectObject(rack)[0].point.y;
    assert.ok(Math.abs(box.min.y - surface(-1)) < 0.001, `kit ${i} misses its pad`);
    assert.ok(box.max.y < surface(1), `kit ${i} pokes through the next shelf`);
  }
});

test('both destination plates face out and sit clear of the lintel on every doorway', () => {
  for (const half of [1.25, 1.5, 2]) {
    const frame = new Mesh(model(`portal.${half}`));
    for (const [side, facing] of [['front', 1], ['reverse', -1]]) {
      const { position, rotation, scale } = frame.geometry.userData.mounts[side];
      const out = new Vector3(0, 0, 1).applyQuaternion(rotation);
      assert.ok(out.z * facing > 0.999);
      assert.ok(Math.abs(scale.x / scale.y - 8) < 0.001, 'the artwork keeps its proportions');
      for (const x of [-0.5, 0, 0.5]) for (const y of [-0.5, 0.5]) {
        const point = new Vector3(x, y, 0).multiply(scale).applyQuaternion(rotation).add(position);
        const ray = new Raycaster(point.add(out), out.clone().negate());
        const hit = ray.intersectObject(frame)[0];
        assert.ok(hit && hit.distance > 1 && hit.distance < 1.015, `${half} ${side} misses the face of the lintel`);
      }
    }
  }
});

test('the last pipe reaches both fittings in the Shaft', async () => {
  const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
  const game = core.newGame(14, 4, 3);
  try {
    const fixtures = game.scenery().stations.filter(s => !s.sector && (s.what === STATION.valve || s.what === STATION.resupply));
    for (const st of fixtures) {
      st.mesh = new Mesh(stationGeometry(st));
      st.mesh.position.set(st.x, 0, st.z);
      st.mesh.rotation.y = st.yaw;
    }
    let pipe;
    plumb(fixtures, geometry => (pipe = new Mesh(geometry)));
    assert.ok(pipe, 'missing span');
    const { min, max } = new Box3().setFromBufferAttribute(pipe.geometry.attributes.position);
    for (const { what, mesh } of fixtures) {
      const port = mesh.localToWorld(mesh.geometry.userData.mounts.pipe.position.clone());
      const end = pipe.localToWorld(new Vector3(0, what === STATION.valve ? min.y : max.y, 0));
      assert.ok(port.distanceTo(end) < 0.001, 'gap at the pipe joint');
    }
  } finally {
    game.free();
  }
});

test('the living skins have usable sculpts in the exported libraries', () => {
  for (const [kind, { name }] of KINDS.entries()) {
    const prop = props[kind];
    const delta = sculpt(prop.attributes.position, prop.userData.wake);
    const arm = anatomy.arm.shapes[name];
    const mantle = anatomy.mantle.shapes[name];
    for (const shape of [delta, arm, mantle, anatomy.legs[kind].xyz]) {
      assert.ok(shape.every(Number.isFinite) && shape.some(x => x !== 0), name);
    }
  }
  for (const shape of [anatomy.plant, anatomy.curl, anatomy.mantle.shapes.Distend]) {
    assert.ok(shape.every(Number.isFinite) && shape.some(x => x !== 0));
  }
  for (const crest of anatomy.crests) {
    for (const [label, delta] of Object.entries(crest.shapes)) {
      assert.ok(delta.every(Number.isFinite) && delta.some(x => x !== 0), label);
    }
  }
});

test('loaded props fit their game extents and have usable rig data', () => {
  for (const [kind, { name, hx, hz, h, opens }] of KINDS.entries()) {
    const geometry = props[kind];
    const { position, hinge } = geometry.attributes;
    assert.ok(position.count > 0 && position.count % 3 === 0, name);
    for (const [attributeName, attribute] of Object.entries(geometry.attributes)) {
      assert.equal(attribute.count, position.count, `${name} ${attributeName}`);
      assert.ok(attribute.array.every(Number.isFinite), `${name} ${attributeName}`);
    }

    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    // Check both sides independently, allowing details and asymmetrical shapes.
    for (const [actual, expected, scale, side] of [
      [min.x, -hx, hx, 'left'], [max.x, hx, hx, 'right'],
      [min.z, -hz, hz, 'back'], [max.z, hz, hz, 'front'],
      [min.y, 0, h, 'floor'], [max.y, h, h, 'top'],
    ]) {
      assert.ok(Math.abs(actual - expected) <= scale * 0.15, `${name} ${side}: ${actual} versus ${expected}`);
    }

    assert.equal(Boolean(hinge), Boolean(opens), `${name} opens`);
    if (hinge) {
      const types = new Set();
      for (let i = 0; i < hinge.count; i += 3) {
        const type = hinge.getX(i);
        assert.ok(Number.isInteger(type) && type >= 0 && type <= 4, `${name} hinge type ${type}`);
        for (let j = 1; j < 3; j++) {
          for (let component = 0; component < 4; component++) {
            assert.equal(hinge.array[(i + j) * 4 + component], hinge.array[i * 4 + component], `${name} hinge triangle`);
          }
        }
        types.add(type);
      }
      assert.ok(types.has(0) && types.size > 1, `${name} needs fixed and articulated surfaces`);
    }

    const { limbs } = geometry.userData;
    assert.ok(limbs.length >= 3, `${name} limbs`);
    const sites = new Set();
    for (const limb of limbs) {
      assert.ok(Number.isInteger(limb.site) && limb.site >= 0 && limb.site < SITES, `${name} site`);
      assert.ok(!sites.has(limb.site), `${name} duplicate site ${limb.site}`);
      sites.add(limb.site);
      for (const [key, length] of [['joint', 3], ['tendon', 3], ['vein', 3], ['bend', 3], ['toe', 2]]) {
        assert.equal(limb[key].length, length, `${name} ${key}`);
        assert.ok(limb[key].every(Number.isFinite), `${name} ${key}`);
      }
      assert.ok(Number.isFinite(limb.girth) && limb.girth > 0, `${name} girth`);
      assert.ok(Math.hypot(limb.bend[0], limb.bend[2]) > 0.001, `${name} bend`);
      assert.ok(Math.hypot(...limb.joint.map((value, i) => value - limb.tendon[i])) > 0.001, `${name} tendon`);
    }
  }
});

test('the hunter sees both sides of a catch between a second locker and a wall fixture', async () => {
  const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
  const game = core.newGame(2, 4, 3);
  try {
    // Freeze the positions from a sprung locker. Two bad angles look
    // clear above the adjacent cabinet or just inside the wall panelling.
    const hunter = { slot: 4, x: 68.946, z: 50.996, grip: GRIP.grapple, set: 0 };
    const miner = { slot: 3, x: 69.453, z: 50.212 };
    const snap = { me: { prey: -1 }, disguised: [] };
    const scenery = game.scenery();
    const chase = new Chase(game, scenery), camera = new PerspectiveCamera(80, 16 / 9, 0.05, 120);
    const yaw = -0.762;
    const step = (aim, reduced = false) =>
      chase.follow(camera, 1 / 60, 0, snap, hunter, miner, 1.95, aim, -0.18, reduced);
    chase.reset(1.95);
    for (let i = 0; i < 60; i++) step(yaw);
    assert.ok(step(yaw) < 0.05, 'the hunter should be solid from the side');
    const material = new MeshBasicMaterial({ side: DoubleSide });
    const obstacles = [new Mesh(model('services'), material)];
    for (const p of scenery.props) {
      if (Math.hypot(p.x - hunter.x, p.z - hunter.z) > 5) continue;
      const mesh = new Mesh(props[p.kind], material);
      mesh.position.set(p.x, 0, p.z);
      mesh.rotation.y = p.yaw;
      mesh.updateMatrixWorld();
      obstacles.push(mesh);
    }
    for (const actor of [hunter, miner]) {
      const dir = new Vector3(actor.x, 0.94, actor.z).sub(camera.position);
      const length = dir.length();
      const ray = new Raycaster(camera.position, dir.normalize(), 0, length);
      assert.equal(ray.intersectObjects(obstacles).length, 0);
    }
    const turned = camera.rotation.y;
    step(yaw + 0.4);
    assert.ok(Math.abs(camera.rotation.y - turned - 0.4) < 0.001, 'mouse still turns freely');
    hunter.grip = GRIP.digest;
    const bearing = camera.rotation.y;
    for (let i = 0; i < 45; i++) step(yaw + 0.4);
    assert.ok(Math.abs(camera.rotation.y - bearing) < 0.001, 'hold the profile through the last pull');
    const witness = chase.witness(snap, hunter, miner, true);
    assert.deepEqual(witness(0), witness(2), 'reduced motion keeps the death shot still');
    hunter.grip = GRIP.grapple;
    chase.reset(1.95);
    step(yaw, true);
    assert.equal(camera.rotation.y, yaw, 'reduced motion keeps the original bearing');
    material.dispose();
  } finally {
    game.free();
  }
});

test('fitted plant and wall fixtures leave seeded passages clear', async () => {
  const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
  const main = model('lamp.main'), alarm = model('lamp.emergency'), strung = model('lamp.string');
  strung.computeBoundingBox();
  main.computeBoundingBox();
  alarm.computeBoundingBox();
  // Each bank in both plants, wherever the seed has put it.
  for (const seed of [1, 2, 3, 19, 20, 21]) {
    const game = core.newGame(seed, 4, 3);
    try {
      const { banks, fittings, lamps, sdf: grid } = game.scenery();
      for (const l of lamps) {
        const bracket = l.sector === 6 ? alarm : l.dx || l.dz ? strung : main;
        assert.ok(l.y + bracket.boundingBox.max.y >= l.ceiling, `lamp floats at ${l.x}, ${l.z} in mine ${seed}`);
      }
      const names = ['fan', 'voltage', 'berth', 'tray', 'trayend', 'duct', 'ductend', 'drain'];
      const placed = [['services', { x: 0, z: 0 }], [`press.${banks[0].which}`, banks[0]], [`tank.${banks[1].which}`, banks[1]], ['pipes.1', banks[0]], ['pipes.2', banks[1]],
        ...fittings.map((f) => [`fitting.${names[f.kind]}`, f])];
      assert.ok(fittings.length > 10, 'the seed hangs something on the walls');
      for (const [key, by] of placed) {
        const { position } = model(key).attributes, [c, s] = [Math.cos(by.yaw ?? 0), Math.sin(by.yaw ?? 0)];
        for (let i = 0; i < position.count; i++) {
          const y = position.getY(i);
          if (y < 0.18 || y > 2.1) continue; // Skip floor paint and overhead runs.
          const u = position.getX(i), v = position.getZ(i), x = by.x + u * c + v * s, z = by.z - u * s + v * c;
          const gap = wallDistance(grid, x, z);
          if (!(gap < 0.30)) assert.fail(`seed ${seed} ${key} at (${x}, ${z}) projects ${gap} m into the path`);
        }
      }
    } finally {
      game.free();
    }
  }
});

test('string hanger tips reach the rendered rock across their rims', async () => {
  const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
  const shape = model('lamp.string'), source = shape.attributes.position;
  let highest = -Infinity;
  for (let i = 0; i < source.count; i++) highest = Math.max(highest, source.getY(i));
  for (const seed of [...Array.from({ length: 24 }, (_, i) => i + 1), 37, 175]) {
    const mine = core.newGame(seed, 4, 3), scenery = mine.scenery(), rock = scenery.mesh;
    const lamps = scenery.lamps.filter((lamp) => lamp.dx || lamp.dz);
    const fitted = stringLights(lamps, shape, [1, 1, 1], ceilingBounds(rock)).attributes.position;
    const original = stringLights(lamps, shape, [1, 1, 1], () => -Infinity).attributes.position;
    const cells = new Map();
    for (let i = 0; i < rock.length; i += 30) {
      if (rock[i + 6] < 0.5) continue;
      const xs = [rock[i], rock[i + 10], rock[i + 20]], zs = [rock[i + 2], rock[i + 12], rock[i + 22]];
      for (let x = Math.floor(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) {
        for (let z = Math.floor(Math.min(...zs)); z <= Math.floor(Math.max(...zs)); z++) {
          const key = `${x},${z}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(i);
        }
      }
    }
    for (let i = 0; i < fitted.count; i++) {
      if (source.getY(i % source.count) !== highest) {
        assert.equal(fitted.getY(i), original.getY(i));
        continue;
      }
      const x = fitted.getX(i), z = fitted.getZ(i), tip = fitted.getY(i);
      let hit = false;
      for (const j of cells.get(`${Math.floor(x)},${Math.floor(z)}`) ?? []) {
        const ax = rock[j], az = rock[j + 2], bx = rock[j + 10], bz = rock[j + 12], cx = rock[j + 20], cz = rock[j + 22];
        const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(det) < 1e-12) continue;
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
        const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        const height = u * rock[j + 1] + v * rock[j + 11] + (1 - u - v) * rock[j + 21];
        assert.ok(tip >= height - 1e-5, `seed ${seed}, tip ${tip}, rock ${height}`);
        hit = true;
      }
      if (!hit) assert.ok(wallDistance(scenery.sdf, x, z) < 0, `seed ${seed}, no rock over ${x}, ${z}`);
    }
    mine.free();
  }
});
