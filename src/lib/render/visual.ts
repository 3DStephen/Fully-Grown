// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// How a species looks, in words: the bridge from the plan's numbers to a believable plant in a picture.
// Data: src/data/species-visual.json (a DRAFT, see its `status`). User-defined plants and anything missing fall back
// to what species.json already says (habit, evergreen or deciduous).
import type { Species } from '../../types';
import visualJson from '../../data/species-visual.json';
import { speciesName } from '../plants';
import { formatFeet } from '../units';
import { RENDER_DEFAULTS } from './config';
import type { SeasonState, SizeClass } from './types';

export type HabitClass = 'dome' | 'upright' | 'spreading' | 'vase' | 'shrub' | 'vine';
export interface SpeciesVisual {
  speciesId: string;
  botanicalName: string;
  /** Rough silhouette. Also picks the stand-in shape for the guide passes (see the plan, "habit proxies"). */
  habitClass: HabitClass;
  form: string;
  /** How it looks when a mature plant is kept smaller than its natural size by pruning. */
  maintainedForm?: string;
  foliage: string;
  leafLengthCm?: [number, number];
  bark: string;
  flower?: { months: number[]; look: string };
  fruit?: { look: string; onTreeMonths?: number[] };
  /** Deciduous plants in their leaf-off months. */
  leafOff?: string;
  /** Wrong pictures a render model tends to make of this plant. */
  avoid?: string[];
  trunkCaliperPerSpread?: number;
  estimates: string[];
  sources: { fields: string[]; title: string; url: string }[];
}
export type VisualMap = Record<string, SpeciesVisual>;

export const BUILTIN_VISUALS: VisualMap = Object.fromEntries(
  (visualJson as unknown as { species: SpeciesVisual[] }).species.map(v => [v.speciesId, v]),
);

/** The species' look, or a plain one made from species.json for plants that have no entry (user-defined plants). */
export function visualFor(sp: Species, visuals: VisualMap = BUILTIN_VISUALS): SpeciesVisual {
  return visuals[sp.id] ?? {
    speciesId: sp.id, botanicalName: '', habitClass: sp.trellisOnly ? 'vine' : 'dome',
    form: sp.habit ?? (sp.trellisOnly ? 'Vine trained on a wire trellis.' : 'Small garden tree with a rounded crown.'),
    foliage: sp.deciduous ? 'Deciduous broadleaf foliage.' : 'Evergreen broadleaf foliage.',
    bark: 'Brown bark.', leafOff: sp.deciduous ? 'Bare branches.' : undefined, estimates: ['*'], sources: [],
  };
}

/** How the planned canopy width relates to what the species does on its own (species.json ranges). */
export function sizeClass(sp: Species, canopyDiameterM: number): SizeClass {
  if (!sp.matureSpreadM) return 'unknown';
  const [lo, hi] = sp.matureSpreadM, min = sp.minMaintainableSpreadM ?? lo, eps = 1e-6;
  if (canopyDiameterM > hi + eps) return 'oversized';
  if (canopyDiameterM >= lo - eps) return 'natural';
  return canopyDiameterM >= min - eps ? 'maintained' : 'hardPruned';
}

const both = (m: number) => `${m.toFixed(1)} m (${formatFeet(m, 0)})`;
const inches = (cm: number) => Math.max(1, Math.round(cm / 2.54));

export interface DescribeInput {
  label: string; sp: Species; visual: SpeciesVisual;
  canopyDiameterM: number; heightM: number;
  sizeClass: SizeClass; season: SeasonState; existing: boolean;
  /** Grape rows: how many vines stand along the row. */
  vineCount?: number;
}
/**
 * One paragraph a render model can act on. The point is scale: a tree kept at 10 ft is not a 30 ft tree drawn small
 * and not a sapling. Leaf size stays the same whatever the canopy size, so "leaves across the canopy" tells the model
 * how fine the foliage must look, and the trunk is as thick as a mature tree's.
 */
export function describePlant(d: DescribeInput): string {
  const { sp, visual: v } = d, out: string[] = [];
  out.push(`${speciesName(sp)}${v.botanicalName ? ` (${v.botanicalName})` : ''}.`);
  if (v.habitClass === 'vine') out.push(`A trellised row ${both(d.heightM)} tall and ${both(d.canopyDiameterM)} thick${d.vineCount ? `, ${d.vineCount} vines` : ''}.`);
  else {
    const caliperCm = d.canopyDiameterM * 100 * (v.trunkCaliperPerSpread ?? RENDER_DEFAULTS.trunkCaliperPerSpread);
    out.push(`Canopy ${both(d.canopyDiameterM)} wide, ${both(d.heightM)} tall overall, clear trunk ${both(sp.trunkHeightM)}${sp.trunkHeightM > 0.3 ? ` about ${inches(caliperCm)} in thick` : ''}.`);
  }
  if (v.leafLengthCm && d.season.leafOn) {
    const mid = (v.leafLengthCm[0] + v.leafLengthCm[1]) / 2;
    out.push(`Leaves are ${inches(v.leafLengthCm[0])}-${inches(v.leafLengthCm[1])} in long, so the canopy is about ${Math.round((d.canopyDiameterM * 100) / mid)} leaf-lengths across.`);
  }
  // No natural-range numbers here: the only sizes in the text are this plant's own. A model anchors on any number it reads.
  switch (d.sizeClass) {
    case 'natural': out.push('This is the size the species reaches on its own: natural, unsheared form.'); break;
    case 'maintained': out.push(`This is a mature tree kept smaller than its natural size by yearly pruning, so the crown is compact and dense on a trunk and limbs that are thick for its size. Not a sapling, not a miniature of a big tree.`); break;
    case 'hardPruned': out.push('This one is pruned much smaller than the species is usually kept: stubby main limbs, tight regrowth.'); break;
    case 'oversized': out.push('Larger than the species usually grows: an old, broad specimen.'); break;
    default: break;
  }
  out.push(d.sizeClass === 'maintained' || d.sizeClass === 'hardPruned' ? v.maintainedForm ?? v.form : v.form);
  if (d.season.leafOn) out.push(v.foliage); else out.push(v.leafOff ?? 'Leafless: bare branches only.');
  out.push(`Bark: ${v.bark}`);
  if (d.season.flowering && v.flower) out.push(`In flower: ${v.flower.look}.`); else out.push('No flowers.');
  if (d.season.fruit === 'ripe' && v.fruit) out.push(`Ripe fruit${d.season.fruitLabel ? ` (${d.season.fruitLabel} crop)` : ''}: ${v.fruit.look}. A realistic amount, partly hidden by leaves.`);
  else if (d.season.fruit === 'unripe' && v.fruit) out.push(`Unripe fruit only, green and inconspicuous: ${v.fruit.look}.`);
  else out.push('No fruit.');
  if (d.existing) out.push('This plant is already on site: where a photo or scan shows it, keep its real look.');
  if (v.avoid?.length) out.push(`Avoid: ${v.avoid.join('; ')}.`);
  return out.join(' ');
}
