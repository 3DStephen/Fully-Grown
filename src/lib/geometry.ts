// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import type { Anchor, PenPath, Vec2 } from '../types';

export const FLATTEN_TOL = 0.05; // meters (SPEC §3)

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const len = (a: Vec2) => Math.hypot(a.x, a.y);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

type Cubic = [Vec2, Vec2, Vec2, Vec2];

/** The cubic for the segment from anchor a to anchor b (handles default to the anchor point). */
export function segmentCubic(a: Anchor, b: Anchor): Cubic {
  return [a.p, a.out ?? a.p, b.in ?? b.p, b.p];
}
export const isStraight = (a: Anchor, b: Anchor) => !a.out && !b.in;

export function cubicAt(c: Cubic, t: number): Vec2 {
  const u = 1 - t;
  const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
  return {
    x: w0 * c[0].x + w1 * c[1].x + w2 * c[2].x + w3 * c[3].x,
    y: w0 * c[0].y + w1 * c[1].y + w2 * c[2].y + w3 * c[3].y,
  };
}

/** de Casteljau split at t. */
export function splitCubic(c: Cubic, t: number): [Cubic, Cubic] {
  const p01 = lerp(c[0], c[1], t), p12 = lerp(c[1], c[2], t), p23 = lerp(c[2], c[3], t);
  const p012 = lerp(p01, p12, t), p123 = lerp(p12, p23, t);
  const m = lerp(p012, p123, t);
  return [[c[0], p01, p012, m], [m, p123, p23, c[3]]];
}

function flattenCubic(c: Cubic, tol: number, out: Vec2[], depth = 0) {
  // flat enough when both control points are within tol of the chord
  const d1 = distPointSegment(c[1], c[0], c[3]);
  const d2 = distPointSegment(c[2], c[0], c[3]);
  if (depth >= 12 || Math.max(d1, d2) <= tol) { out.push(c[3]); return; }
  const [l, r] = splitCubic(c, 0.5);
  flattenCubic(l, tol, out, depth + 1);
  flattenCubic(r, tol, out, depth + 1);
}

/** Number of segments in a path. */
export const segmentCount = (path: PenPath) =>
  path.anchors.length < 2 ? 0 : path.closed ? path.anchors.length : path.anchors.length - 1;

/** Flatten one segment (index i → i+1) to points, excluding the start point. */
export function flattenSegment(path: PenPath, i: number, tol = FLATTEN_TOL): Vec2[] {
  const a = path.anchors[i], b = path.anchors[(i + 1) % path.anchors.length];
  if (isStraight(a, b)) return [b.p];
  const out: Vec2[] = [];
  flattenCubic(segmentCubic(a, b), tol, out);
  return out;
}

const flatCache = new WeakMap<PenPath, Vec2[]>();
/**
 * Flatten a pen path to a polyline. Closed paths do NOT repeat the first point.
 * Cached per PenPath object (the store is immutable, so identity = unchanged).
 */
export function flattenPath(path: PenPath, tol = FLATTEN_TOL): Vec2[] {
  if (tol === FLATTEN_TOL) { const c = flatCache.get(path); if (c) return c; }
  const pts: Vec2[] = [];
  if (path.anchors.length) {
    pts.push(path.anchors[0].p);
    const n = segmentCount(path);
    for (let i = 0; i < n; i++) pts.push(...flattenSegment(path, i, tol));
    if (path.closed && pts.length > 1) pts.pop();
  }
  if (tol === FLATTEN_TOL) flatCache.set(path, pts);
  return pts;
}

export function distPointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  return dist(p, closestOnSegment(p, a, b));
}
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return a;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

export interface Closest { point: Vec2; dist: number; index: number }
/** Closest point on a polyline (closed = also test last→first edge). */
export function closestOnPolyline(p: Vec2, pts: Vec2[], closed: boolean): Closest {
  let best: Closest = { point: pts[0] ?? p, dist: pts.length ? dist(p, pts[0]) : Infinity, index: 0 };
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const c = closestOnSegment(p, pts[i], pts[(i + 1) % pts.length]);
    const d = dist(p, c);
    if (d < best.dist) best = { point: c, dist: d, index: i };
  }
  return best;
}
export const distToPolyline = (p: Vec2, pts: Vec2[], closed: boolean) => closestOnPolyline(p, pts, closed).dist;

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Signed distance to a polygon: negative inside, positive outside. */
export function signedDistToPolygon(p: Vec2, poly: Vec2[]): number {
  const d = distToPolyline(p, poly, true);
  return pointInPolygon(p, poly) ? -d : d;
}

export function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function polygonArea(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j].x * poly[i].y - poly[i].x * poly[j].y);
  return a / 2; // signed; CCW positive
}
export function centroid(poly: Vec2[]): Vec2 {
  const a = polygonArea(poly);
  if (Math.abs(a) < 1e-9) {
    const s = poly.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return mul(s, 1 / Math.max(1, poly.length));
  }
  let cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j].x * poly[i].y - poly[i].x * poly[j].y;
    cx += (poly[j].x + poly[i].x) * f; cy += (poly[j].y + poly[i].y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export interface BBox { minX: number; minY: number; maxX: number; maxY: number }
export function bbox(pts: Vec2[]): BBox {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of pts) {
    if (p.x < b.minX) b.minX = p.x; if (p.y < b.minY) b.minY = p.y;
    if (p.x > b.maxX) b.maxX = p.x; if (p.y > b.maxY) b.maxY = p.y;
  }
  return b;
}

export function polylineLength(pts: Vec2[], closed = false): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  if (closed && pts.length > 1) l += dist(pts[pts.length - 1], pts[0]);
  return l;
}
/** Point and unit tangent at arc length s along an open polyline. */
export function pointAtLength(pts: Vec2[], s: number): { p: Vec2; tangent: Vec2 } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1], pts[i]);
    if (l > 0 && acc + l >= s) {
      const t = (s - acc) / l;
      return { p: lerp(pts[i - 1], pts[i], t), tangent: mul(sub(pts[i], pts[i - 1]), 1 / l) };
    }
    acc += l;
  }
  const n = pts.length;
  const last = pts[n - 1] ?? { x: 0, y: 0 };
  const prev = pts[n - 2] ?? last;
  const l = dist(prev, last) || 1;
  return { p: last, tangent: mul(sub(last, prev), 1 / l) };
}

/** Rectangle (4 corners) around segment a→b extended sideways by halfWidth. */
export function segmentBand(a: Vec2, b: Vec2, halfWidth: number): Vec2[] {
  const l = dist(a, b) || 1;
  const nx = -(b.y - a.y) / l * halfWidth, ny = (b.x - a.x) / l * halfWidth;
  return [
    { x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny },
  ];
}

/** Translate a pen path (anchors and handles). */
export function translatePath(path: PenPath, d: Vec2): PenPath {
  return {
    closed: path.closed,
    anchors: path.anchors.map(a => ({
      p: add(a.p, d), smooth: a.smooth,
      ...(a.in ? { in: add(a.in, d) } : {}), ...(a.out ? { out: add(a.out, d) } : {}),
    })),
  };
}

/** SVG path data for a pen path in plan coordinates. */
export function pathD(path: PenPath): string {
  const a = path.anchors;
  if (!a.length) return '';
  let d = `M${a[0].p.x} ${a[0].p.y}`;
  const n = segmentCount(path);
  for (let i = 0; i < n; i++) {
    const p = a[i], q = a[(i + 1) % a.length];
    if (isStraight(p, q)) d += `L${q.p.x} ${q.p.y}`;
    else { const c = segmentCubic(p, q); d += `C${c[1].x} ${c[1].y} ${c[2].x} ${c[2].y} ${c[3].x} ${c[3].y}`; }
  }
  return path.closed ? d + 'Z' : d;
}
export const polyD = (pts: Vec2[], closed = true) =>
  pts.length ? 'M' + pts.map(p => `${p.x} ${p.y}`).join('L') + (closed ? 'Z' : '') : '';

/** Insert an anchor on segment i at the point nearest to p. Returns a new path. */
export function insertAnchor(path: PenPath, i: number, p: Vec2): PenPath {
  const anchors = path.anchors.slice();
  const ai = i, bi = (i + 1) % anchors.length;
  const a = anchors[ai], b = anchors[bi];
  let mid: Anchor;
  if (isStraight(a, b)) {
    mid = { p: closestOnSegment(p, a.p, b.p), smooth: false };
  } else {
    const c = segmentCubic(a, b);
    let bestT = 0.5, bestD = Infinity;
    for (let k = 1; k < 100; k++) { const t = k / 100; const d = dist(p, cubicAt(c, t)); if (d < bestD) { bestD = d; bestT = t; } }
    const [l, r] = splitCubic(c, bestT);
    anchors[ai] = { ...a, out: l[1] };
    anchors[bi] = { ...b, in: r[2] };
    mid = { p: l[3], in: l[2], out: r[1], smooth: true };
  }
  anchors.splice(ai + 1, 0, mid);
  return { ...path, anchors };
}

/** Even-odd point test over several rings (outer rings and holes from a union). */
export function pointInRings(p: Vec2, rings: Vec2[][]): boolean {
  let inside = false;
  for (const r of rings) if (pointInPolygon(p, r)) inside = !inside;
  return inside;
}
/** Closest point on the edges of several closed rings. */
export function closestOnRings(p: Vec2, rings: Vec2[][]): Closest {
  let best: Closest = { point: p, dist: Infinity, index: 0 };
  for (const r of rings) { const c = closestOnPolyline(p, r, true); if (c.dist < best.dist) best = c; }
  return best;
}
/** Distance inside the rings' area to its outline (positive inside, negative outside). */
export const signedInsideDist = (p: Vec2, rings: Vec2[][]) => {
  const d = closestOnRings(p, rings).dist;
  return pointInRings(p, rings) ? d : -d;
};

/** Rigid transform: rotate by `deg` around `pivot`, then translate by `offset`. */
export function rigidPoint(p: Vec2, pivot: Vec2, deg: number, offset: Vec2): Vec2 {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const x = p.x - pivot.x, y = p.y - pivot.y;
  return { x: pivot.x + offset.x + x * c - y * s, y: pivot.y + offset.y + x * s + y * c };
}
export function transformPath(path: PenPath, pivot: Vec2, deg: number, offset: Vec2): PenPath {
  const t = (p: Vec2) => rigidPoint(p, pivot, deg, offset);
  return {
    closed: path.closed,
    anchors: path.anchors.map(a => ({ p: t(a.p), smooth: a.smooth, ...(a.in ? { in: t(a.in) } : {}), ...(a.out ? { out: t(a.out) } : {}) })),
  };
}
/** Straight = the flattened line deviates less than `tol` from the chord between its ends. */
export function isStraightLine(pts: Vec2[], tol = 0.01): boolean {
  if (pts.length < 2) return false;
  const a = pts[0], b = pts[pts.length - 1];
  if (dist(a, b) < 1e-6) return false;
  return pts.every(p => distPointSegment(p, a, b) <= tol);
}

/** Shortest distance between two segments (0 if they cross). */
export function distSegSeg(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(distPointSegment(a, c, d), distPointSegment(b, c, d), distPointSegment(c, a, b), distPointSegment(d, a, b));
}
/** Shortest distance between two polylines (closed = include the closing edge). */
export function polylineDistance(a: Vec2[], aClosed: boolean, b: Vec2[], bClosed: boolean): number {
  const na = aClosed ? a.length : a.length - 1, nb = bClosed ? b.length : b.length - 1;
  let best = Infinity;
  if (na < 1 || nb < 1) {
    if (na < 1 && a.length) return closestOnPolyline(a[0], b, bClosed).dist;
    if (nb < 1 && b.length) return closestOnPolyline(b[0], a, aClosed).dist;
    return Infinity;
  }
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    const d = distSegSeg(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
    if (d < best) { best = d; if (d === 0) return 0; }
  }
  return best;
}

export function convexHull(pts: Vec2[]): Vec2[] {
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [], upper: Vec2[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Width and length of the smallest-area rectangle around the shape (any rotation). width ≤ length;
 *  `axis` is the unit direction of the length. */
export function shapeDimensions(poly: Vec2[]): { width: number; length: number; axis: Vec2 } {
  const h = convexHull(poly);
  if (h.length < 2) return { width: 0, length: 0, axis: { x: 1, y: 0 } };
  let best = { area: Infinity, width: 0, length: 0, axis: { x: 1, y: 0 } };
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const l = dist(a, b);
    if (l < 1e-9) continue;
    const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const q of h) {
      const u = q.x * ux + q.y * uy, v = -q.x * uy + q.y * ux;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const w = maxU - minU, ht = maxV - minV;
    if (w * ht < best.area) best = { area: w * ht, width: Math.min(w, ht), length: Math.max(w, ht), axis: w >= ht ? { x: ux, y: uy } : { x: -uy, y: ux } };
  }
  return { width: best.width, length: best.length, axis: best.axis };
}

/** A point well inside a polygon (approximate pole of inaccessibility) — where a label fits best. */
export function labelPoint(poly: Vec2[]): Vec2 {
  const b = bbox(poly);
  let best = centroid(poly), bestD = pointInPolygon(best, poly) ? distToPolyline(best, poly, true) : -1;
  let cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, span = Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2;
  for (let round = 0; round < 4; round++) {
    const n = 12;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const q = { x: cx - span + (2 * span * i) / n, y: cy - span + (2 * span * j) / n };
      if (!pointInPolygon(q, poly)) continue;
      const d = distToPolyline(q, poly, true);
      if (d > bestD) { bestD = d; best = q; }
    }
    cx = best.x; cy = best.y; span /= 4;
  }
  return best;
}

/** Douglas–Peucker simplification of a closed ring. */
export function simplifyRing(ring: Vec2[], tol: number): Vec2[] {
  if (ring.length < 5) return ring;
  const dp = (pts: Vec2[]): Vec2[] => {
    if (pts.length < 3) return pts;
    let idx = 0, md = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = distPointSegment(pts[i], pts[0], pts[pts.length - 1]); if (d > md) { md = d; idx = i; } }
    if (md <= tol) return [pts[0], pts[pts.length - 1]];
    return dp(pts.slice(0, idx + 1)).slice(0, -1).concat(dp(pts.slice(idx)));
  };
  // split at the point farthest from the first to keep the ring closed nicely
  let far = 0, fd = 0;
  ring.forEach((p, i) => { const d = dist(p, ring[0]); if (d > fd) { fd = d; far = i; } });
  const a = dp(ring.slice(0, far + 1)), c = dp([...ring.slice(far), ring[0]]);
  return a.slice(0, -1).concat(c.slice(0, -1));
}

/** Plan-axis bounding width (x) and height (y), perimeter and enclosed area of a closed outline (meters, m²). */
export function outlineStats(poly: Vec2[]): { width: number; height: number; perimeter: number; area: number } {
  const b = bbox(poly);
  const ok = poly.length > 0;
  return {
    width: ok ? b.maxX - b.minX : 0, height: ok ? b.maxY - b.minY : 0,
    perimeter: polylineLength(poly, true), area: Math.abs(polygonArea(poly)),
  };
}
