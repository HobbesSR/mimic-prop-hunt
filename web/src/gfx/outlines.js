// The two mask channels are independent so a marked hunter cannot hide
// the teammate it is holding. Reuse the meshes that made this frame.
import * as THREE from 'three';
import { HELD, JOB } from '../core.js';
import { outlineMaterial } from './shaders.js';

export class Outlines {
  constructor() {
    this.scene = new THREE.Scene();
    this.depth = { value: null };
    /** For the renderer to warm up the shader with. */
    this.spare = new THREE.Mesh(new THREE.BufferGeometry(), outlineMaterial(this.depth));
  }

  clear() {
    // Masks borrow the actor's geometry and own only the outline shader.
    for (const part of this.scene.children) part.material.dispose();
    this.scene.clear();
    this.depth.value = null;
  }

  #part(geometry, open, tag, rescue) {
    let part = this.scene.children[this.count++];
    if (!part) {
      part = new THREE.Mesh(geometry, outlineMaterial(this.depth));
      part.matrixWorldAutoUpdate = false;
      this.scene.add(part);
    }
    part.visible = true;
    part.geometry = geometry;
    const u = part.material.uniforms;
    u.uOpen.value = open;
    u.uMark.value.set(tag, rescue);
    return part.matrixWorld;
  }

  // Collect after the main draw. The skeletons and growing plates now
  // have their final world matrices, including any tilt or recoil.
  // `caught` is the slot of whoever this player is pulling at.
  collect({ actors, snap }, bodies, shapes, depth, caught) {
    this.count = 0;
    this.depth.value = depth;
    const pulling = snap.me.job === JOB.pull;
    for (const a of actors.values()) {
      const tag = a.mimic ? Math.min(1, a.tag) : 0;
      const rescue = !a.mimic && a.held === HELD.grappled && a.slot !== snap.slot && (!pulling || a.slot === caught);
      if (!tag && !rescue) continue;
      const body = bodies.get(`${a.slot}`);
      if (!body?.root.visible) continue;
      body.root.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const { uCutaway, uOpen } = mesh.material.uniforms;
        const strength = 1 - uCutaway.value;
        this.#part(mesh.geometry, uOpen.value, tag * strength, rescue ? strength : 0).copy(mesh.matrixWorld);
      });
    }
    for (const p of snap.disguised) {
      if (!(p.tag > 0)) continue;
      this.#part(shapes[p.kind], p.used ? 1 : 0, Math.min(1, p.tag), 0)
        .makeRotationY(p.yaw).setPosition(p.x, 0, p.z);
    }
    for (let i = this.count; i < this.scene.children.length; i++) this.scene.children[i].visible = false;
    return this.count ? this.scene : null;
  }
}
