// A pulse leaves a suit at its contact point. Only the snapshot can move or retire it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JOB, TOOL } from '../core.js';
import { MinerBody } from './creatures.js';

/** Bake two quiet poses from the same helmet, shoulders and boots as the crew. */
function silhouette(crouch) {
  const body = new MinerBody(0);
  body.crouch = crouch ? 1 : 0;
  body.update(0, 0, {
    x: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, name: 0,
    crouch, job: JOB.none, jobT: 0, tool: TOOL.hands, kit: 0, held: 0, lamp: false,
  }, {});
  body.root.updateMatrixWorld(true);
  const parts = [];
  body.root.traverseVisible((part) => {
    if (!part.isMesh) return;
    // Retain only the surface. Equipment colours and lamp emission carry no signal.
    const source = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', source.getAttribute('position').clone());
    geometry.setAttribute('normal', source.getAttribute('normal').clone());
    geometry.applyMatrix4(part.matrixWorld);
    parts.push(geometry);
    source.dispose();
  });
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  body.dispose();
  geometry.computeBoundingSphere();
  return geometry;
}

function ink() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: { uLife: { value: 1 }, uHeight: { value: 720 } },
    vertexShader: /* glsl */ `
      uniform float uHeight;
      varying vec3 vNormal, vEye;
      varying float vHeight;
      void main() {
        vec4 foot = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        // Keep a distant helmet and its shoulders readable on low graphics too.
        // Enlargement remains anchored to the captured feet, in world space.
        float pixels = 1.7 * projectionMatrix[1][1] * uHeight / (2.0 * max(0.1, -foot.z));
        float size = max(1.0, 30.0 / max(1.0, pixels));
        vec4 eye = modelViewMatrix * vec4(position * size, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vEye = -eye.xyz;
        vHeight = position.y;
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLife;
      varying vec3 vNormal, vEye;
      varying float vHeight;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vEye))), 2.0);
        float crown = smoothstep(1.15, 1.65, vHeight);
        vec3 violet = vec3(0.50, 0.38, 0.88);
        vec3 pale = vec3(0.69, 1.0, 0.89);
        vec3 color = mix(violet, pale, 0.28 * crown + 0.72 * rim);
        float fade = smoothstep(0.0, 0.30, uLife);
        gl_FragColor = vec4(color, (0.38 + 0.46 * rim + 0.12 * crown) * fade);
      }
    `,
  });
}

export class SonarPrints {
  constructor() {
    this.scene = new THREE.Scene();
    this.poses = [silhouette(false), silhouette(true)];
    this.material = ink();
    this.spare = new THREE.Mesh(this.poses[0], this.material);
  }

  draw(gl, camera, { snap, actors, stage }, look, height) {
    const me = actors.get(snap.slot);
    const on = me?.mimic && me.alive && me.set >= 0.99 && snap.me.set >= 0.99
      && !snap.outcome && !stage && (!look.free || look.free.sight);
    let count = 0;
    for (const print of on ? snap.sonarPrints ?? [] : []) {
      if (!(print.life > 0)) continue;
      let mesh = this.scene.children[count++];
      if (!mesh) {
        mesh = new THREE.Mesh(this.poses[0], this.material.clone());
        // The vertex shader enlarges far returns beyond the suit's bounds.
        mesh.frustumCulled = false;
        this.scene.add(mesh);
      }
      mesh.visible = true;
      mesh.geometry = this.poses[print.crouch ? 1 : 0];
      mesh.position.set(print.x, 0, print.z);
      mesh.rotation.y = print.yaw;
      mesh.material.uniforms.uLife.value = print.life;
      mesh.material.uniforms.uHeight.value = height;
    }
    for (let i = count; i < this.scene.children.length; i++) this.scene.children[i].visible = false;
    if (!count) return;
    // A separate depth buffer lets the suits occlude themselves through solid rock.
    // Draw after the lens so the ordinary distance blur cannot erase their helmets.
    gl.setRenderTarget(null);
    gl.clearDepth();
    const autoClear = gl.autoClear;
    gl.autoClear = false;
    gl.render(this.scene, camera);
    gl.autoClear = autoClear;
  }

  dispose() {
    for (const mesh of this.scene.children) mesh.material.dispose();
    for (const geometry of this.poses) geometry.dispose();
    this.material.dispose();
    this.scene.clear();
  }
}
