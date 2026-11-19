// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Trust: for every pixel, how much of the base image must survive. 1 = copy it back untouched, 0 = the render model
// paints it from the manifest, in between = "this is real but damaged: clean it up, do not reinvent it".
//
// This one map is what lets the same pipeline serve all three kinds of site:
//   a matched photo   -> nearly everything is 1; only the plan's new objects are painted in
//   a scan            -> nothing is 1 (scans are never clean), buildings high, blobby vegetation low
//   plain 3D only     -> everything is 0: the model paints it all, the guides hold the layout
import { RENDER_DEFAULTS } from './config';
import { decodeId } from './ids';
import type { BaseSource, Raster, RenderStage } from './types';

/** What a pixel shows, according to the plan (from the ID pass). */
export type PixelClass =
  | 'none'            // nothing from the plan: sky, neighbors, ground nobody drew on
  | 'structure'       // a Building
  | 'surface'         // Lawn & beds, paths: the plan says what this ground is made of
  | 'plant.new'       // a planned tree
  | 'plant.existing'  // Already planted (Plant.ignoreRules)
  | 'vine';           // a Grape row

/** [DEFAULT] Starting values, to be tuned on the golden shots (plan, phase R2). */
export const TRUST_TABLE: Record<BaseSource, Record<PixelClass, number>> = {
  photo:     { none: 1,    structure: 1,   surface: 0,   'plant.new': 0, 'plant.existing': 1,   vine: 0 },
  scan:      { none: 0.6,  structure: 0.7, surface: 0.2, 'plant.new': 0, 'plant.existing': 0.5, vine: 0 },
  ortho:     { none: 0.8,  structure: 0.6, surface: 0.2, 'plant.new': 0, 'plant.existing': 0.6, vine: 0 },
  primitive: { none: 0,    structure: 0,   surface: 0,   'plant.new': 0, 'plant.existing': 0,   vine: 0 },
};
const PLAN_ADDS: PixelClass[] = ['surface', 'plant.new', 'vine'];

/** In the 'plate' stage only the site is cleaned, so the places where the plan will add things count as plain site. */
export function trustFor(cls: PixelClass, base: BaseSource, stage: RenderStage = 'plants'): number {
  return TRUST_TABLE[base][stage === 'plate' && PLAN_ADDS.includes(cls) ? 'none' : cls];
}

/** The trust pass (gray, white = keep) from the ID pass. `classOf[idIndex]` says what each object is. */
export function buildTrustRaster(id: Raster, classOf: PixelClass[], base: BaseSource, stage: RenderStage = 'plants', levels: number = RENDER_DEFAULTS.idLevels): Raster {
  const out = new Uint8ClampedArray(id.data.length), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = decodeId(d[i], d[i + 1], d[i + 2], levels);
    const g = Math.round(trustFor(k < 0 ? 'none' : classOf[k] ?? 'none', base, stage) * 255);
    out[i] = out[i + 1] = out[i + 2] = g; out[i + 3] = 255;
  }
  return { width: id.width, height: id.height, data: out };
}

/**
 * Put the kept pixels back: wherever trust says "keep", the result is the base image, bit for bit, whatever the
 * service returned there. This is the guarantee that a render can never repaint the house in a matched photo.
 * (Hard edge for now; feathering the seam and matching color across it is a later step.)
 */
export function composite(base: Raster, generated: Raster, trust: Raster): Raster {
  if (base.width !== generated.width || base.height !== generated.height || base.width !== trust.width || base.height !== trust.height) throw new Error('composite: image sizes differ');
  const out = new Uint8ClampedArray(generated.data), keep = Math.round(RENDER_DEFAULTS.keepThreshold * 255);
  for (let i = 0; i < out.length; i += 4) if (trust.data[i] >= keep) { out[i] = base.data[i]; out[i + 1] = base.data[i + 1]; out[i + 2] = base.data[i + 2]; out[i + 3] = base.data[i + 3]; }
  return { width: base.width, height: base.height, data: out };
}
