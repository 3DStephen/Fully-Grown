// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import type { Plant, Project, Species, SpeciesMap } from '../types';
import { DEFAULTS } from './config';

export const defaultHeight = (sp: Species) => (sp.matureHeightM![0] + sp.matureHeightM![1]) / 2;

/** Height from canopy spread when linked (SPEC §6.3): the canopy is about as tall as it is wide, on top of the trunk.
 *  Not clamped to the species' natural height range (an 8 ft canopy is 8 ft tall whatever the species). */
export function linkedHeight(sp: Species, targetSpreadM: number): number {
  return sp.trunkHeightM + targetSpreadM * DEFAULTS.canopyHeightRatio;
}

export function plantHeight(plant: Plant, sp: Species): number {
  if (!plant.heightLinked && plant.heightOverrideM != null) return plant.heightOverrideM;
  return linkedHeight(sp, plant.targetCanopyDiameterM);
}

export interface Ellipsoid { cx: number; cy: number; cz: number; a: number; b: number }
/** Canopy ellipsoid: horizontal radius a, vertical semi-axis b (SPEC §6.3). baseZ = ground under the trunk
 *  (pass plantBase(plant, ground); defaults to the elevation override or 0). */
export function canopyEllipsoid(plant: Plant, sp: Species, baseZ?: number): Ellipsoid {
  const base = baseZ ?? plant.elevationOverrideM ?? 0;
  const h = Math.max(plantHeight(plant, sp), sp.trunkHeightM + 0.1);
  const b = (h - sp.trunkHeightM) / 2;
  return { cx: plant.pos.x, cy: plant.pos.y, cz: base + sp.trunkHeightM + b, a: plant.targetCanopyDiameterM / 2, b };
}

/** Common name shown in the UI, e.g. "Reed Avocado". */
export const speciesName = (sp: Species) => sp.displayName ?? `${sp.variety} ${sp.commonName}`;

/** Label for a new plant: the species' common name, no number (owner preference). */
export function nextPlantLabel(_project: Project, sp: Species, _extra: Plant[] = []): string {
  return speciesName(sp);
}

export function speciesOf(plant: Plant, map: SpeciesMap): Species { return map[plant.speciesId]; }
