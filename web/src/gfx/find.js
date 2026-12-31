// What you just found, turning over in the middle of the picture. It is drawn on top of the finished frame with a light
// of its own, so that it looks the same in the pitch dark as under a lamp.
import * as THREE from 'three';
import { KIT, LOOT } from '../core.js';
import { foundTool } from '../workshop.js';
import { model } from './models.js';
import { brokenGeometry, kitGeometry } from './workshop.js';

/** Seconds it takes to arrive, how long it stays, and to go. */
const IN = 0.3, STAY = 2.3, OUT = 0.25;
/** Its middle and its width, as parts of the screen's height. The name goes over its lower edge, clear of the prompt. */
export const FIND = { y: 0.4, size: 0.42, seconds: IN + STAY + OUT };
const SIZE = 512;
const FACING = { [KIT.harness]: Math.PI };

const ITEMS = { [LOOT.core]: 'core', [LOOT.collar]: 'valve.collar', [LOOT.can]: 'sprayer', [LOOT.boost]: 'servo' };
const geometryOf = (loot) => ITEMS[loot] ? model(ITEMS[loot]) : kitGeometry(foundTool[loot]);

const lit = () => new THREE.ShaderMaterial({
  uniforms: { uInk: { value: new THREE.Color() } },
  side: THREE.DoubleSide,
  vertexShader: `attribute vec3 color; attribute vec4 mat; varying vec3 vN, vC, vP; varying vec4 vM;
    void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; vN = normalMatrix * normal; vC = color; vM = mat; gl_Position = projectionMatrix * p; }`,
  fragmentShader: `uniform vec3 uInk; varying vec3 vN, vC, vP; varying vec4 vM;
    void main() {
      vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0), v = normalize(-vP), key = normalize(vec3(0.5, 0.8, 0.65)), fill = normalize(vec3(-0.8, 0.1, 0.45));
      float k = max(dot(n, key), 0.0), shine = pow(max(dot(n, normalize(key + v)), 0.0), mix(90.0, 10.0, vM.y)) * mix(0.25, 1.1, vM.x);
      vec3 c = vC * (0.34 + 2.1 * k * vec3(1.0, 0.95, 0.86) + 0.65 * max(dot(n, fill), 0.0) * vec3(0.7, 0.85, 1.0)) + shine * vec3(1.0, 0.95, 0.86) * 0.7;
      c += uInk * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.85 + vC * abs(vM.z) * 1.3;
      gl_FragColor = vec4(pow(c / (1.0 + 0.28 * c), vec3(1.0 / 2.2)), 1.0);
    }`,
});

/** A dark disc that fades into the mine, a ring in the colour of the thing, and rays that turn behind it. */
const card = (texture) => new THREE.ShaderMaterial({
  uniforms: { tItem: { value: texture }, uInk: { value: new THREE.Color() }, uShow: { value: 0 }, uTurn: { value: 0 }, uRing: { value: 0 }, uBonus: { value: false } },
  transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tItem; uniform vec3 uInk; uniform float uShow, uTurn, uRing; uniform bool uBonus; varying vec2 vUv;
    void main() {
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float disc = 0.8 * (1.0 - smoothstep(0.5, 0.98, r));
      float rays = pow(0.5 + 0.5 * sin(a * 9.0 + uTurn), 3.0) * smoothstep(0.12, 0.4, r) * (1.0 - smoothstep(0.45, 0.95, r));
      float ring = 1.0 - smoothstep(0.004, 0.014, abs(r - uRing));
      if (uBonus) {
        // The suit frames its own cartridge with four short registration marks.
        vec2 d = abs(p) - vec2(0.79, 0.44);
        ring = (1.0 - smoothstep(0.006, 0.022, abs(max(d.x, d.y)))) * step(-0.15, min(d.x, d.y));
        rays = 0.0;
        disc = 0.8 * (1.0 - smoothstep(0.0, 0.21, max(d.x, d.y)));
      }
      vec3 ink = uInk * (0.34 * rays + 0.3 * (1.0 - smoothstep(0.0, 0.75, r)) + 0.75 * ring);
      vec4 back = vec4(vec3(0.03, 0.036, 0.04) * disc + ink, clamp(disc + 0.3 * ring, 0.0, 1.0)), item = texture2D(tItem, vUv);
      gl_FragColor = (item + back * (1.0 - item.a)) * uShow;
    }`,
});

export class Find {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
    this.camera.position.z = 6.4;
    // Warm up with the same vertex attributes the rotating finds will use.
    this.item = new THREE.Mesh(geometryOf(LOOT.core), lit());
    this.pivot = new THREE.Group();
    this.pivot.add(this.item);
    this.scene.add(this.pivot);
    this.target = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4 });
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), card(this.target.texture));
    this.face.frustumCulled = false;
    this.flat = new THREE.Scene().add(this.face);
    this.age = Infinity;
  }
  get on() { return this.age < FIND.seconds; }

  /** `broken` is a tool that has just gone, in place of something found. */
  show(loot, ink, broken = 0) {
    const geometry = broken ? brokenGeometry(broken) : geometryOf(loot);
    geometry.boundingSphere ?? geometry.computeBoundingSphere();
    const { center, radius } = geometry.boundingSphere;
    this.item.geometry = geometry;
    this.item.position.copy(center).multiplyScalar(-1);
    this.pivot.scale.setScalar(1 / radius);
    this.face.material.uniforms.uBonus.value = loot === LOOT.boost;
    this.front = FACING[broken || foundTool[loot]] ?? 0;
    for (const m of [this.item.material, this.face.material]) m.uniforms.uInk.value.set(ink);
    this.age = 0;
  }
  /** Something needs their eyes more. */
  hide() { this.age = Math.max(this.age, IN + STAY); }
  clear() { this.age = Infinity; }

  draw(gl, dt, still) {
    if (!this.on) return;
    const t = this.age;
    this.age += dt;
    const come = Math.min(1, t / IN), go = Math.max(0, Math.min(1, (t - IN - STAY) / OUT)), x = come - 1;
    // It swings round fast to face you, settles, and drifts on, so that you see all of it and never lose its front.
    const grow = still ? 1 : (1 + 2.4 * x * x * x + 1.4 * x * x) * (1 - 0.5 * go * go);
    const u = this.face.material.uniforms, bonus = u.uBonus.value;
    const turn = bonus ? -0.34 + 0.2 * t : -0.5 - 5.4 * Math.exp(-3.6 * t) + 0.42 * t;
    this.pivot.rotation.set(0.16, this.front + (still ? -0.45 : turn), 0, 'XYZ');
    this.pivot.position.y = bonus ? 0 : 0.1 + (still ? 0 : 0.03 * Math.sin(t * 2.2));
    this.camera.zoom = 0.86 * Math.max(0.01, grow);
    this.camera.updateProjectionMatrix();
    u.uShow.value = Math.min(1, t / 0.12) * (1 - go);
    u.uTurn.value = still ? 0 : t * 0.8;
    u.uRing.value = 0.74 * (still ? 1 : 1 + 0.2 * x);
    gl.setRenderTarget(this.target);
    gl.setClearColor(0, 0);
    gl.clear();
    gl.render(this.scene, this.camera);
    gl.setClearColor(0, 1);
    gl.setRenderTarget(null);
    const { width: w, height: h } = gl.domElement, size = Math.round((bonus ? 0.28 : FIND.size) * h);
    const y = bonus ? 0.36 : FIND.y;
    gl.autoClear = false;
    gl.setViewport(Math.round((w - size) / 2), Math.round(h * (1 - y) - size / 2), size, size);
    gl.render(this.flat, this.camera);
    gl.setViewport(0, 0, w, h);
    gl.autoClear = true;
  }
}
