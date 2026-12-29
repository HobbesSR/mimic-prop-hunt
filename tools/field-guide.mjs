// Photograph First shift after npm run build. Optional arguments name just the plates to refresh.
import { writeFile } from 'node:fs/promises';
import { FloatType } from 'three';
import miniatures from '../art/miniatures.json' with { type: 'json' };
import { KINDS } from '../web/src/core.js';
import { disguise } from '../web/src/illustrations.js';
import { plates } from '../web/src/field-plates.js';
import { features } from '../web/src/screening.js';
import { launch } from './browser.mjs';
import { savePlate } from './plate.mjs';

const names = process.argv.slice(2);
for (const name of names) if (!['stories', 'signs', 'portraits'].includes(name) && !Object.hasOwn(plates, name)) throw new Error('Unknown plate ' + name);
const browser = await launch({ width: 960, height: 540 });
try {
  // Include the optional lessons in the list. Each film starts its own fixed rules.
  const page = await browser.open('&seed=7&wake=salvage');
  page.setDefaultTimeout(30_000);
  await page.waitForFunction(() => globalThis.mh?.game.view);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addStyleTag({ content: `
    #coach, #hud > :not([data-subject]) { display: none !important; }
    #hud [data-subject], #hud [data-subject] * { animation: none !important; transition: none !important; }
    .training.watching #hud #alarm.committed { top: 7%; right: 15%; width: max-content; }
    .training.watching #hud #alarm.committed #alarm-route { display: inline-flex; }
    #alarm-main, #alarm-note, #tug p > span:last-child, #tug strong { display: none; }
    #hud #tug #swing { font-size: 2rem; }
    .training.watching #hud #pod { bottom: .5rem; }
    #hud #pod .ring { opacity: 1; }
    #hud #found.on { opacity: 1; }
    .training.watching #hud #plan[data-subject] { inset: 0; }
    .training.watching #hud #work { padding: 0; }
    .training.watching #hud #work canvas { width: min(95vw, 145vh); }
  ` });
  const viewport = page.viewportSize();
  for (const [name, plate] of Object.entries(plates)) {
    if (names.length && !names.includes(name)) continue;
    // Preserve detail on a distant suit. HUD close-ups depend on the original layout.
    const closeUp = plate.crop && !plate.show;
    if (closeUp) {
      const scale = Math.ceil(1 / plate.crop[0]);
      await page.setViewportSize({ width: viewport.width * scale, height: viewport.height * scale });
    }
    await page.evaluate(({ lesson, cut, fraction, show }) => {
      if (mh.game.session.lesson?.id !== lesson) {
        document.querySelector(`#drills [data-film-for="${lesson}"]`).click();
      }
      const film = mh.coach.film;
      const start = film.cuts[cut];
      if (start === undefined) throw new Error(`Missing cut ${cut} of ${lesson}`);
      const end = film.cuts[cut + 1] ?? film.length;
      for (const e of document.querySelector('#hud').children) e.toggleAttribute('data-subject', e.id === show);
      film.seek(start + fraction * (end - start));
      mh.tick(0);
      mh.tick(0); // The find is placed by the HUD after the mine is drawn.
    }, plate);
    await savePlate(page, 'guide-' + name, plate.crop);
    if (closeUp) await page.setViewportSize(viewport);
  }
  if (!names.length || names.includes('portraits')) {
    const recipes = { ...miniatures.portraits };
    for (const kind of KINDS.keys()) {
      const shell = disguise(kind);
      if (shell) recipes[shell.walking] = { ...recipes.shell, kind };
    }
    const poses = await page.evaluate(portraits, { recipes, lights: miniatures.portraitLights, floatType: FloatType });
    for (const [name, data] of Object.entries(poses)) {
      await writeFile(`web/assets/item-${name}.webp`, Buffer.from(data, 'base64'));
    }
  }
  if (!names.length || names.includes('signs')) {
    // The plates just printed are a generation ahead of the packaged game.
    await page.route(/\/assets\/(?:guide|item)-[\w-]+\.webp$/, route => {
      const filename = route.request().url().split('/').at(-1);
      return route.fulfill({ path: `web/assets/${filename}` });
    });
    const ordinary = new URL(page.url());
    ordinary.searchParams.delete('wake');
    await page.goto(ordinary.href);
    await page.waitForFunction(() => globalThis.mh?.game.view);
    await page.click('#home [data-open=how]');
    await page.click('#brief-skip');
    const print = async (selector, path) => {
      await page.mouse.move(0, 0);
      const card = page.locator(selector);
      await card.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
      await card.screenshot({ path });
    };
    await print('.guide-page', 'media/first-order.png');
    await page.click('#guide-index');
    await print('#signs', 'media/signs.png');
  }
  await page.close();
  if (!names.length || names.includes('stories')) {
    for (const { seed, cover, before = 0.5 } of features) {
      const story = await browser.open(`&film=${seed}`);
      await story.waitForSelector('#story-controls');
      await story.addStyleTag({ content: '#screening { visibility: hidden; }' });
      await story.evaluate(({ cover, before }) => {
        const film = mh.screening;
        film.select(cover);
        film.play(false);
        film.reel.seek(film.reel.current.time - before);
        mh.tick(0);
      }, { cover, before });
      await savePlate(story, 'story-' + seed, [0.82, 0.5]);
      await story.close();
    }
  }
  if (browser.problems.length) throw new Error(browser.problems.join('\n'));
} finally {
  await browser.close();
}

// The game poses suits, growing shells and catches. Photograph the
// participants together so the point of contact survives in the icon.
function portraits({ recipes, lights, floatType }) {
  const { gl, post, camera } = mh.renderer;
  const target = post.scene.clone();
  const size = 768;
  target.depthTexture = null;
  target.texture.type = floatType;
  target.setSize(size, size);
  const cam = camera.clone();
  cam.aspect = 1;
  cam.fov = 50;
  cam.updateProjectionMatrix();

  // Start each set with a fresh film, even if the last plate used this lesson.
  let currentLesson;
  function pose({
    lesson, step, offset, angle, height, cameraHeight = 2.05, distance = 3.1,
    exposure = 2.5, paired = false, lead = 0, kind, carry,
  }) {
    if (currentLesson !== lesson) {
      document.querySelector(`#drills [data-film-for="${lesson}"]`).click();
      currentLesson = lesson;
    }
    const { film } = mh.coach;
    const start = film.frames.findIndex(f => f.part === step);
    if (start < 0 || film.frames[start + offset]?.part !== step) throw Error('Missing pose in ' + lesson);
    // Give the legs time to stride and the arms time to coil around a suit.
    film.seek(start + offset - lead);
    mh.tick(0);
    film.continuous = film.playing = true;
    for (let i = 0; i < lead; i++) mh.tick(1 / 30);
    film.playing = film.continuous = false;
    mh.tick(0);
    const { scene, bodies } = mh.renderer;
    const { snap } = mh.game.view;
    let actor = snap.actors.find(a => a.slot === snap.slot);
    if (carry && !actor[carry]) throw Error(`Missing ${carry} in the ${lesson} portrait`);
    if (lesson === 'copy' && (actor.native !== (step < 0) || (!actor.native && (actor.kind !== 0 || actor.set)))) {
      throw Error('Missed the copy pose');
    }
    const body = bodies.get(String(actor.slot));
    if (kind !== undefined) {
      // Animate the recorded actor with each real shell in the capture view.
      actor = { ...actor, kind, vx: Math.sin(actor.body) * 1.2, vz: Math.cos(actor.body) * 1.2 };
      body.molt.reset();
      for (let i = 0; i < 12; i++) {
        body.update(1 / 30, mh.renderer.time + i / 30, actor, {
          cutaway: 0, wasSet: false, scenery: mh.renderer.scenery, snap,
          opened: mh.renderer.opened,
        });
      }
    }
    const partner = paired && snap.actors.find(a => a.slot === actor.partner);
    if (paired && !partner) throw Error('Missed the catch in ' + lesson);
    const yaw = actor.yaw + angle;
    const x = partner ? (actor.x + partner.x) / 2 : actor.x;
    const z = partner ? (actor.z + partner.z) / 2 : actor.z;
    cam.position.set(x + Math.sin(yaw) * distance, cameraHeight, z + Math.cos(yaw) * distance);
    cam.lookAt(x, height, z);
    // Light the crew, hunters and their disguises from the same two angles.
    // Leave sonar and the hunter's night vision out of cutouts.
    const u = (actor.mimic ? body.colony.mesh.material : body.material).uniforms;
    u.uEye.value.copy(cam.position);
    u.uNight.value = u.uEcho.value = u.uHarm.value.z = 0;
    u.uSpots.value = u.uGlows.value = 0;
    u.uPoints.value = lights.length;
    lights.forEach(({ angle, distance, height, radius, colour }, i) => {
      const turn = yaw + angle;
      u.uPointPos.value[i].set(x + Math.sin(turn) * distance, height, z + Math.cos(turn) * distance, radius);
      u.uPointColor.value[i].fromArray(colour);
    });

    const shell = actor.mimic ? body.grasp.skin.mesh : null;
    const suit = partner && bodies.get(String(partner.slot)).root;
    const visible = body.root.visible;
    const hide = scene.children.filter(o => o.visible && o !== body.root && o !== shell && o !== suit);
    const active = gl.getRenderTarget();
    const pixels = new Float32Array(size * size * 4);
    try {
      body.root.visible = true;
      for (const o of hide) o.visible = false;
      gl.setRenderTarget(target);
      gl.setClearColor(0, 0);
      gl.clear();
      gl.render(scene, cam);
      gl.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    } finally {
      gl.setRenderTarget(active);
      gl.setClearColor(0, 1);
      body.root.visible = visible;
      for (const o of hide) o.visible = true;
    }
    const source = document.createElement('canvas');
    source.width = source.height = size;
    const context = source.getContext('2d');
    const image = context.createImageData(size, size);
    let left = size, top = size, right = 0, bottom = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] <= 0) continue;
      const x = i / 4 % size, y = size - 1 - Math.floor(i / 4 / size);
      const at = (size * y + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        image.data[at + channel] = 255 * Math.pow(Math.min(1, exposure * pixels[i + channel]), 1 / 2.2);
      }
      image.data[at + 3] = pixels[i + 3] * 255;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
    if (left >= right || top >= bottom) throw Error('Empty portrait');
    context.putImageData(image, 0, 0);
    const cutout = document.createElement('canvas');
    cutout.width = cutout.height = 256;
    const span = Math.max(right - left, bottom - top) / 0.9;
    cutout.getContext('2d').drawImage(source, (left + right - span) / 2, (top + bottom - span) / 2,
      span, span, 0, 0, 256, 256);
    return cutout.toDataURL('image/webp', 0.9).split(',')[1];
  }
  try {
    return Object.fromEntries(Object.entries(recipes).map(([name, recipe]) => [name, pose(recipe)]));
  } finally {
    target.dispose();
  }
}
