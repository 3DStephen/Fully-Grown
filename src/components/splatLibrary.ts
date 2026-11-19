// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The plant library file (public/splats/library.json), read once per session. Kept apart from SplatPlants.tsx so
// panels can ask "are there plant models?" without loading the splat renderer.
import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../types';
import type { Ground } from '../lib/ground';
import { buildSplatScene } from '../lib/render/splat/scene';
import { RENDER_DEFAULTS } from '../lib/render/config';
import { EMPTY_LIBRARY, type SplatLibrary } from '../lib/render/splat/library';

let cached: Promise<SplatLibrary> | null = null;
/** public/splats/library.json, read once. No file = an empty library. */
export function loadSplatLibrary(force = false): Promise<SplatLibrary> {
  if (!cached || force) {
    cached = fetch(RENDER_DEFAULTS.splat.libraryUrl, { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : EMPTY_LIBRARY))
      .then((j: SplatLibrary) => (j && Array.isArray(j.assets) ? j : EMPTY_LIBRARY))
      .catch(() => EMPTY_LIBRARY);
  }
  return cached;
}
export function useSplatLibrary(): SplatLibrary {
  const [lib, setLib] = useState<SplatLibrary>(EMPTY_LIBRARY);
  useEffect(() => { let live = true; void loadSplatLibrary().then(l => { if (live) setLib(l); }); return () => { live = false; }; }, []);
  return lib;
}

/** Ids of the plan objects that are drawn as models (so the 3D view can hide their simple shapes). */
export function useSplatCovered(project: Project, ground: Ground | null, on: boolean): Set<string> {
  const lib = useSplatLibrary();
  return useMemo(() => (on ? buildSplatScene(project, lib, ground, { skip3dHidden: true, vines: false, uniform: true }).covered : new Set<string>()), [project, lib, ground, on]);
}
