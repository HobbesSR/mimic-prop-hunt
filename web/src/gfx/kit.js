// The miner's own view. Drive each wrist from the job and the stride of
// the suit in the room. Only the camera is allowed to move the aim.
import { Group, MathUtils, Mesh } from 'three';
import { HELD, JOB, KIT, TOOL } from '../core.js';
import { clamp, ease, lerp, wrap } from '../session.js';
import { inUse } from '../workshop.js';
import { burden, carryInView, cellInHand } from './cell.js';
import { model } from './models.js';
import { objectMaterial } from './shaders.js';
import { kitGeometry, toolGeometry, toolInHand, toolSleeves } from './workshop.js';

const { smoothstep } = MathUtils;

export class MinerKit extends Group {
  constructor() {
    super();
    const solid = objectMaterial({ inHand: true });
    this.spray = new Mesh(model('sprayer.hand'), objectMaterial({ inHand: true, hinged: true }));
    this.pick = toolInHand(model('pick.hand'), solid);
    this.wrench = toolInHand(kitGeometry(KIT.wrench), solid);
    this.scan = new Mesh(model('scanner.hand'), objectMaterial({ inHand: true, hinged: true }));
    this.cell = cellInHand(solid);
    this.add(this.spray, this.pick, this.scan, this.cell, this.wrench);
    for (const item of this.children) item.frustumCulled = false;
  }

  update(dt, time, camera, kick, reduced, me, state, body) {
    this.visible = state.held !== HELD.grappled && state.job !== JOB.pull;
    this.position.copy(camera.position);
    this.quaternion.copy(camera.quaternion);
    const { job, jobT, work, sweep } = state;
    const load = burden(state), core = !!load;
    const scanning = job === JOB.scan;
    const reading = sweep?.left > 0 && me.tool !== TOOL.pick && !core && !work && !scanning;
    const spraying = job === JOB.spray;
    const mining = job === JOB.mine || job === JOB.uproot;
    // With a broken drill it is back to the pick.
    const drill = me.kit === KIT.drill && !(me.broken && mining);
    const patch = inUse({ job, kit: me.kit, broken: me.broken });
    const ready = me.tool === TOOL.spray && !work;
    // With nothing else to do, the right hand carries whatever the suit wears.
    const own = me.kit === KIT.wrench || me.kit === KIT.crimper;
    const idle = me.tool !== TOOL.spray && me.tool !== TOOL.scanner && !work && !core && !scanning && !reading;
    const pick = drill ? idle || mining : me.tool === TOOL.pick && idle && !own;
    const { x: pitch, y: yaw } = camera.rotation;
    const follow = this.pose ? ease(17, dt) : 1;
    const p = this.pose ??= { spray: ready ? 0 : -1, pick: 0, scan: core ? -1 : 0, wrench: 0, use: 0, needle: 0, pitch, yaw };

    // Drawing is timed by the game. Come up out of the holster, clear
    // the belt and level the nozzle by the click, even on a slow frame.
    if (job === JOB.draw) p.spray = smoothstep(jobT, 0.28, 0.94) - 1;
    else p.spray = lerp(p.spray, spraying ? 1 : ready ? 0 : -1, follow);
    p.pick = lerp(p.pick, pick ? 1 : 0, follow);
    p.wrench = lerp(p.wrench, patch || own && idle ? 1 : 0, follow);
    p.use = lerp(p.use, patch ? 1 : 0, follow);
    const lowerScanner = work || core || me.tool === TOOL.pick;
    p.scan = lerp(p.scan, scanning ? 1 : lowerScanner ? -1 : reading ? 0.25 : 0, ease(13, dt));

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
    this.pick.geometry = drill ? toolGeometry(me) : model('pick.hand');
    for (const child of this.pick.children) child.visible = drill;
    if (drill) {
      const power = mining && !reduced ? Math.sin(time * 83) : 0;
      this.pick.position.set((mining ? 0.035 : 0.11) + bx, -0.32 - 0.38 * lower + by + power * 0.002,
        -0.59 + Math.abs(power) * 0.003 + recover * 0.012);
      this.pick.rotation.set(Math.PI / 2 + (mining ? 0.035 : -0.23), turn * 0.25 - 0.045, -0.025 + power * 0.004);
      // A dead one hangs from the hands. The bit points away, so the lean has to say it.
      if (me.broken) { this.pick.position.y -= 0.05; this.pick.rotation.y += 0.42; this.pick.rotation.z += 0.12; }
      toolSleeves(this.pick, body, true);
    }
    this.wrench.visible = !core && p.wrench > 0.03;
    if (this.wrench.visible) {
      if (patch || own) this.wrench.geometry = patch ? kitGeometry(patch) : toolGeometry(me);
      this.pick.visible = this.spray.visible = false;
      const at = p.use, slack = 1 - at;
      this.wrench.position.set(0.25 + 0.06 * slack + bx, -0.55 - 0.02 * slack - (1 - p.wrench) * 0.45 + by - 0.012 * swing * slack, -0.64 + 0.02 * slack - 0.034 * swing * slack);
      this.wrench.rotation.set(0.18 - (0.42 + run * 0.2) * slack, -0.12 - 0.3 * slack + turn * 0.3, -0.24 + 0.1 * slack + (reduced || !patch ? 0 : Math.sin(jobT * Math.PI * 5) * 0.10));
      toolSleeves(this.wrench, body, patch === KIT.crimper);
    }

    const read = Math.max(0, p.scan);
    // Put the left grip below the lens before swapping the prop in it.
    const stow = core ? 1 - smoothstep(read, 0.26, 0.76) : Math.max(0, -p.scan);
    const raise = Math.sin(Math.PI * read);
    const spread = (camera.fov - 74) * 0.002;
    this.scan.visible = stow < 0.99 && (!core || read >= 0.26) && !(drill && this.pick.visible) && !(this.wrench.visible && p.use > 0.05);
    this.scan.position.set(-0.212 + read * (0.022 - spread) - raise * 0.037 + bx,
      -0.264 + read * 0.124 - stow * 0.35 + by - swing * 0.012 * (1 - read),
      -0.46 + read * 0.048 + swing * 0.021 * (1 - read));
    this.scan.rotation.set(-0.25 + read * 0.14 - 0.34 * stow + tilt * 0.21,
      0.35 - read * 0.12, 0.12 - 0.07 * read + 0.35 * raise + 0.07 * swing * (1 - read));
    const dial = this.scan.material.uniforms;
    if (scanning) p.needle = jobT;
    else if (reading && sweep.bearing !== null) {
      // The scan scale runs clockwise through 234 degrees. A bearing can use the full face.
      const arc = 1.3 * Math.PI;
      const angle = wrap(me.yaw - sweep.bearing + this.scan.rotation.z);
      p.needle = (angle + arc / 2 + 2 * Math.PI) % (2 * Math.PI) / arc;
    } else p.needle *= Math.exp(-9 * dt);
    dial.uOpen.value = p.needle;
    dial.uGlow.value = 0.42 + read * 0.8;

    this.cell.visible = core;
    if (core) this.cell.geometry = load;
    if (core) carryInView(this.cell, body, camera, bx, by, read);
  }
}
