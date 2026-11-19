// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import speciesJson from './species.json';
import siteJson from './site.json';
import type { ClimateData, Species, SpeciesMap } from '../types';

/** Built-in species from species.json. */
export const BUILTIN_SPECIES: Species[] = (speciesJson as unknown as { species: Species[] }).species;
// The lists below also hold the project's user-defined plants (kept in sync by syncCustomSpecies).
export const SPECIES: Species[] = [...BUILTIN_SPECIES];
export const SPECIES_MAP: SpeciesMap = Object.fromEntries(SPECIES.map(s => [s.id, s]));
/** Free-standing trees (everything except trellis-only species). */
export const TREE_SPECIES: Species[] = SPECIES.filter(s => !s.trellisOnly);
export const GRAPE = SPECIES_MAP['grape'];

// A private src/data/site.local.json (git-ignored, written by `npm run fetch-site`) overrides the generic city-center site.json.
const localSite = Object.values(import.meta.glob('./site.local.json', { eager: true, import: 'default' }))[0];
export const SITE = (localSite ?? siteJson) as unknown as ClimateData & { label: string };

let current: Species[] | undefined;
/** Make the project's user-defined plants available everywhere the built-in list is used. */
export function syncCustomSpecies(custom: Species[] | undefined) {
  if (custom === current) return;
  current = custom;
  const list = [...BUILTIN_SPECIES, ...(custom ?? [])];
  SPECIES.splice(0, SPECIES.length, ...list);
  for (const k of Object.keys(SPECIES_MAP)) delete SPECIES_MAP[k];
  for (const s of list) SPECIES_MAP[s.id] = s;
  TREE_SPECIES.splice(0, TREE_SPECIES.length, ...list.filter(s => !s.trellisOnly));
}
export const isCustomSpecies = (id: string) => id.startsWith('custom_');
