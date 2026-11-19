// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Colors of the instance-ID guide pass: one flat color per object, so any pixel of a render can be traced back to the
// plan object it shows (which tree is this? repaint only that one; did the service keep it where it belongs?).
// Index 0, 1, 2 ... -> a color built from a few evenly spaced steps per channel; black means "no object".
import { RENDER_DEFAULTS } from './config';

/** Steps per channel needed for `count` objects (never fewer than the default, so colors stay far apart). */
export function idLevelsFor(count: number): number {
  let L = RENDER_DEFAULTS.idLevels;
  while (L * L * L - 1 < count) L++;
  return L;
}
export function idColor(index: number, levels: number = RENDER_DEFAULTS.idLevels): [number, number, number] {
  const n = index + 1;
  if (index < 0 || n >= levels * levels * levels) throw new Error(`id index ${index} does not fit ${levels} levels`);
  const ch = (d: number) => Math.round((d * 255) / (levels - 1));
  return [ch(n % levels), ch(Math.floor(n / levels) % levels), ch(Math.floor(n / (levels * levels)) % levels)];
}
/** Color -> index; -1 for black (no object). Rounds to the nearest step, so slightly-off colors still decode. */
export function decodeId(r: number, g: number, b: number, levels: number = RENDER_DEFAULTS.idLevels): number {
  const d = (c: number) => Math.round((c * (levels - 1)) / 255);
  return d(r) + d(g) * levels + d(b) * levels * levels - 1;
}
