// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Repair by region: the owner marks what looks wrong (a box, a freehand loop, or "this tree") and says what is wrong;
// only that part goes back to the render service, with some surroundings for context, and the answer is pasted in with a
// soft edge. Cheap (a small image), and the rest of the picture cannot change. Each repair is logged with its note,
// which is also the record of what the prompts get wrong.
import { RENDER_DEFAULTS } from './config';
import { objectMask, type PictureLayers } from './layers';
import type { Raster, ScreenBox } from './types';

export type RepairRegion =
  | { kind: 'box'; box: ScreenBox }
  | { kind: 'lasso'; points: { u: number; v: number }[] }
  | { kind: 'object'; idIndex: number };

const gray = (w: number, h: number): Raster => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 3; i < data.length; i += 4) data[i] = 255; return { width: w, height: h, data }; };
const setPx = (r: Raster, u: number, v: number, g: number) => { const i = (v * r.width + u) * 4; r.data[i] = r.data[i + 1] = r.data[i + 2] = g; };

/** Gray mask of the marked region (white = repaint). */
export function regionMask(region: RepairRegion, width: number, height: number, instanceId?: Raster, levels?: number): Raster {
  if (region.kind === 'object') { if (!instanceId) throw new Error('marking an object needs the ID pass'); return objectMask(instanceId, region.idIndex, levels); }
  const out = gray(width, height);
  if (region.kind === 'box') {
    const b = region.box;
    for (let v = Math.max(0, Math.floor(b.v0)); v < Math.min(height, Math.ceil(b.v1)); v++) for (let u = Math.max(0, Math.floor(b.u0)); u < Math.min(width, Math.ceil(b.u1)); u++) setPx(out, u, v, 255);
    return out;
  }
  const pts = region.points;
  for (let v = 0; v < height; v++) {                       // scanline fill, even-odd
    const y = v + 0.5, xs: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.v > y) !== (b.v > y)) xs.push(a.u + ((y - a.v) / (b.v - a.v)) * (b.u - a.u));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let u = Math.max(0, Math.ceil(xs[k] - 0.5)); u < Math.min(width, xs[k + 1] - 0.5); u++) setPx(out, u, v, 255);
  }
  return out;
}

/** The rectangle sent to the service: the marked pixels plus a margin of context, at least a minimum size, sides a
 *  multiple of what services accept, inside the picture. null = nothing marked. */
export function repairBox(mask: Raster): ScreenBox | null {
  const k = RENDER_DEFAULTS.picture.repair, W = mask.width, H = mask.height;
  let u0 = W, v0 = H, u1 = -1, v1 = -1;
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) if (mask.data[(v * W + u) * 4] > 127) { if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
  if (u1 < 0) return null;
  const fit = (lo: number, hi: number, max: number): [number, number] => {
    const size = hi - lo + 1, want = Math.min(max, Math.max(k.minSidePx, Math.ceil((size * (1 + 2 * k.marginFrac)) / k.multipleOf) * k.multipleOf));
    const side = want > max ? max : Math.min(max, want), start = Math.min(max - side, Math.max(0, Math.round((lo + hi + 1) / 2 - side / 2)));
    return [start, start + side];
  };
  const [a, b] = fit(u0, u1, W), [c, d] = fit(v0, v1, H);
  return { u0: a, v0: c, u1: b, v1: d };
}

export function crop(r: Raster, b: ScreenBox): Raster {
  const w = b.u1 - b.u0, h = b.v1 - b.v0, data = new Uint8ClampedArray(w * h * 4);
  for (let v = 0; v < h; v++) data.set(r.data.subarray(((b.v0 + v) * r.width + b.u0) * 4, ((b.v0 + v) * r.width + b.u1) * 4), v * w * 4);
  return { width: w, height: h, data };
}

/** Soften a mask's edge by `px` (two box blurs: close to a Gaussian). */
export function feather(mask: Raster, px: number): Raster {
  if (px < 1) return mask;
  const W = mask.width, H = mask.height, r = Math.max(1, Math.round(px / 2));
  let cur = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) cur[i] = mask.data[i * 4];
  const pass = (src: Float32Array, horizontal: boolean) => {
    const dst = new Float32Array(W * H), n = horizontal ? W : H, m = horizontal ? H : W;
    for (let line = 0; line < m; line++) {
      const at = (k: number) => src[horizontal ? line * W + Math.min(n - 1, Math.max(0, k)) : Math.min(n - 1, Math.max(0, k)) * W + line];
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += at(k);
      for (let k = 0; k < n; k++) { dst[horizontal ? line * W + k : k * W + line] = sum / (2 * r + 1); sum += at(k + r + 1) - at(k - r); }
    }
    return dst;
  };
  for (let i = 0; i < 2; i++) cur = pass(pass(cur, true), false);
  const out = gray(W, H);
  for (let i = 0; i < W * H; i++) out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = cur[i];
  return out;
}

export interface RepairRequest {
  box: ScreenBox;
  /** Cropped to `box`: the picture as it is now, the starting image, and the mask (white = repaint). */
  current: Raster; base: Raster; mask: Raster;
  /** The owner's words about what is wrong, passed on to the service. */
  note: string;
}
/** Everything a render service needs to redo one region. null = nothing marked. */
export function buildRepair(l: PictureLayers, region: RepairRegion, note: string, levels?: number): RepairRequest | null {
  const mask = regionMask(region, l.final.width, l.final.height, l.instanceId, levels), box = repairBox(mask);
  return box ? { box, current: crop(l.final, box), base: crop(l.base, box), mask: crop(mask, box), note } : null;
}

/** Paste the service's answer back: inside the mask the patch, outside it the picture as it was, a soft seam between.
 *  Pixels the trust map says to keep stay kept. Returns the new final layer; raw and base are never touched. */
export function applyRepair(l: PictureLayers, req: RepairRequest, patch: Raster): Raster {
  const w = req.box.u1 - req.box.u0, h = req.box.v1 - req.box.v0;
  if (patch.width !== w || patch.height !== h) throw new Error(`repair patch must be ${w} x ${h} px`);
  const soft = feather(req.mask, RENDER_DEFAULTS.picture.repair.featherPx), keep = Math.round(RENDER_DEFAULTS.keepThreshold * 255);
  const out: Raster = { width: l.final.width, height: l.final.height, data: new Uint8ClampedArray(l.final.data) };
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const i = ((req.box.v0 + v) * out.width + req.box.u0 + u) * 4, j = (v * w + u) * 4;
    if (l.trust && l.trust.data[i] >= keep) continue;
    const a = Math.max(soft.data[j], req.mask.data[j] > 127 ? 255 : 0) / 255;
    for (let c = 0; c < 3; c++) out.data[i + c] = out.data[i + c] + (patch.data[j + c] - out.data[i + c]) * a;
  }
  return out;
}
