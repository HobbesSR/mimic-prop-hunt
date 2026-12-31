// Authored surface bake settings. Keep dimensions, output channels and relief
// inputs here so a recipe can be adjusted without editing the rendering shader.
export const SURFACE_BAKE_SIZE = 1024;

// The route stripe. The two edges are in metres above the floor.
export const REGION_BAND = {
  bottom: [1.02, 1.05], top: [1.30, 1.33],
  chip: [0.28, 0.42], strength: 0.75,
  wearSpan: 3.2, slant: 0.37,
};

export const SURFACE_RECIPES = [
  { name: 'tRock', kind: 0, relief: null, normalStrength: 10.5 },
  { name: 'tPanel', kind: 1, relief: 0, normalStrength: 11.0 },
  { name: 'tPlate', kind: 2, relief: 1, normalStrength: 11.0 },
  { name: 'tWear', kind: 3, relief: null, normalStrength: 6.6 },
];

const formatFloat = (value) => Number.isInteger(value) ? `${value}.0` : String(value);
// Emit a shared default once, even when several materials use it.
const shared = SURFACE_RECIPES.find(r => r.name === 'tPanel').normalStrength;
const normalStrength = SURFACE_RECIPES
  .filter(r => r.normalStrength !== shared)
  .reduceRight((fallback, r) => `uKind == ${r.kind} ? ${formatFloat(r.normalStrength)} : (${fallback})`, formatFloat(shared));

// The R/G channels hold tangent slopes, B cavity and A wear. All outputs are
// clamped to [0, 1] and uploaded as half-float textures for shallow slopes.

export const SURFACE_BAKE = /* glsl */ `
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
  vec2 e = vec2(1.0 / ${SURFACE_BAKE_SIZE}.0, 0.0);
  float h = height(vUv), top = raised(vUv), strength = ${normalStrength};
  vec2 n = vec2(top - raised(vUv + e.xy), top - raised(vUv + e.yx)) * strength;
  float wear = fbm(vUv + 0.37, 5.0) * 0.75 + fbm(vUv + 0.11, 32.0) * 0.35;
  outColor = vec4(clamp(n * 0.5 + 0.5, 0.0, 1.0), clamp(h, 0.0, 1.0), clamp((wear - 0.2) * 1.45, 0.0, 1.0));
}`;
