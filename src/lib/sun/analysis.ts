// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Sun-exposure heatmap and per-object sun metrics (SPEC §11.4–11.5). Runs in a Web Worker.
import { PLANTED_AREAS, type Id, type Plant, type Project, type Species, type SpeciesMap, type Vec2 } from '../../types';
import { DEFAULTS } from '../config';
import { bbox, flattenPath, pointInPolygon, pointInRings } from '../geometry';
import { zoneArea } from '../rules';
import { canopyEllipsoid } from '../plants';
import { CANOPY_DIRS, canopyUnitDirs } from './canopy';
import { buildPrimitives, primDensity, rayHits, transmittance, type Prim } from './primitives';
import { buildSamples, sampleDays, type SunSamples } from './solar';
import { groundAt, groundRaw, horizonLookup, horizonTan, plantBase, terrainBlocks, zoneSurface, type CanopyMask, type Ground } from '../ground';

export interface SunResult {
  nx: number; ny: number; minX: number; minY: number; cell: number;
  /** average direct-sun hours/day per cell on the canopy surface where a tree covers the cell (that tree's own shade
   *  left out), on the ground elsewhere; NaN outside the planting zones */
  grid: Float32Array;
  /** the same on the ground everywhere (under a tree: in its shade). The default heatmap. */
  groundGrid: Float32Array;
  maxHours: number;
  plantHours: Record<Id, number>;
  areaHours: Record<Id, number>;
  dayCount: number;
  /** 1 where a tree canopy covers the cell (then `grid` is the canopy value there) */
  canopyMask?: Uint8Array;
  /** per tree: average direct-sun hours/day on its canopy surface in each of CANOPY_DIRS directions (see canopy.ts) */
  canopyHours?: Record<Id, Float32Array>;
  /** ground height per cell (for draping the heatmap in 3D) */
  groundZ?: Float32Array;
}

/** 5 sample points on the upper canopy: top center + 4 at 60% radius (SPEC §11.5). */
export function canopySamplePoints(plant: Plant, sp: Species, baseZ?: number): [number, number, number][] {
  const e = canopyEllipsoid(plant, sp, baseZ);
  const k = 0.6, zr = e.cz + e.b * Math.sqrt(1 - k * k);
  return [
    [e.cx, e.cy, e.cz + e.b],
    [e.cx + k * e.a, e.cy, zr], [e.cx - k * e.a, e.cy, zr],
    [e.cx, e.cy + k * e.a, zr], [e.cx, e.cy - k * e.a, zr],
  ];
}

/** Average direct-sun hours/day at a set of points (mean over the points). */
export function pointsSunHours(
  points: [number, number, number][], prims: Prim[], samples: SunSamples, skip?: (p: Prim) => boolean,
): number {
  if (!points.length || !samples.dayCount) return 0;
  let total = 0;
  for (let k = 0; k < samples.count; k++) {
    const dx = samples.dirs[k * 3], dy = samples.dirs[k * 3 + 1], dz = samples.dirs[k * 3 + 2];
    for (const [x, y, z] of points) total += transmittance(prims, x, y, z, dx, dy, dz, samples.months[k], skip);
  }
  return (total * samples.dtHours) / samples.dayCount / points.length;
}

/** Horizon rows cached across runs in this worker: moving one tree only recomputes the cells it covers. */
const horizonCache = { key: '', rows: new Map<string, Float32Array>() };
function groundKey(g: Ground): string {
  const { hf, place } = g;
  let h = 0;
  for (let i = 0; i < hf.z.length; i += 97) h = (h * 31 + (Number.isNaN(hf.z[i]) ? 7 : Math.round(hf.z[i] * 1000))) | 0;
  return `${hf.nx}x${hf.ny}@${hf.minX},${hf.minY},${hf.cell}|${place.offset.x},${place.offset.y},${place.rotationDeg},${place.scale},${place.elevationM}|${h}`;
}
function horizonRow(g: Ground, x: number, y: number, z: number, bins: number, masks: CanopyMask[], maskSig: string): Float32Array {
  const k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(2)}|${maskSig}`;
  let row = horizonCache.rows.get(k);
  if (!row) {
    row = new Float32Array(bins);
    for (let b = 0; b < bins; b++) { const a = (2 * Math.PI * b) / bins; row[b] = horizonTan(g, x, y, z, Math.cos(a), Math.sin(a), undefined, masks); }
    horizonCache.rows.set(k, row);
  }
  return row;
}

export function computeSun(project: Project, species: SpeciesMap, onProgress?: (fraction: number) => void, ground: Ground | null = null): SunResult | null {
  const area = zoneArea(project);
  if (!area) return null;
  const s = project.settings;
  const bb = bbox(area.flat());
  const cell = s.sun.gridResolutionM;
  const nx = Math.max(1, Math.ceil((bb.maxX - bb.minX) / cell)), ny = Math.max(1, Math.ceil((bb.maxY - bb.minY) / cell));
  const n = nx * ny;
  const inside = new Uint8Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (pointInRings({ x: bb.minX + (i + 0.5) * cell, y: bb.minY + (j + 0.5) * cell }, area)) inside[j * nx + i] = 1;
  }

  const prims = buildPrimitives(project, species, ground);
  const days = sampleDays(s.sun);
  const zg = DEFAULTS.heatmapSampleZ;
  // ground under each cell (0 on flat ground or off the surface)
  // (garden areas that don't follow the model use their own straight-edged surface, so a tree canopy in the scan isn't "ground")
  const gz = new Float32Array(n);
  const surface = zoneSurface(project.zones, ground);
  let gzMin = Infinity;
  for (let c = 0; c < n; c++) {
    if (!inside[c]) continue;
    const cx = bb.minX + ((c % nx) + 0.5) * cell, cy = bb.minY + (Math.floor(c / nx) + 0.5) * cell;
    const own = surface(cx, cy);
    gz[c] = Number.isNaN(own) ? groundAt(ground, { x: cx, y: cy }) : own;
    if (gz[c] < gzMin) gzMin = gz[c];
  }
  if (!Number.isFinite(gzMin)) gzMin = 0;

  // Cells under a canopy sample the canopy surface directly above them (ignoring that tree's own shade), so a
  // canopy shaded on one side by a building or another tree shows the difference, with light filtering through
  // other canopies at their density. Elsewhere cells sample the ground. Where canopies overlap, the tree whose
  // center is relatively nearest owns the cell.
  const plantIndex = new Map(project.plants.map((p, i) => [p.id, i]));
  const owner = new Int32Array(n).fill(-1);
  const ownerD = new Float32Array(n).fill(Infinity);
  const oz = new Float32Array(n);
  for (let c = 0; c < n; c++) oz[c] = gz[c] + zg;
  project.plants.forEach((p, pi) => {
    const sp = species[p.speciesId];
    if (!sp) return;
    const e = canopyEllipsoid(p, sp, plantBase(p, ground));
    const i0 = Math.max(0, Math.floor((e.cx - e.a - bb.minX) / cell)), i1 = Math.min(nx - 1, Math.floor((e.cx + e.a - bb.minX) / cell));
    const j0 = Math.max(0, Math.floor((e.cy - e.a - bb.minY) / cell)), j1 = Math.min(ny - 1, Math.floor((e.cy + e.a - bb.minY) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * nx + i;
      if (!inside[c]) continue;
      const d = Math.hypot(bb.minX + (i + 0.5) * cell - e.cx, bb.minY + (j + 0.5) * cell - e.cy) / e.a;
      if (d <= 1 && d < ownerD[c]) { ownerD[c] = d; owner[c] = pi; oz[c] = e.cz + e.b * Math.sqrt(Math.max(0, 1 - d * d)) + 0.02; }
    }
  });
  // every cell under a canopy also gets its ground value (the default heatmap, and beds' sun hours)
  const groundIdx: number[] = [];
  for (let c = 0; c < n; c++) if (owner[c] >= 0 && inside[c]) groundIdx.push(c);
  const groundSlot = new Map(groundIdx.map((c, k) => [c, k]));
  const primOwner = prims.map(p => (p.owner === 'plant' ? plantIndex.get(p.id) ?? -1 : -1));

  const acc = new Float32Array(n), T = new Float32Array(n);
  const accG = new Float32Array(groundIdx.length), TG = new Float32Array(groundIdx.length);
  const plantPts = project.plants.map(p => ({ id: p.id, pts: canopySamplePoints(p, species[p.speciesId], plantBase(p, ground)) }));

  // The scan usually contains the real trees too. A tree modelled as a plant is shaded as a canopy (with its density and
  // leaf-off months), so the scan's own copy of it must not also act as solid terrain: a heightfield is a top surface, so
  // a cell under a scanned canopy would otherwise see "ground" overhead and get no direct sun at all.
  const masks: CanopyMask[] = [];
  for (const p of project.plants) {
    const sp = species[p.speciesId];
    if (!sp) continue;
    const e = canopyEllipsoid(p, sp, plantBase(p, ground));
    masks.push({ cx: e.cx, cy: e.cy, a: e.a * 1.2, z0: e.cz - e.b - 0.3, z1: e.cz + e.b + 1 });
  }
  const maskSig = masks.map(m => `${m.cx.toFixed(2)},${m.cy.toFixed(2)},${m.a.toFixed(2)},${m.z0.toFixed(2)},${m.z1.toFixed(2)}`).join(';');

  // terrain shadows: per-cell horizon tables (cells at their sample height, bed cells at ground level)
  const bins = DEFAULTS.horizonBins;
  let hz: Float32Array | null = null, hzG: Float32Array | null = null;
  if (ground && ground.hf) {
    const key = groundKey(ground);
    if (horizonCache.key !== key) horizonCache.rows = new Map();
    horizonCache.key = key;
    hz = new Float32Array(n * bins); hzG = new Float32Array(groundIdx.length * bins);
    let done = 0;
    for (let c = 0; c < n; c++) {
      if (!inside[c]) continue;
      const x = bb.minX + ((c % nx) + 0.5) * cell, y = bb.minY + (Math.floor(c / nx) + 0.5) * cell;
      hz.set(horizonRow(ground, x, y, oz[c], bins, masks, maskSig), c * bins);
      if (++done % 2000 === 0) onProgress?.(0);
    }
    groundIdx.forEach((c, g) => {
      const x = bb.minX + ((c % nx) + 0.5) * cell, y = bb.minY + (Math.floor(c / nx) + 0.5) * cell;
      hzG!.set(horizonRow(ground, x, y, gz[c] + zg, bins, masks, maskSig), g * bins);
    });
    void groundRaw;
  }
  const plantAcc = new Float64Array(project.plants.length);
  // sun on the whole canopy surface: CANOPY_DIRS points per tree; a point counts while the sun is on its side of the canopy
  const U = canopyUnitDirs();
  const surfs = project.plants.map(p => {
    const sp = species[p.speciesId];
    if (!sp) return null;
    const e = canopyEllipsoid(p, sp, plantBase(p, ground));
    const pos = new Float32Array(CANOPY_DIRS * 3), nrm = new Float32Array(CANOPY_DIRS * 3);
    const rows: (Float32Array | null)[] = [];
    for (let k = 0; k < CANOPY_DIRS; k++) {
      const ux = U[k * 3], uy = U[k * 3 + 1], uz = U[k * 3 + 2];
      const nx0 = ux / e.a, ny0 = uy / e.a, nz0 = uz / e.b, nl = Math.hypot(nx0, ny0, nz0) || 1;
      nrm[k * 3] = nx0 / nl; nrm[k * 3 + 1] = ny0 / nl; nrm[k * 3 + 2] = nz0 / nl;
      pos[k * 3] = e.cx + e.a * ux + nrm[k * 3] * 0.05; pos[k * 3 + 1] = e.cy + e.a * uy + nrm[k * 3 + 1] * 0.05; pos[k * 3 + 2] = e.cz + e.b * uz + nrm[k * 3 + 2] * 0.05;
      rows.push(ground && ground.hf ? horizonRow(ground, pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], DEFAULTS.horizonBins, masks, maskSig) : null);
    }
    return { id: p.id, pos, nrm, rows, acc: new Float64Array(CANOPY_DIRS) };
  });
  let dt = DEFAULTS.sunMinuteStep / 60;

  days.forEach((day, di) => {
    const smp = buildSamples([day], s.location.lat, s.location.lon, s.northAngleDeg);
    dt = smp.dtHours;
    for (let k = 0; k < smp.count; k++) {
      const dx = smp.dirs[k * 3], dy = smp.dirs[k * 3 + 1], dz = smp.dirs[k * 3 + 2];
      const month = smp.months[k];
      T.fill(1); TG.fill(1);
      if (hz && hzG) {
        const tanAlt = dz / Math.max(1e-9, Math.hypot(dx, dy));
        for (let c = 0; c < n; c++) if (inside[c] && horizonLookup(hz, c, bins, dx, dy) > tanAlt) T[c] = 0;
        for (let g = 0; g < groundIdx.length; g++) if (horizonLookup(hzG, g, bins, dx, dy) > tanAlt) TG[g] = 0;
      }
      prims.forEach((p, pi) => {
        const trans = 1 - primDensity(p, month);
        if (trans >= 1) return;
        // cells whose ray toward the sun can reach this primitive: from its footprint (raised samples) out to
        // its shadow on the ground
        const s1 = Math.max(0, p.z1 - gzMin) / dz;
        const x0 = Math.min(p.minX, p.minX - dx * s1), x1 = Math.max(p.maxX, p.maxX - dx * s1);
        const y0 = Math.min(p.minY, p.minY - dy * s1), y1 = Math.max(p.maxY, p.maxY - dy * s1);
        const i0 = Math.max(0, Math.floor((x0 - bb.minX) / cell)), i1 = Math.min(nx - 1, Math.floor((x1 - bb.minX) / cell));
        const j0 = Math.max(0, Math.floor((y0 - bb.minY) / cell)), j1 = Math.min(ny - 1, Math.floor((y1 - bb.minY) / cell));
        const self = primOwner[pi];
        for (let j = j0; j <= j1; j++) {
          const oy = bb.minY + (j + 0.5) * cell;
          for (let i = i0; i <= i1; i++) {
            const c = j * nx + i;
            if (!inside[c]) continue;
            const ox = bb.minX + (i + 0.5) * cell;
            if (T[c] > 0 && (self < 0 || owner[c] !== self) && rayHits(p, ox, oy, oz[c], dx, dy, dz)) T[c] *= trans;
            const g = owner[c] >= 0 ? groundSlot.get(c) : undefined;
            if (g !== undefined && TG[g] > 0 && rayHits(p, ox, oy, gz[c] + zg, dx, dy, dz)) TG[g] *= trans;
          }
        }
      });
      for (let c = 0; c < n; c++) acc[c] += T[c];
      for (let g = 0; g < groundIdx.length; g++) accG[g] += TG[g];
      for (const sf of surfs) {
        if (!sf) continue;
        const tanAlt = dz / Math.max(1e-9, Math.hypot(dx, dy));
        for (let k = 0; k < CANOPY_DIRS; k++) {
          if (sf.nrm[k * 3] * dx + sf.nrm[k * 3 + 1] * dy + sf.nrm[k * 3 + 2] * dz <= 0.02) continue; // facing away from the sun
          const row = sf.rows[k];
          if (row && horizonLookup(row, 0, bins, dx, dy) > tanAlt) continue;
          sf.acc[k] += transmittance(prims, sf.pos[k * 3], sf.pos[k * 3 + 1], sf.pos[k * 3 + 2], dx, dy, dz, month, q => q.id === sf.id);
        }
      }
      plantPts.forEach((pp, pi) => {
        for (const [x, y, z] of pp.pts) {
          if (ground && terrainBlocks(ground, x, y, z, dx, dy, dz, masks)) continue;
          plantAcc[pi] += transmittance(prims, x, y, z, dx, dy, dz, month, q => q.id === pp.id);
        }
      });
    }
    onProgress?.((di + 1) / days.length);
  });

  const toHours = (v: number) => (v * dt) / days.length;
  const grid = new Float32Array(n), groundGrid = new Float32Array(n);
  let maxHours = 0;
  for (let c = 0; c < n; c++) {
    if (!inside[c]) { grid[c] = NaN; groundGrid[c] = NaN; continue; }
    grid[c] = toHours(acc[c]);
    const g = groundSlot.get(c);
    groundGrid[c] = g !== undefined ? toHours(accG[g]) : grid[c];
    if (grid[c] > maxHours) maxHours = grid[c];
  }
  const canopyHours: Record<Id, Float32Array> = {};
  for (const sf of surfs) if (sf) canopyHours[sf.id] = Float32Array.from(sf.acc, v => toHours(v));
  const canopyMask = Uint8Array.from(owner, o => (o >= 0 ? 1 : 0));
  const plantHours: Record<Id, number> = {};
  plantPts.forEach((pp, pi) => { plantHours[pp.id] = toHours(plantAcc[pi]) / pp.pts.length; });

  // bed sun hours use ground-level values (also under canopies)
  const groundHours = (c: number) => { const g = groundSlot.get(c); return g !== undefined ? toHours(accG[g]) : grid[c]; };
  const areaHours: Record<Id, number> = {};
  for (const a of project.areas) {
    if (!PLANTED_AREAS.includes(a.areaType)) continue;
    const poly = flattenPath(a.path);
    if (poly.length < 3) continue;
    const ab = bbox(poly);
    let sum = 0, cnt = 0;
    const i0 = Math.max(0, Math.floor((ab.minX - bb.minX) / cell)), i1 = Math.min(nx - 1, Math.floor((ab.maxX - bb.minX) / cell));
    const j0 = Math.max(0, Math.floor((ab.minY - bb.minY) / cell)), j1 = Math.min(ny - 1, Math.floor((ab.maxY - bb.minY) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * nx + i;
      if (!inside[c]) continue;
      if (pointInPolygon({ x: bb.minX + (i + 0.5) * cell, y: bb.minY + (j + 0.5) * cell }, poly)) { sum += groundHours(c); cnt++; }
    }
    if (cnt) areaHours[a.id] = sum / cnt;
  }
  return { nx, ny, minX: bb.minX, minY: bb.minY, cell, grid, groundGrid, maxHours, plantHours, areaHours, dayCount: days.length, groundZ: gz, canopyMask, canopyHours };
}

/** Sample points spread over a polygon footprint at height z (used for winter shading of structures). */
export function footprintPoints(poly: Vec2[], z: number, maxPoints = 16): [number, number, number][] {
  const bb = bbox(poly);
  const out: [number, number, number][] = [];
  const step = Math.max(0.5, Math.sqrt(((bb.maxX - bb.minX) * (bb.maxY - bb.minY)) / maxPoints));
  for (let y = bb.minY + step / 2; y < bb.maxY; y += step) for (let x = bb.minX + step / 2; x < bb.maxX; x += step) {
    if (pointInPolygon({ x, y }, poly)) out.push([x, y, z]);
  }
  return out;
}
