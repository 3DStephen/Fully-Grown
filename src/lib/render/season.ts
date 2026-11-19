// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// What a plant is doing in a given month: in leaf, in flower, carrying fruit. Ripe months come from species.json
// (harvestWindows, leafOffMonths); what is visible outside the harvest comes from species-visual.json.
import type { Species } from '../../types';
import { RENDER_DEFAULTS } from './config';
import type { SeasonState } from './types';
import type { SpeciesVisual } from './visual';

/** Month (1-12) inside a window that may wrap the new year (11 -> 4). */
export const inWindow = (month: number, start: number, end: number) => (start <= end ? month >= start && month <= end : month >= start || month <= end);

export function seasonFor(sp: Species, visual: SpeciesVisual | undefined, month: number): SeasonState {
  const leafOn = !(sp.deciduous && sp.leafOffMonths.includes(month));
  const flowering = !!visual?.flower?.months.includes(month);
  const ripe = sp.harvestWindows.find(w => inWindow(month, w.startMonth, w.endMonth));
  if (ripe) return { month, leafOn, flowering, fruit: 'ripe', fruitLabel: ripe.label };
  const lead = (start: number) => { const d = (start - month + 12) % 12; return d >= 1 && d <= RENDER_DEFAULTS.fruitLeadMonths; };
  const unripe = visual?.fruit?.onTreeMonths ? visual.fruit.onTreeMonths.includes(month) : sp.harvestWindows.some(w => lead(w.startMonth));
  return { month, leafOn, flowering, fruit: unripe ? 'unripe' : 'none' };
}
