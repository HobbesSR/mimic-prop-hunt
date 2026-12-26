// The shadows of whatever moves, and every shadow a loose light throws. Lamps lay a body's own shape
// on the floor. Headlamps draw what is in front of them. Flares and cells look round in a circle.
// Real props and set mimics always take the same path, or a shadow would tell.
import * as THREE from 'three';
import { KINDS, SIZE } from '../core.js';
import { DEEPEST, DEEPEN, REACH } from './grounding.js';
import { CAST, GLOWS, LIGHT_GLSL, MAX_BLOBS, RAYS, SPINNERS, SPOT_MAPS, shared } from './shaders.js';

const { width, depth, layer, peak } = SIZE;
const f = (x) => Number(x).toFixed(4);
/** The most lamps that shade one body, and the most drawings of a body in a frame. */
const LAMPS = 3, DRAWINGS = 10;
/** Room for the props near one headlamp, of each kind. */
const NEAR = 48;
/** The widest a headlamp is worth drawing, in degrees. */
export const LAMP_ANGLE = 92;

const FLAT_VERTEX = /* glsl */ `
precision highp float;
uniform mat4 projectionMatrix, modelMatrix;
in vec3 position;
void main() { gl_Position = projectionMatrix * modelMatrix * vec4(position, 1.0); }`;

// The share of the light at this dot that comes straight from one lamp: Grounding's sum, on the card.
const FLAT_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler3D;
${LIGHT_GLSL}
uniform sampler2D tFloorAo;
uniform vec3 uCast;
uniform vec4 uLamp;
uniform vec3 uBody;
uniform int uSector;
out vec4 outColor;
void main() {
  vec2 p = uCast.xy + (gl_FragCoord.xy / ${f(CAST.size)} - 0.5) * ${f(CAST.span)};
  if (p.x <= 0.0 || p.y <= 0.0 || p.x >= VOLUME.x || p.y >= VOLUME.z) discard;
  bool alarm = uSector == 6;
  if (!alarm && int(texelFetch(tFloorAo, ivec2(p * 10.0), 0).a * 255.0 + 0.5) != uSector) discard;
  vec3 q = vec3(p.x, ${f(layer / 2)}, p.y) / VOLUME;
  float root = alarm ? textureLod(tVolB, q, 0.0).z : uSector < 4 ? textureLod(tVolA, q, 0.0)[uSector] : textureLod(tVolB, q, 0.0)[uSector - 4];
  float total = root * root * ${f(peak)}, dy = uLamp.y - ${f(layer / 2)}, d = length(vec3(p - uLamp.xz, dy)), edge = 1.0 - d * d / 169.0;
  if (total < 0.004 || edge <= 0.0) discard;
  float e = 1.75 * uLamp.w * edge * edge * (0.3 + 0.7 * dy / d) / (1.0 + d * d / 9.0) * rockShadow(uLamp.xz, p);
  float share = min(0.85 * e / total, 1.0) * ${f(DEEPEST)} * uBody.z * clamp((${f(REACH)} - distance(p, uBody.xy)) / 2.0, 0.0, 1.0);
  float dark = 1.0 - pow(1.0 - share, ${f(DEEPEN)});
  outColor = alarm ? vec4(0.0, dark, 0.0, 1.0) : vec4(dark, 0.0, 0.0, 1.0);
}`;

// Sharp at the boots and softer further off, as the lamps are not points.
const SOFT_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D tRaw;
uniform vec3 uCast;
uniform vec4 uBlob[${MAX_BLOBS}];
uniform int uBlobs;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(0.0);
  if (dot(textureLod(tRaw, vUv, 5.0).rg, vec2(1.0)) <= 0.0) return;
  vec2 p = uCast.xy + (vUv - 0.5) * ${f(CAST.span)};
  float near = 9.0;
  for (int i = 0; i < uBlobs; i++) near = min(near, distance(p, uBlob[i].xy));
  float r = (0.035 + 0.062 * clamp(near, 0.0, 3.2)) / ${f(CAST.span)};
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 14; i++) {
    float a = float(i) * 2.39996, k = sqrt((float(i) + 0.5) / 14.0);
    sum += textureLod(tRaw, vUv + r * k * vec2(cos(a), sin(a)), 0.0).rg;
  }
  outColor = vec4(sum / 14.0, 0.0, 1.0);
}`;

/** How a box or a post stands in the way of a light, written over the rays it covers. */
class Round {
  constructor() {
    // Two rows to a light. First what stands on the floor, as two distances and how steeply a ray
    // must climb to clear each. Then what is held clear of it: a distance, and the slopes it fills.
    this.data = new Float32Array(RAYS * GLOWS * 2 * 4);
    this.texture = new THREE.DataTexture(this.data, RAYS, GLOWS * 2, THREE.RGBAFormat, THREE.FloatType);
  }
  start(row) {
    const from = row * 2 * RAYS * 4;
    for (let i = 0; i < RAYS; i++) { const a = from + 4 * i, b = a + RAYS * 4; this.data[a] = this.data[a + 2] = this.data[b] = 1e3; this.data[a + 1] = this.data[a + 3] = this.data[b + 1] = this.data[b + 2] = 0; }
    this.row = from;
  }
  #put(ray, near, far, y, low, high) {
    const { data } = this, i = this.row + 4 * (((ray % RAYS) + RAYS) % RAYS), d = Math.max(0.05, y < high ? near : far) + 0.04, over = (high - y) / d;
    if (low > 0) {
      const b = i + RAYS * 4;
      if (d < data[b]) { data[b] = d; data[b + 1] = (low - y) / Math.max(0.05, y < low ? far : near); data[b + 2] = over; }
    } else if (d < data[i]) {
      // The one behind still counts where it stands higher.
      if (data[i + 1] > over) { data[i + 2] = data[i]; data[i + 3] = data[i + 1]; }
      data[i] = d; data[i + 1] = over;
    } else if (over > data[i + 1] && (d < data[i + 2] || over > data[i + 3])) { data[i + 2] = d; data[i + 3] = over; }
  }
  post(light, x, z, r, low, high) {
    const dx = x - light.x, dz = z - light.z, far = Math.hypot(dx, dz);
    if (far <= r + 0.03 || far > light.r + r) return;
    const half = Math.asin(r / far), mid = Math.atan2(dz, dx), k = RAYS / (2 * Math.PI);
    for (let i = Math.ceil((mid - half) * k - 0.5); i <= (mid + half) * k - 0.5; i++) {
      const off = (i + 0.5) / k - mid, along = far * Math.cos(off), in2 = r * r - (far * Math.sin(off)) ** 2;
      if (in2 > 0) this.#put(i, along - Math.sqrt(in2), along + Math.sqrt(in2), light.y, low, high);
    }
  }
  box(light, { x, z, yaw }, hx, hz, low, high) {
    const c = Math.cos(yaw), s = Math.sin(yaw), dx = light.x - x, dz = light.z - z, wide = Math.hypot(hx, hz), far = Math.hypot(dx, dz);
    if (far > light.r + wide) return;
    // The light in the prop's own frame, turned as Grounding turns it.
    const ox = dx * c - dz * s, oz = dx * s + dz * c;
    if (Math.abs(ox) < hx + 0.02 && Math.abs(oz) < hz + 0.02) return;
    const k = RAYS / (2 * Math.PI), mid = Math.atan2(-dz, -dx), half = far > wide ? Math.asin(wide / far) : Math.PI;
    for (let i = Math.ceil((mid - half) * k - 0.5); i <= (mid + half) * k - 0.5; i++) {
      const a = (i + 0.5) / k, wx = Math.cos(a), wz = Math.sin(a), ex = wx * c - wz * s || 1e-6, ez = wx * s + wz * c || 1e-6;
      const m = (-hx - ox) / ex, o = (hx - ox) / ex, q = (-hz - oz) / ez, r = (hz - oz) / ez;
      const near = Math.max(Math.min(m, o), Math.min(q, r)), out = Math.min(Math.max(m, o), Math.max(q, r));
      if (out > near && near > 0) this.#put(i, near, out, light.y, low, high);
    }
  }
}

export class Casting {
  constructor(gl, shapes, solid) {
    this.gl = gl;
    const side = CAST.size, plain = { format: THREE.RGFormat, depthBuffer: false };
    this.raw = new THREE.WebGLRenderTarget(side, side, { ...plain, generateMipmaps: true, minFilter: THREE.LinearMipmapNearestFilter });
    this.soft = new THREE.WebGLRenderTarget(side, side, plain);
    shared.tCast.value = this.soft.texture;
    const raw = (o) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, ...o });
    this.flat = raw({
      vertexShader: FLAT_VERTEX, fragmentShader: FLAT_FRAGMENT, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: {
        ...Object.fromEntries(['tVolA', 'tVolB', 'tVolDir', 'uPower', 'uLampColor', 'tSdf', 'uMood', 'tFloorAo', 'uCast'].map((k) => [k, shared[k]])),
        uLamp: { value: new THREE.Vector4() }, uBody: { value: new THREE.Vector3() }, uSector: { value: 0 },
      },
    });
    const sheet = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.blur = new THREE.Scene().add(new THREE.Mesh(sheet, raw({
      vertexShader: 'precision highp float; in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position, 1.0); }',
      fragmentShader: SOFT_FRAGMENT,
      uniforms: { tRaw: { value: this.raw.texture }, uCast: shared.uCast, uBlob: shared.uBlob, uBlobs: shared.uBlobs },
    })));
    this.blur.children[0].frustumCulled = false;
    /** Holds whatever is being drawn, without taking it out of the mine. */
    this.stand = new THREE.Scene();
    this.stand.matrixWorldAutoUpdate = false;
    this.lamp = new THREE.Camera();
    this.lamp.layers.enable(1);
    this.solid = solid;
    this.eye = new THREE.PerspectiveCamera(LAMP_ANGLE, 1, 0.09, 18);
    this.eye.layers.enable(1);
    // A turning lamp has a narrow beam that carries further.
    this.sweep = new THREE.PerspectiveCamera(100, 0.42, 0.3, 28);
    this.sweep.layers.enable(1);
    this.crates = shapes.map((shape) => {
      const mesh = new THREE.InstancedMesh(shape, this.solid, NEAR);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.layers.set(1);
      return mesh;
    });
    const n = 512;
    this.spots = new THREE.WebGLRenderTarget(n * (SPOT_MAPS + SPINNERS), n, { depthTexture: new THREE.DepthTexture(n * (SPOT_MAPS + SPINNERS), n, THREE.FloatType) });
    shared.tSpotShadow.value = this.spots.depthTexture;
    this.round = new Round();
    shared.tGlow.value = this.round.texture;
    this.blank = true;
  }

  /** What stands still, and `ground`, which knows the lamps. */
  load(scenery, ground, fixtures) {
    Object.assign(this, { scenery, ground, fixtures });
  }

  /** Only what a lamp here could reach, so that nobody pays for props at the far end of the mine. */
  gather(from, aim, reach, disguised) {
    const at = this.at ??= new THREE.Matrix4(), turn = this.turn ??= new THREE.Quaternion(), one = this.one ??= new THREE.Vector3(1, 1, 1), up = this.up ??= new THREE.Vector3(0, 1, 0), pos = this.pos ??= new THREE.Vector3();
    for (const mesh of this.crates) mesh.count = 0;
    for (const list of [this.scenery.props, disguised]) for (const p of list) {
      const dx = p.x - from.x, dz = p.z - from.z, d = Math.hypot(dx, dz), mesh = this.crates[p.kind];
      // Steeply up or down, a lamp lights ground on every side of it.
      if (d > reach || (d > 3 && (dx * aim.x + dz * aim.z) < d * 0.5 * Math.hypot(aim.x, aim.z)) || mesh.count === NEAR) continue;
      mesh.setMatrixAt(mesh.count++, at.compose(pos.set(p.x, p.y ?? 0, p.z), turn.setFromAxisAngle(up, p.yaw), one));
    }
    for (const mesh of this.crates) if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    return this.crates.filter((mesh) => mesh.count);
  }

  /** Have every shader ready before it is wanted. */
  warm() {
    const mesh = (o) => new THREE.Mesh(this.blur.children[0].geometry, o), { gl } = this;
    gl.setRenderTarget(this.raw);
    gl.compile(new THREE.Group().add(mesh(this.flat)), this.lamp);
    gl.compile(this.blur, this.lamp);
    gl.setRenderTarget(this.spots);
    gl.compile(new THREE.Group().add(mesh(this.solid), new THREE.InstancedMesh(this.crates[0].geometry, this.solid, 1)), this.eye);
  }

  /** Draw some of what is in the mine by itself. */
  draw(things, camera, material) {
    this.stand.children = things;
    this.stand.overrideMaterial = material;
    this.gl.render(this.stand, camera);
    this.stand.children = [];
  }

  /** The bodies' own shapes, laid on the floor from the lamps over them. `people` holds `x`, `z`, `floor` and `parts`. */
  floor(people, camera) {
    const { gl } = this, casts = [], grid = CAST.span / CAST.size;
    const ahead = 0.32 * CAST.span, { x: ex, z: ez } = camera.position, look = camera.matrixWorld.elements, flat = Math.hypot(look[8], look[10], 0.4);
    const cx = Math.round((ex - look[8] / flat * ahead) / grid) * grid, cz = Math.round((ez - look[10] / flat * ahead) / grid) * grid;
    for (const p of people) {
      const far = Math.max(Math.abs(p.x - cx), Math.abs(p.z - cz)), fade = Math.min(1, (CAST.span / 2 - far) / 2);
      if (fade <= 0 || p.floor > 1) continue;
      const over = this.ground.over(p.x, p.z).filter(({ lamp }) => shared.uPower.value[lamp.sector] > 0.01 && lamp.y > p.floor + 2);
      const cut = over[LAMPS]?.share ?? 0;
      // Fades out as another lamp takes its place, so that nothing jumps under a walking body.
      for (const { lamp, share } of over.slice(0, LAMPS)) {
        const weight = fade * Math.min(1, (share - cut) / 0.05, share / 0.05);
        if (weight > 0.02) casts.push({ p, lamp, weight, worth: share * weight / (3 + Math.hypot(p.x - ex, p.z - ez)) });
      }
    }
    if (!casts.length && this.blank) return;
    this.blank = !casts.length;
    shared.uCast.value.set(cx, cz, casts.length ? 1 : 0);
    if (!casts.length) return;
    casts.sort((a, b) => b.worth - a.worth);
    const { uLamp, uBody, uSector } = this.flat.uniforms, h = CAST.span / 2;
    gl.setRenderTarget(this.raw);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    const auto = gl.autoClear;
    gl.autoClear = false;
    for (const { p, lamp: l, weight } of casts.slice(0, DRAWINGS)) {
      uLamp.value.set(l.x, l.y, l.z, l.power); uBody.value.set(p.x, p.z, weight); uSector.value = l.sector;
      this.flat.uniformsNeedUpdate = true;
      // Down the line from the lamp through each point to the floor. A lamp's view of the floor is flat.
      const drop = l.y - p.floor;
      this.lamp.projectionMatrix.set(
        drop / h, (cx - l.x) / h, 0, (l.x * p.floor - cx * l.y) / h,
        0, (cz - l.z) / h, drop / h, (l.z * p.floor - cz * l.y) / h,
        0, 0, 0, 0,
        0, -1, 0, l.y);
      this.draw(p.parts, this.lamp, this.flat);
    }
    gl.setRenderTarget(this.soft);
    gl.render(this.blur, this.lamp);
    gl.autoClear = auto;
  }

  /** What the nearest headlamps, and the turning lamps over the lift, have in front of them. `wearers` are the slots the first shine from, whose own suits are left out. */
  headlamps(wearers, people, disguised) {
    const { gl } = this, n = Math.min(SPOT_MAPS, shared.uSpots.value), turning = shared.uSpinPos.value[0].w > 0 ? SPINNERS : 0;
    shared.uSpotMaps.value = n;
    if (!n && !turning) return;
    gl.setRenderTarget(this.spots);
    gl.clear();
    const auto = gl.autoClear, aim = this.aim ??= new THREE.Vector3();
    gl.autoClear = false;
    for (let k = 0; k < n + turning; k++) {
      const spins = k >= n, i = spins ? k - n : k, eye = spins ? this.sweep : this.eye;
      const [from, dir, seen] = spins ? [shared.uSpinPos.value[i], shared.uSpinDir.value[i], shared.uSpinMatrix.value[i]] : [shared.uSpotPos.value[i], shared.uSpotDir.value[i], shared.uSpotMatrix.value[i]];
      eye.position.copy(from);
      eye.lookAt(aim.copy(from).add(dir));
      eye.updateMatrixWorld();
      seen.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      this.spots.viewport.set((spins ? SPOT_MAPS + i : i) * this.spots.height, 0, this.spots.height, this.spots.height);
      gl.setRenderTarget(this.spots);
      const parts = people.filter((p) => (spins || p.slot !== wearers[i]) && Math.hypot(p.x - from.x, p.z - from.z) < 16).flatMap((p) => p.parts);
      this.draw([...parts, ...this.gather(from, dir, 16, disguised), ...this.fixtures.filter((m) => Math.hypot(m.position.x - from.x, m.position.z - from.z) < 16)], eye, this.solid);
    }
    gl.autoClear = auto;
  }

  /** What stands round each flare and cell. `lights` come in the order the shader has them. */
  glows(lights, people, disguised) {
    const n = Math.min(GLOWS, lights.length);
    shared.uGlows.value = n;
    if (!n) return;
    for (let i = 0; i < n; i++) {
      const light = lights[i];
      this.round.start(i);
      if (!light.casts) continue;
      for (const list of [this.scenery.props, disguised]) for (const p of list) {
        if (Math.abs(p.x - light.x) > light.r + 1.6 || Math.abs(p.z - light.z) > light.r + 1.6) continue;
        const { hx, hz, h } = KINDS[p.kind];
        this.round.box(light, p, hx, hz, 0, h);
      }
      for (const p of people) {
        if (Math.hypot(p.x - light.x, p.z - light.z) > light.r + 1 || p.floor > 1) continue;
        for (const leg of p.legs) this.round.post(light, leg.x, leg.z, leg.r, 0, leg.top);
        if (p.box) this.round.box(light, p.box, p.box.hx, p.box.hz, p.box.low, p.box.high);
        else this.round.post(light, p.x, p.z, 0.25, p.low, p.high);
      }
    }
    this.round.texture.needsUpdate = true;
  }

  dispose() {
    for (const t of [this.raw, this.soft, this.spots, this.round.texture, this.flat]) t.dispose();
  }
}
