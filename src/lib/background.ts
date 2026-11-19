// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Background photo size. The photo is only a tracing reference (plant positions, sizes and species live in project.json),
// so it is kept at a sensible resolution: a 11560 × 4984 px PNG was 102 MB, and every save carried it.
import type { Project } from '../types';

export const BG_MAX_PX = 4096;            // long side
export const BG_QUALITY = 0.85;           // WebP (keeps transparency, unlike JPEG)
export const BG_SMALL_BYTES = 6 * 1024 * 1024;

/**
 * Re-encode a big background photo as a ≤ 4096 px WebP. Returns null when it is already small enough (or this
 * browser can't encode WebP). `factor` is how much bigger each new pixel is: multiply the photo's `transform.scale`
 * (meters per pixel) by it so the photo stays exactly where it was.
 */
export async function shrinkBackground(blob: Blob, maxPx = BG_MAX_PX): Promise<{ blob: Blob; factor: number } | null> {
  const bmp = await createImageBitmap(blob);
  try {
    const long = Math.max(bmp.width, bmp.height);
    if (long <= maxPx && blob.size <= BG_SMALL_BYTES) return null;
    const k = Math.min(1, maxPx / long);
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    const out = await new Promise<Blob | null>(res => c.toBlob(res, 'image/webp', BG_QUALITY));
    if (!out || out.type !== 'image/webp' || out.size >= blob.size) return null;
    return { blob: out, factor: bmp.width / w };
  } finally {
    bmp.close();
  }
}

/** The project with the photo's scale adjusted for a shrink (see shrinkBackground). */
export function withBackgroundScale(p: Project, factor: number): void {
  if (p.background) p.background.transform.scale *= factor;
}
