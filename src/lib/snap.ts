// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import type { Vec2 } from './../types';

/** Round a point to the placement grid. A step of 0 (or snapping off) leaves it alone. */
export function snapToGrid(p: Vec2, step: number, on = true): Vec2 {
  return on && step > 0 ? { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step } : p;
}
