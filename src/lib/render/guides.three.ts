// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Guide passes drawn with three.js from a shot's camera: the app's own view (beauty), the site without the plan's
// objects (base), distance (depth) and object IDs.
//
// STATUS: typechecked only. It has NOT been run in a browser yet and nothing calls it (plan, phase R1). Known gaps
// are marked TODO. Kept out of index.ts so importing the render module never pulls three.js into the 2D bundle.
//
// To wire it up, Scene3D has to do two things: tag each object's top-level group or mesh with
// `userData.renderId = <plan object id>`, and hand over its WebGLRenderer and Scene (useThree).
import * as THREE from 'three';
import { toThree } from './camera';
import { idColor } from './ids';
import type { GuidePasses, Raster, Shot } from './types';

export function shotCamera(shot: Shot, near = 0.1, far = 5000): THREE.PerspectiveCamera {
  const t = toThree(shot.pose);
  const cam = new THREE.PerspectiveCamera(t.fovYDeg, shot.widthPx / shot.heightPx, near, far);
  cam.position.set(...t.position);
  cam.up.set(...t.up);
  cam.lookAt(...t.target);
  cam.updateMatrixWorld();
  return cam;
}

/** The plan object a mesh belongs to: the nearest `userData.renderId` on it or its parents. */
export function renderIdOf(o: THREE.Object3D | null): string | null {
  for (let p = o; p; p = p.parent) if (typeof p.userData.renderId === 'string') return p.userData.renderId;
  return null;
}

export interface GuideOptions {
  /** Object id -> ID-pass index (manifest.idIndexMap) and the color steps in use (ids.idLevelsFor). */
  idIndex: Map<string, number>; levels: number;
  /** Not part of any picture: labels, point handles, zone outlines, the heatmap overlay, the grid. */
  isHelper(o: THREE.Object3D): boolean;
  /** Left out of the `base` pass: everything the plan adds (new trees, vine rows, beds, paths). Existing things stay. */
  isPlanAddition(o: THREE.Object3D): boolean;
  /** Depth pass range: closer than near = white, farther than far = black. */
  depthNearM: number; depthFarM: number;
}

const SRGB = Uint8ClampedArray.from({ length: 256 }, (_, i) => { const c = i / 255; return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)); });

function read(gl: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, toSrgb: boolean): Raster {
  const w = rt.width, h = rt.height, buf = new Uint8Array(w * h * 4);
  gl.readRenderTargetPixels(rt, 0, 0, w, h, buf);
  const data = new Uint8ClampedArray(buf.length);
  for (let y = 0; y < h; y++) data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);   // GL rows run bottom-up
  // Render targets hold linear color with no tone mapping. TODO: 8 bits of linear color band in deep shadow; use a
  // half-float target if that shows in the base picture.
  if (toSrgb) for (let i = 0; i < data.length; i += 4) { data[i] = SRGB[data[i]]; data[i + 1] = SRGB[data[i + 1]]; data[i + 2] = SRGB[data[i + 2]]; }
  return { width: w, height: h, data };
}

const depthMaterial = (near: number, far: number) => new THREE.ShaderMaterial({
  uniforms: { uNear: { value: near }, uFar: { value: far } },
  vertexShader: 'varying float vZ; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
  // inverse depth (near = bright), the convention of the depth estimators that control models are trained with
  fragmentShader: 'uniform float uNear; uniform float uFar; varying float vZ; void main() { float d = (1.0 / max(vZ, 1e-4) - 1.0 / uFar) / (1.0 / uNear - 1.0 / uFar); gl_FragColor = vec4(vec3(clamp(d, 0.0, 1.0)), 1.0); }',
  side: THREE.DoubleSide,
});

/** Draw beauty, base, depth and instanceId for a shot. Leaves the scene and renderer as it found them. */
export function renderGuidePasses(gl: THREE.WebGLRenderer, scene: THREE.Scene, shot: Shot, opts: GuideOptions): GuidePasses {
  const cam = shotCamera(shot), w = shot.widthPx, h = shot.heightPx;
  const prev = { target: gl.getRenderTarget(), background: scene.background, override: scene.overrideMaterial, clear: gl.getClearColor(new THREE.Color()), alpha: gl.getClearAlpha() };
  const hidden: THREE.Object3D[] = [];
  const hide = (test: (o: THREE.Object3D) => boolean) => scene.traverse(o => { if (o.visible && test(o)) { o.visible = false; hidden.push(o); } });
  const swapped: { mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }[] = [];
  const smooth = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
  const exact = new THREE.WebGLRenderTarget(w, h, { samples: 0, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const depthMat = depthMaterial(opts.depthNearM, opts.depthFarM), flat = new Map<number, THREE.MeshBasicMaterial>();
  const flatColor = (index: number) => {                         // index -1 = black: still drawn, so it still hides what is behind it
    let m = flat.get(index);
    if (!m) {
      const [r, g, b] = index < 0 ? [0, 0, 0] : idColor(index, opts.levels);
      m = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.LinearSRGBColorSpace), toneMapped: false, fog: false, side: THREE.DoubleSide });
      flat.set(index, m);
    }
    return m;
  };
  try {
    hide(opts.isHelper);
    gl.setRenderTarget(smooth); gl.render(scene, cam);
    const beauty = read(gl, smooth, true);

    const helpers = hidden.length;
    hide(opts.isPlanAddition);
    gl.render(scene, cam);
    const base = read(gl, smooth, true);
    for (const o of hidden.splice(helpers)) o.visible = true;

    // flat passes: no lines, points or sprites (they have no faces), black background = "nothing" / "far away"
    hide(o => (o as THREE.Line).isLine || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite);
    scene.background = null; gl.setClearColor(0x000000, 1); gl.setRenderTarget(exact);
    scene.overrideMaterial = depthMat;                             // TODO: instanced or skinned meshes need their own depth material
    gl.render(scene, cam);
    const depth = read(gl, exact, false);
    scene.overrideMaterial = prev.override;

    scene.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      swapped.push({ mesh, material: mesh.material });
      const id = renderIdOf(mesh);
      mesh.material = flatColor(id == null ? -1 : opts.idIndex.get(id) ?? -1);
    });
    gl.render(scene, cam);
    const instanceId = read(gl, exact, false);
    return { beauty, base, depth, instanceId };
  } finally {
    for (const s of swapped) s.mesh.material = s.material;
    for (const o of hidden) o.visible = true;
    scene.overrideMaterial = prev.override; scene.background = prev.background;
    gl.setClearColor(prev.clear, prev.alpha); gl.setRenderTarget(prev.target);
    smooth.dispose(); exact.dispose(); depthMat.dispose(); flat.forEach(m => m.dispose());
  }
}
