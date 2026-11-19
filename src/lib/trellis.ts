// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import type { Trellis, Vec2 } from '../types';
import { flattenPath, isStraightLine, pointAtLength, polylineLength } from './geometry';

export interface Vine { index: number; pos: Vec2; label: string }

/**
 * Vine positions along a polyline: count = floor(length / spacing) (min 1), then spread evenly over the whole
 * length, so when the length isn't an exact multiple each vine gets a little more than the set spacing (SPEC §8.5,
 * adjusted by the owner). +1% tolerance: species.json stores 6 ft as 1.83 m, and a 42 ft trellis should hold 7 vines.
 */
export function vinesOnLine(pts: Vec2[], spacingM: number): Vec2[] {
  if (pts.length < 2) return [];
  const length = polylineLength(pts);
  const count = vineCount(length, spacingM);
  const actual = length / count;
  return Array.from({ length: count }, (_, i) => pointAtLength(pts, actual * (i + 0.5)).p);
}
export const vineCount = (lengthM: number, spacingM: number) => Math.max(1, Math.floor(lengthM / Math.max(0.1, spacingM) + 0.01));
/** Spacing the vines actually get on this trellis (≥ the set spacing). */
export const actualVineSpacing = (t: Trellis) => { const L = trellisLength(t); return L / vineCount(L, t.vineSpacingM); };

export function vinePositions(t: Trellis): Vine[] {
  return vinesOnLine(flattenPath(t.path), t.vineSpacingM).map((pos, index) => ({
    index, pos, label: t.vineOverrides[index]?.label ?? `Grape #${index + 1}`,
  }));
}

export const trellisLength = (t: Trellis) => polylineLength(flattenPath(t.path));
export const isStraightTrellis = (t: Trellis) => isStraightLine(flattenPath(t.path));
/** Rotation pivot: the midpoint along the trellis. */
export function trellisPivot(t: Trellis): Vec2 {
  const pts = flattenPath(t.path);
  return pointAtLength(pts, polylineLength(pts) / 2).p;
}

/** Post positions: both ends plus evenly spaced posts no more than maxGap apart. */
export function postPositions(t: Trellis, maxGapM: number): Vec2[] {
  const pts = flattenPath(t.path);
  if (pts.length < 2) return pts.slice();
  const length = polylineLength(pts);
  const n = Math.max(1, Math.ceil(length / maxGapM));
  return Array.from({ length: n + 1 }, (_, i) => pointAtLength(pts, (length * i) / n).p);
}
