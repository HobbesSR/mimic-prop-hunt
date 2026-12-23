import assert from 'node:assert/strict';
import test from 'node:test';
import '../tools/load-models.mjs';
import { KINDS } from '../web/src/core.js';
import { MimicBody } from '../web/src/gfx/creatures.js';
import { propGeometry } from '../web/src/gfx/models.js';
import { SITES } from '../web/src/gfx/sockets.js';

const props = propGeometry();
const pose = {
  kind: 0, name: 0, strain: 1, x: 0, z: 0, body: 0, vx: 0, vz: 0,
  native: false, set: 0, tint: 0, used: false, grip: 0, jobT: 0,
};
const view = { prey: null, watch: null, cutaway: 0 };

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
