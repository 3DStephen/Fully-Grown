// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import * as Comlink from 'comlink';
import type { Project, SpeciesMap } from '../types';
import { computeSun } from '../lib/sun/analysis';
import type { Ground } from '../lib/ground';

const api = {
  compute(project: Project, species: SpeciesMap, ground: Ground | null, onProgress: (f: number) => void) {
    const r = computeSun(project, species, onProgress, ground);
    return r ? Comlink.transfer(r, [r.grid.buffer, r.groundGrid.buffer, ...(r.groundZ ? [r.groundZ.buffer] : [])]) : null;
  },
};
export type SunWorkerApi = typeof api;
Comlink.expose(api);
