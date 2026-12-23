// The two sprayer meshes have the same lip, 30 mm inside radius.
// A squeeze sheds a train of short fans. Once a fan leaves the nozzle
// it keeps its own path, even when the miner whips round.
import * as THREE from 'three';
import { shared } from './shaders.js';

const TIP = new THREE.Vector3(0, 0.035, -0.211);
const FANS = 20, STEP = 0.008;
const LIFE = 0.25;
const MINERS = 8;

function fans() {
  const geometry = new THREE.InstancedBufferGeometry();
  const positions = [], indices = [];
  // One strand, nine droplets and six puffs per fan.
  for (let i = 0; i < 16; i++) {
    positions.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i);
    const k = i * 4;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  for (const name of ['origin', 'axis', 'landing']) {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MINERS * FANS * 4), 4);
    geometry.setAttribute(name, attribute.setUsage(THREE.DynamicDrawUsage));
  }
  geometry.instanceCount = 0;
  return geometry;
}

const vertexShader = /* glsl */ `
uniform mat4 viewMatrix, projectionMatrix;
in vec3 position;
in vec4 origin, axis, landing;
out vec2 vUv;
out vec4 vColor;
out float vSeed;
void main() {
  vUv = position.xy;
  float i = position.z;
  bool thread = i < 1.0;
  bool fog = i > 9.0;
  float seed = fract(axis.w + i * 0.618034);
  vSeed = seed;
  float spin = seed * 6.2832;
  float radius = thread ? 0.0 : fract(seed * 21.37) * (fog ? 0.41 : 0.62);
  float age = max(0.0, origin.w - seed * 0.007);
  float travel = age * (thread ? 10.0 : mix(5.5, 12.0, fract(seed * 9.75)));
  float t = 1.0 - exp(-travel);
  vec3 path = landing.xyz - origin.xyz;
  float lengthToCloud = length(path);
  vec3 forward = normalize(path + axis.xyz * 0.001);
  vec3 side = normalize(vec3(forward.z, 0.0, -forward.x) + vec3(0.0001));
  vec3 radial = cos(spin) * side + sin(spin) * cross(forward, side);
  // The liquid leaves along the actual barrel. The fan opens towards
  // the authoritative cloud, including a burst stopped short by rock.
  float opening = exp(-travel * 4.0);
  vec3 along = mix(forward, axis.xyz, opening);
  float distance = lengthToCloud * t;
  vec3 p = origin.xyz + distance * (along + radial * (radius * (0.28 + t)));
  p.y -= 2.4 * age * age;
  vec3 v = (viewMatrix * vec4(p, 1.0)).xyz;
  vec3 d = mat3(viewMatrix) * along;
  vec2 slope = d.xy * max(0.0, -v.z) + v.xy * d.z;
  vec2 dir = normalize(slope + vec2(0.00001));
  float width = thread ? 0.019 + 0.022 * t : 0.004 + 0.01 * seed;
  if (fog) width = 0.027 + distance * 0.14;
  float stretch = fog ? 0.06 : mix(0.083, 0.017, t);
  v.xy += dir * vUv.x * (width + stretch * min(1.0, length(slope))) + vec2(-dir.y, dir.x) * vUv.y * width;
  gl_Position = projectionMatrix * vec4(v, 1.0);
  float fade = 1.0 - smoothstep(0.0, fog ? 0.24 : 0.16, age);
  vec3 color = fog ? vec3(0.11, 0.63, 0.26) : mix(vec3(0.16, 1.4, 0.57), vec3(1.65, 2.55, 1.68), seed);
  vColor = vec4(color, (fog ? 0.37 : 0.96) * fade * landing.w);
}`;

const fragmentShader = /* glsl */ `
precision highp float;
in vec2 vUv;
in vec4 vColor;
in float vSeed;
uniform sampler2D tWear;
uniform float uEcho;
out vec4 outColor;
void main() {
  float d = dot(vUv, vUv);
  float billow = texture(tWear, 0.17 * vUv + vSeed).a;
  float density = 1.0 - smoothstep(0.0, 0.53 + 0.51 * billow, d);
  outColor = vec4(vColor.rgb, density * vColor.a * (1.0 - uEcho));
}`;

export class Jets {
  constructor() {
    this.live = new Map();
    this.mesh = new THREE.Mesh(fans(), new THREE.RawShaderMaterial({
      uniforms: { tWear: shared.tWear, uEcho: shared.uEcho },
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, vertexShader, fragmentShader,
    }));
    this.mesh.frustumCulled = false;
  }

  #emit(jet, can) {
    const start = can.localToWorld(TIP.clone());
    const aim = new THREE.Vector3(0, 0, -1).transformDirection(can.matrixWorld);
    // Turning away cuts off the thread. Never bend it back through the miner.
    if (jet.end.clone().sub(start).normalize().dot(aim) < 0.3) {
      jet.closed = true;
      return;
    }
    while (jet.fans.length < FANS && jet.fans.length * STEP <= jet.age) {
      jet.fans.push({ start, aim });
    }
  }

  update(dt, { events, snap }, bodies, hand) {
    // Each public Spray appends one cloud in the same step. Match from
    // the end so older clouds expiring between packets cannot shift a shot.
    let m = snap.mists.length;
    for (let i = events.length - 1; i >= 0 && m; i--) {
      const e = events[i];
      if (e.what !== 'spray') continue;
      const mist = snap.mists[--m];
      if (mist.age > 0.09) break;
      const miner = snap.actors.find(a => a.slot === e.a);
      if (!miner) continue;
      const y = (miner.crouch ? 0.91 : 1.29) + 0.78 * Math.sin(miner.pitch);
      const end = new THREE.Vector3(mist.x, THREE.MathUtils.clamp(y, 0.4, 1.78), mist.z);
      this.live.set(e.a, { end, age: 0, fans: [] });
    }
    const g = this.mesh.geometry, { origin, axis, landing } = g.attributes;
    let n = 0;
    for (const [slot, jet] of this.live) {
      jet.age += dt;
      if (jet.age > FANS * STEP + LIFE) {
        this.live.delete(slot);
        continue;
      }
      const can = slot === snap.slot && hand ? hand : bodies.get(String(slot))?.spray;
      if (!jet.closed && jet.fans.length < FANS) {
        if (can?.visible) this.#emit(jet, can);
        else jet.closed = true;
      }
      const { end } = jet;
      for (let j = 0; j < jet.fans.length; j++) {
        const { start, aim } = jet.fans[j];
        const age = jet.age - j * STEP;
        if (age >= LIFE) continue;
        const strength = 1 - THREE.MathUtils.smoothstep(j / FANS, 0.55, 1);
        origin.setXYZW(n, start.x, start.y, start.z, age);
        axis.setXYZW(n, aim.x, aim.y, aim.z, j * 0.391 + slot * 0.295);
        landing.setXYZW(n, end.x, end.y, end.z, strength);
        n++;
      }
    }
    this.mesh.visible = n > 0;
    g.instanceCount = n;
    if (n) origin.needsUpdate = axis.needsUpdate = landing.needsUpdate = true;
  }
}
