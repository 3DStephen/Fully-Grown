// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Depth for photos. A matched photo has no depth of its own, so a planned tree cannot know it belongs BEHIND the real
// fence. A depth estimator (a small model run on this computer; see DepthEstimator) gives relative depth for the
// photo; here it is tied to real meters using the parts of the frame where the plan's own 3D view knows the distance
// (ground, buildings), and then used to decide, per pixel, whether a planned object is in front of or behind what is
// really there.
import type { Raster } from './types';

/** One number per pixel, rows top to bottom. */
export interface DepthMap { width: number; height: number; data: Float32Array }
/** Anything that turns a photo into relative inverse depth (bigger = nearer), the convention of MiDaS / Depth
 *  Anything. Not bundled: wired in when matched photos are (plan, next steps). */
export interface DepthEstimator { id: string; estimate(image: Raster): Promise<DepthMap> }

export interface DepthFit { scale: number; shift: number; rmse: number; used: number }
/**
 * Tie an estimate to meters: find scale and shift so that  scale * estimate + shift  is close to  1 / meters  wherever
 * the rendered depth is known (finite, > 0, and `where` is white if given). Two rounds; the second ignores pixels that
 * fit badly (things in the photo the plan does not have, like a parked car).
 */
export function fitDepth(estimate: DepthMap, renderedM: DepthMap, where?: Raster): DepthFit {
  if (estimate.width !== renderedM.width || estimate.height !== renderedM.height) throw new Error('depth maps differ in size');
  const n = estimate.data.length, ok = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const d = renderedM.data[i]; ok[i] = Number.isFinite(d) && d > 0 && (!where || where.data[i * 4] > 127) ? 1 : 0; }
  let fit: DepthFit = { scale: 1, shift: 0, rmse: Infinity, used: 0 };
  for (let round = 0; round < 2; round++) {
    let sx = 0, sy = 0, sxx = 0, sxy = 0, k = 0;
    for (let i = 0; i < n; i++) {
      if (!ok[i]) continue;
      const x = estimate.data[i], y = 1 / renderedM.data[i];
      if (round && Math.abs(fit.scale * x + fit.shift - y) > 2.5 * fit.rmse) continue;
      sx += x; sy += y; sxx += x * x; sxy += x * y; k++;
    }
    const den = k * sxx - sx * sx;
    if (k < 2 || Math.abs(den) < 1e-12) break;
    const scale = (k * sxy - sx * sy) / den, shift = (sy - scale * sx) / k;
    let se = 0;
    for (let i = 0; i < n; i++) if (ok[i]) { const e = scale * estimate.data[i] + shift - 1 / renderedM.data[i]; if (!round || Math.abs(e) <= 2.5 * fit.rmse) se += e * e; }
    fit = { scale, shift, rmse: Math.sqrt(se / k), used: k };
  }
  return fit;
}

/** The estimate in meters. Pixels the fit puts at or beyond infinity (sky) become Infinity. */
export function depthInMeters(estimate: DepthMap, fit: DepthFit): DepthMap {
  const data = new Float32Array(estimate.data.length);
  for (let i = 0; i < data.length; i++) { const inv = fit.scale * estimate.data[i] + fit.shift; data[i] = inv > 1e-6 ? 1 / inv : Infinity; }
  return { width: estimate.width, height: estimate.height, data };
}

/**
 * Where a planned object shows: white where it is nearer than the real scene (it covers the photo), black where
 * something real stands in front of it (the photo stays). `objectM` is the rendered depth of the planned objects only
 * (Infinity where there is none). `toleranceM` forgives estimator noise so objects standing ON the ground are not
 * swallowed by it.
 */
export function visibilityMask(photoM: DepthMap, objectM: DepthMap, toleranceM = 0.5): Raster {
  const out = new Uint8ClampedArray(photoM.data.length * 4);
  for (let i = 0; i < photoM.data.length; i++) {
    const g = Number.isFinite(objectM.data[i]) && objectM.data[i] <= photoM.data[i] + toleranceM ? 255 : 0;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = g; out[i * 4 + 3] = 255;
  }
  return { width: photoM.width, height: photoM.height, data: out };
}
