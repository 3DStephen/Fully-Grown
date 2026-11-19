// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { defaultSiteModel, matchToBackground, modelFootprint, modelScale, modelToPlan, type ModelBounds } from '../src/lib/model';
import type { BackgroundImage } from '../src/types';

// A house scan .fbx (meters, Y-up) and the ortho render of it placed in a project file
const bounds: ModelBounds = { minX: -58, maxX: 58, minY: -26, maxY: 24, minZ: -17, maxZ: 12 };
const bg: BackgroundImage = { blobKey: 'background.png', opacity: 0.45, visible: true, transform: { scale: 0.010014146790515866, rotationDeg: 0, offset: { x: -64.3368, y: 37.5054 } } };

describe('site model placement', () => {
  it('matching the background lays the model footprint exactly over the image', () => {
    const m = defaultSiteModel('x.fbx', 1);
    const r = matchToBackground(m, bounds, bg, 11560, 4984)!;
    expect(r.ratioMismatch).toBeLessThan(0.01);
    expect(r.placement.scale).toBeCloseTo(0.998, 2);
    const placed = { ...m, ...r.placement };
    // model top-left corner lands on the image's top-left pixel; bottom-right on the bottom-right pixel
    const tl = modelToPlan(placed, { x: bounds.minX, y: bounds.maxY });
    expect(tl.x).toBeCloseTo(bg.transform.offset.x, 3); expect(tl.y).toBeCloseTo(bg.transform.offset.y, 3);
    const br = modelToPlan(placed, { x: bounds.maxX, y: bounds.minY });
    expect(br.x).toBeCloseTo(bg.transform.offset.x + 11560 * bg.transform.scale, 2);
    expect(br.y).toBeCloseTo(bg.transform.offset.y - 4984 * bg.transform.scale, 1);
  });

  it('respects the image rotation and the units setting', () => {
    const m = { ...defaultSiteModel('x.fbx', 1), unitsScale: 0.01 }; // a centimeter model
    const rotated = { ...bg, transform: { ...bg.transform, rotationDeg: 30 } };
    const r = matchToBackground(m, bounds, rotated, 11560, 4984)!;
    expect(r.placement.rotationDeg).toBe(30);
    expect(modelScale({ ...m, ...r.placement })).toBeCloseTo(0.998, 2);
    const tl = modelToPlan({ ...m, ...r.placement }, { x: bounds.minX, y: bounds.maxY });
    expect(tl.x).toBeCloseTo(rotated.transform.offset.x, 3); expect(tl.y).toBeCloseTo(rotated.transform.offset.y, 3);
  });

  it('reports a proportion mismatch and refuses degenerate input', () => {
    const m = defaultSiteModel('x.fbx', 1);
    expect(matchToBackground(m, bounds, bg, 1000, 1000)!.ratioMismatch).toBeGreaterThan(0.5);
    expect(matchToBackground(m, { ...bounds, maxX: bounds.minX }, bg, 100, 100)).toBeNull();
  });

  it('footprint corners follow the placement and vanish when hidden', () => {
    const m = { ...defaultSiteModel('x.fbx', 1), offset: { x: 10, y: 20 }, rotationDeg: 90 };
    const f = modelFootprint(m, bounds);
    expect(f).toHaveLength(4);
    expect(f[0].x).toBeCloseTo(10 + 26); expect(f[0].y).toBeCloseTo(20 - 58); // (−58, −26) rotated 90° CCW
    expect(modelFootprint({ ...m, visible: false }, bounds)).toEqual([]);
    expect(modelFootprint(m, undefined)).toEqual([]);
  });
});
