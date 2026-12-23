import assert from 'node:assert/strict';
import test from 'node:test';
import '../tools/load-models.mjs';
import { KINDS } from '../web/src/core.js';
import { MimicBody } from '../web/src/gfx/creatures.js';
import { propGeometry } from '../web/src/gfx/models.js';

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
