// After the scene is drawn: haze in the lamplight, bloom, and the lens.
import * as THREE from 'three';
import { LIGHT_GLSL, MAX_POINTS, Pass, shared } from './shaders.js';

const HAZE = /* glsl */ `
precision highp float;
precision highp sampler3D;
${LIGHT_GLSL}
uniform sampler2D tDepth;
uniform mat4 uUnproject;
uniform vec3 uEye;
uniform float uTime;
uniform vec4 uPointPos[${MAX_POINTS}];
uniform vec3 uPointColor[${MAX_POINTS}];
uniform int uPoints;
in vec2 vUv;
out vec4 outColor;
void main() {
  float z = texture(tDepth, vUv).r;
  vec4 h = uUnproject * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
  vec3 d = h.xyz / h.w - uEye;
  float len = min(length(d), 30.0);
  d = normalize(d);
  const int STEPS = 18;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.0) * 0.618);
  vec3 sum = vec3(0.0);
  float dt = len / float(STEPS);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = uEye + d * (float(i) + jitter) * dt;
    float drift = 0.7 + 0.5 * sin(p.x * 0.9 + uTime * 0.13) * sin(p.z * 0.8 - uTime * 0.1) * sin(p.y * 1.7 + uTime * 0.07);
    sum += lampLight(p) * 0.006 * drift * dt;
    if (uHeadOn > 0.0) sum += vec3(1.0, 0.95, 0.84) * beam(uHead, uHeadDir, p) * headShadow(p, 0.0) * 0.016 * drift * dt * uHeadOn;
  }
  for (int i = 0; i < uPoints; i++) {
    // Air glowing round a point light, integrated along the ray.
    vec3 o = uEye - uPointPos[i].xyz;
    float b = dot(d, o), c = dot(o, o), s = 1.0 / sqrt(max(c - b * b, 0.02));
    float glow = s * (atan((len + b) * s) - atan(b * s));
    vec3 near = uEye + d * clamp(-b, 0.0, len);
    sum += uPointColor[i] * glow * 0.007 * rockShadow(uPointPos[i].xz, near.xz);
  }
  outColor = vec4(sum, 1.0);
}`;

const BLUR = /* glsl */ `
precision highp float;
uniform sampler2D tSource;
uniform vec2 uStep;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = texture(tSource, vUv).rgb * 0.29;
  c += (texture(tSource, vUv + uStep * 1.35).rgb + texture(tSource, vUv - uStep * 1.35).rgb) * 0.24;
  c += (texture(tSource, vUv + uStep * 3.2).rgb + texture(tSource, vUv - uStep * 3.2).rgb) * 0.115;
  outColor = vec4(c, 1.0);
}`;

const DOWN = /* glsl */ `
precision highp float;
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uFirst;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = texture(tSource, vUv).rgb * 4.0;
  for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2) c += texture(tSource, vUv + vec2(x, y) * uTexel).rgb;
  c /= 8.0;
  if (uFirst > 0.5) { c = min(c, vec3(14.0)); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.55, 1.6, l); }
  outColor = vec4(c, 1.0);
}`;

const UP = /* glsl */ `
precision highp float;
uniform sampler2D tSource;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = vec3(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) c += texture(tSource, vUv + vec2(x, y) * uTexel).rgb * float((2 - abs(x)) * (2 - abs(y)));
  outColor = vec4(c / 16.0, 1.0);
}`;

const LENS = /* glsl */ `
precision highp float;
uniform sampler2D tScene, tHaze, tBloom;
uniform float uTime, uFear, uHurt, uEcho, uExposure, uFlash, uGray, uBurn, uDaze;
uniform vec2 uSize;
in vec2 vUv;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 61.7) * 43758.5453); }
vec3 film(vec3 x) { x = max(x, 0.0); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 q = vUv - 0.5;
  float r2 = dot(q, q);
  // Fear pulls the edges in and splits their colour.
  float split = (0.0012 + 0.006 * uFear * uFear + 0.010 * uHurt) * r2 * 4.0;
  vec2 uv = vUv + q * r2 * (0.02 * uFear + 0.05 * uHurt) * sin(uTime * 6.0);
  // The middle of the image stays in place as the periphery swims.
  vec2 slip = vec2(0.0);
  if (uDaze > 0.0) {
    slip = vec2(sin(uTime * 3.4 + q.y * 4.0), cos(uTime * 2.7 + q.x * 5.0));
    uv += slip * r2 * vec2(0.066, 0.045) * uDaze;
    split += uDaze * r2 * 0.035;
  }
  vec3 c = vec3(texture(tScene, uv + q * split).r, texture(tScene, uv).g, texture(tScene, uv - q * split).b);
  if (uDaze > 0.0) {
    vec2 offset = (slip + vec2(0.52, 0.0)) * vec2(0.044, 0.025) * uDaze;
    vec3 ghost = texture(tScene, uv + offset).rgb * vec3(0.25, 1.45, 1.18);
    c = mix(c, ghost, 0.36 * uDaze);
  }
  c += texture(tHaze, uv).rgb * (1.0 - uEcho);
  c += texture(tBloom, uv).rgb * mix(0.16, 0.30, uEcho);
  c *= uExposure;
  float edge = smoothstep(0.16, 0.62, r2 * (1.0 + 0.7 * uFear + 0.5 * uHurt));
  c *= 1.0 - edge * 0.82;
  c = film(c);
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  c = mix(c, vec3(l), 0.35 * uFear * uFear + uGray);
  c = mix(c, vec3(l * 1.3, l * 0.12, l * 0.10), uHurt * (0.25 + 0.75 * edge));
  // Repellent coats the edges in green. Scorched jaws burn orange.
  vec3 burn = uBurn < 0.0 ? vec3(0.03, 0.83, 0.51) : vec3(1.0, 0.17, 0.03);
  c += burn * abs(uBurn) * smoothstep(0.12, 0.5, r2) * 0.54;
  c += uFlash;
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash(gl_FragCoord.xy) - 0.5) * mix(0.028, 0.06, uFear);
  outColor = vec4(c, 1.0);
}`;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.haze = new Pass(HAZE, { ...shared, tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() } });
    this.blur = new Pass(BLUR, { tSource: { value: null }, uStep: { value: new THREE.Vector2() } });
    this.down = new Pass(DOWN, { tSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = new Pass(UP, { tSource: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.lens = new Pass(LENS, {
      tScene: { value: null }, tHaze: { value: null }, tBloom: { value: null }, uTime: shared.uTime, uEcho: shared.uEcho,
      uFear: { value: 0 }, uHurt: { value: 0 }, uBurn: { value: 0 }, uDaze: { value: 0 },
      uExposure: { value: 1.25 }, uFlash: { value: 0 }, uGray: { value: 0 }, uSize: { value: new THREE.Vector2() },
    });
    this.targets = [];
  }
  resize(w, h, { samples, haze }) {
    for (const t of this.targets) t.dispose();
    const make = (w, h, more) => {
      const t = new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { type: THREE.HalfFloatType, depthBuffer: false, ...more });
      this.targets.push(t);
      return t;
    };
    this.targets = [];
    const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
    this.scene = make(w, h, { depthBuffer: true, samples, depthTexture });
    this.fog = [make(w / 2, h / 2), make(w / 2, h / 2)];
    this.mips = Array.from({ length: 6 }, (_, i) => make(w / 2 ** (i + 1), h / 2 ** (i + 1)));
    this.useHaze = haze;
    this.lens.material.uniforms.uSize.value.set(w, h);
  }
  render(camera) {
    const { renderer: r } = this;
    const echo = shared.uEcho.value > 0.95;
    if (this.useHaze && !echo) {
      const u = this.haze.material.uniforms;
      u.tDepth.value = this.scene.depthTexture;
      u.uUnproject.value.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse).invert();
      this.haze.render(r, this.fog[0]);
      const { width, height } = this.fog[0];
      for (const [i, step] of [[0, [1 / width, 0]], [1, [0, 1 / height]]]) {
        this.blur.material.uniforms.tSource.value = this.fog[i].texture;
        this.blur.material.uniforms.uStep.value.set(...step);
        this.blur.render(r, this.fog[1 - i]);
      }
    } else {
      r.setRenderTarget(this.fog[0]);
      r.clear();
    }
    let source = this.scene;
    this.mips.forEach((mip, i) => {
      const u = this.down.material.uniforms;
      u.tSource.value = source.texture;
      u.uTexel.value.set(1 / source.width, 1 / source.height);
      u.uFirst.value = i === 0 ? 1 : 0;
      this.down.render(r, mip);
      source = mip;
    });
    r.autoClear = false;
    for (let i = this.mips.length - 1; i > 0; i--) {
      const u = this.up.material.uniforms;
      u.tSource.value = this.mips[i].texture;
      u.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.up.render(r, this.mips[i - 1]);
    }
    r.autoClear = true;
    const u = this.lens.material.uniforms;
    u.tScene.value = this.scene.texture;
    u.tHaze.value = this.fog[0].texture;
    u.tBloom.value = this.mips[0].texture;
    this.lens.render(r, null);
  }
}
