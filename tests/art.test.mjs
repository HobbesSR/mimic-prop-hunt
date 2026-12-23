import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import '../tools/load-models.mjs';
import { KINDS, SIZE, loadCore } from '../web/src/core.js';
import { model, propGeometry } from '../web/src/gfx/models.js';
import { SITES } from '../web/src/gfx/sockets.js';

const props = propGeometry();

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
  // Each bank in both plants, plus the cave mouth behind the old east bunks.
  for (const seed of [1, 2, 3, 19]) {
    const game = core.newGame(seed, 4, 3);
    try {
      const [presses, tanks] = game.table(8);
      const grid = game.table(1);
      for (const key of ['services', `press.${presses}`, `tank.${tanks}`]) {
        const { position } = model(key).attributes;
        for (let i = 0; i < position.count; i++) {
          const y = position.getY(i);
          if (y < 0.18 || y > 2.1) continue; // Skip floor paint and overhead runs.
          const x = position.getX(i), z = position.getZ(i);
          const gap = wallDistance(grid, x, z);
          if (!(gap < 0.30)) assert.fail(`seed ${seed} ${key} at (${x}, ${z}) projects ${gap} m into the path`);
        }
      }
    } finally {
      game.free();
    }
  }
});
