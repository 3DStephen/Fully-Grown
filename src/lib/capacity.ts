// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// "Room left" in a planting zone: how many more 7 ft trees would fit, and the longest new grape row.
// Auto-filled beds don't count against this (they are not obstacles for trees).
import type { Id, Project, Vec2 } from '../types';
import { GRAPE } from '../data';
import { DEFAULTS } from './config';
import { bbox, closestOnPolyline, distToPolyline, flattenPath, pointInPolygon, signedInsideDist } from './geometry';
import { buildRuleContext, plantPenalty } from './rules';

export interface RoomLeft {
  trees: number;                              // more trees with a 7 ft canopy (at the project gap)
  vineRow: { vines: number; lengthM: number }; // longest new straight trellis (0°/45°/90°/135°)
}

const STEP = 0.1524; // 6 in sample grid

export function roomLeft(project: Project, zoneId: Id): RoomLeft {
  const zone = project.zones.find(z => z.id === zoneId);
  const none = { trees: 0, vineRow: { vines: 0, lengthM: 0 } };
  if (!zone) return none;
  const poly = flattenPath(zone.path);
  if (poly.length < 3) return none;
  const ctx = buildRuleContext(project);
  const s = project.settings;
  const noTrunk = project.areas.filter(a => a.includeInOptimizer).map(a => flattenPath(a.path)).filter(p => p.length >= 3);
  const noTrunkPaths = project.paths.filter(w => w.includeInOptimizer).map(w => ({ line: flattenPath(w.path), half: w.widthM / 2 }));
  const blocked = (q: Vec2) => noTrunk.some(p => pointInPolygon(q, p)) || noTrunkPaths.some(w => distToPolyline(q, w.line, false) < w.half);

  const b = bbox(poly);
  const nx = Math.max(1, Math.floor((b.maxX - b.minX) / STEP)), ny = Math.max(1, Math.floor((b.maxY - b.minY) / STEP));
  const at = (i: number, j: number): Vec2 => ({ x: b.minX + (i + 0.5) * STEP, y: b.minY + (j + 0.5) * STEP });

  // --- trees: positions where a probe tree satisfies every rule, then greedy packing from each corner
  const r = DEFAULTS.probeCanopyM / 2, gap = s.globalGapM;
  const free: Vec2[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = at(i, j);
    if (!pointInPolygon(q, poly) || blocked(q)) continue;
    if (plantPenalty(ctx, { id: '__probe', pos: q, r, gap }) === 0) free.push(q);
  }
  const D = 2 * r + gap - 1e-6;
  const pack = (key: (q: Vec2) => number) => {
    const order = free.slice().sort((p, q) => key(p) - key(q));
    const placed: Vec2[] = [];
    for (const q of order) if (placed.every(p => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 >= D * D)) placed.push(q);
    return placed.length;
  };
  const trees = free.length
    ? Math.max(pack(q => q.y * 1e4 + q.x), pack(q => q.x * 1e4 + q.y), pack(q => -q.y * 1e4 + q.x), pack(q => -q.x * 1e4 - q.y),
        pack(q => q.x + q.y), pack(q => q.x - q.y))
    : 0;

  // --- vines: centerline points a new trellis could pass through, then the longest straight run
  const half = GRAPE.foliageHalfWidthM!, spacing = GRAPE.vineSpacingM!.default, tgap = s.trellisGapM;
  const ok = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = at(i, j);
    if (!pointInPolygon(q, poly) || !ctx.area) continue;
    const inside = signedInsideDist(q, ctx.area);
    if (inside < ctx.vineEdge) continue; // the wire (vine trunks) keeps the clearance from the zone edge; foliage doesn't count
    if (ctx.plants.some(p => Math.hypot(q.x - p.pos.x, q.y - p.pos.y) - p.r - half < tgap)) continue;
    if (ctx.structures.some(st => (pointInPolygon(q, st.poly) ? -1 : closestOnPolyline(q, st.poly, true).dist) - half < st.clearance)) continue;
    if (ctx.trellises.some(t => distToPolyline(q, t.line, false) - half - t.halfWidth < 0)) continue;
    ok[j * nx + i] = 1;
  }
  let best = 0;
  const run = (di: number, dj: number, len: number) => {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!ok[j * nx + i]) continue;
      const pi = i - di, pj = j - dj; // start of a run only
      if (pi >= 0 && pj >= 0 && pi < nx && pj < ny && ok[pj * nx + pi]) continue;
      let k = 0;
      while (i + k * di >= 0 && i + k * di < nx && j + k * dj < ny && j + k * dj >= 0 && ok[(j + k * dj) * nx + i + k * di]) k++;
      best = Math.max(best, (k - 1) * len);
    }
  };
  run(1, 0, STEP); run(0, 1, STEP); run(1, 1, STEP * Math.SQRT2); run(-1, 1, STEP * Math.SQRT2);
  const vines = best > 0 ? Math.floor(best / spacing + 0.01) : 0;
  return { trees, vineRow: { vines, lengthM: best } };
}
