// Turns a session's view into a picture.
import * as THREE from 'three';
import { DISGUISED, FOCUS, GRIP, HELD, JOB, KINDS, LIFT, LIFT_STATE, SIZE, STATION, TOOL } from '../core.js';
import { clamp, lerp, wrap } from '../session.js';
import { MimicBody, MinerBody, Tendrils, bitePitch } from './creatures.js';
import { prepareShells } from './morph.js';
import { formOf } from './shells.js';
import { Particles, dust } from './fx.js';
import { model, propGeometry } from './models.js';
import { SECTORS } from '../regions.js';
import { Post } from './post.js';
import { Outlines } from './outlines.js';
import { MAX_BLOBS, MAX_PINGS, MAX_POINTS, MAX_SPOTS, bakeTextures, objectMaterial, shared, worldMaterial } from './shaders.js';

/** Paint, for wall bands, signs and the map. */
/** `Fitting` in core/src/map.rs, in order. */
const FITTINGS = ['fan', 'voltage', 'berth', 'tray', 'trayend', 'duct', 'ductend', 'drain'];
export const SECTOR_PAINT = ['#d8d3c4', '#e0912a', '#3fae86', '#4f8fd0', '#c9627e', '#c8542a'];

/** The lift board and the helmet show the last second until it has elapsed. */
export function clockText(seconds) {
  const left = Math.ceil(seconds);
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
const LAMP_LIGHT = [[1, 0.84, 0.64], [1, 0.66, 0.34], [0.62, 1, 0.80], [0.70, 0.86, 1], [1, 0.76, 0.62], [1, 0.58, 0.26], [1, 0.07, 0.03], [0.5, 0.75, 1]];
const QUALITY = {
  low: { scale: 0.7, samples: 0, haze: false, shadow: 512 },
  medium: { scale: 1, samples: 2, haze: true, shadow: 1024 },
  high: { scale: 1.5, samples: 4, haze: true, shadow: 1024 },
};
const AO_SCALE = 10;
/** Where the lining starts, the height of one section, and its lamps above the section's foot. */
const HOISTWAY = { from: 6.2, step: 4, lamp: 2.12 };
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export class Renderer {
  constructor(canvas, quality, surfaces) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(74, 1, 0.05, 120);
    this.camera.rotation.order = 'YXZ';
    /** Degrees from top to bottom, for a miner standing still. */
    this.fov = 74;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.lampCamera = new THREE.PerspectiveCamera(108, 1, 0.09, 30);
    this.lampCamera.layers.set(1);
    this.depthOnly = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    this.post = new Post(this.gl);
    this.outlines = new Outlines();
    /** Things that only turn up later in a match. These copies are never drawn or thrown away, so their shaders stay. */
    const blank = new THREE.BufferGeometry(), later = (o) => new THREE.Mesh(blank, objectMaterial({ twoSided: true, ...o }));
    this.spares = new THREE.Group().add(this.outlines.spare, later({ living: true }), later({ shell: true }), later({ shell: true, hinged: true }));
    this.mineResources = new Set();
    this.retiringMaterials = [];
    this.shapes = propGeometry();
    prepareShells(this.shapes);
    bakeTextures(this.gl, surfaces);
    this.alarm = 0;
    LAMP_LIGHT.forEach((c, i) => shared.uLampColor.value[i].setRGB(...c, THREE.LinearSRGBColorSpace));
    this.setQuality(quality);
  }

  setQuality(name) {
    this.quality = QUALITY[name] ?? QUALITY.medium;
    this.shadow?.dispose();
    const n = this.quality.shadow;
    this.shadow = new THREE.WebGLRenderTarget(n, n, { depthTexture: new THREE.DepthTexture(n, n, THREE.FloatType) });
    shared.tHeadShadow.value = this.shadow.depthTexture;
    this.resize();
  }

  resize() {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const scale = this.quality.scale > 1 ? Math.min(this.quality.scale, Math.max(1, window.devicePixelRatio)) : this.quality.scale;
    this.gl.setPixelRatio(1);
    this.gl.setSize(Math.round(w * scale), Math.round(h * scale), false);
    this.camera.aspect = w / h;
    this.post.resize(Math.round(w * scale), Math.round(h * scale), this.quality);
    this.particles?.resize(this.gl.domElement.height);
  }

  #releaseMaterials() {
    for (const material of this.retiringMaterials) material.dispose();
    this.retiringMaterials.length = 0;
  }

  #retireMine() {
    this.#releaseMaterials();
    this.outlines.clear();
    this.bodies?.forEach(body => body.dispose());
    this.echoBodies?.forEach(body => body.dispose());
    for (const resource of this.mineResources) {
      if (resource.isMaterial) this.retiringMaterials.push(resource);
      else resource.dispose();
    }
    this.mineResources.clear();
  }

  /** Build a new mine. */
  load(scenery, game) {
    this.#retireMine();
    this.scenery = scenery;
    this.game = game;
    this.scene = new THREE.Scene();
    this.time = 0;
    this.pings = [];
    this.echoBodies = [];
    this.panels = [];
    this.shakes = new Map();
    this.bodies = new Map();
    this.previousDisguises = [];
    this.lastSlot = null;
    this.cam = { x: 48, y: 1.6, z: 45, bob: 0, crouch: 0, dist: 3, kick: 0, roll: 0, dead: 0, swing: 0 };
    this.headDir = new THREE.Vector3(0, 0, -1);
    this.flicker = Array(8).fill(1);
    this.#textures();
    const solid = (o) => { o.traverse((c) => { if (c.isMesh) c.layers.enable(1); }); this.scene.add(o); return o; };

    const buffer = new THREE.InterleavedBuffer(scenery.mesh, 10);
    const rock = new THREE.BufferGeometry();
    this.mineResources.add(rock);
    rock.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    rock.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
    rock.setAttribute('info', new THREE.InterleavedBufferAttribute(buffer, 4, 6));
    const mine = new THREE.Mesh(rock, worldMaterial());
    mine.frustumCulled = false;
    solid(mine);

    // Props, instanced by kind. Every kind keeps spare places for mimics wearing it.
    this.where = new Map();
    this.opened = null;
    this.props = this.shapes.map((shape, kind) => {
      const list = scenery.props.map((p, i) => ({ ...p, handle: i })).filter((p) => p.kind === kind);
      const g = shape.clone();
      const state = new THREE.InstancedBufferAttribute(new Float32Array((list.length + 8) * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('state', state);
      const mesh = new THREE.InstancedMesh(g, objectMaterial({ instanced: true, hinged: !!g.attributes.hinge }), list.length + 8);
      this.mineResources.add(g);
      this.mineResources.add(mesh);
      mesh.frustumCulled = false;
      list.forEach((p, i) => { this.#place(mesh, i, p); state.setXYZW(i, p.tint, 0, 0, 0); this.where.set(p.handle, { mesh, i }); });
      mesh.count = list.length;
      mesh.userData = { real: list.length, state };
      return solid(mesh);
    });

    const plain = objectMaterial();
    const add = (g, x, y, z, yaw = 0, material = plain) => { const m = new THREE.Mesh(g, material); m.position.set(x, y, z); m.rotation.y = yaw; return solid(m); };
    add(model('services'), 0, 0, 0);
    // The banks were drawn where the plan first had their halls. The seed says how far each has moved.
    scenery.banks.forEach((b, i) => {
      add(model(`${['press', 'tank'][i]}.${b.which}`), b.x, 0, b.z);
      add(model(`pipes.${i + 1}`), b.x, 0, b.z);
    });
    // One mesh for each kind of thing the seed hung on the walls.
    FITTINGS.forEach((name, kind) => {
      const list = scenery.fittings.filter((f) => f.kind === kind);
      if (!list.length) return;
      const g = model(`fitting.${name}`).clone();
      g.setAttribute('state', new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4));
      const mesh = new THREE.InstancedMesh(g, objectMaterial({ instanced: true }), list.length);
      this.mineResources.add(g);
      this.mineResources.add(mesh);
      mesh.frustumCulled = false;
      list.forEach((f, i) => this.#place(mesh, i, f));
      solid(mesh);
    });
    this.stations = scenery.stations.map((s) => ({ ...s, mesh: add(model(s.what === STATION.machine ? `machine.${s.sector}` : `station.${s.what}`), s.x, 0, s.z, s.yaw, objectMaterial()) }));
    this.#consoleSign(this.stations.find((s) => s.what === STATION.lift));
    this.#cabinetSign(this.stations.find((s) => s.what === STATION.resupply));
    this.veins = scenery.veins.map((v, i) => ({ ...v, mesh: add(model(`vein.${i}`), v.x, 0, v.z, v.yaw, objectMaterial()) }));
    for (const d of scenery.doors) { add(model(`portal.${d.half}`), d.x, 0, d.z, d.alongX ? Math.PI / 2 : 0); this.#signs(d); }

    this.boxes = [
      ...scenery.props.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, hx: KINDS[p.kind].hx, hz: KINDS[p.kind].hz, h: KINDS[p.kind].h })),
      ...scenery.doors.flatMap((d) => [-1, 1].map((k) => ({ x: d.x + (d.alongX ? 0 : k * (d.half + 0.05)), z: d.z + (d.alongX ? k * (d.half + 0.05) : 0), yaw: 0, hx: 0.32, hz: 0.32, h: 3 }))),
      ...scenery.doors.map((d) => ({ x: d.x, z: d.z, yaw: d.alongX ? Math.PI / 2 : 0, hx: d.half + 0.2, hz: 0.32, from: 2.45, h: 3 })),
      ...[-1, 1].map((side) => ({ x: LIFT.x + side * LIFT.half, z: LIFT.z, yaw: 0, hx: 0.13, hz: LIFT.half, h: 3 })),
      { x: LIFT.x, z: LIFT.z - LIFT.half, yaw: 0, hx: LIFT.half, hz: 0.13, h: 3 },
      { x: LIFT.x, z: LIFT.z + LIFT.half, yaw: 0, hx: LIFT.half, hz: 0.05, h: 3, gate: true },
    ];

    // A lamp looks as bright as it shines, so lamps share a skin only with others of the same power.
    this.lampSkins = new Map();
    const lampSkin = (sector, power) => {
      const key = `${sector} ${power.toFixed(2)}`;
      if (!this.lampSkins.has(key)) {
        const m = objectMaterial();
        m.uniforms.uTint.value.setRGB(...LAMP_LIGHT[sector], THREE.LinearSRGBColorSpace);
        this.lampSkins.set(key, { sector, power, glow: m.uniforms.uGlow, m });
      }
      return this.lampSkins.get(key).m;
    };
    const [tube, bulb] = [model('lamp.main'), model('lamp.emergency')];
    for (const l of scenery.lamps) {
      const mesh = add(l.sector === 6 ? bulb : tube, l.x, l.y, l.z, Math.sin(l.x * 3.1 + l.z) > 0 ? 0 : Math.PI / 2, lampSkin(l.sector, l.sector === 6 ? 1 : Math.min(1, l.power)));
      mesh.layers.disable(1);
    }

    add(model('lift.cage'), LIFT.x, 0, LIFT.z);
    this.hoistway = Array.from({ length: 9 }, (_, i) => add(model('lift.hoistway'), LIFT.x, HOISTWAY.from + i * HOISTWAY.step, LIFT.z));
    for (const m of this.hoistway) m.layers.disable(1);
    this.gate = add(model('lift.gate'), LIFT.x, 0, LIFT.z + LIFT.half);
    this.platform = add(model('lift.platform'), LIFT.x, 9, LIFT.z);
    this.#board();

    this.particles = new Particles();
    this.particles.resize(this.gl.domElement.height);
    const motes = dust();
    this.scene.add(this.particles.mesh, motes);
    this.mineResources.add(motes.geometry);
    this.mineResources.add(this.particles.mesh.geometry);
    this.tendrils = Array.from({ length: 4 }, () => {
      const t = new Tendrils();
      this.scene.add(t.mesh);
      this.mineResources.add(t.mesh.geometry);
      return t;
    });
    this.loose = Array.from({ length: 10 }, () => add(model('core'), 0, -9, 0));
    this.sticks = Array.from({ length: 10 }, () => add(model('flare'), 0, -9, 0, 0, objectMaterial()));
    this.ticks = Array.from({ length: 24 }, () => this.#tick());

    this.hands = new THREE.Group();
    const inHand = objectMaterial({ inHand: true });
    this.spray = new THREE.Mesh(model('sprayer.hand'), objectMaterial({ inHand: true, hinged: true }));
    this.pick = new THREE.Mesh(model('pick.hand'), inHand);
    this.scan = new THREE.Mesh(model('scanner.hand'), objectMaterial({ inHand: true }));
    this.held = new THREE.Mesh(model('core'), inHand);
    for (const m of [this.spray, this.pick, this.scan, this.held]) m.frustumCulled = false;
    this.hands.add(this.spray, this.pick, this.scan, this.held);
    this.scene.add(this.hands);
    // All scenery materials belong to this mine. Most geometry belongs
    // to the shared model library. Actors added later own their materials.
    this.scene.traverse(node => {
      if (node.material) this.mineResources.add(node.material);
    });
    this.#warm();
  }

  #place(mesh, i, p) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), q, new THREE.Vector3(1, 1, 1)));
  }

  #textures() {
    const { tx, ty, tz, gx, gz } = SIZE;
    ['tVolA', 'tVolB', 'tVolDir'].forEach((name, i) => {
      shared[name].value?.dispose();
      const t = new THREE.Data3DTexture(this.scenery.light[i], tx, ty, tz);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      shared[name].value = t;
    });
    const flat = (name, data, w, h, format, type) => {
      shared[name].value?.dispose();
      const t = new THREE.DataTexture(data, w, h, format, type);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      shared[name].value = t;
      return t;
    };
    flat('tSdf', Uint16Array.from(this.scenery.sdf, (v) => THREE.DataUtils.toHalfFloat(v)), gx, gz, THREE.RedFormat, THREE.HalfFloatType);
    const paint = SECTOR_PAINT.map((c) => new THREE.Color(c));
    const tint = new Uint8Array(tx * tz * 4);
    this.scenery.sectors.forEach((s, i) => tint.set((paint[s] ?? paint[0]).toArray().map((v) => v * 255).concat(255), i * 4));
    flat('tSector', tint, tx, tz, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.ao = new Uint8Array(SIZE.width * SIZE.depth * AO_SCALE * AO_SCALE);
    for (const p of this.scenery.props) this.#contact(this.ao, p);
    this.aoNow = this.ao.slice();
    this.aoKey = '';
    flat('tFloorAo', this.aoNow, SIZE.width * AO_SCALE, SIZE.depth * AO_SCALE, THREE.RedFormat, THREE.UnsignedByteType);
  }

  /** The dark a prop makes on the floor. Real props and set mimics are stamped by this same line. */
  #contact(ao, p) {
    const { hx, hz } = KINDS[p.kind], [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)], w = SIZE.width * AO_SCALE;
    const r = Math.ceil((Math.hypot(hx, hz) + 0.8) * AO_SCALE), [cx, cz] = [Math.round(p.x * AO_SCALE), Math.round(p.z * AO_SCALE)];
    for (let z = Math.max(0, cz - r); z <= Math.min(SIZE.depth * AO_SCALE - 1, cz + r); z++) for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) {
      const dx = (x + 0.5) / AO_SCALE - p.x, dz = (z + 0.5) / AO_SCALE - p.z;
      const lx = Math.max(0, Math.abs(dx * c - dz * s) - hx * 0.9), lz = Math.max(0, Math.abs(dx * s + dz * c) - hz * 0.9);
      const v = 215 * Math.exp(-Math.hypot(lx, lz) / 0.24);
      const i = z * w + x;
      if (v > ao[i]) ao[i] = v;
    }
  }

  #canvas(w, h) {
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    const texture = new THREE.CanvasTexture(c);
    texture.anisotropy = 4;
    return { c, g: c.getContext('2d'), texture };
  }
  #panel(texture, w, h, bright = 0.9) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color(bright, bright, bright) }));
    this.mineResources.add(m.geometry);
    this.mineResources.add(texture);
    this.panels.push(m);
    this.scene.add(m);
    return m;
  }

  /** Over each doorway on the trunk, the place on the other side of it, and on the way out which way to turn. */
  #signs(d) {
    const across = d.alongX ? [1, 0] : [0, 1];
    const at = (k) => this.scenery.sectors[Math.floor((d.z + across[1] * k) / 0.5) * SIZE.tx + Math.floor((d.x + across[0] * k) / 0.5)];
    const [near, far] = [at(-3), at(3)], gate = !near && !far;
    if (near === far && !gate) return;
    for (const [side, to] of [[-1, far], [1, near]]) {
      const { c, g, texture } = this.#canvas(512, 72);
      g.fillStyle = '#0b0d0f'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = SECTOR_PAINT[to]; g.fillRect(0, 0, 14, c.height);
      g.font = '600 46px "Bahnschrift", "DIN Alternate", "Arial Narrow", sans-serif';
      g.textBaseline = 'middle';
      // Walking out of a room west of the trunk, the lift is on the left and the caves are on the right.
      const [lift, caves] = !d.alongX ? ['↑ Lift', ''] : side < 0 ? ['← Lift', `${SECTORS[5]} →`] : ['Lift →', `← ${SECTORS[5]}`];
      const [first, last] = to ? [SECTORS[to], ''] : gate && side < 0 ? ['Workings ↑', ''] : side < 0 || !d.alongX ? [lift, caves] : [caves, lift];
      const small = g.font.replace('46px', '30px');
      for (const [text, x, align] of [[first, 34, 'left'], [last, 494, 'right']]) {
        g.fillStyle = text === caves ? SECTOR_PAINT[5] : SECTOR_PAINT[to];
        g.textAlign = align;
        if (text === caves) g.font = small;
        g.fillText(text, x, 39);
        g.font = small.replace('30px', '46px');
      }
      const m = this.#panel(texture, 1.7, 0.24, 0.55);
      m.position.set(d.x + across[0] * side * 0.315, 2.72, d.z + across[1] * side * 0.315);
      m.rotation.y = d.alongX ? side * Math.PI / 2 : side > 0 ? 0 : Math.PI;
    }
  }

  /** Both approaches need a readable sign, including the back of the desk behind the mesh. */
  /** Over the cabinet, how many sprays the crew's richium has bought. */
  #cabinetSign(cabinet) {
    this.shelfArt = this.#canvas(384, 120);
    this.shelfStock = -1;
    for (const side of [-1, 1]) {
      const face = this.#panel(this.shelfArt.texture, 1, 0.31);
      cabinet.mesh.add(face);
      face.position.set(0, 2.3, side * 0.03);
      face.rotation.y = side < 0 ? Math.PI : 0;
    }
  }
  #drawShelf(stock) {
    if (stock === this.shelfStock) return;
    this.shelfStock = stock;
    const { g, texture } = this.shelfArt;
    g.fillStyle = '#07130d'; g.fillRect(0, 0, 384, 120);
    g.fillStyle = stock ? '#7dffb0' : '#ff7a5c';
    g.font = 'bold 72px "Bahnschrift", sans-serif';
    g.textAlign = 'center';
    g.fillText(stock ? `SPRAY ${stock}` : 'NO SPRAY', 192, 86, 350);
    texture.needsUpdate = true;
  }

  #consoleSign(desk) {
    const { g, texture } = this.#canvas(384, 120);
    g.fillStyle = '#ffb330';
    g.fillRect(0, 0, 384, 120);
    g.fillStyle = '#191511';
    g.fillRect(14, 14, 92, 92);
    g.strokeStyle = '#ffb330';
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(32, 62); g.lineTo(60, 34); g.lineTo(88, 62);
    g.moveTo(60, 38); g.lineTo(60, 88);
    g.stroke();
    g.font = 'bold 96px "Bahnschrift", sans-serif';
    g.textAlign = 'center';
    g.fillText('LIFT', 244, 95, 234);
    for (const side of [-1, 1]) {
      const face = this.#panel(texture, 1, 0.31);
      desk.mesh.add(face);
      face.position.set(0, 2.04, -0.24 + side * 0.082);
      face.rotation.y = side < 0 ? Math.PI : 0;
    }
  }

  /** The board over the lift gate: what the company still wants before it will bring you up. */
  #board() {
    this.boardArt = this.#canvas(768, 256);
    this.boardKey = '';
    const m = this.#panel(this.boardArt.texture, 3.3, 1.1, 0.8);
    m.position.set(LIFT.x, 3.62, LIFT.z + LIFT.half + 0.16);
  }
  #drawBoard(s) {
    const key = [s.cores, s.ore, s.lift, Math.ceil(s.liftT), Math.ceil(s.clock)].join();
    if (key === this.boardKey) return;
    this.boardKey = key;
    const { c, g, texture } = this.boardArt;
    const font = (px, w = 600) => { g.font = `${w} ${px}px "Bahnschrift", "DIN Alternate", "Arial Narrow", sans-serif`; };
    g.fillStyle = '#080a0b'; g.fillRect(0, 0, c.width, c.height);
    g.textBaseline = 'alphabetic';
    const [main, note] = s.lift === LIFT_STATE.called ? [`Lift in ${Math.ceil(s.liftT)}`, 'Stay close to the gate']
      : s.lift === LIFT_STATE.open ? [`Doors close in ${Math.ceil(s.liftT)}`, 'Get in'] : [null, null];
    if (main) {
      g.fillStyle = '#ffb347'; font(92); g.fillText(main, 34, 128);
      g.fillStyle = '#c9c2b0'; font(44, 400); g.fillText(note, 36, 206);
    } else {
      g.fillStyle = '#c9c2b0'; font(34, 400); g.fillText('Power cells', 34, 52); g.fillText('Richium', 34, 168);
      for (let i = 0; i < s.coresNeeded; i++) { g.fillStyle = i < s.cores ? '#4fb8ff' : '#1b2730'; g.fillRect(34 + i * 74, 68, 62, 40); }
      g.fillStyle = '#2a2114'; g.fillRect(34, 184, 430, 40);
      g.fillStyle = '#ffae3d'; g.fillRect(34, 184, 430 * Math.min(1, s.ore / s.quota), 40);
      g.fillStyle = '#e9dfc7'; font(40); g.fillText(`${s.ore} of ${s.quota}`, 482, 218);
      g.fillStyle = s.clock < 140 ? '#ff5a3c' : '#e9dfc7'; font(84); g.fillText(clockText(s.clock), 560, 118);
    }
    texture.needsUpdate = true;
  }

  #tick() {
    if (!this.tickArt) {
      const { g, texture } = this.tickArt = this.#canvas(64, 64);
      g.strokeStyle = '#7dffb0'; g.lineWidth = 9; g.lineCap = g.lineJoin = 'round';
      g.beginPath(); g.moveTo(14, 34); g.lineTo(27, 47); g.lineTo(50, 18); g.stroke();
      texture.needsUpdate = true;
    }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tickArt.texture, blending: THREE.AdditiveBlending, depthWrite: false, color: 0x66cc88 }));
    s.scale.setScalar(0.16);
    s.visible = false;
    this.scene.add(s);
    return s;
  }

  // ---- Events ----

  ping(x, z, { range, speed = 10, strength = 1, color, tail = 1.1, privateTo, sonar }) {
    this.pings.push({ x, z, t: 0, range, speed, strength, color, tail, privateTo, sonar });
    if (this.pings.length > MAX_PINGS) {
      const expendable = this.pings.findIndex((p) => p.sonar == null);
      this.pings.splice(Math.max(0, expendable), 1);
    }
  }

  react(e, view) {
    const P = this.particles, self = view.snap.slot;
    const who = view.actors.get(e.a);
    switch (e.what) {
      case 'footstep': this.ping(e.x, e.z, { range: 4 + 6 * e.b, color: [0.22, 0.75, 1.0], strength: 0.5 + 0.6 * e.b }); break;
      case 'falseStep': {
        // The second foot rings longer and carries the green of the repellent.
        const color = e.b ? [0.12, 1.0, 0.55] : [0.22, 0.75, 1.0];
        this.ping(e.x, e.z, { range: 5, color, strength: 0.86, tail: e.b ? 0.54 : 1.1, privateTo: self });
        break;
      }
      case 'motor': this.ping(e.x, e.z, { range: 6 + 5 * e.b, speed: 9, color: [0.55, 0.62, 0.9], strength: 0.4 + 0.5 * e.b, tail: 0.8 }); break;
      case 'landed': case 'gate': this.ping(e.x, e.z, { range: 15, speed: 13, color: [1.0, 0.72, 0.36], strength: 1.1, tail: 0.6 }); break;
      case 'heartbeat': this.ping(e.x, e.z, { range: 4.5, speed: 6, color: [1.0, 0.10, 0.16], strength: 0.9 }); break;
      case 'rummage': this.ping(e.x, e.z, { range: 7, color: [1.0, 0.66, 0.22], strength: 0.8 }); break;
      case 'draw': this.ping(e.x, e.z, { range: 3.6, color: [0.36, 1.0, 0.69], strength: 0.55 }); break;
      case 'pick': {
        this.ping(e.x, e.z, { range: 11, color: [1.0, 0.66, 0.22], strength: 1.1 });
        const near = this.veins.reduce((a, b) => (Math.hypot(a.x - e.x, a.z - e.z) < Math.hypot(b.x - e.x, b.z - e.z) ? a : b));
        P.burst(12, { x: lerp(near.x, e.x, 0.3), y: 1, z: lerp(near.z, e.z, 0.3), spread: 1.8, vy: 0.8, color: [3, 1.7, 0.4], size: 0.018, life: 0.5, gravity: 7 });
        if (e.a === self) this.cam.kick = 0.5;
        break;
      }
      case 'skitter': if (e.a !== self) this.ping(e.x, e.z, { range: 3, color: [0.5, 0.2, 0.7], strength: 0.4 }); break;
      case 'sonar': this.ping(e.x, e.z, { range: e.b, speed: 13, color: [0.62, 0.36, 1.0], strength: 1.5, tail: 0.28, sonar: e.a }); break;
      case 'spray': {
        this.ping(e.x, e.z, { range: 7, color: [0.3, 1.0, 0.6], strength: 1 });
        if (!who) break;
        const [fx, fz] = [-Math.sin(who.yaw), -Math.cos(who.yaw)];
        const y = who.held === HELD.grappled || who.crouch ? 0.9 : 1.4;
        P.burst(110, { x: e.x + fx * 0.5, y: y - 0.08, z: e.z + fz * 0.5, vx: fx * 7, vy: Math.sin(who.pitch) * 6, vz: fz * 7, spread: 1.5, color: [0.10, 0.34, 0.20], size: 0.12, life: 0.75, drag: 2.6, grow: 2.6 });
        if (e.a === self) this.cam.kick = 1;
        break;
      }
      case 'misted':
      case 'repelled': P.burst(60, { x: e.x, y: 0.7, z: e.z, spread: 2.2, vy: 0.8, color: [0.12, 0.5, 0.26], size: 0.11, life: 1.2, drag: 2, grow: 2, jitter: 0.4 }); break;
      case 'seared': P.burst(26, { x: e.x, y: 0.7, z: e.z, spread: 1.7, vy: 1.1, color: [3.2, 0.8, 0.2], size: 0.026, life: 0.7, gravity: 4 }); break;
      case 'eaten': P.burst(130, { x: e.x, y: 0.9, z: e.z, spread: 2.6, vy: 1.4, color: [1.1, 0.05, 0.04], size: 0.05, life: 1.0, gravity: 8, jitter: 0.25 }); break;
      case 'snare': case 'grapple': this.ping(e.x, e.z, { range: 9, color: [1, 0.2, 0.3], strength: 1.3 }); break;
      case 'coreFed': P.burst(50, { x: e.x, y: 1.1, z: e.z, spread: 1.6, vy: 1.2, color: [0.4, 1.3, 2.4], size: 0.03, life: 0.9, gravity: 2 }); break;
      case 'loot': if (e.a > 0) P.burst(16, { x: e.x, y: 0.9, z: e.z, spread: 0.6, vy: 0.9, color: [0.9, 0.8, 0.5], size: 0.02, life: 0.7 }); break;
      case 'twitch': this.shakes.set(e.a, 1); break;
      case 'morph': P.burst(14, { x: e.x, y: 0.85, z: e.z, spread: 1.4, vy: 0.25, color: [0.09, 0.68, 0.72], size: 0.025, life: 0.38, jitter: 0.52, gravity: 7 }); break;
      case 'burned': if (e.b) P.burst(30, { x: e.x, y: 0.7, z: e.z, spread: 0.7, vy: 1.5, color: [0.7, 0.35, 0.2], size: 0.07, life: 0.8, jitter: 0.4, grow: 1.5 }); break;
    }
  }

  // ---- A frame ----

  /**
   * Start every shader compiling, which happens off this thread. One that is first needed in the
   * middle of a match can stop the game for a third of a second.
   */
  #warm() {
    const { gl } = this, plain = this.shapes.find(Boolean);
    gl.setRenderTarget(this.shadow);
    gl.compile(new THREE.Group().add(new THREE.Mesh(plain, this.depthOnly), new THREE.InstancedMesh(plain, this.depthOnly, 1)), this.lampCamera);
    gl.setRenderTarget(this.post.scene);
    gl.compile(this.scene, this.camera);
    gl.compile(this.spares, this.camera);
    for (const pass of this.post.passes) gl.compile(pass.scene, pass.camera);
    gl.setRenderTarget(null);
  }

  draw(dt, view, look) {
    const { snap, actors } = view, me = actors.get(snap.slot), hive = me?.mimic ?? false;
    this.time += dt;
    shared.uTime.value = this.time;
    for (const e of view.events) this.react(e, view);
    this.#lamps(dt, snap);
    this.#aim(dt, view, me, look);
    this.#dressProps(dt, view, me);
    this.#people(dt, view, me, look);
    this.#falseCrew(dt, view);
    this.#fixtures(dt, snap, view.stage);
    this.#lights(view, me, hive, look);
    this.#echo(dt, me, snap, hive, view.stage);
    this.#night(dt, me, snap, hive, view.stage, look);
    this.particles.update(dt);

    const c = this.cam;
    c.mourned = me && !me.alive ? (c.mourned ?? 0) + dt : 0;
    const fear = hive ? 0 : clamp((snap.me.fear - 25) / 75, 0, 1), lens = this.post.lens.material.uniforms;
    lens.uFear.value += (fear - lens.uFear.value) * ease(3, dt);
    const hurt = me?.alive && snap.me.held ? 0.35 + 0.65 * snap.me.squeeze * (snap.me.held === HELD.grappled ? 1 : 0.5) : 0;
    lens.uHurt.value += (hurt - lens.uHurt.value) * ease(7, dt);
    const self = hive && me?.alive && !look.free;
    lens.uSpray.value += ((self ? snap.me.daze : 0) - lens.uSpray.value) * ease(snap.me.daze > lens.uSpray.value ? 12 : 2.5, dt);
    lens.uDazzle.value += ((self ? me.exposure * (1 - me.set) : 0) - lens.uDazzle.value) * ease(10, dt);
    const ringing = snap.me.set * Math.min(snap.me.ringing, 1) * 0.5;
    // Without motion the double image stays, and holds still.
    const still = this.reducedMotion.matches;
    lens.uDaze.value = hive && !look.free ? Math.max(lens.uSpray.value, still ? 0 : ringing) : 0;
    lens.uSwim.value = still ? 0 : this.time;
    lens.uGray.value += ((me && !me.alive && !view.stage ? (snap.me.fate && c.mourned > 5 ? 0.12 : 0.75) : 0) - lens.uGray.value) * ease(2, dt);
    lens.uExposure.value = hive ? 1.55 : 1.3;

    const gl = this.gl;
    gl.info.reset();
    if (shared.uHeadOn.value > 0) {
      this.scene.overrideMaterial = this.depthOnly;
      gl.setRenderTarget(this.shadow);
      gl.clear();
      gl.render(this.scene, this.lampCamera);
      this.scene.overrideMaterial = null;
    }
    gl.setRenderTarget(this.post.scene);
    gl.setClearColor(0x000000, 1);
    gl.clear();
    gl.render(this.scene, this.camera);
    const marks = hive || view.stage ? null : this.outlines.collect(view, this.bodies, this.shapes, this.post.scene.depthTexture);
    this.post.render(this.camera, snap.mists, marks);
    // Keep shared shader programs alive until the next mine has drawn once.
    if (this.retiringMaterials.length) this.#releaseMaterials();
  }

  #lamps(dt, snap) {
    // Once the winch has the Shaft's cells, the lamp at the lift is an emergency one, until the lift brings its own.
    const alarm = snap.lift === LIFT_STATE.called ? clamp(1 - snap.power[0] / 0.25, 0, 1) : 0;
    this.alarm += (alarm - this.alarm) * ease(5, dt);
    LAMP_LIGHT[7].forEach((c, i) => { shared.uLampColor.value[7]['rgb'[i]] = lerp(c, LAMP_LIGHT[6][i], this.alarm); });
    for (let s = 0; s < 8; s++) {
      const p = snap.power[s];
      // Failing lamps stutter: always on the way down, and now and then once the grid is weak.
      const n = Math.sin(this.time * 31 + s * 7) + Math.sin(this.time * 47.3 + s * 3) + Math.sin(this.time * 5.1 + s * 11);
      const dying = p > 0.02 && p < snap.ambient - 0.06;
      const weak = snap.act >= 1 && Math.sin(this.time * 0.37 + s * 2.4) > 0.93;
      const want = s < 6 && ((dying && n > -0.4) || (weak && n > 1.1)) ? 0.25 : 1;
      this.flicker[s] += (want - this.flicker[s]) * ease(38, dt);
      shared.uPower.value[s] = p * this.flicker[s] * (s === 6 ? 0.8 + 0.2 * Math.sin(this.time * 2.2) : s === 7 ? 1 - 0.3 * this.alarm * (0.5 + 0.5 * Math.sin(this.time * 2.6)) : 1);
    }
    for (const { sector, power, glow } of this.lampSkins.values()) glow.value = 0.04 + shared.uPower.value[sector] * power;
  }

  #aim(dt, view, me, look) {
    const { snap } = view, c = this.cam, cam = this.camera;
    if (!me) return;
    if (this.lastSlot !== snap.slot) {
      this.lastSlot = snap.slot;
      shared.uEcho.value = shared.uNight.value = 0;
      c.x = me.x; c.z = me.z; c.dead = 0;
      c.swing = 0;
      c.sight = 0;
      c.bite = undefined;
      c.height = me.mimic ? formOf(me).h : 0;
      c.side = c.shoulder = c.toe = undefined;
    }
    let { yaw, pitch } = look;
    c.cutaway = 0;
    const speed = Math.hypot(me.vx, me.vz);
    let fov = this.fov;
    this.hands.visible = false;
    c.kick *= Math.exp(-dt * 9);
    if (look.free) {
      // A camera held by nobody: the menu's, and the screenshot tool's.
      cam.position.set(look.free.x, look.free.y, look.free.z);
      cam.rotation.set(look.free.pitch, look.free.yaw, 0);
      fov = look.free.fov ?? 62;
    } else if (!me.alive || me.escaped || (snap.outcome > 0 && !me.mimic && !view.stage)) {
      c.dead = Math.min(1, c.dead + dt * 0.45);
      const [x, z] = [me.x + Math.sin(this.time * 0.12) * 2.2 * c.dead, me.z + Math.cos(this.time * 0.12) * 2.2 * c.dead];
      const reach = this.game.reach(me.x, me.z, x, z) * 0.9;
      cam.position.set(lerp(me.x, x, reach), lerp(1.2, 2.45, c.dead), lerp(me.z, z, reach));
      cam.lookAt(me.x, 0.4, me.z);
    } else if (me.mimic) {
      this.#chase(dt, view, me, yaw, pitch);
      // Pace in the dark is worth feeling.
      fov = this.fov + 6 + 7 * shared.uNight.value * clamp(speed / 4, 0, 1) * (1 - me.set);
    } else {
      c.crouch += ((me.crouch ? 1 : 0) - c.crouch) * ease(11, dt);
      const stride = clamp(speed / 4.7, 0, 1);
      c.bob += speed * dt * 1.9;
      const down = snap.me.held === HELD.grappled ? 0.55 : 0;
      c.sink = (c.sink ?? 0) + (down - (c.sink ?? 0)) * ease(7, dt);
      let shake = 0.004 * Math.max(0, snap.me.fear - 50) / 50;
      if (snap.me.held) {
        // Human input already includes the pull. Spectated bots steer independently.
        const m = view.actors.get(snap.me.heldBy);
        if (m && !me.human) {
          yaw += wrap(Math.atan2(me.x - m.x, me.z - m.z) - yaw) * 0.85;
          pitch = bitePitch(m, me, snap.me.held);
        }
        shake = 0.018 + 0.03 * snap.me.squeeze;
      }
      if (this.reducedMotion.matches) shake = 0;
      const wob = (f) => Math.sin(this.time * f) + Math.sin(this.time * f * 1.7 + 2);
      const eye = lerp(1.62, 1.05, c.crouch) - c.sink + Math.sin(c.bob * 2) * 0.028 * stride;
      const side = Math.cos(c.bob) * 0.022 * stride;
      cam.position.set(me.x + Math.cos(yaw) * side, eye + (me.y ?? 0), me.z - Math.sin(yaw) * side);
      const lean = clamp(-(me.vx * Math.cos(yaw) - me.vz * Math.sin(yaw)) * 0.006, -0.03, 0.03);
      c.roll += (lean - c.roll) * ease(8, dt);
      cam.rotation.set(pitch + c.kick * 0.025 + wob(23) * shake, yaw + wob(19) * shake, c.roll + wob(17) * shake * 0.7);
      fov = this.fov + (me.sprint ? 7 : 0) * stride;
      if (!view.stage) this.#hands(dt, snap, me, stride);
    }
    cam.fov += (fov - cam.fov) * ease(8, dt);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    shared.uEye.value.copy(cam.position);

    // The headlamp trails the head a little, which gives it weight.
    const on = look.free ? !!look.free.lamp : !me.mimic && me.alive && me.lamp && (snap.outcome === 0 || !!view.stage);
    shared.uHeadOn.value = on ? 1 - 0.25 * Math.max(0, Math.sin(this.time * 13) * Math.sin(this.time * 2.9) - 0.75) * 4 : 0;
    if (on) {
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      this.headDir.lerp(dir, ease(16, dt)).normalize();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
      const at = shared.uHead.value.copy(cam.position).addScaledVector(right, 0.14);
      at.y += 0.17;
      shared.uHeadDir.value.copy(this.headDir);
      this.lampCamera.position.copy(at);
      this.lampCamera.lookAt(at.clone().add(this.headDir));
      this.lampCamera.updateMatrixWorld();
      shared.uHeadMatrix.value.multiplyMatrices(this.lampCamera.projectionMatrix, this.lampCamera.matrixWorldInverse);
    }
  }

  #chase(dt, { snap, actors }, me, yaw, pitch) {
    const c = this.cam;
    const body = this.bodies.get(`${me.slot}`);
    const shape = body?.root.visible ? body.molt.form : formOf(me);
    c.height += (shape.h - c.height) * ease(10, dt);
    const h = c.height;
    const py = clamp(h + 0.6 - me.set * 0.22, 1.38, 2.18);
    const want = 3.1 + h * 0.35, flat = Math.cos(pitch);
    const dy = clamp(-Math.sin(pitch), (0.2 - py) / want, (2.5 - py) / want);
    const room = (angle) => {
      const dx = Math.sin(angle) * flat, dz = Math.cos(angle) * flat;
      const reach = this.game.reach(me.x, me.z, me.x + dx * want, me.z + dz * want);
      const wall = reach < 1 ? Math.max(0, want * reach - 0.24 / flat) : want;
      return Math.min(wall, this.#boom([me.x, py, me.z], [dx, dy, dz], want, snap));
    };

    // A straight view over the shell hides the whole grapple. Pick a side once,
    // then let the player keep looking around for rescuers.
    const prey = me.grip === GRIP.grapple && !this.reducedMotion.matches && actors.get(me.partner);
    if (prey && c.bite === undefined) {
      const bearing = Math.atan2(me.x - prey.x, me.z - prey.z);
      const angle = wrap(yaw - bearing);
      c.bite = 0;
      let best = -Infinity;
      for (const side of [-1.22, 1.22]) {
        const turn = side - angle;
        if (Math.abs(angle) > 1.22 || Math.abs(turn) > 1.65) continue;
        const score = Math.min(2.6, room(bearing + side)) - Math.abs(turn) * 0.6;
        if (score > best) { best = score; c.bite = turn; }
      }
    }
    if (!prey) c.bite = undefined;
    c.swing += ((c.bite ?? 0) - c.swing) * ease(5, dt);
    yaw += c.swing;

    // Choose a clear shoulder once. Re-centre to see by sound, during a
    // grab or if a wall crowds that side. Aim at the middle of copy range.
    if (c.side === undefined) {
      c.side = room(yaw + 0.38) + 0.5 < room(yaw - 0.38) ? -0.38 : 0.38;
    }
    const roomAhead = room(yaw);
    const open = clamp(1 + (room(yaw + c.side) - roomAhead) / 0.85, 0, 1);
    const shoulder = me.grip === GRIP.open && !this.reducedMotion.matches ? c.side * open * (1 - me.set) : 0;
    c.shoulder = lerp(c.shoulder ?? shoulder, shoulder, ease(9, dt));
    const boom = yaw + c.shoulder;
    const dx = Math.sin(boom) * flat, dz = Math.cos(boom) * flat;
    const clear = c.shoulder === 0 ? roomAhead : room(boom);
    // Pull in immediately at a corner. Ease out only into space we know to be clear.
    c.dist = Math.min(clear, c.dist + (clear - c.dist) * ease(6, dt));
    const y = py + dy * c.dist;
    const lift = Math.min(0.54, Math.max(0, 2.3 - y)) * clamp(1.6 - c.dist, 0, 1);
    this.camera.position.set(me.x + dx * c.dist, y + lift, me.z + dz * c.dist);
    const toe = Math.atan2(flat * c.dist * Math.sin(c.shoulder), 3.5 + flat * c.dist * Math.cos(c.shoulder));
    c.toe = lerp(c.toe ?? toe, toe, ease(17, dt));
    // Sprayed, the floor will not stay level.
    const lurch = this.reducedMotion.matches ? 0 : (snap.me.daze ?? 0) * (0.11 * Math.sin(this.time * 1.9) + 0.05 * Math.sin(this.time * 3.1 + 1));
    c.lurch = lerp(c.lurch ?? 0, lurch, ease(6, dt));
    this.camera.rotation.set(pitch - Math.min(0.12 * Math.abs(c.swing), Math.max(0, pitch + 0.23)), yaw + c.toe, c.lurch);
    const near = clamp(1.9 + Math.max(0, h - 1.1) * 0.86 - flat * c.dist, 0, 1);
    // Even a short prop can cover the victim once the plates spread.
    const biting = me.grip === GRIP.snare || (me.grip === GRIP.grapple && Math.abs(c.swing) < 0.6);
    const tall = clamp((h - 1.05) / 0.65, 0, 1);
    const sight = biting ? 1 : snap.me.prey >= 0 || snap.me.guarded ? tall : 0;
    c.sight += (sight - c.sight) * ease(18, dt);
    c.cutaway = Math.max(near * near * (3 - 2 * near), 0.27 * c.sight);
  }

  /** How far a camera can back away from a mimic before furniture or a door frame gets between them. */
  #boom([x, y, z], [dx, dy, dz], want, snap) {
    let clear = want;
    const others = snap.disguised.filter((p) => p.handle !== DISGUISED + snap.slot).map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, hx: KINDS[p.kind].hx, hz: KINDS[p.kind].hz, h: KINDS[p.kind].h }));
    for (const b of this.boxes.concat(others)) {
      if (b.gate && snap.lift === LIFT_STATE.open) continue;
      const [ox, oz] = [x - b.x, z - b.z];
      if (Math.hypot(ox, oz) > want + 1.2) continue;
      const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
      let [near, far] = [-Infinity, Infinity];
      for (const [o, d, lo, hi] of [[ox * c - oz * s, dx * c - dz * s, -b.hx - 0.14, b.hx + 0.14], [ox * s + oz * c, dx * s + dz * c, -b.hz - 0.14, b.hz + 0.14], [y, dy, (b.from ?? 0) - 0.14, b.h + 0.14]]) {
        if (Math.abs(d) < 1e-5) { if (o < lo || o > hi) near = Infinity; continue; }
        const [p, q] = [(lo - o) / d, (hi - o) / d];
        near = Math.max(near, Math.min(p, q));
        far = Math.min(far, Math.max(p, q));
      }
      // A box that already holds the mimic cannot be backed out of, so it does not count.
      if (near < far && near > 0.05 && near < clear) clear = near;
    }
    return clear;
  }

  #hands(dt, snap, me, stride) {
    const h = this.hands, cam = this.camera, s = snap.me;
    // Nothing in your hands helps once it has you.
    h.visible = s.held !== HELD.grappled;
    h.position.copy(cam.position);
    h.quaternion.copy(cam.quaternion);
    const poses = this.poses ??= { spray: me.tool === TOOL.spray ? 0 : -1, pick: 0, scan: 0, core: 0 };
    const busy = [JOB.search, JOB.mine, JOB.feed, JOB.deposit, JOB.callLift, JOB.resupply].includes(s.job);
    poses.core += ((s.core ? 1 : 0) - poses.core) * ease(9, dt);
    if (s.job === JOB.draw) {
      // Track the actual draw. At the click the barrel has to be up even on a slow frame.
      poses.spray = THREE.MathUtils.smoothstep(s.jobT, 0.12, 0.94) - 1;
    } else {
      const ready = me.tool === TOOL.spray && !busy;
      poses.spray += ((s.job === JOB.spray ? 1 : ready ? 0 : -1) - poses.spray) * ease(17, dt);
    }
    poses.pick += ((me.tool === TOOL.pick && !busy ? 1 : 0) - poses.pick) * ease(17, dt);
    poses.scan += ((s.job === JOB.scan ? 1 : busy || s.core ? -1 : 0) - poses.scan) * ease(11, dt);
    const bx = Math.cos(this.cam.bob) * 0.012 * stride, by = Math.abs(Math.sin(this.cam.bob)) * -0.014 * stride + Math.sin(this.time * 1.4) * 0.002;
    const up = Math.max(0, poses.spray), away = Math.max(0, -poses.spray);
    this.spray.visible = away < 0.98;
    // The last graduation is the extra charge you can scavenge above a refill.
    this.spray.material.uniforms.uOpen.value = s.charges / (s.fullCharges + 1);
    this.spray.position.set(0.23 - up * 0.10 + bx, -0.20 + up * 0.05 - away * 0.35 + by, -0.44 - up * 0.08 + this.cam.kick * 0.05);
    this.spray.rotation.set(0.08 + this.cam.kick * 0.18 - (me.sprint ? 0.35 : 0), 0.1 - up * 0.1, -0.62 * away - (me.sprint ? 0.25 : 0));
    this.pick.visible = poses.pick > 0.03;
    this.pick.position.set(0.30 + bx, -0.77 + poses.pick * 0.50 + by, -0.49);
    this.pick.rotation.set(-0.32 - (me.sprint ? 0.34 : 0), -0.51, -0.24 - 0.4 * (1 - poses.pick));
    const up2 = Math.max(0, poses.scan), away2 = Math.max(0, -poses.scan);
    this.scan.position.set(-0.212 + up2 * 0.082 + bx, -0.264 + up2 * 0.124 - away2 * 0.35 + by * 0.8, -0.46 + up2 * 0.03);
    this.scan.rotation.set(-0.25 + up2 * 0.25, 0.35 - up2 * 0.25, 0.08);
    this.scan.material.uniforms.uGlow.value = 0.3 + up2 * 1.1 * (0.6 + 0.4 * Math.sin(this.time * 30));
    this.held.visible = poses.core > 0.03;
    this.held.position.set(bx, -0.74 + poses.core * 0.26 + by, -0.62);
    this.held.rotation.set(0.35, 0, 0.12);
  }

  #dressProps(dt, view, me) {
    const { snap } = view;
    for (const [h, v] of this.shakes) { const n = v - dt * 2.6; if (n <= 0) this.shakes.delete(h); else this.shakes.set(h, n); }
    const mark = me?.mimic ? (snap.me.focus === FOCUS.prop && snap.me.set <= 0 ? snap.me.focusId : -1) : (snap.me.focus === FOCUS.prop && snap.me.offer ? snap.me.focusId : -1);
    const shiver = (h) => { const v = this.shakes.get(h) ?? 0; return v > 0 ? Math.sin(v * Math.PI) : 0; };
    // What was open when you arrived is open. What someone opens, you see open.
    this.opened ??= Float32Array.from(snap.used);
    snap.used.forEach((used, h) => {
      const at = this.where.get(h);
      this.opened[h] = clamp(this.opened[h] + (used ? dt * 3.5 : -dt * 3.5), 0, 1);
      const lid = this.opened[h];
      at.mesh.userData.state.setXYZW(at.i, this.scenery.props[h].tint, lid * lid * (3 - 2 * lid), h === mark ? 1 : 0, shiver(h));
    });
    const extra = this.props.map(() => 0);
    for (const p of snap.disguised) {
      const mesh = this.props[p.kind], i = mesh.userData.real + extra[p.kind]++;
      this.#place(mesh, i, p);
      // Only the owner can fade through their own disguise. Other instances keep their focus highlight.
      const local = me?.mimic && p.handle === DISGUISED + snap.slot;
      const highlight = local ? -this.cam.cutaway : p.handle === mark ? 1 : 0;
      mesh.userData.state.setXYZW(i, p.tint, p.used ? 1 : 0, highlight, shiver(p.handle));
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.props.forEach((mesh, k) => { mesh.count = mesh.userData.real + extra[k]; mesh.userData.state.needsUpdate = true; });

    const key = snap.disguised.map((p) => [p.kind, p.x.toFixed(2), p.z.toFixed(2), p.yaw.toFixed(2)].join()).join(';');
    if (key !== this.aoKey) {
      this.aoKey = key;
      this.aoNow.set(this.ao);
      for (const p of snap.disguised) this.#contact(this.aoNow, p);
      shared.tFloorAo.value.needsUpdate = true;
    }
    this.ticks.forEach((t, i) => {
      const c = me?.mimic ? null : snap.cleared[i];
      const p = c && (c.handle >= DISGUISED ? snap.disguised.find((d) => d.handle === c.handle) : this.scenery.props[c.handle]);
      t.visible = !!p;
      if (p) { t.position.set(p.x, KINDS[p.kind].h + 0.22, p.z); t.material.opacity = Math.min(1, c.left / 6); }
    });
  }

  #people(dt, view, me, look) {
    const { snap, actors } = view, gone = new Set(this.bodies.keys());
    const firstPerson = me?.alive && !me.mimic && !me.escaped && !snap.outcome && !look.free;
    let rope = 0;
    for (const a of actors.values()) {
      if (!a.alive || a.escaped || (a.mimic && a.set >= 1)) continue;
      const key = `${a.slot}`;
      gone.delete(key);
      let body = this.bodies.get(key);
      if (!body) {
        body = a.mimic ? new MimicBody(this.shapes) : new MinerBody(a.name);
        if (a.mimic) body.addTo(this.scene); else this.scene.add(body.root);
        this.bodies.set(key, body);
      }
      const partner = actors.get(a.partner);
      // In a crowded rescue you can step inside another suit or a hunter holding a friend.
      // Keep your own attacker's siphon solid. Set disguises never enter this pass.
      const crowd = firstPerson && a.slot !== snap.me.heldBy ? clamp((0.63 - Math.hypot(me.x - a.x, me.z - a.z)) / 0.31, 0, 1) : 0;
      if (a.mimic) {
        body.show(true);
        const near = [...actors.values()].filter((o) => !o.mimic && o.alive).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
        const holds = a.grip === GRIP.snare || a.grip === GRIP.grapple;
        body.update(dt, this.time, a, {
          prey: holds ? partner : null, watch: holds ? partner : near,
          cutaway: a.slot === snap.slot ? this.cam.cutaway : crowd,
          wasSet: this.previousDisguises.some(p => p.handle === DISGUISED + a.slot),
        });
        const y = body.molt.form.seam + 0.32, bare = 1 - a.set;
        if (a.repelled && Math.random() < dt * (a.reeling ? 34 : 9)) this.particles.burst(2, { x: a.x, y, z: a.z, spread: 1.5, color: [0.16, 1.6, 0.89], size: 0.045, life: 0.55, gravity: 6 });
        // Skin steams in proportion to the light on it, and spits sparks only near the worst.
        if (Math.random() < dt * 26 * a.exposure * bare) this.particles.burst(1, { x: a.x, y, z: a.z, spread: 0.45, vy: 1.1, color: [0.11, 0.095, 0.08], size: 0.13, life: 1.1, grow: 2.2, drag: 1.2, jitter: 0.35 });
        if (Math.random() < dt * 22 * Math.max(0, a.exposure - 0.35) * bare) this.particles.burst(1, { x: a.x, y, z: a.z, spread: 1, vy: 0.9, color: [2.4, 0.6, 0.12], size: 0.028, life: 0.75, jitter: 0.3 });
        if (holds && partner && rope < this.tendrils.length) {
          const t = this.tendrils[rope++], mine = partner.slot === snap.slot;
          const to = new THREE.Vector3(partner.x, mine ? 1.02 - (this.cam.sink ?? 0) : 1.0 - (a.grip === GRIP.grapple ? 0.4 : 0), partner.z);
          const grapple = a.grip === GRIP.grapple;
          const reach = grapple ? 1 - THREE.MathUtils.smoothstep(body.fold, 0.19, 0.98) : clamp(a.gripT * 3.5, 0, 1);
          const coil = grapple ? 1 - THREE.MathUtils.smoothstep(body.fold, 0, 0.62) : clamp(a.gripT * 1.5 - 0.4, 0, 1);
          t.mesh.visible = reach > 0;
          if (reach > 0) t.update(this.time, body.pore, to, reach, coil);
        }
      } else {
        body.root.visible = !!look.free || a.slot !== snap.slot;
        body.update(dt, this.time, a, { cutaway: crowd });
      }
    }
    this.previousDisguises = snap.disguised;
    for (; rope < this.tendrils.length; rope++) this.tendrils[rope].mesh.visible = false;
    for (const key of gone) {
      const body = this.bodies.get(key);
      const a = actors.get(+key);
      // A mimic that set or stepped out of sight keeps its body for next time.
      if (body instanceof MimicBody) body.show(false);
      else if (!a || !a.alive || a.escaped) {
        this.scene.remove(body.root);
        body.dispose();
        this.bodies.delete(key);
      }
    }
  }

  #falseCrew(dt, { snap, echoes = [] }) {
    let count = 0;
    for (const echo of echoes) {
      if (echo.age < 0) continue;
      if (count === this.echoBodies.length) {
        const body = new MinerBody(0);
        this.scene.add(body.root);
        this.echoBodies.push(body);
      }
      const body = this.echoBodies[count++];
      body.root.visible = true;
      const life = Math.min(echo.age * 9, (1.35 - echo.age) * 3, snap.me.ringing * 3, 1);
      const pose = { ...echo, name: 0, pitch: 0, job: JOB.none, tool: TOOL.hands, crouch: false, lamp: false };
      body.update(dt, this.time, pose, { cutaway: 1 - life });
    }
    for (; count < this.echoBodies.length; count++) this.echoBodies[count].root.visible = false;
  }

  #fixtures(dt, s, stage) {
    this.#drawBoard(s);
    this.#drawShelf(s.stock);
    const open = s.lift === LIFT_STATE.open;
    const y = s.lift === LIFT_STATE.waiting ? 9 : s.lift === LIFT_STATE.called ? clamp((s.liftT - 0.6) * 0.95, 0, 9) : s.lift === LIFT_STATE.gone ? 12 : 0;
    this.platform.position.y += (y - this.platform.position.y) * ease(4, dt);
    this.gate.position.y += ((open ? 2.75 : 0) - this.gate.position.y) * ease(4, dt);
    if (stage) {
      this.platform.position.y = stage.lift;
      this.gate.position.y = 2.75 * stage.gate;
    }
    this.veins.forEach((v, i) => {
      const left = s.veins[i];
      v.mesh.material.uniforms.uGlow.value = left > 0 ? 0.5 + left * 0.25 + 0.1 * Math.sin(this.time * 1.5 + i) : 0;
      v.mesh.material.uniforms.uTint.value.setScalar(left > 0 ? 1 : 0.4);
    });
    this.stations.forEach((st, i) => {
      const focus = s.me.focus === FOCUS.station && s.me.focusId === i && (s.me.offer || s.me.job === JOB.sabotage);
      // A machine that has run, or lost its region's cell, goes out.
      const lit = st.what !== STATION.machine ? 0.85 : s.regions[st.sector].ran ? 0.08 : 0.08 + 0.8 * Math.min(1, s.power[st.sector] * 4);
      st.mesh.material.uniforms.uGlow.value = lit + (focus ? 0.5 + 0.4 * Math.sin(this.time * 6) : 0);
    });
    this.loose.forEach((m, i) => { const c = s.loose[i]; m.position.set(c?.x ?? 0, c ? 0.02 : -9, c?.z ?? 0); });
    for (const m of s.mists) {
      if (s.me.set > 0.5 || m.age > 0.94 || Math.random() > dt * 28) continue;
      const angle = Math.random() * Math.PI * 2;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const x = m.x + dx * m.radius * 0.88, z = m.z + dz * m.radius * 0.88;
      if (this.game.reach(m.x, m.z, x, z) < 0.99) continue;
      const y = 0.1 + (1 - m.age) ** 2 * Math.random() * 1.4;
      this.particles.burst(2, { x, y, z, vx: dx * 0.44, vz: dz * 0.44, spread: 0.3, jitter: 0.04,
        color: [0.39, 1.7, 0.48], size: 0.035, life: 0.36, gravity: 3 });
    }
    this.sticks.forEach((m, i) => {
      const f = s.flares[i];
      m.position.set(f?.x ?? 0, f ? f.y : -9, f?.z ?? 0);
      if (!f) return;
      m.rotation.y = i * 2.1;
      m.material.uniforms.uGlow.value = f.strength;
      if (Math.random() < dt * 45 * f.strength ** 2) this.particles.burst(1, { x: f.x, y: f.y + 0.05, z: f.z, spread: 0.5, vy: 1.3, color: [3.2, 0.9, 0.5], size: 0.022, life: 0.6, gravity: 2 });
      if (Math.random() < dt * 9 * f.strength) this.particles.burst(1, { x: f.x, y: f.y + 0.15, z: f.z, spread: 0.12, vy: 0.6, color: [0.16, 0.05, 0.04], size: 0.28, life: 1.8, grow: 2.5, drag: 0.4 });
    });
  }

  #lights(view, me, hive, look) {
    const { snap, actors } = view, eye = this.camera.position;
    const spots = [...actors.values()].filter((a) => !a.mimic && a.alive && !a.escaped && a.lamp && (look.free || a.slot !== snap.slot) && Math.hypot(a.x - eye.x, a.z - eye.z) < 32).slice(0, MAX_SPOTS);
    spots.forEach((a, i) => {
      const flat = Math.cos(a.pitch), f = [-Math.sin(a.yaw) * flat, Math.sin(a.pitch), -Math.cos(a.yaw) * flat];
      const height = a.held === HELD.grappled ? 1.1 : a.crouch ? 1.3 : 1.72;
      shared.uSpotPos.value[i].set(a.x + f[0] * 0.3, height + (a.y ?? 0), a.z + f[2] * 0.3, 1);
      shared.uSpotDir.value[i].set(...f);
    });
    shared.uSpots.value = spots.length;

    const blue = [0.35, 1.0, 1.9], points = [];
    const add = (x, y, z, r, color, k = 1) => points.push({ x, y, z, r, color: color.map((c) => c * k), d: Math.hypot(x - eye.x, y - eye.y, z - eye.z) - r });
    for (const f of snap.flares) {
      const k = (0.85 + Math.random() * 0.3) * f.strength;
      add(f.x, f.y + 0.25, f.z, 6 + 5 * f.strength, [6.5, 0.7 + f.strength, 0.12 + 0.83 * f.strength], k);
    }
    for (const c of snap.loose) add(c.x, 0.3, c.z, 5, blue);
    const cradle = (p) => add(p.x, 1.0, p.z, 5, blue, 0.9);
    this.scenery.props.forEach((p, i) => { if (p.kind === 11 && !snap.used[i]) cradle(p); });
    for (const p of snap.disguised) if (p.kind === 11 && !p.used) cradle(p);
    for (const a of actors.values()) {
      if (a.alive && a.core) add(a.x - Math.sin(a.yaw) * 0.5, 0.95, a.z - Math.cos(a.yaw) * 0.5, 6.5, blue, 1.1);
      if (a.alive && a.mimic && !a.escaped && a.set < 1) {
        const body = this.bodies.get(`${a.slot}`);
        if (body.molt.light > 0) add(a.x, 1.2 - 0.2 * body.fold, a.z, 5, blue, 0.9 * body.molt.light);
      }
    }
    this.veins.forEach((v, i) => { if (snap.veins[i] > 0) add(v.x + Math.sin(v.yaw) * 0.5, 0.9, v.z + Math.cos(v.yaw) * 0.5, 3.6, [1.5, 0.85, 0.2], 0.25 + 0.2 * snap.veins[i]); });
    // The lift brings its own light, and passes a pair of lamps every section.
    const lift = this.platform.position.y;
    if (view.stage || snap.lift === LIFT_STATE.called || snap.lift === LIFT_STATE.open) add(LIFT.x, lift + 2.3, LIFT.z, 6, [0.85, 0.95, 1], 0.7);
    if (eye.y > 2.5) {
      for (const m of this.hoistway) {
        const y = m.position.y + HOISTWAY.lamp;
        if (Math.abs(y - eye.y) < 6.5) for (const side of [-1, 1]) add(LIFT.x + side * 2, y, LIFT.z, 5.5, [0.72, 0.86, 1], 2.1);
      }
    }
    if (hive && me.alive) add(me.x, 1.5, me.z, 9, [0.34, 0.24, 0.5], 1.4);
    points.sort((a, b) => a.d - b.d);
    const near = points.slice(0, MAX_POINTS).filter((p) => p.d < 26);
    near.forEach((p, i) => { shared.uPointPos.value[i].set(p.x, p.y, p.z, p.r); shared.uPointColor.value[i].set(...p.color); });
    shared.uPoints.value = near.length;

    const feet = [...actors.values()].filter((a) => a.alive && !a.escaped && !(a.y > 0.3) && !(a.mimic && a.set >= 1)).slice(0, MAX_BLOBS);
    feet.forEach((a, i) => {
      const width = a.mimic ? this.bodies.get(`${a.slot}`).molt.form.hx : 0;
      shared.uBlob.value[i].set(a.x, a.z, width + 0.55, a.mimic ? 0.6 : 0.5);
    });
    shared.uBlobs.value = feet.length;
  }

  #echo(dt, me, snap, hive, stage) {
    // A perfect prop sees only echoes, even on the first frame after
    // taking over a bot. Daylight returns gradually on a strike.
    const want = hive && me.alive && snap.outcome === 0 ? THREE.MathUtils.smoothstep(me.set, 0.35, 1) : 0;
    shared.uEcho.value = Math.max(want, lerp(shared.uEcho.value, want, ease(9, dt)));
    if (want === 0 && shared.uEcho.value < 0.004) shared.uEcho.value = 0;
    if (stage) shared.uEcho.value = stage.echo;
    const ear = stage?.ear ?? me;
    if (ear) shared.uSelf.value.set(ear.x, 0.5, ear.z);
    for (const p of this.panels) p.visible = shared.uEcho.value < 0.5;
    this.pings = this.pings.filter((p) => {
      if (p.privateTo != null && (p.privateTo !== snap.slot || want < 1 || !snap.me.ringing)) return false;
      p.t += dt;
      return p.t * p.speed < p.range + 2.5 / p.tail;
    });
    shared.uSweep.value.set(0, 0, 0, 0);
    this.pings.forEach((p, i) => {
      const radius = p.t * p.speed, fade = clamp(1 - (radius - p.range * 0.4) / (p.range * 0.6 + 2.5 / p.tail), 0, 1);
      if (p.sonar === snap.slot) shared.uSweep.value.set(p.x, p.z, radius, p.range);
      // Rock muffles: a sound from the next room is a smudge, not a map.
      p.clear ??= ear ? (this.game.reach(p.x, p.z, ear.x, ear.z) > 0.95 ? 1 : 0.4) : 1;
      shared.uPing.value[i].set(p.x, p.z, Math.min(radius, p.range), p.strength * fade * p.clear);
      shared.uPingColor.value[i].set(...p.color, p.tail);
    });
    shared.uPings.value = this.pings.length;
  }

  /** Eyes for the dark open slowly as light leaves the body, and shut fast when it lands. */
  #night(dt, me, snap, hive, stage, look) {
    const on = hive && me.alive && !stage && !look.free && snap.outcome === 0;
    const want = on ? (1 - me.exposure) ** 1.4 * (1 - 0.65 * snap.me.daze) : 0;
    shared.uNight.value += (want - shared.uNight.value) * ease(want > shared.uNight.value ? 2.5 : 9, dt);
    if (!on) shared.uNight.value = 0;
  }

  /** Where a point in the mine falls on screen, in CSS pixels. `null` when it is behind you. */
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (0.5 - v.y * 0.5) * window.innerHeight };
  }
}
