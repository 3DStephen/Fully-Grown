// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Hard rules engine (SPEC §9, adapted for planting zones). All distances are horizontal plan distances in meters.
//
// Planting zones are merged into one outline (`area`). A trunk must be inside it; trunk setback and canopy overhang
// are measured from that merged outline, so edges shared by two touching zones are not treated as property lines.
import type { Id, Plant, Project, Vec2 } from '../types';
import {
  bbox, closestOnPolyline, closestOnRings, dist, flattenPath, pointAtLength, pointInPolygon, pointInRings,
  polylineDistance, polylineLength, signedInsideDist,
} from './geometry';
import { unionPolygons } from './offset';
import { DEFAULTS } from './config';

export type RuleId =
  | 'canopyGap' | 'trellisGap' | 'structureClearance' | 'trunkInside' | 'trunkSetback' | 'overhang'
  | 'vineEdge' | 'trellisOverlap' | 'trellisStructure';
export interface Violation {
  ruleId: RuleId; severity: 'error'; message: string;
  otherObjectId?: Id; actual: number; required: number;
}

export interface Circle { id: Id; pos: Vec2; r: number; gap: number }
export interface TrellisShape { id: Id; line: Vec2[]; halfWidth: number; gap: number; spacing: number; label: string }
export interface RuleContext {
  /** merged outline of all planting zones (outer rings + holes); null when there are no zones */
  area: Vec2[][] | null;
  zones: { id: Id; poly: Vec2[]; label: string; free?: boolean }[];
  structures: { id: Id; poly: Vec2[]; clearance: number; label: string }[];
  trellises: TrellisShape[];
  plants: (Circle & { label: string })[];
  globalGap: number; overhang: number; trunkSetback: number;
  /** vine foliage edge to the planting zone outline */
  vineEdge: number;
}

export function plantCircle(p: Plant, globalGap: number): Circle & { label: string } {
  return { id: p.id, pos: p.pos, r: p.targetCanopyDiameterM / 2, gap: p.gapOverrideM ?? globalGap, label: p.label };
}

const areaCache = new WeakMap<Project['zones'], Vec2[][]>();
export function zoneArea(project: Project): Vec2[][] | null {
  if (!project.zones.length) return null;
  let a = areaCache.get(project.zones);
  if (!a) {
    // one zone: use its outline as drawn (a union snaps to 1 mm and could make an exact distance read a hair short)
    a = project.zones.length === 1 ? [flattenPath(project.zones[0].path)].filter(p => p.length >= 3) : unionPolygons(project.zones.map(z => flattenPath(z.path)));
    areaCache.set(project.zones, a);
  }
  return a.length ? a : null;
}

export function buildRuleContext(project: Project): RuleContext {
  const s = project.settings;
  return {
    area: zoneArea(project),
    zones: project.zones.map(z => ({ id: z.id, poly: flattenPath(z.path), label: z.label, free: z.ignoreSpacing })).filter(z => z.poly.length >= 3),
    structures: project.structures.map(st => ({
      id: st.id, poly: flattenPath(st.path), clearance: st.clearanceOverrideM ?? s.structureClearanceM, label: st.label,
    })).filter(st => st.poly.length >= 3),
    trellises: project.trellises.map(t => ({
      id: t.id, line: flattenPath(t.path), halfWidth: t.foliageHalfWidthM, gap: t.gapOverrideM ?? s.trellisGapM,
      spacing: t.vineSpacingM, label: t.label,
    })).filter(t => t.line.length >= 2),
    plants: project.plants.map(p => plantCircle(p, s.globalGapM)),
    globalGap: s.globalGapM, overhang: s.overhangM, trunkSetback: s.trunkSetbackM, vineEdge: s.vineEdgeClearanceM ?? DEFAULTS.vineEdgeClearanceM,
  };
}

/** Rules pass within 1.5 in (DEFAULTS.ruleToleranceM): a distance that is a hair short of the requirement is OK. */
const EPS = DEFAULTS.ruleToleranceM;

/** One measured constraint; `ok` when actual ≥ required. */
export interface Measure {
  ruleId: RuleId; otherObjectId?: Id; otherLabel: string;
  actual: number; required: number;
  from: Vec2; to: Vec2; // segment to draw as a guide
}

/** Canopy edge to trellis foliage edge. The gap is measured to the true nearest point of the (possibly curved) line. */
export function trellisMeasure(c: Circle, t: TrellisShape): Measure {
  const cl = closestOnPolyline(c.pos, t.line, false);
  return {
    ruleId: 'trellisGap', otherObjectId: t.id, otherLabel: t.label,
    actual: Math.max(0, cl.dist - t.halfWidth) - c.r, required: t.gap, ...guide(c, cl.point, cl.dist, t.halfWidth),
  };
}

/** Is this point inside a planting zone set to ignore spacing rules? */
export const inFreeZone = (ctx: Pick<RuleContext, 'zones'>, p: Vec2): boolean => ctx.zones.some(z => z.free && pointInPolygon(p, z.poly));
const trellisFree = (ctx: RuleContext, t: TrellisShape) => ctx.zones.some(z => z.free) && inFreeZone(ctx, pointAtLength(t.line, polylineLength(t.line) / 2).p);

/** All constraint measurements for a candidate circle (used for rules, drag guides and the optimizer). */
export function measurePlant(ctx: RuleContext, c: Circle): Measure[] {
  const out: Measure[] = [];
  // a plant in a "ignore spacing" zone has no spacing rules (it still has to be inside a zone)
  if (inFreeZone(ctx, c.pos)) return ctx.area && !pointInRings(c.pos, ctx.area) ? measurePlantInside(ctx, c) : out;
  return measurePlantInside(ctx, c);
}
function measurePlantInside(ctx: RuleContext, c: Circle): Measure[] {
  const out: Measure[] = [];
  for (const o of ctx.plants) {
    if (o.id === c.id || inFreeZone(ctx, o.pos)) continue;
    const d = dist(c.pos, o.pos);
    const ux = d > 0 ? (o.pos.x - c.pos.x) / d : 1, uy = d > 0 ? (o.pos.y - c.pos.y) / d : 0;
    out.push({
      ruleId: 'canopyGap', otherObjectId: o.id, otherLabel: o.label,
      actual: d - c.r - o.r, required: Math.max(c.gap, o.gap),
      from: { x: c.pos.x + ux * c.r, y: c.pos.y + uy * c.r }, to: { x: o.pos.x - ux * o.r, y: o.pos.y - uy * o.r },
    });
  }
  for (const t of ctx.trellises) if (!trellisFree(ctx, t)) out.push(trellisMeasure(c, t));
  for (const s of ctx.structures) {
    const cl = closestOnPolyline(c.pos, s.poly, true);
    const inside = pointInPolygon(c.pos, s.poly);
    out.push({
      ruleId: 'structureClearance', otherObjectId: s.id, otherLabel: s.label,
      actual: (inside ? -cl.dist : cl.dist) - c.r, required: s.clearance, ...guide(c, cl.point, cl.dist, 0),
    });
  }
  if (ctx.area) {
    const cl = closestOnRings(c.pos, ctx.area);
    const inside = pointInRings(c.pos, ctx.area);
    const signed = inside ? cl.dist : -cl.dist; // trunk distance inside the outline
    out.push({
      ruleId: inside ? 'trunkSetback' : 'trunkInside', otherLabel: 'planting zone edge',
      actual: signed, required: ctx.trunkSetback, from: c.pos, to: cl.point,
    });
    // overhang: canopy may cross the outline by at most `overhang` → (dist − r) ≥ −overhang
    out.push({ ruleId: 'overhang', otherLabel: 'overhang limit', actual: signed - c.r, required: -ctx.overhang, from: c.pos, to: cl.point });
  }
  return out;
}

function guide(c: Circle, target: Vec2, d: number, shrink: number): { from: Vec2; to: Vec2 } {
  const ux = d > 0 ? (target.x - c.pos.x) / d : 1, uy = d > 0 ? (target.y - c.pos.y) / d : 0;
  return {
    from: { x: c.pos.x + ux * c.r, y: c.pos.y + uy * c.r },
    to: { x: target.x - ux * shrink, y: target.y - uy * shrink },
  };
}

/** Two decimals, so a near miss never reads like "3.0 ft; needs 3.0 ft". */
const fmt = (m: number) => `${(m / 0.3048).toFixed(2)} ft`;

function plantMessage(m: Measure): string {
  switch (m.ruleId) {
    case 'canopyGap': return `Canopy gap to ${m.otherLabel} is ${fmt(m.actual)}; needs ${fmt(m.required)}`;
    case 'trellisGap': return `Gap to ${m.otherLabel} foliage is ${fmt(m.actual)}; needs ${fmt(m.required)}`;
    case 'structureClearance': return `Clearance to ${m.otherLabel} is ${fmt(m.actual)}; needs ${fmt(m.required)}`;
    case 'trunkInside': return 'Trunk is outside every planting zone';
    case 'trunkSetback': return `Trunk is ${fmt(m.actual)} from the planting zone edge; needs ${fmt(m.required)}`;
    case 'overhang': return `Canopy crosses the planting zone edge by ${fmt(-m.actual)}; limit is ${fmt(-m.required)}`;
    default: return '';
  }
}

export function checkPlant(ctx: RuleContext, c: Circle): Violation[] {
  return measurePlant(ctx, c).filter(m => m.actual < m.required - EPS).map(m => ({
    ruleId: m.ruleId, severity: 'error' as const, message: plantMessage(m), otherObjectId: m.otherObjectId, actual: m.actual, required: m.required,
  }));
}

/** Sum of rule shortfalls in meters (0 = all hard rules satisfied). Used by snapping and the optimizer. */
export function plantPenalty(ctx: RuleContext, c: Circle): number {
  let pen = 0;
  for (const m of measurePlant(ctx, c)) if (m.actual < m.required - EPS) pen += m.required - m.actual;
  return pen;
}

/**
 * Trellis rules that don't involve trees: the foliage stays a safe distance inside the planting zones, keeps the
 * structure clearance, and doesn't overlap other trellises. `ignore` = trellis ids to skip (itself).
 */
export function checkTrellis(ctx: RuleContext, t: TrellisShape, ignore: Set<Id> = new Set([t.id])): Violation[] {
  const v: Violation[] = [];
  if (trellisFree(ctx, t)) return v;
  if (ctx.area) {
    // wire (vine trunks, posts, spline) to the zone outline; foliage doesn't count;
    // if part of the wire is outside, how far it sticks out (sampled every 0.25 m)
    const L = polylineLength(t.line);
    const n = Math.max(1, Math.ceil(L / 0.25));
    let outside = 0;
    for (let k = 0; k <= n; k++) {
      const sd = signedInsideDist(pointAtLength(t.line, (L * k) / n).p, ctx.area);
      if (sd < 0) outside = Math.max(outside, -sd);
    }
    const wire = outside > 0 ? -outside : Math.min(...ctx.area.map(r => polylineDistance(t.line, false, r, true)));
    const edge = wire; // measured from the wire (posts, vine trunks, spline): the foliage may overhang the clearance
    if (edge < ctx.vineEdge - EPS) {
      v.push({
        ruleId: 'vineEdge', severity: 'error', actual: edge, required: ctx.vineEdge,
        message: outside > 0 ? 'Part of the vine row is outside every planting zone'
          : `Vine row is ${fmt(edge)} from the planting zone edge; needs ${fmt(ctx.vineEdge)}`,
      });
    }
  }
  // foliage keeps the same clearance from structures as tree canopies do
  for (const s of ctx.structures) {
    const inside = t.line.some(p => pointInPolygon(p, s.poly));
    const d = (inside ? 0 : polylineDistance(t.line, false, s.poly, true)) - t.halfWidth;
    if (d < s.clearance - EPS) {
      v.push({
        ruleId: 'trellisStructure', severity: 'error', otherObjectId: s.id, actual: d, required: s.clearance,
        message: d < 0 ? `Foliage overlaps ${s.label}` : `Foliage is ${fmt(d)} from ${s.label}; needs ${fmt(s.clearance)}`,
      });
    }
  }
  for (const o of ctx.trellises) {
    if (ignore.has(o.id)) continue;
    const d = polylineDistance(t.line, false, o.line, false) - t.halfWidth - o.halfWidth;
    if (d < -EPS) v.push({ ruleId: 'trellisOverlap', severity: 'error', otherObjectId: o.id, actual: d, required: 0, message: `Foliage overlaps ${o.label}` });
  }
  return v;
}

export const trellisPenalty = (ctx: RuleContext, t: TrellisShape, ignore?: Set<Id>) =>
  checkTrellis(ctx, t, ignore).reduce((s, v) => s + (v.required - v.actual), 0);

/** Evaluate every hard rule. Returns violations keyed by object id (plants and trellises). */
export function evaluateRules(project: Project): Map<Id, Violation[]> {
  const ctx = buildRuleContext(project);
  const result = new Map<Id, Violation[]>();
  // existing foliage ("ignore rules") is never flagged itself; others still keep their distance from it
  const ignored = new Set(project.plants.filter(p => p.ignoreRules).map(p => p.id));
  for (const c of ctx.plants) {
    if (ignored.has(c.id)) continue;
    const v = checkPlant(ctx, c);
    if (v.length) result.set(c.id, v);
  }
  for (const t of ctx.trellises) {
    const v = checkTrellis(ctx, t);
    // vine rows must also clear existing foliage (for normal trees the tree carries that violation)
    for (const c of ctx.plants) {
      if (!ignored.has(c.id)) continue;
      const m = trellisMeasure(c, t);
      if (m.actual < m.required - EPS) {
        v.push({ ruleId: 'trellisGap', severity: 'error', otherObjectId: c.id, actual: m.actual, required: m.required,
          message: `Foliage is ${fmt(m.actual)} from ${c.label}; needs ${fmt(m.required)}` });
      }
    }
    if (v.length) result.set(t.id, v);
  }
  return result;
}

/** Total shortfall of a vine row (its own rules plus tree clearance), meters; 0 = valid. */
export function trellisTotalPenalty(ctx: RuleContext, t: TrellisShape): number {
  let pen = trellisPenalty(ctx, t);
  for (const c of ctx.plants) { const m = trellisMeasure(c, t); if (m.actual < m.required - EPS) pen += m.required - m.actual; }
  return pen;
}
/**
 * Nearest sideways shift of the whole vine row (spiral search, whole row moves rigidly) that satisfies every rule.
 * Cheap filter first: the row's bounding box must stay inside the zones' bounding box. Null if none within maxDist.
 */
export function findValidTrellisShift(ctx: RuleContext, t: TrellisShape, maxDist: number, step = 0.1): Vec2 | null {
  if (trellisTotalPenalty(ctx, t) <= 0) return { x: 0, y: 0 };
  const zb = ctx.area ? bbox(ctx.area.flat()) : null;
  const lb = bbox(t.line);
  for (let r = step; r <= maxDist + 1e-9; r += step) {
    const n = Math.max(12, Math.ceil((2 * Math.PI * r) / step));
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n, dx = r * Math.cos(a), dy = r * Math.sin(a);
      if (zb && (lb.minX + dx < zb.minX || lb.maxX + dx > zb.maxX || lb.minY + dy < zb.minY || lb.maxY + dy > zb.maxY)) continue;
      const moved = { ...t, line: t.line.map(p => ({ x: p.x + dx, y: p.y + dy })) };
      if (trellisTotalPenalty(ctx, moved) <= 0) return { x: dx, y: dy };
    }
  }
  return null;
}

/** Index of the planting zone that contains a point (first match), or -1. */
export function zoneIndexAt(ctx: Pick<RuleContext, 'zones'>, p: Vec2): number {
  return ctx.zones.findIndex(z => pointInPolygon(p, z.poly));
}

/**
 * Nearest position to `c.pos` that satisfies all hard rules (spiral search outward).
 * Returns null if nothing valid within maxDist.
 */
export function findValidSpot(ctx: RuleContext, c: Circle, maxDist: number, step = 0.1): Vec2 | null {
  if (plantPenalty(ctx, c) === 0) return c.pos;
  for (let r = step; r <= maxDist + 1e-9; r += step) {
    const n = Math.max(12, Math.ceil((2 * Math.PI * r) / step));
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      const pos = { x: c.pos.x + r * Math.cos(a), y: c.pos.y + r * Math.sin(a) };
      if (plantPenalty(ctx, { ...c, pos }) === 0) return pos;
    }
  }
  return null;
}
