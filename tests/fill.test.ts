// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { gapFillAreas, gapRings, withGapFill } from '../src/lib/fill';
import { dist, flattenPath, pointInPolygon, polygonArea, distToPolyline, shapeDimensions } from '../src/lib/geometry';
import { offsetPolygon } from '../src/lib/offset';
import { ft } from '../src/lib/units';
import { addPlant, addStructure, lot } from './helpers';

const opts = { minWidthM: ft(3), clearanceM: ft(1) };

describe('gap fill', () => {
  it('fills around a tree with curved beds: no holes, inside the zone, clear of the canopy, nothing narrower than the minimum', () => {
    const p = lot(20, 14);
    const tree = addPlant(p, 'cara_cara_orange', { x: 10, y: 7 }, { targetCanopyDiameterM: 4 });
    const house = addStructure(p, 0, 11, 6, 14);
    const rings = gapRings(p, p.zones[0].id, opts);
    expect(rings.length).toBeGreaterThanOrEqual(2);              // the ring around the tree was split
    const zone = flattenPath(p.zones[0].path);
    for (const r of rings) {
      expect(polygonArea(r)).toBeGreaterThan(0);                 // outer rings only, no holes
      for (const q of r) {
        expect(pointInPolygon(q, zone) || distToPolyline(q, zone, true) < 0.03).toBe(true);
        expect(dist(q, tree.pos)).toBeGreaterThan(2 + ft(1) - 0.05);   // canopy + clearance
        expect(distToPolyline(q, flattenPath(house.path), true)).toBeGreaterThan(ft(1) - 0.05); // clear of the structure
      }
      // no spindly parts: shrinking by just under half the minimum width leaves something
      expect(offsetPolygon(r, -(ft(3) / 2 - 0.03)).length).toBeGreaterThan(0);
      // curved: round corners produce more than a rectangle's 4 points
      expect(r.length).toBeGreaterThan(4);
    }
    const covered = rings.reduce((s, r) => s + polygonArea(r), 0);
    expect(covered).toBeGreaterThan(0.5 * 20 * 14 - Math.PI * 4 - 18);  // most of the free space is used
  });
  it('skips gaps narrower than the minimum width', () => {
    const p = lot(20, 0.6 + ft(2.5));
    addStructure(p, 0, 0, 20, 0.3); addStructure(p, 0, p.zones[0].path.anchors[2].p.y - 0.3, 20, p.zones[0].path.anchors[2].p.y);
    // corridor between the two structures is 2.5 ft wide
    expect(gapRings(p, p.zones[0].id, { minWidthM: ft(3), clearanceM: 0 })).toHaveLength(0);
    expect(gapRings(p, p.zones[0].id, { minWidthM: ft(2), clearanceM: 0 }).length).toBeGreaterThan(0);
  });
  it('makes generic planting beds; toggling off removes only generated areas', () => {
    const p = lot(10, 10);
    const grid = new Float32Array(100).map((_, i) => (i % 10 < 5 ? 9 : 2));
    const sun = { nx: 10, ny: 10, minX: 0, minY: 0, cell: 1, grid, groundGrid: grid, maxHours: 9, plantHours: {}, areaHours: {}, dayCount: 1 };
    addStructure(p, 4.6, 0, 5.4, 10, 0.1);
    const areas = gapFillAreas(p, p.zones[0].id, opts, sun);
    expect(areas.length).toBe(2);
    for (const a of areas) expect(a).toMatchObject({ areaType: 'bed', label: 'Planting bed', generatedBy: p.zones[0].id });
    const z = p.zones[0];
    z.optimizer.fillGaps = true;
    p.areas.push({ ...areas[0], id: 'mine', generatedBy: undefined, label: 'My bed', path: { closed: true, anchors: [{ x: 0.2, y: 0.2 }, { x: 1.5, y: 0.2 }, { x: 1.5, y: 1.5 }].map(q => ({ p: q, smooth: false })) } });
    const on = withGapFill(p, z.id, sun);
    expect(on.areas.filter(a => a.generatedBy === z.id).length).toBeGreaterThan(0);
    z.optimizer.fillGaps = false;
    const off = withGapFill(on, z.id, sun);
    expect(off.areas.map(a => a.id)).toEqual(['mine']);
  });

  it('caps bed size: big gaps are split into patches of about equal area, none longer than the maximum', () => {
    const p = lot(ft(40), ft(13));                                     // open 40 × 13 ft zone
    const rings = gapRings(p, p.zones[0].id, { minWidthM: ft(3), maxSizeM: ft(6), clearanceM: ft(1) });
    expect(rings.length).toBeGreaterThanOrEqual(10);
    const areas = rings.map(r => polygonArea(r));
    for (const r of rings) {
      const d = shapeDimensions(r);
      expect(d.length).toBeLessThanOrEqual(ft(6) + 0.02);
      expect(d.width).toBeGreaterThanOrEqual(ft(3) - 0.05);
    }
    // fairly equal: the smallest patch is at least half the size of the largest
    expect(Math.min(...areas) / Math.max(...areas)).toBeGreaterThan(0.5);
    // the cuts leave a gap between neighbours
    for (let i = 0; i < rings.length; i++) for (let j = i + 1; j < rings.length; j++) {
      const near = Math.min(...rings[i].map(q => distToPolyline(q, rings[j], true)));
      expect(near).toBeGreaterThan(ft(1) - 0.05);
    }
  });
});

describe('gap fill min vs max', () => {
  it('when the maximum is barely above the minimum, it never creates slivers', async () => {
    const { gapRings } = await import('../src/lib/fill');
    const { shapeDimensions } = await import('../src/lib/geometry');
    const p = lot(ft(70), ft(12));
    const rings = gapRings(p, p.zones[0].id, { minWidthM: ft(10), maxSizeM: ft(10), clearanceM: ft(1) });
    expect(rings.length).toBeGreaterThan(0);
    for (const r of rings) expect(shapeDimensions(r).width).toBeGreaterThanOrEqual(ft(10) - 0.05);
  });
});
