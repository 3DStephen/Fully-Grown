// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// 3D viewer (SPEC §13): the plan rendered with three.js on its ground (flat, the imported scan, or the hand-built
// terrain), clay or color look, sun light that follows the Sun tab's time scrubber, the sun heatmap projected onto
// whichever ground mesh is shown, orbit camera that remembers where it was, preset views and fly-to, trees draggable
// along the ground, path / terrain points draggable up and down.
// Plan-frame things are built inside one group rotated to three.js' Y-up world; the scan sits in the world directly.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { flyToSelection, useDisplayProject, useStore } from '../store';
import { AxisGizmo, updateAxisGizmo } from './AxisGizmo';
import { HeatLegend } from './HeatLegend';
import type { AnyObject, Area, Id, Plant, PlantingZone, Project, SiteModel, Structure, TerrainFace, Trellis, Vec2, WalkPath } from '../types';
import { SPECIES_MAP } from '../data';
import { DEFAULTS } from '../lib/config';
import { flattenPath, translatePath } from '../lib/geometry';
import { canopyEllipsoid } from '../lib/plants';
import { resolvedStyle, findObject } from '../lib/factory';
import { postPositions } from '../lib/trellis';
import {
  CLAY, drapeLine, drapePolygon, labelFade, objectFocus, pathRibbon, stairSteps, planToWorld, presetCamera, sceneBounds, sceneSun,
  terrainMesh, trellisBoxes, worldToPlan, type ShadeMode,
} from '../lib/scene3d';
import { toFt } from '../lib/units';
import { modelFootprint, modelScale } from '../lib/model';
import { groundAt, pathProfile, plantBase, structureBase, trellisZ, triangulate, zoneAnchorZ, zoneOutline, zoneSurface, outline3D, type Ground } from '../lib/ground';
import { coincidentTerrainPoints, setTerrainZ } from '../lib/terrain';
import { rampColor } from './Canvas';
import { nearestCanopyDir } from '../lib/sun/canopy';
import { useSplatCovered } from './splatLibrary';
import { CreatePicture, PictureTaker } from './PictureTaker';

const PLAN_ROT: [number, number, number] = [-Math.PI / 2, 0, 0];  // plan (x, y, z) → world (x, z, −y)

const shapeOf = (pts: Vec2[]) => new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y)));
/** Geometry built once per input and disposed when it changes. */
// loaded only when Plant models is switched on: it pulls in the splat renderer (@sparkjsdev/spark)
const SplatPlants = lazy(() => import('./SplatPlants').then(m => ({ default: m.SplatPlants })));

function useGeometry<T extends THREE.BufferGeometry>(make: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const g = useMemo(make, deps);
  useEffect(() => () => g.dispose(), [g]);
  return g;
}
const fromPositions = (pos: Float32Array) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
};
const isSel = (sel: Id[], id: Id) => sel.includes(id);
const emissive = (on: boolean) => ({ emissive: on ? CLAY.selected : '#000000', emissiveIntensity: on ? 0.45 : 0 });
/** Material props for an object's own opacity (Display → Opacity). */
const see = (o: { opacity?: number }, base = 1) => {
  const op = (o.opacity ?? 1) * base;
  return { transparent: op < 1, opacity: op, depthWrite: op >= 1 };
};
const casts = (o: { castShadow?: boolean }) => o.castShadow !== false;

/** Select on click; ignore clicks that were really orbit drags. */
function useSelect() {
  return (id: Id) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 4) return;
    useStore.setState(st => ({ selection: e.shiftKey ? (st.selection.includes(id) ? st.selection.filter(x => x !== id) : [...st.selection, id]) : [id], selAnchor: null }));
  };
}
const flyTo = (id: Id) => (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); useStore.setState(st => ({ selection: [id], flyRequest: { id, n: st.flyRequest.n + 1 } })); };

/** The orbit controls, shared so drags can pause orbiting. */
let orbit: OrbitControlsImpl | null = null;
const snapTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

/**
 * Select and move, the same as the Plan view (DESIGN.md §5): pressing an unselected object selects it (Shift adds);
 * dragging a selected object moves the whole selection along a level plane at the point you grabbed. Trees land on the
 * snap grid; shapes move by whole snap steps. One undo step per drag.
 */
function useMove(id: Id, movable = true) {
  const drag = useRef<{ plane: THREE.Plane; start: Vec2; orig: Map<Id, { pos?: Vec2; path?: import('../types').PenPath }> } | null>(null);
  const planeHit = (ray: THREE.Ray, plane: THREE.Plane): Vec2 | null => { const v = new THREE.Vector3(); return ray.intersectPlane(plane, v) ? worldToPlan(v.x, v.y, v.z) : null; };
  return {
    onPointerDown: (ev: ThreeEvent<PointerEvent>) => {
      ev.stopPropagation();
      const st = useStore.getState();
      if (ev.shiftKey) { useStore.setState({ selection: st.selection.includes(id) ? st.selection.filter(x => x !== id) : [...st.selection, id], selAnchor: null }); return; }
      if (!st.selection.includes(id)) { useStore.setState({ selection: [id], selAnchor: null }); return; }
      const previewing = st.opt.preview >= 0 && !!st.opt.layouts;
      if (!movable || st.tool !== 'select' || previewing || ev.button !== 0) return;
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -ev.point.y);
      const start = planeHit(ev.ray, plane);
      if (!start) return;
      const orig = new Map<Id, { pos?: Vec2; path?: import('../types').PenPath }>();
      for (const x of st.selection) { const o = findObject(st.project, x); if (o) orig.set(x, o.kind === 'plant' ? { pos: o.pos } : { path: o.path }); }
      drag.current = { plane, start, orig };
      (ev.target as Element).setPointerCapture(ev.pointerId);
      if (orbit) orbit.enabled = false;
    },
    onPointerMove: (ev: ThreeEvent<PointerEvent>) => {
      const d = drag.current;
      if (!d) return;
      const w = planeHit(ev.ray, d.plane);
      if (!w) return;
      const st = useStore.getState();
      const step = st.project.settings.snapToGrid ? st.project.settings.snapStepM ?? DEFAULTS.snapStepM : 0;
      const onlyPlants = [...d.orig.values()].every(o => o.pos);
      let delta = { x: w.x - d.start.x, y: w.y - d.start.y };
      if (!onlyPlants) delta = { x: snapTo(delta.x, step), y: snapTo(delta.y, step) };
      if (!st.dragging) { st.checkpoint(); useStore.setState({ dragging: true }); }
      st.update(pr => {
        for (const [oid, o] of d.orig) {
          const t = findObject(pr as Project, oid);
          if (!t) continue;
          if (t.kind === 'plant' && o.pos) t.pos = onlyPlants ? { x: snapTo(o.pos.x + delta.x, step), y: snapTo(o.pos.y + delta.y, step) } : { x: o.pos.x + delta.x, y: o.pos.y + delta.y };
          else if (t.kind !== 'plant' && o.path) t.path = translatePath(o.path, delta);
        }
      }, { history: false });
    },
    onPointerUp: (ev: ThreeEvent<PointerEvent>) => {
      if (!drag.current) return;
      (ev.target as Element).releasePointerCapture(ev.pointerId);
      drag.current = null;
      if (orbit) orbit.enabled = true;
      useStore.setState({ dragging: false });
    },
    onClick: (ev: ThreeEvent<MouseEvent>) => ev.stopPropagation(),
    onDoubleClick: flyTo(id),
  };
}

// ---------- labels ----------
/** Text drawn to a small canvas and shown as a screen-sized sprite (no DOM, no font download). */
function labelTexture(text: string, dark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas'), ctx = c.getContext('2d')!;
  const font = '600 22px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 24, h = 34;
  c.width = w; c.height = h;
  ctx.font = font; ctx.textBaseline = 'middle';
  ctx.fillStyle = dark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.roundRect(0, 0, w, h, 6); ctx.fill();
  ctx.fillStyle = dark ? '#fff' : '#222';
  ctx.fillText(text, 12, h / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function Label({ text, position, dark = false }: { text: string; position: [number, number, number]; dark?: boolean }) {
  const size = useThree(st => st.size);
  const tex = useMemo(() => labelTexture(text, dark), [text, dark]);
  useEffect(() => () => tex.dispose(), [tex]);
  const ref = useRef<THREE.Sprite>(null);
  const world = useMemo(() => new THREE.Vector3(), []);
  const img = tex.image as HTMLCanvasElement;
  const h = 0.024, aspect = (img.width / img.height) * (size.height / size.width); // h: fraction of the viewport height
  useFrame(({ camera }) => {
    const sp = ref.current;
    if (!sp) return;
    sp.getWorldPosition(world);
    const { k, opacity } = labelFade(camera.position.distanceTo(world));
    sp.visible = opacity > 0.01;
    sp.scale.set(h * aspect * k, h * k, 1);
    (sp.material as THREE.SpriteMaterial).opacity = opacity;
  });
  return (
    <sprite ref={ref} position={position} scale={[h * aspect, h, 1]} renderOrder={10}>
      <spriteMaterial map={tex} transparent depthTest={false} sizeAttenuation={false} />
    </sprite>
  );
}

// ---------- heatmap projected from above ----------
/** The sun heatmap as a texture plus its plan rectangle. */
function useHeatTexture(): { tex: THREE.DataTexture; zTex: THREE.DataTexture | null; minX: number; minY: number; w: number; h: number } | null {
  const sun = useStore(s => s.sun);
  const show = useStore(s => s.showHeatmap);
  const v = useMemo(() => {
    if (!sun || !show) return null;
    const data = new Uint8Array(sun.nx * sun.ny * 4);
    const max = Math.max(1, Math.ceil(sun.maxHours));
    const values = sun.groundGrid ?? sun.grid; // the ground under trees shows their shade; canopies are colored on the trees
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (Number.isNaN(v)) continue;
      const [r, g, b] = rampColor(v / max);
      data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, sun.nx, sun.ny, THREE.RGBAFormat);
    tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
    // the garden area's own height per cell: the map is only drawn on surfaces near it (see useHeatMaterial)
    let zTex: THREE.DataTexture | null = null;
    if (sun.groundZ) {
      zTex = new THREE.DataTexture(Float32Array.from(sun.groundZ), sun.nx, sun.ny, THREE.RedFormat, THREE.FloatType);
      zTex.magFilter = THREE.NearestFilter; zTex.minFilter = THREE.NearestFilter; zTex.needsUpdate = true;
    }
    return { tex, zTex, minX: sun.minX, minY: sun.minY, w: sun.nx * sun.cell, h: sun.ny * sun.cell };
  }, [sun, show]);
  useEffect(() => () => { v?.tex.dispose(); v?.zTex?.dispose(); }, [v]);
  return v;
}
/** Overlay material: colors any surface by the heatmap cell straight above/below it (plan x, y from world position). */
function useHeatMaterial(): THREE.ShaderMaterial | null {
  const heat = useHeatTexture();
  const opacity = useStore(s => s.heatmapOpacity);
  const mat = useMemo(() => heat && new THREE.ShaderMaterial({
    uniforms: {
      map: { value: heat.tex }, zmap: { value: heat.zTex }, useZ: { value: heat.zTex ? 1 : 0 }, reachUp: { value: DEFAULTS.heatReachUpM }, reachDown: { value: DEFAULTS.heatReachDownM },
      rect: { value: new THREE.Vector4(heat.minX, heat.minY, heat.w, heat.h) }, opacity: { value: opacity },
    },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D map; uniform sampler2D zmap; uniform float useZ; uniform float reachUp; uniform float reachDown; uniform vec4 rect; uniform float opacity; varying vec3 vW;
      void main() { vec2 uv = vec2((vW.x - rect.x) / rect.z, (-vW.z - rect.y) / rect.w);
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) discard;
        vec4 c = texture2D(map, uv); if (c.a < 0.5) discard;
        // only surfaces within 1 ft above or 4 ft below the garden area there: no map on a roof or a canopy overhead
        if (useZ > 0.5) { float dz = vW.y - texture2D(zmap, uv).r; if (dz > reachUp || dz < -reachDown) discard; }
        gl_FragColor = vec4(c.rgb, opacity); }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
  }), [heat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mat) mat.uniforms.opacity.value = opacity; }, [mat, opacity]);
  useEffect(() => () => mat?.dispose(), [mat]);
  return mat;
}

// ---------- background photo texture (shared by the flat ground plane and the terrain mesh) ----------
const MAX_BG_PX = 4096; // the ortho image can be 10k+ px wide; the ground doesn't need more than this in 3D
function useBackgroundTexture(): { t: THREE.Texture; w: number; h: number } | null {
  const blob = useStore(s => s.bgBlob);
  const [tex, setTex] = useState<{ t: THREE.Texture; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!blob) { setTex(null); return; }
    let live = true, made: THREE.Texture | null = null;
    void createImageBitmap(blob).then(async full => {
      const k = Math.min(1, MAX_BG_PX / Math.max(full.width, full.height));
      const bmp = k < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k) }) : full;
      if (!live) return;
      made = new THREE.Texture(bmp);
      made.colorSpace = THREE.SRGBColorSpace; made.anisotropy = 8;
      made.flipY = false; // ImageBitmap uploads ignore flipY anyway: v = 0 is the image's top row (UVs below account for it)
      made.needsUpdate = true;
      setTex({ t: made, w: full.width, h: full.height });
    });
    return () => { live = false; made?.dispose(); };
  }, [blob]);
  return tex;
}
/** UVs that put the background photo where it sits on the 2D plan (plan = offset + scale·R(rot)·(u, −v); v = 0 top). */
function backgroundUVs(pos: Float32Array, bg: NonNullable<Project['background']>, w: number, h: number): Float32Array {
  const { scale, rotationDeg, offset } = bg.transform, a = (-rotationDeg * Math.PI) / 180;
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
    const dx = (pos[i] - offset.x) / scale, dy = (pos[i + 1] - offset.y) / scale;
    const u = dx * Math.cos(a) - dy * Math.sin(a), v = -(dx * Math.sin(a) + dy * Math.cos(a));
    uv[j] = u / w; uv[j + 1] = v / h;
  }
  return uv;
}

// ---------- ground meshes ----------
function useGroundTexture(gridSpacing: number, show: boolean): THREE.CanvasTexture | null {
  const tex = useMemo(() => {
    if (!show) return null;
    const n = Math.max(1, Math.round(gridSpacing / DEFAULTS.minorGridM)), px = 64, size = n * px;
    const c = document.createElement('canvas'), ctx = c.getContext('2d')!;
    c.width = size; c.height = size;
    ctx.fillStyle = CLAY.ground; ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#ddd9d0'; ctx.lineWidth = 1;
    for (let i = 1; i < n; i++) { ctx.beginPath(); ctx.moveTo(i * px, 0); ctx.lineTo(i * px, size); ctx.moveTo(0, i * px); ctx.lineTo(size, i * px); ctx.stroke(); }
    ctx.strokeStyle = '#bfb9ae'; ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, size, size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [gridSpacing, show]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

/** Flat ground at z = 0 with the grid (and the background photo on top). Shown when the view has no ground mesh. */
function FlatGround({ b, heat }: { b: ReturnType<typeof sceneBounds>; heat: THREE.ShaderMaterial | null }) {
  const gridSpacing = useStore(s => s.project.settings.gridSpacingM);
  const showGrid = useStore(s => s.showGrid);
  const tex = useGroundTexture(gridSpacing, showGrid);
  const size = b.radius * 8;
  useEffect(() => {
    if (!tex) return;
    tex.repeat.set(size / gridSpacing, size / gridSpacing);
    tex.offset.set((b.cx - size / 2) / gridSpacing, (b.cy - size / 2) / gridSpacing);
    tex.needsUpdate = true;
  }, [tex, size, gridSpacing, b.cx, b.cy]);
  const geom = useGeometry(() => new THREE.PlaneGeometry(size, size), [size]);
  return (
    <group position={[b.cx, b.cy, 0]}>
      <mesh geometry={geom} receiveShadow>
        <meshStandardMaterial key={tex ? 'grid' : 'plain'} color={tex ? '#ffffff' : CLAY.ground} map={tex} />
      </mesh>
      {heat && <mesh geometry={geom} material={heat} renderOrder={5} />}
    </group>
  );
}
/** The background photo lying flat on the ground plane. */
function BackgroundPlane() {
  const bg = useStore(s => s.project.background);
  const show = useStore(s => s.showBackground);
  const tex = useBackgroundTexture();
  const geom = useGeometry(() => {
    if (!bg || !tex) return new THREE.BufferGeometry();
    const { scale, rotationDeg, offset } = bg.transform, a = (rotationDeg * Math.PI) / 180;
    const corner = (u: number, v: number) => ({ x: offset.x + scale * (u * Math.cos(a) + v * Math.sin(a)), y: offset.y + scale * (u * Math.sin(a) - v * Math.cos(a)) });
    const c = [corner(0, 0), corner(tex.w, 0), corner(tex.w, tex.h), corner(0, tex.h)];
    const pos = Float32Array.from([c[0], c[3], c[1], c[1], c[3], c[2]].flatMap(p => [p.x, p.y, 0.003]));
    const g = fromPositions(pos);
    g.setAttribute('uv', new THREE.BufferAttribute(backgroundUVs(pos, bg, tex.w, tex.h), 2));
    return g;
  }, [bg?.transform, tex]);
  if (!bg || !bg.visible || !show || !tex) return null;
  return (
    <mesh geometry={geom} receiveShadow>
      <meshStandardMaterial map={tex.t} transparent opacity={bg.opacity} polygonOffset polygonOffsetFactor={-0.5} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** The hand-built terrain (3D Terrain view): faceted faces, the background photo draped on them (color mode). */
function TerrainMesh({ faces, shade, selection, heat }: { faces: TerrainFace[]; shade: ShadeMode; selection: Id[]; heat: THREE.ShaderMaterial | null }) {
  const bgVisible = useStore(s => s.showBackground && !!s.project.background?.visible);
  const tex = useBackgroundTexture();
  return <>
    {faces.filter(f => !f.hidden3d).map(f => <TerrainFaceMesh key={f.id} f={f} shade={shade} sel={isSel(selection, f.id)} tex={bgVisible ? tex : null} heat={heat} />)}
  </>;
}
function TerrainFaceMesh({ f, shade, sel, tex, heat }: { f: TerrainFace; shade: ShadeMode; sel: boolean; tex: { t: THREE.Texture; w: number; h: number } | null; heat: THREE.ShaderMaterial | null }) {
  const move = useMove(f.id, false); // ground shapes are what you orbit over: they reshape by their points only
  const bg = useStore(s => s.project.background);
  const geom = useGeometry(() => {
    const pos = terrainMesh([f]);
    const g = fromPositions(pos);
    if (tex && bg) g.setAttribute('uv', new THREE.BufferAttribute(backgroundUVs(pos, bg, tex.w, tex.h), 2));
    return g;
  }, [f.path, tex, bg?.transform]);
  const edges = useMemo(() => { const o = flattenPath(f.path); return [...o, o[0]]; }, [f.path]);
  const zOf = (p: Vec2) => {
    // edge points: nearest anchor's z along the outline (terrainOutline interpolates; anchors are what you edit)
    let best = 0, bd = Infinity;
    for (const a of f.path.anchors) { const d = Math.hypot(a.p.x - p.x, a.p.y - p.y); if (d < bd) { bd = d; best = a.z ?? 0; } }
    return best;
  };
  const useMap = shade === 'color' && tex;
  return (
    <group {...move}>
      <mesh geometry={geom} receiveShadow castShadow userData={{ snapTarget: true }}>
        <meshStandardMaterial color={shade === 'clay' || useMap ? CLAY.ground : f.style.fillColor ?? '#c9b99a'} flatShading side={THREE.DoubleSide} {...see(f)} {...emissive(sel)} />
      </mesh>
      {/* the photo as a see-through layer: beyond its edges (transparent pixels) the plain ground shows */}
      {useMap && <mesh geometry={geom} receiveShadow renderOrder={1}>
        <meshStandardMaterial map={tex!.t} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} side={THREE.DoubleSide} opacity={f.opacity ?? 1} />
      </mesh>}
      {heat && <mesh geometry={geom} material={heat} renderOrder={5} />}
      <Line points={edges.map(p => [p.x, p.y, zOf(p) + 0.02] as [number, number, number])} color={sel ? CLAY.selected : '#7a6a4c'} lineWidth={sel ? 2.5 : 1} transparent opacity={0.8} />
    </group>
  );
}

const clayMaterial = new THREE.MeshStandardMaterial({ color: '#d2cbbd', flatShading: true, roughness: 1, side: THREE.DoubleSide });
/** The imported scan, placed per SiteModel. Sits in the Y-up world frame (loaders already give Y-up). */
function SiteModelMesh({ m, shade, heat }: { m: SiteModel; shade: ShadeMode; heat: THREE.ShaderMaterial | null }) {
  const obj = useStore(s => s.modelObj);
  const group = obj?.group;
  useEffect(() => {
    if (!group) return;
    group.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.heatOverlay) return;
      if (!mesh.userData.origMaterial) mesh.userData.origMaterial = mesh.material;
      const orig = mesh.userData.origMaterial as THREE.Material | THREE.Material[];
      if (shade === 'clay') mesh.material = clayMaterial;
      else {
        mesh.material = orig;
        for (const mat of Array.isArray(orig) ? orig : [orig]) { mat.transparent = m.opacity < 1; mat.opacity = m.opacity; mat.depthWrite = m.opacity >= 1; mat.needsUpdate = true; }
      }
      mesh.castShadow = m.castShadows; mesh.receiveShadow = true;
      mesh.userData.snapTarget = true; // point handles snap to the faces the camera sees
    });
  }, [group, shade, m.opacity, m.castShadows]);
  // heatmap: an overlay child on every scan mesh, sharing its geometry
  useEffect(() => {
    if (!group || !heat) return;
    const added: THREE.Mesh[] = [];
    group.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.heatOverlay) return;
      const ov = new THREE.Mesh(mesh.geometry, heat);
      ov.userData.heatOverlay = true; ov.renderOrder = 5; ov.raycast = () => undefined;
      added.push(ov);
    });
    // add after traversal (adding children while traversing would visit them)
    let i = 0;
    group.traverse(o => { const mesh = o as THREE.Mesh; if (mesh.isMesh && !mesh.userData.heatOverlay && i < added.length) mesh.add(added[i++]); });
    return () => { for (const ov of added) ov.removeFromParent(); };
  }, [group, heat]);
  if (!group || !m.visible) return null;
  const s = modelScale(m);
  return (
    <group position={planToWorld(m.offset.x, m.offset.y, m.elevationM)} rotation={[0, (m.rotationDeg * Math.PI) / 180, 0]} scale={[s, s, s]}>
      <primitive object={group} />
    </group>
  );
}

// ---------- flat things draped on the ground ----------
function AreaMesh({ a, shade, sel, ground, dim }: { a: Area; shade: ShadeMode; sel: boolean; ground: Ground | null; dim: number }) {
  // default: a straight-edged surface through the points (heights snapped in 3D, else the ground under each point); "follow" drapes it
  const geom = useGeometry(() => {
    if (a.conformToModel) return fromPositions(drapePolygon(flattenPath(a.path), ground, 0.04));
    const o = outline3D(a.path, p => zoneAnchorZ(p, ground));
    const out: number[] = [];
    for (const i of triangulate(o)) out.push(o[i].x, o[i].y, o[i].z + 0.04);
    return fromPositions(Float32Array.from(out));
  }, [a.path, a.conformToModel, ground]);
  const st = resolvedStyle(a);
  const move = useMove(a.id);
  const base = shade === 'color' ? Math.max(0.2, st.fillOpacity) * dim : dim;
  return (
    <mesh geometry={geom} receiveShadow {...move}>
      <meshStandardMaterial color={shade === 'clay' ? CLAY.shape : st.fill} polygonOffset polygonOffsetFactor={-1} side={THREE.DoubleSide} {...see(a, base)} {...emissive(sel)} />
    </mesh>
  );
}

function PathMesh({ w, shade, sel, ground, dim }: { w: WalkPath; shade: ShadeMode; sel: boolean; ground: Ground | null; dim: number }) {
  const stairs = w.pathStyle === 'stairs';
  const geom = useGeometry(() => fromPositions(stairs ? stairSteps(w, ground, 0.02) : pathRibbon(w, ground, 0.06)), [w.path, w.widthM, ground, stairs]);
  const st = resolvedStyle(w);
  const move = useMove(w.id);
  return (
    <mesh geometry={geom} receiveShadow castShadow={stairs} {...move}>
      <meshStandardMaterial color={shade === 'clay' ? CLAY.shape : st.fill} polygonOffset polygonOffsetFactor={-2} side={THREE.DoubleSide} {...see(w, dim)} {...emissive(sel)} />
    </mesh>
  );
}

function ZoneLine({ z, shade, sel, ground }: { z: PlantingZone; shade: ShadeMode; sel: boolean; ground: Ground | null }) {
  // default: straight lines between the points (their heights snapped to the model); "follow the model" drapes it on the surface
  const points = useMemo<[number, number, number][]>(() => {
    if (z.conformToModel) { const pts = flattenPath(z.path); return drapeLine([...pts, pts[0]].filter(Boolean), ground, 0.08); }
    const o = zoneOutline(z, ground);
    return [...o, ...o.slice(0, 1)].map(q => [q.x, q.y, q.z + 0.08]);
  }, [z.path, z.conformToModel, ground]);
  const move = useMove(z.id);
  if (points.length < 4) return null;
  const st = resolvedStyle(z);
  return <Line points={points} color={sel ? CLAY.selected : shade === 'clay' ? CLAY.zoneLine : st.stroke} lineWidth={sel ? 4 : 2} transparent={(z.opacity ?? 1) < 1} opacity={z.opacity ?? 1} {...move} />;
}

// ---------- solids ----------
function StructureMesh({ s, shade, sel, labels, ground }: { s: Structure; shade: ShadeMode; sel: boolean; labels: boolean; ground: Ground | null }) {
  const pts = flattenPath(s.path);
  const geom = useGeometry(() => new THREE.ExtrudeGeometry(shapeOf(pts), { depth: Math.max(0.05, s.heightM), bevelEnabled: false }), [s.path, s.heightM]);
  const move = useMove(s.id);
  if (pts.length < 3) return null;
  const base = structureBase(s, ground);
  const c = pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, y: acc.y + p.y / pts.length }), { x: 0, y: 0 });
  return (
    <group position={[0, 0, base]}>
      <mesh geometry={geom} castShadow={casts(s)} receiveShadow {...move}>
        <meshStandardMaterial color={shade === 'clay' ? CLAY.structure : s.style.fillColor ?? '#9aa5b1'} flatShading {...see(s)} {...emissive(sel)} />
      </mesh>
      {labels && <Label text={s.label} position={[c.x, c.y, s.heightM + 0.4]} />}
    </group>
  );
}

function TrellisMesh({ t, shade, sel, month, ground }: { t: Trellis; shade: ShadeMode; sel: boolean; month: number; ground: Ground | null }) {
  const foliage = useGeometry(() => fromPositions(trellisBoxes(t, flattenPath(t.path), ground, DEFAULTS.trellisSegmentM, DEFAULTS.trellisFoliageBottomM)), [t.path, t.foliageHalfWidthM, t.heightM, t.elevationOffsetM, ground]);
  const posts = useMemo(() => postPositions(t, DEFAULTS.trellisPostMaxGapM).map(p => ({ p, z: trellisZ(t, ground, p) })), [t, ground]);
  const grape = SPECIES_MAP[t.species];
  const leafOff = !!grape?.deciduous && grape.leafOffMonths.includes(month);
  const move = useMove(t.id);
  const color = shade === 'clay' ? CLAY.foliage : t.style.fillColor ?? grape?.color ?? '#6f8f3f';
  return (
    <group {...move}>
      <mesh geometry={foliage} castShadow={!leafOff && casts(t)} receiveShadow>
        <meshStandardMaterial color={color} flatShading {...see(t, leafOff ? 0.3 : 1)} {...emissive(sel)} />
      </mesh>
      {posts.map(({ p, z }, i) => (
        <mesh key={i} position={[p.x, p.y, z + t.heightM / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow={casts(t)}>
          <cylinderGeometry args={[0.04, 0.04, t.heightM, 6]} />
          <meshStandardMaterial color={shade === 'clay' ? CLAY.post : '#7A5230'} flatShading {...see(t)} />
        </mesh>
      ))}
      {posts.length > 1 && <Line points={posts.map(({ p, z }) => [p.x, p.y, z + t.heightM] as [number, number, number])} color="#555555" lineWidth={1} />}
    </group>
  );
}

/** A tree: trunk cylinder (reaching into the canopy) + faceted canopy ellipsoid, standing on the ground.
 *  An already-selected tree drags along the ground with the Select tool. */
function PlantMesh({ p, shade, sel, month, labels, ground, ghost = false }: { p: Plant; shade: ShadeMode; sel: boolean; month: number; labels: boolean; ground: Ground | null; ghost?: boolean }) {
  const sp = SPECIES_MAP[p.speciesId];
  const move = useMove(p.id);
  const sun = useStore(s => s.sun), showHeat = useStore(s => s.showHeatmap);
  const hours = showHeat ? sun?.canopyHours?.[p.id] : undefined;
  // Sun Map on: every facet of the canopy gets its own heat color (average direct sun on that part of the surface)
  const heatGeo = useMemo(() => {
    if (!hours || !sun) return null;
    const g = new THREE.IcosahedronGeometry(1, 1);
    const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3), max = Math.max(1, Math.ceil(sun.maxHours));
    for (let f = 0; f < pos.count; f += 3) {
      // facet center on the unit sphere (the mesh is scaled by a, a, b, so its local axes are plan x, y, z)
      const cx = (pos.getX(f) + pos.getX(f + 1) + pos.getX(f + 2)) / 3, cy = (pos.getY(f) + pos.getY(f + 1) + pos.getY(f + 2)) / 3, cz = (pos.getZ(f) + pos.getZ(f + 1) + pos.getZ(f + 2)) / 3;
      const [r, gg, b] = rampColor(hours[nearestCanopyDir(cx, cy, cz)] / max);
      for (let k = 0; k < 3; k++) { col[(f + k) * 3] = r / 255; col[(f + k) * 3 + 1] = gg / 255; col[(f + k) * 3 + 2] = b / 255; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [hours, sun]);
  useEffect(() => () => heatGeo?.dispose(), [heatGeo]);
  if (!sp) return null;
  const base = plantBase(p, ground);
  const e = canopyEllipsoid(p, sp, base);
  const leafOff = sp.deciduous && sp.leafOffMonths.includes(month);
  const color = p.ignoreRules ? CLAY.existing : shade === 'clay' ? CLAY.foliage : resolvedStyle(p, sp.color).fill;
  // trunk runs up into the middle of the canopy: the faceted ball's lowest faces sit above the true ellipsoid bottom
  const trunkTop = base + sp.trunkHeightM + e.b * DEFAULTS.trunkIntoCanopy;
  return (
    <group {...move}>
      <mesh position={[e.cx, e.cy, (base + trunkTop) / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow={casts(p)}>
        <cylinderGeometry args={[DEFAULTS.trunkRadiusM, DEFAULTS.trunkRadiusM * 1.3, Math.max(0.05, trunkTop - base), 8]} />
        <meshStandardMaterial color={shade === 'clay' ? CLAY.trunk : '#7a5a3a'} flatShading {...see(p, ghost ? 0 : 1)} />
      </mesh>
      <mesh position={[e.cx, e.cy, e.cz]} scale={[e.a, e.a, e.b]} castShadow={!leafOff && casts(p)} receiveShadow geometry={heatGeo ?? undefined}>
        {!heatGeo && <icosahedronGeometry args={[1, 1]} />}
        {heatGeo
          ? <meshBasicMaterial vertexColors {...see(p, leafOff ? 0.5 : 1)} />
          : <meshStandardMaterial color={color} flatShading {...see(p, ghost ? (sel ? 0.25 : 0) : leafOff ? 0.35 : 1)} {...emissive(sel)} />}
      </mesh>
      {labels && <Label text={p.label} position={[e.cx, e.cy, e.cz + e.b + 0.4]} dark={!!p.ignoreRules} />}
    </group>
  );
}

// ---------- point handles ----------
type Shape = Exclude<AnyObject, Plant>;
/** Height of each point of a shape as drawn in 3D. */
function pointHeights(o: Shape, ground: Ground | null): number[] {
  switch (o.kind) {
    case 'terrain': return o.path.anchors.map(a => a.z ?? 0);
    case 'path': {
      const prof = pathProfile(o, ground, 0.3);
      return o.path.anchors.map(a => a.z ?? (prof.find(q => Math.hypot(q.p.x - a.p.x, q.p.y - a.p.y) < 1e-6)?.z ?? groundAt(ground, a.p)));
    }
    case 'trellis': return o.path.anchors.map(a => trellisZ(o, ground, a.p));
    case 'structure': { const b = structureBase(o, ground); return o.path.anchors.map(() => b); }
    case 'zone': case 'area': return o.path.anchors.map(a => (o.conformToModel ? groundAt(ground, a.p) : a.z ?? groundAt(ground, a.p)) + 0.08);
  }
}
/** Where along a plan axis through `origin` the pointer ray comes closest (metres from origin); null when the ray is parallel. */
function axisParam(ray: THREE.Ray, origin: THREE.Vector3, axis: 'x' | 'y'): number | null {
  const u = axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1); // plan y is world -z
  const w = new THREE.Vector3().subVectors(origin, ray.origin);
  const b = u.dot(ray.direction), d = u.dot(w), e = ray.direction.dot(w);
  const den = 1 - b * b;
  if (den < 1e-6) return null;
  return (b * e - d) / den;
}
/**
 * Round handles on the selected shape's points, like the Plan view: drag one to move the point across the ground.
 * Path and ground-shape points also have a small arrow above them: drag it to raise or lower the point.
 */
function PointHandles({ o, ground }: { o: Shape; ground: Ground | null }) {
  const camera = useThree(s => s.camera);
  const scene = useThree(s => s.scene);
  const selAnchor = useStore(s => s.selAnchor);
  const drag = useRef<{ index: number; plane: THREE.Plane; at: Vec2; vertical: boolean; axis?: 'x' | 'y'; t0?: number; welded: { id: Id; index: number }[]; targets: THREE.Object3D[]; surf: (x: number, y: number) => number; last: number } | null>(null);
  const raycaster = useRef(new THREE.Raycaster());
  const refs = useRef<(THREE.Object3D | null)[]>([]);
  const zs = pointHeights(o, ground);
  const canLift = o.kind === 'terrain' || o.kind === 'path' || ((o.kind === 'zone' || o.kind === 'area') && !o.conformToModel);
  const liftOffset = o.kind === 'zone' || o.kind === 'area' ? 0.08 : 0; // zone/area outlines are drawn 8 cm above their stored height
  useFrame(() => {
    refs.current.forEach(m => { if (m) { const wp = m.getWorldPosition(new THREE.Vector3()); m.scale.setScalar(camera.position.distanceTo(wp) * 0.011); } });
  });
  const down = (i: number, vertical: boolean, axis?: 'x' | 'y') => (ev: ThreeEvent<PointerEvent>) => {
    ev.stopPropagation();
    if (ev.button !== 0) return;
    useStore.setState({ selAnchor: { id: o.id, index: i } });
    const a = o.path.anchors[i];
    const wp = new THREE.Vector3(...planToWorld(a.p.x, a.p.y, zs[i]));
    let plane: THREE.Plane;
    if (vertical) {
      const n = new THREE.Vector3().subVectors(camera.position, wp).setY(0);
      if (n.lengthSq() < 1e-9) n.set(0, 0, 1);
      plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), wp);
    } else plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -wp.y);
    const st = useStore.getState();
    const welded = o.kind === 'terrain' ? coincidentTerrainPoints(st.project, a.p) : [{ id: o.id, index: i }];
    // faces a point can snap to: the scan and the terrain mesh, as the camera sees them (not from above)
    const targets: THREE.Object3D[] = [];
    if (o.kind !== 'terrain') scene.traverse(m => { if ((m as THREE.Mesh).isMesh && m.userData.snapTarget) targets.push(m); });
    const t0 = axis ? axisParam(ev.ray, wp, axis) ?? undefined : undefined;
    const surf = zoneSurface([...st.project.zones, ...st.project.areas], ground);
    drag.current = { index: i, plane, at: { ...a.p }, vertical, axis, t0, welded, targets, surf, last: 0 };
    (ev.target as Element).setPointerCapture(ev.pointerId);
    if (orbit) orbit.enabled = false;
  };
  const move = (ev: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    const v = new THREE.Vector3();
    if (!d.axis && !ev.ray.intersectPlane(d.plane, v)) return;
    const st = useStore.getState();
    if (!st.dragging) { st.checkpoint(); useStore.setState({ dragging: true }); }
    if (d.axis) {
      // fine-tune along one plan axis: the point under the cursor, projected onto that axis line; 1 cm steps, 1 mm with Shift
      const wp = new THREE.Vector3(...planToWorld(d.at.x, d.at.y, zs[d.index]));
      const t = axisParam(ev.ray, wp, d.axis);
      if (t === null || d.t0 == null) return;
      const q = ev.shiftKey ? 0.001 : 0.01;
      const delta = Math.round((t - d.t0) / q) * q;
      const np = d.axis === 'x' ? { x: d.at.x + delta, y: d.at.y } : { x: d.at.x, y: d.at.y + delta };
      st.update(p => {
        for (const w of d.welded) {
          const t2 = findObject(p as Project, w.id);
          if (!t2 || t2.kind === 'plant') continue;
          const an = t2.path.anchors[w.index];
          const dx = np.x - an.p.x, dy = np.y - an.p.y;
          an.p = np;
          if (an.in) an.in = { x: an.in.x + dx, y: an.in.y + dy };
          if (an.out) an.out = { x: an.out.x + dx, y: an.out.y + dy };
        }
      }, { history: false });
      return;
    }
    if (d.vertical) {
      const z = Math.round((v.y - liftOffset) / 0.01) * 0.01; // world y = plan z, 1 cm steps
      st.update(p => {
        if (o.kind === 'terrain') setTerrainZ(p as Project, d.at, z);
        else { const t = findObject(p as Project, o.id); if (t && (t.kind === 'path' || t.kind === 'zone' || t.kind === 'area')) t.path.anchors[d.index].z = z; }
      }, { history: false });
      return;
    }
    // snap to the first face under the pointer, seen from the camera (so a point can go under an eave); no face: the level plane
    let hit: THREE.Vector3 | null = null;
    if (d.targets.length) {
      const now = performance.now();
      if (now - d.last < 30) return; // a 250k-triangle scan is slow to ray-test; ~30 updates a second is plenty
      d.last = now;
      raycaster.current.ray.copy(ev.ray);
      raycaster.current.far = Infinity;
      // first face the camera sees, skipping ones well above the garden area they are over (a scanned canopy or roof)
      for (const h of raycaster.current.intersectObjects(d.targets, false)) {
        const hp = worldToPlan(h.point.x, h.point.y, h.point.z), sz = d.surf(hp.x, hp.y);
        if (!Number.isNaN(sz) && h.point.y > sz + DEFAULTS.snapAboveAreaM) continue;
        hit = h.point; break;
      }
    }
    const step = st.project.settings.snapToGrid ? st.project.settings.snapStepM ?? DEFAULTS.snapStepM : 0;
    const w = worldToPlan((hit ?? v).x, (hit ?? v).y, (hit ?? v).z), np = hit ? { x: w.x, y: w.y } : { x: snapTo(w.x, step), y: snapTo(w.y, step) };
    const hitZ = hit ? Math.round(hit.y / 0.01) * 0.01 : undefined;
    st.update(p => {
      for (const q of d.welded) {
        const t = findObject(p as Project, q.id);
        if (!t || t.kind === 'plant') continue;
        const a = t.path.anchors[q.index];
        const dx = np.x - a.p.x, dy = np.y - a.p.y;
        a.p = np;
        if (t.kind === 'zone' || t.kind === 'area' || t.kind === 'path') { if (hitZ !== undefined) a.z = hitZ; else if (t.kind !== 'path') delete a.z; }
        if (a.in) a.in = { x: a.in.x + dx, y: a.in.y + dy };
        if (a.out) a.out = { x: a.out.x + dx, y: a.out.y + dy };
      }
    }, { history: false });
  };
  const up = (ev: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    (ev.target as Element).releasePointerCapture(ev.pointerId);
    drag.current = null;
    if (orbit) orbit.enabled = true;
    useStore.setState({ dragging: false });
  };
  return <>
    {o.path.anchors.map((a, i) => {
      const on = selAnchor?.id === o.id && selAnchor.index === i;
      return (
        <group key={i} ref={m => { refs.current[i] = m; }} position={[a.p.x, a.p.y, zs[i]]}>
          <mesh renderOrder={20} onPointerDown={down(i, false)} onPointerMove={move} onPointerUp={up} onClick={e => e.stopPropagation()}>
            <sphereGeometry args={[1, 14, 10]} />
            <meshBasicMaterial color={on ? CLAY.selected : '#ffffff'} depthTest={false} transparent opacity={0.95} />
          </mesh>
          <mesh renderOrder={19}>
            <sphereGeometry args={[1.35, 14, 10]} />
            <meshBasicMaterial color={CLAY.selected} depthTest={false} transparent opacity={0.9} />
          </mesh>
          {/* gizmo only on the selected (last clicked) point: four fine-tune arrows along plan X and Y, plus the vertical one */}
          {on && ([['x', 1, [0, 0, -Math.PI / 2]], ['x', -1, [0, 0, Math.PI / 2]], ['y', 1, [0, 0, 0]], ['y', -1, [0, 0, Math.PI]]] as const).map(([ax, sg, rot], k) => (
            <group key={k} position={ax === 'x' ? [sg * 2.6, 0, 0] : [0, sg * 2.6, 0]}>
              <mesh rotation={rot as unknown as [number, number, number]} renderOrder={20} onPointerDown={down(i, false, ax)} onPointerMove={move} onPointerUp={up} onClick={e => e.stopPropagation()}>
                <coneGeometry args={[0.7, 1.5, 12]} />
                <meshBasicMaterial color={ax === 'x' ? '#e03131' : '#2f9e44'} depthTest={false} transparent opacity={0.95} />
              </mesh>
            </group>
          ))}
          {on && canLift && (
            <group position={[0, 0, 3.2]}>
              <mesh position={[0, 0, -1.2]} rotation={[Math.PI / 2, 0, 0]} renderOrder={19}>
                <cylinderGeometry args={[0.18, 0.18, 1.6, 6]} />
                <meshBasicMaterial color={CLAY.selected} depthTest={false} transparent opacity={0.9} />
              </mesh>
              {/* the arrow: drag up or down */}
              <mesh rotation={[Math.PI / 2, 0, 0]} renderOrder={20} onPointerDown={down(i, true)} onPointerMove={move} onPointerUp={up} onClick={e => e.stopPropagation()}>
                <coneGeometry args={[0.8, 1.6, 12]} />
                <meshBasicMaterial color={on ? CLAY.selected : '#ffffff'} depthTest={false} transparent opacity={0.95} />
              </mesh>
            </group>
          )}
        </group>
      );
    })}
  </>;
}

// ---------- lights, camera ----------
function SunLight({ project, center, radius }: { project: Project; center: Vec2; radius: number }) {
  const scrub = useStore(s => s.scrub);
  const sun = useMemo(() => sceneSun(project.settings, scrub), [project.settings, scrub]);
  const ref = useRef<THREE.DirectionalLight>(null);
  const D = radius * 3;
  useEffect(() => {
    const l = ref.current;
    if (!l) return;
    l.target.position.set(...planToWorld(center.x, center.y, 0));
    l.target.updateMatrixWorld();
    l.shadow.camera.left = -radius * 1.3; l.shadow.camera.right = radius * 1.3;
    l.shadow.camera.top = radius * 1.3; l.shadow.camera.bottom = -radius * 1.3;
    l.shadow.camera.near = 0.5; l.shadow.camera.far = D * 2.5;
    l.shadow.camera.updateProjectionMatrix();
  }, [center.x, center.y, radius, D]);
  const dir = sun.dir;
  const pos: [number, number, number] = dir ? planToWorld(center.x + dir.x * D, center.y + dir.y * D, dir.z * D) : [0, D, 0];
  return (
    <>
      <hemisphereLight args={[sun.night ? '#9aa6bb' : '#dfe8f5', sun.night ? '#4a4a55' : '#9b9282', sun.night ? 0.9 : 1.6]} />
      <directionalLight ref={ref} position={pos} intensity={dir ? 2.4 : 0} color="#fff6e5" castShadow shadow-mapSize={[4096, 4096]} shadow-normalBias={0.12} shadow-bias={-0.0004} />
    </>
  );
}

/** Bounds for framing: the plan's own objects (not the whole scan); the scan only when the plan is empty. */
function frameBounds(project: Project) {
  const st = useStore.getState();
  const own = sceneBounds(project);
  const empty = !project.zones.length && !project.plants.length && !project.structures.length && !project.areas.length && !project.paths.length && !project.trellises.length && !project.terrain.length;
  return empty ? sceneBounds(project, modelFootprint(project.model, st.modelObj?.bounds)) : own;
}

function CameraRig({ project, controls }: { project: Project; controls: React.RefObject<OrbitControlsImpl | null> }) {
  const camera = useThree(s => s.camera) as THREE.PerspectiveCamera;
  const camRequest = useStore(s => s.camRequest);
  const flyRequest = useStore(s => s.flyRequest);
  const fitRequest = useStore(s => s.fitRequest);
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const first = useRef(true);
  const save = () => {
    const c = controls.current;
    if (!c) return;
    useStore.setState({ cam3d: { pos: camera.position.toArray() as [number, number, number], target: c.target.toArray() as [number, number, number] } });
  };

  // where the camera should stand to look at an object: keeps the viewing direction, moves closer
  const focusGoal = (id: Id, dirFrom: THREE.Vector3) => {
    const f = objectFocus(project, id);
    if (!f) return null;
    const ground = useStore.getState().ground;
    const o = findObject(project, id);
    const z = o?.kind === 'plant' ? plantBase(o, ground) + f.height : o?.kind === 'structure' ? structureBase(o, ground) + f.height : groundAt(ground, f.center) + f.height;
    const target = new THREE.Vector3(...planToWorld(f.center.x, f.center.y, z));
    const dist = (f.radius * 1.3) / Math.tan((camera.fov * Math.PI) / 360);
    const dirv = dirFrom.clone().normalize();
    if (dirv.y < 0.25) dirv.setY(0.25).normalize();
    return { pos: target.clone().addScaledVector(dirv, dist), target };
  };

  // any move of yours (orbit, pan, zoom) ends a camera move in progress, so it can't pull you back
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const stop = () => { goal.current = null; };
    c.addEventListener('start', stop);
    return () => c.removeEventListener('start', stop);
  }, [controls]);

  // first mount: start on the selected (or just placed) object; otherwise back to where the camera was; otherwise frame the plan
  useEffect(() => {
    const st = useStore.getState();
    const c = st.cam3d;
    const sel = st.selection.length === 1 ? st.selection[0] : null;
    const focusId = sel ?? (st.lastPlacedId && findObject(project, st.lastPlacedId) ? st.lastPlacedId : null);
    useStore.setState({ lastPlacedId: null });
    if (focusId && controls.current) {
      const dir = c ? new THREE.Vector3(...c.pos).sub(new THREE.Vector3(...c.target)) : new THREE.Vector3(...presetCamera('iso', frameBounds(project), camera.fov).position).sub(new THREE.Vector3(...presetCamera('iso', frameBounds(project), camera.fov).target));
      const g = focusGoal(focusId, dir);
      if (g) { camera.position.copy(g.pos); controls.current.target.copy(g.target); controls.current.update(); return save; }
    }
    if (c && controls.current) {
      camera.position.set(...c.pos); controls.current.target.set(...c.target); controls.current.update();
    } else {
      const p = presetCamera('iso', frameBounds(project), camera.fov);
      camera.position.set(...p.position); controls.current?.target.set(...p.target); controls.current?.update();
    }
    return save; // leaving 3D remembers the view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (first.current) { first.current = false; return; } // mount is handled above
    const c = presetCamera(camRequest.preset, frameBounds(project), camera.fov);
    goal.current = { pos: new THREE.Vector3(...c.position), target: new THREE.Vector3(...c.target) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camRequest, fitRequest]);

  useEffect(() => {
    if (!flyRequest.id) return;
    if (!controls.current) return;
    // keep the current viewing direction, just move closer
    const g = focusGoal(flyRequest.id, camera.position.clone().sub(controls.current.target));
    if (g) goal.current = g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyRequest]);

  // test hook: plan point → canvas pixel (e2e drags trees in the 3D view)
  const size = useThree(s => s.size);
  useEffect(() => {
    (window as unknown as { __view3d?: unknown }).__view3d = {
      toScreen: (x: number, y: number, z = 0) => {
        const v = new THREE.Vector3(...planToWorld(x, y, z)).project(camera);
        return { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height };
      },
      settled: () => goal.current == null,
    };
    return () => { delete (window as unknown as { __view3d?: unknown }).__view3d; };
  }, [camera, size]);

  useFrame((_, dt) => {
    // the plan's X and Y axes as they point on screen
    camera.updateMatrixWorld();
    const proj = (v: THREE.Vector3): [number, number] => { const q = v.transformDirection(camera.matrixWorldInverse); return [q.x, -q.y]; };
    updateAxisGizmo({ x: proj(new THREE.Vector3(1, 0, 0)), y: proj(new THREE.Vector3(0, 0, -1)) });
    const g = goal.current, c = controls.current;
    if (!g || !c) return;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 7);
    camera.position.lerp(g.pos, k);
    c.target.lerp(g.target, k);
    if (camera.position.distanceTo(g.pos) < 0.02) { camera.position.copy(g.pos); c.target.copy(g.target); goal.current = null; save(); }
    c.update();
  });
  return null;
}

function Scene({ controls }: { controls: React.RefObject<OrbitControlsImpl | null> }) {
  const project = useDisplayProject();
  const selection = useStore(s => s.selection);
  const shade = useStore(s => s.shade3d);
  const labels = useStore(s => s.showLabels);
  const showZones = useStore(s => s.showZones);
  const scrub = useStore(s => s.scrub);
  const view = useStore(s => s.ground3d);
  const ground = useStore(s => s.ground);
  const tool = useStore(s => s.tool);
  const modelLoaded = useStore(s => !!s.modelObj);
  const heat = useHeatMaterial();
  const plantModels = useStore(s => s.plantModels3d);
  const modeled = useSplatCovered(project, ground, plantModels);
  const month = sceneSun(project.settings, scrub).month;
  const b = useMemo(() => frameBounds(project), [project]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = <T extends AnyObject>(list: T[]) => list.filter(o => !o.hidden3d);
  // which mesh is the ground in this view; flat ground (and the photo) when there is none
  const scanShown = view === 'scan' && !!project.model?.visible && modelLoaded;
  const terrainShown = view === 'terrain' && project.terrain.length > 0;
  const dim = heat ? 0.45 : 1; // like 2D: let the heatmap show through areas and paths
  const one = selection.length === 1 ? findObject(project, selection[0]) : undefined;
  const handles = tool === 'select' && one && one.kind !== 'plant' && (one.kind !== 'terrain' || terrainShown) ? one : null;
  return (
    <>
      <color attach="background" args={[CLAY.background]} />
      {scanShown && <SiteModelMesh m={project.model!} shade={shade} heat={heat} />}
      <SunLight project={project} center={{ x: b.cx, y: b.cy }} radius={b.radius} />
      <group rotation={PLAN_ROT}>
        {!scanShown && !terrainShown && <><FlatGround b={b} heat={heat} /><BackgroundPlane /></>}
        {terrainShown && <TerrainMesh faces={project.terrain} shade={shade} selection={selection} heat={heat} />}
        {shown(project.areas).map(a => <AreaMesh key={a.id} a={a} shade={shade} sel={isSel(selection, a.id)} ground={ground} dim={dim} />)}
        {shown(project.paths).map(w => <PathMesh key={w.id} w={w} shade={shade} sel={isSel(selection, w.id)} ground={ground} dim={dim} />)}
        {showZones && shown(project.zones).map(z => <ZoneLine key={z.id} z={z} shade={shade} sel={isSel(selection, z.id)} ground={ground} />)}
        {shown(project.structures).map(s => <StructureMesh key={s.id} s={s} shade={shade} sel={isSel(selection, s.id)} labels={labels} ground={ground} />)}
        {shown(project.trellises).map(t => <TrellisMesh key={t.id} t={t} shade={shade} sel={isSel(selection, t.id)} month={month} ground={ground} />)}
        {shown(project.plants).map(p => <PlantMesh key={p.id} p={p} shade={shade} sel={isSel(selection, p.id)} month={month} labels={labels} ground={ground} ghost={!heat && modeled.has(p.id)} />)}
        {plantModels && !heat && <Suspense fallback={null}><SplatPlants project={project} ground={ground} /></Suspense>}
        {handles && <PointHandles o={handles as Shape} ground={ground} />}
      </group>
      <OrbitControls ref={c => { controls.current = c; orbit = c; }} makeDefault enableDamping dampingFactor={0.12} maxPolarAngle={Math.PI / 2 - 0.03} minDistance={1} maxDistance={Math.max(500, b.radius * 20)}
        onEnd={() => { const c = controls.current; if (c) useStore.setState({ cam3d: { pos: c.object.position.toArray() as [number, number, number], target: c.target.toArray() as [number, number, number] } }); }} />
      <CameraRig project={project} controls={controls} />
      <PictureTaker controls={controls} />
    </>
  );
}

const fmtTime = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

/** The 3D view: sits on top of the 2D canvas (which keeps the keyboard shortcuts) while viewMode is '3d'. */
export function Scene3D() {
  const controls = useRef<OrbitControlsImpl | null>(null);
  const scrub = useStore(s => s.scrub);
  const settings = useStore(s => s.project.settings);
  const sun = sceneSun(settings, scrub);
  const selection = useStore(s => s.selection);
  const project = useStore(s => s.project);
  const view = useStore(s => s.ground3d);
  const showHeat = useStore(s => s.showHeatmap);
  const noMesh = view === 'scan' ? !project.model : !project.terrain.length;
  const selected = selection.length === 1 ? objectFocus(project, selection[0]) : null;
  return (
    <div className="view3d" data-testid="view3d">
      {/* 1.5× the display's pixel ratio = cheap supersampling: the scene is tiny and MSAA alone leaves flat-shaded edges jagged */}
      <Canvas onPointerMissed={() => useStore.setState({ selection: [], selAnchor: null })} shadows dpr={Math.min(4, (window.devicePixelRatio || 1) * 1.5)} camera={{ fov: 45, near: 0.1, far: 5000, position: [20, 20, 20] }} gl={{ antialias: true, preserveDrawingBuffer: true }}>
        <Scene controls={controls} />
      </Canvas>
      <div className="hud3d">
        <span>{view === 'scan' ? '3D Scan' : '3D Terrain'}{noMesh ? (view === 'scan' ? ' · no site scan yet (Layers → Site scan)' : ' · no ground shapes yet (Draw → Ground shape)') : ''}</span>
        <span>{new Date(scrub.date + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · {fmtTime(scrub.minutes)}{sun.dir ? ` · sun ${sun.dir.altitudeDeg.toFixed(0)}° high` : ' · night'}</span>
        <span className="muted">{selected ? `Selected: ${toFt(selected.center.x).toFixed(1)}, ${toFt(selected.center.y).toFixed(1)} ft` : 'Drag to orbit · right-drag to pan · wheel to zoom · double-click an object to fly to it'}</span>
      </div>
      <CreatePicture />
      <AxisGizmo />
      {showHeat && <HeatLegend className="legend3d" />}
      <button className="link fly3d" onClick={flyToSelection} style={{ visibility: selection.length ? 'visible' : 'hidden' }}>Go to selection</button>
    </div>
  );
}
