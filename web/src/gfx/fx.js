// Loose particles, suspended dust and the shadows cast by moving feet.
import * as THREE from 'three';
import { LIGHT_GLSL, MAX_BLOBS, shared } from './shaders.js';
import { SITES } from './sockets.js';

// The broad silhouette under an actor cannot follow the pressure at a
// single ankle. Draw all the short, soft shadows in one floor pass.
export class FootShadows {
  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      -1, -1, 0, -1, 1, 0, 1, 1, 0, 1, -1, 0,
    ], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const capacity = MAX_BLOBS * SITES;
    this.span = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.shade = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('span', this.span);
    g.setAttribute('shade', this.shade);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({
      transparent: true, depthWrite: false, glslVersion: THREE.GLSL3,
      uniforms: { uEcho: shared.uEcho },
      vertexShader: /* glsl */ `
        precision highp float;
        uniform mat4 viewMatrix, projectionMatrix;
        in vec3 position;
        in vec4 span;
        in vec3 shade;
        out vec4 vFoot;
        void main() {
          vec2 d = (span.zw - span.xy) * 0.5;
          float reach = max(0.0001, length(d));
          vec2 along = d / reach;
          vec2 side = vec2(-along.y, along.x);
          vec2 p = vec2(reach + shade.x, shade.x) * position.xy;
          vec2 ground = span.xy + d + p.x * along + p.y * side;
          vFoot = vec4(p / shade.x, reach / shade.x, shade.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(ground.x, shade.z + 0.004, ground.y, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uEcho;
        in vec4 vFoot;
        out vec4 outColor;
        void main() {
          vec2 d = vec2(max(0.0, abs(vFoot.x) - vFoot.z), vFoot.y);
          float blot = exp(-5.6 * dot(d, d));
          outColor = vec4(0.0, 0.0, 0.0, blot * vFoot.w * (1.0 - uEcho));
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.heel = new THREE.Vector3();
    this.toe = new THREE.Vector3();
  }

  update(actors, bodies) {
    const { heel, toe } = this;
    let count = 0;
    for (const actor of actors) {
      const body = bodies.get(String(actor.slot));
      const floor = actor.y ?? 0;
      if (actor.mimic) body.colony.mesh.updateWorldMatrix(true, false);
      for (const leg of actor.mimic ? body.steps.limbs : body.legs) {
        let width = 0.13;
        if (actor.mimic) {
          if (!leg.active || leg.width < 0.005) continue;
          const muscle = body.colony.mesh;
          heel.copy(leg.heel).applyMatrix4(muscle.matrixWorld);
          toe.copy(leg.toe).applyMatrix4(muscle.matrixWorld);
          width = leg.width;
        } else {
          if (!leg.thigh.visible) continue;
          leg.boot.updateWorldMatrix(true, false);
          heel.set(0, -0.12, 0.044).applyMatrix4(leg.boot.matrixWorld);
          toe.set(0, -0.12, -0.143).applyMatrix4(leg.boot.matrixWorld);
        }
        const height = Math.max(0, toe.y - floor);
        const strength = THREE.MathUtils.smoothstep(width, 0, 0.077) * 0.82 * Math.exp(-height * 13);
        this.span.setXYZW(count, heel.x, heel.z, toe.x, toe.z);
        this.shade.setXYZ(count, width * 1.65 + height * 0.63, strength, floor);
        count++;
      }
    }
    this.span.needsUpdate = this.shade.needsUpdate = true;
    this.mesh.geometry.instanceCount = count;
  }
}

const POINT_FRAGMENT = /* glsl */ `
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  // The light is already weighted. Overlapping spray adds no opaque squares.
  outColor = vec4(vColor.rgb * vColor.a * pow(max(0.0, 1.0 - d), 1.6), 0.0);
}`;
const additive = { transparent: true, blending: THREE.AdditiveBlending, premultipliedAlpha: true, depthWrite: false, glslVersion: THREE.GLSL3 };

const MAX = 1800;

export class Particles {
  constructor() {
    this.live = [];
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    this.mesh = new THREE.Points(g, new THREE.RawShaderMaterial({
      ...additive,
      uniforms: { uScale: { value: 700 } },
      vertexShader: /* glsl */ `
        uniform mat4 viewMatrix, projectionMatrix; uniform float uScale;
        in vec4 position; in vec4 color; out vec4 vColor;
        void main() { vColor = color; vec4 v = viewMatrix * vec4(position.xyz, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = min(position.w * uScale / max(-v.z, 0.1), 220.0); }`,
      fragmentShader: POINT_FRAGMENT,
    }));
    this.mesh.frustumCulled = false;
  }
  resize(height) {
    this.mesh.material.uniforms.uScale.value = height * 0.7;
  }
  /** `n` particles from a point; `spread` is a velocity cone or a scatter, in metres a second. */
  burst(n, { x, y, z, vx = 0, vy = 0, vz = 0, spread = 1, color, size = 0.05, life = 0.6, gravity = 0, drag = 1, grow = 0, jitter = 0 }) {
    const r = () => Math.random() * 2 - 1;
    for (let i = 0; i < n && this.live.length < MAX; i++) {
      this.live.push({
        x: x + r() * jitter, y: y + r() * jitter, z: z + r() * jitter,
        vx: vx * (0.6 + Math.random() * 0.6) + r() * spread, vy: vy * (0.6 + Math.random() * 0.6) + r() * spread, vz: vz * (0.6 + Math.random() * 0.6) + r() * spread,
        color, size: size * (0.6 + Math.random() * 0.8), life: life * (0.6 + Math.random() * 0.7), t: 0, gravity, drag, grow,
      });
    }
  }
  update(dt) {
    let n = 0;
    this.live = this.live.filter((p) => (p.t += dt) < p.life);
    for (const p of this.live) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.gravity * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02) { p.y = 0.02; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
      const left = 1 - p.t / p.life;
      this.pos.setXYZW(n, p.x, p.y, p.z, p.size * (1 + p.grow * (1 - left)));
      this.col.setXYZW(n, ...p.color, left * left);
      n++;
    }
    this.mesh.geometry.setDrawRange(0, n);
    this.pos.needsUpdate = this.col.needsUpdate = true;
  }
}

/** Motes in a box that follows the camera, lit by whatever light is really there. */
export function dust(count = 900) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: count * 3 }, () => Math.random()), 3));
  const mesh = new THREE.Points(g, new THREE.RawShaderMaterial({
    ...additive,
    uniforms: shared,
    vertexShader: /* glsl */ `
      precision highp sampler3D;
      ${LIGHT_GLSL}
      uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uEye; uniform float uTime, uEcho;
      in vec3 position; out vec4 vColor;
      void main() {
        vec3 drift = vec3(sin(uTime * 0.11 + position.y * 40.0), uTime * -0.012, cos(uTime * 0.09 + position.x * 40.0)) * 0.05;
        vec3 p = (fract(position + drift - uEye / 9.0) - 0.5) * 9.0 + uEye;
        vec4 v = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(9.0 / max(-v.z, 0.2), 1.0, 7.0);
        vec3 c = lampLight(p) * 0.22;
        if (uHeadOn > 0.0) c += beam(uHead, uHeadDir, p) * uHeadOn * vec3(0.55, 0.5, 0.42);
        float inside = texture(tSdf, p.xz / VOLUME.xz).r;
        vColor = vec4(c, (p.y > 0.0 && inside > 0.0 ? 1.0 : 0.0) * smoothstep(0.3, 1.0, -v.z) * (1.0 - uEcho) * 0.8);
      }`,
    fragmentShader: POINT_FRAGMENT,
  }));
  mesh.frustumCulled = false;
  return mesh;
}
