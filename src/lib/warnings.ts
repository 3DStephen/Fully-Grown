// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Horticultural checks (SPEC §11.6). These are advisory (amber badge), never the red violation state.
import type { Id, Project, Species, SpeciesMap } from '../types';
import { DEFAULTS } from './config';
import { dist } from './geometry';
import { cToF, formatFeet } from './units';
import { speciesName } from './plants';

export interface Warning { id: string; message: string }
/** Warning types that can be muted per species (site-climate facts that don't change with placement). */
export const MUTABLE_WARNINGS = ['chill', 'frost'];
export const WARNING_NAMES: Record<string, string> = {
  sun: 'Insufficient sun', chill: 'Chill hours', frost: 'Frost / cold', pollination: 'Pollination partner', water: 'Mixed water needs', size: 'Canopy size',
};
export const isMuted = (project: Project, speciesId: string, warningId: string) =>
  !!project.mutedWarnings?.some(m => m.speciesId === speciesId && m.warningId === warningId);
const WATER = { low: 0, medium: 1, high: 2 } as const;

export function chillMax(sp: Species): number | null {
  const c = sp.chillHoursRequired;
  if (c == null) return null;
  return Array.isArray(c) ? c[1] : c;
}

export function isPartner(a: Species, b: Species): boolean {
  if (a.pollination.partnerRule === 'avocadoComplementaryType') {
    return !!b.pollination.avocadoFloweringType && b.pollination.avocadoFloweringType !== a.pollination.avocadoFloweringType;
  }
  return a.id !== b.id && !!a.pollination.partnerRule && a.pollination.partnerRule === b.pollination.partnerRule;
}

export function computeWarnings(
  project: Project, species: SpeciesMap,
  sun?: { plantHours: Record<Id, number>; areaHours: Record<Id, number> } | null,
  opts: { includeMuted?: boolean } = {},
): Map<Id, Warning[]> {
  const out = new Map<Id, Warning[]>();
  const push = (id: Id, w: Warning) => { const l = out.get(id); if (l) l.push(w); else out.set(id, [w]); };
  const muted = (sp: Species, id: string) => opts.includeMuted ? false : isMuted(project, sp.id, id);
  const cl = project.settings.climate;

  for (const p of project.plants) {
    const sp = species[p.speciesId];
    if (!sp || p.ignoreRules) continue; // existing foliage gets no warnings
    const name = speciesName(sp);
    // sun
    const h = sun?.plantHours[p.id];
    if (h != null && h < sp.minSunHoursPerDay - 0.05) {
      push(p.id, { id: 'sun', message: `Gets ${h.toFixed(1)} h/day of direct sun; ${name} needs at least ${sp.minSunHoursPerDay} h` });
    }
    // chill
    const need = chillMax(sp);
    if (need != null && cl.chillHours.below45F < need && !muted(sp, 'chill')) {
      const [lo, hi] = cl.chillHours.below45F_range;
      push(p.id, { id: 'chill', message: `${name} needs up to ${need} chill hours; your site averages ${cl.chillHours.below45F} h (${lo}-${hi})` });
    }
    // frost
    const tolF = cToF(sp.minTempToleranceC);
    if (muted(sp, 'frost')) { /* muted */ } else if (cl.recordLowF <= tolF) {
      push(p.id, { id: 'frost', message: `Site record low ${cl.recordLowF.toFixed(1)}°F is at or below ${name}'s damage threshold (${tolF.toFixed(0)}°F)` });
    } else if (sp.frostTender && cl.recordLowF - tolF <= DEFAULTS.frostMarginF) {
      push(p.id, { id: 'frost', message: `Frost tender: site record low ${cl.recordLowF.toFixed(1)}°F is close to ${name}'s damage threshold (${tolF.toFixed(0)}°F)` });
    }
    // pollination
    if (sp.pollination.partnerBenefit !== 'none') {
      const max = sp.pollination.maxPartnerDistanceM ?? DEFAULTS.partnerDistanceM;
      const has = project.plants.some(o => o.id !== p.id && isPartner(sp, species[o.speciesId]) && dist(o.pos, p.pos) <= max);
      if (!has) {
        const type = sp.pollination.avocadoFloweringType;
        const what = type ? `a type ${type === 'A' ? 'B' : 'A'} avocado` : 'a pollination partner';
        push(p.id, { id: 'pollination', message: `No ${what} within ${formatFeet(max, 0)} (partner ${sp.pollination.partnerBenefit})` });
      }
    }
    // mixed water
    const reach = project.settings.globalGapM + DEFAULTS.mixedWaterExtraM;
    for (const o of project.plants) {
      if (o.id === p.id || o.ignoreRules) continue;
      const so = species[o.speciesId];
      if (Math.abs(WATER[sp.waterNeed] - WATER[so.waterNeed]) >= 2 &&
        dist(o.pos, p.pos) - (p.targetCanopyDiameterM + o.targetCanopyDiameterM) / 2 <= reach) {
        push(p.id, { id: 'water', message: `Mixed water needs: ${name} (${sp.waterNeed}) is next to ${o.label} (${so.waterNeed})` });
        break;
      }
    }
    // canopy target
    const min = sp.minMaintainableSpreadM!, max = sp.matureSpreadM![1];
    if (p.targetCanopyDiameterM < min - 1e-6) push(p.id, { id: 'size', message: `Canopy target is below the smallest maintainable size (${formatFeet(min)})` });
    else if (p.targetCanopyDiameterM > max + 1e-6) push(p.id, { id: 'size', message: `Canopy target is above the natural mature spread (${formatFeet(max)})` });
  }

  if (sun) {
    const { full, part } = DEFAULTS.bedSunHours;
    for (const a of project.areas) {
      const h = sun.areaHours[a.id];
      if (h == null || !a.sunRequirement) continue;
      const cls = h >= full ? 'full' : h >= part ? 'part' : 'shade';
      if (cls !== a.sunRequirement) {
        push(a.id, { id: 'sun', message: `Averages ${h.toFixed(1)} h/day of sun (${cls} sun); set to ${a.sunRequirement}${a.sunRequirement === 'shade' ? '' : ' sun'}` });
      }
    }
  }
  return out;
}
