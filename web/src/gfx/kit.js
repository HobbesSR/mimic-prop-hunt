// The miner's own view. Drive each wrist from the job and the stride of
// the suit in the room. Only the camera is allowed to move the aim.
import { Group, MathUtils, Mesh } from 'three';
import { HELD, JOB, TOOL } from '../core.js';
import { clamp, lerp, wrap } from '../session.js';
import { carryInView, cellInHand } from './cell.js';
import { model } from './models.js';
import { objectMaterial } from './shaders.js';

const { smoothstep } = MathUtils;

export class MinerKit extends Group {
  constructor() {
    super();
    const solid = objectMaterial({ inHand: true });
    this.spray = new Mesh(model('sprayer.hand'), objectMaterial({ inHand: true, hinged: true }));
    this.pick = new Mesh(model('pick.hand'), solid);
    this.scan = new Mesh(model('scanner.hand'), objectMaterial({ inHand: true, hinged: true }));
    this.cell = cellInHand(solid);
    this.add(this.spray, this.pick, this.scan, this.cell);
    for (const item of this.children) item.frustumCulled = false;
  }

  update(dt, time, camera, kick, reduced, me, state, body) {
    this.visible = state.held !== HELD.grappled;
    this.position.copy(camera.position);
    this.quaternion.copy(camera.quaternion);
    const { job, jobT, work, core } = state;
    const scanning = job === JOB.scan;
    const spraying = job === JOB.spray;
    const ready = me.tool === TOOL.spray && !work;
    const pick = me.tool === TOOL.pick && !work;
    const { x: pitch, y: yaw } = camera.rotation;
    const p = this.pose ??= { spray: ready ? 0 : -1, pick: 0, scan: core ? -1 : 0, needle: 0, pitch, yaw };
    const follow = 1 - Math.exp(-17 * dt);

    // Drawing is timed by the game. Come up out of the holster, clear
    // the belt and level the nozzle by the click, even on a slow frame.
    if (job === JOB.draw) p.spray = smoothstep(jobT, 0.28, 0.94) - 1;
    else p.spray = lerp(p.spray, spraying ? 1 : ready ? 0 : -1, follow);
    p.pick = lerp(p.pick, pick ? 1 : 0, follow);
    p.scan = lerp(p.scan, scanning ? 1 : work || core ? -1 : 0, 1 - Math.exp(-13 * dt));

    // The wrist trails the eye. Keep a sharp turn or a change of seat
    // from whipping the tools across the picture.
    const lag = reduced ? 0 : Math.exp(-14 * dt);
    const turn = clamp(wrap(yaw - p.yaw) * lag, -0.16, 0.16);
    const tilt = clamp((pitch - p.pitch) * lag, -0.15, 0.15);
    p.yaw = yaw - turn;
    p.pitch = pitch - tilt;
    const swing = reduced ? 0 : body.swing;
    const breath = reduced ? 0 : Math.sin(time * 2.4 + me.name) * 0.003;
    const bx = turn * 0.128 + swing * 0.013;
    const by = breath - tilt * 0.115 - Math.abs(swing) * 0.014;
    const run = reduced ? 0 : body.run;

    const up = Math.max(0, p.spray), away = Math.max(0, -p.spray);
    const draw = Math.sin(Math.PI * away);
    const recoil = reduced ? 0 : kick;
    const stride = run * (1 - up);
    this.spray.visible = !core && away < 0.98;
    // The last graduation is the extra charge scavenged above a refill.
    this.spray.material.uniforms.uOpen.value = state.charges / (state.fullCharges + 1);
    this.spray.position.set(0.23 - up * 0.10 + bx + 0.064 * draw,
      -0.20 + up * 0.05 - away * 0.36 + by + 0.016 * swing * stride,
      -0.44 - up * 0.08 + recoil * 0.062 + 0.072 * draw - 0.034 * swing * stride);
    this.spray.rotation.set(0.08 - up * 0.085 + recoil * 0.092 - stride * 0.35 - 0.42 * away,
      0.1 + turn * 0.29 + draw * 0.25, -0.64 * away - stride * 0.25 - bx * 1.8 + recoil * 0.07);

    // Follow through as the last pocket breaks and the panel falls away.
    const recover = reduced ? 0 : 1 - smoothstep(body.work.age, 0.045, 0.34);
    const lower = (1 - p.pick) * (1 - recover);
    this.pick.visible = !core && !this.spray.visible && p.pick > 0.03;
    this.pick.position.set(0.30 + bx - 0.115 * recover, -0.27 - 0.50 * lower + by + 0.03 * recover,
      -0.49 - 0.038 * swing - 0.040 * recover);
    this.pick.rotation.set(-0.32 - run * 0.155 * (1 - recover) - 0.12 * recover + 0.069 * swing,
      -0.51 + turn * 0.4 + 0.39 * recover, 0.42 * recover - 0.24 - 0.4 * lower - bx * 2.1);

    const read = Math.max(0, p.scan);
    // Put the left grip below the lens before swapping the prop in it.
    const stow = core ? 1 - smoothstep(read, 0.26, 0.76) : Math.max(0, -p.scan);
    const raise = Math.sin(Math.PI * read);
    const spread = (camera.fov - 74) * 0.002;
    this.scan.visible = !core || read >= 0.26;
    this.scan.position.set(-0.212 + read * (0.022 - spread) - raise * 0.037 + bx,
      -0.264 + read * 0.124 - stow * 0.35 + by - swing * 0.012 * (1 - read),
      -0.46 + read * 0.048 + swing * 0.021 * (1 - read));
    this.scan.rotation.set(-0.25 + read * 0.14 - 0.34 * stow + tilt * 0.21,
      0.35 - read * 0.12, 0.12 - 0.07 * read + 0.35 * raise + 0.07 * swing * (1 - read));
    const dial = this.scan.material.uniforms;
    p.needle = scanning ? jobT : p.needle * Math.exp(-9 * dt);
    dial.uOpen.value = p.needle;
    dial.uGlow.value = 0.42 + read * 0.8;

    this.cell.visible = core;
    if (core) carryInView(this.cell, body, camera, bx, by, read);
  }
}
