// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { SPECIES_MAP } from '../src/data';
import { DEFAULTS } from '../src/lib/config';
import { newPlant } from '../src/lib/factory';
import { buildRuleContext, checkPlant, plantCircle } from '../src/lib/rules';
import { snapToGrid } from '../src/lib/snap';
import { addStructure, lot } from './helpers';

describe('grid snap vs the 1.5 in rule tolerance', () => {
  it('leaves a point alone when snapping is off or the step is 0', () => {
    expect(snapToGrid({ x: 1.234, y: 5.678 }, 0.0508, false)).toEqual({ x: 1.234, y: 5.678 });
    expect(snapToGrid({ x: 1.234, y: 5.678 }, 0, true)).toEqual({ x: 1.234, y: 5.678 });
  });
  it('rounds to the nearest grid point', () => {
    const s = snapToGrid({ x: 0.0262, y: 0.02 }, DEFAULTS.snapStepM);
    expect(s.x).toBeCloseTo(DEFAULTS.snapStepM);
    expect(s.y).toBeCloseTo(0);
  });

  // The bug behind T18: a tree that passes only because of the tolerance (short by up to 1.5 in) can be pushed over
  // the limit by snapping, which moves it up to 1.4 in. The ghost used to be judged at the cursor and dropped at the
  // snapped spot, so a green ghost could become a red tree. The ghost is now judged at the snapped spot.
  it('a spot that passes only on the tolerance can fail after snapping, so the ghost must use the snapped spot', () => {
    const p = lot();
    const st = addStructure(p, 10, 10, 20, 20);
    const sp = SPECIES_MAP.cara_cara_orange;
    const tree = newPlant(p, sp, { x: 0, y: 15 });
    const r = tree.targetCanopyDiameterM / 2;
    const req = st.clearanceOverrideM ?? p.settings.structureClearanceM;
    const limit = 10 - r - req + DEFAULTS.ruleToleranceM; // furthest-in x that still passes (west of the building)
    const step = DEFAULTS.snapStepM;
    const ctx = buildRuleContext(p);
    const at = (x: number) => checkPlant(ctx, { ...plantCircle(tree, p.settings.globalGapM), pos: { x, y: 15 } });
    let found: { raw: number; snapped: number } | null = null;
    for (let raw = limit - 0.02; raw <= limit - 1e-4; raw += 1e-4) {
      const snapped = snapToGrid({ x: raw, y: 15 }, step).x;
      if (at(raw).length === 0 && at(snapped).length > 0) { found = { raw, snapped }; break; }
    }
    expect(found).not.toBeNull(); // the situation exists, and it is judged differently before and after snapping
    expect(Math.abs(found!.snapped - found!.raw)).toBeLessThan(step * Math.SQRT1_2 + 1e-9);
  });
});
