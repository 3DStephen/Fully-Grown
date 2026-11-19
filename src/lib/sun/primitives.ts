// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Shadow-casting primitives and analytic ray tests (SPEC §11.2). No renderer needed.
import type { Id, Project, SpeciesMap } from '../../types';
import { DEFAULTS } from '../config';
import { flattenPath, segmentBand } from '../geometry';
import { canopyEllipsoid } from '../plants';
import { plantBase, structureBase, trellisZ, type Ground } from '../ground';

export interface Prim {
  type: 'canopy' | 'trunk' | 'prism';
  id: Id;               // owning object (plant / structure / trellis)
  owner: 'plant' | 'structure' | 'trellis';
  densOn: number; densOff: number; leafOff: number[];
  // canopy: center + radii.  trunk: cx, cy, a = radius.
  cx: number; cy: number; cz: number; a: number; b: number;
  // prism: flat [x0, y0, x1, y1, ...] footprint.  z0..z1 = vertical extent for trunk and prism.
  poly: number[]; z0: number; z1: number;
  // horizontal bounding box
  minX: number; minY: number; maxX: number; maxY: number;
}

const blank = { cx: 0, cy: 0, cz: 0, a: 0, b: 0, poly: [] as number[], z0: 0, z1: 0, leafOff: [] as number[] };

export function prism(id: Id, owner: Prim['owner'], pts: { x: number; y: number }[], z0: number, z1: number, densOn: number, densOff: number, leafOff: number[]): Prim {
  const poly: number[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    poly.push(p.x, p.y);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { ...blank, type: 'prism', id, owner, poly, z0, z1, densOn, densOff, leafOff, minX, minY, maxX, maxY };
}

/** Shadow casters standing on the ground (null = flat). Objects with castShadow === false are left out. */
export function buildPrimitives(project: Project, species: SpeciesMap, ground: Ground | null = null): Prim[] {
  const prims: Prim[] = [];
  for (const s of project.structures) {
    if (s.castShadow === false) continue;
    const pts = flattenPath(s.path);
    const base = structureBase(s, ground);
    if (pts.length >= 3 && s.heightM > 0) prims.push(prism(s.id, 'structure', pts, base, base + s.heightM, 1, 1, []));
  }
  const grape = species[project.trellises[0]?.species ?? 'grape'];
  for (const t of project.trellises) {
    if (t.castShadow === false) continue;
    prims.push(...trellisPrims(t.id, flattenPath(t.path), t.foliageHalfWidthM, t.heightM, grape, ground ? q => trellisZ(t, ground, q) : t.elevationOffsetM ? () => t.elevationOffsetM! : undefined));
  }
  for (const p of project.plants) {
    const sp = species[p.speciesId];
    if (!sp || p.castShadow === false) continue;
    const base = plantBase(p, ground);
    const e = canopyEllipsoid(p, sp, base);
    prims.push({
      ...blank, type: 'canopy', id: p.id, owner: 'plant', cx: e.cx, cy: e.cy, cz: e.cz, a: e.a, b: e.b,
      z0: e.cz - e.b, z1: e.cz + e.b,
      densOn: sp.shadeDensityLeafOn, densOff: sp.deciduous ? sp.shadeDensityLeafOff : sp.shadeDensityLeafOn, leafOff: sp.leafOffMonths,
      minX: e.cx - e.a, maxX: e.cx + e.a, minY: e.cy - e.a, maxY: e.cy + e.a,
    });
    const r = DEFAULTS.trunkRadiusM;
    prims.push({
      ...blank, type: 'trunk', id: p.id, owner: 'plant', cx: e.cx, cy: e.cy, a: r, z0: base, z1: base + sp.trunkHeightM,
      densOn: 1, densOff: 1, minX: e.cx - r, maxX: e.cx + r, minY: e.cy - r, maxY: e.cy + r,
    });
  }
  return prims;
}

export const primDensity = (p: Prim, month: number) => (p.leafOff.length && p.leafOff.includes(month) ? p.densOff : p.densOn);

function inPoly(x: number, y: number, poly: number[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const ax = poly[i], ay = poly[i + 1], bx = poly[j], by = poly[j + 1];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Does the ray from (ox,oy,oz) toward the sun (dx,dy,dz), dz > 0, pass through the primitive? */
export function rayHits(p: Prim, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): boolean {
  if (p.type === 'canopy') {
    const X = (ox - p.cx) / p.a, Y = (oy - p.cy) / p.a, Z = (oz - p.cz) / p.b;
    const DX = dx / p.a, DY = dy / p.a, DZ = dz / p.b;
    const A = DX * DX + DY * DY + DZ * DZ, B = X * DX + Y * DY + Z * DZ, C = X * X + Y * Y + Z * Z - 1;
    if (C <= 0) return true;        // origin inside the canopy
    if (B >= 0) return false;       // moving away
    return B * B - A * C >= 0;
  }
  if (oz >= p.z1) return false;
  const ta = Math.max(0, (p.z0 - oz) / dz), tb = (p.z1 - oz) / dz;
  if (tb < ta) return false;
  if (p.type === 'trunk') {
    const X = ox - p.cx, Y = oy - p.cy;
    const A = dx * dx + dy * dy, B = X * dx + Y * dy, C = X * X + Y * Y - p.a * p.a;
    if (A < 1e-12) return C <= 0;
    const disc = B * B - A * C;
    if (disc < 0) return false;
    const s = Math.sqrt(disc);
    const t1 = (-B - s) / A, t2 = (-B + s) / A;
    return Math.max(t1, ta) <= Math.min(t2, tb);
  }
  // prism: the ray's horizontal track between heights z0 and z1 must touch the footprint
  const px = ox + dx * ta, py = oy + dy * ta, qx = ox + dx * tb, qy = oy + dy * tb;
  const poly = p.poly;
  if (inPoly(px, py, poly) || inPoly(qx, qy, poly)) return true;
  const n = poly.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const ax = poly[j], ay = poly[j + 1], bx = poly[i], by = poly[i + 1];
    const d1 = (qx - px) * (ay - py) - (qy - py) * (ax - px);
    const d2 = (qx - px) * (by - py) - (qy - py) * (bx - px);
    if ((d1 > 0) === (d2 > 0)) continue;
    const d3 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    const d4 = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    if ((d3 > 0) !== (d4 > 0)) return true;
  }
  return false;
}

/** Fraction of direct sun reaching a point (product of 1 − density for everything in the way). */
export function transmittance(
  prims: Prim[], ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, month: number,
  skip?: (p: Prim) => boolean,
): number {
  let t = 1;
  for (const p of prims) {
    if (skip && skip(p)) continue;
    if (rayHits(p, ox, oy, oz, dx, dy, dz)) {
      t *= 1 - primDensity(p, month);
      if (t <= 0) return 0;
    }
  }
  return t;
}

/** Foliage boxes for a trellis polyline (one prism per segment). With `baseAt` (ground height along the row), segments
 *  are split to ≤ trellisSegmentM so the boxes follow the slope. */
export function trellisPrims(id: Id, line: { x: number; y: number }[], halfWidth: number, heightM: number, grape: { shadeDensityLeafOn: number; shadeDensityLeafOff: number; leafOffMonths: number[] }, baseAt?: (p: { x: number; y: number }) => number): Prim[] {
  const z0 = Math.min(DEFAULTS.trellisFoliageBottomM, heightM);
  const out: Prim[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const m = baseAt ? Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / DEFAULTS.trellisSegmentM)) : 1;
    for (let k = 0; k < m; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / m, y: a.y + ((b.y - a.y) * k) / m }, q = { x: a.x + ((b.x - a.x) * (k + 1)) / m, y: a.y + ((b.y - a.y) * (k + 1)) / m };
      const base = baseAt ? (baseAt(p) + baseAt(q)) / 2 : 0;
      out.push(prism(id, 'trellis', segmentBand(p, q, halfWidth), base + z0, base + heightM, grape.shadeDensityLeafOn, grape.shadeDensityLeafOff, grape.leafOffMonths));
    }
  }
  return out;
}
