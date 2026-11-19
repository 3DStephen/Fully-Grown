// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Pure helpers for the 3D viewer (SPEC §13, first slice). No three.js here so they stay unit-testable.
import type { Project, Settings, TerrainFace, Trellis, Vec2, WalkPath } from '../types';
import { groundAt, pathProfile, terrainOutline, triangulate, trellisZ, type Ground } from './ground';
import { DEFAULTS } from './config';
import { bbox, flattenPath, segmentBand } from './geometry';
import { allObjects } from './factory';
import { SPECIES_MAP } from '../data';
import { canopyEllipsoid } from './plants';
import { sunDirection, type SunDir } from './sun/solar';

export type ShadeMode = 'clay' | 'color';
export type CamPreset = 'iso' | 'top' | 'south';

/** Plan frame (x right, y up-screen, z up) → three.js world (Y up): same mapping as the Web export preset. */
export const planToWorld = (x: number, y: number, z = 0): [number, number, number] => [x, z, -y];
/** three.js world → plan frame. */
export const worldToPlan = (wx: number, _wy: number, wz: number): Vec2 => ({ x: wx, y: -wz });

/** Clay palette: a few warm grays, nothing saturated. Color mode uses the 2D styles instead. */
export const CLAY = {
  background: '#e9ecef',
  ground: '#ece8df',
  shape: '#d8d2c6',      // areas, paths
  structure: '#bdb6a9',
  trunk: '#8f8578',
  foliage: '#c7c9b2',
  existing: '#6b6b6b',
  post: '#8f8578',
  zoneLine: '#333333',
  selected: '#1c7ed6',
};

export interface SceneBounds { cx: number; cy: number; radius: number; minX: number; minY: number; maxX: number; maxY: number }

/** Horizontal extent of everything in the plan (plan frame). Empty plans get a 30 m circle around the origin. */
export function sceneBounds(project: Project, extra: Vec2[] = []): SceneBounds {
  const pts: Vec2[] = [...extra];
  for (const o of allObjects(project)) {
    if (o.kind === 'plant') {
      const sp = SPECIES_MAP[o.speciesId];
      const r = sp ? canopyEllipsoid(o, sp).a : 1;
      pts.push({ x: o.pos.x - r, y: o.pos.y - r }, { x: o.pos.x + r, y: o.pos.y + r });
    } else pts.push(...flattenPath(o.path));
  }
  if (pts.length < 2) return { cx: 0, cy: 0, radius: 30, minX: -30, minY: -30, maxX: 30, maxY: 30 };
  const b = bbox(pts);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const radius = Math.max(5, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 2);
  return { cx, cy, radius, ...b };
}

export interface SceneSun { dir: SunDir | null; month: number; night: boolean }

/**
 * Light direction for the viewer: always the Sun tab's scrubber date and time (the only time control in the app),
 * whether or not 2D shadows are switched on. Below the horizon → night (no sun light).
 */
export function sceneSun(settings: Settings, scrub: { date: string; minutes: number }): SceneSun {
  const [y, m, d] = scrub.date.split('-').map(Number);
  if (!y || !m || !d) return { dir: null, month: 6, night: true };
  const dir = sunDirection(new Date(y, m - 1, d, 0, scrub.minutes), settings.location.lat, settings.location.lon, settings.northAngleDeg);
  const night = dir.altitudeDeg <= DEFAULTS.minSunAltitudeDeg;
  return { dir: night ? null : dir, month: m, night };
}

/** Flat polygons that make up a walking path: one band per segment plus a disc at each joint (plan frame). */
export function pathPolygons(w: WalkPath): { bands: Vec2[][]; joints: Vec2[] } {
  const pts = flattenPath(w.path);
  const bands: Vec2[][] = [];
  for (let i = 1; i < pts.length; i++) bands.push(segmentBand(pts[i - 1], pts[i], w.widthM / 2));
  return { bands, joints: pts.length > 2 ? pts.slice(1, -1) : [] };
}

/** Camera placement for a preset view around the scene bounds (world frame). */
export function presetCamera(preset: CamPreset, b: SceneBounds, fovDeg = 45): { position: [number, number, number]; target: [number, number, number] } {
  const target = planToWorld(b.cx, b.cy, 0);
  const dist = (b.radius * 1.15) / Math.tan((fovDeg * Math.PI) / 360);
  switch (preset) {
    case 'top': return { position: [target[0], dist, target[2] + 0.001], target }; // tiny offset keeps OrbitControls' up vector stable
    case 'south': return { position: [target[0], dist * 0.35, target[2] + dist * 0.95], target };
    default: { // iso: from the south-west, 35° above the ground
      const e = (35 * Math.PI) / 180;
      return { position: [target[0] - dist * Math.cos(e) * 0.7071, dist * Math.sin(e), target[2] + dist * Math.cos(e) * 0.7071], target };
    }
  }
}

/** Fly-to target for an object: its center and a camera distance that frames it. */
export function objectFocus(project: Project, id: string): { center: Vec2; radius: number; height: number } | null {
  const o = allObjects(project).find(x => x.id === id);
  if (!o) return null;
  if (o.kind === 'plant') {
    const sp = SPECIES_MAP[o.speciesId];
    const e = sp ? canopyEllipsoid(o, sp) : { cx: o.pos.x, cy: o.pos.y, cz: 1, a: 1, b: 1 };
    return { center: { x: e.cx, y: e.cy }, radius: Math.max(2, e.a * 2), height: e.cz - (o.elevationOverrideM ?? 0) }; // above its base
  }
  const pts = flattenPath(o.path);
  if (!pts.length) return null;
  const b = bbox(pts);
  const h = o.kind === 'structure' ? o.heightM / 2 : o.kind === 'trellis' ? o.heightM / 2 : 0;
  return { center: { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, radius: Math.max(3, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 2 + (o.kind === 'path' ? o.widthM : 0)), height: h };
}

/** Full size and opacity within `label3dFullM` of the camera; beyond that it shrinks and fades, gone past `label3dHideM`. */
export function labelFade(distM: number): { k: number; opacity: number } {
  const near = DEFAULTS.label3dFullM, far = DEFAULTS.label3dHideM;
  if (distM <= near) return { k: 1, opacity: 1 };
  if (distM >= far) return { k: 0, opacity: 0 };
  const t = 1 - (distM - near) / (far - near);                 // 1 at near, 0 at far
  return { k: DEFAULTS.label3dMinScale + (1 - DEFAULTS.label3dMinScale) * t, opacity: t };
}

// ---------- geometry on the ground (plan frame, flat arrays ready for a BufferGeometry) ----------
/**
 * Lay a flat polygon on the ground: triangulate it, split triangles until no edge is longer than `maxEdge` (only
 * when the ground isn't flat), and give every vertex the ground height + `lift`. Returns x, y, z per vertex.
 */
export function drapePolygon(poly: Vec2[], ground: Ground | null, lift: number, maxEdge = 0.75): Float32Array {
  const idx = triangulate(poly);
  const tris: number[] = [];
  for (const i of idx) tris.push(poly[i].x, poly[i].y);
  const out: number[] = [];
  const stack: [number[], number][] = [];
  for (let t = 0; t < tris.length; t += 6) stack.push([tris.slice(t, t + 6), 0]);
  while (stack.length) {
    const [t, depth] = stack.pop()!;
    const [ax, ay, bx, by, cx, cy] = t;
    const longest = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy));
    if (ground && longest > maxEdge && depth < 9) {
      const abx = (ax + bx) / 2, aby = (ay + by) / 2, bcx = (bx + cx) / 2, bcy = (by + cy) / 2, cax = (cx + ax) / 2, cay = (cy + ay) / 2;
      stack.push([[ax, ay, abx, aby, cax, cay], depth + 1], [[abx, aby, bx, by, bcx, bcy], depth + 1], [[cax, cay, bcx, bcy, cx, cy], depth + 1], [[abx, aby, bcx, bcy, cax, cay], depth + 1]);
      continue;
    }
    for (let k = 0; k < 6; k += 2) out.push(t[k], t[k + 1], groundAt(ground, { x: t[k], y: t[k + 1] }) + lift);
  }
  return Float32Array.from(out);
}

/** A polyline lifted onto the ground, resampled every `step` m (for zone outlines). */
export function drapeLine(pts: Vec2[], ground: Ground | null, lift: number, step = 0.5): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    out.push([a.x, a.y, groundAt(ground, a) + lift]);
    const b = pts[i + 1];
    if (!b || !ground) continue;
    const n = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / step);
    for (let k = 1; k < n; k++) { const q = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }; out.push([q.x, q.y, groundAt(ground, q) + lift]); }
  }
  return out;
}

/** A walking path as a ribbon following its height profile (pathProfile), `lift` above it. */
export function pathRibbon(w: WalkPath, ground: Ground | null, lift: number): Float32Array {
  const prof = pathProfile(w, ground, 0.3);
  const out: number[] = [];
  const h = w.widthM / 2;
  const side = prof.map((s, i) => {
    const a = prof[Math.max(0, i - 1)].p, b = prof[Math.min(prof.length - 1, i + 1)].p;
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l, z = s.z + lift;
    return [[s.p.x + nx * h, s.p.y + ny * h, z], [s.p.x - nx * h, s.p.y - ny * h, z]] as const;
  });
  for (let i = 1; i < side.length; i++) {
    const [l0, r0] = side[i - 1], [l1, r1] = side[i];
    out.push(...l0, ...r0, ...l1, ...l1, ...r0, ...r1);
  }
  return Float32Array.from(out);
}

/**
 * Stairs as real steps: the path's height change is split into risers of about `stairRiseM`, and the path's length into
 * that many equal treads; each step is a block from below the ground up to its tread. A path with (almost) no height
 * change is a single flat slab. Both ends of the stair line up with the ground (rising: the first tread is one riser up).
 */
export function stairSteps(w: WalkPath, ground: Ground | null, lift: number): Float32Array {
  const prof = pathProfile(w, ground, 0.1);
  if (prof.length < 2) return new Float32Array();
  const cum = [0];
  for (let i = 1; i < prof.length; i++) cum.push(cum[i - 1] + Math.hypot(prof[i].p.x - prof[i - 1].p.x, prof[i].p.y - prof[i - 1].p.y));
  const L = cum[cum.length - 1];
  if (L < 1e-6) return new Float32Array();
  const h = w.widthM / 2, drop = prof[prof.length - 1].z - prof[0].z;
  const n = Math.abs(drop) >= DEFAULTS.stairRiseM / 2 ? Math.max(1, Math.round(Math.abs(drop) / DEFAULTS.stairRiseM)) : 1;
  const rps = drop / n;
  const at = (s: number) => {                          // profile point at distance s along the path, with its sideways direction
    let i = 1;
    while (i < prof.length - 1 && cum[i] < s) i++;
    const a = prof[i - 1], b = prof[i], f = cum[i] > cum[i - 1] ? (s - cum[i - 1]) / (cum[i] - cum[i - 1]) : 0;
    const dx = b.p.x - a.p.x, dy = b.p.y - a.p.y, l = Math.hypot(dx, dy) || 1;
    const x = a.p.x + dx * f, y = a.p.y + dy * f;
    return { l: [x - (dy / l) * h, y + (dx / l) * h] as const, r: [x + (dy / l) * h, y - (dx / l) * h] as const, z: a.z + (b.z - a.z) * f };
  };
  const out: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let k = 0; k < n; k++) {
    const s0 = (k * L) / n, s1 = ((k + 1) * L) / n;
    const top = prof[0].z + (drop >= 0 ? (k + 1) * rps : k * rps) + lift;
    const cuts = [s0, ...cum.filter(c => c > s0 + 1e-6 && c < s1 - 1e-6), s1].map(at);
    const bottom = Math.min(top - Math.max(Math.abs(rps), 0.08), ...cuts.map(c => c.z)) - 0.02;
    for (let i = 1; i < cuts.length; i++) {
      const p = cuts[i - 1], q = cuts[i];
      quad([...p.l, top], [...q.l, top], [...q.r, top], [...p.r, top]);                       // tread
      quad([...p.l, bottom], [...q.l, bottom], [...q.l, top], [...p.l, top]);                 // left side
      quad([...p.r, top], [...q.r, top], [...q.r, bottom], [...p.r, bottom]);                 // right side
    }
    const f = cuts[0], e = cuts[cuts.length - 1];
    quad([...f.l, bottom], [...f.r, bottom], [...f.r, top], [...f.l, top]);                   // riser (front)
    quad([...e.r, bottom], [...e.l, bottom], [...e.l, top], [...e.r, top]);                   // back
  }
  return Float32Array.from(out);
}

const box = (out: number[], q: Vec2[], z0: number, z1: number) => {
  const v = (p: Vec2, z: number) => [p.x, p.y, z];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  const [a, b, c, d] = q;
  quad(v(a, z1), v(b, z1), v(c, z1), v(d, z1));         // top
  quad(v(d, z0), v(c, z0), v(b, z0), v(a, z0));         // bottom
  for (let i = 0; i < 4; i++) { const p = q[i], n = q[(i + 1) % 4]; quad(v(p, z0), v(n, z0), v(n, z1), v(p, z1)); }
};
/** Vine foliage as boxes ≤ trellisSegmentM long, each standing on the ground under it (plus the row's offset). */
export function trellisBoxes(t: Trellis, line: Vec2[], ground: Ground | null, segM: number, foliageBottomM: number): Float32Array {
  const out: number[] = [];
  const z0 = Math.min(foliageBottomM, t.heightM);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    const m = ground ? Math.max(1, Math.ceil(L / segM)) : 1;
    const nx = (-(b.y - a.y) / L) * t.foliageHalfWidthM, ny = ((b.x - a.x) / L) * t.foliageHalfWidthM;
    for (let k = 0; k < m; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / m, y: a.y + ((b.y - a.y) * k) / m }, q = { x: a.x + ((b.x - a.x) * (k + 1)) / m, y: a.y + ((b.y - a.y) * (k + 1)) / m };
      const base = (trellisZ(t, ground, p) + trellisZ(t, ground, q)) / 2;
      box(out, [{ x: p.x + nx, y: p.y + ny }, { x: q.x + nx, y: q.y + ny }, { x: q.x - nx, y: q.y - ny }, { x: p.x - nx, y: p.y - ny }], base + z0, base + t.heightM);
    }
  }
  return Float32Array.from(out);
}

/** Terrain faces as triangles with their own point heights. */
export function terrainMesh(faces: TerrainFace[]): Float32Array {
  const out: number[] = [];
  for (const f of faces) {
    const pts = terrainOutline(f);
    for (const i of triangulate(pts)) out.push(pts[i].x, pts[i].y, pts[i].z);
  }
  return Float32Array.from(out);
}
