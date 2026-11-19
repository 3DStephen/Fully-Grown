// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, it, expect } from 'vitest';
import { CANOPY_DIRS, canopyUnitDirs, nearestCanopyDir } from '../src/lib/sun/canopy';

describe('canopy sample directions', () => {
  it('are unit vectors and the nearest one to an axis points along it', () => {
    const d = canopyUnitDirs();
    for (let i = 0; i < CANOPY_DIRS; i++) expect(Math.hypot(d[i * 3], d[i * 3 + 1], d[i * 3 + 2])).toBeCloseTo(1, 5);
    const k = nearestCanopyDir(0, 0, 1);
    expect(d[k * 3 + 2]).toBeGreaterThan(0.95);
  });
});
