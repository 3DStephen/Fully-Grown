// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Looking at one plant's splat cloud as a tree: which way is up, where the trunk meets the ground, how tall and how
// wide it is, and which blobs are junk. Generated splats come in arbitrary units and axes; these measurements are what
// let the plan's own numbers (canopy width, height) set the size, so the model never decides how big a tree is.
import { RENDER_DEFAULTS } from '../config';
import { filterCloud, type SplatCloud } from './ply';

export type UpAxis = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';
export const UP_AXES: UpAxis[] = ['+x', '-x', '+y', '-y', '+z', '-z'];

/** Rotation (row-major 3x3) that turns a cloud whose "up" is `up` so that up becomes +z. Right-handed, no mirroring. */
export function upRotation(up: UpAxis): number[] {
  switch (up) {
    case '+z': return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    case '-z': return [1, 0, 0, 0, -1, 0, 0, 0, -1];
    case '+y': return [1, 0, 0, 0, 0, -1, 0, 1, 0];
    case '-y': return [1, 0, 0, 0, 0, 1, 0, -1, 0];
    case '+x': return [0, 0, -1, 0, 1, 0, 1, 0, 0];
    case '-x': return [0, 0, 1, 0, 1, 0, -1, 0, 0];
  }
}

const quantile = (sorted: Float32Array | number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
const sortedCopy = (a: Float32Array) => Float32Array.from(a).sort();
const median = (a: Float32Array) => quantile(sortedCopy(a), 0.5);

/** Splat centers turned upright: x, y horizontal, z up. */
function upright(c: SplatCloud, up: UpAxis): { x: Float32Array; y: Float32Array; z: Float32Array } {
  const R = upRotation(up), n = c.count, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const px = c.pos[i * 3], py = c.pos[i * 3 + 1], pz = c.pos[i * 3 + 2];
    x[i] = R[0] * px + R[1] * py + R[2] * pz; y[i] = R[3] * px + R[4] * py + R[5] * pz; z[i] = R[6] * px + R[7] * py + R[8] * pz;
  }
  return { x, y, z };
}

export interface CloudMeasure {
  up: UpAxis; count: number;
  /** All in the cloud's own units, in the upright frame (z up). */
  groundZ: number; height: number;
  /** Where the trunk stands. */
  trunkX: number; trunkY: number;
  canopyDiameter: number;
  /** Height above the ground where the crown starts to spread. */
  trunkHeight: number;
}

/** Measure a cloud as a tree standing along `up`. Uses percentiles throughout, so a few stray blobs do not matter. */
export function measureCloud(c: SplatCloud, up: UpAxis): CloudMeasure {
  const { x, y, z } = upright(c, up), n = c.count, m = RENDER_DEFAULTS.splat.measure;
  const zs = sortedCopy(z), groundZ = quantile(zs, m.groundQuantile), topZ = quantile(zs, 1 - m.groundQuantile), height = Math.max(1e-6, topZ - groundZ);
  const pick = (test: (h: number) => boolean) => { const idx: number[] = []; for (let i = 0; i < n; i++) if (test((z[i] - groundZ) / height)) idx.push(i); return idx; };
  const foot = pick(h => h >= 0 && h <= m.footSlice);
  const base = foot.length >= 8 ? foot : pick(() => true);
  const trunkX = median(Float32Array.from(base, i => x[i])), trunkY = median(Float32Array.from(base, i => y[i]));
  const radius = (idx: number[], q: number) => idx.length ? quantile(Float32Array.from(idx, i => Math.hypot(x[i] - trunkX, y[i] - trunkY)).sort(), q) : 0;
  const crown = pick(h => h > m.crownFrom);
  const canopyR = radius(crown.length ? crown : base, m.canopyQuantile);
  let trunkHeight = 0;
  for (let k = 0; k < m.slices; k++) {
    const lo = k / m.slices, hi = (k + 1) / m.slices, slice = pick(h => h >= lo && h < hi);
    if (slice.length >= 8 && radius(slice, 0.9) > m.crownStartsAt * canopyR) { trunkHeight = lo * height; break; }
  }
  return { up, count: n, groundZ, height, trunkX, trunkY, canopyDiameter: 2 * canopyR, trunkHeight };
}

/** Which way is up? A tree is narrow where it meets the ground: the direction whose bottom slice is tightest, relative
 *  to the whole, wins. `confident` is false when the runner-up is nearly as good (a ball-shaped shrub): pass the axis by
 *  hand then. */
export function detectUp(c: SplatCloud): { up: UpAxis; confident: boolean; scores: Record<UpAxis, number> } {
  const scores = {} as Record<UpAxis, number>;
  for (const up of UP_AXES) {
    const { x, y, z } = upright(c, up), zs = sortedCopy(z), lo = quantile(zs, 0.02), hi = quantile(zs, 0.98), cut = lo + (hi - lo) * 0.15;
    const cx = median(x), cy = median(y);
    let foot = 0, footN = 0, all = 0;
    for (let i = 0; i < c.count; i++) { const d = Math.hypot(x[i] - cx, y[i] - cy); all += d; if (z[i] <= cut) { foot += d; footN++; } }
    scores[up] = footN ? (foot / footN) / Math.max(1e-9, all / c.count) : 9;
  }
  const order = [...UP_AXES].sort((a, b) => scores[a] - scores[b]);
  return { up: order[0], confident: scores[order[0]] < 0.75 * scores[order[1]], scores };
}

export interface CleanReport { kept: number; faint: number; huge: number; stray: number }
/** Drop junk blobs: nearly invisible ones, ones far larger than the plant (a background smear), and strays floating
 *  away from it. Automatic and conservative: nothing inside the plant is touched. */
export function cleanCloud(c: SplatCloud): { cloud: SplatCloud; report: CleanReport } {
  const k = RENDER_DEFAULTS.splat.clean, n = c.count;
  const cx = median(Float32Array.from({ length: n }, (_, i) => c.pos[i * 3])), cy = median(Float32Array.from({ length: n }, (_, i) => c.pos[i * 3 + 1])), cz = median(Float32Array.from({ length: n }, (_, i) => c.pos[i * 3 + 2]));
  const dist = Float32Array.from({ length: n }, (_, i) => Math.hypot(c.pos[i * 3] - cx, c.pos[i * 3 + 1] - cy, c.pos[i * 3 + 2] - cz));
  const reach = quantile(sortedCopy(dist), k.reachQuantile);
  const report: CleanReport = { kept: 0, faint: 0, huge: 0, stray: 0 };
  const cloud = filterCloud(c, i => {
    if (c.opacity[i] < k.minOpacity) { report.faint++; return false; }
    if (Math.max(c.scale[i * 3], c.scale[i * 3 + 1], c.scale[i * 3 + 2]) > k.maxScaleOfReach * reach) { report.huge++; return false; }
    if (dist[i] > k.strayBeyondReach * reach) { report.stray++; return false; }
    report.kept++; return true;
  });
  return { cloud, report };
}
