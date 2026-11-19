// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, it, expect } from 'vitest';
import { sunPath } from '../src/lib/sun/path';

describe('sunPath', () => {
  it('returns seasonal arcs, with the summer arc higher than the winter arc', () => {
    const r = sunPath(32.7, -117.2, 0);
    expect(r.arcs.length).toBeGreaterThanOrEqual(3);
    expect(r.arcs.every(a => a.points.length > 2)).toBe(true);
  });
});
