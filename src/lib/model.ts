// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Imported site scan (SPEC §13.2): load FBX / GLB in the browser, place it on the plan, align it to the background image.
import type * as THREE from 'three';
import type { BackgroundImage, Project, SiteModel, Vec2 } from '../types';
import { rasterize, type Ground, type Heightfield } from './ground';

export const MODEL_UNITS: { label: string; scale: number }[] = [
  { label: 'meters', scale: 1 }, { label: 'centimeters', scale: 0.01 }, { label: 'millimeters', scale: 0.001 },
  { label: 'feet', scale: 0.3048 }, { label: 'inches', scale: 0.0254 },
];

/** Model footprint in the model's own plan frame (x right, y up) before scale / rotation / offset, plus its height range. */
export interface ModelBounds { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }

export interface LoadedModel { group: THREE.Group; triangles: number; bounds: ModelBounds; hf: Heightfield | null }
/** Top-down render of the scan for the 2D plan, in the model's own frame (top row = maxY). */
export interface TopImage { image: ImageBitmap; bounds: ModelBounds }

export function defaultSiteModel(fileName: string, sizeBytes: number): SiteModel {
  return { fileName, sizeBytes, unitsScale: 1, scale: 1, rotationDeg: 0, offset: { x: 0, y: 0 }, elevationM: 0, visible: true, opacity: 1, castShadows: true, show2d: true };
}

/** Parse a model file. three.js loaders are imported on demand so the 2D app doesn't carry them. */
export async function parseModel(file: Blob, fileName: string): Promise<LoadedModel> {
  const THREE = await import('three');
  const ext = fileName.toLowerCase().split('.').pop();
  const buf = await file.arrayBuffer();
  let group: THREE.Group;
  if (ext === 'fbx') {
    const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
    group = new FBXLoader().parse(buf, '');
  } else if (ext === 'glb' || ext === 'gltf') {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    group = gltf.scene;
  } else throw new Error('Unsupported model format: use .fbx, .glb or .gltf');
  group.updateMatrixWorld(true);
  let triangles = 0;
  const box = new THREE.Box3();
  group.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    triangles += g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
    m.castShadow = true; m.receiveShadow = true;
    if (!g.getAttribute('normal')) g.computeVertexNormals(); // shadow bias needs normals; shading below is flat anyway
    m.material = Array.isArray(m.material) ? m.material.map(x => scanMaterial(THREE, x)) : scanMaterial(THREE, m.material);
  });
  box.setFromObject(group);
  // loaders give a Y-up world; plan (x, y) = world (X, −Z), plan z = world Y
  const bounds: ModelBounds = { minX: box.min.x, maxX: box.max.x, minY: -box.max.z, maxY: -box.min.z, minZ: box.min.y, maxZ: box.max.y };
  return { group, triangles, bounds, hf: rasterize(modelTriangles(THREE, group), 600, 0.02) };
}

/** Every triangle of the model in its own plan frame (x = X, y = −Z, z = Y), 9 numbers each. */
function modelTriangles(T: typeof THREE, group: THREE.Group): Float32Array {
  let count = 0;
  group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { const g = m.geometry; count += g.index ? g.index.count : g.getAttribute('position').count; } });
  const out = new Float32Array(count * 3);
  const v = new T.Vector3();
  let k = 0;
  group.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry, pos = g.getAttribute('position'), idx = g.index;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
      out[k++] = v.x; out[k++] = -v.z; out[k++] = v.y;
    }
  });
  return out;
}

/** Wait until every texture image of the model has loaded (FBX textures decode after parsing). */
async function texturesReady(group: THREE.Group): Promise<void> {
  const imgs: HTMLImageElement[] = [];
  group.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const img = (mat as THREE.MeshStandardMaterial).map?.image as HTMLImageElement | undefined;
      if (img && typeof img.decode === 'function' && !img.complete) imgs.push(img);
    }
  });
  await Promise.all(imgs.map(i => i.decode().catch(() => undefined)));
}

/** Mean brightness (0–255) of the opaque pixels of an image, from a small copy. */
function meanBrightness(img: ImageBitmap): number {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const ctx = c.getContext('2d');
  if (!ctx) return 255;
  ctx.drawImage(img, 0, 0, 48, 48);
  const d = ctx.getImageData(0, 0, 48, 48).data;
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { sum += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; }
  return n ? sum / n : 255;
}

/**
 * Render the scan straight down into an image for the 2D plan, long side ≤ maxPx: colorized and unlit (flat colors, no
 * lighting, so nothing can come out black). Normally the scan's own textures. If that comes out nearly black (a bad
 * texture or vertex colors), it is drawn again colored by height instead.
 */
export async function renderTopDown(group: THREE.Group, bounds: ModelBounds, maxPx = 4096): Promise<TopImage | null> {
  const T = await import('three');
  await texturesReady(group);
  const w = bounds.maxX - bounds.minX, h = bounds.maxY - bounds.minY;
  if (!(w > 0) || !(h > 0)) return null;
  const k = maxPx / Math.max(w, h), pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k));
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  const pass = (byHeight: boolean): ImageBitmap | Promise<ImageBitmap> => {
    renderer.setPixelRatio(1);
    renderer.setSize(pw, ph, false);
    renderer.outputColorSpace = T.SRGBColorSpace;
    const scene = new T.Scene();
    const parent = group.parent;
    const swapped: [THREE.Mesh, THREE.Material | THREE.Material[], THREE.BufferGeometry][] = [];
    const ramp = (t: number): [number, number, number] => {          // low → high: green, tan, light gray
      const lo = [0.45, 0.62, 0.38], mid = [0.82, 0.76, 0.58], hi = [0.92, 0.92, 0.9];
      const a = t < 0.5 ? lo : mid, b2 = t < 0.5 ? mid : hi, f = t < 0.5 ? t * 2 : (t - 0.5) * 2;
      return [a[0] + (b2[0] - a[0]) * f, a[1] + (b2[1] - a[1]) * f, a[2] + (b2[2] - a[2]) * f];
    };
    group.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.heatOverlay) return;
      swapped.push([m, m.material, m.geometry]);
      if (byHeight) {
        // a copy of the geometry with a color per vertex from its height, so the 3D view's own geometry is never touched
        const g = m.geometry.clone();
        const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3), v = new T.Vector3();
        group.updateMatrixWorld(true);
        const rel = new T.Matrix4().copy(group.matrixWorld).invert().multiply(m.matrixWorld);   // mesh → the scan's own frame (no 3D placement)
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(rel);
          const c = ramp(Math.min(1, Math.max(0, (v.y - bounds.minZ) / Math.max(1e-6, bounds.maxZ - bounds.minZ))));
          col.set(c, i * 3);
        }
        g.setAttribute('color', new T.BufferAttribute(col, 3));
        m.geometry = g;
        m.material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
        return;
      }
      const unlit = (x: THREE.Material) => {
        const map = (x as THREE.MeshStandardMaterial).map ?? null;
        if (map) map.colorSpace = T.SRGBColorSpace;
        return new T.MeshBasicMaterial({ map, color: map ? 0xffffff : 0xb8b2a6, side: T.DoubleSide, vertexColors: false });
      };
      m.material = Array.isArray(m.material) ? m.material.map(unlit) : unlit(m.material);
    });
    // render a placement-free copy: the group may be sitting in the 3D scene with a transform on its parent
    const holder = new T.Group();
    holder.add(group);
    scene.add(holder);
    // camera above, looking down −Y; screen up = −Z (plan +y)
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, (bounds.maxZ - bounds.minZ) + 20);
    cam.position.set(0, bounds.maxZ + 10, 0);
    cam.up.set(0, 0, -1);
    cam.lookAt(0, bounds.minZ - 10, 0);
    // OrthographicCamera's left/right/top/bottom are in camera space: after lookAt down −Y with up −Z, camera x = world X, camera y = −world Z
    cam.left = bounds.minX; cam.right = bounds.maxX; cam.top = bounds.maxY; cam.bottom = bounds.minY;
    cam.updateProjectionMatrix();
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, cam);
    const bitmap = createImageBitmap(renderer.domElement);
    // put everything back, so the 3D view never draws a frame without the scan
    for (const [m, mat, geo] of swapped) {
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose();
      if (m.geometry !== geo) m.geometry.dispose();
      m.material = mat; m.geometry = geo;
    }
    holder.remove(group);
    if (parent) parent.add(group);
    return bitmap;
  };
  try {
    let image = await pass(false);
    if (meanBrightness(image) < 20) { image.close(); image = await pass(true); }
    return { image, bounds };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
/**
 * Scan material: the file's texture only, flat shaded, lit like the rest of the scene. Photogrammetry exports often
 * carry near-black vertex colors and odd Phong settings (the test scan's vertex colors average 4% gray), which
 * multiply the texture down to black, and many have no normals; neither is used here.
 */
function scanMaterial(T: typeof THREE, src: THREE.Material): THREE.MeshStandardMaterial {
  const map = (src as THREE.MeshPhongMaterial).map ?? null;
  if (map) map.colorSpace = T.SRGBColorSpace;
  const out = new T.MeshStandardMaterial({ map, color: map ? 0xffffff : 0xb8b2a6, flatShading: true, roughness: 1, metalness: 0, side: T.DoubleSide, vertexColors: false });
  out.name = src.name;
  src.dispose();
  return out;
}

const rot = (p: Vec2, deg: number): Vec2 => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }; };

/** Total meters per model unit. */
export const modelScale = (m: SiteModel) => m.unitsScale * m.scale;

/** Model-local plan point → plan. */
export function modelToPlan(m: SiteModel, p: Vec2): Vec2 {
  const s = modelScale(m), r = rot({ x: p.x * s, y: p.y * s }, m.rotationDeg);
  return { x: r.x + m.offset.x, y: r.y + m.offset.y };
}

/**
 * Placement that lays the model's footprint exactly over the background image: the image is an ortho render of the
 * model, so its top-left pixel is the model's (minX, maxY) corner and its width spans the model's width.
 * Returns null when there is no background. `ratioMismatch` is how far the image's aspect ratio is from the model's.
 */
export function matchToBackground(model: SiteModel, bounds: ModelBounds, bg: BackgroundImage, imgW: number, imgH: number): { placement: Pick<SiteModel, 'scale' | 'rotationDeg' | 'offset'>; ratioMismatch: number } | null {
  const w = bounds.maxX - bounds.minX, h = bounds.maxY - bounds.minY;
  if (!(w > 0) || !(h > 0) || !(imgW > 0) || !(imgH > 0)) return null;
  const total = (bg.transform.scale * imgW) / w;          // meters per model unit
  const ratioMismatch = Math.abs((imgW / imgH) / (w / h) - 1);
  const rotationDeg = bg.transform.rotationDeg;
  const corner = rot({ x: bounds.minX * total, y: bounds.maxY * total }, rotationDeg);
  const offset = { x: bg.transform.offset.x - corner.x, y: bg.transform.offset.y - corner.y };
  return { placement: { scale: total / model.unitsScale, rotationDeg, offset }, ratioMismatch };
}

export const hasModel = (p: Project) => !!p.model;

/** The scan as a ground: its height grid placed on the plan. */
export function scanGround(m: SiteModel | undefined, hf: Heightfield | null | undefined): Ground | null {
  if (!m || !hf) return null;
  return { hf, place: { offset: m.offset, rotationDeg: m.rotationDeg, scale: modelScale(m), elevationM: m.elevationM } };
}

/** Plan corners of a visible model's footprint (for camera framing); empty when there's no loaded, visible model. */
export function modelFootprint(m: SiteModel | undefined, b: ModelBounds | undefined): Vec2[] {
  if (!m || !m.visible || !b) return [];
  return [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }].map(p => modelToPlan(m, p));
}
