// The mine supplies sparse distances through open floor. A growing plume
// moves along those distances, with overlapping sources taking the stronger
// dose just as they do on the server. Red is caustic gas, green is spray.
import { GAS, SIZE } from '../core.js';
import { ease } from '../session.js';
import { model } from './models.js';
import { objectMaterial } from './shaders.js';

function coat(pixels, field, level, reach, channel) {
  if (level <= 0) return;
  const radius = level * reach;
  for (let j = 0; j < field.length; j += 2) {
    const i = field[j], d = field[j + 1];
    if (d >= radius) continue;
    const x = Math.max(0, (d / radius - 0.35) / 0.65);
    const dose = level * (1 - x * x * (3 - 2 * x));
    pixels[i * 2 + channel] = Math.max(pixels[i * 2 + channel], Math.round(dose * 255));
  }
}

export class Air {
  constructor(game, texture) {
    this.game = game;
    this.texture = texture;
    this.fields = new Map();
  }

  update(s) {
    // A tile is half a metre. Over a tenth of a second the fastest front
    // moves about half a tile. The shader moves the wisps every frame.
    const sources = s.clouds;
    if (this.tick <= s.tick && s.tick < this.tick + 6 && sources.length === this.count) return;
    this.tick = s.tick;
    this.count = sources.length;
    const pixels = this.texture.image.data;
    pixels.fill(0);
    for (const c of sources) {
      const tile = Math.floor(c.z * SIZE.tz / SIZE.depth) * SIZE.tx + Math.floor(c.x * SIZE.tx / SIZE.width);
      let field = this.fields.get(tile);
      if (!field) {
        field = this.game.air(c.x, c.z);
        this.fields.set(tile, field);
      }
      coat(pixels, field, c.level, s.cloudReach, c.kind === GAS.pipe ? 1 : 0);
    }
    this.texture.needsUpdate = true;
  }
}

// Bladders swell ahead of a new stage. The roots keep their purchase
// through each breath and the sac folds down when a charge hits.
export class Spores {
  constructor(add, resources) {
    // A hunter can leave several roots behind. Later plants need the
    // same cleanup as the first one present during shader warmup.
    const part = name => {
      const skin = objectMaterial();
      resources.add(skin);
      return add(model(name), 0, -9, 0, 0, skin);
    };
    this.grow = () => ({ root: part('spore.root'), sac: part('spore.sac') });
    this.beds = [this.grow()];
  }

  update(dt, s, particles, mimic, seeking) {
    const live = s.clouds.filter(c => c.kind === GAS.spore && c.stage);
    while (this.beds.length < live.length) this.beds.push(this.grow());
    for (const [i, plant] of this.beds.entries()) {
      const { root, sac } = plant, bud = live[i];
      root.visible = sac.visible = !!bud;
      if (!bud) continue;
      const { x, z, stage, growth } = bud;
      const phase = x * 7 + z * 11;
      const angle = Math.sin(phase) * Math.PI;
      const breath = Math.sin(s.time * (2.6 + stage * 0.55) + phase);
      const spread = [0, 0.46, 0.77, 1][stage] + (stage < 3 ? growth * 0.12 : 0);
      const scale = [0, 0.35, 0.65, 1][stage] + (stage < 3 ? growth * 0.19 : 0);
      if (seeking || x !== root.position.x || z !== root.position.z) {
        root.position.set(x, 0, z);
        sac.position.copy(root.position);
        root.rotation.y = sac.rotation.y = angle;
        plant.size = scale;
      }
      plant.size += (scale - plant.size) * ease(9, dt);
      root.scale.setScalar(spread);
      const swell = plant.size * (1 + 0.038 * breath);
      sac.scale.set(swell, plant.size * (1 + 0.068 * breath), swell);
      sac.rotation.z = Math.sin(phase + s.time * 1.8) * 0.035;
      root.material.uniforms.uGlow.value = 0.5 + 0.13 * stage;
      sac.material.uniforms.uGlow.value = 0.8 + stage * 0.15 + 0.23 * breath;
      if (mimic || Math.random() >= dt * 18 * spread) continue;
      const c = Math.cos(angle), r = Math.sin(angle);
      particles.burst(2, {
        x: x + (0.13 * r - 0.115 * c) * swell, y: 0.665 * sac.scale.y, z: z + (0.13 * c + 0.115 * r) * swell,
        vx: 0.42 * r, vz: 0.42 * c, vy: 0.83, gravity: 0.58, spread: 0.26, drag: 0.7,
        size: 0.04, jitter: 0.04, life: 1.2, grow: 1.25, color: [0.88, 0.38, 0.04],
      });
    }
  }
}
