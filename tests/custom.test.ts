// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { syncCustomSpecies, SPECIES_MAP as MAP, TREE_SPECIES } from '../src/data';
import { blankSpecies } from '../src/components/CustomPlantDialog';
import { computeWarnings } from '../src/lib/warnings';
import { addPlant, lot } from './helpers';

describe('user-defined plants', () => {
  it('are registered from the project, used by rules and warnings, and removed again', () => {
    const sp = { ...blankSpecies(), displayName: 'Persimmon', chillHoursRequired: 400 };
    const p = lot();
    p.customSpecies = [sp];
    syncCustomSpecies(p.customSpecies);
    expect(MAP[sp.id].displayName).toBe('Persimmon');
    expect(TREE_SPECIES.some(s => s.id === sp.id)).toBe(true);
    const a = addPlant(p, sp.id, { x: 15, y: 20 });
    expect(a.label).toBe('Persimmon');
    expect(computeWarnings(p, MAP).get(a.id)!.some(w => w.id === 'chill')).toBe(true);
    syncCustomSpecies([]);
    expect(MAP[sp.id]).toBeUndefined();
    expect(MAP.reed_avocado).toBeDefined();
  });
});
