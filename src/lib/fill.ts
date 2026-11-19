// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// "Fill gaps": turn the leftover space in a planting zone into curved flower beds and vegetable gardens.
//
// 1. Free space = zone − (every canopy, structure, trellis foliage, path and user-drawn area, each grown by `clearance`).
// 2. Morphological opening (shrink by half the minimum width, then grow back, both with round corners) removes
//    anything narrower than the minimum width and gives the beds smooth, curved outlines.
// 3. A bed can't have a hole in it (one outline per area), so a ring around a tree is split with a narrow
//    stepping gap and re-opened until no holes remain.
// 4. Every piece is a generic planting bed (what to grow there is up to the owner).
import { nanoid } from 'nanoid';
import type { Area, Id, Project, SunReq, Vec2 } from '../types';
import { DEFAULTS } from './config';
import { bbox, flattenPath, pointInPolygon, polygonArea, shapeDimensions, simplifyRing } from './geometry';
import { circlePolygon, differenceRings, intersectPolygons, offsetOpenLine, offsetPolygon, offsetRings } from './offset';
import type { SunResult } from './sun/analysis';

export interface FillOptions { minWidthM: number; maxSizeM?: number; clearanceM: number }

export function obstaclePolygons(project: Project, zoneId: Id, clearance: number): Vec2[][] {
  const out: Vec2[][] = [];
  for (const p of project.plants) out.push(circlePolygon(p.pos, p.targetCanopyDiameterM / 2 + clearance));
  for (const s of project.structures) out.push(...grow(flattenPath(s.path), clearance));
  for (const t of project.trellises) out.push(...offsetOpenLine(flattenPath(t.path), t.foliageHalfWidthM + clearance));
  for (const w of project.paths) out.push(...offsetOpenLine(flattenPath(w.path), w.widthM / 2 + clearance));
  for (const a of project.areas) if (a.generatedBy !== zoneId) out.push(...grow(flattenPath(a.path), clearance));
  return out;
}
const grow = (poly: Vec2[], d: number) => (poly.length < 3 ? [] : d > 0 ? offsetPolygon(poly, d) : [poly]);

/** Opening = erode then dilate by half the minimum width. */
function open(rings: Vec2[][], minWidth: number): Vec2[][] {
  const eroded = offsetRings(rings, -minWidth / 2);
  return eroded.length ? offsetRings(eroded, minWidth / 2) : [];
}

/** Bed outlines for the gaps in one zone (no holes; each ring is one bed). */
export function gapRings(project: Project, zoneId: Id, opts: FillOptions): Vec2[][] {
  const zone = project.zones.find(z => z.id === zoneId);
  if (!zone) return [];
  const zonePoly = flattenPath(zone.path);
  if (zonePoly.length < 3) return [];
  const w = Math.max(0.3, opts.minWidthM);
  const gapWidth = Math.max(opts.clearanceM, DEFAULTS.fillSplitGapM);
  let free = differenceRings(offsetPolygon(zonePoly, 0), obstaclePolygons(project, zoneId, opts.clearanceM));
  let beds = open(free, w);
  for (let round = 0; round < 24; round++) {
    const hole = beds.find(r => polygonArea(r) < 0);
    if (!hole) break;
    // split the bed that surrounds this hole with a narrow vertical gap through the hole's middle
    const hb = bbox(hole), x0 = (hb.minX + hb.maxX) / 2;
    const outer = beds.find(r => polygonArea(r) > 0 && pointInPolygon(hole[0], r)) ?? hole;
    const ob = bbox(outer);
    const strip = [{ x: x0 - gapWidth / 2, y: ob.minY - 1 }, { x: x0 + gapWidth / 2, y: ob.minY - 1 }, { x: x0 + gapWidth / 2, y: ob.maxY + 1 }, { x: x0 - gapWidth / 2, y: ob.maxY + 1 }];
    free = differenceRings(free, [strip]);
    beds = open(free, w);
  }
  const minArea = w * w; // nothing smaller than one "minimum-width square"
  const max = Math.max(w, opts.maxSizeM ?? Infinity);
  return beds
    .flatMap(r => splitToMax(r, max, w, gapWidth))
    .filter(r => polygonArea(r) > minArea)
    .map(r => simplifyRing(r, 0.02));
}

/** Area of the part of `ring` on the low side of a cut at position t along unit axis u. */
function areaBelow(ring: Vec2[], u: Vec2, t: number, reach: number): number {
  return intersectPolygons([ring], [slab(u, -reach, t, reach)]).reduce((s, r) => s + Math.abs(polygonArea(r)), 0);
}
/** Rectangle covering everything whose position along u is between a and b. */
function slab(u: Vec2, a: number, b: number, reach: number): Vec2[] {
  const v = { x: -u.y, y: u.x };
  const p = (s: number, t: number) => ({ x: u.x * s + v.x * t, y: u.y * s + v.y * t });
  return [p(a, -reach), p(b, -reach), p(b, reach), p(a, reach)];
}

/**
 * Split a bed until no side of its smallest enclosing rectangle is longer than `max`.
 * The bed is cut across its long direction into k pieces with a stepping gap between them. Cut positions are
 * chosen so every piece has the same area (after the gaps are taken out); each piece is re-rounded and checked
 * again, because its other side may still be too long.
 */
export function splitToMax(ring: Vec2[], max: number, minWidth: number, gap: number, depth = 0): Vec2[][] {
  const { length, axis } = shapeDimensions(ring);
  if (length <= max * 1.02 || depth > 8) return [ring];
  // enough pieces to respect the maximum, but never so many that a piece would be narrower than the minimum
  // (the minimum wins when the two conflict)
  const kMax = Math.ceil((length + gap) / (max + gap));
  const kFit = Math.floor((length + gap) / (minWidth * 1.05 + gap));
  const k = Math.min(kMax, kFit);
  if (k < 2) return [ring];
  const proj = ring.map(q => q.x * axis.x + q.y * axis.y);
  const lo = Math.min(...proj), hi = Math.max(...proj);
  const b = bbox(ring);
  const reach = 2 * (Math.abs(b.maxX) + Math.abs(b.minX) + Math.abs(b.maxY) + Math.abs(b.minY)) + 10;

  // cumulative area along the axis, sampled once, then interpolated
  const N = 120;
  const ts = Array.from({ length: N + 1 }, (_, j) => lo + ((hi - lo) * j) / N);
  const cum = ts.map((t, j) => (j === 0 ? 0 : j === N ? Math.abs(polygonArea(ring)) : areaBelow(ring, axis, t, reach)));
  for (let j = 1; j <= N; j++) cum[j] = Math.max(cum[j], cum[j - 1]);
  const A = (t: number) => {
    if (t <= lo) return 0; if (t >= hi) return cum[N];
    const x = ((t - lo) / (hi - lo)) * N, j = Math.min(N - 1, Math.floor(x));
    return cum[j] + (cum[j + 1] - cum[j]) * (x - j);
  };
  const Ainv = (a: number) => {
    if (a <= 0) return lo; if (a >= cum[N]) return hi;
    let j = 1; while (j < N && cum[j] < a) j++;
    const d = cum[j] - cum[j - 1];
    return ts[j - 1] + (d > 0 ? ((a - cum[j - 1]) / d) * (ts[j] - ts[j - 1]) : 0);
  };
  // pieces laid out from `lo`, each with net area `target`, separated by gaps; bisect target so the last piece matches
  const layout = (target: number) => {
    const spans: [number, number][] = [];
    let s0 = lo;
    for (let i = 0; i < k - 1; i++) { const e = Ainv(A(s0) + target); spans.push([s0, e]); s0 = e + gap; }
    spans.push([s0, hi]);
    return spans;
  };
  let tLo = 0, tHi = cum[N] / k;
  for (let it = 0; it < 40; it++) {
    const m = (tLo + tHi) / 2, sp = layout(m), last = sp[k - 1];
    if (A(last[1]) - A(last[0]) > m) tLo = m; else tHi = m;
  }
  const spans = layout((tLo + tHi) / 2);
  const out: Vec2[][] = [];
  spans.forEach(([a, c], i) => {
    const a2 = i === 0 ? lo - 1 : a, c2 = i === k - 1 ? hi + 1 : c;
    if (c2 <= a2) return;
    const pieces = open(intersectPolygons([ring], [slab(axis, a2, c2, reach)]), minWidth).filter(r => polygonArea(r) > 0);
    for (const p of pieces) out.push(...splitToMax(p, max, minWidth, gap, depth + 1));
  });
  return out;
}

function meanSun(ring: Vec2[], sun: SunResult | null | undefined): number | null {
  if (!sun) return null;
  const b = bbox(ring);
  let sum = 0, n = 0;
  const i0 = Math.max(0, Math.floor((b.minX - sun.minX) / sun.cell)), i1 = Math.min(sun.nx - 1, Math.floor((b.maxX - sun.minX) / sun.cell));
  const j0 = Math.max(0, Math.floor((b.minY - sun.minY) / sun.cell)), j1 = Math.min(sun.ny - 1, Math.floor((b.maxY - sun.minY) / sun.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const v = (sun.groundGrid ?? sun.grid)[j * sun.nx + i]; // beds are on the ground
    if (Number.isNaN(v)) continue;
    if (pointInPolygon({ x: sun.minX + (i + 0.5) * sun.cell, y: sun.minY + (j + 0.5) * sun.cell }, ring)) { sum += v; n++; }
  }
  return n ? sum / n : null;
}

/** Areas that fill the gaps of a zone. Uses the sun heatmap (if any) to choose garden vs flower bed. */
export function gapFillAreas(project: Project, zoneId: Id, opts: FillOptions, _sun?: SunResult | null): Area[] {
  return gapRings(project, zoneId, opts).map(ring => ({
    id: `a_${nanoid(6)}`, kind: 'area', label: 'Planting bed', locked: false, includeInOptimizer: false,
    style: {}, hidden: false, areaType: 'bed', generatedBy: zoneId,
    path: { closed: true, anchors: ring.map(p => ({ p, smooth: false })) },
  }));
}

/** Project with a zone's auto-filled areas replaced (fill on) or removed (fill off). */
export function withGapFill(project: Project, zoneId: Id, sun?: SunResult | null): Project {
  const zone = project.zones.find(z => z.id === zoneId);
  const kept = project.areas.filter(a => a.generatedBy !== zoneId);
  if (!zone?.optimizer.fillGaps) return kept.length === project.areas.length ? project : { ...project, areas: kept };
  const opts = {
    minWidthM: zone.optimizer.fillMinWidthM ?? DEFAULTS.fillMinWidthM,
    maxSizeM: zone.optimizer.fillMaxSizeM ?? DEFAULTS.fillMaxSizeM,
    clearanceM: zone.optimizer.fillClearanceM ?? DEFAULTS.fillClearanceM,
  };
  return { ...project, areas: [...kept, ...gapFillAreas({ ...project, areas: kept }, zoneId, opts, sun)] };
}
