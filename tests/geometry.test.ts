// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import type { PenPath } from '../src/types';
import {
  centroid, closestOnPolyline, distPointSegment, flattenPath, insertAnchor, pointAtLength, pointInPolygon, polygonArea,
  polylineLength, segmentsIntersect, signedDistToPolygon,
} from '../src/lib/geometry';
import { offsetPolygon } from '../src/lib/offset';
import { newTrellis, newProject } from '../src/lib/factory';
import { vinePositions } from '../src/lib/trellis';
import { ft } from '../src/lib/units';
import { rectPath } from './helpers';

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

describe('geometry', () => {
  it('point in polygon and signed distance', () => {
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 11, y: 5 }, square)).toBe(false);
    expect(signedDistToPolygon({ x: 5, y: 5 }, square)).toBeCloseTo(-5);
    expect(signedDistToPolygon({ x: 13, y: 14 }, square)).toBeCloseTo(5);
  });
  it('distances, area, centroid, intersection', () => {
    expect(distPointSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(3);
    expect(distPointSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(5);
    expect(polygonArea(square)).toBeCloseTo(100);
    expect(centroid(square)).toEqual({ x: 5, y: 5 });
    expect(closestOnPolyline({ x: 5, y: -2 }, square, true).index).toBe(0);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 0 })).toBe(false);
  });
  it('flattens straight paths exactly and curves within tolerance', () => {
    expect(flattenPath(rectPath(0, 0, 4, 3))).toHaveLength(4);
    // quarter circle of radius 10 approximated by one cubic
    const k = 0.5522847498 * 10;
    const arc: PenPath = { closed: false, anchors: [
      { p: { x: 10, y: 0 }, out: { x: 10, y: k }, smooth: true },
      { p: { x: 0, y: 10 }, in: { x: k, y: 10 }, smooth: true },
    ] };
    const pts = flattenPath(arc);
    expect(pts.length).toBeGreaterThan(4);
    for (const p of pts) expect(Math.abs(Math.hypot(p.x, p.y) - 10)).toBeLessThan(0.06);
    expect(polylineLength(pts)).toBeCloseTo((Math.PI * 10) / 2, 1);
  });
  it('inserting an anchor keeps the curve shape', () => {
    const k = 5.522847498;
    const arc: PenPath = { closed: false, anchors: [
      { p: { x: 10, y: 0 }, out: { x: 10, y: k }, smooth: true }, { p: { x: 0, y: 10 }, in: { x: k, y: 10 }, smooth: true },
    ] };
    const split = insertAnchor(arc, 0, { x: 7.07, y: 7.07 });
    expect(split.anchors).toHaveLength(3);
    for (const p of flattenPath(split)) expect(Math.abs(Math.hypot(p.x, p.y) - 10)).toBeLessThan(0.06);
  });
  it('point at length', () => {
    const r = pointAtLength([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 14);
    expect(r.p).toEqual({ x: 10, y: 4 });
    expect(r.tangent).toEqual({ x: 0, y: 1 });
  });
  it('offsets a polygon outward (overhang envelope)', () => {
    const rings = offsetPolygon(square, 1);
    expect(rings).toHaveLength(1);
    const area = Math.abs(polygonArea(rings[0]));
    expect(area).toBeGreaterThan(100 + 40); // 4 side strips
    expect(area).toBeLessThan(100 + 40 + Math.PI + 0.1); // + rounded corners
  });
});

describe('trellis vines', () => {
  const mk = (lenFt: number, spacingFt = 6) => ({
    ...newTrellis(newProject(), { closed: false, anchors: [{ p: { x: 0, y: 0 }, smooth: false }, { p: { x: ft(lenFt), y: 0 }, smooth: false }] }),
    vineSpacingM: ft(spacingFt),
  });
  it('42 ft trellis at 6 ft spacing has 7 vines, starting half a spacing in', () => {
    const v = vinePositions(mk(42));
    expect(v).toHaveLength(7);
    expect(v[0].pos.x).toBeCloseTo(ft(3));
    expect(v[6].pos.x).toBeCloseTo(ft(39));
  });
  it('floors the count, always places at least one vine, and spreads them evenly over the whole length', () => {
    const v = vinePositions(mk(41));
    expect(v).toHaveLength(6);
    const gap = ft(41) / 6;                              // 6' 10" instead of 6' — a little more than set
    v.forEach((x, i) => expect(x.pos.x).toBeCloseTo(gap * (i + 0.5)));
    expect(vinePositions(mk(4))).toHaveLength(1);
    expect(vinePositions(mk(4))[0].pos.x).toBeCloseTo(ft(2));
  });
});

describe('outlineStats (zone details)', () => {
  it('gives bounds, perimeter and area of a 10 m x 4 m rectangle', async () => {
    const { outlineStats } = await import('../src/lib/geometry');
    const { formatArea } = await import('../src/lib/units');
    const s = outlineStats(flattenPath(rectPath(0, 0, 10, 4)));
    expect(s.width).toBeCloseTo(10); expect(s.height).toBeCloseTo(4);
    expect(s.perimeter).toBeCloseTo(28); expect(s.area).toBeCloseTo(40);
    expect(formatArea(40)).toBe('431 sq ft');
  });
});
