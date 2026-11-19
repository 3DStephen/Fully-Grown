// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Checks on a finished render. Deterministic ones live here; checks that need to SEE the picture (is there really a
// fig tree in region 7? is anything there that the plan does not have?) go through a VisionJudge, added later.
import { RENDER_DEFAULTS } from './config';
import type { QaFinding, Raster, RenderPacket } from './types';

/** [DEFAULT] Mean change (0-255 per channel) a service may make to pixels it was told to keep before it is flagged. */
export const DRIFT_LIMITS = { warn: 6, fail: 20 };

/**
 * How much the service changed pixels it was told to keep, measured BEFORE they are composited back. The picture the
 * owner sees is safe either way (trust.composite restores them); this number says how well a service follows
 * instructions, and a high value predicts visible seams. One of the scores in the provider comparison (plan, R2).
 */
export function keptPixelDrift(base: Raster, generated: Raster, trust: Raster): QaFinding {
  const keep = Math.round(RENDER_DEFAULTS.keepThreshold * 255);
  let sum = 0, n = 0;
  for (let i = 0; i < base.data.length; i += 4) {
    if (trust.data[i] < keep) continue;
    sum += Math.abs(base.data[i] - generated.data[i]) + Math.abs(base.data[i + 1] - generated.data[i + 1]) + Math.abs(base.data[i + 2] - generated.data[i + 2]);
    n += 3;
  }
  const value = n ? sum / n : 0;
  const severity = value > DRIFT_LIMITS.fail ? 'fail' : value > DRIFT_LIMITS.warn ? 'warn' : 'info';
  return { check: 'kept-pixels', severity, value, message: n ? `The service changed kept areas by ${value.toFixed(1)} of 255 on average (they were restored).` : 'No kept areas in this picture.' };
}

/** A model that looks at the result next to the guides and reports what is wrong, object by object. Not built yet. */
export interface VisionJudge {
  id: string;
  remote: boolean;
  judge(packet: RenderPacket, result: Raster, signal?: AbortSignal): Promise<QaFinding[]>;
}
