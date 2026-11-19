// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Ground heights (SPEC §13.4): one height grid per ground source (imported scan or hand-built terrain), used for the
// elevation of everything in 2D, 3D and the sun analysis, and for terrain shadows. Pure: no three.js, runs in workers.
import type { Anchor, PenPath, Plant, PlantingZone, Structure, TerrainFace, Trellis, Vec2, WalkPath } from '../types';
import { DEFAULTS } from './config';
import { flattenPath, flattenSegment, polylineLength } from './geometry';

/** Regular grid of heights in its own frame; NaN = no surface there. Cell (i, j) center = (minX + (i+½)·cell, minY + (j+½)·cell). */
export interface Heightfield { minX: number; minY: number; cell: number; nx: number; ny: number; z: Float32Array }
/** Grid frame → plan: plan_xy = offset + R(rotationDeg) · scale · grid_xy; plan_z = elevationM + scale · grid_z. */
export interface GroundPlace { offset: Vec2; rotationDeg: number; scale: number; elevationM: number }
/** What things stand on. null = flat ground at z = 0. */
export interface Ground { hf: Heightfield; place: GroundPlace }

export const IDENTITY_PLACE: GroundPlace = { offset: { x: 0, y: 0 }, rotationDeg: 0, scale: 1, elevationM: 0 };

// ---------- building grids ----------
/**
 * Rasterize triangles (9 numbers each: x, y, z × 3, grid frame) into a height grid keeping the highest surface
 * (a scan's roofs and canopies are part of its surface). Tiny triangles that miss every cell center still mark
 * the cells under their corners; single-cell holes are filled from their neighbours.
 */
export function rasterize(tris: Float32Array, maxCells = 600, minCell = 0.05): Heightfield | null {
  if (tris.length < 9) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i + 1];
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const cell = Math.max(minCell, Math.max(maxX - minX, maxY - minY) / maxCells);
  const nx = Math.max(1, Math.ceil((maxX - minX) / cell)), ny = Math.max(1, Math.ceil((maxY - minY) / cell));
  const z = new Float32Array(nx * ny).fill(NaN);
  const put = (c: number, v: number) => { if (!(z[c] >= v)) z[c] = v; };
  for (let t = 0; t < tris.length; t += 9) {
    const ax = tris[t], ay = tris[t + 1], az = tris[t + 2], bx = tris[t + 3], by = tris[t + 4], bz = tris[t + 5], cx = tris[t + 6], cy = tris[t + 7], cz = tris[t + 8];
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - minX) / cell - 0.5)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) - minX) / cell - 0.5));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - minY) / cell - 0.5)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by, cy) - minY) / cell - 0.5));
    if (Math.abs(det) > 1e-12) {
      for (let j = j0; j <= j1; j++) {
        const py = minY + (j + 0.5) * cell;
        for (let i = i0; i <= i1; i++) {
          const px = minX + (i + 0.5) * cell;
          const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det;
          const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det;
          const l3 = 1 - l1 - l2;
          if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
          put(j * nx + i, l1 * az + l2 * bz + l3 * cz);
        }
      }
    }
    for (const [x, y, v] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
      const i = Math.min(nx - 1, Math.max(0, Math.floor((x - minX) / cell))), j = Math.min(ny - 1, Math.max(0, Math.floor((y - minY) / cell)));
      put(j * nx + i, v);
    }
  }
  // fill isolated holes (cells with ≥ 5 of 8 neighbours set)
  const out = z.slice();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i;
    if (!Number.isNaN(z[c])) continue;
    let sum = 0, n = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if ((di || dj) && ii >= 0 && jj >= 0 && ii < nx && jj < ny && !Number.isNaN(z[jj * nx + ii])) { sum += z[jj * nx + ii]; n++; }
    }
    if (n >= 5) out[c] = sum / n;
  }
  return { minX, minY, cell, nx, ny, z: out };
}

/** A path's outline with a height per point: anchors give the heights, curve points between them are interpolated. */
export function outline3D(path: PenPath, zOf: (a: Anchor) => number): { x: number; y: number; z: number }[] {
  const n = path.anchors.length, out: { x: number; y: number; z: number }[] = [];
  const segs = path.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = path.anchors[i], b = path.anchors[(i + 1) % n];
    const za = zOf(a), zb = zOf(b);
    const pts = [a.p, ...flattenSegment(path, i)];
    const L = polylineLength(pts);
    let s = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      out.push({ x: pts[k].x, y: pts[k].y, z: L > 0 ? za + (zb - za) * (s / L) : za });
      s += Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
    }
  }
  return out;
}
/** Height of a hand-built terrain face's outline points: anchors carry z. */
export const terrainOutline = (f: TerrainFace) => outline3D(f.path, a => a.z ?? 0);

/** Height of a garden area's point: its own z (snapped in 3D), else the ground under it. */
export const zoneAnchorZ = (a: Anchor, g: Ground | null) => a.z ?? groundAt(g, a.p);
/** A garden area's outline in 3D: straight lines between its points (curves interpolate between the point heights). */
export const zoneOutline = (z: { path: PenPath }, g: Ground | null) => outline3D(z.path, a => zoneAnchorZ(a, g));

/**
 * Surface height of the garden areas that do not follow the ground (`conformToModel` off): a triangulated surface through
 * their points, so a tree canopy or a roof in the scan under the area doesn't count as its ground. Returns NaN outside them.
 */
export function zoneSurface(zones: { path: PenPath; conformToModel?: boolean }[], g: Ground | null): (x: number, y: number) => number {
  const tris: { x0: number; y0: number; x1: number; y1: number; v: number[] }[] = [];
  for (const z of zones) {
    if (z.conformToModel) continue;
    const pts = zoneOutline(z, g);
    if (pts.length < 3) continue;
    const idx = triangulate(pts);
    for (let k = 0; k < idx.length; k += 3) {
      const a = pts[idx[k]], b = pts[idx[k + 1]], c = pts[idx[k + 2]];
      tris.push({ x0: Math.min(a.x, b.x, c.x), x1: Math.max(a.x, b.x, c.x), y0: Math.min(a.y, b.y, c.y), y1: Math.max(a.y, b.y, c.y), v: [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z] });
    }
  }
  return (x, y) => {
    for (const t of tris) {
      if (x < t.x0 || x > t.x1 || y < t.y0 || y > t.y1) continue;
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.v;
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(det) < 1e-12) continue;
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det, l3 = 1 - l1 - l2;
      if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
      return l1 * az + l2 * bz + l3 * cz;
    }
    return NaN;
  };
}

/** Ear-clipping triangulation of a simple polygon (either winding). Returns index triples. */
export function triangulate(poly: Vec2[]): number[] {
  const n = poly.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a.x * b.y - b.x * a.y; }
  const idx = Array.from({ length: n }, (_, i) => i);
  if (area < 0) idx.reverse();
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const inTri = (p: Vec2, a: Vec2, b: Vec2, c: Vec2) => cross(a, b, p) >= -1e-12 && cross(b, c, p) >= -1e-12 && cross(c, a, p) >= -1e-12;
  const out: number[] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
      const a = poly[ia], b = poly[ib], c = poly[ic];
      if (cross(a, b, c) <= 1e-12) continue; // reflex or degenerate
      let ear = true;
      for (const m of idx) if (m !== ia && m !== ib && m !== ic && inTri(poly[m], a, b, c)) { ear = false; break; }
      if (!ear) continue;
      out.push(ia, ib, ic);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break; // self-intersecting outline: give up on the rest
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

/** All terrain faces as triangles (plan frame, 9 numbers each). */
export function terrainTriangles(faces: TerrainFace[]): Float32Array {
  const out: number[] = [];
  for (const f of faces) {
    const pts = terrainOutline(f);
    const tri = triangulate(pts);
    for (const i of tri) out.push(pts[i].x, pts[i].y, pts[i].z);
  }
  return Float32Array.from(out);
}
export const terrainGround = (faces: TerrainFace[]): Ground | null => {
  if (!faces.length) return null;
  const hf = rasterize(terrainTriangles(faces), 500, 0.1);
  return hf ? { hf, place: IDENTITY_PLACE } : null;
};

// ---------- lookups ----------
/** Bilinear height in the grid frame; NaN where there is no surface. */
export function sampleGrid(hf: Heightfield, x: number, y: number): number {
  const fx = (x - hf.minX) / hf.cell - 0.5, fy = (y - hf.minY) / hf.cell - 0.5;
  if (fx < -1 || fy < -1 || fx > hf.nx || fy > hf.ny) return NaN;
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
  let sum = 0, wsum = 0;
  for (let dj = 0; dj <= 1; dj++) for (let di = 0; di <= 1; di++) {
    const ii = Math.min(hf.nx - 1, Math.max(0, i + di)), jj = Math.min(hf.ny - 1, Math.max(0, j + dj));
    const v = hf.z[jj * hf.nx + ii];
    if (Number.isNaN(v)) continue;
    const w = (di ? tx : 1 - tx) * (dj ? ty : 1 - ty);
    sum += v * w; wsum += w;
  }
  return wsum > 1e-6 ? sum / wsum : NaN;
}
const toGrid = (pl: GroundPlace, x: number, y: number): Vec2 => {
  const a = (-pl.rotationDeg * Math.PI) / 180, dx = (x - pl.offset.x) / pl.scale, dy = (y - pl.offset.y) / pl.scale;
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
};
/** Ground height under a plan point; NaN off the surface. */
export function groundRaw(g: Ground | null, x: number, y: number): number {
  if (!g) return 0;
  const q = toGrid(g.place, x, y);
  const v = sampleGrid(g.hf, q.x, q.y);
  return Number.isNaN(v) ? NaN : g.place.elevationM + g.place.scale * v;
}
/** Ground height under a plan point; 0 off the surface. */
export const groundAt = (g: Ground | null, p: Vec2): number => { const v = groundRaw(g, p.x, p.y); return Number.isNaN(v) ? 0 : v; };

// ---------- elevations of objects ----------
export const plantBase = (p: Plant, g: Ground | null) => p.elevationOverrideM ?? groundAt(g, p.pos);
/** Default structure base: lowest ground on a ring just outside the footprint (inside it, a scan shows the roof). */
export function autoStructureBase(s: Structure, g: Ground | null): number {
  if (!g) return 0;
  const pts = flattenPath(s.path);
  if (!pts.length) return 0;
  const c = pts.reduce((a, b) => ({ x: a.x + b.x / pts.length, y: a.y + b.y / pts.length }), { x: 0, y: 0 });
  let lo = Infinity;
  for (const p of pts) {
    const dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1, k = DEFAULTS.structureGroundRingM;
    for (const q of [p, { x: p.x + (dx / l) * k, y: p.y + (dy / l) * k }]) { const v = groundRaw(g, q.x, q.y); if (!Number.isNaN(v)) lo = Math.min(lo, v); }
  }
  return Number.isFinite(lo) ? lo : 0;
}
export const structureBase = (s: Structure, g: Ground | null) => s.baseElevationM ?? autoStructureBase(s, g);
export const trellisZ = (t: Trellis, g: Ground | null, p: Vec2) => groundAt(g, p) + (t.elevationOffsetM ?? 0);

/**
 * A walking path's surface along its centerline: follows the ground, and each point with its own elevation pulls the
 * path to that height, blending linearly to the next points (so a point lowered under photogrammetry noise drags the
 * path down around it). Samples every `step` meters.
 */
export function pathProfile(w: WalkPath, g: Ground | null, step = 0.3): { p: Vec2; z: number }[] {
  const path = w.path, n = path.anchors.length;
  if (n < 2) return [];
  const off = path.anchors.map(a => (a.z == null ? 0 : a.z - groundAt(g, a.p)));
  const out: { p: Vec2; z: number }[] = [];
  const segs = path.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const pts = [path.anchors[i].p, ...flattenSegment(path, i)];
    const L = polylineLength(pts);
    const o0 = off[i], o1 = off[(i + 1) % n];
    let s = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
      const m = Math.max(1, Math.ceil(len / step));
      for (let q = 0; q < m; q++) {
        const t = q / m, p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const f = L > 0 ? (s + len * t) / L : 0;
        out.push({ p, z: groundAt(g, p) + o0 + (o1 - o0) * f });
      }
      s += len;
    }
  }
  const last = path.closed ? path.anchors[0] : path.anchors[n - 1];
  out.push({ p: last.p, z: groundAt(g, last.p) + off[path.closed ? 0 : n - 1] });
  return out;
}

// ---------- terrain shadows ----------
/**
 * Highest elevation-angle tangent of the ground seen from (ox, oy, oz) toward a plan direction, out to `range` m.
 * Marches with steps growing 5 % per step from one grid cell.
 */
/** A modelled tree canopy: scan surface inside it is that same tree, so it is not terrain (it is shaded as a canopy instead). */
export interface CanopyMask { cx: number; cy: number; a: number; z0: number; z1: number }
const inMask = (m: CanopyMask[], x: number, y: number, z: number) => {
  for (const k of m) { const dx = x - k.cx, dy = y - k.cy; if (dx * dx + dy * dy <= k.a * k.a && z >= k.z0 && z <= k.z1) return true; }
  return false;
};
export function horizonTan(g: Ground, ox: number, oy: number, oz: number, ux: number, uy: number, range = DEFAULTS.terrainShadowRangeM, mask: CanopyMask[] = []): number {
  const pl = g.place, hf = g.hf;
  const ca = Math.cos((pl.rotationDeg * Math.PI) / 180), sa = Math.sin((pl.rotationDeg * Math.PI) / 180);
  const o = toGrid(pl, ox, oy);
  const a = (-pl.rotationDeg * Math.PI) / 180;
  const dx = ux * Math.cos(a) - uy * Math.sin(a), dy = ux * Math.sin(a) + uy * Math.cos(a); // unit direction, grid frame
  const ozL = (oz - pl.elevationM) / pl.scale, rangeL = range / pl.scale;
  let best = -Infinity, d = hf.cell;
  while (d < rangeL) {
    const v = sampleGrid(hf, o.x + dx * d, o.y + dy * d);
    if (!Number.isNaN(v)) {
      const t = (v - ozL) / d;
      if (t > best) {
        if (mask.length) { // plan position and height of this scan sample
          const gx = o.x + dx * d, gy = o.y + dy * d;
          if (inMask(mask, pl.offset.x + pl.scale * (gx * ca - gy * sa), pl.offset.y + pl.scale * (gx * sa + gy * ca), pl.elevationM + pl.scale * v)) { d += Math.max(hf.cell, d * 0.05); continue; }
        }
        best = t;
      }
    }
    d += Math.max(hf.cell, d * 0.05);
  }
  return best;
}
/** Is the sun (unit direction dx, dy, dz) below the ground's horizon seen from this point? */
export function terrainBlocks(g: Ground | null, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, mask: CanopyMask[] = []): boolean {
  if (!g) return false;
  const h = Math.hypot(dx, dy);
  if (h < 1e-9) return false;
  return horizonTan(g, ox, oy, oz, dx / h, dy / h, DEFAULTS.terrainShadowRangeM, mask) > dz / h;
}
/** Horizon table: for each point, the horizon tangent in `bins` plan directions (bin k = angle 2πk/bins from +x). */
export function horizonTable(g: Ground, pts: Float32Array, bins: number, onRow?: (f: number) => void): Float32Array {
  const n = pts.length / 3, out = new Float32Array(n * bins);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < bins; k++) {
      const a = (2 * Math.PI * k) / bins;
      out[i * bins + k] = horizonTan(g, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], Math.cos(a), Math.sin(a));
    }
    if (onRow && i % 500 === 0) onRow(i / n);
  }
  return out;
}
/** Look up a horizon table row for a sun direction (linear between bins). */
export function horizonLookup(table: Float32Array, row: number, bins: number, dx: number, dy: number): number {
  let a = Math.atan2(dy, dx); if (a < 0) a += 2 * Math.PI;
  const f = (a / (2 * Math.PI)) * bins, k = Math.floor(f) % bins, t = f - Math.floor(f);
  const h0 = table[row * bins + k], h1 = table[row * bins + ((k + 1) % bins)];
  return Math.max(h0, h1) === -Infinity ? -Infinity : h0 + (h1 - h0) * t;
}
