import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import '../tools/load-models.mjs';
import { HELD, JOB, TICK, TOOL } from '../web/src/core.js';
import { MinerBody } from '../web/src/gfx/creatures.js';
import { CrewSpacing } from '../web/src/gfx/crew-spacing.js';
import { propGeometry } from '../web/src/gfx/models.js';

const miner = {
  slot: 1, name: 1, alive: true, x: 0, z: 0, vx: 0, vz: 0, pitch: 0, yaw: 0,
  held: 0, job: JOB.none, jobT: 0, tool: TOOL.hands, core: false,
};

test('two miners can work from the same spot and a catch stays at its real position', () => {
  const crew = new CrewSpacing(propGeometry());
  const a = { ...miner, job: JOB.search }, b = { ...a, slot: 2 };
  const view = { actors: new Map([[1, a], [2, b]]), snap: { disguised: [] } };
  const cradle = { x: 0, z: -1.15, kind: 11, yaw: 0 };
  const place = () => crew.place(TICK, view, { props: [cradle] }, [0]);
  for (let i = 0; i < 60; i++) place();
  assert.ok(crew.position(1).distanceTo(crew.position(2)) > 0.7);
  assert.deepEqual([a.x, a.z, b.x, b.z], [0, 0, 0, 0]);
  a.held = HELD.grappled;
  place();
  assert.equal(crew.position(1).length(), 0);
  assert.ok(crew.position(2).length() > 0.35);
  view.actors.delete(1);
  for (let i = 0; i < 60; i++) place();
  assert.ok(crew.position(2).length() < 0.001);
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
