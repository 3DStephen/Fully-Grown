// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { snapToGrid } from '../lib/snap';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Anchor, AnyObject, Id, PenPath, Plant, Project, ShapeObject, Vec2 } from '../types';
import { useDisplayProject, useStore, type Tool } from '../store';
import { SPECIES_MAP } from '../data';
import { DEFAULTS } from '../lib/config';
import { ICONS, speciesIcon } from '../lib/icons';
import {
  add, bbox, centroid, closestOnPolyline, dist, flattenPath, flattenSegment, insertAnchor, mul, pathD, pointAtLength,
  polyD, polylineLength, segmentCount, sub, translatePath,
} from '../lib/geometry';
import { offsetOpenLine, offsetRings } from '../lib/offset';
import { AxisGizmo, planAxisDirs } from './AxisGizmo';
import { HeatLegend } from './HeatLegend';
import { sunPath } from '../lib/sun/path';
import { addObject, allObjects, duplicateObjects, findObject, newArea, newPlant, newStructure, newTerrainFace, newTrellis, newWalkPath, newZone, removeObjects, resolvedStyle } from '../lib/factory';
import { terrainGround, groundRaw } from '../lib/ground';
import { coincidentTerrainPoints, faceSlopeDeg } from '../lib/terrain';
import { buildRuleContext, checkPlant, evaluateRules, findValidSpot, findValidTrellisShift, measurePlant, plantCircle, plantPenalty, type Circle } from '../lib/rules';
import { postPositions, trellisLength, trellisPivot, vinePositions } from '../lib/trellis';
import { formatFeet, formatLength, M_PER_FT } from '../lib/units';
import { computeWarnings } from '../lib/warnings';
import { shadowShapes } from '../lib/sun/shadows';
import { sunDirection } from '../lib/sun/solar';
import { nextPlantLabel, speciesName } from '../lib/plants';
import { nanoid } from 'nanoid';
import { LockBadge, StatusStack } from './StatusStack';
import { AreaLabel, areaInfo } from './AreaLabel';

const SNAP_PX = 9;
const RED = '#E03131';
const SEL = '#2f7a4f'; // selection = the accent (DESIGN.md §9)
/** Plant colors while the heatmap is on, so species colors don't tint it (icons keep their colors). */
const GRAY_FILL = '#8a8a8a', GRAY_STROKE = '#5f5f5f';
const PEN_TOOLS: Tool[] = ['zone', 'structure', 'area', 'path', 'trellis', 'terrain'];
const CLOSED_TOOLS: Tool[] = ['zone', 'structure', 'area', 'terrain'];

type Drag =
  | { type: 'pan'; sx: number; sy: number; cx: number; cy: number }
  | { type: 'move'; start: Vec2; orig: Map<Id, { pos?: Vec2; path?: PenPath }>; moved: boolean; checkpointed: boolean }
  | { type: 'box'; start: { x: number; y: number } } // screen coords (box select is screen-aligned)
  | { type: 'anchor'; id: Id; index: number; moved: boolean; welded?: { id: Id; index: number }[] }
  | { type: 'handle'; id: Id; index: number; which: 'in' | 'out'; moved: boolean }
  | { type: 'pen'; index: number; start: Vec2 }
  | { type: 'measure'; start: Vec2 }
  | { type: 'bg'; start: Vec2; offset: Vec2; moved: boolean }
  | { type: 'canopy'; id: Id; was: number; moved: boolean };

/** Plasma-like perceptually uniform ramp: dark blue-purple (little sun) → yellow (full sun). */
export const RAMP = [[13, 8, 135], [84, 2, 163], [139, 10, 165], [185, 50, 137], [219, 92, 104], [244, 136, 73], [254, 188, 43], [240, 249, 33]];
export function rampColor(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x)), f = x - i;
  return [0, 1, 2].map(k => Math.round(RAMP[i][k] + (RAMP[i + 1][k] - RAMP[i][k]) * f)) as [number, number, number];
}

/** Size of one screen pixel in meters and the view rotation for the current render (set by Canvas before it renders children). */
let curPx = 1, curRot = 0;
/** Group whose contents are drawn upright in screen pixels (y down) at a plan position, whatever the view rotation. */
function Px(p: { x: number; y: number; children: React.ReactNode }) {
  return <g transform={`translate(${p.x} ${p.y}) scale(${curPx} ${-curPx}) rotate(${-curRot})`}>{p.children}</g>;
}

/** Rotate a screen-space vector (y down) clockwise by deg — same as SVG rotate(deg). */
export function rotScreen(x: number, y: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

/** Canopy size for the label under the fruit icon: whole feet, plus inches only when not a round number. */
function formatCanopy(m: number): string {
  const inches = Math.round(m / 0.3048 * 12);
  const f = Math.floor(inches / 12), i = inches % 12;
  return i ? `${f}' ${i}" canopy` : `${f}' canopy`;
}

/** Plain black foliage glyph for existing plants that ignore the rules. */
function ExistingFoliageIcon({ size }: { size: number }) {
  const k = size / 24;
  return (
    <g transform={`scale(${k})`} data-testid="existing-icon">
      <circle r={11} fill="#000" />
      <path d="M0 7V-1M0 2L-4 -2M0 0L4 -4" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" fill="none" />
      <circle cx={-4.5} cy={-3} r={3} fill="#fff" /><circle cx={4.5} cy={-5} r={3} fill="#fff" /><circle cx={0} cy={-6} r={2.6} fill="#fff" />
    </g>
  );
}

function shapePathOf(p: Project, id: Id): PenPath | undefined {
  const o = findObject(p, id);
  return o && o.kind !== 'plant' ? o.path : undefined;
}
function setShapePath(p: Project, id: Id, path: PenPath) {
  const o = findObject(p, id);
  if (o && o.kind !== 'plant') o.path = path;
}

export function Canvas() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const spaceDown = useRef(false);
  const lastClick = useRef<{ t: number; key: string }>({ t: 0, key: '' });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [draft, setDraft] = useState<Anchor[]>([]);
  const [cursor, setCursor] = useState<Vec2 | null>(null);
  const [snapMark, setSnapMark] = useState<Vec2 | null>(null);
  const [box, setBox] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [measure, setMeasure] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [dragPlant, setDragPlant] = useState<Id | null>(null);
  const [canopyDrag, setCanopyDrag] = useState<{ id: Id; was: number } | null>(null);
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);

  const project = useDisplayProject();
  const s = useStore();
  const { view, tool, selection, selAnchor } = s;
  const scale = view.scale, rot = view.rot;
  const px = 1 / scale; // one screen pixel in meters
  const settings = project.settings;
  const previewing = s.opt.preview >= 0 && !!s.opt.layouts;

  // ---------- derived data ----------
  const violations = useMemo(() => evaluateRules(project), [project]);
  const ruleCtx = useMemo(() => buildRuleContext(project), [project]);
  const warnings = useMemo(() => computeWarnings(project, SPECIES_MAP, s.sun), [project, s.sun]);
  const envelope = useMemo(
    () => (ruleCtx.area ? offsetRings(ruleCtx.area, settings.overhangM) : []),
    [ruleCtx.area, settings.overhangM],
  );
  const shadows = useMemo(() => {
    if (!s.scrub.enabled) return [];
    const [y, m, d] = s.scrub.date.split('-').map(Number);
    if (!y || !m || !d) return [];
    const date = new Date(y, m - 1, d, 0, s.scrub.minutes);
    const dir = sunDirection(date, settings.location.lat, settings.location.lon, settings.northAngleDeg);
    return dir.altitudeDeg > 0.5 ? shadowShapes(project, SPECIES_MAP, dir, m) : [];
  }, [project, s.scrub, settings.location.lat, settings.location.lon, settings.northAngleDeg]);

  // ---------- coordinate helpers ----------
  const toWorld = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = svgRef.current!.getBoundingClientRect();
    const [ux, uy] = rotScreen(e.clientX - r.left - size.w / 2, e.clientY - r.top - size.h / 2, -rot);
    return { x: ux / scale + view.cx, y: view.cy - uy / scale };
  };
  /** Plan point → position inside the SVG element (pixels). */
  const toScreen = (w: Vec2): { x: number; y: number } => {
    const [dx, dy] = rotScreen((w.x - view.cx) * scale, -(w.y - view.cy) * scale, rot);
    return { x: size.w / 2 + dx, y: size.h / 2 + dy };
  };
  const localXY = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const setView = (v: Partial<typeof view>) => useStore.setState(st => ({ view: { ...st.view, ...v } }));

  const step = settings.snapStepM ?? DEFAULTS.snapStepM;
  /** Round a placement to the snap grid (2 in by default) when grid snapping is on. */
  const snapGrid = (w: Vec2): Vec2 => snapToGrid(w, step, settings.snapToGrid);
  const snapPoint = (w: Vec2, opts?: { constrainFrom?: Vec2 | null; skip?: { id: Id; index: number } }): Vec2 => {
    if (opts?.constrainFrom) {
      const o = opts.constrainFrom, d = dist(o, w);
      const off = (rot * Math.PI) / 180; // screen x-axis direction in plan space
      const a = Math.round((Math.atan2(w.y - o.y, w.x - o.x) - off) / (Math.PI / 12)) * (Math.PI / 12) + off;
      setSnapMark(null);
      return { x: o.x + d * Math.cos(a), y: o.y + d * Math.sin(a) };
    }
    if (settings.snapToPoints) {
      let best: Vec2 | null = null, bd = SNAP_PX * px;
      const consider = (p: Vec2) => { const d = dist(p, w); if (d < bd) { bd = d; best = p; } };
      for (const o of allObjects(project)) {
        if (o.kind === 'plant') continue;
        o.path.anchors.forEach((a, i) => { if (!(opts?.skip && opts.skip.id === o.id && opts.skip.index === i)) consider(a.p); });
      }
      if (draft.length > 1) consider(draft[0].p);
      if (project.datum) consider(project.datum);
      if (best) { setSnapMark(best); return best; }
    }
    setSnapMark(null);
    return snapGrid(w);
  };

  // ---------- resize, wheel, fit ----------
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = useStore.getState();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2;
      const k = Math.exp(-e.deltaY * 0.0015);
      const ns = Math.max(1.5, Math.min(600, st.view.scale * k));
      const [ux, uy] = rotScreen(mx, my, -st.view.rot);
      const wx = st.view.cx + ux / st.view.scale, wy = st.view.cy - uy / st.view.scale;
      useStore.setState({ view: { ...st.view, scale: ns, cx: wx - ux / ns, cy: wy + uy / ns } });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    // Fit to content
    const pts: Vec2[] = [];
    const p = useStore.getState().project;
    for (const o of allObjects(p)) {
      if (o.kind === 'plant') { const r = o.targetCanopyDiameterM / 2; pts.push({ x: o.pos.x - r, y: o.pos.y - r }, { x: o.pos.x + r, y: o.pos.y + r }); }
      else pts.push(...flattenPath(o.path));
    }
    if (!pts.length) { setView({ cx: 0, cy: 0, scale: 20 }); return; }
    // fit in screen orientation: measure the content in rotated (screen-aligned) axes
    const r0 = useStore.getState().view.rot;
    const sp = pts.map(q => { const [x, y] = rotScreen(q.x, -q.y, r0); return { x, y }; });
    const b = bbox(sp);
    const w = Math.max(1, b.maxX - b.minX), h = Math.max(1, b.maxY - b.minY);
    const [ux, uy] = rotScreen((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, -r0);
    setView({ cx: ux, cy: -uy, scale: Math.min((size.w - 80) / w, (size.h - 80) / h, 200) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.fitRequest]);

  // ---------- background image + heatmap canvas ----------
  useEffect(() => {
    if (!s.bgBlob) { setBgImage(null); return; }
    const url = URL.createObjectURL(s.bgBlob);
    const img = new Image();
    img.onload = () => setBgImage(img);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [s.bgBlob]);

  const heatCanvas = useMemo(() => {
    const sun = s.sun;
    if (!sun || typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = sun.nx; c.height = sun.ny;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(sun.nx, sun.ny);
    const max = Math.max(1, Math.ceil(sun.maxHours));
    const values = sun.groundGrid ?? sun.grid; // the ground everywhere (in a tree's shade under it)
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (Number.isNaN(v)) continue;
      const [r, g, b] = rampColor(v / max);
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }, [s.sun]);

  // the same ramp on the canopy surface (top view) where a tree covers a cell: drawn over the ground map, inside each tree's circle
  const canopyCanvas = useMemo(() => {
    const sun = s.sun;
    if (!sun?.canopyMask || typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = sun.nx; c.height = sun.ny;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(sun.nx, sun.ny);
    const max = Math.max(1, Math.ceil(sun.maxHours));
    for (let i = 0; i < sun.grid.length; i++) {
      const v = sun.grid[i];
      if (Number.isNaN(v) || !sun.canopyMask[i]) continue;
      const [r, g, b] = rampColor(v / max);
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }, [s.sun]);

  useEffect(() => {
    const c = canvasRef.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(size.w * dpr); c.height = Math.round(size.h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    // world transform (y up)
    const world = () => {
      ctx.setTransform(dpr, 0, 0, dpr, (size.w / 2) * dpr, (size.h / 2) * dpr);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(scale, -scale);
      ctx.translate(-view.cx, -view.cy);
    };
    const m = project.model, top = s.scanTop;
    if (m && top && m.show2d) {
      // top-down render of the scan: model frame → plan via the model placement
      world();
      ctx.globalAlpha = m.opacity;
      ctx.translate(m.offset.x, m.offset.y);
      ctx.rotate((m.rotationDeg * Math.PI) / 180);
      const k = m.unitsScale * m.scale;
      ctx.scale(k, k);
      ctx.translate(top.bounds.minX, top.bounds.maxY);
      ctx.scale((top.bounds.maxX - top.bounds.minX) / top.image.width, -(top.bounds.maxY - top.bounds.minY) / top.image.height);
      ctx.drawImage(top.image, 0, 0);
      ctx.globalAlpha = 1;
    }
    const bg = project.background;
    if (bg && bgImage && bg.visible && s.showBackground) {
      world();
      ctx.globalAlpha = bg.opacity;
      ctx.translate(bg.transform.offset.x, bg.transform.offset.y);
      ctx.rotate((bg.transform.rotationDeg * Math.PI) / 180);
      ctx.scale(bg.transform.scale, -bg.transform.scale);
      ctx.drawImage(bgImage, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (s.showHeatmap && heatCanvas && s.sun) {
      world();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = s.heatmapOpacity;
      ctx.translate(s.sun.minX, s.sun.minY);
      ctx.scale(s.sun.cell, s.sun.cell);
      ctx.drawImage(heatCanvas, 0, 0);
      ctx.globalAlpha = 1;
      if (canopyCanvas) {
        const sun = s.sun;
        world();
        ctx.imageSmoothingEnabled = false;
        for (const pl of project.plants) {
          if (!SPECIES_MAP[pl.speciesId]) continue;
          ctx.save();
          ctx.beginPath(); ctx.arc(pl.pos.x, pl.pos.y, pl.targetCanopyDiameterM / 2, 0, Math.PI * 2); ctx.clip();
          ctx.globalAlpha = Math.min(1, s.heatmapOpacity + 0.25);
          ctx.translate(sun.minX, sun.minY);
          ctx.scale(sun.cell, sun.cell);
          ctx.drawImage(canopyCanvas, 0, 0);
          ctx.restore();
        }
      }
    }
  }, [size, view, scale, rot, project.background, project.model, s.scanTop, bgImage, s.showBackground, s.showHeatmap, heatCanvas, canopyCanvas, project.plants, s.sun, s.heatmapOpacity]);

  // ---------- actions ----------
  const finishDraft = (anchors = draft) => {
    const closed = CLOSED_TOOLS.includes(tool);
    if (anchors.length < (closed ? 3 : 2)) { setDraft([]); return; }
    const path: PenPath = { anchors, closed };
    let newId: Id | null = null;
    {
      s.update(p => {
        if (tool === 'terrain') {
          // new points take the height of a terrain point at the same spot, else of the terrain under them, else 0
          const tg = terrainGround(p.terrain as Project['terrain']);
          for (const a of path.anchors) {
            const same = coincidentTerrainPoints(p as Project, a.p)[0];
            const under = groundRaw(tg, a.p.x, a.p.y);
            a.z = same ? (p.terrain.find(f => f.id === same.id)!.path.anchors[same.index].z ?? 0) : Number.isNaN(under) ? 0 : under;
          }
          const f = newTerrainFace(p as Project, path);
          newId = f.id;
          p.terrain.push(f);
          return;
        }
        const o = tool === 'zone' ? newZone(p as Project, path)
          : tool === 'structure' ? newStructure(p as Project, path)
          : tool === 'area' ? newArea(p as Project, path, s.areaType)
          : tool === 'path' ? newWalkPath(p as Project, path, s.pathStyle, s.pathWidthM)
          : newTrellis(p as Project, path);
        newId = o.id;
        if (o.kind === 'zone') p.zones.push(o);
        else if (o.kind === 'structure') p.structures.push(o);
        else if (o.kind === 'area') p.areas.push(o);
        else if (o.kind === 'path') p.paths.push(o);
        else p.trellises.push(o);
      });
      useStore.setState({ selection: newId ? [newId] : [], lastPlacedId: newId });
    }
    setDraft([]); setSnapMark(null);
  };

  const placePlant = (speciesId: string, pos: Vec2) => {
    let id: Id | null = null;
    s.update(p => { const pl = newPlant(p as Project, SPECIES_MAP[speciesId], pos); id = pl.id; p.plants.push(pl); });
    useStore.setState({ selection: id ? [id] : [], ghostSpecies: null, tool: 'select', lastPlacedId: id });
  };

  const handleBgAlignClick = (w: Vec2) => {
    const al = s.bgAlign!, bg = project.background;
    if (!bg) { useStore.setState({ bgAlign: null }); return; }
    if (al.stage === 'image') {
      // store image-space coords a = (u, −v) so they survive the transform change
      const t = bg.transform, r = (-t.rotationDeg * Math.PI) / 180;
      const dx = w.x - t.offset.x, dy = w.y - t.offset.y;
      const a = { x: (dx * Math.cos(r) - dy * Math.sin(r)) / t.scale, y: (dx * Math.sin(r) + dy * Math.cos(r)) / t.scale };
      const imagePts = [...al.imagePts, a];
      useStore.setState({ bgAlign: { ...al, imagePts, stage: imagePts.length >= 2 ? 'plan' : 'image' } });
    } else {
      const planPts = [...al.planPts, snapPoint(w)];
      if (planPts.length < 2) { useStore.setState({ bgAlign: { ...al, planPts } }); return; }
      const [a1, a2] = al.imagePts, [w1, w2] = planPts;
      const da = sub(a2, a1), dw = sub(w2, w1);
      const la = Math.hypot(da.x, da.y);
      if (la < 1e-9 || Math.hypot(dw.x, dw.y) < 1e-9) { useStore.setState({ bgAlign: null }); return; }
      // complex division z = dw / da → scale and rotation
      const zr = (dw.x * da.x + dw.y * da.y) / (la * la), zi = (dw.y * da.x - dw.x * da.y) / (la * la);
      const off = { x: w1.x - (zr * a1.x - zi * a1.y), y: w1.y - (zi * a1.x + zr * a1.y) };
      s.update(p => {
        p.background!.transform = { scale: Math.hypot(zr, zi), rotationDeg: (Math.atan2(zi, zr) * 180) / Math.PI, offset: off };
        p.background!.locked = true;
      });
      useStore.setState({ bgAlign: null });
      setSnapMark(null);
    }
  };

  // ---------- pointer handling ----------
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || (e.button === 0 && spaceDown.current)) {
      drag.current = { type: 'pan', sx: e.clientX, sy: e.clientY, cx: view.cx, cy: view.cy };
      svgRef.current!.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (e.button !== 0 || previewing) return;
    const w = toWorld(e);
    if (s.bgAlign) { handleBgAlignClick(w); return; }
    if (s.ghostSpecies) return; // placed on pointer up
    svgRef.current!.setPointerCapture(e.pointerId);
    const target = e.target as Element;
    const objEl = target.closest('[data-id]');
    const id = objEl?.getAttribute('data-id') ?? null;

    if (tool === 'select') {
      // points of a single selected shape can be edited with either tool
      const anchorIdx = target.getAttribute('data-anchor');
      const handle = target.getAttribute('data-handle') as 'in' | 'out' | null;
      const selId = selection.length === 1 ? selection[0] : null;
      // canopy edge handle: only on a tree that is already selected (no accidental resizes)
      const canopyId = target.getAttribute('data-canopy');
      if (canopyId && selId === canopyId) {
        const pl = project.plants.find(q => q.id === canopyId);
        if (pl) { drag.current = { type: 'canopy', id: canopyId, was: pl.targetCanopyDiameterM, moved: false }; setCanopyDrag({ id: canopyId, was: pl.targetCanopyDiameterM }); }
        return;
      }
      if (selId && anchorIdx != null) {
        const index = +anchorIdx;
        if (!handle && isDouble(`anchor:${selId}:${index}`)) { toggleAnchor(selId, index); return; }
        useStore.setState({ selAnchor: { id: selId, index } });
        drag.current = handle ? { type: 'handle', id: selId, index, which: handle, moved: false } : { type: 'anchor', id: selId, index, moved: false };
        return;
      }
      // double-click on the selected shape's line (away from its points) inserts a point there
      if (id && selId === id && findObject(project, id)?.kind !== 'plant' && isDouble(`line:${id}`)) {
        const path = shapePathOf(project, id)!;
        let bestSeg = -1, bd = Infinity;
        for (let i = 0; i < segmentCount(path); i++) {
          const pts = [path.anchors[i].p, ...flattenSegment(path, i)];
          const d = closestOnPolyline(w, pts, false).dist;
          if (d < bd) { bd = d; bestSeg = i; }
        }
        const nearPoint = path.anchors.some(a => dist(a.p, w) < 12 * px);
        if (bestSeg >= 0 && bd < 8 * px && !nearPoint) {
          s.update(p => setShapePath(p as Project, id, insertAnchor(path, bestSeg, w)));
          useStore.setState({ selAnchor: { id, index: bestSeg + 1 } });
          drag.current = { type: 'anchor', id, index: bestSeg + 1, moved: true };
          return;
        }
      }
      if (id) {
        // same rule as 3D (DESIGN.md): pressing an unselected thing only selects it; a selected thing drags
        if (e.shiftKey) {
          useStore.setState({ selection: selection.includes(id) ? selection.filter(x => x !== id) : [...selection, id], selAnchor: null });
          return;
        }
        if (!selection.includes(id)) { useStore.setState({ selection: [id], selAnchor: null }); return; }
        let sel = selection;
        let checkpointed = false;
        if (e.altKey && sel.length) {
          // Alt-drag duplicates the selection (trees, structures, vines, areas, paths, zones)
          const copies = duplicateObjects(project, sel);
          s.update(p => { for (const c of copies) addObject(p as Project, c); });
          checkpointed = true;
          sel = copies.map(c => c.id);
        }
        useStore.setState({ selection: sel, selAnchor: null });
        const orig = new Map<Id, { pos?: Vec2; path?: PenPath }>();
        const cur = useStore.getState().project;
        for (const x of sel) {
          const o = findObject(cur, x);
          if (o) orig.set(x, o.kind === 'plant' ? { pos: o.pos } : { path: o.path });
        }
        drag.current = { type: 'move', start: w, orig, moved: false, checkpointed };
      } else {
        const bg = project.background;
        if (bg && !bg.locked && bg.visible && s.showBackground && !e.shiftKey) {
          drag.current = { type: 'bg', start: w, offset: bg.transform.offset, moved: false };
        } else {
          if (!e.shiftKey) useStore.setState({ selection: [], selAnchor: null });
          drag.current = { type: 'box', start: localXY(e) };
        }
      }
      return;
    }
    if (PEN_TOOLS.includes(tool)) {
      const last = draft[draft.length - 1];
      if (isDouble('pen') && last && dist(w, last.p) < 8 * px) { finishDraft(); return; } // double-click finishes the shape
      const p = snapPoint(w, { constrainFrom: e.shiftKey && last ? last.p : null });
      if (CLOSED_TOOLS.includes(tool) && draft.length >= 3 && dist(w, draft[0].p) < 10 * px) { finishDraft(); return; }
      setDraft([...draft, { p, smooth: false }]);
      drag.current = { type: 'pen', index: draft.length, start: w };
      return;
    }
    if (tool === 'datum') { const p = snapPoint(w); s.update(pr => { pr.datum = p; }); return; }
    if (tool === 'measure') { const p = snapPoint(w); setMeasure({ a: p, b: p }); drag.current = { type: 'measure', start: p }; }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const w = toWorld(e);
    const d = drag.current;
    if (!d) {
      if (PEN_TOOLS.includes(tool) || tool === 'datum' || tool === 'measure' || s.bgAlign?.stage === 'plan') {
        const last = draft[draft.length - 1];
        setCursor(snapPoint(w, { constrainFrom: e.shiftKey && last && PEN_TOOLS.includes(tool) ? last.p : null }));
      } else if (s.ghostSpecies) setCursor(snapGrid(w)); // the ghost sits where the tree will land, so its red/ok state is the real one
      return;
    }
    switch (d.type) {
      case 'pan': {
        const [ux, uy] = rotScreen(e.clientX - d.sx, e.clientY - d.sy, -rot);
        setView({ cx: d.cx - ux / scale, cy: d.cy + uy / scale });
        break;
      }
      case 'move': {
        if (!d.moved && dist(w, d.start) < 3 * px) break;
        if (!d.moved) {
          d.moved = true;
          if (!d.checkpointed) { s.checkpoint(); d.checkpointed = true; }
          useStore.setState({ dragging: true });
          const only = d.orig.size === 1 ? [...d.orig.keys()][0] : null;
          if (only && d.orig.get(only)!.pos) setDragPlant(only);
        }
        let delta = sub(w, d.start);
        const onlyPlants = [...d.orig.values()].every(o => o.pos);
        // shapes move by whole grid steps; trees land on grid points
        if (!onlyPlants) delta = snapGrid(delta);
        s.update(p => {
          for (const [id, o] of d.orig) {
            const obj = findObject(p as Project, id);
            if (!obj) continue;
            if (obj.kind === 'plant' && o.pos) obj.pos = onlyPlants ? snapGrid(add(o.pos, delta)) : add(o.pos, delta);
            else if (obj.kind !== 'plant' && o.path) obj.path = translatePath(o.path, delta);
          }
        }, { history: false });
        break;
      }
      case 'bg': {
        if (!d.moved) { d.moved = true; s.checkpoint(); }
        const delta = sub(w, d.start);
        s.update(p => { if (p.background) p.background.transform.offset = add(d.offset, delta); }, { history: false });
        break;
      }
      case 'box': setBox({ a: d.start, b: localXY(e) }); break;
      case 'canopy': {
        const pl = project.plants.find(q => q.id === d.id);
        if (!pl) break;
        if (!d.moved) { d.moved = true; s.checkpoint(); useStore.setState({ dragging: true }); }
        const inch = 0.0254;
        const dia = Math.max(DEFAULTS.minCanopyDragM, Math.round((2 * dist(pl.pos, w)) / inch) * inch);
        s.update(p => { const q = p.plants.find(x => x.id === d.id); if (q) { q.targetCanopyDiameterM = dia; delete q.prunedToFit; } }, { history: false });
        break;
      }
      case 'anchor': {
        if (!d.moved) {
          d.moved = true; s.checkpoint();
          // terrain points shared by several faces move together
          const cur = useStore.getState().project;
          const o = findObject(cur, d.id);
          if (o?.kind === 'terrain') d.welded = coincidentTerrainPoints(cur, o.path.anchors[d.index].p).filter(q => !(q.id === d.id && q.index === d.index));
        }
        const p = snapPoint(w, { skip: { id: d.id, index: d.index } });
        s.update(pr => {
          const path = shapePathOf(pr as Project, d.id);
          const a = path?.anchors[d.index];
          if (!a) return;
          const delta = sub(p, a.p);
          a.p = p;
          { const k = findObject(pr as Project, d.id)?.kind; if (k === 'zone' || k === 'area') delete a.z; } // a 3D-snapped height belongs to the old spot
          if (a.in) a.in = add(a.in, delta);
          if (a.out) a.out = add(a.out, delta);
          for (const q of d.welded ?? []) {
            const b = shapePathOf(pr as Project, q.id)?.anchors[q.index];
            if (!b) continue;
            const db = sub(p, b.p);
            b.p = p;
            if (b.in) b.in = add(b.in, db);
            if (b.out) b.out = add(b.out, db);
          }
        }, { history: false });
        break;
      }
      case 'handle': {
        if (!d.moved) { d.moved = true; s.checkpoint(); }
        s.update(pr => {
          const a = shapePathOf(pr as Project, d.id)?.anchors[d.index];
          if (!a) return;
          a[d.which] = w;
          const other = d.which === 'in' ? 'out' : 'in';
          if (e.altKey) a.smooth = false;
          else if (a.smooth) {
            const v = sub(a.p, w), l = Math.hypot(v.x, v.y) || 1;
            const ol = a[other] ? dist(a[other]!, a.p) : l;
            a[other] = add(a.p, mul(v, ol / l));
          }
        }, { history: false });
        break;
      }
      case 'pen': {
        if (dist(w, d.start) < 4 * px) break;
        setDraft(dr => dr.map((a, i) => (i === d.index ? { ...a, out: w, in: sub(mul(a.p, 2), w), smooth: true } : a)));
        setCursor(w);
        break;
      }
      case 'measure': setMeasure({ a: d.start, b: snapPoint(w, { constrainFrom: e.shiftKey ? d.start : null }) }); break;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.type === 'canopy') { setCanopyDrag(null); if (d.moved) useStore.setState({ dragging: false }); return; }
    if (d.type === 'move') {
      if (d.moved && e.shiftKey && d.orig.size === 1) {
        // Shift on release: snap to the nearest spot that satisfies all hard rules
        const st = useStore.getState();
        const id = [...d.orig.keys()][0];
        const pl = st.project.plants.find(p => p.id === id);
        const tr = st.project.trellises.find(t => t.id === id);
        if (tr) {
          // a vine row: slide the whole row to the nearest spot that keeps every rule
          const ctx = buildRuleContext(st.project);
          const shape = ctx.trellises.find(t => t.id === id);
          const shift = shape ? findValidTrellisShift(ctx, shape, DEFAULTS.snapSearchMaxM) : null;
          if (shift && (shift.x || shift.y)) s.update(p => {
            const q = p.trellises.find(x => x.id === id);
            if (!q) return;
            for (const a of q.path.anchors) {
              a.p = { x: a.p.x + shift.x, y: a.p.y + shift.y };
              if (a.in) a.in = { x: a.in.x + shift.x, y: a.in.y + shift.y };
              if (a.out) a.out = { x: a.out.x + shift.x, y: a.out.y + shift.y };
            }
          }, { history: false });
        }
        if (pl) {
          const ctx = buildRuleContext(st.project);
          const circle = plantCircle(pl, st.project.settings.globalGapM);
          let spot = findValidSpot(ctx, circle, DEFAULTS.snapSearchMaxM);
          if (spot && step > 0) {
            // prefer a nearby grid point that is also valid
            const g = snapGrid(spot);
            const cands = [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => ({ x: g.x + i * step, y: g.y + j * step })))
              .sort((a, b) => dist(a, spot!) - dist(b, spot!));
            spot = cands.find(c => plantPenalty(ctx, { ...circle, pos: c }) === 0) ?? spot;
          }
          if (spot) s.update(p => { const q = p.plants.find(x => x.id === id); if (q) q.pos = spot; }, { history: false });
        }
      }
      useStore.setState({ dragging: false });
      setDragPlant(null);
    } else if (d.type === 'box') {
      if (box) {
        const x0 = Math.min(box.a.x, box.b.x), x1 = Math.max(box.a.x, box.b.x), y0 = Math.min(box.a.y, box.b.y), y1 = Math.max(box.a.y, box.b.y);
        const inside = (p: Vec2) => { const q = toScreen(p); return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1; };
        const hit = allObjects(project).filter(o => (o.kind === 'plant' ? inside(o.pos) : flattenPath(o.path).every(inside))).map(o => o.id);
        useStore.setState(st => ({ selection: e.shiftKey ? [...new Set([...st.selection, ...hit])] : hit }));
      }
      setBox(null);
    }
  };

  const isDouble = (key: string) => {
    const now = performance.now();
    const dbl = lastClick.current.key === key && now - lastClick.current.t < 350;
    lastClick.current = dbl ? { t: 0, key: '' } : { t: now, key };
    return dbl;
  };
  /** Double-click an anchor: toggle corner / smooth. */
  const toggleAnchor = (id: Id, index: number) => {
    s.update(p => {
      const path = shapePathOf(p as Project, id);
      const a = path?.anchors[index];
      if (!path || !a) return;
      if (a.in || a.out) { delete a.in; delete a.out; a.smooth = false; return; }
      const n = path.anchors.length;
      const prev = path.anchors[(index - 1 + n) % n].p, next = path.anchors[(index + 1) % n].p;
      const dir = sub(next, prev), l = Math.hypot(dir.x, dir.y) || 1;
      a.in = sub(a.p, mul(dir, dist(a.p, prev) / 3 / l));
      a.out = add(a.p, mul(dir, dist(a.p, next) / 3 / l));
      a.smooth = true;
    });
  };

  // ghost plant: drag from palette (or click a card, then click the canvas)
  useEffect(() => {
    if (!s.ghostSpecies) return;
    const move = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      setCursor(el && svgRef.current!.contains(el) ? snapGrid(toWorld(e)) : null); // judged where it will land
    };
    const up = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (el && svgRef.current!.contains(el)) placePlant(s.ghostSpecies!, snapGrid(toWorld(e)));
      else if (!el?.closest('.palette')) useStore.setState({ ghostSpecies: null });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  });

  // ---------- keyboard ----------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return;
      const st = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === ' ') { spaceDown.current = true; e.preventDefault(); return; }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) st.redo(); else st.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); st.redo(); return; }
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); setView({ scale: Math.min(600, st.view.scale * 1.25) }); return; }
      if (mod && e.key === '-') { e.preventDefault(); setView({ scale: Math.max(1.5, st.view.scale / 1.25) }); return; }
      if (mod) return;
      if (e.key === 'Escape') {
        if (draft.length) setDraft([]);
        else if (st.ghostSpecies) useStore.setState({ ghostSpecies: null });
        else if (st.bgAlign) useStore.setState({ bgAlign: null });
        else useStore.setState({ selection: [], selAnchor: null });
        setMeasure(null); setSnapMark(null);
        return;
      }
      if (e.key === 'Enter' && draft.length) { finishDraft(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (draft.length) { setDraft(draft.slice(0, -1)); return; }
        if (previewing) return;
        if (st.selAnchor && st.selection.includes(st.selAnchor.id)) {
          const { id, index } = st.selAnchor;
          st.update(p => {
            const path = shapePathOf(p as Project, id);
            if (!path) return;
            if (path.anchors.length <= (path.closed ? 3 : 2)) removeObjects(p as Project, new Set([id]));
            else path.anchors.splice(index, 1);
          });
          useStore.setState({ selAnchor: null });
        } else if (st.selection.length) {
          st.update(p => removeObjects(p as Project, new Set(st.selection)));
          useStore.setState({ selection: [], selAnchor: null });
        }
        return;
      }
      if (e.key.startsWith('Arrow') && (!st.selection.length || previewing)) {
        // no selection: arrows pan the view (screen directions)
        e.preventDefault();
        const step = (e.shiftKey ? 240 : 60) / st.view.scale;
        const [ux, uy] = rotScreen(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0, -st.view.rot);
        setView({ cx: st.view.cx + ux, cy: st.view.cy - uy });
        return;
      }
      if (e.key.startsWith('Arrow') && st.selection.length && !previewing) {
        e.preventDefault();
        const step = e.shiftKey ? DEFAULTS.nudgeBigM : DEFAULTS.nudgeM;
        // arrows move along the screen axes, whatever the view rotation
        const [ux, uy] = rotScreen(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0, -st.view.rot);
        const dlt = { x: ux, y: -uy };
        st.update(p => {
          for (const id of st.selection) {
            const o = findObject(p as Project, id);
            if (!o) continue;
            if (o.kind === 'plant') o.pos = add(o.pos, dlt); else o.path = translatePath(o.path, dlt);
          }
        });
        return;
      }
      const tools: Record<string, Tool> = { v: 'select', z: 'zone', b: 'zone', s: 'structure', p: 'area', l: 'path', t: 'trellis', g: 'terrain', d: 'datum', m: 'measure' };
      if (tools[k]) { setDraft([]); st.setTool(tools[k]); return; }
      if (k === 'f') useStore.setState({ fitRequest: st.fitRequest + 1 });
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') spaceDown.current = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  });

  // cancel an in-progress shape when the tool changes
  useEffect(() => { setDraft([]); setMeasure(null); setSnapMark(null); }, [tool]);

  // ---------- render helpers ----------
  curPx = px; curRot = rot;
  const sw = (n: number) => n * px;
  const isSel = (id: Id) => selection.includes(id);
  const heatOn = s.showHeatmap && !!s.sun;
  const dim = heatOn ? 0.45 : 1; // let the heatmap show through solid area fills

  const renderGuides = (c: Circle) => {
    const ms = measurePlant(ruleCtx, c)
      .filter(m => m.ruleId !== 'overhang' || m.actual < m.required)
      .sort((a, b) => a.actual - b.actual).slice(0, 3);
    return ms.map((m, i) => {
      const bad = m.actual < m.required - 1e-6;
      const mid = { x: (m.from.x + m.to.x) / 2, y: (m.from.y + m.to.y) / 2 };
      const text = m.ruleId === 'overhang'
        ? `over ${formatLength(-m.actual)} / max ${formatLength(-m.required)}`
        : `${formatLength(m.actual)} / need ${formatLength(m.required)}`;
      return (
        <g key={i} pointerEvents="none" className="guide">
          <line x1={m.from.x} y1={m.from.y} x2={m.to.x} y2={m.to.y} stroke={bad ? RED : '#555'} strokeWidth={sw(1)} />
          <Px x={mid.x} y={mid.y}>
            <text textAnchor="middle" y={-4} fontSize={11} fill={bad ? RED : '#333'} stroke="#fff" strokeWidth={3} paintOrder="stroke">{text}</text>
          </Px>
        </g>
      );
    });
  };

  const renderPlant = (pl: Plant, ghost = false) => {
    const sp = SPECIES_MAP[pl.speciesId];
    if (!sp) return null;
    const existing = !!pl.ignoreRules; // existing foliage: always black, never flagged
    const st = existing ? { fill: '#000000', fillOpacity: 0.35, stroke: '#000000', strokeOpacity: 1 } : resolvedStyle(pl, sp.color);
    const r = pl.targetCanopyDiameterM / 2;
    const bad = existing ? false : ghost ? checkPlant(ruleCtx, plantCircle(pl, settings.globalGapM)).length > 0 : violations.has(pl.id);
    const warn = warnings.get(pl.id);
    const icon = Math.max(12, Math.min(48, pl.targetCanopyDiameterM * scale * 0.45));
    return (
      <g key={pl.id} data-id={ghost ? undefined : pl.id} data-kind="plant" data-violation={bad ? 'true' : undefined}
        opacity={ghost ? 0.85 : pl.opacity ?? 1} pointerEvents={ghost ? 'none' : undefined} style={{ cursor: tool === 'select' ? 'move' : undefined }}>
        {bad && <title>{(violations.get(pl.id) ?? []).map(v => v.message).join('\n')}</title>}
        <circle cx={pl.pos.x} cy={pl.pos.y} r={r} fill={heatOn && !existing ? GRAY_FILL : st.fill} fillOpacity={heatOn ? (existing ? 0.25 : 0.12) : st.fillOpacity}
          stroke={bad ? 'none' : heatOn && !existing ? GRAY_STROKE : st.stroke} strokeOpacity={heatOn && !existing ? 0.9 : st.strokeOpacity} strokeWidth={sw(2)}
          strokeDasharray={existing ? `${sw(6)} ${sw(3)}` : undefined} data-existing={existing ? 'true' : undefined} />
        {bad && <circle className="violation" cx={pl.pos.x} cy={pl.pos.y} r={r} fill="none" stroke={RED} strokeWidth={sw(2.5)} pathLength={48} strokeDasharray="2 2" />}
        {isSel(pl.id) && !ghost && <circle cx={pl.pos.x} cy={pl.pos.y} r={r + sw(4)} fill={SEL} fillOpacity={0.08} stroke={SEL} strokeWidth={sw(1.5)} />}
        <circle cx={pl.pos.x} cy={pl.pos.y} r={Math.max(sw(2.5), 0.08)} fill="#5b4632" />
        <Px x={pl.pos.x} y={pl.pos.y}>
          {existing ? <ExistingFoliageIcon size={icon} /> : <image href={speciesIcon(sp)} x={-icon / 2} y={-icon / 2} width={icon} height={icon} />}
        </Px>
        {!ghost && !existing && (
          <Px x={pl.pos.x} y={pl.pos.y}>
            <StatusStack plant={pl} rPx={r * scale} sunHours={s.sun?.plantHours[pl.id]} computing={s.sunProgress != null} warnings={warn ?? []} />
          </Px>
        )}
        {s.showLabels && !ghost && (
          <Px x={pl.pos.x} y={pl.pos.y}>
            <text textAnchor="middle" y={r * scale + 13} fontSize={11} fill="#333" stroke="#fff" strokeWidth={3} paintOrder="stroke" pointerEvents="none">{pl.label}</text>
            <text textAnchor="middle" y={r * scale + 25} fontSize={9.5} fill="#555" stroke="#fff" strokeWidth={2.5} paintOrder="stroke" pointerEvents="none" data-testid="canopy-size">
              {formatCanopy(pl.targetCanopyDiameterM)}
            </text>
          </Px>
        )}
        {!ghost && tool === 'select' && selection.length === 1 && selection[0] === pl.id && !previewing && (
          <g data-testid="canopy-handle">
            <circle cx={pl.pos.x + r + sw(4)} cy={pl.pos.y} r={sw(10)} fill="transparent" data-canopy={pl.id} style={{ cursor: 'ew-resize' }} />
            <circle cx={pl.pos.x + r + sw(4)} cy={pl.pos.y} r={sw(6)} fill="#fff" stroke={SEL} strokeWidth={sw(1.5)} pointerEvents="none" />
            {canopyDrag?.id === pl.id && (
              <Px x={pl.pos.x + r} y={pl.pos.y}>
                <g transform="translate(18 -30)" pointerEvents="none" data-testid="canopy-readout">
                  <rect x={0} y={0} rx={12} width={170} height={24} fill="#18181b" />
                  <text x={10} y={16} fontSize={12} fill="#fafafa">{formatCanopy(pl.targetCanopyDiameterM)}<tspan fill="#a1a1aa">{`  was ${formatFeet(canopyDrag.was, 1)}`}</tspan></text>
                </g>
              </Px>
            )}
          </g>
        )}
      </g>
    );
  };

  const selOutline = (o: ShapeObject) => isSel(o.id) && (
    <path d={pathD(o.path)} fill="none" stroke={SEL} strokeWidth={sw(1.5)} strokeDasharray={`${sw(5)} ${sw(3)}`} pointerEvents="none" />
  );
  const hit = (o: ShapeObject, width = 10) => (
    <path d={pathD(o.path)} fill="none" stroke="transparent" strokeWidth={sw(width)} pointerEvents="stroke" />
  );

  const renderWalkPath = (w: Extract<AnyObject, { kind: 'path' }>) => {
    const st = resolvedStyle(w);
    const d = pathD(w.path);
    const common = { d, fill: 'none', strokeWidth: w.widthM, strokeLinejoin: 'round' as const, strokeOpacity: st.strokeOpacity };
    const custom = !!w.style.strokeColor;
    let body: React.ReactNode;
    if (w.pathStyle === 'dirt') {
      body = <><path {...common} stroke={st.stroke} strokeWidth={w.widthM + 0.2} strokeOpacity={0.35 * st.strokeOpacity} /><path {...common} stroke={st.stroke} /></>;
    } else if (w.pathStyle === 'gravel') {
      body = <><path {...common} stroke={st.stroke} />{!custom && <path {...common} stroke="url(#pat-gravel)" />}</>;
    } else if (w.pathStyle === 'flagstone') {
      body = custom ? <path {...common} stroke={st.stroke} strokeDasharray="0.55 0.08" /> : <path {...common} stroke="url(#pat-flagstone)" />;
    } else {
      const pts = flattenPath(w.path), L = polylineLength(pts);
      let treads = '';
      for (let t = DEFAULTS.stairTreadM; t < L; t += DEFAULTS.stairTreadM) {
        const { p, tangent } = pointAtLength(pts, t);
        const nx = -tangent.y * w.widthM / 2, ny = tangent.x * w.widthM / 2;
        treads += `M${p.x + nx} ${p.y + ny}L${p.x - nx} ${p.y - ny}`;
      }
      body = <><path {...common} stroke={st.stroke} /><path d={treads} stroke="#8d8d8d" strokeWidth={sw(1)} fill="none" /></>;
    }
    return <g key={w.id} data-id={w.id} data-kind="path" opacity={w.opacity ?? 1}>{body}{selOutline(w)}</g>;
  };

  const renderTrellis = (t: Extract<AnyObject, { kind: 'trellis' }>) => {
    const st = resolvedStyle(t);
    const bad = violations.has(t.id);
    const d = pathD(t.path);
    const icon = Math.max(12, Math.min(28, t.vineSpacingM * scale * 0.5));
    return (
      <g key={t.id} data-id={t.id} data-kind="trellis" data-violation={bad ? 'true' : undefined} opacity={t.opacity ?? 1}>
        {bad && <title>{violations.get(t.id)!.map(v => v.message).join('\n')}</title>}
        <path d={d} fill="none" stroke={heatOn ? GRAY_FILL : st.fill} strokeOpacity={heatOn ? 0.15 : st.fillOpacity} strokeWidth={t.foliageHalfWidthM * 2} strokeLinejoin="round" />
        <path d={d} fill="none" stroke={st.stroke} strokeOpacity={st.strokeOpacity} strokeWidth={sw(1.5)} />
        {(bad || isSel(t.id)) && (() => {
          // outline the whole foliage band, like a tree canopy
          const band = offsetOpenLine(flattenPath(t.path), t.foliageHalfWidthM + (bad ? 0 : sw(4)));
          const bd = band.map(r => polyD(r)).join('');
          const perim = band.reduce((acc, r) => acc + polylineLength(r, true), 0);
          return bad
            ? <path className="violation" d={bd} fill="none" stroke={RED} strokeWidth={sw(2.5)} pathLength={Math.max(12, Math.round((perim * scale) / 12)) * 4} strokeDasharray="2 2" data-testid="trellis-violation" />
            : <path d={bd} fill="none" stroke={SEL} strokeWidth={sw(1.5)} pointerEvents="none" />;
        })()}
        {postPositions(t, DEFAULTS.trellisPostMaxGapM).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={sw(3)} fill={st.stroke} />)}
        {vinePositions(t).map(v => (
          <Px key={v.index} x={v.pos.x} y={v.pos.y}>
            <title>{v.label}</title>
            {t.vineOverrides[v.index]?.color && <circle r={icon / 2 + 2} fill={t.vineOverrides[v.index].color} opacity={0.5} />}
            <image href={ICONS[SPECIES_MAP[t.species].icon]} x={-icon / 2} y={-icon / 2} width={icon} height={icon} />
          </Px>
        ))}
        {t.locked && (() => { const mid = trellisPivot(t); return <Px x={mid.x} y={mid.y}><g transform={`translate(0 ${-(t.foliageHalfWidthM * scale + 14)})`}><LockBadge /></g></Px>; })()}
        {s.showLabels && (() => {
          const mid = trellisPivot(t), n = vinePositions(t).length;
          return (
            <Px x={mid.x} y={mid.y}>
              <g transform={`translate(0 ${t.foliageHalfWidthM * scale + 14})`} pointerEvents="none" data-testid="trellis-label">
                <text textAnchor="middle" fontSize={11} fill="#333" stroke="#fff" strokeWidth={3} paintOrder="stroke">{t.label}</text>
                <text textAnchor="middle" y={12} fontSize={9.5} fill="#555" stroke="#fff" strokeWidth={2.5} paintOrder="stroke">{n} vine{n === 1 ? '' : 's'} · {formatLength(trellisLength(t))}</text>
              </g>
            </Px>
          );
        })()}

      </g>
    );
  };

  /** Sun-path diagram on the plan (Sun map on): the sun's arcs on Jun 21, the equinoxes and Dec 21, with hour lines. */
  const sunPathLayer = () => {
    const pts = project.zones.flatMap(z => flattenPath(z.path));
    if (!pts.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    const c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    const R = Math.min(60, Math.max(8, Math.max(x1 - x0, y1 - y0) * 0.6));
    const d = sunPath(project.settings.location.lat, project.settings.location.lon, project.settings.northAngleDeg);
    const P = (q: { x: number; y: number }) => `${c.x + q.x * R},${c.y + q.y * R}`;
    return (
      <g pointerEvents="none" data-testid="sun-path" opacity={0.85}>
        {[1, 2 / 3, 1 / 3].map((r, i) => <circle key={i} cx={c.x} cy={c.y} r={R * r} fill="none" stroke="#868e96" strokeWidth={sw(i ? 0.7 : 1.2)} strokeDasharray={i ? `${sw(3)} ${sw(3)}` : undefined} />)}
        <line x1={c.x - R} y1={c.y} x2={c.x + R} y2={c.y} stroke="#868e96" strokeWidth={sw(0.7)} />
        <line x1={c.x} y1={c.y - R} x2={c.x} y2={c.y + R} stroke="#868e96" strokeWidth={sw(0.7)} />
        {d.hourLines.map(h => <polyline key={h.hour} points={h.pts.map(P).join(' ')} fill="none" stroke="#adb5bd" strokeWidth={sw(0.8)} />)}
        {d.arcs.map(a => (
          <g key={a.id}>
            <polyline points={a.points.map(P).join(' ')} fill="none" stroke={a.color} strokeWidth={sw(2)} strokeLinecap="round" strokeLinejoin="round" />
            {a.points.filter(p => Number.isInteger(p.hour)).map(p => <circle key={p.hour} cx={c.x + p.x * R} cy={c.y + p.y * R} r={sw(2.2)} fill={a.color} />)}
          </g>
        ))}
        {d.arcs.find(a => a.id === 'equinox')!.points.filter(p => Number.isInteger(p.hour) && p.hour % 2 === 0).map(p => (
          <Px key={p.hour} x={c.x + p.x * R} y={c.y + p.y * R}>
            <text x={5} y={-4} fontSize={10} fontWeight={600} fill="#495057" stroke="#fff" strokeWidth={2.5} paintOrder="stroke">{`${((p.hour + 11) % 12) + 1}${p.hour < 12 ? 'a' : 'p'}`}</text>
          </Px>
        ))}
        <Px x={c.x + d.north.x * R} y={c.y + d.north.y * R}>
          <circle r={9} fill="#fff" stroke="#E03131" strokeWidth={1.5} /><text textAnchor="middle" y={4} fontSize={11} fontWeight={700} fill="#E03131">N</text>
        </Px>
        {d.arcs.map((a, i) => (
          <Px key={a.id} x={c.x - R} y={c.y - R}>
            <g transform={`translate(2 ${14 + i * 14})`}><line x1={0} y1={-3} x2={16} y2={-3} stroke={a.color} strokeWidth={2.5} /><text x={21} y={0} fontSize={10.5} fill="#333" stroke="#fff" strokeWidth={2.5} paintOrder="stroke">{a.label}</text></g>
          </Px>
        ))}
      </g>
    );
  };

  // the selected shape shows its points (Select or Edit points tool)
  const editShape = tool === 'select' && selection.length === 1 && !previewing ? findObject(project, selection[0]) : undefined;
  const ghost: Plant | null = s.ghostSpecies && cursor ? {
    id: '__ghost', kind: 'plant', speciesId: s.ghostSpecies, pos: cursor, label: '', locked: false, includeInOptimizer: true, style: {}, hidden: false,
    targetCanopyDiameterM: SPECIES_MAP[s.ghostSpecies].defaultTargetSpreadM!, heightLinked: true,
  } : null;
  const dragged = dragPlant ? project.plants.find(p => p.id === dragPlant) : null;

  // world square that covers the (possibly rotated) viewport, for the grid
  const half = Math.hypot(size.w, size.h) / 2 / scale;
  const vx0 = view.cx - half, vy0 = view.cy - half;
  const minor = DEFAULTS.minorGridM, major = settings.gridSpacingM;
  const showMinor = minor * scale >= 7;

  // scale bar
  const barFt = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter(f => f * M_PER_FT * scale <= 150).pop() ?? 1;
  const cursorCss = spaceDown.current ? 'grab' : tool === 'select' ? 'default' : 'crosshair';

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} style={{ width: size.w, height: size.h }} />
      <svg
        ref={svgRef} width={size.w} height={size.h} data-testid="plan" style={{ cursor: cursorCss }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onContextMenu={e => {
          // right-click (or long-press): select what is under the pointer, then the menu (CanvasMenu) acts on it
          const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null;
          if (id && !selection.includes(id)) useStore.setState({ selection: [id], selAnchor: null });
          else if (!id) useStore.setState({ selection: [], selAnchor: null });
        }}
        onPointerLeave={() => { if (!drag.current && !s.ghostSpecies) setCursor(null); }}
      >
        <g transform={`translate(${size.w / 2} ${size.h / 2}) rotate(${rot}) scale(${scale} ${-scale}) translate(${-view.cx} ${-view.cy})`}>
          <defs>
            <pattern id="grid-minor" width={minor} height={minor} patternUnits="userSpaceOnUse">
              <path d={`M${minor} 0H0V${minor}`} fill="none" stroke="#e9e9e9" strokeWidth={sw(1)} />
            </pattern>
            <pattern id="grid-major" width={major} height={major} patternUnits="userSpaceOnUse">
              <path d={`M${major} 0H0V${major}`} fill="none" stroke="#cfcfcf" strokeWidth={sw(1)} />
            </pattern>
            <pattern id="pat-gravel" width={0.5} height={0.5} patternUnits="userSpaceOnUse">
              {[[0.06, 0.08, 0.025], [0.22, 0.05, 0.02], [0.4, 0.12, 0.03], [0.12, 0.26, 0.03], [0.31, 0.3, 0.02], [0.45, 0.38, 0.025], [0.08, 0.43, 0.02], [0.26, 0.45, 0.028]]
                .map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={i % 2 ? '#a9a9a4' : '#8f8f8a'} />)}
            </pattern>
            <pattern id="pat-flagstone" width={1.2} height={1.2} patternUnits="userSpaceOnUse">
              {['M.04 .05L.5 .03L.56 .4L.3 .55L.03 .42Z', 'M.6 .04L1.15 .06L1.17 .36L.86 .5L.64 .38Z', 'M.05 .5L.28 .62L.4 1.0L.2 1.16L.03 1.1Z',
                'M.36 .62L.6 .46L.84 .58L.9 .95L.6 1.08L.46 .98Z', 'M.92 .56L1.17 .44L1.17 1.14L.96 1.02Z', 'M.26 1.19L.44 1.06L.6 1.16L.6 1.2L.26 1.2Z']
                .map((d, i) => <path key={i} d={d} fill="#B9B2A6" stroke="#a39c90" strokeWidth={0.012} />)}
            </pattern>
          </defs>

          {s.showGrid && <g pointerEvents="none">
            {showMinor && <rect x={vx0} y={vy0} width={2 * half} height={2 * half} fill="url(#grid-minor)" />}
            <rect x={vx0} y={vy0} width={2 * half} height={2 * half} fill="url(#grid-major)" />
          </g>}

          {/* the terrain model is not drawn in Plan for now (it showed up black); only an outline of the selected face, or of every face while the Ground shape tool is on, so it can still be edited */}
          {project.terrain.filter(f => isSel(f.id) || tool === 'terrain').map(f => {
            const sel = isSel(f.id);
            return (
              <g key={f.id} data-id={f.id} data-kind="terrain" opacity={f.opacity ?? 1}>
                <path d={pathD(f.path)} fill="none" stroke="#7a6a4c" strokeWidth={sw(1.2)} strokeDasharray={`${sw(4)} ${sw(2)}`} />
                {(sel || s.showLabels) && f.path.anchors.map((a, i) => (sel || (a.z ?? 0) !== 0) && (
                  <Px key={i} x={a.p.x} y={a.p.y}><text x={7} y={-6} fontSize={9.5} fill="#6b5a3a" stroke="#fff" strokeWidth={2.5} paintOrder="stroke" pointerEvents="none" data-testid="terrain-z">{formatLength(a.z ?? 0)}</text></Px>
                ))}
                {selOutline(f)}
              </g>
            );
          })}

          <g opacity={dim}>
            {project.areas.map(a => {
              const st = resolvedStyle(a);
              const w = warnings.get(a.id);
              const info = areaInfo(a);
              return (
                <g key={a.id} data-id={a.id} data-kind="area" data-generated={a.generatedBy ? 'true' : undefined} opacity={a.opacity ?? 1}>
                  <title>{`${a.label}: ${Math.round(info.sqft).toLocaleString()} sq ft${w ? '\n' + w.map(x => x.message).join('\n') : ''}`}</title>
                  <path d={pathD(a.path)} fill={st.fill} fillOpacity={st.fillOpacity} stroke={st.stroke} strokeOpacity={st.strokeOpacity} strokeWidth={sw(1.5)} />
                  <Px x={info.at.x} y={info.at.y}>
                    <AreaLabel area={a} scale={scale} />
                    {w && <g data-badge="warning" transform="translate(10 -9)"><title>{w.map(x => x.message).join('\n')}</title>
                      <circle r={6.5} fill="#F59F00" stroke="#fff" strokeWidth={1.5} /><text textAnchor="middle" y={4} fontSize={10} fontWeight={700} fill="#fff">!</text></g>}
                  </Px>
                  {selOutline(a)}
                </g>
              );
            })}
            {project.paths.map(renderWalkPath)}
          </g>

          {shadows.length > 0 && (
            <g pointerEvents="none" data-testid="shadows">
              {shadows.map((sh, i) => <path key={i} d={sh.rings.map(r => polyD(r)).join('')} fill="#222" fillOpacity={0.32 * sh.density} />)}
            </g>
          )}

          {s.showHeatmap && s.showSunPath && sunPathLayer()}

          {project.structures.map(st0 => {
            const st = resolvedStyle(st0);
            const c = s.showLabels ? centroid(flattenPath(st0.path)) : null;
            return (
              <g key={st0.id} data-id={st0.id} data-kind="structure" opacity={st0.opacity ?? 1}>
                {/* opaque white backing so the fill opacity tints over paper instead of showing the background image through */}
                {(st0.opacity ?? 1) >= 1 && <path d={pathD(st0.path)} fill="#fff" stroke="none" />}
                <path d={pathD(st0.path)} fill={st.fill} fillOpacity={st.fillOpacity} stroke={st.stroke} strokeOpacity={st.strokeOpacity} strokeWidth={sw(2)} />
                {c && <Px x={c.x} y={c.y}><text textAnchor="middle" y={4} fontSize={11} fill="#3B4A5A" pointerEvents="none">{st0.label}</text></Px>}
                {selOutline(st0)}
              </g>
            );
          })}
          {project.trellises.map(renderTrellis)}

          {s.showZones && envelope.map((ring, i) => <path key={i} d={polyD(ring)} fill="none" stroke="#999" strokeWidth={sw(1)} strokeDasharray={`${sw(6)} ${sw(4)}`} pointerEvents="none" />)}
          {s.showZones && project.zones.map(z => {
            const st = resolvedStyle(z);
            const pts = flattenPath(z.path);
            const top = pts.reduce((a, b) => (toScreen(b).y < toScreen(a).y ? b : a), pts[0]);
            const optZone = s.panel === 'optimizer' && s.opt.zoneId === z.id;
            return (
              <g key={z.id} data-id={z.id} data-kind="zone" opacity={z.opacity ?? 1}>
                <path d={pathD(z.path)} fill={optZone ? '#1c7ed6' : st.fill} fillOpacity={optZone ? 0.05 : st.fillOpacity} stroke={st.stroke} strokeOpacity={st.strokeOpacity} strokeWidth={sw(2)} pointerEvents="none" />
                {hit(z)}
                {selOutline(z)}
                {s.showLabels && top && <Px x={top.x} y={top.y}><text y={-6} fontSize={11} fill="#555" stroke="#fff" strokeWidth={3} paintOrder="stroke" pointerEvents="none">{z.label}</text></Px>}
              </g>
            );
          })}

          {project.plants.map(p => renderPlant(p))}
          {dragged && !dragged.ignoreRules && renderGuides(plantCircle(dragged, settings.globalGapM))}
          {ghost && <>{renderPlant(ghost, true)}{renderGuides(plantCircle(ghost, settings.globalGapM))}</>}

          {project.datum && (
            <Px x={project.datum.x} y={project.datum.y}>
              <g pointerEvents="none" data-testid="datum">
                <circle r={6} fill="none" stroke="#d6336c" strokeWidth={1.5} /><path d="M-10 0H10M0 -10V10" stroke="#d6336c" strokeWidth={1.5} />
                <text x={10} y={-8} fontSize={10} fill="#d6336c">datum</text>
              </g>
            </Px>
          )}

          {/* direct-select anchors and handles */}
          {editShape && editShape.kind !== 'plant' && (
            <g>
              {editShape.path.anchors.map((a, i) => {
                const n = editShape.path.anchors.length;
                void n;
                const near = selAnchor && selAnchor.id === editShape.id && selAnchor.index === i; // tangents only on the selected point
                const active = selAnchor?.id === editShape.id && selAnchor.index === i;
                return (
                  <g key={i}>
                    {near && (['in', 'out'] as const).map(h => a[h] && (
                      <g key={h}>
                        <line x1={a.p.x} y1={a.p.y} x2={a[h]!.x} y2={a[h]!.y} stroke={SEL} strokeWidth={sw(1)} pointerEvents="none" />
                        <circle cx={a[h]!.x} cy={a[h]!.y} r={sw(4)} fill="#fff" stroke={SEL} strokeWidth={sw(1.5)} data-anchor={i} data-handle={h} style={{ cursor: 'pointer' }} />
                      </g>
                    ))}
                    <circle cx={a.p.x} cy={a.p.y} r={sw(6)} fill={active ? SEL : '#fff'} stroke={SEL} strokeWidth={sw(2)}
                      data-anchor={i} style={{ cursor: 'pointer' }} />
                  </g>
                );
              })}
            </g>
          )}

          {/* pen draft */}
          {draft.length > 0 && (
            <g pointerEvents="none">
              <path d={pathD({ anchors: draft, closed: false })} fill="none" stroke={SEL} strokeWidth={sw(1.5)} />
              {cursor && !drag.current && <line x1={draft[draft.length - 1].p.x} y1={draft[draft.length - 1].p.y} x2={cursor.x} y2={cursor.y} stroke={SEL} strokeWidth={sw(1)} strokeDasharray={`${sw(4)} ${sw(3)}`} />}
              {draft.map((a, i) => (
                <g key={i}>
                  {a.out && <line x1={a.in!.x} y1={a.in!.y} x2={a.out.x} y2={a.out.y} stroke={SEL} strokeWidth={sw(1)} />}
                  <rect x={a.p.x - sw(3.5)} y={a.p.y - sw(3.5)} width={sw(7)} height={sw(7)} fill={i === 0 ? SEL : '#fff'} stroke={SEL} strokeWidth={sw(1.5)} />
                </g>
              ))}
              {cursor && draft.length >= 1 && (
                <Px x={cursor.x} y={cursor.y}><text x={12} y={-8} fontSize={11} fill="#333" stroke="#fff" strokeWidth={3} paintOrder="stroke">{formatLength(dist(cursor, draft[draft.length - 1].p))}</text></Px>
              )}
            </g>
          )}

          {snapMark && <circle cx={snapMark.x} cy={snapMark.y} r={sw(7)} fill="none" stroke="#e8590c" strokeWidth={sw(1.5)} pointerEvents="none" data-testid="snap" />}

          {measure && (
            <g pointerEvents="none">
              <line x1={measure.a.x} y1={measure.a.y} x2={measure.b.x} y2={measure.b.y} stroke="#e8590c" strokeWidth={sw(1.5)} />
              <Px x={(measure.a.x + measure.b.x) / 2} y={(measure.a.y + measure.b.y) / 2}>
                <text textAnchor="middle" y={-6} fontSize={12} fontWeight={600} fill="#e8590c" stroke="#fff" strokeWidth={3} paintOrder="stroke" data-testid="measure">{formatLength(dist(measure.a, measure.b))}</text>
              </Px>
            </g>
          )}


          {s.bgAlign && project.background && (() => {
            const t = project.background!.transform, r = (t.rotationDeg * Math.PI) / 180;
            const toW = (a: Vec2) => ({ x: t.offset.x + t.scale * (a.x * Math.cos(r) - a.y * Math.sin(r)), y: t.offset.y + t.scale * (a.x * Math.sin(r) + a.y * Math.cos(r)) });
            return (
              <g pointerEvents="none">
                {s.bgAlign!.imagePts.map((a, i) => { const w = toW(a); return <Px key={i} x={w.x} y={w.y}><circle r={6} fill="#e8590c" /><text x={9} y={4} fontSize={12} fill="#e8590c" fontWeight={700}>{i + 1}</text></Px>; })}
                {s.bgAlign!.planPts.map((w, i) => <Px key={i} x={w.x} y={w.y}><circle r={6} fill="none" stroke={SEL} strokeWidth={2} /><text x={9} y={4} fontSize={12} fill={SEL} fontWeight={700}>{i + 1}</text></Px>)}
              </g>
            );
          })()}
        </g>
        {box && <rect x={Math.min(box.a.x, box.b.x)} y={Math.min(box.a.y, box.b.y)} width={Math.abs(box.a.x - box.b.x)} height={Math.abs(box.a.y - box.b.y)}
          fill="#1c7ed6" fillOpacity={0.08} stroke={SEL} strokeWidth={1} pointerEvents="none" />}
      </svg>

      {/* overlays */}
      <div className="view-tools"><Compass /></div>
      <AxisGizmo dirs={planAxisDirs(rot)} />
      <div className="scalebar"><div style={{ width: barFt * M_PER_FT * scale }} /><span>{barFt} ft</span></div>
      {s.showHeatmap && <HeatLegend />}
      {previewing && <div className="banner">Previewing layout {s.opt.preview + 1} — choose “Apply” in the Optimizer panel to keep it</div>}
      {s.ghostSpecies && <div className="banner">Click or drop on the plan to place {speciesName(SPECIES_MAP[s.ghostSpecies])} · Esc to cancel</div>}
    </div>
  );
}

function Compass() {
  const angle = useStore(s => s.project.settings.northAngleDeg);
  const rot = useStore(s => s.view.rot);
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const set = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const a = Math.round((Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI);
    // the compass shows north as seen on screen, so remove the view rotation before storing
    const north = a - useStore.getState().view.rot;
    useStore.getState().update(p => { p.settings.northAngleDeg = ((north % 360) + 360) % 360; }, { history: false });
  };
  return (
    <div
      className="compass" ref={ref} title="Drag to set true north" data-testid="compass"
      onPointerDown={e => { dragging.current = true; (e.target as Element).setPointerCapture(e.pointerId); useStore.getState().checkpoint(); set(e); }}
      onPointerMove={e => { if (dragging.current) set(e); }}
      onPointerUp={() => { dragging.current = false; }}
    >
      <svg viewBox="-32 -32 64 64" width={64} height={64}>
        <circle r={29} fill="#fff" stroke="#bbb" />
        <g transform={`rotate(${angle + rot})`}>
          <path d="M0 -25L7 0H-7Z" fill="#E03131" /><path d="M0 25L7 0H-7Z" fill="#adb5bd" />
          <text y={-11} textAnchor="middle" fontSize={9} fontWeight={700} fill="#fff" pointerEvents="none">N</text>
        </g>
      </svg>
      <span title="True north, relative to the plan's up direction">N {Math.round(angle)}°</span>
    </div>
  );
}
