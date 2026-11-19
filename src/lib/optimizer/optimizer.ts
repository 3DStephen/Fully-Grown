// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Layout optimizer (SPEC §12): multi-start seeding + simulated annealing, shrink-to-fit, diverse finalists.
// Works on one planting zone at a time. Movable trees and trellises in that zone are placed; everything else
// (other zones' plants, locked objects, structures) is a fixed obstacle.
import type { Id, PenPath, Plant, PlantingZone, Project, SpeciesMap, Trellis, Vec2 } from '../../types';
import { DEFAULT_WEIGHTS as DW, DEFAULTS } from '../config';
import {
  bbox, closestOnPolyline, dist, distToPolyline, flattenPath, isStraightLine, pointInPolygon, polygonArea,
  rigidPoint, transformPath, type BBox,
} from '../geometry';
import { linkedHeight } from '../plants';
import { buildRuleContext, plantPenalty, trellisMeasure, trellisPenalty, type RuleContext, type TrellisShape } from '../rules';
import { footprintPoints } from '../sun/analysis';
import { buildPrimitives, rayHits, transmittance, trellisPrims, type Prim } from '../sun/primitives';
import { buildSamples, sampleDays, type SunSamples } from '../sun/solar';
import { trellisPivot, vinesOnLine } from '../trellis';
import { isPartner } from '../warnings';
import { roomLeft, type RoomLeft } from '../capacity';

export type OptWeights = typeof DW;
export const DEFAULT_WEIGHTS: OptWeights = { ...DW };
export const WEIGHT_LABELS: Record<keyof OptWeights, string> = {
  sun: 'Sun requirement met', winter: 'Avoid winter shading', water: 'Similar water needs grouped',
  pollination: 'Pollination partners in range', microsite: 'Microsite temperature match', room: 'Leave room for more trees',
};
const KEYS = Object.keys(DEFAULT_WEIGHTS) as (keyof OptWeights)[];

export interface OptInput {
  project: Project;            // full project; anything not being placed is a fixed obstacle
  species: SpeciesMap;
  zoneId: Id;                  // trunks and vines must end up inside this planting zone
  trees: Plant[];              // trees to place (one entry per tree; fixed species counts)
  trellises?: Trellis[];       // movable trellises to place
  weights: OptWeights;
  shrinkToFit: boolean;
  seed?: number;
  timeBudgetMs?: number;       // total search time (default 30 s)
  iterations?: number;         // per start; overrides the time budget (used by tests)
  starts?: number;
}
export interface Layout {
  roomLeft?: RoomLeft;
  plants: Plant[];
  trellises: { id: Id; path: PenPath }[];
  /** trees that couldn't get a spot meeting every rule: still in `plants` (never removed), at the best spot found */
  didntFit: { id: Id; label: string; speciesId: string }[];
  pruned: { id: Id; label: string; originalM: number; newM: number }[];
  score: number;                              // 0–100
  breakdown: Record<keyof OptWeights, number>; // each 0–1
  feasible: boolean;
  /** ids of the project plants this layout replaces (set by the caller) */
  replaces?: Id[];
}

/** Trees and trellises: the optimizer may move anything that is not locked. */
export const isMovable = (p: { locked: boolean }) => !p.locked;

/** Movable trees (trunk inside) and trellises (midpoint inside) of a planting zone. */
export function zoneParticipants(project: Project, zone: PlantingZone): { plants: Plant[]; trellises: Trellis[] } {
  const poly = flattenPath(zone.path);
  return {
    plants: project.plants.filter(p => isMovable(p) && !p.ignoreRules && pointInPolygon(p.pos, poly)),
    trellises: project.trellises.filter(t => isMovable(t) && t.path.anchors.length >= 2 && pointInPolygon(trellisPivot(t), poly)),
  };
}

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface State {
  x: Float64Array; y: Float64Array; d: Float64Array; active: Uint8Array;  // trees
  tx: Float64Array; ty: Float64Array; ta: Float64Array;                   // trellises: offset + rotation (deg)
}
const cloneState = (s: State): State => ({
  x: s.x.slice(), y: s.y.slice(), d: s.d.slice(), active: s.active.slice(), tx: s.tx.slice(), ty: s.ty.slice(), ta: s.ta.slice(),
});

const WATER = { low: 0, medium: 1, high: 2 } as const;

interface TrellisBase {
  t: Trellis; pts: Vec2[]; pivot: Vec2; straight: boolean; heading: number; rotate: boolean;
  halfWidth: number; gap: number; spacing: number;
}

class Problem {
  n: number; m: number;
  ctx: RuleContext;                    // fixed obstacles only
  fixedPlants: Plant[];
  fixedPrims: Prim[];                  // structures, fixed trellises, fixed plants
  fixedPlantPrims: Prim[];
  noTrunk: Vec2[][] = [];
  noTrunkRibbons: { line: Vec2[]; half: number }[] = [];
  zone: Vec2[];
  box: BBox;
  regionArea: number;
  gap: Float64Array;
  minD: Float64Array;
  origD: Float64Array;
  structPolys: Vec2[][];
  structPts: [number, number, number][] = [];
  south: Vec2; west: Vec2;
  trans: Float64Array[];               // per tree: transmittance by month (1..12)
  tb: TrellisBase[];
  /** Positions where one more probe-size tree (7 ft canopy) could stand, given only the fixed obstacles. */
  probe: { x: Float64Array; y: Float64Array; r: number; gap: number } = { x: new Float64Array(0), y: new Float64Array(0), r: 0, gap: 0 };

  constructor(public input: OptInput) {
    const { project, species, trees } = input;
    const movingTrellises = input.trellises ?? [];
    this.n = trees.length;
    this.m = movingTrellises.length;
    const treeIds = new Set(trees.map(t => t.id)), trellisIds = new Set(movingTrellises.map(t => t.id));
    this.fixedPlants = project.plants.filter(p => !treeIds.has(p.id));
    const fixedProject: Project = { ...project, plants: this.fixedPlants, trellises: project.trellises.filter(t => !trellisIds.has(t.id)) };
    this.ctx = buildRuleContext(fixedProject);
    this.fixedPrims = buildPrimitives(fixedProject, species);
    this.fixedPlantPrims = this.fixedPrims.filter(p => p.owner === 'plant' && p.type === 'canopy');
    const zone = project.zones.find(z => z.id === input.zoneId);
    this.zone = zone ? flattenPath(zone.path) : [];
    this.box = bbox(this.zone);
    this.regionArea = Math.abs(polygonArea(this.zone));
    for (const a of project.areas) if (a.includeInOptimizer) { const p = flattenPath(a.path); if (p.length >= 3) this.noTrunk.push(p); }
    for (const w of project.paths) if (w.includeInOptimizer) this.noTrunkRibbons.push({ line: flattenPath(w.path), half: w.widthM / 2 });
    this.gap = Float64Array.from(trees.map(t => t.gapOverrideM ?? project.settings.globalGapM));
    this.minD = Float64Array.from(trees.map(t => species[t.speciesId].minMaintainableSpreadM!));
    this.origD = Float64Array.from(trees.map(t => t.prunedToFit?.originalDiameterM ?? t.targetCanopyDiameterM));
    this.structPolys = this.ctx.structures.map(s => s.poly);
    project.structures.forEach(s => {
      const poly = flattenPath(s.path);
      if (poly.length >= 3) this.structPts.push(...footprintPoints(poly, s.heightM / 2, 12));
    });
    const t = (project.settings.northAngleDeg * Math.PI) / 180;
    this.south = { x: -Math.sin(t), y: -Math.cos(t) };
    this.west = { x: -Math.cos(t), y: Math.sin(t) };
    this.trans = trees.map(tr => {
      const sp = species[tr.speciesId];
      const arr = new Float64Array(13);
      for (let mo = 1; mo <= 12; mo++) arr[mo] = 1 - (sp.deciduous && sp.leafOffMonths.includes(mo) ? sp.shadeDensityLeafOff : sp.shadeDensityLeafOn);
      return arr;
    });
    this.tb = movingTrellises.map(tr => {
      const pts = flattenPath(tr.path);
      const a = pts[0], b = pts[pts.length - 1];
      return {
        t: tr, pts, pivot: trellisPivot(tr), straight: isStraightLine(pts),
        heading: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI, rotate: tr.allowRotation,
        halfWidth: tr.foliageHalfWidthM, gap: tr.gapOverrideM ?? project.settings.trellisGapM, spacing: tr.vineSpacingM,
      };
    });
  }

  buildProbe() {
    const s = this.input.project.settings;
    const r = DEFAULTS.probeCanopyM / 2, gap = s.globalGapM, step = 0.3048;
    const xs: number[] = [], ys: number[] = [];
    for (let y = this.box.minY + step / 2; y < this.box.maxY; y += step) for (let x = this.box.minX + step / 2; x < this.box.maxX; x += step) {
      const pos = { x, y };
      if (!pointInPolygon(pos, this.zone) || this.noTrunkPenalty(pos) > 0) continue;
      if (plantPenalty(this.ctx, { id: '__probe', pos, r, gap }) > 0) continue;
      xs.push(x); ys.push(y);
    }
    this.probe = { x: Float64Array.from(xs), y: Float64Array.from(ys), r, gap };
  }

  /**
   * "Leave room for more trees": the share of probe positions still usable by one more 7 ft tree after the trees and
   * vines being placed. Tucking trees against edges and each other keeps this high.
   */
  roomScore(s: State, shapes: TrellisShape[]): number {
    const P = this.probe, n = P.x.length;
    if (!n) return 1;
    let free = 0;
    for (let k = 0; k < n; k++) {
      const x = P.x[k], y = P.y[k];
      let ok = true;
      for (let i = 0; i < this.n && ok; i++) {
        if (!s.active[i]) continue;
        const need = P.r + s.d[i] / 2 + Math.max(P.gap, this.gap[i]);
        const dx = x - s.x[i], dy = y - s.y[i];
        if (dx * dx + dy * dy < need * need) ok = false;
      }
      for (let j = 0; j < shapes.length && ok; j++) {
        const sh = shapes[j];
        if (distToPolyline({ x, y }, sh.line, false) - sh.halfWidth - P.r < sh.gap) ok = false;
      }
      if (ok) free++;
    }
    return free / n;
  }

  /** Trellis j's current line and rule shape. */
  shape(s: State, j: number): TrellisShape {
    const b = this.tb[j];
    const off = { x: s.tx[j], y: s.ty[j] };
    return { id: b.t.id, line: b.pts.map(p => rigidPoint(p, b.pivot, s.ta[j], off)), halfWidth: b.halfWidth, gap: b.gap, spacing: b.spacing, label: b.t.label };
  }
  shapes(s: State): TrellisShape[] { return this.tb.map((_, j) => this.shape(s, j)); }

  /** Rotation that puts a straight trellis on an absolute 45° heading (k = 0..3). */
  snapRotation(j: number, k: number): number { return k * 45 - this.tb[j].heading; }

  outsideZone(p: Vec2): number {
    if (this.zone.length < 3 || pointInPolygon(p, this.zone)) return 0;
    return 0.5 + distToPolyline(p, this.zone, true);
  }
  noTrunkPenalty(p: Vec2): number {
    let pen = 0;
    for (const z of this.noTrunk) if (pointInPolygon(p, z)) pen += 0.5 + distToPolyline(p, z, true);
    for (const rb of this.noTrunkRibbons) { const d = distToPolyline(p, rb.line, false); if (d < rb.half) pen += 0.5 + rb.half - d; }
    return pen;
  }

  /** Hard-rule shortfall of tree i against fixed obstacles, the zone and no-trunk areas. */
  staticPenalty(s: State, i: number): number {
    const pos = { x: s.x[i], y: s.y[i] };
    return plantPenalty(this.ctx, { id: '__opt' + i, pos, r: s.d[i] / 2, gap: this.gap[i] }) + this.outsideZone(pos) + this.noTrunkPenalty(pos);
  }
  pairPenalty(s: State, i: number, j: number): number {
    const need = Math.max(this.gap[i], this.gap[j]);
    const actual = Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) - (s.d[i] + s.d[j]) / 2;
    return actual < need - 1e-6 ? need - actual : 0;
  }
  treeTrellisPenalty(s: State, i: number, sh: TrellisShape): number {
    const m = trellisMeasure({ id: '', pos: { x: s.x[i], y: s.y[i] }, r: s.d[i] / 2, gap: this.gap[i] }, sh);
    return m.actual < m.required - 1e-6 ? m.required - m.actual : 0;
  }
  /** Trellis rules against fixed obstacles, the zone, no-trunk areas and fixed plants. */
  trellisStatic(sh: TrellisShape): number {
    let pen = trellisPenalty(this.ctx, sh);
    for (const v of vinesOnLine(sh.line, sh.spacing)) pen += this.outsideZone(v) + this.noTrunkPenalty(v);
    for (const c of this.ctx.plants) {
      const m = trellisMeasure(c, sh);
      if (m.actual < m.required - 1e-6) pen += m.required - m.actual;
    }
    return pen;
  }
  /** Foliage overlap between two moving trellises. */
  trellisPair(a: TrellisShape, b: TrellisShape): number {
    return trellisPenalty({ ...this.ctx, area: null, structures: [], trellises: [b] }, a, new Set());
  }

  /** Per-object hard penalties. Pair shortfalls are counted on both objects. */
  penalties(s: State, shapes = this.shapes(s)): { tree: Float64Array; trellis: Float64Array } {
    const tree = new Float64Array(this.n), trellis = new Float64Array(this.m);
    for (let i = 0; i < this.n; i++) {
      if (!s.active[i]) continue;
      tree[i] += this.staticPenalty(s, i);
      for (let j = i + 1; j < this.n; j++) {
        if (!s.active[j]) continue;
        const pp = this.pairPenalty(s, i, j);
        tree[i] += pp; tree[j] += pp;
      }
      shapes.forEach((sh, j) => { const p = this.treeTrellisPenalty(s, i, sh); tree[i] += p; trellis[j] += p; });
    }
    shapes.forEach((sh, j) => {
      trellis[j] += this.trellisStatic(sh);
      for (let k = j + 1; k < shapes.length; k++) { const p = this.trellisPair(sh, shapes[k]); trellis[j] += p; trellis[k] += p; }
    });
    return { tree, trellis };
  }
  /** Total hard-rule shortfall (each pair counted once). */
  hard(s: State): number {
    const shapes = this.shapes(s);
    let t = 0;
    for (let i = 0; i < this.n; i++) {
      if (!s.active[i]) continue;
      t += this.staticPenalty(s, i);
      for (let j = i + 1; j < this.n; j++) if (s.active[j]) t += this.pairPenalty(s, i, j);
      for (const sh of shapes) t += this.treeTrellisPenalty(s, i, sh);
    }
    shapes.forEach((sh, j) => {
      t += this.trellisStatic(sh);
      for (let k = j + 1; k < shapes.length; k++) t += this.trellisPair(sh, shapes[k]);
    });
    return t;
  }

  height(i: number, d: number): number {
    const tr = this.input.trees[i], sp = this.input.species[tr.speciesId];
    return !tr.heightLinked && tr.heightOverrideM != null ? tr.heightOverrideM : linkedHeight(sp, d);
  }

  warmth(pos: Vec2, r: number): number {
    let w = 0;
    const R = DEFAULTS.micrositeRangeM;
    for (const poly of this.structPolys) {
      if (pointInPolygon(pos, poly)) continue;
      const cl = closestOnPolyline(pos, poly, true);
      if (cl.dist < 1e-6) continue;
      const vx = (pos.x - cl.point.x) / cl.dist, vy = (pos.y - cl.point.y) / cl.dist;
      const facing = Math.max(0, vx * this.south.x + vy * this.south.y, vx * this.west.x + vy * this.west.y);
      const edge = Math.max(0, cl.dist - r - this.input.project.settings.structureClearanceM);
      w = Math.max(w, Math.max(0, 1 - edge / R) * facing);
    }
    return w;
  }
}

/** Scores a state with a given sun sample set. Shading from fixed obstacles is cached per tree / trellis. */
class Evaluator {
  private cacheKey: string[] = [];
  private cacheT: Float32Array[] = [];
  private tKey: string[] = [];
  private tCache: Float32Array[] = [];
  private winter: SunSamples;
  constructor(private pb: Problem, private samples: SunSamples) {
    const s = pb.input.project.settings;
    this.winter = buildSamples([{ month: 12, day: 21 }], s.location.lat, s.location.lon, s.northAngleDeg, 60, 5);
  }

  private points(st: State, i: number): Float64Array {
    const sp = this.pb.input.species[this.pb.input.trees[i].speciesId];
    const base = this.pb.input.trees[i].elevationOverrideM ?? 0;
    const a = st.d[i] / 2, h = Math.max(this.pb.height(i, st.d[i]), sp.trunkHeightM + 0.1);
    const b = (h - sp.trunkHeightM) / 2, cz = base + sp.trunkHeightM + b;
    const k = 0.6, zr = cz + b * Math.sqrt(1 - k * k), x = st.x[i], y = st.y[i];
    return Float64Array.from([x, y, cz + b, x + k * a, y, zr, x - k * a, y, zr, x, y + k * a, zr, x, y - k * a, zr, /* ellipsoid */ a, b, cz]);
  }

  scores(st: State): Record<keyof OptWeights, number> {
    const pb = this.pb, n = pb.n, { species, trees } = pb.input;
    const act: number[] = [];
    for (let i = 0; i < n; i++) if (st.active[i]) act.push(i);
    const out: Record<keyof OptWeights, number> = { sun: 1, winter: 1, water: 1, pollination: 1, microsite: 1, room: 1 };
    const shapes = pb.shapes(st);
    const grape = species.grape;
    const tPrims = shapes.map((sh, j) => trellisPrims(sh.id, sh.line, sh.halfWidth, pb.tb[j].t.heightM, grape));
    if (!act.length && !shapes.length) return out;
    const pts = act.map(i => this.points(st, i));
    const S = this.samples, W = this.winter;

    // --- sun: direct-sun hours per tree (and per moving trellis) vs the species' ideal
    let sunSum = 0, sunN = 0;
    act.forEach((i, ai) => {
      const P = pts[ai];
      const key = `${st.x[i]},${st.y[i]},${st.d[i]}`;
      let stat = this.cacheT[i];
      if (this.cacheKey[i] !== key || !stat) {
        stat = this.cacheT[i] ?? new Float32Array(S.count * 5);
        for (let k = 0; k < S.count; k++) {
          const dx = S.dirs[k * 3], dy = S.dirs[k * 3 + 1], dz = S.dirs[k * 3 + 2];
          for (let q = 0; q < 5; q++) stat[k * 5 + q] = transmittance(pb.fixedPrims, P[q * 3], P[q * 3 + 1], P[q * 3 + 2], dx, dy, dz, S.months[k]);
        }
        this.cacheT[i] = stat; this.cacheKey[i] = key;
      }
      let total = 0;
      for (let k = 0; k < S.count; k++) {
        const dx = S.dirs[k * 3], dy = S.dirs[k * 3 + 1], dz = S.dirs[k * 3 + 2], month = S.months[k];
        for (let q = 0; q < 5; q++) {
          let t = stat[k * 5 + q];
          if (t <= 0) continue;
          const ox = P[q * 3], oy = P[q * 3 + 1], oz = P[q * 3 + 2];
          for (let aj = 0; aj < act.length && t > 0; aj++) {
            if (aj === ai) continue;
            if (hitEllipsoid(pts[aj], st.x[act[aj]], st.y[act[aj]], ox, oy, oz, dx, dy, dz)) t *= pb.trans[act[aj]][month];
          }
          for (const tp of tPrims) for (const p of tp) if (t > 0 && rayHits(p, ox, oy, oz, dx, dy, dz)) t *= grapeTrans(grape, month);
          total += t;
        }
      }
      const hours = (total * S.dtHours) / S.dayCount / 5;
      sunSum += Math.min(1, hours / species[trees[i].speciesId].idealSunHoursPerDay);
      sunN++;
    });
    shapes.forEach((sh, j) => {
      const vines = vinesOnLine(sh.line, sh.spacing);
      const z = pb.tb[j].t.heightM;
      const key = sh.line.map(p => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(';');
      let stat = this.tCache[j];
      if (this.tKey[j] !== key || !stat) {
        stat = new Float32Array(S.count * vines.length);
        for (let k = 0; k < S.count; k++) {
          const dx = S.dirs[k * 3], dy = S.dirs[k * 3 + 1], dz = S.dirs[k * 3 + 2];
          vines.forEach((v, q) => { stat![k * vines.length + q] = transmittance(pb.fixedPrims, v.x, v.y, z, dx, dy, dz, S.months[k]); });
        }
        this.tCache[j] = stat; this.tKey[j] = key;
      }
      let total = 0;
      for (let k = 0; k < S.count; k++) {
        const dx = S.dirs[k * 3], dy = S.dirs[k * 3 + 1], dz = S.dirs[k * 3 + 2], month = S.months[k];
        vines.forEach((v, q) => {
          let t = stat![k * vines.length + q];
          for (let aj = 0; aj < act.length && t > 0; aj++) {
            if (hitEllipsoid(pts[aj], st.x[act[aj]], st.y[act[aj]], v.x, v.y, z, dx, dy, dz)) t *= pb.trans[act[aj]][month];
          }
          tPrims.forEach((tp, jj) => { if (jj !== j) for (const p of tp) if (t > 0 && rayHits(p, v.x, v.y, z, dx, dy, dz)) t *= grapeTrans(grape, month); });
          total += t;
        });
      }
      const hours = (total * S.dtHours) / S.dayCount / Math.max(1, vines.length);
      sunSum += Math.min(1, hours / grape.idealSunHoursPerDay);
      sunN++;
    });
    out.sun = sunN ? sunSum / sunN : 1;
    if (!act.length) return out;

    // --- winter shading caused by plants: on other plants' canopies and on structures
    if (W.count) {
      let treeShade = 0;
      act.forEach((i, ai) => {
        const P = pts[ai];
        let lit = 0;
        for (let k = 0; k < W.count; k++) {
          const dx = W.dirs[k * 3], dy = W.dirs[k * 3 + 1], dz = W.dirs[k * 3 + 2];
          for (let q = 0; q < 5; q++) {
            let t = transmittance(pb.fixedPlantPrims, P[q * 3], P[q * 3 + 1], P[q * 3 + 2], dx, dy, dz, 12);
            for (let aj = 0; aj < act.length && t > 0; aj++) {
              if (aj !== ai && hitEllipsoid(pts[aj], st.x[act[aj]], st.y[act[aj]], P[q * 3], P[q * 3 + 1], P[q * 3 + 2], dx, dy, dz)) t *= pb.trans[act[aj]][12];
            }
            lit += t;
          }
        }
        treeShade += 1 - lit / (W.count * 5);
      });
      treeShade /= act.length;
      let structShade = 0;
      if (pb.structPts.length) {
        let lit = 0;
        for (let k = 0; k < W.count; k++) {
          const dx = W.dirs[k * 3], dy = W.dirs[k * 3 + 1], dz = W.dirs[k * 3 + 2];
          for (const [x, y, z] of pb.structPts) {
            let t = 1;
            for (let aj = 0; aj < act.length && t > 0; aj++) if (hitEllipsoid(pts[aj], st.x[act[aj]], st.y[act[aj]], x, y, z, dx, dy, dz)) t *= pb.trans[act[aj]][12];
            lit += t;
          }
        }
        structShade = 1 - lit / (W.count * pb.structPts.length);
      }
      out.winter = 1 - (pb.structPts.length ? (treeShade + structShade) / 2 : treeShade);
    }

    // everything below considers fixed plants as neighbors too
    const all = [
      ...act.map(i => ({ x: st.x[i], y: st.y[i], r: st.d[i] / 2, sp: species[trees[i].speciesId] })),
      ...pb.fixedPlants.map(p => ({ x: p.pos.x, y: p.pos.y, r: p.targetCanopyDiameterM / 2, sp: species[p.speciesId] })),
    ];
    const m = act.length;
    let water = 0, poll = 0, pollN = 0, micro = 0, nnSum = 0;
    for (let a = 0; a < m; a++) {
      const A = all[a];
      let d1 = Infinity, d2 = Infinity, w1 = 0, w2 = 0;
      let partner = Infinity;
      for (let b = 0; b < all.length; b++) {
        if (b === a) continue;
        const B = all[b];
        const d = Math.hypot(A.x - B.x, A.y - B.y);
        const wd = Math.abs(WATER[A.sp.waterNeed] - WATER[B.sp.waterNeed]) / 2;
        if (d < d1) { d2 = d1; w2 = w1; d1 = d; w1 = wd; } else if (d < d2) { d2 = d; w2 = wd; }
        if (A.sp.pollination.partnerBenefit !== 'none' && isPartner(A.sp, B.sp)) partner = Math.min(partner, d);
      }
      water += d1 === Infinity ? 1 : d2 === Infinity ? 1 - w1 : 1 - (w1 + w2) / 2;
      if (A.sp.pollination.partnerBenefit !== 'none') {
        const max = A.sp.pollination.maxPartnerDistanceM ?? DEFAULTS.partnerDistanceM;
        poll += partner <= max ? 1 : Math.max(0, 1 - (partner - max) / max);
        pollN++;
      }
      const warm = pb.warmth({ x: A.x, y: A.y }, A.r);
      micro += A.sp.warmthPreference === 'warm' || A.sp.frostTender ? (A.sp.warmthPreference === 'cool' ? 0.5 : warm)
        : A.sp.warmthPreference === 'cool' ? 1 - warm : 0.5;
      nnSum += d1 === Infinity ? 0 : d1;
    }
    out.water = water / m;
    out.pollination = pollN ? poll / pollN : 1;
    out.microsite = pb.structPolys.length ? micro / m : 1;
    void nnSum;
    out.room = pb.roomScore(st, shapes);
    return out;
  }
}

const grapeTrans = (g: { leafOffMonths: number[]; shadeDensityLeafOn: number; shadeDensityLeafOff: number }, month: number) =>
  1 - (g.leafOffMonths.includes(month) ? g.shadeDensityLeafOff : g.shadeDensityLeafOn);

/** Ray vs canopy ellipsoid; E = point array from Evaluator.points (a, b, cz at indices 15..17). */
function hitEllipsoid(E: Float64Array, cx: number, cy: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): boolean {
  const a = E[15], b = E[16];
  const X = (ox - cx) / a, Y = (oy - cy) / a, Z = (oz - E[17]) / b;
  const C = X * X + Y * Y + Z * Z - 1;
  if (C <= 0) return true;
  const DX = dx / a, DY = dy / a, DZ = dz / b;
  const B = X * DX + Y * DY + Z * DZ;
  if (B >= 0) return false;
  return B * B - (DX * DX + DY * DY + DZ * DZ) * C >= 0;
}

function weighted(w: OptWeights, s: Record<keyof OptWeights, number>): number {
  let t = 0;
  for (const k of KEYS) t += w[k] * s[k];
  return t;
}

/** Mean displacement between two layouts (trees matched greedily per species; trellises by id, via their first point). */
export function layoutDistance(a: Layout, b: Layout): number {
  let sum = 0, cnt = 0;
  const bySpecies = new Map<string, Plant[]>();
  for (const p of b.plants) { const l = bySpecies.get(p.speciesId); if (l) l.push(p); else bySpecies.set(p.speciesId, [p]); }
  for (const p of a.plants) {
    const pool = bySpecies.get(p.speciesId);
    if (!pool?.length) continue;
    let best = 0, bd = Infinity;
    pool.forEach((q, i) => { const d = dist(p.pos, q.pos); if (d < bd) { bd = d; best = i; } });
    pool.splice(best, 1);
    sum += bd; cnt++;
  }
  for (const t of a.trellises) {
    const u = b.trellises.find(x => x.id === t.id);
    if (!u) continue;
    const pa = t.path.anchors, pb = u.path.anchors;
    sum += (dist(pa[0].p, pb[0].p) + dist(pa[pa.length - 1].p, pb[pb.length - 1].p)) / 2; cnt++;
  }
  return cnt ? sum / cnt : 0;
}

export function optimize(
  input: OptInput,
  onProgress?: (fraction: number, message: string) => void,
): Layout[] {
  const pb = new Problem(input);
  const { trees, weights, project } = input;
  const n = pb.n, m = pb.m;
  if ((!n && !m) || pb.zone.length < 3) return [];
  pb.buildProbe();
  const rand = mulberry32(input.seed ?? 12345);
  const starts = input.starts ?? 6;
  const budget = input.timeBudgetMs ?? 30000;
  const perStartMs = budget / starts;
  const s = project.settings;
  const fast = new Evaluator(pb, buildSamples(sampleDays(s.sun, 15), s.location.lat, s.location.lon, s.northAngleDeg, 60, 5));
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => pb.origD[b] - pb.origD[a]);
  const span = Math.max(pb.box.maxX - pb.box.minX, pb.box.maxY - pb.box.minY);

  const randomRotation = (j: number): number => {
    const b = pb.tb[j];
    if (!b.rotate) return 0;
    return b.straight ? pb.snapRotation(j, Math.floor(rand() * 4)) : rand() * 360;
  };

  const seedState = (): State => {
    const st: State = {
      x: new Float64Array(n), y: new Float64Array(n), d: pb.origD.slice(), active: new Uint8Array(n),
      tx: new Float64Array(m), ty: new Float64Array(m), ta: new Float64Array(m),
    };
    // trellises first: they are long and the hardest to fit
    const placed: TrellisShape[] = [];
    for (let j = 0; j < m; j++) {
      let best = Infinity, bx = 0, by = 0, ba = 0;
      for (let k = 0; k < 300; k++) {
        st.ta[j] = randomRotation(j);
        st.tx[j] = pb.box.minX + rand() * (pb.box.maxX - pb.box.minX) - pb.tb[j].pivot.x;
        st.ty[j] = pb.box.minY + rand() * (pb.box.maxY - pb.box.minY) - pb.tb[j].pivot.y;
        const sh = pb.shape(st, j);
        let pen = pb.trellisStatic(sh);
        for (const o of placed) pen += pb.trellisPair(sh, o);
        if (pen < best) { best = pen; bx = st.tx[j]; by = st.ty[j]; ba = st.ta[j]; if (pen === 0) break; }
      }
      st.tx[j] = bx; st.ty[j] = by; st.ta[j] = ba;
      placed.push(pb.shape(st, j));
    }
    for (const i of order) {
      let best = Infinity, bx = 0, by = 0;
      for (let k = 0; k < 300; k++) {
        st.x[i] = pb.box.minX + rand() * (pb.box.maxX - pb.box.minX);
        st.y[i] = pb.box.minY + rand() * (pb.box.maxY - pb.box.minY);
        let pen = pb.staticPenalty(st, i);
        for (let j = 0; j < n; j++) if (st.active[j]) pen += pb.pairPenalty(st, i, j);
        for (const sh of placed) pen += pb.treeTrellisPenalty(st, i, sh);
        if (pen < best) { best = pen; bx = st.x[i]; by = st.y[i]; if (pen === 0) break; }
      }
      st.x[i] = bx; st.y[i] = by; st.active[i] = 1;
    }
    return st;
  };

  const energyOf = (st: State): number => {
    const h = pb.hard(st);
    return h > 0 ? h * 1e6 : -weighted(weights, fast.scores(st));
  };

  const anneal = (st: State, iterations: number | null, ms: number, report: (f: number) => void): State => {
    let cur = cloneState(st), curE = energyOf(cur);
    let best = cloneState(cur), bestE = curE;
    const act: number[] = [];
    for (let i = 0; i < n; i++) if (cur.active[i]) act.push(i);
    const objects = act.length + m;
    if (!objects) return cur;
    const t0 = now();
    const T0 = 0.6, T1 = 0.004;
    for (let it = 0; ; it++) {
      const f = iterations != null ? it / iterations : (now() - t0) / ms;
      if (f >= 1) break;
      if (it % 25 === 0) report(f);
      const T = T0 * Math.pow(T1 / T0, f);
      const sigma = Math.max(0.15, span * 0.25 * (1 - f) * (1 - f));
      const pick = Math.floor(rand() * objects);
      let undo: () => void;
      if (pick >= act.length) {
        // trellis move: translate, or rotate when allowed
        const j = pick - act.length, b = pb.tb[j];
        const ox = cur.tx[j], oy = cur.ty[j], oa = cur.ta[j];
        if (b.rotate && rand() < 0.35) {
          cur.ta[j] = b.straight ? pb.snapRotation(j, Math.floor(rand() * 4)) : oa + gauss() * Math.max(5, 90 * (1 - f));
        } else { cur.tx[j] = ox + gauss() * sigma; cur.ty[j] = oy + gauss() * sigma; }
        undo = () => { cur.tx[j] = ox; cur.ty[j] = oy; cur.ta[j] = oa; };
      } else {
        const i = act[pick];
        const ox = cur.x[i], oy = cur.y[i];
        if (rand() < 0.15 && act.length > 1) {
          const j = act[Math.floor(rand() * act.length)];
          if (j === i) continue;
          const jx = cur.x[j], jy = cur.y[j];
          cur.x[i] = jx; cur.y[i] = jy; cur.x[j] = ox; cur.y[j] = oy;
          undo = () => { cur.x[i] = ox; cur.y[i] = oy; cur.x[j] = jx; cur.y[j] = jy; };
        } else {
          cur.x[i] = ox + gauss() * sigma; cur.y[i] = oy + gauss() * sigma;
          undo = () => { cur.x[i] = ox; cur.y[i] = oy; };
        }
      }
      const e = energyOf(cur);
      const dE = e - curE;
      if (dE <= 0 || rand() < Math.exp(-dE / T)) {
        curE = e;
        if (e < bestE) { bestE = e; best = cloneState(cur); }
      } else undo();
    }
    return best;
  };

  const results: State[] = [];
  for (let run = 0; run < starts; run++) {
    const report = (f: number) => onProgress?.((run + f * 0.95) / starts * 0.95, `Layout attempt ${run + 1} of ${starts}`);
    let st = anneal(seedState(), input.iterations ?? null, perStartMs * 0.7, f => report(f * 0.7));
    // shrink-to-fit, then drop trees that still don't fit
    const fixIters = input.iterations != null ? Math.max(50, Math.floor(input.iterations / 6)) : null;
    for (let round = 0; round < 60; round++) {
      const pen = pb.penalties(st).tree;
      const bad = Array.from({ length: n }, (_, i) => i).filter(i => st.active[i] && pen[i] > 1e-6).sort((a, b) => pen[b] - pen[a]);
      if (!bad.length) break; // only trellis-only problems may remain; trees can't fix those
      const shrinkable = input.shrinkToFit ? bad.filter(i => st.d[i] > pb.minD[i] + 1e-6) : [];
      if (shrinkable.length) {
        for (const i of shrinkable) st.d[i] = Math.max(pb.minD[i], st.d[i] - 0.05 * pb.origD[i]);
      } else {
        st.active[bad[0]] = 0; // "Didn't fit" tray
      }
      st = anneal(st, fixIters, (perStartMs * 0.3) / 8, () => report(0.7 + 0.3 * Math.min(1, round / 10)));
    }
    results.push(snapState(pb, st, input.project.settings.snapStepM ?? DEFAULTS.snapStepM));
  }

  onProgress?.(0.96, 'Scoring finalists');
  const full = new Evaluator(pb, buildSamples(sampleDays(s.sun, 7), s.location.lat, s.location.lon, s.northAngleDeg, 30, DEFAULTS.minSunAltitudeDeg));
  const wSum = KEYS.reduce((t, k) => t + weights[k], 0) || 1;
  const layouts: Layout[] = results.map(st => {
    const breakdown = full.scores(st);
    const plants: Plant[] = [], didntFit: Layout['didntFit'] = [], pruned: Layout['pruned'] = [];
    trees.forEach((t, i) => {
      // a tree is never removed: one that couldn't get a valid spot stays at the best spot found (flagged by the rules)
      if (!st.active[i]) didntFit.push({ id: t.id, label: t.label, speciesId: t.speciesId });
      const shrunk = st.d[i] < pb.origD[i] - 1e-6;
      const { prunedToFit: _old, ...rest } = t;
      plants.push({
        ...rest, pos: { x: st.x[i], y: st.y[i] }, targetCanopyDiameterM: st.d[i],
        ...(shrunk ? { prunedToFit: { originalDiameterM: pb.origD[i] } } : {}),
      });
      if (shrunk) pruned.push({ id: t.id, label: t.label, originalM: pb.origD[i], newM: st.d[i] });
    });
    const trellises = pb.tb.map((b, j) => ({ id: b.t.id, path: transformPath(b.t.path, b.pivot, st.ta[j], { x: st.tx[j], y: st.ty[j] }) }));
    const missing = n ? didntFit.length / n : 0;
    return {
      plants, trellises, didntFit, pruned, breakdown, feasible: pb.hard(st) < 1e-6,
      roomLeft: roomLeft(withLayout(project, plants, trellises, trees.map(t => t.id)), input.zoneId),
      score: Math.max(0, (weighted(weights, breakdown) / wSum) * 100 * (1 - missing)),
    };
  });

  // keep the best 3–5 that differ meaningfully
  layouts.sort((a, b) => Number(b.feasible) - Number(a.feasible) || a.didntFit.length - b.didntFit.length || b.score - a.score);
  const minDist = 1.5 * s.globalGapM;
  const kept: Layout[] = [];
  for (const l of layouts) if (kept.length < 5 && kept.every(k => layoutDistance(k, l) > minDist)) kept.push(l);
  for (const l of layouts) if (kept.length < 3 && !kept.includes(l)) kept.push(l); // small zones: fill to 3 even if similar
  onProgress?.(1, 'Done');
  return kept;
}

/** The project with a layout's trees and trellis paths swapped in. */
function withLayout(project: Project, plants: Plant[], trellises: { id: Id; path: PenPath }[], replaces: Id[]): Project {
  const gone = new Set(replaces);
  const moved = new Map(trellises.map(t => [t.id, t.path]));
  return {
    ...project,
    plants: [...project.plants.filter(p => !gone.has(p.id)), ...plants],
    trellises: project.trellises.map(t => (moved.has(t.id) ? { ...t, path: moved.get(t.id)! } : t)),
  };
}

/**
 * Snap every placed tree (and each moved trellis's midpoint) to the placement grid, trying the nearest grid
 * points first and keeping a spot only if it doesn't add any rule shortfall.
 */
function snapState(pb: Problem, st: State, step: number): State {
  if (!(step > 0)) return st;
  const out = cloneState(st);
  const cands = (x: number, y: number) => {
    const gx = Math.round(x / step) * step, gy = Math.round(y / step) * step;
    const list: [number, number][] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) list.push([gx + i * step, gy + j * step]);
    return list.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y));
  };
  const before = pb.hard(out);
  for (let i = 0; i < pb.n; i++) {
    if (!out.active[i]) continue;
    const ox = out.x[i], oy = out.y[i];
    for (const [x, y] of cands(ox, oy)) {
      out.x[i] = x; out.y[i] = y;
      if (pb.hard(out) <= before + 1e-9) break;
      out.x[i] = ox; out.y[i] = oy;
    }
  }
  for (let j = 0; j < pb.m; j++) {
    const b = pb.tb[j], ox = out.tx[j], oy = out.ty[j];
    const px = b.pivot.x + ox, py = b.pivot.y + oy;
    for (const [x, y] of cands(px, py)) {
      out.tx[j] = x - b.pivot.x; out.ty[j] = y - b.pivot.y;
      if (pb.hard(out) <= before + 1e-9) break;
      out.tx[j] = ox; out.ty[j] = oy;
    }
  }
  return out;
}
