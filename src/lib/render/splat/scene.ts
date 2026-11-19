// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The whole garden as plant models: one placement per tree and per grape vine, from the plan alone. The 3D view draws
// these (components/SplatPlants.tsx); "Create a Picture" renders the same list, so the picture and the view agree.
import type { Project, SpeciesMap } from '../../../types';
import { SPECIES_MAP } from '../../../data';
import { plantBase, trellisZ, type Ground } from '../../ground';
import { plantHeight } from '../../plants';
import { actualVineSpacing, vinePositions } from '../../trellis';
import { pickAsset, place, type AssetWant, type PlaceTarget, type SplatLibrary, type SplatPlacement } from './library';

export interface SplatScene {
  placements: SplatPlacement[];
  /** Plan objects drawn as models (plants by id; a grape row by its id when its vines are). */
  covered: Set<string>;
  /** Species in the plan with no model yet. */
  missing: string[];
}

/** Every plant the library has a model for. Hidden objects are skipped; `skip3dHidden` also skips "not in 3D" ones. */
export function buildSplatScene(project: Project, lib: SplatLibrary, ground: Ground | null, opts: { species?: SpeciesMap; want?: AssetWant; skip3dHidden?: boolean; uniform?: boolean; /** false = trees only (the 3D view keeps its own grape rows for now) */ vines?: boolean } = {}): SplatScene {
  const species = opts.species ?? SPECIES_MAP, out: SplatScene = { placements: [], covered: new Set(), missing: [] };
  const miss = new Set<string>();
  const add = (t: PlaceTarget, coverId: string) => {
    const asset = pickAsset(lib, t.speciesId, t.id, opts.want);
    if (!asset) { miss.add(t.speciesId); return; }
    out.placements.push(place(asset, t, { uniform: opts.uniform })); out.covered.add(coverId);
  };
  const shown = (o: { hidden: boolean; hidden3d?: boolean }) => !o.hidden && !(opts.skip3dHidden && o.hidden3d);
  for (const p of project.plants) {
    const sp = species[p.speciesId];
    if (!sp || !shown(p)) continue;
    add({ id: p.id, speciesId: p.speciesId, pos: p.pos, baseZ: plantBase(p, ground), canopyDiameterM: p.targetCanopyDiameterM, heightM: plantHeight(p, sp) }, p.id);
  }
  for (const t of opts.vines === false ? [] : project.trellises) {
    if (!shown(t)) continue;
    const vines = vinePositions(t), spacing = actualVineSpacing(t);
    vines.forEach((v, i) => {
      const a = vines[Math.max(0, i - 1)].pos, b = vines[Math.min(vines.length - 1, i + 1)].pos;
      const along = vines.length > 1 ? (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI : 0;
      add({ id: `${t.id}:${v.index}`, speciesId: t.species, pos: v.pos, baseZ: trellisZ(t, ground, v.pos), canopyDiameterM: spacing, heightM: t.heightM, yawDeg: along }, t.id);
    });
  }
  out.missing = [...miss].sort();
  return out;
}
