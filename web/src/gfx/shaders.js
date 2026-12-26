// The look of the mine. Everything solid is drawn by one lighting model:
//   - lamps come from volumes baked by the core, one channel per sector, so a blackout is a number;
//   - loose lights (headlamps, flares, cores) stop at rock by walking the core's distance field;
//   - props shade the floor from a map painted once, and whatever moves from casting.js every frame;
//   - a mimic on its legs sees the dark in cold colours, and light and miners in hot ones;
//   - and a set mimic sees none of that, only surfaces that sound has touched.
import * as THREE from 'three';
import { SIZE } from '../core.js';
import { SITES } from './sockets.js';

// Shared by the plate sculpt, its rolled lip and the vessels in the paint.
export const TINTS = [[1, 0.92, 0.8], [0.72, 0.88, 1], [1, 0.74, 0.55], [0.8, 1, 0.82]];
export const VEIN_AXIS = new THREE.Vector3(12.1, 8.1, -16.2);
export const MAX_SPOTS = 6;
export const MAX_POINTS = 10;
export const MAX_PINGS = 24;
export const MAX_BLOBS = 12;
/** The square of floor round the viewer that takes the shadows of moving bodies, in metres and in dots. */
export const CAST = { span: 24, size: 512 };
/** How many other headlamps have a shadow map, and how many flares and cells look round, along how many rays. */
export const SPOT_MAPS = 2, GLOWS = 6, RAYS = 384;
/** The turning lamps over the lift. Their shadow maps come after the headlamps' in the same texture. */
export const SPINNERS = 2;

const vec = (n, make) => Array.from({ length: n }, make);

/** Uniforms every material shares by reference: set once a frame, seen everywhere. */
export const shared = {
  uTime: { value: 0 },
  uEye: { value: new THREE.Vector3() },
  tVolA: { value: null }, tVolB: { value: null }, tVolDir: { value: null },
  uPower: { value: new Float32Array(8) },
  uLampColor: { value: vec(8, () => new THREE.Color()) },
  tCast: { value: null }, uCast: { value: new THREE.Vector3() },
  tSpotShadow: { value: null }, uSpotMatrix: { value: vec(SPOT_MAPS, () => new THREE.Matrix4()) }, uSpotMaps: { value: 0 },
  tGlow: { value: null }, uGlows: { value: 0 },
  tSdf: { value: null }, tFloorAo: { value: null }, tSector: { value: null },
  tGas: { value: null }, uPlant: { value: new THREE.Vector2(-1, -1) },
  tRock: { value: null }, tPanel: { value: null }, tPlate: { value: null }, tWear: { value: null },
  tSinew: { value: null }, tVeins: { value: null },
  uHead: { value: new THREE.Vector3() }, uHeadDir: { value: new THREE.Vector3(0, 0, -1) }, uHeadOn: { value: 0 },
  uHeadMatrix: { value: new THREE.Matrix4() }, tHeadShadow: { value: null },
  uSpotPos: { value: vec(MAX_SPOTS, () => new THREE.Vector4()) }, uSpotDir: { value: vec(MAX_SPOTS, () => new THREE.Vector3()) }, uSpots: { value: 0 },
  uPointPos: { value: vec(MAX_POINTS, () => new THREE.Vector4()) }, uPointColor: { value: vec(MAX_POINTS, () => new THREE.Vector3()) }, uPoints: { value: 0 },
  uBlob: { value: vec(MAX_BLOBS, () => new THREE.Vector4()) },
  uBlobFloor: { value: new Float32Array(MAX_BLOBS) }, uBlobs: { value: 0 },
  uEcho: { value: 0 }, uNight: { value: 0 }, uMood: { value: 1 },
  tHarm: { value: null }, uHarm: { value: new THREE.Vector3() },
  uTry: { value: new THREE.Vector3(1, 1, 1) },
  uBeam: { value: new THREE.Vector3(0.59, 1, 0.71) },
  uSpinPos: { value: vec(SPINNERS, () => new THREE.Vector4()) }, uSpinDir: { value: vec(SPINNERS, () => new THREE.Vector3(0, 0, 1)) },
  uSpinColor: { value: new THREE.Vector3() }, uSpinMatrix: { value: vec(SPINNERS, () => new THREE.Matrix4()) },
  uPing: { value: vec(MAX_PINGS, () => new THREE.Vector4()) }, uPingColor: { value: vec(MAX_PINGS, () => new THREE.Vector4()) }, uPings: { value: 0 },
  uSelf: { value: new THREE.Vector3() },
  uSweep: { value: new THREE.Vector4() },
};

const f = (x) => Number(x).toFixed(4);

/** Sampling the baked volumes and the distance field. Also used by the haze pass. */
export const LIGHT_GLSL = /* glsl */ `
uniform sampler3D tVolA, tVolB, tVolDir;
uniform float uPower[8];
uniform vec3 uLampColor[8];
uniform sampler2D tSdf;
const vec3 VOLUME = vec3(${f(SIZE.width)}, ${f(SIZE.ty * SIZE.layer)}, ${f(SIZE.depth)});

// hid is how much a prop keeps from this spot: of one region's lamps, of the emergency lamps, and
// which region. Taken from that light alone, so a shadow goes out with its lamp.
vec3 lampLight(vec3 p, vec3 hid) {
  vec3 q = p / VOLUME;
  vec4 a = texture(tVolA, q), b = texture(tVolB, q);
  a *= a * ${f(SIZE.peak)}; b *= b * ${f(SIZE.peak)};
  if (hid.x + hid.y > 0.0) {
    a *= 1.0 - hid.x * vec4(equal(ivec4(hid.z), ivec4(0, 1, 2, 3)));
    b *= 1.0 - vec4(hid.x * vec2(equal(ivec2(hid.z), ivec2(4, 5))), hid.y, 0.0);
  }
  vec3 c = a.x * uPower[0] * uLampColor[0] + a.y * uPower[1] * uLampColor[1] + a.z * uPower[2] * uLampColor[2] + a.w * uPower[3] * uLampColor[3]
       + b.x * uPower[4] * uLampColor[4] + b.y * uPower[5] * uLampColor[5] + b.z * uPower[6] * uLampColor[6] + b.w * uPower[7] * uLampColor[7];
  // Lamps make pools, with real dark between them.
  float l = max(c.r, max(c.g, c.b));
  // The volumes stop at the roof. Nothing they hold reaches up the hoistway.
  return c * (1.25 * l / (l + 0.34)) * (1.0 - smoothstep(6.3, 9.0, p.y));
}

vec3 lampLight(vec3 p) { return lampLight(p, vec3(0.0)); }

// Everything that is only for atmosphere. A hunter reads light for its life, so it sees none of it.
uniform float uMood;

// The lamps as a frightened eye takes them: deeper colour, and more dark between the pools. A
// brighter spot always stays the brighter one, because the rules go by the same light.
vec3 moodLight(vec3 p, vec3 hid) {
  vec3 c = lampLight(p, hid);
  float l = max(c.r, max(c.g, c.b));
  return mix(c, max(mix(vec3(l), c, 1.18), 0.0) * mix(0.78, 1.08, smoothstep(0.05, 1.05, l)), uMood);
}

vec3 moodLight(vec3 p) { return moodLight(p, vec3(0.0)); }

// Soft shadow from rock, walking the distance field from the light to the surface.
float rockShadow(vec2 from, vec2 to) {
  vec2 d = to - from;
  float len = length(d);
  d /= max(len, 1e-3);
  float t = 0.15, open = 1.0;
  for (int i = 0; i < 16; i++) {
    if (t > len - 0.35) break;
    float h = textureLod(tSdf, (from + d * t) / VOLUME.xz, 0.0).r;
    if (h < 0.0) return 0.0;
    open = min(open, 5.0 * h / t + 0.05);
    t += max(h * 0.95, 0.14);
  }
  return clamp(open, 0.0, 1.0);
}

uniform vec3 uHead, uHeadDir;
uniform float uHeadOn;
uniform mat4 uHeadMatrix;
uniform sampler2D tHeadShadow;
// Width, reach and brightness, as the test bed turns them. In a match they are LAMP_WIDTH, 1 and
// LAMP_POWER, as in core/src/tuning.rs.
uniform vec3 uBeam;

float beam(vec3 from, vec3 dir, vec3 p) {
  vec3 d = p - from;
  float len = length(d);
  float c = 1.0 - (1.0 - dot(d / max(len, 1e-3), dir)) / (uBeam.x * uBeam.x);
  len /= uBeam.y;
  // The rules burn a hunter by this same curve: beam in core/src/light.rs.
  float cone = smoothstep(0.885, 0.975, c) + 0.25 * smoothstep(0.988, 0.9995, c) + 0.05 * smoothstep(0.70, 0.90, c);
  // Real lamps blind you up close. This one is kinder.
  float fade = (1.0 - smoothstep(5.0, 15.0, len)) * (0.36 + 0.64 * smoothstep(0.5, 3.5, len));
  return uBeam.z * cone * fade / (1.0 + len * len * 0.035);
}

// The rotating beacons over the lift. The mirror in one throws an upright blade of light, narrow from side to side
// and tall enough to run from the floor to the roof. In w, how far one is lit. A direction has its level part at length 1.
uniform vec4 uSpinPos[${SPINNERS}];
uniform vec3 uSpinDir[${SPINNERS}];
uniform vec3 uSpinColor;
uniform mat4 uSpinMatrix[${SPINNERS}];
float sweep(int i, vec3 p) {
  if (uSpinPos[i].w <= 0.0) return 0.0;
  vec3 d = p - uSpinPos[i].xyz;
  float len = length(d);
  if (len > 27.0) return 0.0;
  float level = max(length(d.xz), 1e-3), c = dot(d.xz, uSpinDir[i].xz) / level, rise = d.y / level - uSpinDir[i].y;
  float blade = (smoothstep(0.925, 0.990, c) + 0.8 * smoothstep(0.988, 0.9994, c)) * exp(-1.5 * rise * rise);
  return blade > 0.002 ? uSpinPos[i].w * blade * (1.0 - smoothstep(14.0, 27.0, len)) / (1.0 + len * len * 0.012) : 0.0;
}

float headShadow(vec3 p, float bias) {
  vec4 q = uHeadMatrix * vec4(p, 1.0);
  if (q.w <= 0.0) return 0.0;
  vec3 s = q.xyz / q.w * 0.5 + 0.5;
  if (any(lessThan(s.xy, vec2(0.0))) || any(greaterThan(s.xy, vec2(1.0)))) return 1.0;
  float lit = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
    lit += step(s.z - bias, textureLod(tHeadShadow, s.xy + vec2(x, y) / 1024.0, 0.0).r);
  return lit / 9.0;
}
`;

// Measure from the disguise, even when the chase camera is against a wall.
export const ECHO_GLSL = /* glsl */ `
uniform vec3 uSelf;
uniform vec4 uSweep;
float echoLoss(vec3 point) {
  float loss = smoothstep(2.7, 14.5, distance(point.xz, uSelf.xz));
  // A deliberate pulse resolves more of a shape for a moment after the
  // front reaches it. The improvement recedes with the same moving wave.
  float radial = distance(point.xz, uSweep.xy);
  float behind = uSweep.z - radial;
  float since = behind / max(uSweep.w, 1.0);
  float focus = smoothstep(-0.014, 0.15, since) * (1.0 - smoothstep(0.155, 0.59, since));
  focus *= 1.0 - smoothstep(uSweep.w - 0.5, uSweep.w + 0.1, radial);
  return loss * (1.0 - 0.86 * focus);
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler3D;
${LIGHT_GLSL}
${ECHO_GLSL}
uniform float uTime;
uniform vec3 uEye;
uniform sampler2D tFloorAo, tSector, tRock, tPanel, tPlate, tWear;
uniform vec4 uSpotPos[${MAX_SPOTS}];
uniform vec3 uSpotDir[${MAX_SPOTS}];
uniform int uSpots;
uniform vec4 uPointPos[${MAX_POINTS}];
uniform vec3 uPointColor[${MAX_POINTS}];
uniform int uPoints;
uniform vec4 uBlob[${MAX_BLOBS}];
uniform float uBlobFloor[${MAX_BLOBS}];
uniform int uBlobs;
uniform float uEcho, uNight;
// Shadows that move, all drawn by casting.js.
uniform sampler2D tCast, tSpotShadow;
uniform highp sampler2D tGlow;
uniform vec3 uCast;
uniform mat4 uSpotMatrix[${SPOT_MAPS}];
uniform int uSpotMaps, uGlows;
// What a hunter standing there would feel, told by whoever runs the match: Harm in core/src/harm.rs.
// The middle of the square it covers, and whether there is one.
uniform sampler2D tHarm;
uniform vec3 uHarm;
// Looks still being settled, turned by the test bed and 1 in a match: how deep a prop's lamp shadow
// is, how far a hunter sees harmless orange go pale, and how brightly a hunter's own skin glows.
uniform vec3 uTry;
uniform vec4 uPing[${MAX_PINGS}];
uniform vec4 uPingColor[${MAX_PINGS}];
uniform int uPings;

in vec3 vWorld;
in vec3 vNormal;
out vec4 outColor;

struct Surface { vec3 albedo; vec3 normal; float metal; float rough; float ao; vec3 glow; };

float floorContact() {
  float ao = 1.0 - texture(tFloorAo, vWorld.xz / VOLUME.xz).r;
  for (int i = 0; i < uBlobs; i++) {
    if (abs(uBlobFloor[i] - vWorld.y) > 0.3) continue;
    float d = distance(vWorld.xz, uBlob[i].xy) / uBlob[i].z;
    ao *= 1.0 - uBlob[i].w * (1.0 - smoothstep(0.35, 1.0, d));
  }
  return ao;
}

float mapShadow(mat4 seen, int i, vec3 p) {
  vec4 q = seen * vec4(p, 1.0);
  if (q.w <= 0.0) return 1.0;
  vec3 s = q.xyz / q.w * 0.5 + 0.5;
  if (any(lessThan(s.xy, vec2(0.004))) || any(greaterThan(s.xy, vec2(0.996)))) return 1.0;
  float lit = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 at = s.xy + vec2(k & 1, k >> 1) / 400.0 - 0.00125;
    lit += step(s.z - 0.0006, textureLod(tSpotShadow, vec2((at.x + float(i)) / ${f(SPOT_MAPS + SPINNERS)}, at.y), 0.0).r);
  }
  return lit * 0.25;
}

// One ray out from a flare or a cell: whether something on it stands between the two.
float glowRay(int row, int ray, float len, float climb) {
  ray = (ray + ${2 * RAYS}) % ${RAYS};
  vec4 low = texelFetch(tGlow, ivec2(ray, row * 2), 0), held = texelFetch(tGlow, ivec2(ray, row * 2 + 1), 0);
  vec2 stands = step(low.xz, vec2(len)) * smoothstep(-0.03, 0.03, low.yw - climb);
  float over = step(held.x, len) * smoothstep(-0.03, 0.03, climb - held.y) * smoothstep(-0.03, 0.03, held.z - climb);
  return max(max(stands.x, stands.y), over);
}
float glowShadow(int i, vec3 from, vec3 to) {
  vec3 d = to - from;
  float len = max(length(d.xz), 0.01), ray = atan(d.z, d.x) * ${f(RAYS / 2 / Math.PI)} - 0.5, first = floor(ray);
  return 1.0 - 0.94 * mix(glowRay(i, int(first), len, d.y / len), glowRay(i, int(first) + 1, len, d.y / len), ray - first);
}

vec3 lit(Surface s, vec3 V, vec3 L, vec3 light) {
  float nl = max(dot(s.normal, L), 0.0);
  if (nl <= 0.0) return vec3(0.0);
  vec3 H = normalize(V + L);
  float a = max(s.rough * s.rough, 0.02), nh = max(dot(s.normal, H), 0.0), d = nh * nh * (a * a - 1.0) + 1.0;
  float spec = min(a * a / (3.14159 * d * d), 40.0) * 0.25 / max(0.1, mix(nl, 1.0, 0.5));
  vec3 f0 = mix(vec3(0.04), s.albedo, s.metal);
  vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  return light * nl * (s.albedo * (1.0 - s.metal * 0.85) + spec * fresnel);
}

// How much light reaches this very point, whatever its colour does with it: from loose lights, all
// that looks as if it stings, and what the eye takes for lamplight.
float fallen = 0.0, harsh = 0.0, plain = 0.0;
// Set for the floor. What the props around it keep from it, as lampLight takes it.
vec3 hid = vec3(0.0);

vec3 shade(Surface s) {
  // Smoothed edges read a little past the end of a shape, where a colour can fall below nothing.
  s.albedo = max(s.albedo, 0.0);
  vec3 V = normalize(uEye - vWorld);
  // The lamps: a colour from the volumes, and one direction to give surfaces their shape.
  vec3 at = vWorld + s.normal * 0.28;
  vec3 lamp = moodLight(at, hid);
  vec3 dir = texture(tVolDir, at / VOLUME).xyz * 2.0 - 1.0;
  float focus = clamp(length(dir), 0.0, 1.0);
  dir /= max(focus, 1e-3);
  harsh = plain = max(lamp.r, max(lamp.g, lamp.b));
  float wrap = mix(0.9, max(dot(s.normal, dir) * 0.75 + 0.25, 0.0) * 1.35, focus);
  vec3 c = s.albedo * (1.0 - s.metal * 0.6) * lamp * wrap * s.ao;
  c += lit(s, V, dir, lamp * focus * s.ao) * 0.55;
  // The faintest fill, so that black is never quite a flat screen.
  c += s.albedo * mix(vec3(0.0035, 0.004, 0.0055), vec3(0.004, 0.0075, 0.0135), uMood) * s.ao;

  if (uHeadOn > 0.0) {
    vec3 L = normalize(uHead - vWorld);
    float b = beam(uHead, uHeadDir, vWorld);
    // A surface turned away from a light needs no shadow from it.
    // Eyes adapt to a wall in your face, so it does not bleach and the dark beyond stays dark.
    float power = 2.3 * mix(1.0, mix(0.52, 1.12, smoothstep(1.0, 7.0, distance(uHead, vWorld))), uMood);
    if (b > 0.001 && dot(s.normal, L) > 0.0) c += lit(s, V, L, vec3(1.0, 0.95, 0.84) * power * b * uHeadOn * headShadow(vWorld + s.normal * 0.03, 0.0006)) * mix(1.0, s.ao, 0.5);
  }
  // The same goes for loose lights, except that a mimic sees the heat of light on either side.
  bool sees = uNight > 0.004;
  for (int i = 0; i < uSpots; i++) {
    float b = beam(uSpotPos[i].xyz, uSpotDir[i], vWorld) * uSpotPos[i].w;
    if (b > 0.004 && (sees || dot(s.normal, uSpotPos[i].xyz - vWorld) > 0.0)) {
      b *= rockShadow(uSpotPos[i].xz, vWorld.xz);
      if (i < uSpotMaps) b *= mapShadow(uSpotMatrix[i], i, vWorld + s.normal * 0.03);
      harsh += 1.6 * b;
      plain += 2.3 * b * max(dot(s.normal, normalize(uSpotPos[i].xyz - vWorld)), 0.0);
      c += lit(s, V, normalize(uSpotPos[i].xyz - vWorld), vec3(0.92, 0.96, 1.0) * 2.3 * b) * s.ao;
    }
  }
  for (int i = 0; i < uPoints; i++) {
    vec3 d = uPointPos[i].xyz - vWorld;
    float r = uPointPos[i].w, q = dot(d, d) / (r * r);
    if (q < 1.0 && (sees || dot(s.normal, d) > 0.0)) {
      vec3 glow = uPointColor[i] * (1.0 - q) * (1.0 - q) / (1.0 + dot(d, d) * 0.6) * rockShadow(uPointPos[i].xz, vWorld.xz);
      if (i < uGlows) glow *= glowShadow(i, uPointPos[i].xyz, vWorld);
      // A flare stings. Cores and the hive's own light only fill the dark.
      fallen += max(glow.r, max(glow.g, glow.b));
      harsh += max(glow.r - glow.b, 0.0);
      plain += max(glow.r - glow.b, 0.0);
      c += lit(s, V, normalize(d), glow) * s.ao;
    }
  }
  float slick = uMood * smoothstep(0.35, 0.7, 1.0 - s.rough);
  if (slick > 0.0) {
    // The room in a damp floor or a bare edge: the lamps once more, from where the ray would land.
    vec3 R = reflect(-V, s.normal);
    float t = min((R.y > 0.0 ? 2.75 - vWorld.y : vWorld.y + 0.1) / max(abs(R.y), 0.02), 5.0);
    vec3 f0 = mix(vec3(0.04), s.albedo * 1.6, s.metal);
    vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(s.normal, V), 0.0, 1.0), 5.0);
    vec3 lamps = moodLight(vWorld + s.normal * 0.3 + R * max(t, 0.4));
    float l = max(lamps.r, max(lamps.g, lamps.b));
    vec3 glint = lamps * fresnel * slick * 2.0 * s.ao / (1.0 + 7.0 * l * l);
    // A miner reads the light by the ground, so there a glint lends all its colour and little of its
    // brightness. A puddle in the dark must not pass for a lit place.
    const vec3 EYE = vec3(0.3, 0.6, 0.1);
    float most = mix(4.0, 1.4, max(s.normal.y, 0.0)) * max(dot(c, EYE), 0.0);
    c += glint;
    c *= min(1.0, most / max(dot(c, EYE), 1e-5));
  }
  return c + s.glow;
}

// What the turning lamps add. Kept apart from the rest, because it does no harm and must not look as if it did.
vec3 spun(Surface s) {
  vec3 c = vec3(0.0), V = normalize(uEye - vWorld);
  for (int i = 0; i < ${SPINNERS}; i++) {
    vec3 d = uSpinPos[i].xyz - vWorld;
    if (dot(s.normal, d) <= 0.0) continue;
    float b = sweep(i, vWorld);
    if (b > 0.002) b *= mapShadow(uSpinMatrix[i], ${SPOT_MAPS} + i, vWorld + s.normal * 0.03);
    // The whole dome glows, so whatever is round it is always a little red.
    b += uSpinPos[i].w * 0.24 / (1.0 + 2.4 * dot(d, d));
    if (b > 0.002) c += lit(s, V, normalize(d), uSpinColor * b * rockShadow(uSpinPos[i].xz, vWorld.xz)) * mix(1.0, s.ao, 0.5);
  }
  return c;
}

float line(float x) {
  float w = fwidth(x) * 1.2;
  float d = abs(fract(x - 0.5) - 0.5);
  return 1.0 - smoothstep(0.0, max(w, 0.02), d);
}

// Set for miners. Both of a mimic's senses pick them out by their warmth.
float warm = 0.0;

// What a set mimic perceives: contours, lit by the sounds passing over them.
vec3 echo(vec3 n) {
  float loss = echoLoss(vWorld);
  vec3 g = vWorld * vec3(2.0, 2.5, 2.0);
  vec3 use = 1.0 - smoothstep(0.55, 0.9, abs(n));
  float mesh = max(max(line(g.x) * use.x, line(g.y) * use.y), line(g.z) * use.z);
  float rim = pow(max(1.0 - abs(dot(n, normalize(uEye - vWorld))), 0.0), 3.0);
  float form = mix(0.10 + 0.75 * mesh + 0.55 * rim, 0.17 + 0.25 * rim, loss);
  vec3 c = vec3(0.0);
  for (int i = 0; i < uPings; i++) {
    float d = distance(vWorld, vec3(uPing[i].x, 0.6, uPing[i].y));
    float behind = uPing[i].z - d;
    float arrival = smoothstep(-0.35, 0.0, behind);
    float wave = arrival * exp(-max(behind, 0.0) * uPingColor[i].w);
    float front = arrival * (1.0 - smoothstep(0.0, max(0.35, 0.1 / uPingColor[i].w) + 0.8 * loss, behind));
    c += uPingColor[i].rgb * uPing[i].w * (wave * form + front * (0.55 - 0.32 * loss));
  }
  if (warm > 0.0 && uSweep.w > 0.0) {
    // Walls pass a pulse on. A body rings with it for a moment, to whoever sent it.
    float d = distance(vWorld.xz, uSweep.xy), since = (uSweep.z - d) / uSweep.w;
    float ring = smoothstep(0.0, 0.03, since) * (1.0 - smoothstep(0.25, 1.0, since)) * (1.0 - smoothstep(uSweep.w - 1.0, uSweep.w, d));
    c += vec3(1.1, 0.40, 0.17) * ring * (0.35 + 0.9 * form);
  }
  float near = exp(-pow(distance(vWorld, uSelf) / 1.7, 2.0));
  return c + vec3(0.16, 0.10, 0.24) * form * near;
}

// What a mimic on its legs makes of the dark: a cold picture of the room, clear as far as its eyes
// have opened. Light is what burns it, so light is what looks hot, by as much as it would hurt.
// Shapes only, never a pattern laid over them. The grid belongs to hearing.
vec3 night(vec3 c, Surface s) {
  // The rule itself, a little steeper so that a small harm still shows. Beyond the square that was
  // told, the light on this very point stands in for it.
  vec2 off = abs(vWorld.xz - uHarm.xy);
  float told = uHarm.z * (1.0 - smoothstep(8.5, 11.5, max(off.x, off.y)));
  float rule = 1.0 - pow(1.0 - min(textureLod(tHarm, (vWorld.xz + s.normal.xz * 0.25) / VOLUME.xz, 0.0).r, 0.999), 1.82);
  float sting = mix(1.0 - exp(-2.0 * harsh), rule, told), dark = (1.0 - sting) * exp(-3.4 * fallen), away = distance(vWorld, uSelf);
  // A body crosses light that never touches the floor, and some orange light does no harm at all. So
  // ground is as bright as the rule has it, and only that much warms it. Miners keep their colours.
  float level = -log(1.0 - rule) / 2.0, ground = told * (1.0 - warm) * mix(0.3, 0.9, max(s.normal.y, 0.0));
  c -= s.glow;
  float soft = max(fallen - plain, 0.0);
  c = mix(c, c * soft / (soft + plain + 0.02) + s.albedo * (1.0 - s.metal * 0.6) * mix(1.0, s.ao, 0.4) * level, ground);
  float l = max(dot(c, vec3(0.3, 0.6, 0.1)), 0.0);
  c = mix(c, l * vec3(0.86, 1.03, 1.24), 0.85 * uTry.y * told * (1.0 - warm) * (1.0 - sting) * smoothstep(0.0, 0.4, (c.r - c.b) / max(c.r, 1e-4)));
  float heat = l * (1.0 + 0.9 * sting);
  // It burns whether or not the eyes are open, so the heat never quite leaves the picture.
  // The lens pales what is bright, so the hue has to deepen with the harm or the worst looks mildest.
  vec3 hot = mix(mix(vec3(1.9, 0.62, 0.16), vec3(1.35, 0.98, 0.58), smoothstep(0.05, 0.6, heat)), mix(vec3(1.30, 0.93, 0.70), vec3(2.15, 0.58, 0.03), sting * sting), told);
  c = mix(c, heat * hot, mix(0.8 * uNight * sting, pow(sting, 0.8) * (0.8 + 0.15 * uNight), told)) + s.glow;
  float power = uNight * exp(-pow(away / mix(3.5, 22.0, uNight), 2.0));
  if (power < 0.004) return c;
  // The eyes throw their own light, so whatever is near and faces them is clearest.
  float facing = min(abs(dot(s.normal, normalize(uEye - vWorld))), 1.0);
  // Wet skin can work out a shade darker than black.
  float tone = max(dot(s.albedo, vec3(0.3, 0.6, 0.1)), 0.0);
  float form = (0.12 + 0.62 * facing * facing + 0.26 * max(s.normal.y, 0.0)) * s.ao * (0.08 + 1.2 * sqrt(tone));
  float value = form * (0.22 + 0.95 / (1.0 + away * away * 0.028));
  vec3 cold = mix(vec3(0.004, 0.006, 0.022), vec3(0.010, 0.080, 0.105), smoothstep(0.0, 0.36, value));
  cold = mix(cold, vec3(0.13, 0.50, 0.40), smoothstep(0.30, 1.05, value));
  float rim = pow(1.0 - facing, 3.0);
  cold += vec3(0.012, 0.095, 0.10) * rim * s.ao;
  vec3 body = mix(vec3(0.10, 0.012, 0.008), vec3(0.85, 0.30, 0.075), smoothstep(0.04, 0.75, form)) + vec3(0.75, 0.21, 0.05) * rim;
  // Going from dark to light a surface turns from cold to hot and only ever gets brighter, so there
  // is no dim ring round a pool of light to mistake for shelter.
  vec3 ember = 1.8 * dot(cold, vec3(0.3, 0.6, 0.1)) * vec3(1.9, 0.62, 0.16);
  vec3 sight = mix(cold * dark + ember * sting, body * dark, warm);
  // A sound close by crosses the room as one clean ring.
  for (int i = 0; i < uPings; i++) {
    float behind = uPing[i].z - distance(vWorld, vec3(uPing[i].x, 0.6, uPing[i].y));
    float front = smoothstep(-0.35, 0.0, behind) * (1.0 - smoothstep(0.0, max(0.7, 0.1 / uPingColor[i].w), behind));
    sight += uPingColor[i].rgb * uPing[i].w * front * (0.06 + 0.45 * form);
  }
  return c + sight * power;
}

vec4 finish(Surface s) {
  vec3 c = uEcho < 0.999 ? shade(s) : vec3(0.0);
  if (uNight + uHarm.z > 0.004 && uEcho < 0.999) c = night(c, s);
  if (uSpinPos[0].w > 0.0 && uEcho < 0.999) c += spun(s);
  if (uEcho > 0.001) c = mix(c, echo(s.normal), uEcho);
  return vec4(c, 1.0);
}
`;

// ---- The mine itself ----

const WORLD_VERTEX = /* glsl */ `
precision highp float;
uniform mat4 viewMatrix, projectionMatrix;
in vec3 position;
in vec3 normal;
in vec4 info;
out vec3 vWorld;
out vec3 vNormal;
out vec4 vInfo;
void main() {
  vWorld = position; vNormal = normal; vInfo = info;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const WORLD_FRAGMENT = FRAGMENT + /* glsl */ `
in vec4 vInfo;
uniform sampler2D tGas;
uniform vec2 uPlant;

// How far one pixel reaches. Taken before any branch, where every graphics card agrees on it.
vec3 stepX, stepY;

// A texture stores its normal in xy, its cavity in z and its wear in w.
// Most of the mine faces one way, so leave out the projections that would add next to nothing.
vec4 triplanar(sampler2D t, float scale, vec3 N, inout vec3 n, float bump) {
  vec3 w = pow(abs(N), vec3(5.0));
  w = max(w / (w.x + w.y + w.z) - 0.03, 0.0);
  w /= w.x + w.y + w.z;
  vec3 p = vWorld * scale, dx = stepX * scale, dy = stepY * scale;
  vec4 sum = vec4(0.0);
  if (w.x > 0.0) { vec4 s = textureGrad(t, p.zy, dx.zy, dy.zy); n.zy += (s.xy * 2.0 - 1.0) * bump * w.x; sum += s * w.x; }
  if (w.y > 0.0) { vec4 s = textureGrad(t, p.xz, dx.xz, dy.xz); n.xz += (s.xy * 2.0 - 1.0) * bump * w.y; sum += s * w.y; }
  if (w.z > 0.0) { vec4 s = textureGrad(t, p.xy, dx.xy, dy.xy); n.xy += (s.xy * 2.0 - 1.0) * bump * w.z; sum += s * w.z; }
  return sum;
}

void main() {
  stepX = dFdx(vWorld); stepY = dFdy(vWorld);
  vec3 N = normalize(vNormal);
  float surface = vInfo.x, rock = smoothstep(0.35, 0.65, vInfo.y);
  Surface s;
  s.glow = vec3(0.0);
  vec3 tint = texture(tSector, vWorld.xz / VOLUME.xz).rgb;

  vec3 nr = N, nb = N;
  vec4 r = vec4(0.5), r2 = vec4(0.5);
  if (rock > 0.0) { r = triplanar(tRock, 0.21, N, nr, 2.6); r2 = triplanar(tRock, 0.83, N, nr, 1.5); }
  float strata = 0.5 + 0.5 * sin(vWorld.y * 5.0 + r.w * 7.0 + vWorld.x * 0.3);
  vec3 rockColor = mix(vec3(0.125, 0.105, 0.095), vec3(0.27, 0.215, 0.175), r.w * 0.75 + r2.w * 0.25) * (0.82 + 0.25 * strata) * (0.45 + 0.75 * r.z);
  // Flecks of richium in the rock catch the light.
  float fleck = smoothstep(0.93, 0.97, r2.w * r.w * 1.35);

  vec3 built = vec3(0.0);
  float metal = 0.0, rough = 1.0, cavity = 1.0;
  if (rock >= 1.0) {
    // Bare rock, with nothing built on it.
  } else if (surface < 0.5) {
    vec4 p = triplanar(tPlate, 0.5, N, nb, 1.6);
    built = mix(vec3(0.12, 0.125, 0.135), vec3(0.21, 0.21, 0.215), p.w) * (0.35 + 0.75 * p.z);
    metal = 0.55; rough = 0.42 + 0.35 * p.w; cavity = p.z;
    // The deck sweats in patches, worst in its own seams.
    float damp = uMood * (1.0 - smoothstep(0.30, 0.50, textureLod(tWear, vWorld.xz * 0.055, 2.0).w + 0.22 * (p.z - 0.6)));
    rough = mix(rough, 0.13, damp); metal *= 1.0 - damp; built *= 1.0 - 0.36 * damp; nb = normalize(mix(nb, N, 0.75 * damp));
  } else {
    vec4 p = triplanar(tPanel, 0.4, N, nb, 1.6);
    vec3 paint = mix(vec3(0.20, 0.205, 0.21), vec3(0.31, 0.31, 0.30), p.w);
    if (surface < 1.5) {
      // A band in the sector's colour at hand height, for finding your way by headlamp.
      float band = smoothstep(1.02, 1.05, vWorld.y) * (1.0 - smoothstep(1.30, 1.33, vWorld.y));
      float chip = smoothstep(0.28, 0.42, p.w);
      paint = mix(paint, tint * 0.75, band * chip);
      paint *= mix(0.55, 1.0, smoothstep(0.0, 0.9, vWorld.y + p.w * 0.5));
    } else paint *= 0.62;
    built = paint * (0.35 + 0.75 * p.z);
    metal = 0.25; rough = 0.55 + 0.3 * p.w; cavity = p.z;
  }
  s.albedo = mix(built, rockColor, rock) + rock * fleck * vec3(0.5, 0.34, 0.08);
  s.normal = normalize(mix(nb, nr, rock));
  s.metal = mix(metal, fleck, rock);
  s.rough = mix(rough, mix(0.88, 0.3, fleck), rock);

  float corner = surface > 0.5 && surface < 1.5
    ? mix(0.42, 1.0, smoothstep(0.0, 0.7, vWorld.y))
    : mix(0.4, 1.0, smoothstep(0.0, 1.0, vInfo.z));
  s.ao = corner * mix(mix(cavity, r.z, rock), 1.0, 0.55);
  if (surface < 0.5) {
    s.ao *= floorContact();
    // The region is a number and must not be blended between dots.
    vec2 at = (vWorld.xz - uCast.xy) / ${f(CAST.span)} + 0.5, moving = vec2(0.0);
    if (uCast.z > 0.0 && all(lessThan(abs(at - 0.5), vec2(0.5)))) moving = textureLod(tCast, at, 0.0).rg;
    if (uMood > 0.0) hid = vec3(min(uMood * uTry.x * max(textureLod(tFloorAo, vWorld.xz / VOLUME.xz, 0.0).gb, moving), 1.0), floor(texelFetch(tFloorAo, ivec2(vWorld.xz * 10.0), 0).a * 255.0 + 0.5));
  }
  if (uMood > 0.0) {
    // Light gathers in the open and thins out where two walls meet, or a wall and the floor.
    bool wall = surface > 0.5 && surface < 1.5;
    float open = textureLod(tSdf, (vWorld.xz + (wall ? N.xz * 0.8 : vec2(0.0))) / VOLUME.xz, 0.0).r;
    s.ao *= mix(1.0, wall ? mix(0.40, 1.0, clamp(open / 0.8, 0.0, 1.0)) : mix(0.55, 1.0, smoothstep(0.0, 0.9, open)), uMood);
    // What stands against a wall darkens the foot of it.
    if (wall) s.ao *= 1.0 - 0.7 * uMood * textureLod(tFloorAo, (vWorld.xz + N.xz * 0.14) / VOLUME.xz, 0.0).r * (1.0 - smoothstep(0.3, 1.2, vWorld.y));
  }
  outColor = finish(s);
  if (uMood == 0.0 && surface < 0.5) {
    // The hive feels the boundary on the ground. A thin, broken edge
    // keeps the lamp colours legible. Only the planter sees the bud site.
    // The edge of a burst pipe's spray is green, and it stings.
    vec2 level = textureLod(tGas, vWorld.xz / VOLUME.xz, 0.0).rg;
    vec2 lip = smoothstep(vec2(0.008), vec2(0.05), level) * (1.0 - smoothstep(vec2(0.055), vec2(0.095), level));
    float pulse = 0.6 + 0.4 * sin(uTime * 1.8 + 0.4 * vWorld.x + 1.6 * vWorld.z);
    outColor.rgb += (vec3(0.042, 0.008, 0.095) * lip.r + vec3(0.012, 0.15, 0.055) * lip.g) * pulse * (1.0 - uEcho);
    if (uPlant.x >= 0.0) {
      vec2 r = vWorld.xz - uPlant;
      float d = length(r);
      float bud = 1.0 - smoothstep(0.055, 0.095, d);
      float rim = 1.0 - smoothstep(0.014, 0.047, abs(d - 0.34 - 0.017 * sin(4.0 * uTime)));
      float gaps = smoothstep(-0.72, -0.6, cos(3.0 * atan(r.y, r.x)));
      outColor.rgb += vec3(0.10, 0.64, 0.42) * (bud + rim * gaps);
    }
  }
}`;

// ---- Props, people, fixtures and the hive ----

const OBJECT_VERTEX = /* glsl */ `
precision highp float;
uniform mat4 viewMatrix, projectionMatrix, modelMatrix;
uniform float uTime;
in vec3 position;
in vec3 normal;
in vec3 color;
in vec4 mat;
#ifdef INSTANCED
in mat4 instanceMatrix;
in vec4 state;
#else
uniform float uOpen;
#endif
#ifdef HINGED
in vec4 hinge;
#endif
#ifdef LIVING
in vec3 pattern;
out vec3 vPattern;
#endif
#ifdef SHELL
in float growth;
in vec3 intact;
in vec2 depthToSeam;
out vec2 vSeam;
out float vGrowth;
#endif
out vec3 vWorld;
out vec3 vNormal;
out vec3 vObject;
out vec3 vObjectNormal;
// Kept inside the triangle. At the edge of a thin limb they would otherwise be read far outside it, and flare.
centroid out vec3 vColor;
centroid out vec4 vMat;
out vec4 vState;
void main() {
  vec3 p = position, n = normal;
#ifdef SHELL
  vGrowth = growth;
  vSeam = depthToSeam;
#endif
#ifdef INSTANCED
  float opened = state.y;
#else
  float opened = uOpen;
#endif
#ifdef HINGED
  if (opened > 0.0 && hinge.x > 0.5) {
    float t = hinge.w * opened, c = cos(t), s = sin(t);
    if (hinge.x < 1.5) {
      vec2 q = p.yz - hinge.yz;
      p.yz = hinge.yz + vec2(q.x * c + q.y * s, q.y * c - q.x * s);
      n.yz = vec2(n.y * c + n.z * s, n.z * c - n.y * s);
    } else if (hinge.x < 2.5) {
      vec2 q = p.xz - hinge.yz;
      p.xz = hinge.yz + vec2(q.x * c - q.y * s, q.y * c + q.x * s);
      n.xz = vec2(n.x * c - n.z * s, n.z * c + n.x * s);
    } else if (hinge.x < 3.5) p.z += t;
    else if (hinge.x < 4.5) p = mix(p, vec3(0.0, hinge.y, 0.0), opened);
    else {
      // Face of the pressure gauge.
      mat2 turn = mat2(c, s, -s, c);
      p.xy = hinge.yz + turn * (p.xy - hinge.yz);
      n.xy = turn * n.xy;
    }
  }
#endif
#ifdef INSTANCED
  mat4 m = modelMatrix * instanceMatrix;
  vState = state;
  // A shiver, whether a mimic made it or a frightened mind did.
  float shake = state.w;
  p.xz *= 1.0 + shake * 0.035 * sin(uTime * 47.0 + position.y * 9.0);
  p.y *= 1.0 + shake * 0.05 * sin(uTime * 39.0);
#else
  mat4 m = modelMatrix;
  vState = vec4(0.0);
#endif
  vec4 w = m * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(m) * n;
  vObject = position; vObjectNormal = normal; vColor = color; vMat = mat;
#ifdef LIVING
  vPattern = pattern;
#endif
#ifdef SHELL
  vObject = intact;
#endif
  gl_Position = projectionMatrix * viewMatrix * w;
#ifdef IN_HAND
  // Held things draw in a sliver at the front of the depth range, so walls never cut into them.
  gl_Position.z = (gl_Position.z / gl_Position.w * 0.01 - 0.985) * gl_Position.w;
#endif
}`;

const OBJECT_FRAGMENT = FRAGMENT + /* glsl */ `
#ifdef DOME
// The red glass of a beacon. Nothing is modelled inside it. The line of sight is bent by the ribs of the glass and
// followed to a curved mirror and off it again, to see whether it ends at the bulb. The mirror goes round behind the
// bulb, which is the middle of the dome, so a bright patch runs across the glass and flares as it comes to face you.
const float MIRROR = 0.136;
void dome(inout Surface s) {
  int i = distance(vWorld.xz, uSpinPos[0].xz) < distance(vWorld.xz, uSpinPos[1].xz) ? 0 : 1;
  vec3 at = vWorld - uSpinPos[i].xyz, ray = normalize(vWorld - uEye), around = normalize(vec3(at.z, 0.0, -at.x) + 1e-5);
  float turn = atan(at.x, at.z) * 30.0, wall = (1.0 - smoothstep(0.10, 0.14, at.y)) * smoothstep(-0.108, -0.10, at.y);
  float rib = sin(turn) * wall * (1.0 - smoothstep(0.6, 2.2, fwidth(turn)));
  vec2 way = uSpinDir[i].xz, o = at.xz;
  ray = normalize(ray + around * rib * 0.20);
  float slope = max(length(ray.xz), 1e-3);
  vec2 d = ray.xz / slope, m = o - way * MIRROR * 0.5;
  float b = dot(m, d), disc = b * b - dot(m, m) + MIRROR * MIRROR, shut = 1e3, seen = 0.0, back = 0.0;
  if (disc > 0.0) for (int k = 0; k < 2; k++) {
    float t = -b + (k == 0 ? -1.0 : 1.0) * sqrt(disc), y = at.y + t * ray.y / slope;
    vec2 q = o + d * t, n = (q - way * MIRROR * 0.5) / MIRROR;
    if (t <= 0.0 || shut < 1e3 || dot(q, way) > 0.012 || y < -0.10 || y > 0.115) continue;
    shut = t;
    if (dot(d, n) > 0.0) {
      vec2 off = reflect(d, n);
      float miss = (q.x * off.y - q.y * off.x) / 0.030;
      seen = 0.10 + exp(-miss * miss);
    } else back = 1.0;
  }
  // The bulb itself, unless the back of the mirror hides it.
  float near = -dot(o, d), miss = (o.x * d.y - o.y * d.x) / 0.021, high = (at.y + near * ray.y / slope) / 0.050;
  float bulb = near < shut ? exp(-miss * miss - high * high) : 0.0;
  // How much of the light falls on this bit of glass from inside.
  float ahead = dot(normalize(o + 1e-5), way), glass = 0.10 + 0.16 * smoothstep(-0.35, 0.2, ahead) + 0.75 * smoothstep(0.55, 1.0, ahead);
  s.glow = uSpinColor * uSpinPos[i].w * (glass * (0.30 + 0.05 * rib) + (0.55 * seen + 0.8 * bulb) * (0.85 + 0.15 * rib)) * (1.0 - 0.75 * back * (1.0 - glass));
  s.albedo = vec3(0.30, 0.012, 0.010) * (1.0 + 0.9 * min(seen, 0.4)) * (1.0 - 0.45 * back);
  s.normal = normalize(s.normal + around * rib * 0.22);
  s.metal = 0.0;
  s.rough = 0.16;
  s.ao = 1.0;
}
#endif
in vec3 vObject;
in vec3 vObjectNormal;
centroid in vec3 vColor;
centroid in vec4 vMat;
in vec4 vState;
#ifdef INSTANCED
uniform sampler2D tGas;
#endif
#if defined(LIVING) || defined(SHELL)
uniform sampler2D tSinew;
uniform float uTransfer, uDyeScale;
uniform mat4 uFilmFrame;
uniform sampler3D tColour;

// Both faces of a join see the same paint, even on a cut through a
// raised letter or stripe. Tint the adjacent film as well as the flesh.
void stain(inout Surface s, vec3 at, float amount) {
  vec4 wash = texture(tColour, at * uDyeScale + 0.5);
  vec3 enamel = wash.rgb / max(wash.a, 0.025);
  float cover = smoothstep(0.12, 0.79, wash.a) * amount * uTransfer;
  s.albedo = mix(s.albedo, enamel * (0.57 - 0.22 * enamel), cover);
  s.rough = mix(s.rough, 0.29, cover);
  s.glow = mix(s.glow, enamel * vec3(0.066, 0.073, 0.079), cover);
}

// Wrap in the material's own coordinates. At the cut the two samples
// may be on opposite edges of the sheet but only a texel apart.
vec3 circulation(vec2 uv) {
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= round(dx.x);
  dy.x -= round(dy.x);
  return textureGrad(tSinew, uv, dx, dy).rgb;
}

// Solve for a surface gradient whose projections along the two pixel
// steps are the changes in relief. Grazing and collapsed folds stay finite.
vec3 relief(vec3 N, float height) {
  vec3 x = dFdx(vWorld), y = dFdy(vWorld);
  vec3 a = cross(y, N), b = cross(N, x);
  float area = dot(x, a);
  vec3 slope = dFdx(height) * a + dFdy(height) * b;
  return normalize(N - slope * sign(area) / max(abs(area), 1e-7));
}
#endif
#ifdef SHELL
in float vGrowth;
in vec2 vSeam;
uniform float uExposure;
uniform sampler3D tFilm;
uniform float uFilmScale;
uniform int uSockets;
uniform vec4 uRoots[SITES];
uniform vec4 uTendons[SITES];
uniform sampler2D tVeins;
uniform vec4 uVeins[SITES];
uniform vec4 uAcross[SITES];

// The cuticle spreads further along a vein. Both the veins and the
// boundary stay in the surface coordinates of this particular copy.
void cuticle(inout Surface s, vec3 n, float grain) {
  if (uExposure <= 0.0) return;
  float depth = min(vSeam.x, vSeam.y);
  vec3 p = vObject * 10.0;
  vec3 fibre = sin(p.zyx + 1.35 * sin(p.yxz + 0.78 * sin(p * 3.21)));
  float rake = dot(fibre, vec3(0.57, 0.39, -0.28));
  float socket = 2.0;
  vec3 vessels = vec3(0.0);
  float beat = 0.0;
  vec3 dx = dFdx(vObject), dy = dFdy(vObject);
  for (int i = 0; i < SITES; i++) {
    if (i >= uSockets) break;
    vec3 along = uTendons[i].xyz - uRoots[i].xyz;
    vec3 delta = vObject - uRoots[i].xyz;
    float f = clamp(dot(delta, along) / max(0.0001, dot(along, along)), 0.0, 1.0);
    float radius = uRoots[i].w * (2.54 - 1.31 * f);
    socket = min(socket, length(delta - along * f) / radius);

    // A vein leads from the hip to a landmark on this copy. As a heel
    // comes down the base fills before the branches further up the plate.
    vec3 run = uVeins[i].xyz;
    vec3 axis = run * uAcross[i].w;
    float t = dot(delta, axis);
    float radiusFromLine = length(delta - run * t) / uRoots[i].w;
    if (t <= -0.12 || t >= 1.18 || radiusFromLine >= 3.3) continue;
    float pressure = mix(uTendons[i].w, uVeins[i].w, clamp(t, 0.0, 1.0));
    vec3 side = uAcross[i].xyz;
    vec2 uv = vec2(dot(delta, side), -0.844 * t) + vec2(0.5, 0.914);
    uv += vec2(fibre.z, rake) * 0.019;
    if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) continue;
    vec2 gx = vec2(dot(side, dx), -0.844 * dot(axis, dx));
    vec2 gy = vec2(dot(side, dy), -0.844 * dot(axis, dy));
    vec3 ink = textureGrad(tVeins, uv, gx, gy).rgb;
    float edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    ink *= smoothstep(0.0, 0.086, edge) * (1.0 - smoothstep(1.44, 3.03, radiusFromLine));
    ink.r *= 0.49 + 0.51 * pressure;
    ink.b *= 0.71 + 0.29 * pressure;
    vessels = max(vessels, ink);
    beat = max(beat, ink.g * (0.27 * pressure + 2.2 * abs(uTendons[i].w - uVeins[i].w)));
  }
  depth = min(depth, socket);
  // The folds bring their pigment and a shared normal through the panel.
  vec3 local = (uFilmFrame * vec4(vWorld, 1.0)).xyz;
  vec4 field = texture(tFilm, local * uFilmScale + 0.5);
  vec3 tissue = transpose(mat3(uFilmFrame)) * (field.rgb * 2.0 - 1.0);
  float density = length(tissue);
  float tint = min(1.0, density / max(0.08, field.w));
  tissue /= max(0.1, density);
  // Continue the vascular pattern of the rolling lip into the enamel.
  // The relief falls away before the last traces of pigment.
  float phase = dot(vObject, vec3(${VEIN_AXIS.toArray().join(', ')}));
  vec3 dye = circulation(vec2(0.5 + phase / 6.2831853, 0.72 + depth * 0.31));
  float turn = 0.71 * phase + 1.61 * rake + 0.89 * fibre.x;
  float centre = abs(sin(turn));
  float footprint = fwidth(turn);
  float cord = 1.0 - smoothstep(0.08, 0.82, centre);
  float ridge = 1.0 - smoothstep(0.0, 0.096 + 0.74 * footprint, centre);
  float vein = max(dye.r, ridge * smoothstep(-0.92, 0.81, rake) / (1.0 + 4.0 * footprint));
  float cuff = 1.0 - smoothstep(0.27, 1.14, socket);
  float edge = depth + 0.21 * rake + 0.13 * (grain - 0.46) - 0.39 * cord - 0.22 * vein;
  float front = edge + 1.18 * (1.0 - uExposure);
  float wet = uExposure * (1.0 - smoothstep(0.18, 1.04, front));
  wet *= 1.0 - smoothstep(0.88, 1.38, depth);
  float seep = field.w * (0.77 + 0.38 * cord + 0.14 * vein);
  float join = uExposure * smoothstep(0.136, 0.69, seep);
  wet = mix(wet, 1.0, join);
  float graft = uExposure * smoothstep(0.0, 1.0, vessels.b * (0.93 + 0.14 * rake));
  wet = max(wet, graft);
  float swell = 1.0 - smoothstep(0.04, 0.97, depth + 0.17 * rake - 0.31 * cord + 1.18 * (1.0 - uExposure));
  float pulse = sin(uTime * 5.5 - depth * 7.0 + vObject.y * 3.2);
  float light = smoothstep(0.3, 1.0, pulse);
  float load = (0.014 + 0.013 * cord) * (1.0 + 0.09 * pulse);
  float height = swell * (load + dot(dye, vec3(0.0011, 0.001, 0.00078)));
  height += uExposure * (0.005 * vessels.r + 0.016 * vessels.b);
  vec3 film = mix(vec3(0.012, 0.009, 0.027), vec3(0.067, 0.016, 0.038), cord);
  film = mix(film, vec3(0.021, 0.059, 0.073), cuff * (0.37 + 0.21 * rake));
  vec3 pigment = mix(vec3(0.017, 0.009, 0.024), vec3(0.16, 0.105, 0.109), tint * tint);
  film = mix(film, pigment, join);
  film += vec3(0.11, 0.019, 0.012) * vein + vec3(0.05, 0.19, 0.24) * dye.g;
  film += vessels.r * vec3(0.131, 0.025, 0.021);
  s.albedo = mix(s.albedo, film, wet);
  s.metal *= 1.0 - wet;
  s.ao *= 1.0 - wet * (0.61 - 0.29 * cord - join * (0.56 * tint - 0.12));
  s.rough = mix(s.rough, 0.45 - dye.b * 0.16 - cord * 0.1, wet);
  vec3 bent = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 bed = normalize(n + 0.68 * (bent - n));
  vec3 skin = relief(bed, height);
  float bond = smoothstep(-0.72, 0.06, dot(tissue, bed));
  skin = normalize(mix(skin, tissue, 0.91 * join * bond));
  vec3 enamel = s.normal + (bed - n) * uExposure;
  s.normal = normalize(mix(enamel, skin, wet));
  float rim = 1.0 - abs(dot(skin, normalize(uEye - vWorld)));
  vec3 flow = mix(vec3(0.47, 0.056, 0.027), vec3(0.054, 0.28, 0.32), cuff);
  vec3 glow = vec3(0.018, 0.067, 0.091) * rim * rim + flow * (0.013 + vein * (0.1 + 0.37 * light));
  glow += vec3(0.09, 0.31, 0.39) * dye.g * (0.34 + 0.66 * light);
  glow += mix(vec3(0.36, 0.058, 0.025), vec3(0.07, 0.18, 0.29), cuff) * beat * (0.33 + 0.68 * light);
  s.glow = mix(s.glow, uTry.z * glow, wet);
  if (uTransfer > 0.0) stain(s, local, 0.4 * join);
  // The wet rim casts a little of its colour back into the enamel.
  vec3 bounce = mix(vec3(0.16, 0.078, 0.061), vec3(0.045, 0.115, 0.158), 0.5 + 0.5 * bed.y);
  s.glow += uTry.z * uExposure * (1.0 - wet) * s.albedo * bounce * (0.54 + 0.41 * rim + 0.21 * cord);
}
#endif
#ifdef LIVING
in vec3 vPattern;
uniform float uMolt, uSear, uSeal;
uniform vec4 uPalm[2];
uniform vec3 uFingers[2];

// White light landing on this very patch of skin. Core glow and the hive's own violet do no harm.
float falling(vec3 at, vec3 n) {
  vec3 lamp = lampLight(at + n * 0.28);
  float l = max(lamp.r, max(lamp.g, lamp.b));
  if (uHeadOn > 0.0) l += 1.6 * beam(uHead, uHeadDir, at) * uHeadOn * max(dot(n, normalize(uHead - at)), 0.0);
  for (int i = 0; i < uSpots; i++) {
    float b = beam(uSpotPos[i].xyz, uSpotDir[i], at) * uSpotPos[i].w;
    if (b > 0.004) l += 1.6 * b * max(dot(n, normalize(uSpotPos[i].xyz - at)), 0.0) * rockShadow(uSpotPos[i].xz, at.xz);
  }
  for (int i = 0; i < uPoints; i++) {
    vec3 d = uPointPos[i].xyz - at;
    float q = dot(d, d) / (uPointPos[i].w * uPointPos[i].w), warm = uPointColor[i].r - uPointColor[i].b;
    if (q < 1.0 && warm > 0.0) l += warm * (1.0 - q) * (1.0 - q) / (1.0 + dot(d, d) * 0.6) * max(dot(n, normalize(d)), 0.0) * rockShadow(uPointPos[i].xz, at.xz);
  }
  return 1.0 - exp(-1.5 * l);
}
#endif
uniform vec3 uTint;
uniform float uGlow, uWarm;
uniform float uFlash;
#if defined(LIVING) || defined(SHELL)
uniform vec4 uImpact;
#endif
uniform float uCutaway;
uniform mat4 viewMatrix;
uniform int uTintIndex;

// Raise the wear in the surface's own frame, so that it turns with whatever it is on.
vec3 emboss(vec3 N, vec2 dx, vec2 dy, vec2 d) {
  vec3 x = dFdx(vWorld), y = dFdy(vWorld), a = cross(y, N), b = cross(N, x);
  vec3 along = a * dx.x + b * dy.x, up = a * dx.y + b * dy.y;
  return normalize(N + (along * d.x + up * d.y) * inversesqrt(max(max(dot(along, along), dot(up, up)), 1e-20)));
}

const vec3 TINTS[4] = vec3[4](${TINTS.map(c => `vec3(${c.join(', ')})`).join(', ')});

void main() {
  // All parts drop the same pixels, including the inner folds.
  // Negative instance highlights carry the cutaway for a set mimic.
  float cutaway = max(uCutaway, -vState.z);
  if (cutaway > 0.0) {
    // Clear the line of sight first. Keep some of the shell around it for orientation.
    vec3 ray = (viewMatrix * vec4(vWorld, 1.0)).xyz;
    float angle = length(ray.xy * vec2(1.23, 0.87)) / max(0.001, -ray.z);
    cutaway *= 1.0 + 3.0 * (1.0 - smoothstep(0.105, 0.28, angle));
    if (fract(dot(floor(gl_FragCoord.xy), vec2(0.754878, 0.56984))) < cutaway) discard;
  }
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  // Wear, mapped in the object's own space so that a copy is scuffed exactly like the original.
#ifdef LIVING
  vec2 uv = vPattern.xy * 0.16 + vec2(0.41, 1.9) * vMat.w;
  vec4 wear = texture(tWear, uv);
#else
  vec3 w = abs(vObjectNormal);
  vec2 uv = w.y > 0.6 ? vObject.xz : (w.x > w.z ? vObject.zy : vObject.xy);
  vec4 wear = texture(tWear, uv * 0.9 + vColor.xy);
#endif
  Surface s;
  vec3 tint = uTint;
#ifdef INSTANCED
  tint *= mix(vec3(1.0), TINTS[int(vState.x + 0.5)], vMat.w);
#else
  if (uTintIndex >= 0) tint *= mix(vec3(1.0), TINTS[uTintIndex], vMat.w);
#endif
  s.albedo = vColor * tint * (0.62 + 0.55 * wear.w);
  float bare = smoothstep(0.62, 0.80, wear.w * wear.z) * vMat.x;
  s.albedo = mix(s.albedo, vec3(0.42, 0.40, 0.38), bare * 0.55);
  s.normal = N;
#ifndef LIVING
  vec2 dx = dFdx(uv), dy = dFdy(uv), dent = (wear.xy * 2.0 - 1.0) * 1.5;
  // The grain of the metal, for whoever is close enough to see it.
  float close = 1.0 - smoothstep(4.0, 7.0, distance(uEye, vWorld));
  if (close > 0.0) dent += (textureGrad(tWear, uv * 3.7 + 0.31, dx * 3.7, dy * 3.7).xy * 2.0 - 1.0) * 1.1 * close;
  s.normal = emboss(N, dx, dy, dent);
#endif
  s.metal = vMat.x;
  s.rough = clamp(vMat.y + (wear.w - 0.5) * 0.35, 0.08, 1.0);
  s.ao = mix(0.45, 1.0, smoothstep(0.0, 0.35, vObject.y + 0.05)) * mix(1.0, wear.z, 0.35);
#ifdef DECK
  if (vObject.y < 0.04 && N.y > 0.7) s.ao *= floorContact();
#endif
  float glow = uGlow;
#ifdef INSTANCED
  // Opened: whatever glowed in there is gone. What glows less than nothing waits for that, and then lights.
  // It is dim, and thick fumes smother it.
  if (vMat.z < 0.0) glow *= vState.y * (1.0 - 0.9 * smoothstep(0.35, 0.8, textureLod(tGas, vWorld.xz / VOLUME.xz, 0.0).r));
  else glow *= 1.0 - vState.y;
#else
  glow *= step(0.0, vMat.z);
#endif
  s.glow = vColor * abs(vMat.z) * glow;
#ifdef SHELL
  cuticle(s, N, wear.w);
  // A wet meniscus runs ahead of the paint. The intact shell uses the
  // same wear, tint and metal as its model.
  if (vGrowth < 1.0) {
    float tide = vGrowth - 0.5 + 0.33 * (wear.w - 0.5) + 0.14 * (wear.z - 0.5);
    float tissue = 1.0 - smoothstep(-0.115, 0.17, tide);
    float edge = 1.0 - smoothstep(0.012, 0.087, abs(tide));
    float film = 1.0 - abs(dot(N, normalize(uEye - vWorld)));
    s.albedo = mix(s.albedo, vec3(0.032, 0.066, 0.108) * (0.7 + wear.y), tissue);
    s.rough = mix(s.rough, 0.17, tissue);
    s.metal *= 1.0 - tissue;
    s.glow = mix(s.glow, vec3(0.035, 0.22, 0.28) * (0.12 + film * film), tissue);
    s.glow += mix(vec3(0.05, 0.49, 0.54), vec3(0.88, 0.32, 0.06), smoothstep(-0.01, 0.06, tide)) * edge;
  }
#endif
#ifdef LIVING
  // Cold highlights follow the wet folds. Warm specks race inwards along
  // the ridges as pressure builds, anchored to the skin as it bends.
  float film = pow(1.0 - abs(dot(N, normalize(uEye - vWorld))), 2.4);
  float pulse = sin(39.0 * vMat.w + 5.5 * uTime + wear.w * 1.5);
  float veinLight = smoothstep(0.28, 0.86, vMat.z);
  float angle = atan(vPattern.y, vPattern.x);
  vec3 dye = circulation(vec2(0.5 + angle / 6.2831853, 1.0 - vMat.w));
  float throat = vPattern.z;
  float deep = throat * smoothstep(0.73, 0.93, vMat.w);
  float blood = dye.r * (0.28 + 0.72 * smoothstep(-0.5, 1.0, pulse));
  float bead = dye.g * (0.33 + 0.54 * veinLight);
  float muscle = dot(dye, vec3(0.0011, 0.001, 0.00078)) + 0.0008 * wear.w;
  s.rough = 0.34 + 0.2 * wear.w - 0.17 * dye.b;
  s.albedo *= 0.5 + 0.31 * wear.x;
  s.albedo *= 1.0 - 0.53 * dye.r;
  s.albedo += vec3(0.17, 0.014, 0.023) * blood + vec3(0.08, 0.21, 0.31) * bead;
  s.glow *= 0.4 + veinLight * (0.69 + 0.37 * pulse);
  s.glow += vec3(0.033, 0.111, 0.145) * film * (0.31 + 0.69 * wear.z) * glow;
  s.glow += vec3(0.9, 0.28, 0.088) * smoothstep(0.88, 1.0, pulse) * veinLight * glow;
  vec3 flow = vec3(0.51, 0.052, 0.022) * blood + vec3(0.1, 0.63, 0.78) * bead;
  s.glow += flow * (0.41 + 0.45 * veinLight + 0.42 * throat * uSeal) * glow;
  // Pick up pigment from the real surfaces touching the shoulder.
  // The same lobes of the skin carry the pattern as the foot lifts.
  if (uTransfer > 0.0) {
    vec3 at = (uFilmFrame * vec4(vWorld, 1.0)).xyz;
    float striae = sin(19.0 * vPattern.x + 33.0 * vMat.w + 3.2 * dye.b);
    float cover = (0.45 + 0.17 * dye.b + 0.076 * striae) * (1.0 - throat);
    stain(s, at, cover * (1.0 - 0.64 * veinLight - 0.32 * dye.r));
  }
  s.normal = relief(N, muscle);
  // The film on the inside is thin enough to see the capillaries on
  // its far side. The light dies at the bend beyond the feeding folds.
  float crest = throat * smoothstep(0.6, 0.79, vMat.w) * uSeal;
  s.glow += vec3(0.026, 0.27, 0.31) * crest * (dye.b + 0.48 * film) * glow;
  s.glow *= (1.0 - 0.95 * deep) * uTry.z;
  // Where light falls the skin blisters to ash, and the veins under it burn through.
  // The deep siphon and the roots of the gills are dark in the painted
  // skin. Preserve that depth even with a helmet lamp against the rim.
  float exposed = smoothstep(0.015, 0.105, dot(vColor, vec3(0.35, 0.45, 0.2)));
  s.ao *= mix(0.12, 1.0, exposed) * (1.0 - 0.93 * deep);
  s.rough = mix(s.rough, 0.96, deep);
  float blister = falling(vWorld, N) * (0.3 + 0.7 * uSear) * exposed;
  float scab = smoothstep(0.12, 0.75, wear.w * wear.z + 0.14 * veinLight);
  vec3 ash = mix(vec3(0.058, 0.015, 0.031), vec3(0.38, 0.24, 0.16), scab);
  s.albedo = mix(s.albedo, ash, 0.73 * blister);
  s.rough = mix(s.rough, 0.42 + 0.43 * scab, blister);
  float crack = smoothstep(0.35, 0.95, veinLight + 0.42 * wear.w + 0.12 * sin(uTime * 7.0 + vObject.y * 13.0));
  s.glow = mix(s.glow, vec3(1.35, 0.36, 0.06) * (0.05 + crack), blister * blister);
  // Pressure squeezes the light out from under the glove. The raised
  // rim around the fingertips still catches a line of cold light.
  for (int i = 0; i < 2; i++) {
    if (uPalm[i].w <= 0.0) continue;
    vec3 d = vWorld - uPalm[i].xyz;
    d -= uFingers[i] * clamp(dot(d, uFingers[i]), -0.032, 0.08);
    float seal = 1.0 - smoothstep(0.038, 0.105, length(d));
    float pressure = seal * uPalm[i].w;
    s.ao *= 1.0 - pressure * 0.88;
    s.albedo *= 1.0 - pressure * 0.68;
    s.glow *= 1.0 - pressure * 0.98;
    s.glow += vec3(0.075, 0.48, 0.61) * pressure * (1.0 - seal);
  }
  if (uMolt > 0.0) {
    // The same colour rises from the feet into the new shell.
    float trail = 2.85 * uMolt - 1.38 - vObject.y + vObject.z * 0.24;
    float charge = 1.0 - smoothstep(0.0, 0.36, abs(trail));
    charge *= 4.0 * uMolt * (1.0 - uMolt) * (0.08 + 0.85 * smoothstep(0.12, 0.49, vMat.z));
    s.glow = mix(s.glow, vec3(0.012, 0.51, 0.53), charge);
  }
#endif
#if defined(LIVING) || defined(SHELL)
  // Follow the same travelling front on the skin and the plates.
  if (uImpact.w >= 0.0) {
    float arrive = uImpact.w - 0.19 * distance(vWorld, uImpact.xyz) + 0.13 * (wear.w - 0.4);
    float wash = smoothstep(-0.021, 0.032, arrive) * (1.0 - smoothstep(0.032, 0.24, arrive));
    wash *= 1.0 - smoothstep(0.59, 0.81, uImpact.w);
    float foam = smoothstep(0.45, 0.83, wear.y * wear.w + wear.z * 0.62);
    float wake = 1.0 - smoothstep(0.0, 0.07, abs(arrive - 0.032));
    s.albedo = mix(s.albedo, vec3(0.017, 0.138, 0.081), wash * (0.39 + 0.36 * foam));
    s.rough = mix(s.rough, 0.16, wash);
    s.glow += vec3(0.092, 0.84, 0.36) * wash * (0.12 + wake * foam);
  }
#endif
  if (uFlash > 0.0) {
    // The chemical burn catches the gills and travels down the arms.
    float rim = 1.0 - abs(dot(N, normalize(uEye - vWorld)));
    float vein = sin(vObject.y * 16.0 + 6.0 * uTime + wear.w * 9.0);
    s.glow += uTint * uFlash * (0.1 + rim * rim + 0.65 * smoothstep(0.1, 1.0, vein));
  }
#ifdef IN_HAND
  s.ao = 1.0;
#endif
#ifdef INSTANCED
  float rim = pow(1.0 - max(dot(N, normalize(uEye - vWorld)), 0.0), 2.0);
  s.glow += vec3(0.55, 0.75, 0.9) * max(0.0, vState.z) * (0.05 + 0.6 * rim) * (0.75 + 0.25 * sin(uTime * 5.0));
#endif
#ifdef DOME
  dome(s);
#endif
  warm = uWarm;
  outColor = finish(s);
}`;

// RG records whole silhouettes. BA records just the parts visible
// against the original scene. The maximum over all surfaces wins.
const OUTLINE_FRAGMENT = /* glsl */ `
precision highp float;
uniform highp sampler2D tDepth;
uniform vec2 uMark;
out vec4 outColor;
void main() {
  float front = texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r;
  float gap = (gl_FragCoord.z - front) / max(0.0001, 1.0 - front);
  float seen = 1.0 - smoothstep(0.003, 0.012, gap);
  outColor = vec4(uMark, uMark * seen);
}`;

export function outlineMaterial(depth) {
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    defines: { HINGED: '' },
    vertexShader: OBJECT_VERTEX,
    fragmentShader: OUTLINE_FRAGMENT,
    uniforms: { tDepth: depth, uOpen: { value: 0 }, uMark: { value: new THREE.Vector2() } },
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  });
  material.defaultAttributeValues.hinge = [0, 0, 0, 0];
  return material;
}

const own = () => ({
  uTint: { value: new THREE.Color(1, 1, 1) },
  uGlow: { value: 1 }, uWarm: { value: 0 },
  uFlash: { value: 0 },
  uMolt: { value: 0 }, uSear: { value: 0 },
  uCutaway: { value: 0 },
  uTintIndex: { value: -1 },
  uOpen: { value: 0 },
});

export function worldMaterial() {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: WORLD_VERTEX, fragmentShader: WORLD_FRAGMENT, uniforms: { ...shared } });
}

export function objectMaterial({ hinged = false, instanced = false, inHand = false, twoSided = false, living = false, shell = false, deck = false, dome = false } = {}) {
  const defines = {};
  const uniforms = { ...shared, ...own() };
  if (hinged) defines.HINGED = '';
  if (instanced) defines.INSTANCED = '';
  if (inHand) defines.IN_HAND = '';
  if (deck) defines.DECK = '';
  if (dome) defines.DOME = '';
  if (living || shell) uniforms.uImpact = { value: new THREE.Vector4(0, 0, 0, -1) };
  if (living) {
    defines.LIVING = '';
    uniforms.uSeal = { value: 0 };
    uniforms.uTransfer = { value: 0 };
    uniforms.tColour = { value: null };
    uniforms.uPalm = { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] };
    uniforms.uFingers = { value: [new THREE.Vector3(), new THREE.Vector3()] };
  }
  if (shell) Object.assign(defines, { SHELL: '', SITES });
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    defines,
    vertexShader: OBJECT_VERTEX,
    fragmentShader: OBJECT_FRAGMENT,
    uniforms,
    side: twoSided ? THREE.DoubleSide : THREE.FrontSide,
  });
}

// ---- Tileable surfaces, baked once on the GPU ----

const BAKE = /* glsl */ `
precision highp float;
uniform int uKind;
uniform sampler2D tRelief;
in vec2 vUv;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p, float period) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, period), b = mod(i + 1.0, period);
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
}
float fbm(vec2 uv, float period) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * noise(uv * period, period); period *= 2.0; a *= 0.5; }
  return s;
}
float cells(vec2 uv, float period) {
  vec2 p = uv * period, i = floor(p); float d1 = 9.0, d2 = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    vec2 c = i + vec2(x, y), m = mod(c, period);
    float d = distance(p, c + vec2(hash(m), hash(m + 7.3)));
    if (d < d1) { d2 = d1; d1 = d; } else d2 = min(d2, d);
  }
  return d2 - d1;
}
float height(vec2 uv) {
  float h;
  if (uKind == 0) {
    vec2 q = uv + (vec2(fbm(uv + 0.3, 4.0), fbm(uv + 0.7, 4.0)) - 0.5) * 0.14;
    h = smoothstep(0.0, 0.35, cells(q, 6.0)) * 0.45 + smoothstep(0.0, 0.3, cells(q, 17.0)) * 0.2 + fbm(uv, 8.0) * 0.5;
  } else if (uKind == 1 || uKind == 2) {
    h = textureLod(tRelief, uv, 0.0).r + (fbm(uv, 16.0) - 0.5) * 0.052;
  } else {
    float scratch = noise(vec2(uv.x * 256.0, uv.y * 8.0), 256.0) * noise(uv * 12.0, 12.0);
    h = 0.6 + fbm(uv, 8.0) * 0.25 - smoothstep(0.55, 0.8, scratch) * 0.18;
  }
  return h;
}
// Only for the light to catch: dents a hand wide in the sheet metal, and the grain it was cast with.
float raised(vec2 uv) {
  float h = height(uv);
  if (uKind == 1 || uKind == 2) h += (fbm(uv + 0.21, 6.0) - 0.5) * 0.30 + (noise(uv * 128.0, 128.0) - 0.5) * 0.012;
  return h;
}
void main() {
  vec2 e = vec2(1.0 / 1024.0, 0.0);
  float h = height(vUv), top = raised(vUv), strength = uKind == 0 ? 10.5 : (uKind == 3 ? 6.6 : 11.0);
  vec2 n = vec2(top - raised(vUv + e.xy), top - raised(vUv + e.yx)) * strength;
  float wear = fbm(vUv + 0.37, 5.0) * 0.75 + fbm(vUv + 0.11, 32.0) * 0.35;
  outColor = vec4(clamp(n * 0.5 + 0.5, 0.0, 1.0), clamp(h, 0.0, 1.0), clamp((wear - 0.2) * 1.45, 0.0, 1.0));
}`;

const FULLSCREEN = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Draw one fullscreen pass. */
export class Pass {
  constructor(fragmentShader, uniforms, options = {}) {
    this.material = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...options });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.camera = new THREE.Camera();
  }
  render(renderer, target) {
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }
}

export async function loadSurfaces() {
  const loader = new THREE.TextureLoader();
  return Promise.all(['panel', 'plate', 'sinew', 'veins'].map(async name => {
    const relief = await loader.loadAsync(`assets/${name}.svg`);
    relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
    return relief;
  }));
}

export function bakeTextures(renderer, [panel, plate, sinew, veins]) {
  const surfaces = [panel, plate];
  shared.tSinew.value = sinew;
  shared.tVeins.value = veins;
  const pass = new Pass(BAKE, { uKind: { value: 0 }, tRelief: { value: null } });
  // Eight bits would round the shallow slopes of sheet metal down to nothing.
  ['tRock', 'tPanel', 'tPlate', 'tWear'].forEach((name, kind) => {
    const target = new THREE.WebGLRenderTarget(1024, 1024, {
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter,
      generateMipmaps: true, anisotropy: 8, depthBuffer: false, type: THREE.HalfFloatType,
    });
    pass.material.uniforms.uKind.value = kind;
    pass.material.uniforms.tRelief.value = surfaces[kind - 1] ?? null;
    pass.render(renderer, target);
    shared[name].value = target.texture;
  });
  renderer.setRenderTarget(null);
  pass.material.dispose();
  pass.scene.children[0].geometry.dispose();
  for (const texture of surfaces) texture.dispose();
}
