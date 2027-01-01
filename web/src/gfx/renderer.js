// Turns a session's view into a picture.
import * as THREE from 'three';
import { ALIKE, CART_ROLL, DISGUISED, FOCUS, GAS, GRIP, HELD, JOB, KIT, KIT_RACK, LIFT, LIFT_STATE, SIZE, STATION, TOOL } from '../core.js';
import { clamp, ease, lerp, wrap } from '../session.js';
import { Purchase, bout, urge } from '../struggle.js';
import { MimicBody, MinerBody, bitePitch, crowdCutaway, kneel } from './creatures.js';
import { CrewSpacing } from './crew-spacing.js';
import { CRADLE, Transfers, sling } from './cell.js';
import { MinerKit } from './kit.js';
import { Chase } from './chase.js';
import { prepareShells } from './morph.js';
import { formOf } from './shells.js';
import { BootShadows, Particles, dust } from './fx.js';
import { GROUND, Grounding } from './grounding.js';
import { Casting, LAMP_ANGLE } from './casting.js';
import { Jets } from './jet.js';
import { Air, Spores } from './gas.js';
import { model, propGeometry, stationGeometry } from './models.js';
import { MACHINES, SECTOR_PAINT, banks } from '../regions.js';
import { fault, peg } from '../workshop.js';
import { kitGeometry, toolGeometry } from './workshop.js';
import { ceilingBounds, stringLights } from './strings.js';
import { plumb, tankSign } from './spray-line.js';
import { bayBoard, doorBoard, doorSigns, gatePlates, label, liftBoard, servicePlate } from './boards.js';
import { shaftPlan, shaftReadings } from './shaft-plan.js';
import { Spinners } from './spinners.js';
import { reaches, stoppage, valveNumber } from '../spray-line.js';
import { Find } from './find.js';
import { Post } from './post.js';
import { QUALITY } from './quality.js';
import { Outlines } from './outlines.js';
import { SonarPrints } from './sonar-prints.js';
import { MAX_BLOBS, MAX_PINGS, MAX_POINTS, MAX_SPOTS, bakeTextures, objectMaterial, shared, worldMaterial } from './shaders.js';

/** One lamp's light is shared among the bulbs of a string, and each of them is small. */
const STRING_GLOW = 1.4;
/** `Fitting` in core/src/map.rs, in order. */
const FITTINGS = ['fan', 'voltage', 'berth', 'tray', 'trayend', 'duct', 'ductend', 'drain'];
const LAMP_LIGHT = [[1, 0.84, 0.64], [1, 0.66, 0.34], [0.62, 1, 0.80], [0.70, 0.86, 1], [1, 0.76, 0.62], [1, 0.58, 0.26], [1, 0.07, 0.03], [0.5, 0.75, 1]];
/** Where the lining starts, the height of one section, and its lamps above the section's foot. */
const HOISTWAY = { from: 6.2, step: 4, lamp: 2.12 };

/** Hang a moving part or a printed face at the frame drawn in the library. */
function mount(parent, name, part) {
  const frame = parent.geometry.userData.mounts[name];
  part.position.copy(frame.position);
  part.quaternion.copy(frame.rotation);
  part.scale.copy(frame.scale);
  parent.add(part);
}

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
    /** How gloomy the mine is for miners. Only the test bed asks for anything but 1. */
    this.mood = 1;
    this.find = new Find();
    /** Less motion, by the game's own setting. It stills the view and never the mine. */
    this.calm = false;
    /** How far a frightened miner's view shakes, in radians at full fear. Asleep: 0.004 wakes it. */
    this.fearShake = 0;
    this.lampCamera = new THREE.PerspectiveCamera(LAMP_ANGLE, 1, 0.09, 18);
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
    // Keep the warmed sonar shader across changes of scene. Each contact gets its own pose.
    this.sonarPrints = new SonarPrints();
    this.casting = new Casting(this.gl, this.shapes, this.depthOnly);
    bakeTextures(this.gl, surfaces);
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
    const { clientWidth: w, clientHeight: h } = this.gl.domElement;
    /** In CSS pixels. Asking the page again in the middle of a frame makes it lay itself out there and then. */
    this.size = { w, h };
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
    this.sonarPrints.clear();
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
    this.find.clear();
    this.shakes = new Map();
    this.bodies = new Map();
    this.crew = new CrewSpacing(this.shapes);
    // What the camera can see, for work that only shows in the picture.
    this.sight = new THREE.Frustum();
    this.toLens = new THREE.Matrix4();
    this.around = new THREE.Sphere();
    this.previousDisguises = [];
    this.lastSlot = null;
    this.cam = { x: 48, y: 1.6, z: 45, bob: 0, crouch: 0, kick: 0, roll: 0, dead: 0 };
    this.headDir = new THREE.Vector3(0, 0, -1);
    this.flicker = Array(8).fill(1);
    this.steady = Array(8).fill(0);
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
    this.shells = new Map();
    // In a match on a server that is every prop there is but the cradles.
    const spare = scenery.outline ? ALIKE : 8;
    this.props = this.shapes.map((shape, kind) => {
      const list = scenery.props.map((p, i) => ({ ...p, handle: i })).filter((p) => p.kind === kind);
      const g = shape.clone();
      const state = new THREE.InstancedBufferAttribute(new Float32Array((list.length + spare) * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('state', state);
      const mesh = new THREE.InstancedMesh(g, objectMaterial({ instanced: true, hinged: !!g.attributes.hinge }), list.length + spare);
      this.mineResources.add(g);
      this.mineResources.add(mesh);
      mesh.frustumCulled = false;
      list.forEach((p, i) => { this.#place(mesh, i, p); state.setXYZW(i, p.tint, 0, 0, 0); this.where.set(p.handle, { mesh, i }); });
      mesh.count = list.length;
      mesh.userData = { real: list.length, state };
      // Lamps draw only the ones near them, from copies of their own.
      this.scene.add(mesh);
      return mesh;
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
    this.wheels = new Map();
    // The works of a cradle are inside a prop that is drawn already, so all they need is somewhere to hang a plate.
    this.stations = scenery.stations.map((s) => ({ ...s, mesh: s.what === STATION.receptacle ? this.#hanger(s) : add(stationGeometry(s), s.x, 0, s.z, s.yaw, objectMaterial({ hinged: true })) }));
    for (const st of this.stations.filter(s => s.what === STATION.valve)) {
      st.wheel = new THREE.Mesh(model('valve.wheel'), plain);
      mount(st.mesh, 'wheel', st.wheel);
      st.wheel.layers.enable(1);
      st.collar = new THREE.Mesh(model('valve.collar'), plain);
      st.collar.visible = false;
      st.mesh.add(st.collar);
    }
    this.spores = new Spores(add, this.mineResources);
    this.#liftSigns();
    this.#cabinetSign(this.stations.find((s) => s.what === STATION.resupply));
    this.#toolWall(plain);
    this.#servicePlates();
    plumb(this.stations, add);
    this.purchase = new Purchase();
    this.caught = null;
    this.veins = scenery.veins.map((v, i) => ({ ...v, mesh: add(model(`vein.${i}`), v.x, 0, v.z, v.yaw, objectMaterial()) }));
    const trim = objectMaterial({ banded: true });
    for (const d of scenery.doors) {
      const frame = add(model(`portal.${d.half}`), d.x, 0, d.z, d.alongX ? Math.PI / 2 : 0, trim);
      this.#signs(d, frame);
    }

    this.chase = new Chase(game, scenery);

    // A lamp looks as bright as it shines, so lamps share a skin only with others of the same power.
    this.lampSkins = new Map();
    const lampSkin = (sector, power, dead = 0.04) => {
      const key = `${sector} ${power.toFixed(2)} ${dead}`;
      if (!this.lampSkins.has(key)) {
        const m = objectMaterial();
        m.uniforms.uTint.value.setRGB(...LAMP_LIGHT[sector], THREE.LinearSRGBColorSpace);
        this.lampSkins.set(key, { sector, power, dead, glow: m.uniforms.uGlow, m });
      }
      return this.lampSkins.get(key).m;
    };
    const [tube, bulb] = [model('lamp.main'), model('lamp.emergency')];
    // The diggings are lit by bulbs on a cable. Each circuit's cables make one mesh.
    const strung = Map.groupBy(scenery.lamps.filter((l) => l.dx || l.dz), (l) => lampSkin(l.sector, Math.min(1, l.power * STRING_GLOW), 0.004));
    const ceiling = ceilingBounds(scenery.mesh);
    for (const [skin, spans] of strung) {
      const mesh = add(stringLights(spans, model('lamp.string'), LAMP_LIGHT[spans[0].sector], ceiling), 0, 0, 0, 0, skin);
      mesh.layers.disable(1);
      this.mineResources.add(mesh.geometry);
    }
    for (const l of scenery.lamps.filter((l) => !l.dx && !l.dz)) {
      const mesh = add(l.sector === 6 ? bulb : tube, l.x, l.y, l.z, Math.sin(l.x * 3.1 + l.z) > 0 ? 0 : Math.PI / 2, lampSkin(l.sector, l.sector === 6 ? 1 : Math.min(1, l.power)));
      mesh.layers.disable(1);
    }

    add(model('lift.cage'), LIFT.x, 0, LIFT.z);
    this.hoistway = Array.from({ length: 9 }, (_, i) => add(model('lift.hoistway'), LIFT.x, HOISTWAY.from + i * HOISTWAY.step, LIFT.z));
    for (const m of this.hoistway) m.layers.disable(1);
    this.gate = add(model('lift.gate'), LIFT.x, 0, LIFT.z + LIFT.half);
    // The level plan puts the Shaft doorway first, before the generated branches.
    const mouth = scenery.doors[0];
    this.shutter = add(model('lift.gate'), mouth.x, 0, mouth.z, mouth.alongX ? Math.PI / 2 : 0);
    this.shutter.scale.x = mouth.half / LIFT.half;
    this.spinners = new Spinners(add);
    this.platform = add(model('lift.platform'), LIFT.x, 9, LIFT.z, 0, objectMaterial({ deck: true }));
    this.#board();
    this.#survey();
    this.#cart(add);

    this.soles = new BootShadows();
    this.mineResources.add(this.soles.mesh.geometry);
    this.scene.add(this.soles.mesh);
    this.jets = new Jets();
    this.scene.add(this.jets.mesh);
    this.mineResources.add(this.jets.mesh.geometry);
    this.particles = new Particles();
    this.particles.resize(this.gl.domElement.height);
    const motes = dust();
    this.scene.add(this.particles.mesh, motes);
    this.mineResources.add(motes.geometry);
    this.mineResources.add(this.particles.mesh.geometry);
    this.cells = new Transfers(Array.from({ length: 10 }, () => add(model('core'), 0, -9, 0)), {
      rest: ({ snap }) => snap.loose, took: 'coreTaken', dropped: 'coreDropped',
      from: (e) => scenery.props.find((p) => p.kind === CRADLE && p.x === e.x && p.z === e.z),
    });
    const rack = this.bays.find(bay => bay.kits);
    this.kits = new Transfers(Array.from({ length: 24 }, () => add(model('repair.kit'), 0, -9, 0)), {
      took: 'kitTaken', dropped: 'kitDropped',
      // One that is being used up stands open by the miner's knee.
      rest: ({ snap, actors }) => [...snap.kits, ...[...actors.values()].filter((a) => a.parts && a.alive && a.job === JOB.repair).map(({ x, z, yaw }) => ({
        x: x - 0.36 * Math.sin(yaw) - 0.4 * Math.cos(yaw), z: z - 0.36 * Math.cos(yaw) + 0.4 * Math.sin(yaw), yaw }))],
      from: (e) => {
        if (!rack || e.x !== rack.station.x || e.z !== rack.station.z) return null;
        const slot = rack.kits[e.b];
        return { ...slot.getWorldPosition(new THREE.Vector3()), yaw: rack.station.yaw };
      },
    });
    this.heaps = new Transfers(Array.from({ length: 16 }, () => add(sling(1), 0, -9, 0)), {
      rest: ({ snap }) => snap.heaps, took: 'oreTaken', dropped: 'oreDropped', from: () => null, shape: (c) => sling(c.lumps),
    });
    this.addTool = () => add(kitGeometry(KIT.wrench), 0, -9, 0);
    this.tools = Array.from({ length: 12 }, this.addTool);
    this.sticks = Array.from({ length: 10 }, () => add(model('flare'), 0, -9, 0, 0, objectMaterial()));

    this.hands = new MinerKit();
    this.scene.add(this.hands);
    // All scenery materials belong to this mine. Most geometry belongs
    // to the shared model library. Actors added later own their materials.
    this.scene.traverse(node => {
      if (node.material) this.mineResources.add(node.material);
    });
    this.scene.updateMatrixWorld();
    this.casting.load(scenery, this.ground, this.stations.filter((s) => s.what !== STATION.receptacle).map((s) => s.mesh));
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
    this.air = new Air(this.game, flat('tGas', new Uint8Array(tx * tz * 2), tx, tz, THREE.RGFormat, THREE.UnsignedByteType));
    const paint = SECTOR_PAINT.map((c) => new THREE.Color(c));
    const tint = new Uint8Array(tx * tz * 4);
    this.scenery.sectors.forEach((s, i) => tint.set((paint[s] ?? paint[0]).toArray().map((v) => v * 255).concat(255), i * 4));
    flat('tSector', tint, tx, tz, THREE.RGBAFormat, THREE.UnsignedByteType);
    flat('tHarm', new Uint8Array(tx * tz), tx, tz, THREE.RedFormat, THREE.UnsignedByteType);
    this.harmFrom = null;
    this.ground = new Grounding(this.scenery, (...line) => this.game.reach(...line));
    flat('tFloorAo', this.ground.data, GROUND.width, GROUND.depth, THREE.RGBAFormat, THREE.UnsignedByteType);
    // The same dots again, never drawn with. Three copies from memory only what is not on the card.
    this.floor = new THREE.DataTexture(this.ground.data, GROUND.width, GROUND.depth);
  }

  #canvas(w, h, { redraw = false } = {}) {
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    // A sign sent once stays blank for the shift if the shared image copy fails.
    // Ask for a memory-backed canvas for those signs.
    const g = c.getContext('2d', redraw ? undefined : { willReadFrequently: true });
    const texture = new THREE.CanvasTexture(c);
    texture.anisotropy = 4;
    return { c, g, texture };
  }
  #panel(texture, w, h, bright = 0.9) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color(bright, bright, bright) }));
    this.mineResources.add(m.geometry);
    this.mineResources.add(texture);
    this.panels.push(m);
    this.scene.add(m);
    return m;
  }

  #signs(d, frame) {
    for (const sign of doorSigns(this.scenery, d)) {
      const { g, texture } = this.#canvas(768, 96);
      texture.colorSpace = THREE.SRGBColorSpace;
      doorBoard(g, sign);
      mount(frame, sign.side > 0 ? 'front' : 'reverse', this.#panel(texture, 1, 1));
    }
  }

  #bothSides(mesh, texture) {
    for (const side of ['front', 'reverse']) mount(mesh, side, this.#panel(texture, 1, 1));
  }

  /** Over the cabinet, how many sprays the line has put in the tank. */
  #cabinetSign(cabinet) {
    this.shelfArt = this.#canvas(512, 200, { redraw: true });
    this.shelfArt.texture.colorSpace = THREE.SRGBColorSpace;
    this.shelfKey = undefined;
    this.#bothSides(cabinet.mesh, this.shelfArt.texture);
  }
  #drawShelf(s) {
    const stop = stoppage(s, this.scenery), key = `${s.stock} ${stop?.what} ${stop?.sector} ${stop?.leaking}`;
    if (key === this.shelfKey) return;
    this.shelfKey = key;
    tankSign(this.shelfArt, s.stock, stop);
  }

  #toolWall(material) {
    const bays = this.stations.filter(({ what }) => peg[what] || what === STATION.bench || what === STATION.kitBench);
    this.bays = bays.map(station => {
      const { mesh, what } = station;
      // Drawn as if 448 across, with twice the dots so that the small signs stay sharp.
      const art = this.#canvas(896, 256, { redraw: true });
      art.g.scale(2, 2);
      art.texture.colorSpace = THREE.SRGBColorSpace;
      mount(mesh, 'board', this.#panel(art.texture, 1, 1));
      if (what === STATION.kitBench) {
        const kits = Array.from({ length: KIT_RACK }, (_, i) => {
          const item = new THREE.Mesh(model('repair.kit'), material);
          mount(mesh, `shelf.${i}`, item);
          item.layers.enable(1);
          return item;
        });
        return { art, kits, station };
      }
      const kit = peg[what];
      const tool = new THREE.Mesh(model(`kit.${kit ?? 1}`), material);
      tool.layers.enable(1);
      mount(mesh, 'tool', tool);
      return { art, kit, tool };
    });
  }

  /**
   * The plate at a machine, valve or cell cradle shows a fault and what to bring.
   * Machines and valves also show what they supply. Either side can read what the plan already says.
   */
  #servicePlates() {
    this.plateArt = new Map();
    this.plates = this.stations.filter(({ what }) => what === STATION.machine || what === STATION.valve || what === STATION.receptacle).map(({ mesh, what, sector }) => {
      const machine = what === STATION.machine, size = machine ? 0.38 : 0.3;
      const number = what === STATION.valve ? valveNumber(this.scenery, sector) : 0;
      const width = number ? size * 1.5 : size;
      const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, size + 0.03, 0.03), new THREE.MeshBasicMaterial({ color: '#050607' }));
      const face = this.#panel(this.#plate(''), width, size);
      if (what === STATION.receptacle) {
        back.position.set(0, 1.62, 0);
        mesh.add(back);
      } else mount(mesh, 'service', back);
      face.position.z = 0.017;
      this.mineResources.add(back.geometry);
      // Echo sight hides the cradle's hanger. The fault alone controls its backing.
      this.panels.push(what === STATION.receptacle ? mesh : back);
      back.add(face);
      return { face, back, number, at: { what, sector } };
    });
  }
  /** One picture for each thing a plate can say, shared by all that say it. */
  #plate(key, number = 0) {
    const id = number ? key + ' ' + number : key;
    if (this.plateArt.has(id)) return this.plateArt.get(id);
    const { g, texture } = this.#canvas(number ? 384 : 256, 256);
    texture.colorSpace = THREE.SRGBColorSpace;
    servicePlate(g, key, number);
    this.mineResources.add(texture);
    this.plateArt.set(id, texture);
    return texture;
  }
  #hanger({ x, z, yaw }) {
    const at = new THREE.Group();
    at.position.set(x, 0, z);
    at.rotation.y = yaw;
    this.scene.add(at);
    return at;
  }
  #drawPlates(s) {
    const stop = stoppage(s, this.scenery);
    for (const plate of this.plates) {
      const wrong = fault(plate.at, s), { sector, what } = plate.at;
      // A cradle says nothing until it breaks. It shows what it holds by itself.
      if (what === STATION.receptacle) {
        plate.back.visible = !!wrong;
        if (!wrong) continue;
        plate.back.rotation.y = Math.atan2(this.camera.position.x - plate.back.parent.position.x, this.camera.position.z - plate.back.parent.position.z) - plate.back.parent.rotation.y;
      }
      const key = wrong ? `broken ${wrong.needs.join(' ')}` : what === STATION.valve ? reaches(s, this.scenery, sector) ? 'spray' : `dry ${stop.what === STATION.machine ? 'pump' : 'valve'}` : `${MACHINES[sector].sign} ${MACHINES[sector].icon}`;
      if (key !== plate.key) { plate.key = key; plate.face.material.map = this.#plate(key, plate.number); }
      // It beats slowly while there is something to do, and is only just lit while there is not.
      plate.face.material.color.setScalar(wrong ? 0.72 + 0.28 * Math.sin(s.time * 3.2) : what === STATION.valve ? 0.7 : 0.32);
    }
  }

  /** Tools on the floor, each flat on its back. */
  #leftTools({ tools }) {
    // A full crew can put more down than anybody expects.
    while (this.tools.length < tools.length) this.tools.push(this.addTool());
    this.tools.forEach((mesh, i) => {
      const t = tools[i];
      mesh.visible = !!t;
      if (!t) return;
      mesh.geometry = toolGeometry({ kit: t.kit, broken: t.wear >= 1 });
      mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
      mesh.rotation.set(-Math.PI / 2, 0, 2.4 * t.x + t.z);
      mesh.position.set(t.x, 0.015 - mesh.geometry.boundingBox.min.z, t.z);
    });
  }

  #drawBays({ shop, actors }) {
    // Whatever is being mended lies in the vise, for as long as somebody is at it.
    const vise = actors.find((a) => a.alive && a.job === JOB.rebuild && a.kit !== KIT.harness)?.kit ?? 0;
    for (const bay of this.bays) {
      const { kit, kits, tool, art: { g, texture } } = bay;
      const n = kits ? shop.kits : kit ? shop.rack[kit - 1] : +!!vise;
      const broken = kits ? shop.press.broken : !kit && shop.vise.broken;
      const wear = kit ? shop.wear[kit - 1] : 0;
      const key = [n, broken, kit || kits ? 0 : vise, shop.hidden[kit], wear].join();
      if (key === bay.key) continue;
      bay.key = key;
      if (tool) tool.visible = n > 0;
      kits?.forEach((item, i) => { item.visible = i < n; });
      if (tool && !kit && vise) tool.geometry = model(`kit.${vise}`);
      bayBoard(g, { kit, press: !!kits, count: n, wear, broken }, shop);
      texture.needsUpdate = true;
    }
  }

  /** What to look for: the call box by the gate, and the two banks of sockets behind the cage. */
  #liftSigns() {
    const sign = (plate) => {
      const { g, texture } = this.#canvas(plate.width, 120);
      texture.colorSpace = THREE.SRGBColorSpace;
      label(g, plate);
      return texture;
    };
    const call = this.stations.find((s) => s.what === STATION.lift), art = sign(gatePlates.call);
    this.#bothSides(call.mesh, art);
    const power = sign(gatePlates.bank);
    // The row grows outwards with the crew. Keep the sign over the inner pair, clear of the pipe.
    for (const { row, z } of banks(this.scenery)) {
      const [inner, next = inner] = row;
      this.#panel(power, 1.3, 0.3).position.set((inner.x + next.x) / 2, 2.45, z - 0.3);
    }
  }

  /** The board over the lift gate: what the company still wants before it will bring you up. */
  #board() {
    this.boardArt = this.#canvas(768, 256, { redraw: true });
    this.boardArt.texture.colorSpace = THREE.SRGBColorSpace;
    this.boardKey = '';
    const m = this.#panel(this.boardArt.texture, 3.3, 1.1, 0.8);
    m.position.set(LIFT.x, 3.62, LIFT.z + LIFT.half + 0.16);
  }
  #drawBoard(s) {
    const charge = Math.ceil(s.grid * 100);
    const key = [s.cores, s.ore, s.canCall, s.lift, Math.ceil(s.liftT || s.lastCall || 0), charge].join();
    if (key === this.boardKey) return;
    this.boardKey = key;
    liftBoard(this.boardArt, s, charge);
  }

  /** Tip the top out over the bend in the conduit beside the trunk door. */
  #survey() {
    const art = this.#canvas(1024, 512);
    art.g.scale(art.c.width / 1536, art.c.height / 768);
    art.texture.colorSpace = THREE.SRGBColorSpace;
    const w = 6.8, h = w / 2, tilt = 0.32;
    const plate = this.#panel(art.texture, w, h, 0.86);
    plate.position.set(LIFT.x - 6, 3.75, this.scenery.mouths[0].z - 0.52);
    plate.rotation.set(-tilt, Math.PI, 0);
    // A deeper case along the top holds the face at reading angle.
    const body = new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.1).translate(0, 0, -0.06);
    const vertices = body.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getZ(i) < -0.05) vertices.setZ(i, -(0.94 + Math.sin(tilt) * vertices.getY(i)) / Math.cos(tilt));
    }
    this.mineResources.add(body);
    plate.add(new THREE.Mesh(body, new THREE.MeshBasicMaterial({ color: '#14232a' })));
    this.survey = { ...art, plate, last: '' };
  }

  #drawSurvey(s) {
    const art = this.survey;
    if (this.camera.position.z >= this.scenery.mouths[0].z || !this.sight.intersectsObject(art.plate)) return;
    const key = shaftReadings(this.scenery, s);
    if (key === art.last) return;
    art.last = key;
    shaftPlan(art.g, this.scenery, s);
    art.texture.needsUpdate = true;
  }

  /** The cart's rails, through the gate and onto the car, and the load that comes up the tub. */
  #cart(add) {
    this.cart = this.stations.find((s) => s.what === STATION.cart);
    const { x, z } = this.cart, gate = LIFT.z + LIFT.half;
    this.heap = add(model('ore.load'), 0, 0, 0);
    this.cart.mesh.add(this.heap);
    add(model('cart.track'), x, 0, gate + 1.1);
    add(model('cart.stop'), x, 0, z + 1.08);
    for (const at of [-1.1, -3.3]) this.platform.add(add(model('cart.track'), x - LIFT.x, 0.004, LIFT.half + at));
  }

  // ---- Events ----

  ping(x, z, { range, speed = 10, strength = 1, color, tail = 1.1, privateTo, sonar }, age = 0) {
    this.pings.push({ x, z, t: age, range, speed, strength, color, tail, privateTo, sonar });
    if (this.pings.length > MAX_PINGS) {
      const expendable = this.pings.findIndex((p) => p.sonar == null);
      this.pings.splice(Math.max(0, expendable), 1);
    }
  }

  // A camera cut brings back sound rings at their recorded age. Kicks and
  // particle bursts belong only to an event the player sees happen.
  #sound(e, self, age) {
    const ring = settings => this.ping(e.x, e.z, settings, age);
    switch (e.what) {
      case 'planted': case 'bloom': case 'sporeHit':
        ring({ range: 5, speed: 6, color: [0.44, 0.96, 0.76], strength: 0.65 });
        break;
      case 'rupture': case 'sealed':
        ring({ range: 10, speed: 10, color: [0.3, 1.0, 0.6], strength: 0.83 });
        break;
      case 'made': case 'sabotage':
        ring({ range: 9, speed: 10, color: [0.97, 0.53, 0.14], strength: 0.7 });
        break;
      case 'footstep': ring({ range: 4 + 6 * e.b, color: [0.22, 0.75, 1.0], strength: 0.5 + 0.6 * e.b }); break;
      case 'falseStep': {
        // The second foot rings longer and carries the green of the repellent.
        const color = e.b ? [0.12, 1.0, 0.55] : [0.22, 0.75, 1.0];
        ring({ range: 5, color, strength: 0.86, tail: e.b ? 0.54 : 1.1, privateTo: self });
        break;
      }
      case 'motor': ring({ range: 6 + 5 * e.b, speed: 9, color: [0.55, 0.62, 0.9], strength: 0.4 + 0.5 * e.b, tail: 0.8 }); break;
      case 'landed': case 'gate': ring({ range: 15, speed: 13, color: [1.0, 0.72, 0.36], strength: 1.1, tail: 0.6 }); break;
      case 'heartbeat': ring({ range: 4.5, speed: 6, color: [1.0, 0.10, 0.16], strength: 0.9 }); break;
      case 'rummage': ring({ range: 7, color: [1.0, 0.66, 0.22], strength: 0.8 }); break;
      case 'draw': ring({ range: 3.6, color: [0.36, 1.0, 0.69], strength: 0.55 }); break;
      case 'pick': ring({ range: 11, color: [1.0, 0.66, 0.22], strength: 1.1 }); break;
      case 'skitter': if (e.a !== self) ring({ range: 3, color: [0.5, 0.2, 0.7], strength: 0.4 }); break;
      // However far it goes, it gets there in the same time and lingers for as long.
      case 'sonar': ring({ range: e.b, speed: e.b * 1.18, color: [0.62, 0.36, 1.0], strength: 1.5, tail: 3.1 / e.b, sonar: e.a }); break;
      case 'spray': ring({ range: 7, color: [0.3, 1.0, 0.6], strength: 1 }); break;
      case 'shoved': ring({ range: 5, color: [0.65, 0.5, 0.32], strength: 0.65 }); break;
      case 'wallHit': ring({ range: 9, speed: 12, color: [0.85, 0.65, 0.4], strength: 1, tail: 0.45 }); break;
      case 'dazzled': ring({ range: 4, color: [1, 0.6, 0.2], strength: 0.6 }); break;
      case 'snare': case 'grapple': ring({ range: 9, color: [1, 0.2, 0.3], strength: 1.3 }); break;
    }
  }

  react(e, view) {
    const P = this.particles, self = view.snap.slot;
    this.#sound(e, self);
    switch (e.what) {
      case 'wallHit': {
        const miner = view.actors.get(e.a);
        if (miner?.alive && !miner.escaped) P.burst(9, { x: miner.x, z: miner.z, y: (miner.y ?? 0) + 0.6,
          spread: 0.55, vy: 0.15, gravity: 3, life: 0.28, size: 0.045, color: [0.22, 0.19, 0.15] });
        break;
      }
      case 'planted': case 'bloom': case 'sporeHit':
        P.burst(e.what === 'planted' ? 14 : 30, { x: e.x, z: e.z, y: e.what === 'bloom' ? e.b * 0.21 : 0.32, spread: 0.83, vy: 1.4,
          gravity: 3.2, life: 0.83, jitter: 0.13, size: 0.053, color: [1.1, 0.56, 0.04] });
        break;
      case 'pick': if (e.a === self) this.cam.kick = 0.5; break;
      case 'spray': if (e.a === self) this.cam.kick = 1; break;
      case 'misted': P.burst(60, { x: e.x, y: 0.7, z: e.z, spread: 2.2, vy: 0.8, color: [0.12, 0.5, 0.26], size: 0.11, life: 1.2, drag: 2, grow: 2, jitter: 0.4 }); break;
      case 'seared': P.burst(26, { x: e.x, y: 0.7, z: e.z, spread: 1.7, vy: 1.1, color: [3.2, 0.8, 0.2], size: 0.026, life: 0.7, gravity: 4 }); break;
      case 'eaten': P.burst(22, { x: e.x, y: 0.9, z: e.z, spread: 1.3, vy: 0.8, color: [1.3, 0.54, 0.21], size: 0.025, life: 0.65, gravity: 5, jitter: 0.19 }); break;
      case 'coreFed': P.burst(50, { x: e.x, y: 1.1, z: e.z, spread: 1.6, vy: 1.2, color: [0.4, 1.3, 2.4], size: 0.03, life: 0.9, gravity: 2 }); break;
      case 'loot': if (e.a > 0) P.burst(16, { x: e.x, y: 0.9, z: e.z, spread: 0.6, vy: 0.9, color: [0.9, 0.8, 0.5], size: 0.02, life: 0.7 }); break;
      case 'twitch': this.shakes.set(e.a, 1); break;
      case 'morph': P.burst(14, { x: e.x, y: 0.85, z: e.z, spread: 1.4, vy: 0.25, color: [0.09, 0.68, 0.72], size: 0.025, life: 0.38, jitter: 0.52, gravity: 7 }); break;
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
    this.casting.warm();
    gl.setRenderTarget(this.post.scene);
    gl.compile(this.scene, this.camera);
    gl.compile(this.spares, this.camera);
    for (const pass of this.post.passes) gl.compile(pass.scene, pass.camera);
    // The first find draws the object offscreen, then its card over the finished frame.
    gl.setRenderTarget(this.find.target);
    gl.compile(this.find.scene, this.find.camera);
    gl.setRenderTarget(null);
    gl.compile(this.find.flat, this.find.camera);
    gl.compile(this.sonarPrints.spare, this.camera);
  }

  /** Move a recorded view to another instant without carrying a jet,
   * an open lid or the previous camera through the cut. */
  #seek(view, history) {
    this.find.clear();
    this.sonarPrints.clear();
    this.time = view.snap.time;
    this.#cage(view.snap, view.stage, 1);
    this.lastSlot = null;
    this.opened = null;
    this.shells = new Map();
    this.previousDisguises = [];
    this.cam.kick = this.cam.bob = 0;
    this.shakes.clear();
    this.crew.spots.clear();
    this.cells.ground.length = this.kits.ground.length = this.heaps.ground.length = 0;
    for (const body of this.bodies.values()) {
      if (body instanceof MimicBody) body.show(false);
      else body.resetMotion();
    }
    this.jets.live.clear();
    this.particles.live.length = 0;
    this.pings.length = 0;
    for (const { event, age } of history) this.#sound(event, view.snap.slot, age);
  }

  draw(dt, view, look, history = null) {
    if (history) this.#seek(view, history);
    const { snap, actors } = view, me = actors.get(snap.slot), hive = me?.mimic ?? false;
    this.time += dt;
    shared.uTime.value = this.time;
    for (const e of view.events) this.react(e, view);
    for (const loads of [this.cells, this.kits, this.heaps]) loads.update(dt, view, this.bodies, this.hands.visible ? this.hands.cell : null);
    this.#leftTools(snap);
    this.#lamps(dt, snap);
    this.#aim(dt, view, me, look);
    this.#dressProps(dt, view, me);
    this.purchase.update(dt, view);
    this.#people(dt, view, me, look);
    this.#falseCrew(dt, view);
    this.spores.update(dt, snap, this.particles, hive, !!history);
    const target = hive && !look.free && !view.stage && snap.me.site;
    shared.uPlant.value.set(target ? target.x : -1, target ? target.z : -1);
    this.#fixtures(dt, snap, view.stage);
    this.spinners.update(dt, snap.lift !== LIFT_STATE.waiting, hive && !view.stage);
    this.#lights(view, me, hive, look);
    this.#echo(dt, me, snap, hive, view.stage);
    this.#night(dt, me, snap, hive, view.stage, look, !!history);
    this.air.update(snap, !shared.uMood.value);
    this.#harm(dt, view.harm);
    this.gl.info.reset();
    this.#cast(view);
    this.jets.update(dt, view, this.bodies, this.hands.visible ? this.hands.spray : null);
    this.particles.update(dt);

    const c = this.cam;
    c.mourned = me && !me.alive ? (c.mourned ?? 0) + dt : 0;
    const fear = hive ? 0 : clamp((snap.me.fear - 25) / 75, 0, 1), lens = this.post.lens.material.uniforms;
    lens.uFear.value += (fear - lens.uFear.value) * ease(3, dt);
    const hurt = me?.alive && snap.me.held ? 0.35 + 0.65 * snap.me.squeeze * (snap.me.held === HELD.grappled ? 1 : 0.5) : 0;
    lens.uHurt.value += (hurt - lens.uHurt.value) * ease(7, dt);
    // A free camera belongs to nobody, unless the test bed has it look with the hunter's sight.
    const outside = look.free && !look.free.sight;
    const self = hive && me?.alive && !outside;
    lens.uSpray.value += ((self ? snap.me.daze : 0) - lens.uSpray.value) * ease(snap.me.daze > lens.uSpray.value ? 12 : 2.5, dt);
    lens.uDazzle.value += ((self ? me.exposure * (1 - me.set) : 0) - lens.uDazzle.value) * ease(10, dt);
    const ringing = snap.me.set * Math.min(snap.me.ringing, 1) * 0.5;
    // Without motion the double image stays, and holds still.
    const still = this.calm;
    lens.uDaze.value = hive && !outside ? Math.max(lens.uSpray.value, still ? 0 : ringing) : 0;
    lens.uSwim.value = still ? 0 : this.time;
    lens.uGray.value += ((me && !me.alive && !view.stage ? (snap.me.fate && c.mourned > 5 ? 0.12 : 0.75) : 0) - lens.uGray.value) * ease(2, dt);
    lens.uExposure.value = look.free?.exposure ?? (hive ? 1.55 : 1.3);
    lens.uHazeWeight.value = look.free?.haze ?? 1;

    const gl = this.gl;
    if (shared.uHeadOn.value > 0) {
      this.scene.overrideMaterial = this.depthOnly;
      gl.setRenderTarget(this.shadow);
      gl.clear();
      gl.render(this.scene, this.lampCamera);
      this.scene.overrideMaterial = null;
      gl.autoClear = false;
      this.casting.draw(this.casting.gather(shared.uHead.value, shared.uHeadDir.value, 16, snap.disguised), this.lampCamera, this.depthOnly);
      gl.autoClear = true;
    }
    gl.setRenderTarget(this.post.scene);
    gl.setClearColor(0x000000, 1);
    gl.clear();
    gl.render(this.scene, this.camera);
    const marks = hive || view.stage ? null : this.outlines.collect(view, this.bodies, this.shapes, this.post.scene.depthTexture, this.caught);
    this.#pullInk(hive);
    this.post.render(this.camera, snap.mists, marks);
    this.sonarPrints.draw(gl, this.camera, view, look, this.size.h, this.bodies, this.scenery);
    this.find.draw(gl, dt, this.calm);
    // Keep shared shader programs alive until the next mine has drawn once.
    if (this.retiringMaterials.length) this.#releaseMaterials();
  }

  /** Amber round somebody you have hold of until you are pulling the right way, then green, and brighter the longer you stay. */
  #pullInk(hive) {
    const { on, stay, beat } = this.purchase, ink = this.post.lens.material.uniforms.uPull.value;
    if (this.caught === null || hive) return void ink.set(0, 0, 0, 0);
    const k = on * 0.35 * beat, mix = (a, b) => lerp(lerp(a, b, on), 1, k);
    ink.set(mix(1, 0.3), mix(0.58, 1), mix(0.09, 0.6), lerp(0.55, 0.75 + 0.5 * stay + 0.6 * beat, on));
  }

  #lamps(dt, snap) {
    for (let s = 0; s < 8; s++) {
      const p = snap.power[s];
      // A lamp stutters on its way down. How a shaken grid dips is the rules' business, and is in its power already.
      const n = Math.sin(this.time * 31 + s * 7) + Math.sin(this.time * 47.3 + s * 3) + Math.sin(this.time * 5.1 + s * 11);
      const dying = p > 0.02 && p < snap.ambient - 0.06;
      const want = s < 6 && dying && n > -0.4 ? 0.25 : 1;
      this.flicker[s] += (want - this.flicker[s]) * ease(38, dt);
      // Whoever asked for less motion gets the same gloom without the dips.
      this.steady[s] += (p - this.steady[s]) * (this.calm ? ease(0.8, dt) : 1);
      shared.uPower.value[s] = this.steady[s] * this.flicker[s];
    }
    for (const { sector, power, dead, glow } of this.lampSkins.values()) glow.value = dead + shared.uPower.value[sector] * power;
  }

  bitePitch(hunter, miner, held) {
    const body = this.bodies.get(String(hunter.slot));
    return bitePitch(hunter, miner, held, body?.arch);
  }

  #aim(dt, view, me, look) {
    const { snap } = view, c = this.cam, cam = this.camera;
    if (!me) return;
    const firstView = this.lastSlot === null;
    if (this.lastSlot !== snap.slot) {
      this.lastSlot = snap.slot;
      this.hands.pose = null;
      shared.uEcho.value = shared.uNight.value = 0;
      shared.uMood.value = 1;
      c.x = me.x; c.z = me.z; c.dead = 0;
      this.chase.reset(me.mimic ? formOf(me).h : 0);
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
      const body = this.bodies.get(`${me.slot}`);
      const shape = body?.root.visible ? body.molt.form : formOf(me);
      c.cutaway = this.chase.follow(cam, dt, this.time, snap, me, view.actors.get(me.partner), shape.h,
        yaw, pitch, this.calm, snap.me.contest);
      const rush = this.calm ? 0 : shared.uNight.value * clamp(speed / 4, 0, 1);
      fov = this.fov + 6 + 7 * rush * (1 - me.set);
    } else {
      c.crouch += ((me.crouch ? 1 : 0) - c.crouch) * ease(11, dt);
      const stride = clamp(speed / 4.7, 0, 1);
      c.bob += speed * dt * 1.9;
      const captor = view.actors.get(snap.me.heldBy);
      const down = snap.me.held === HELD.grappled ? 0.55 * kneel(captor, me) : 0;
      c.sink = (c.sink ?? 0) + (down - (c.sink ?? 0)) * ease(7, dt);
      let shake = this.fearShake * Math.max(0, snap.me.fear - 50) / 50;
      if (snap.me.held) {
        // Human input already includes the pull. Spectated bots steer independently.
        if (captor && !me.human) {
          yaw += wrap(Math.atan2(me.x - captor.x, me.z - captor.z) - yaw) * 0.85;
          pitch = this.bitePitch(captor, me, snap.me.held);
        }
        shake = 0.018 + 0.03 * snap.me.squeeze;
      }
      if (this.calm) shake = 0;
      const wob = (f) => Math.sin(this.time * f) + Math.sin(this.time * f * 1.7 + 2);
      const eye = lerp(1.62, 1.05, c.crouch * (1 - c.sink / 0.55)) - c.sink + Math.sin(c.bob * 2) * 0.028 * stride;
      const side = Math.cos(c.bob) * 0.022 * stride;
      cam.position.set(me.x + Math.cos(yaw) * side, eye + (me.y ?? 0), me.z - Math.sin(yaw) * side);
      // The last solved brace moves the glass with the shoulders.
      const body = this.bodies.get(`${me.slot}`), sway = body?.sway;
      if (sway) cam.position.add(sway);
      // In a pull, going with them is steady work. Going against them, the hunter drags you over.
      const still = this.calm, struggle = snap.me.contest, strain = struggle && !snap.me.held ? urge(struggle, false) : null;
      const over = still ? 0 : strain ? -0.075 * strain.way * strain.much : snap.me.held ? -0.3 * (body?.hauled.x ?? 0) : 0;
      c.over = (c.over ?? 0) + (over - (c.over ?? 0)) * ease(6, dt);
      c.gain = (c.gain ?? 0) + ((strain?.well ? 1 : 0) - (c.gain ?? 0)) * ease(5, dt);
      if (strain && !still) {
        shake += 0.005 * strain.much;
        const back = 0.028 * c.gain * Math.sin(this.time * 4.6) + 0.05 * this.purchase.beat;
        cam.position.x += Math.sin(yaw) * back;
        cam.position.z += Math.cos(yaw) * back;
      }
      const lean = clamp(-(me.vx * Math.cos(yaw) - me.vz * Math.sin(yaw)) * 0.006, -0.03, 0.03);
      c.roll += (lean - c.roll) * ease(8, dt);
      cam.rotation.set(pitch + c.kick * 0.025 + wob(23) * shake, yaw + wob(19) * shake, c.roll + c.over + wob(17) * shake * 0.7);
      fov = this.fov + (me.sprint ? 7 : 0) * stride - (still ? 0 : 5 * c.gain + (strain ? 2.5 * this.purchase.beat : 0));
    }
    // A new mine is a cut. Ease lens changes only after its first view.
    cam.fov = firstView ? fov : lerp(cam.fov, fov, ease(8, dt));
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    shared.uEye.value.copy(cam.position);

    // The headlamp trails the head a little, which gives it weight.
    const on = look.free ? !!look.free.lamp : !me.mimic && me.alive && me.lamp && (snap.outcome === 0 || !!view.stage);
    shared.uHeadOn.value = on ? 1 - 0.25 * Math.max(0, Math.sin(this.time * 13) * Math.sin(this.time * 2.9) - 0.75) * 4 : 0;
    if (on) {
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      // A jump of view is a cut. Easing from straight behind would never leave it.
      if (firstView || this.headDir.dot(dir) < 0) this.headDir.copy(dir);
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

  #dressProps(dt, view, me) {
    const { snap } = view;
    for (const [h, v] of this.shakes) { const n = v - dt * 2.6; if (n <= 0) this.shakes.delete(h); else this.shakes.set(h, n); }
    const mark = snap.me.focus === FOCUS.prop && snap.me.offer ? snap.me.focusId : -1;
    const shiver = (h) => { const v = this.shakes.get(h) ?? 0; return v > 0 ? Math.sin(v * Math.PI) : 0; };
    // What was open when you arrived is open. What someone opens, you see open.
    this.opened ??= Float32Array.from(snap.used);
    // A lid that somebody inside works swings like any other. One that has only just sat down is as it was.
    const shells = new Map(snap.disguised.map((p) => {
      const was = this.shells.get(p.handle), to = p.used ? 1 : 0;
      // Round each step like the Float32Array of ordinary lids, including for contact with a suit.
      return [p.handle, was == null ? to : Math.fround(clamp(was + Math.sign(to - was) * dt * 3.5, 0, 1))];
    }));
    this.shells = shells;
    snap.used.forEach((used, h) => {
      const at = this.where.get(h);
      // The carrier takes over the contents of a socket on this frame.
      this.opened[h] = this.scenery.props[h].kind === CRADLE ? Number(used)
        : clamp(this.opened[h] + (used ? dt * 3.5 : -dt * 3.5), 0, 1);
      const lid = this.opened[h];
      at.mesh.userData.state.setXYZW(at.i, this.scenery.props[h].tint, lid * lid * (3 - 2 * lid), h === mark ? 1 : 0, shiver(h));
    });
    const extra = this.props.map(() => 0);
    for (const p of snap.disguised) {
      const mesh = this.props[p.kind], i = mesh.userData.real + extra[p.kind];
      // Past the end the browser would refuse to draw any of them.
      if (i >= mesh.instanceMatrix.count) continue;
      extra[p.kind]++;
      this.#place(mesh, i, p);
      // Only the owner can fade through their own disguise. Other instances keep their focus highlight.
      const local = me?.mimic && p.handle === DISGUISED + snap.slot;
      const highlight = local ? -this.cam.cutaway : p.handle === mark ? 1 : 0;
      const lid = shells.get(p.handle);
      mesh.userData.state.setXYZW(i, p.tint, lid * lid * (3 - 2 * lid), highlight, shiver(p.handle));
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.props.forEach((mesh, k) => { mesh.count = mesh.userData.real + extra[k]; mesh.userData.state.needsUpdate = true; });

    this.#shadows(snap.disguised, this.scenery.outline ? me ?? this.camera.position : null);
  }

  /** In your own pull, every heave that works brings them towards you and tears at the arms round them. */
  #heave({ snap, actors }, me, bouts) {
    this.caught = null;
    if (!me || snap.me.job !== JOB.pull) return bouts;
    const [slot, b] = [...bouts].find(([, b]) => b.mine) ?? [], v = actors.get(slot), hunter = [...actors.values()].find((a) => a.mimic && a.partner === slot);
    if (!v || !hunter) return bouts;
    this.caught = slot;
    const [dx, dz] = [me.x - v.x, me.z - v.z], far = Math.hypot(dx, dz) || 1, { beat, tore } = this.purchase;
    if (!this.calm) { b.x += dx / far * 0.17 * beat; b.z += dz / far * 0.17 * beat; }
    if (tore) this.particles.burst(Math.round(8 + 14 * tore), { x: lerp(v.x, hunter.x, 0.4), y: 0.95, z: lerp(v.z, hunter.z, 0.4), vx: dx / far * 1.1, vz: dz / far * 1.1, vy: 1.5,
      spread: 1.5, jitter: 0.22, color: [3.6, 1.25, 0.4], size: 0.02, life: 0.6, gravity: 5 });
    return bouts;
  }

  #people(dt, view, me, look) {
    const { snap, actors } = view, gone = new Set(this.bodies.keys());
    this.crew.place(dt, view, this.scenery, this.opened, this.shells);
    this.wheels.clear();
    const bouts = this.#heave(view, me, bout(view)), dragged = (slot) => this.bodies.get(String(slot))?.haul;
    this.sight.setFromProjectionMatrix(this.toLens.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const firstPerson = me?.alive && !me.mimic && !me.escaped && !snap.outcome && !look.free;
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
      const contact = view.events.findLast(e => a.mimic
        ? (e.what === 'dazzled' || e.what === 'shoved') && e.b === a.slot
        : (e.what === 'shoved' || e.what === 'wallHit') && e.a === a.slot);
      const position = a.mimic || contact || body.skid > 0 ? a : this.crew.position(a.slot);
      // In a crowded rescue you can step inside another suit or a hunter holding a friend.
      // Keep your own attacker's siphon solid. Set disguises never enter this pass.
      let crowd = 0;
      if (firstPerson && a.slot !== snap.slot && a.slot !== snap.me.heldBy) {
        const gap = Math.min(Math.hypot(me.x - position.x, me.z - position.z), Math.hypot(me.x - a.x, me.z - a.z));
        crowd = crowdCutaway(gap);
      }
      if (a.mimic) {
        body.show(true);
        const near = [...actors.values()].filter((o) => !o.mimic && o.alive).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
        const sprayer = actors.get(view.events.findLast(e => e.what === 'repelled' && e.a === a.slot)?.b);
        const holds = a.grip === GRIP.snare || a.grip === GRIP.grapple;
        body.update(dt, this.time, a, {
          prey: holds ? partner : null, watch: holds ? partner : near, sprayer, contact,
          cutaway: a.slot === snap.slot ? this.cam.cutaway : crowd,
          // A private match never says which prop somebody was. It was the one standing here.
          wasSet: this.previousDisguises.some(p => p.handle === DISGUISED + a.slot || this.scenery.outline && p.kind === a.kind && Math.hypot(p.x - a.x, p.z - a.z) < 0.3),
          scenery: this.scenery, snap, opened: this.opened, shells: this.shells,
        });
        const y = body.molt.form.seam + 0.32, bare = 1 - a.set;
        if (a.repelled && Math.random() < dt * (a.reeling ? 34 : 9)) this.particles.burst(2, { x: a.x, y, z: a.z, spread: 1.5, color: [0.16, 1.6, 0.89], size: 0.045, life: 0.55, gravity: 6 });
        // Skin steams in proportion to the light on it, and spits sparks only near the worst.
        if (Math.random() < dt * 26 * a.exposure * bare) this.particles.burst(1, { x: a.x, y, z: a.z, spread: 0.45, vy: 1.1, color: [0.11, 0.095, 0.08], size: 0.13, life: 1.1, grow: 2.2, drag: 1.2, jitter: 0.35 });
        if (Math.random() < dt * 22 * Math.max(0, a.exposure - 0.35) * bare) this.particles.burst(1, { x: a.x, y, z: a.z, spread: 1, vy: 0.9, color: [2.4, 0.6, 0.12], size: 0.028, life: 0.75, jitter: 0.3 });
      } else {
        const pinned = a.held === HELD.grappled;
        const sleeves = (pinned || a.job === JOB.pull) && firstPerson && a.slot === snap.slot;
        const threat = pinned && [...actors.values()].find(o => o.mimic && o.partner === a.slot);
        body.root.visible = sleeves || !!look.free || a.slot !== snap.slot;
        const take = this.cells.taken.get(a.slot) ?? this.kits.taken.get(a.slot) ?? this.heaps.taken.get(a.slot);
        const hit = view.events.find(e => e.what === 'pick' && e.a === a.slot);
        body.update(dt, this.time, a, {
          cutaway: crowd, threat, sleeves, drag: bouts.get(a.slot), dragged, position, scenery: this.scenery, snap, take, hit, contact, wheels: this.wheels,
          pullEye: firstPerson && me.job === JOB.pull && a.slot !== snap.slot ? this.camera.position : null,
          // Rubber takes time to bend. A suit out of the picture can keep its old folds.
          seen: this.sight.intersectsSphere(this.around.set(this.around.center.set(position.x, (a.y ?? 0) + 0.9, position.z), 1.5)),
        });
        if (body.skid > 0 && Math.hypot(a.vx, a.vz) > 0.2 && Math.random() < dt * 60) {
          this.particles.burst(2, { x: a.x, z: a.z, y: (a.y ?? 0) + 0.06, vx: -a.vx * 0.12, vz: -a.vz * 0.12,
            spread: 0.35, vy: 0.18, gravity: 1.8, life: 0.22, jitter: 0.15, size: 0.04, color: [0.2, 0.17, 0.13] });
        }
        if (hit && body.pick.visible) {
          const { x, y, z } = body.pick.localToWorld(body.pick.geometry.userData.tip.clone());
          const seam = this.veins[body.work.marks?.vein];
          if (seam) seam.impact = 1;
          this.particles.burst(15, { x, y, z, spread: 2.6, vy: 1.1, color: [3, 1.7, 0.4], size: 0.018, life: 0.42, gravity: 7 });
          this.particles.burst(6, { x, y, z, spread: 1.8, vy: 0.6, color: [0.49, 0.28, 0.12], size: 0.039, life: 0.54, gravity: 10 });
        }
      }
    }
    if (firstPerson && !view.stage) {
      const suit = this.bodies.get(String(me.slot));
      this.hands.update(dt, this.time, this.camera, this.cam.kick, this.calm, me, snap.me, suit);
    }
    // A suit can come after its attacker in the snapshot. Solve the grip
    // only when both poses, including a first-person suit, are current.
    for (const a of actors.values()) {
      if (!a.mimic || a.set >= 1 || !a.alive || a.escaped) continue;
      const body = this.bodies.get(`${a.slot}`), target = actors.get(a.partner);
      const holding = a.grip === GRIP.snare || a.grip === GRIP.grapple;
      const suit = holding && target?.alive && !target.escaped ? this.bodies.get(`${target.slot}`) : null;
      body.grasp.update(dt, a, body.fold, suit, suit ? bouts.get(target.slot)?.hold : 1);
      const splash = body.colony.splash();
      if (splash) {
        const { x, y, z } = splash;
        this.particles.burst(38, { x, y, z, spread: 3.1, vy: 1.5, color: [0.26, 1.46, 0.62], size: 0.029, life: 0.54, gravity: 7, drag: 2 });
      }
    }
    this.previousDisguises = snap.disguised;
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

  #cage(s, stage, mix, dt = Infinity) {
    this.shutter.visible = s.landingIn > 0;
    if (this.shutter.visible) this.shutter.position.y = 2.75 * (1 - clamp(s.landingIn / 0.4, 0, 1));
    const open = s.lift === LIFT_STATE.open;
    const y = s.lift === LIFT_STATE.waiting ? 9
      : s.lift === LIFT_STATE.called ? clamp((s.liftT - 0.6) * 0.95, 0, 9)
      : s.lift === LIFT_STATE.gone ? 12 : 0;
    this.platform.position.y += (y - this.platform.position.y) * mix;
    this.gate.position.y += ((open ? 2.75 : 0) - this.gate.position.y) * mix;
    if (stage) {
      this.platform.position.y = stage.lift;
      this.gate.position.y = 2.75 * stage.gate;
    }
    // The cart rolls aboard behind the gate, and goes wherever the car does after that.
    const aboard = s.lift >= LIFT_STATE.open;
    const rolled = this.cart.mesh.position.z - this.cart.z, left = (aboard ? CART_ROLL : 0) - rolled;
    this.cart.mesh.position.z += dt === Infinity ? left : Math.sign(left) * Math.min(Math.abs(left), 3.4 * dt);
    this.cart.mesh.position.y = aboard ? this.platform.position.y : 0;
    // The heap comes up the tub, and the tub is wider at the top.
    const load = Math.min(1, s.ore / Math.max(1, s.quota));
    this.heap.visible = s.ore > 0;
    const { empty, full } = this.cart.mesh.geometry.userData.mounts;
    this.heap.position.lerpVectors(empty.position, full.position, load);
    this.heap.scale.lerpVectors(empty.scale, full.scale, load);
    this.heap.quaternion.slerpQuaternions(empty.rotation, full.rotation, load);
  }

  /** What is broken lies dark but for a fizz of sparks now and then. Returns its glow. */
  #sputter(s, st, i, dt) {
    const beat = (s.time * 0.55 + i * 0.37) % 1, live = beat < 0.07 || beat > 0.11 && beat < 0.14;
    if (live && s.me.set <= 0.5 && Math.random() < dt * 45) {
      const { x, z, yaw } = this.scenery.stations[i];
      this.particles.burst(3, { x: x + Math.sin(yaw) * 0.35, y: 1.15, z: z + Math.cos(yaw) * 0.35, vx: Math.sin(yaw) * 0.7, vz: Math.cos(yaw) * 0.7, vy: 0.9,
        spread: 1.3, color: [3.4, 1.7, 0.5], size: 0.016, life: 0.55, gravity: 6 });
    }
    return live ? 1.25 : 0.05;
  }

  /** A short spits without a break, so that it can be told from what is only broken. */
  #arc(s, { x, z }, dt) {
    if (s.me.set > 0.5 || Math.random() > dt * 34) return;
    const angle = Math.random() * Math.PI * 2, dx = Math.sin(angle), dz = Math.cos(angle);
    this.particles.burst(4, { x: x + dx * 0.3, y: 0.95, z: z + dz * 0.3, vx: dx * 1.1, vz: dz * 1.1, vy: 1.7,
      spread: 1.6, color: [2.2, 3.6, 6], size: 0.028, life: 0.7, gravity: 6 });
  }

  #fixtures(dt, s, stage) {
    this.#drawBoard(s);
    this.#drawSurvey(s);
    this.#drawBays(s);
    this.#drawPlates(s);
    this.#drawShelf(s);
    this.#cage(s, stage, ease(4, dt), dt);
    this.veins.forEach((v, i) => {
      const left = s.veins[i];
      const glow = left > 0 ? 0.44 + left * 0.19 + 0.1 * Math.sin(this.time * 1.5 + i) : 0;
      v.mesh.material.uniforms.uGlow.value = glow + 3.2 * (v.impact ?? 0);
      if (v.impact) v.impact = Math.max(0, v.impact - dt * 8);
      v.mesh.material.uniforms.uTint.value.setScalar(left > 0 ? 1 : 0.4);
    });
    this.stations.forEach((st, i) => {
      if (st.what === STATION.receptacle) {
        const { shorting, dead } = s.regions[st.sector];
        if (shorting) this.#arc(s, st, dt); else if (dead) this.#sputter(s, st, i, dt);
        return;
      }
      const crank = st.mesh.material.uniforms.uOpen;
      const angle = this.wheels.get(this.scenery.stations[i]);
      if (st.wheel) {
        if (angle != null) {
          st.wheel.quaternion.copy(st.mesh.geometry.userData.mounts.wheel.rotation);
          st.wheel.rotateZ(angle);
        }
      } else crank.value = angle ?? crank.value * Math.exp(-dt * 14);
      const focus = s.me.focus === FOCUS.station && s.me.focusId === i && (s.me.offer || s.me.job === JOB.sabotage);
      let lit = 0.85;
      const region = s.regions[st.sector];
      if (st.what === STATION.machine) {
        // A press with nothing left to press idles.
        lit = region.broken ? this.#sputter(s, st, i, dt) : st.sector === 1 && region.done >= 1 ? 0.5 : 1.05 + 0.25 * Math.sin(s.time * 4);
      } else if (st.what === STATION.resupply) {
        lit = Math.max(0.22, 0.85 * s.power[0]);
      } else if (st.what === STATION.valve) {
        lit = region.leaking ? 1.1 + 0.7 * Math.cos(6 * s.time) : region.burst ? 0.08 : 0.25;
        st.collar.visible = region.collar;
      } else if (st.what === STATION.strings) {
        lit = region.cut ? this.#sputter(s, st, i, dt) : region.lit ? 0.5 + 0.6 * s.power[st.sector] : 0.05;
      } else if (st.what === STATION.lift) {
        lit = s.canCall ? 1.2 + 0.7 * Math.sin(s.time * 5) : 0.85;
      } else if (st.what !== STATION.cart) {
        lit = Math.max(0.22, 0.9 * s.power[0]);
        const broken = st.what === STATION.bench && s.shop.vise.broken || st.what === STATION.kitBench && s.shop.press.broken;
        if (broken) lit = this.#sputter(s, st, i, dt);
      }
      st.mesh.material.uniforms.uGlow.value = lit + (focus ? 0.5 + 0.4 * Math.sin(this.time * 6) : 0);
    });
    for (const c of s.clouds) {
      if (!c.leaking || c.kind !== GAS.pipe || s.me.set > 0.5 || Math.random() >= dt * 30) continue;
      const yaw = this.stations[c.station].yaw;
      this.particles.burst(3, { x: c.x, y: 1.86, z: c.z, vx: 1.55 * Math.sin(yaw), vz: 1.55 * Math.cos(yaw),
        spread: 0.28, jitter: 0.028, size: 0.078, life: 1.24, drag: 1.9, gravity: 1.86, grow: 5, color: [0.07, 0.36, 0.13] });
    }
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
    const spots = [...actors.values()].filter((a) => !a.mimic && a.alive && !a.escaped && a.lamp && (look.free || a.slot !== snap.slot) && Math.hypot(a.x - eye.x, a.z - eye.z) < 32)
      .sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z)).slice(0, MAX_SPOTS);
    this.wearers = spots.map((a) => a.slot);
    spots.forEach((a, i) => {
      const { x, z } = this.crew.position(a.slot);
      const flat = Math.cos(a.pitch), f = [-Math.sin(a.yaw) * flat, Math.sin(a.pitch), -Math.cos(a.yaw) * flat];
      const knees = this.bodies.get(String(a.slot))?.knees ?? 0;
      const height = a.crouch && !a.held ? 1.3 : 1.72 - 0.62 * knees;
      shared.uSpotPos.value[i].set(x + f[0] * 0.3, height + (a.y ?? 0), z + f[2] * 0.3, 1);
      shared.uSpotDir.value[i].set(...f);
    });
    shared.uSpots.value = spots.length;

    const blue = [0.35, 1.0, 1.9], points = [];
    const add = (x, y, z, r, color, k = 1, casts = false) => points.push({ x, y, z, r, casts, color: color.map((c) => c * k), d: Math.hypot(x - eye.x, y - eye.y, z - eye.z) - r });
    for (const f of snap.flares) {
      const k = (0.85 + Math.random() * 0.3) * f.strength;
      add(f.x, f.y + 0.25, f.z, 6 + 5 * f.strength, [6.5, 0.7 + f.strength, 0.12 + 0.83 * f.strength], k, true);
    }
    for (const { point } of this.cells.ground) add(point.x, point.y + 0.2, point.z, 5, blue, 1, true);
    const gold = [1.5, 0.85, 0.2];
    for (const { point, lumps } of this.heaps.ground) add(point.x, point.y + 0.35, point.z, 2.6, gold, 0.12 + 0.08 * lumps);
    const cells = this.scenery.props.filter((p, i) => p.kind === CRADLE && !snap.used[i] && p.z > 0);
    const lit = model('cell cradle').userData.dock.y + model('core').userData.handle.y;
    for (const p of cells) if (p.z > LIFT.z) add(p.x, lit, p.z, 5, blue, 0.9, true);

    // The wall behind the lift would use up every light there is, so each end of it is one.
    for (const west of [true, false]) {
      const bank = cells.filter((p) => p.z <= LIFT.z && p.x < LIFT.x === west), mean = (k) => bank.reduce((sum, p) => sum + p[k], 0) / bank.length;
      if (bank.length) add(mean('x'), lit, mean('z') + 0.3, 5.5, blue, 0.6 + 0.2 * bank.length);
    }
    for (const a of actors.values()) {
      if (a.alive && a.core && !a.escaped) {
        const { core: cell, hooks } = this.bodies.get(String(a.slot));
        // Two on a harness are one light between them.
        const hung = hooks.at(false), light = cell.visible || !hung.length ? cell.localToWorld(new THREE.Vector3(0, cell.geometry.userData.handle.y, 0))
          : hung.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(hung.length);
        add(light.x, light.y, light.z, 6.5, blue, a.cells > 1 ? 1.5 : 1.1, true);
      }
      if (a.alive && !a.mimic && a.ore && !a.escaped) {
        const { core, hooks } = this.bodies.get(String(a.slot));
        const at = hooks.at(true)[0] ?? core.localToWorld(new THREE.Vector3(0, 0.3, 0));
        add(at.x, at.y, at.z, 2.6, gold, 0.12 + 0.08 * a.ore);
      }
      if (a.alive && a.mimic && !a.escaped && a.set < 1) {
        const body = this.bodies.get(`${a.slot}`);
        const { meal } = body.grasp;
        if (meal) {
          // Cold spill from the helmet breaks into two warm pulses as
          // the rim rolls over it. Carry the light back with the tissue.
          const t = meal.time;
          const cold = meal.lamp * (1 - THREE.MathUtils.smoothstep(t, 0.03, 0.37));
          const mouth = new THREE.Vector3(0, 0.47, 0.48).add(meal.gate);
          mouth.applyMatrix4(body.colony.mesh.matrixWorld);
          const pulse = 0.73 + 0.27 * Math.cos((t - 0.4) * 15);
          add(mouth.x, mouth.y, mouth.z, 1.95, [2.12, 0.53 + 1.28 * cold, 1.16 + 1.05 * cold], pulse * meal.hold);
        } else if (body.grasp.skin.mesh.visible) {
          // A pulse inside the open mouth catches the gloves in a dark seam.
          const [top, bottom] = body.grasp.arms;
          const mouth = top.root.clone().lerp(bottom.root, 0.5);
          const pulse = 0.64 + 0.26 * Math.sin(body.grasp.phase);
          add(mouth.x, mouth.y, mouth.z, 1.28, [0.94, 0.33, 1.02], pulse * body.bite);
        }
      }
    }
    this.veins.forEach((v, i) => { if (snap.veins[i] > 0) add(v.x + Math.sin(v.yaw) * 0.5, 0.9, v.z + Math.cos(v.yaw) * 0.5, 3.6, gold, 0.25 + 0.2 * snap.veins[i]); });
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
    // Those that throw shadows come first, as only the first few have room for them.
    near.sort((a, b) => b.casts - a.casts || a.d - b.d);
    this.near = near;
    near.forEach((p, i) => { shared.uPointPos.value[i].set(p.x, p.y, p.z, p.r); shared.uPointColor.value[i].set(...p.color); });
    shared.uPoints.value = near.length;

    const feet = [...actors.values()].filter((a) => a.alive && !a.escaped && !(a.mimic && a.set >= 1)).slice(0, MAX_BLOBS);
    feet.forEach((a, i) => {
      const width = a.mimic ? this.bodies.get(`${a.slot}`).molt.form.hx : 0;
      const { x, z } = a.mimic ? a : this.crew.position(a.slot);
      shared.uBlob.value[i].set(x, z, width + 0.55, a.mimic ? 0.6 : 0.5);
      shared.uBlobFloor.value[i] = a.y ?? 0;
    });
    shared.uBlobs.value = feet.length;
    this.soles.update(feet, this.bodies);
  }

  /** Everybody on their legs, as the lamps meet them. A miner has a shadow even while they look out of their own helmet. */
  #cast({ snap, actors }) {
    shared.uCast.value.z = shared.uSpotMaps.value = shared.uGlows.value = 0;
    // The rules give a hunter no shelter in any of these, so its screen promises none.
    if (!shared.uMood.value) return;
    const people = [], unseen = [], at = new THREE.Vector3();
    for (const a of actors.values()) {
      const body = this.bodies.get(String(a.slot));
      if (!body || !a.alive || a.escaped || (a.mimic && a.set >= 1)) continue;
      if (!body.root.visible) { unseen.push(body.root); body.root.visible = true; }
      body.root.updateMatrixWorld(true);
      const { x, z } = body.root.position, floor = a.y ?? 0;
      if (a.mimic) {
        const { hx, hz, h } = body.molt.form, low = Math.max(0, body.shell.position.y);
        const legs = body.steps.limbs.filter((l) => l.active && l.width > 0.005).map((l) => {
          at.copy(l.toe).applyMatrix4(body.colony.mesh.matrixWorld);
          return { x: lerp(at.x, x, 0.2), z: lerp(at.z, z, 0.2), r: l.width, top: low + 0.1 };
        });
        const skin = body.grasp.skin.mesh;
        if (skin.visible) skin.updateMatrixWorld(true);
        people.push({ slot: a.slot, x, z, floor, parts: [body.root, skin], legs, box: { x, z, yaw: body.root.rotation.y, hx: hx * 0.94, hz: hz * 0.94, low, high: low + h } });
      } else {
        const hips = at.setFromMatrixPosition(body.hips.matrixWorld).y - floor;
        const legs = body.legs.map(({ boot }) => { at.setFromMatrixPosition(boot.matrixWorld); return { x: at.x, z: at.z, r: 0.1, top: hips }; });
        people.push({ slot: a.slot, x, z, floor, parts: [body.root], legs, low: hips - 0.08, high: hips + 0.94 });
      }
    }
    this.casting.floor(people, this.camera);
    this.casting.headlamps(this.wearers, people, snap.disguised);
    this.casting.glows(this.near, people, snap.disguised);
    for (const root of unseen) root.visible = false;
  }

  #echo(dt, me, snap, hive, stage) {
    // A perfect prop sees only echoes, even on the first frame after
    // taking over a bot. Daylight returns gradually on a strike.
    const want = hive && me.alive && snap.outcome === 0 ? THREE.MathUtils.smoothstep(me.set, 0.35, 1) : 0;
    shared.uEcho.value = Math.max(want, lerp(shared.uEcho.value, want, ease(9, dt)));
    if (want === 0 && shared.uEcho.value < 0.004) shared.uEcho.value = 0;
    if (stage) shared.uEcho.value = stage.echo;
    if (me) shared.uSelf.value.set(me.x, 0.5, me.z);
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
      p.clear ??= me ? (this.game.reach(p.x, p.z, me.x, me.z) > 0.95 ? 1 : 0.4) : 1;
      shared.uPing.value[i].set(p.x, p.z, Math.min(radius, p.range), p.strength * fade * p.clear);
      shared.uPingColor.value[i].set(...p.color, p.tail);
    });
    shared.uPings.value = this.pings.length;
  }

  /** Eyes for the dark open slowly as light leaves the body, and shut fast when it lands. */
  #night(dt, me, snap, hive, stage, look, jumped) {
    const on = hive && me.alive && !stage && (!look.free || look.free.sight) && snap.outcome === 0;
    const want = on ? (1 - me.exposure) ** 1.4 * (1 - 0.65 * snap.me.daze) : 0;
    shared.uNight.value += (want - shared.uNight.value) * ease(want > shared.uNight.value ? 2.5 : 9, dt);
    if (jumped || !on) shared.uNight.value = want;
    shared.uMood.value = on ? 0 : this.mood;
  }

  #shadows(disguised, from) {
    // Each patch in one call. Three's own update ranges send it row by row, which is slower than all of it.
    for (const [x0, z0, x1, z1] of this.ground.show(disguised, from) || []) {
      const from = new THREE.Vector2(x0, z0);
      this.gl.copyTextureToTexture(this.floor, shared.tFloorAo.value, new THREE.Box2(from, new THREE.Vector2(x1 + 1, z1 + 1)), from);
    }
  }

  /** The light as the rules weigh it, on the floor round a hunter. */
  #harm(dt, harm) {
    // Mood is for everyone but a hunter that has to read the light.
    const on = !shared.uMood.value && !!harm?.at, map = shared.tHarm.value;
    shared.uHarm.value.set(harm?.at?.x ?? 0, harm?.at?.z ?? 0, on ? 1 : 0);
    if (!on || !(harm.slide(dt) || this.harmFrom !== harm)) return;
    this.harmFrom = harm;
    map.image.data.set(harm.shown);
    map.needsUpdate = true;
  }

  /** Where a point in the mine falls on screen, in CSS pixels. `null` when it is behind you. */
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    const { w, h } = this.size;
    return { x: (v.x * 0.5 + 0.5) * w, y: (0.5 - v.y * 0.5) * h };
  }
}
