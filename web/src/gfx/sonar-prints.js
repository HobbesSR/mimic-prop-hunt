// A pulse leaves a suit at its contact point. Only the snapshot can move or retire it.
import * as THREE from 'three';
import { JOB, KIT, TICK, TOOL } from '../core.js';
import { MinerBody } from './creatures.js';

/** One fixed set of joint transforms. Borrow rigid parts such as helmets, tools
 * and loads. Only the gloves and rubber change shape on the next frame. */
class Impression extends THREE.Group {
  constructor() {
    super();
    this.fabric = ink(this.position, false);
    this.gear = ink(this.position, true);
    this.folds = [];
  }

  capture(body, print, key) {
    this.key = key;
    this.position.set(print.x, 0, print.z);
    this.rotation.y = print.held ? body.root.rotation.y : print.yaw;
    this.gear.uniforms.uOpen.value = body.scan.visible ? body.scan.material.uniforms.uOpen.value : 0;

    body.skin(); // The live pass skips the rubber on a suit behind the camera.
    body.root.updateWorldMatrix(true, true);
    const local = body.root.matrixWorld.clone().invert();
    const gear = new Set([body.core, body.pick, body.wrench, body.plug, body.lead, body.spray, body.scan, body.stowed,
      ...body.hooks.slots.map(slot => slot.load)]);
    body.root.traverseVisible(part => {
      if (!part.isMesh) return;
      let geometry = part.geometry;
      const { position, normal } = geometry.attributes;
      if (position.usage === THREE.DynamicDrawUsage) {
        geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', position.clone());
        geometry.setAttribute('normal', normal.clone());
        if (part.geometry.index) geometry.setIndex(part.geometry.index.clone());
        geometry.boundingSphere = part.geometry.boundingSphere?.clone() ?? null;
        this.folds.push(geometry);
      }
      const mesh = new THREE.Mesh(geometry, gear.has(part) ? this.gear : this.fabric);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.multiplyMatrices(local, part.matrixWorld);
      mesh.frustumCulled = false; // Distant returns grow beyond the suit's bounds.
      this.add(mesh);
    });
  }

  show(life, height) {
    this.visible = true;
    for (const { uniforms } of [this.fabric, this.gear]) {
      uniforms.uLife.value = life;
      uniforms.uHeight.value = height;
    }
  }

  release() {
    this.visible = false;
    this.key = undefined;
    for (const geometry of this.folds) geometry.dispose();
    this.folds.length = 0;
    this.clear();
  }
}

// Match a fresh contact to the suit drawn this frame, before visual spacing moves its
// feet apart from the others. No name or slot travels with a return.
function liveSuit(print, { snap, actors }, bodies, taken) {
  const age = (snap.tick - print.hit) * TICK;
  if (!(age >= 0 && age <= 0.15)) return;
  let best = 0.4, suit;
  for (const a of snap.actors) {
    if (a.mimic || !a.alive || a.escaped) continue;
    const pose = actors.get(a.slot), body = bodies.get(String(a.slot));
    if (!body?.root.visible || taken.has(body) || !pose) continue;
    if (pose.kit !== print.kit || pose.cells !== print.cells || pose.ore !== print.ore || pose.parts !== print.parts
        || pose.broken !== print.broken || pose.tool !== print.tool || pose.job !== print.job || pose.held !== print.held
        || pose.crouch !== print.crouch) continue;
    const gap = Math.hypot(a.x - print.x - print.vx * age, a.z - print.z - print.vz * age);
    if (gap < best) {
      suit = body;
      best = gap;
    }
  }
  if (suit) taken.add(suit);
  return suit;
}

// A film can start halfway through a pulse, or after a miner has dropped the cell.
// Settle an anonymous suit into the recorded motion, using only its contact load.
function fromRecord(print, snap, scenery) {
  const body = new MinerBody(0);
  const pose = { name: 0, pitch: 0, vx: 0, vz: 0, job: JOB.none, jobT: 0, tool: TOOL.hands, kit: KIT.none, held: 0, ...print };
  body.crouch = +pose.crouch;
  const time = (print.hit ?? 0) * TICK;
  // A short approach lets each boot plant and a slung load settle on its hook.
  const steps = print.hit == null ? 0 : 8, dt = 1 / 20;
  for (let i = steps; i >= 0; i--) {
    pose.x = print.x - pose.vx * i * dt;
    pose.z = print.z - pose.vz * i * dt;
    body.update(i === steps ? 0 : dt, time - i * dt, pose, { scenery, snap, seen: false });
  }
  return body;
}

function ink(foot, load) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uFoot: { value: foot }, uLoad: { value: load }, uOpen: { value: 0 },
      uLife: { value: 1 }, uHeight: { value: 720 },
    },
    vertexShader: /* glsl */ `
      uniform float uHeight, uOpen;
      uniform vec3 uFoot;
      attribute vec4 hinge;
      varying vec3 vNormal, vEye;
      varying float vHeight;
      void main() {
        vec3 p = position, n = normal;
        if (uOpen > 0.0 && hinge.x == 5.0) {
          // Freeze the needle as it was on the live scanner.
          float t = hinge.w * uOpen;
          mat2 turn = mat2(cos(t), sin(t), -sin(t), cos(t));
          p.xy = hinge.yz + turn * (p.xy - hinge.yz);
          n.xy = turn * n.xy;
        }
        vec4 foot = viewMatrix * vec4(uFoot, 1.0);
        // Keep a distant helmet and its shoulders readable on low graphics too.
        // Enlargement remains anchored to the captured feet, in world space.
        float pixels = 1.7 * projectionMatrix[1][1] * uHeight / (2.0 * max(0.1, -foot.z));
        float size = max(1.0, 30.0 / max(1.0, pixels));
        vec4 eye = modelViewMatrix * vec4(p, 1.0);
        eye.xyz = foot.xyz + (eye.xyz - foot.xyz) * size;
        vNormal = normalize(normalMatrix * n);
        vEye = -eye.xyz;
        vHeight = (modelMatrix * vec4(p, 1.0)).y - uFoot.y;
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLife;
      uniform bool uLoad;
      varying vec3 vNormal, vEye;
      varying float vHeight;
      void main() {
        vec3 n = normalize(vNormal);
        float rim = pow(1.0 - abs(dot(n, normalize(vEye))), 2.0);
        float crown = smoothstep(1.15, 1.65, vHeight);
        float light = clamp(0.51 + 0.35 * n.y - 0.23 * n.x + 0.17 * crown, 0.0, 1.0);
        vec3 violet = mix(vec3(0.22, 0.11, 0.45), vec3(0.68, 0.56, 1.0), light);
        vec3 gear = mix(vec3(0.42, 0.20, 0.42), vec3(1.0, 0.83, 0.53), light);
        vec3 pale = vec3(0.69, 1.0, 0.89);
        vec3 color = mix(uLoad ? gear : violet, pale, rim);
        float fade = smoothstep(0.0, 0.30, uLife);
        gl_FragColor = vec4(color, ((uLoad ? 0.86 : 0.69) + 0.14 * rim) * fade);
      }
    `,
  });
  material.defaultAttributeValues.hinge = [0, 0, 0, 0];
  return material;
}

export class SonarPrints {
  constructor() {
    this.scene = new THREE.Scene();
    this.spare = new THREE.Mesh(new THREE.BufferGeometry(), ink(new THREE.Vector3(), false));
  }

  clear() {
    for (const suit of this.scene.children) if (suit.visible) suit.release();
  }

  draw(gl, camera, view, look, height, bodies, scenery) {
    const { snap, actors, stage } = view;
    const me = actors.get(snap.slot);
    const on = me?.mimic && me.alive && me.set >= 0.99 && snap.me.set >= 0.99
      && !snap.outcome && !stage && (!look.free || look.free.sight);
    if (!on || !snap.sonarPrints?.length) return this.clear();
    const pool = this.scene.children;
    for (const suit of pool) suit.visible = false;
    // Reserve each surviving pose once, even when two contacts overlap.
    const fresh = [];
    for (const print of snap.sonarPrints) {
      if (!(print.life > 0)) continue;
      const key = [snap.slot, print.hit, print.x, print.z, print.yaw, print.crouch].join('/');
      const suit = pool.find(s => !s.visible && s.key === key);
      if (suit) suit.show(print.life, height);
      else fresh.push({ print, key });
    }
    // A cut can replace a whole wave in one frame. Reuse its suits immediately.
    for (const suit of pool) if (!suit.visible && suit.key !== undefined) suit.release();
    const taken = new Set();
    for (const { print, key } of fresh) {
      let suit = pool.find(s => !s.visible);
      if (!suit) {
        suit = new Impression();
        this.scene.add(suit);
      }
      const body = liveSuit(print, view, bodies, taken);
      const source = body ?? fromRecord(print, snap, scenery);
      suit.capture(source, print, key);
      if (!body) source.dispose();
      suit.show(print.life, height);
    }
    if (!pool.some(suit => suit.visible)) return;
    // A separate depth buffer lets the suits occlude themselves through solid rock.
    // Draw after the lens so the ordinary distance blur cannot erase their helmets.
    gl.setRenderTarget(null);
    gl.clearDepth();
    const autoClear = gl.autoClear;
    gl.autoClear = false;
    gl.render(this.scene, camera);
    gl.autoClear = autoClear;
  }
}
