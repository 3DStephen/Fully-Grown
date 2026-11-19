// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// A finished picture is kept as layers, not one flat image, so it can be compared and adjusted without paying for a
// new render:
//   base   what the app drew or the photo showed, before any render service
//   raw    exactly what the render service returned
//   final  raw with the trusted pixels put back (trust.composite) and any repairs pasted in
//   trust / instanceId   the masks that say which pixels were kept and which object each pixel belongs to
// Everything here is plain pixel math on Raster, usable from a canvas in the app and from tests.
import type { Id } from '../../types';
import { RENDER_DEFAULTS } from './config';
import { decodeId } from './ids';
import type { LightSetting } from './shots';
import type { Raster, ScreenBox } from './types';

export interface PictureLayers { base: Raster; raw: Raster; final: Raster; trust?: Raster; instanceId?: Raster }
export type LayerName = keyof PictureLayers;
/** What is saved about a picture (the pixels live in the browser's storage under `layerKeys`). */
export interface PictureRecord {
  id: Id; shotId: Id; packetHash: string; createdAt: string;
  light?: LightSetting;
  provider: string; model: string; seed?: number; costUsd?: number;
  layerKeys: Partial<Record<LayerName, string>>;
  repairs: { at: string; box: ScreenBox; note: string; costUsd?: number }[];
}
/** Money spent on a picture so far: the render plus every repair. */
export const pictureCost = (p: PictureRecord) => (p.costUsd ?? 0) + p.repairs.reduce((s, r) => s + (r.costUsd ?? 0), 0);

const same = (a: Raster, b: Raster) => { if (a.width !== b.width || a.height !== b.height) throw new Error('images differ in size'); };
const like = (a: Raster, data = new Uint8ClampedArray(a.data.length)): Raster => ({ width: a.width, height: a.height, data });

/**
 * The compare switch. 'final' and 'raw' are the two sides of "kept pixels put back: on / off"; 'base' is the starting
 * image; 'discarded' paints, over a dimmed final, every pixel where the service's output was thrown away in favor of
 * the base, brighter the more the service had changed it. That is the view for judging what the model does on its own.
 */
export type CompareMode = 'final' | 'raw' | 'base' | 'discarded';
export function viewOf(l: PictureLayers, mode: CompareMode): Raster {
  if (mode !== 'discarded') return l[mode];
  same(l.raw, l.final);
  const out = like(l.final), f = l.final.data, r = l.raw.data;
  for (let i = 0; i < f.length; i += 4) {
    const d = (Math.abs(f[i] - r[i]) + Math.abs(f[i + 1] - r[i + 1]) + Math.abs(f[i + 2] - r[i + 2])) / 3;
    const g = (f[i] + f[i + 1] + f[i + 2]) / 3 * 0.35;
    out.data[i] = g + Math.min(255 - g, d * 3); out.data[i + 1] = g; out.data[i + 2] = d > 0 ? g * 0.5 : g; out.data[i + 3] = 255;
  }
  return out;
}

/** How much of the picture was put back from the base, and how far the service had drifted there. */
export function restoreReport(l: PictureLayers): { restoredShare: number; changedShare: number; meanDelta: number } {
  same(l.raw, l.final);
  let changed = 0, sum = 0, restored = 0;
  const keep = Math.round(RENDER_DEFAULTS.keepThreshold * 255), n = l.raw.width * l.raw.height;
  for (let i = 0; i < l.raw.data.length; i += 4) {
    const d = (Math.abs(l.final.data[i] - l.raw.data[i]) + Math.abs(l.final.data[i + 1] - l.raw.data[i + 1]) + Math.abs(l.final.data[i + 2] - l.raw.data[i + 2])) / 3;
    if (l.trust ? l.trust.data[i] >= keep : d > 0) restored++;
    if (d > 2) { changed++; sum += d; }
  }
  return { restoredShare: restored / n, changedShare: changed / n, meanDelta: changed ? sum / changed : 0 };
}

/** A/B slider: `a` left of the split (0-1 across the picture), `b` right of it. */
export function wipe(a: Raster, b: Raster, split: number): Raster {
  same(a, b);
  const out = like(a, new Uint8ClampedArray(b.data)), cut = Math.round(Math.min(1, Math.max(0, split)) * a.width);
  for (let v = 0; v < a.height; v++) out.data.set(a.data.subarray(v * a.width * 4, (v * a.width + cut) * 4), v * a.width * 4);
  return out;
}
/** Cross-fade: 0 = a, 1 = b. */
export function blend(a: Raster, b: Raster, t: number): Raster {
  same(a, b);
  const out = like(a), k = Math.min(1, Math.max(0, t));
  for (let i = 0; i < out.data.length; i++) out.data[i] = a.data[i] + (b.data[i] - a.data[i]) * k;
  return out;
}

/** Gray mask (white = inside) of one object, or several, from the ID pass. */
export function objectMask(instanceId: Raster, idIndex: number | number[], levels: number = RENDER_DEFAULTS.idLevels): Raster {
  const want = new Set(Array.isArray(idIndex) ? idIndex : [idIndex]), out = like(instanceId), d = instanceId.data;
  for (let i = 0; i < d.length; i += 4) { const g = want.has(decodeId(d[i], d[i + 1], d[i + 2], levels)) ? 255 : 0; out.data[i] = out.data[i + 1] = out.data[i + 2] = g; out.data[i + 3] = 255; }
  return out;
}

export interface Adjustment {
  /** Photographic stops: +1 doubles the light. */
  exposure?: number;
  /** -1 cooler (bluer) ... +1 warmer (more orange). */
  warmth?: number;
  /** 0 gray ... 1 unchanged ... 2 double. */
  saturation?: number;
  /** 0 flat ... 1 unchanged ... 2 double, around mid gray. */
  contrast?: number;
}
/** Tune a picture, or only the part under `mask` (gray, white = full effect; e.g. objectMask of one tree), without
 *  a new render. */
export function adjust(img: Raster, a: Adjustment, mask?: Raster): Raster {
  if (mask) same(img, mask);
  const out = like(img, new Uint8ClampedArray(img.data)), gain = 2 ** (a.exposure ?? 0), w = a.warmth ?? 0, sat = a.saturation ?? 1, con = a.contrast ?? 1;
  for (let i = 0; i < out.data.length; i += 4) {
    const m = mask ? mask.data[i] / 255 : 1;
    if (!m) continue;
    let r = img.data[i] * gain * (1 + 0.12 * w), g = img.data[i + 1] * gain, b = img.data[i + 2] * gain * (1 - 0.12 * w);
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat;
    r = 128 + (r - 128) * con; g = 128 + (g - 128) * con; b = 128 + (b - 128) * con;
    out.data[i] = img.data[i] + (r - img.data[i]) * m; out.data[i + 1] = img.data[i + 1] + (g - img.data[i + 1]) * m; out.data[i + 2] = img.data[i + 2] + (b - img.data[i + 2]) * m;
  }
  return out;
}
