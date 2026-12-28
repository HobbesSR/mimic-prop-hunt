// After the scene is drawn: haze in the lamplight, bloom, and the lens.
import * as THREE from 'three';
import { ECHO_GLSL, LIGHT_GLSL, MAX_POINTS, Pass, SPINNERS, SPOT_MAPS, shared } from './shaders.js';

const HAZE = /* glsl */ `
precision highp float;
precision highp sampler3D;
${LIGHT_GLSL}
uniform sampler2D tDepth, tGas, tWear, tSpotShadow;
uniform mat4 uUnproject;
uniform vec3 uEye;
uniform float uTime;
uniform vec4 uPointPos[${MAX_POINTS}];
uniform vec3 uPointColor[${MAX_POINTS}];
uniform int uPoints, uSteps;
in vec2 vUv;
out vec4 outColor;
// The jitter and the blur soften the edge, so one reading does for a shadow in the air.
float airShadow(vec3 p) {
  vec4 q = uHeadMatrix * vec4(p, 1.0);
  if (q.w <= 0.0) return 0.0;
  vec3 s = q.xyz / q.w * 0.5 + 0.5;
  return step(s.z, textureLod(tHeadShadow, s.xy, 0.0).r);
}
// How much of the turning beams is in the air here, past rock and whoever stands in them.
float turning(vec3 p) {
  float sum = 0.0;
  for (int i = 0; i < ${SPINNERS}; i++) {
    float b = sweep(i, p);
    if (b < 0.002) continue;
    vec4 q = uSpinMatrix[i] * vec4(p, 1.0);
    vec3 s = q.xyz / q.w * 0.5 + 0.5;
    sum += b * step(s.z, textureLod(tSpotShadow, vec2((s.x + float(${SPOT_MAPS} + i)) / ${(SPOT_MAPS + SPINNERS).toFixed(1)}, s.y), 0.0).r) * rockShadow(uSpinPos[i].xz, p.xz);
  }
  return sum;
}
void main() {
  float z = texture(tDepth, vUv).r;
  vec4 h = uUnproject * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
  vec3 d = h.xyz / h.w - uEye;
  float len = min(length(d), 30.0);
  d = normalize(d);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.0) * 0.618);
  vec3 sum = vec3(0.0);
  float clear = 1.0;
  float dt = len / float(uSteps);
  for (int i = 0; i < uSteps; i++) {
    vec3 p = uEye + d * (float(i) + jitter) * dt;
    float drift = 0.7 + 0.5 * sin(p.x * 0.9 + uTime * 0.13) * sin(p.z * 0.8 - uTime * 0.1) * sin(p.y * 1.7 + uTime * 0.07);
    // Cold air sinks, and carries the dust down with it.
    vec3 light = moodLight(p);
    sum += light * mix(0.006, 0.009 * mix(1.6, 0.6, smoothstep(0.0, 2.4, p.y)), uMood) * drift * dt * clear;
    float b = uHeadOn > 0.0 ? beam(uHead, uHeadDir, p) : 0.0;
    float torch = b > 0.0 ? b * airShadow(p) * uHeadOn : 0.0;
    sum += vec3(1.0, 0.95, 0.84) * torch * 0.016 * drift * dt * clear;
    // A beam that comes round to the eye must not paint the whole view, so the nearest air holds little of it.
    float red = uSpinPos[0].w > 0.0 ? turning(p) * smoothstep(0.5, 6.0, (float(i) + jitter) * dt) : 0.0;
    sum += uSpinColor * red * 0.008 * drift * dt * clear;
    vec2 fumes = uMood > 0.0 ? textureLod(tGas, p.xz / VOLUME.xz, 0.0).rg : vec2(0.0);
    float gas = max(fumes.r, fumes.g);
    if (gas > 0.002) {
      // Rust-coloured fumes roll up from ankle height. A mature bed
      // reaches above a helmet and scatters the beam back into the lens.
      // A burst pipe fills a room the same way, with the crew's green spray.
      vec2 slide = p.xz * 0.16 + p.y * vec2(0.07, -0.14) + uTime * vec2(-0.023, 0.015);
      float swirl = textureLod(tWear, slide, 1.0).w;
      float cloud = textureLod(tWear, slide * 1.5 + vec2(swirl * 0.46, -uTime * 0.043), 1.0).w;
      float eddy = smoothstep(0.28, 0.74, 0.55 * swirl + 0.45 * cloud);
      float top = 0.25 + 2.38 * gas + (eddy - 0.4) * 0.88;
      float layer = 1.0 - smoothstep(top - 0.62, top + 0.32, p.y);
      float density = gas * layer * (0.16 + 0.31 * eddy);
      float through = exp(-density * dt);
      vec3 amber = mix(vec3(0.52, 0.19, 0.026), vec3(1.0, 0.61, 0.13), eddy);
      vec3 green = mix(vec3(0.02, 0.36, 0.17), vec3(0.34, 0.95, 0.38), eddy);
      // Where the two meet the thicker one shows, in tongues. Mixed they would be neither.
      float ours = smoothstep(-0.05, 0.05, fumes.g - fumes.r + (eddy - 0.5) * 0.16);
      // The turning lamps are strong enough to dye it.
      sum += (mix(amber, green, ours) * (vec3(0.038 + 0.15 * torch) + 0.41 * light) + uSpinColor * red * (0.015 + 0.10 * eddy)) * clear * (1.0 - through);
      clear *= through;
    }
  }
  for (int i = 0; i < uPoints; i++) {
    // Air glowing round a point light, integrated along the ray.
    vec3 o = uEye - uPointPos[i].xyz;
    float b = dot(d, o), c = dot(o, o), s = 1.0 / sqrt(max(c - b * b, 0.02));
    float glow = s * (atan((len + b) * s) - atan(b * s));
    vec3 near = uEye + d * clamp(-b, 0.0, len);
    // A glint in the throat lights much less dust than a flare.
    float radius = min(1.0, uPointPos[i].w / 3.0);
    sum += uPointColor[i] * glow * 0.007 * radius * radius * rockShadow(uPointPos[i].xz, near.xz) * sqrt(clear);
  }
  outColor = vec4(sum, exp(-0.012 * len * uMood) * clear);
}`;

// Trace just the part of the plume in front of the nearest solid. Its horizontal
// extent comes from the simulation. The hanging plume flattens as droplets settle.
const MIST = /* glsl */ `
precision highp float;
precision highp sampler3D;
${LIGHT_GLSL}
uniform sampler2D tDepth, tWear;
uniform mat4 uUnproject;
uniform vec3 uEye;
uniform vec4 uMist;
in vec2 vUv;
out vec4 outColor;
void main() {
  float age = uMist.w;
  float radius = uMist.z;
  float fall = (1.0 - age) * (1.0 - age);
  vec3 centre = vec3(uMist.x, 0.12 + 0.97 * fall, uMist.y);
  vec3 scale = vec3(radius, 0.39 + 1.04 * (1.0 - age), radius);
  float z = texture(tDepth, vUv).r;
  vec4 h = uUnproject * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
  vec3 o = (uEye - centre) / scale;
  vec3 ray = (h.xyz / h.w - uEye) / scale;
  vec3 d = normalize(ray);
  float b = dot(d, o), disc = b * b + 1.0 - dot(o, o);
  if (disc <= 0.0) discard;
  float start = max(0.0, -b - sqrt(disc));
  float end = min(length(ray), -b + sqrt(disc));
  if (end <= start) discard;
  vec3 mid = centre + (o + d * (0.5 * (start + end))) * scale;
  float lit = rockShadow(centre.xz, mid.xz);
  if (lit <= 0.0) discard;
  float jitter = fract(dot(gl_FragCoord.xy, vec2(0.75487767, 0.56984029)));
  float dt = (end - start) / 12.0;
  float density = 0.0, fringe = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 p = o + d * (start + (float(i) + jitter) * dt);
    vec2 uv = p.xz * 0.38 + p.y * vec2(0.16, -0.23) + centre.xz;
    float curl = textureLod(tWear, uv + age * vec2(-0.16, 0.19), 1.0).a;
    float billow = textureLod(tWear, uv * 1.28 + curl * 0.23 - age * 0.19, 1.0).a;
    float eddy = smoothstep(0.36, 0.68, mix(curl, billow, 0.65));
    float level = p.y + 0.70 * (0.5 - curl);
    float r = length(p.xz);
    float edge = 1.0 - smoothstep(0.70 + 0.19 * eddy, 1.0, r);
    float wisp = edge * (1.0 - smoothstep(0.16, 0.46 + eddy * 0.4, abs(level)));
    density += wisp * (0.20 + 1.45 * eddy) * dt;
    fringe += smoothstep(0.68, 0.92, r) * edge * (0.3 + eddy) * dt;
  }
  float fade = smoothstep(0.0, 0.07, age) * (1.0 - smoothstep(0.56, 1.04, age));
  float opacity = (1.0 - exp(-density)) * fade + fringe * smoothstep(0.0, 0.17, age) * 0.38;
  opacity = min(0.85, opacity) * lit * (1.0 - smoothstep(0.95, 1.0, age));
  vec3 color = mix(vec3(0.018, 0.38, 0.17), vec3(0.32, 0.97, 0.32), smoothstep(0.22, 1.75, density + fringe));
  color *= 0.84 + lampLight(mid) * 0.26;
  for (int i = 0; i < ${SPINNERS}; i++) color += uSpinColor * sweep(i, mid) * 0.22;
  outColor = vec4(color, opacity);
}`;

const BLUR = /* glsl */ `
precision highp float;
uniform sampler2D tSource;
uniform vec2 uStep;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 c = texture(tSource, vUv) * 0.29;
  c += (texture(tSource, vUv + uStep * 1.35) + texture(tSource, vUv - uStep * 1.35)) * 0.24;
  c += (texture(tSource, vUv + uStep * 3.2) + texture(tSource, vUv - uStep * 3.2)) * 0.115;
  outColor = c;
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

// Store the spread beside the signal. Filtering both keeps an exactly sharp
// silhouette from being cut out of a blurred background at a depth edge.
const RETURNS = /* glsl */ `
precision highp float;
${ECHO_GLSL}
uniform sampler2D tScene, tDepth;
uniform mat4 uUnproject;
in vec2 vUv;
out vec4 outColor;
void main() {
  float depth = texture(tDepth, vUv).r;
  vec4 p = uUnproject * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
  outColor = vec4(texture(tScene, vUv).rgb, echoLoss(p.xyz / p.w));
}`;

const LENS = /* glsl */ `
precision highp float;
${ECHO_GLSL}
uniform sampler2D tScene, tHaze, tBloom;
uniform sampler2D tReturns, tDepth;
uniform sampler2D tMarks;
uniform bool uMarked;
// Somebody you have by the arms: the colour of their outline, and how strong it is.
uniform vec4 uPull;
uniform mat4 uUnproject;
uniform float uTime, uFear, uHurt, uEcho, uExposure, uHazeWeight, uFlash, uGray, uSpray, uDazzle, uDaze, uSwim, uNight, uMood;
uniform vec2 uSize;
in vec2 vUv;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 61.7) * 43758.5453); }
vec3 film(vec3 x) { x = max(x, 0.0); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
// A spreading return spans successively coarser levels of the same image.
// Fractional levels blend both ways as a walker crosses the passage.
vec3 listen(vec3 sharp, vec2 uv) {
  if (uEcho <= 0.0) return sharp;
  float depth = textureLod(tDepth, uv, 0.0).r;
  vec4 p = uUnproject * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  vec3 point = p.xyz / p.w;
  float loss = echoLoss(point);
  float nearby = textureLod(tReturns, uv, log2(max(1.0, uSize.y * 0.006))).a;
  loss = mix(loss, nearby, smoothstep(0.01, 0.27, loss));
  // Keep the small bearing error fixed to the passage as the camera pans.
  // Adjacent footsteps bend together and come back into line at close range.
  vec2 ray = point.xz - uSelf.xz;
  float bearing = dot(ray / max(length(ray), 0.01), vec2(3.18, -5.9));
  uv.x += sin(bearing + dot(uSelf.xz, vec2(0.62, 0.36))) * 0.014 * loss * uSize.y / uSize.x;
  float diameter = uSize.y * 0.024 * loss;
  float level = log2(max(1.0, diameter * 0.25));
  vec2 d = diameter * 0.26 / uSize;
  vec3 field = textureLod(tReturns, uv + d, level).rgb + textureLod(tReturns, uv - d, level).rgb;
  field += textureLod(tReturns, uv + vec2(d.x, -d.y), level).rgb;
  field += textureLod(tReturns, uv + vec2(-d.x, d.y), level).rgb;
  return mix(sharp, field * 0.25, uEcho * smoothstep(0.0, 0.25, loss));
}
// A seam in a suit is thinner than the gap between these two, so that only a real edge counts as one.
float solid(vec2 uv, vec2 d) { return max(texture(tMarks, uv + 1.6 * d).a, texture(tMarks, uv + 3.4 * d).a); }
// Put a dark keyline outside the silhouette for bright rooms. Where a
// wall hides the body a faint striped fill carries the signal through it.
vec3 outline(vec3 c, vec2 uv) {
  vec2 d = max(1.0, 0.00195 * uSize.y) / uSize;
  vec2 crossD = vec2(d.x, -d.y);
  vec4 centre = texture(tMarks, uv);
  vec2 nw = texture(tMarks, uv + d).rg, se = texture(tMarks, uv - d).rg;
  vec2 sw = texture(tMarks, uv + crossD).rg, ne = texture(tMarks, uv - crossD).rg;
  vec2 outside = max(max(nw, se), max(sw, ne)) - centre.rg;
  if (uPull.a > 0.0) {
    // Only the parts in plain sight, or it would show through your own gloves. A soft halo lifts them out of the dark.
    float seen = min(min(solid(uv, d), solid(uv, -d)), min(solid(uv, crossD), solid(uv, -crossD)));
    float halo = 0.0;
    for (int i = 0; i < 12; i++) {
      float turn = float(i) * 2.39996;
      halo += texture(tMarks, uv + d * (2.0 + 0.9 * float(i)) * vec2(cos(turn), sin(turn))).a / 12.0;
    }
    c = mix(c, uPull.rgb, clamp((centre.a - seen) * uPull.a, 0.0, 1.0));
    c += uPull.rgb * max(halo - centre.a, 0.0) * 0.5 * uPull.a;
    centre.ga = vec2(0.0);
    outside.y = nw.y = se.y = sw.y = ne.y = 0.0;
  }
  vec2 inside = centre.rg - min(min(nw, se), min(sw, ne));
  vec2 hidden = centre.rg - centre.ba;
  float scan = 0.26 + 0.085 * cos(gl_FragCoord.y * 1.5 - uTime * 6.0);
  vec2 ink = max(inside, hidden * scan);
  c = mix(c, vec3(0.09, 0.036, 0.053), 0.78 * max(0.0, max(outside.x, outside.y)));
  c = mix(c, vec3(1.0, 0.58, 0.09), ink.x);
  return mix(c, vec3(1.0, 0.13, 0.28), ink.y);
}
void main() {
  vec2 q = vUv - 0.5;
  float r2 = dot(q, q);
  // Fear pulls the edges in and splits their colour.
  float split = (0.0012 + 0.006 * uFear * uFear + 0.010 * uHurt) * r2 * 4.0;
  vec2 uv = vUv + q * r2 * (0.02 * uFear + 0.05 * uHurt) * sin(uTime * 6.0);
  // The middle of the image stays in place as the periphery swims.
  vec2 slip = vec2(0.0);
  if (uDaze > 0.0) {
    slip = vec2(sin(uSwim * 3.4 + q.y * 4.0), cos(uSwim * 2.7 + q.x * 5.0));
    uv += slip * r2 * vec2(0.066, 0.045) * uDaze;
    split += uDaze * r2 * 0.035;
  }
  vec3 c = vec3(texture(tScene, uv + q * split).r, texture(tScene, uv).g, texture(tScene, uv - q * split).b);
  c = listen(c, uv);
  if (uDaze > 0.0) {
    vec2 offset = (slip + vec2(0.52, 0.0)) * vec2(0.044, 0.025) * uDaze;
    vec3 ghost = listen(texture(tScene, uv + offset).rgb, uv + offset) * vec3(0.25, 1.45, 1.18);
    c = mix(c, ghost, 0.36 * uDaze);
  }
  vec4 haze = texture(tHaze, uv);
  c = mix(c, c * haze.a + haze.rgb, uHazeWeight * (1.0 - uEcho));
  c += texture(tBloom, uv).rgb * mix(0.16 * min(1.0, haze.a * 1.5), 0.30, uEcho);
  c *= uExposure;
  // Eyes made for the dark: light on the body washes the whole view out, worst at the edges.
  c = mix(c, vec3(dot(c, vec3(0.3, 0.6, 0.1))), 0.35 * uDazzle) * (1.0 + 1.3 * uDazzle * uDazzle);
  c += vec3(1.0, 0.72, 0.42) * uDazzle * uDazzle * (0.012 + 0.17 * smoothstep(0.05, 0.5, r2));
  float edge = smoothstep(0.16, 0.62, r2 * (1.0 + 0.7 * uFear + 0.5 * uHurt));
  c *= 1.0 - edge * 0.82 * (1.0 - uDazzle) * (1.0 - 0.45 * uNight * (1.0 - uEcho));
  c = film(c);
  if (uMood > 0.0) {
    // A deeper toe, with the cold in the shadows and the warmth in the lights. Every step of it keeps
    // the order of light and dark, which the rules depend on.
    float g = dot(c, vec3(0.3, 0.6, 0.1));
    vec3 deep = mix(c, c * c * (3.0 - 2.0 * c), 0.30) * mix(vec3(0.90, 0.92, 1.24), vec3(1.05, 0.965, 0.91), smoothstep(0.0, 0.30, g));
    c = mix(c, max(mix(vec3(dot(deep, vec3(0.3, 0.6, 0.1))), deep, 1.06), 0.0), uMood * (1.0 - uEcho));
  }
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  c = mix(c, vec3(l), 0.35 * uFear * uFear + uGray);
  c = mix(c, vec3(l * 1.3, l * 0.12, l * 0.10), uHurt * (0.25 + 0.75 * edge));
  if (uSpray > 0.0) {
    // Repellent films over the eyes in green, and runs down in streaks from the edges.
    c = mix(c, vec3(l * 0.35, l * 1.05, l * 0.72), 0.45 * uSpray);
    float column = sin(q.x * 41.0 + 1.3 * sin(q.x * 17.0)) + 0.6 * sin(q.x * 97.0 + 2.0);
    float run = sin(q.y * 7.0 + column * 1.9 + uSwim * 0.9) + 0.5 * sin(q.y * 19.0 - column + uSwim * 1.7);
    float film = smoothstep(0.10, 0.56, r2 + 0.055 * run * smoothstep(0.02, 0.3, r2));
    c = mix(c, vec3(0.012, 0.25, 0.15) * (0.75 + 0.35 * run) + c * 0.35, uSpray * film);
  }
  c += uFlash;
  c = pow(c, vec3(1.0 / 2.2));
  // The depth sliver occupied by your own tools stays in front.
  if (uMarked && texture(tDepth, uv).r > 0.014) c = outline(c, uv);
  c += (hash(gl_FragCoord.xy) - 0.5) * mix(0.028, 0.06, uFear);
  outColor = vec4(c, 1.0);
}`;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.haze = new Pass(HAZE, { ...shared, tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uSteps: { value: 12 } });
    // The alpha channel stores the fraction of the scene still visible through the mist.
    this.mist = new Pass(MIST, { ...this.haze.material.uniforms, uMist: { value: new THREE.Vector4() } }, {
      transparent: true, blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.frustum = new THREE.Frustum();
    this.plume = new THREE.Sphere();
    this.blur = new Pass(BLUR, { tSource: { value: null }, uStep: { value: new THREE.Vector2() } });
    this.down = new Pass(DOWN, { tSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = new Pass(UP, { tSource: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    const signals = {
      tScene: { value: null }, tDepth: this.haze.material.uniforms.tDepth, uSelf: shared.uSelf, uSweep: shared.uSweep,
      uUnproject: this.haze.material.uniforms.uUnproject,
    };
    this.receive = new Pass(RETURNS, signals);
    this.lens = new Pass(LENS, {
      ...signals, tReturns: { value: null }, tHaze: { value: null }, tBloom: { value: null }, uTime: shared.uTime, uEcho: shared.uEcho, uNight: shared.uNight, uMood: shared.uMood,
      tMarks: { value: null }, uMarked: { value: false }, uPull: { value: new THREE.Vector4() },
      uFear: { value: 0 }, uHurt: { value: 0 }, uSpray: { value: 0 }, uDazzle: { value: 0 }, uDaze: { value: 0 }, uSwim: { value: 0 },
      uExposure: { value: 1.25 }, uHazeWeight: { value: 1 }, uFlash: { value: 0 }, uGray: { value: 0 }, uSize: { value: new THREE.Vector2() },
    });
    this.targets = [];
  }
  get passes() { return [this.haze, this.mist, this.blur, this.down, this.up, this.receive, this.lens]; }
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
    this.marks = make(w, h, { type: THREE.UnsignedByteType, samples: Math.min(2, samples) });
    this.returns = make(w / 2, h / 2, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.fog = [make(w / 2, h / 2), make(w / 2, h / 2)];
    this.mips = Array.from({ length: 6 }, (_, i) => make(w / 2 ** (i + 1), h / 2 ** (i + 1)));
    this.haze.material.uniforms.uSteps.value = haze;
    this.lens.material.uniforms.uSize.value.set(w, h);
  }
  render(camera, mists, marks) {
    const { renderer: r } = this;
    this.haze.material.uniforms.tDepth.value = this.scene.depthTexture;
    if (marks) {
      r.setRenderTarget(this.marks);
      r.setClearColor(0, 0);
      r.render(marks, camera);
      r.setClearColor(0, 1);
    }
    const haze = shared.uEcho.value <= 0.95;
    if (!haze) {
      r.setRenderTarget(this.fog[0]);
      r.clear();
    }
    if (haze || shared.uEcho.value > 0) {
      const u = this.haze.material.uniforms;
      u.uUnproject.value.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      if (mists.length) this.frustum.setFromProjectionMatrix(u.uUnproject.value);
      u.uUnproject.value.invert();
    }
    if (haze) {
      this.haze.render(r, this.fog[0]);
      r.autoClear = false;
      for (const m of mists) {
        this.plume.center.set(m.x, 1, m.z);
        this.plume.radius = m.radius + 1;
        if (!this.frustum.intersectsSphere(this.plume)) continue;
        this.mist.material.uniforms.uMist.value.set(m.x, m.z, m.radius, m.age);
        this.mist.render(r, this.fog[0]);
      }
      r.autoClear = true;
      const { width, height } = this.fog[0];
      for (const [i, step] of [[0, [1 / width, 0]], [1, [0, 1 / height]]]) {
        this.blur.material.uniforms.tSource.value = this.fog[i].texture;
        this.blur.material.uniforms.uStep.value.set(...step);
        this.blur.render(r, this.fog[1 - i]);
      }
    }
    this.receive.material.uniforms.tScene.value = this.scene.texture;
    if (shared.uEcho.value > 0) this.receive.render(r, this.returns);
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
    u.uMarked.value = !!marks;
    u.tMarks.value = marks ? this.marks.texture : null;
    u.tReturns.value = this.returns.texture;
    u.tHaze.value = this.fog[0].texture;
    u.tBloom.value = this.mips[0].texture;
    this.lens.render(r, null);
  }
}
