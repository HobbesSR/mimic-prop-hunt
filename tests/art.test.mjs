import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Float32BufferAttribute } from 'three';
import '../tools/load-models.mjs';
import { KINDS, SIZE, loadCore } from '../web/src/core.js';
import { anatomy, model, propGeometry } from '../web/src/gfx/models.js';
import { sculpt } from '../web/src/gfx/shells.js';
import { SITES } from '../web/src/gfx/sockets.js';

const props = propGeometry();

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

test('the living skins have usable sculpts in the exported libraries', () => {
  for (const [kind, { name }] of KINDS.entries()) {
    const prop = props[kind];
    const delta = sculpt(prop.attributes.position, prop.userData.wake);
    const arm = anatomy.arm.shapes[name];
    for (const shape of [delta, arm, anatomy.legs[kind].xyz]) {
      assert.ok(shape.every(Number.isFinite) && shape.some(x => x !== 0), name);
    }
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
      for (const [key, length] of [['joint', 3], ['tendon', 3], ['bend', 3], ['toe', 2]]) {
        assert.equal(limb[key].length, length, `${name} ${key}`);
        assert.ok(limb[key].every(Number.isFinite), `${name} ${key}`);
      }
      assert.ok(Number.isFinite(limb.girth) && limb.girth > 0, `${name} girth`);
      assert.ok(Math.hypot(limb.bend[0], limb.bend[2]) > 0.001, `${name} bend`);
      assert.ok(Math.hypot(...limb.joint.map((value, i) => value - limb.tendon[i])) > 0.001, `${name} tendon`);
    }
  }
});

// Sample the same cell centres as Map::sd. A wall fitting in a variable
// passage can look solid to a player while a bot walks straight through.
function wallDistance(grid, x, z) {
  const u = x * SIZE.gx / SIZE.width - 0.5, v = z * SIZE.gz / SIZE.depth - 0.5;
  const col = Math.floor(u), row = Math.floor(v), i = row * SIZE.gx + col;
  const across = u - col, along = v - row;
  const sample = start => grid[start] * (1 - across) + grid[start + 1] * across;
  return sample(i) * (1 - along) + sample(i + SIZE.gx) * along;
}

test('fitted plant and wall fixtures leave seeded passages clear', async () => {
  const core = await loadCore(await readFile(new URL('../web/dist/mimic.wasm', import.meta.url)));
  // Each bank in both plants, wherever the seed has put it.
  for (const seed of [1, 2, 3, 19, 20, 21]) {
    const game = core.newGame(seed, 4, 3);
    try {
      const { banks, fittings, sdf: grid } = game.scenery();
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
