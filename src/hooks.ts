// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Comlink from 'comlink';
import { useDisplayProject, useStore } from './store';
import { SPECIES_MAP } from './data';
import { allObjects } from './lib/factory';
import { loadModelFile, loadSlot, rotateBackups, saveModelFile, saveWorking, type Snapshot } from './lib/persistence';
import { defaultSiteModel, parseModel, renderTopDown, scanGround } from './lib/model';
import { terrainGround } from './lib/ground';
import type { SunWorkerApi } from './workers/sun.worker';

/** Recompute the sun heatmap in a worker 500 ms after edits settle (never during a drag). Stale jobs are cancelled. */
export function useSunAnalysis() {
  const project = useDisplayProject();
  const dragging = useStore(s => s.dragging || s.scrubbing);
  const ground = useStore(s => s.ground);
  const st = project.settings;
  useEffect(() => {
    if (dragging) return;
    if (!project.zones.length) { useStore.setState({ sun: null, sunProgress: null }); return; }
    let worker: Worker | null = null;
    let cancelled = false;
    const timer = setTimeout(() => {
      worker = new Worker(new URL('./workers/sun.worker.ts', import.meta.url), { type: 'module' });
      const api = Comlink.wrap<SunWorkerApi>(worker);
      useStore.setState({ sunProgress: 0 });
      // progress and the result travel on different message ports, so a late progress message must not
      // overwrite the finished state
      let done = false;
      api.compute(project, SPECIES_MAP, ground, Comlink.proxy((f: number) => { if (!cancelled && !done) useStore.setState({ sunProgress: f }); }))
        .then(r => { done = true; if (!cancelled) useStore.setState({ sun: r, sunProgress: null }); })
        .catch(() => { done = true; if (!cancelled) useStore.setState({ sunProgress: null }); })
        .finally(() => worker?.terminate());
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); worker?.terminate(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, ground, project.customSpecies, project.zones, project.structures, project.trellises, project.plants, project.areas, st.sun, st.northAngleDeg, st.location.lat, st.location.lon]);
}

/** Autosave: working copy 2 s after the last edit; every 5 min (if changed) rotate working → backup1 → backup2. */
export function useAutosave(): { pending: Snapshot | null; dismiss: () => void } {
  const [pending, setPending] = useState<Snapshot | null>(null);
  const revision = useStore(s => s.revision);
  const changedSinceRotate = useRef(false);
  const rotatedThisSession = useRef(false);

  useEffect(() => {
    void loadSlot('working').then(snap => { if (snap && allObjects(snap.project).length && useStore.getState().revision === 0) setPending(snap); });
    const iv = setInterval(() => {
      if (changedSinceRotate.current) { changedSinceRotate.current = false; void rotateBackups(); }
    }, 5 * 60 * 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (revision === 0) return;
    const t = setTimeout(async () => {
      // keep the previous session's autosave as a backup before the first overwrite
      if (!rotatedThisSession.current) { rotatedThisSession.current = true; await rotateBackups(); }
      const s = useStore.getState();
      await saveWorking({ project: s.project, background: s.bgBlob, savedAt: Date.now() });
      changedSinceRotate.current = true;
    }, 2000);
    return () => clearTimeout(t);
  }, [revision]);

  return { pending, dismiss: () => setPending(null) };
}

/** Import a site model file: parse it, remember the file in the browser, reference it from the project (SPEC §13.2). */
export async function importModelFile(file: File) {
  useStore.setState({ modelStatus: { state: 'loading', message: `Loading ${file.name}…` } });
  try {
    const loaded = await parseModel(file, file.name);
    await saveModelFile({ fileName: file.name, blob: file });
    const st = useStore.getState();
    st.update(p => {
      // same file again keeps its placement; a new file starts from scratch
      p.model = p.model?.fileName === file.name ? { ...p.model, sizeBytes: file.size } : defaultSiteModel(file.name, file.size);
      if (p.settings.groundSource === 'flat') p.settings.groundSource = 'scan';
    });
    useStore.setState({ modelObj: { ...loaded, fileName: file.name }, modelStatus: { state: 'ready' }, scanTop: null });
    void topImage(loaded);
  } catch (e) {
    useStore.setState({ modelStatus: { state: 'error', message: `Could not load ${file.name}: ${(e as Error).message}` } });
  }
}

/** Keep the parsed model in step with the project: load the remembered file when a project references one. */
export function useSiteModel() {
  const fileName = useStore(s => s.project.model?.fileName);
  const loadedName = useStore(s => s.modelObj?.fileName);
  useEffect(() => {
    if (!fileName || fileName === loadedName) { if (!fileName && useStore.getState().modelStatus.state !== 'loading') useStore.setState({ modelStatus: { state: 'idle' } }); return; }
    let cancelled = false;
    useStore.setState({ modelStatus: { state: 'loading', message: `Loading ${fileName}…` } });
    void (async () => {
      const f = await loadModelFile();
      if (cancelled) return;
      if (!f || f.fileName !== fileName) { useStore.setState({ modelStatus: { state: 'missing', message: `${fileName} is not in this browser — import it again.` } }); return; }
      try {
        const loaded = await parseModel(f.blob, f.fileName);
        if (!cancelled) { useStore.setState({ modelObj: { ...loaded, fileName: f.fileName }, modelStatus: { state: 'ready' }, scanTop: null }); void topImage(loaded); }
      } catch (e) {
        if (!cancelled) useStore.setState({ modelStatus: { state: 'error', message: (e as Error).message } });
      }
    })();
    return () => { cancelled = true; };
  }, [fileName, loadedName]);
}

/** Top-down image of the scan for the 2D plan (rendered once per loaded file). */
async function topImage(loaded: { group: import('three').Group; bounds: import('./lib/model').ModelBounds }) {
  try {
    const img = await renderTopDown(loaded.group, loaded.bounds);
    if (useStore.getState().modelObj?.group === loaded.group) useStore.setState({ scanTop: img });
  } catch { /* no WebGL: the 2D plan just doesn't show the scan */ }
}

/** Keep store.ground = the ground everything stands on (SPEC §13.4): flat, the placed scan, or the terrain faces. */
export function useGround() {
  const source = useStore(s => s.project.settings.groundSource);
  const model = useStore(s => s.project.model);
  const hf = useStore(s => s.modelObj?.hf);
  const terrain = useStore(s => s.project.terrain);
  const dragging = useStore(s => s.dragging || s.scrubbing);
  // terrain grid rebuilds when faces change, but not on every frame of a drag
  const terrainG = useMemo(() => (source === 'terrain' && !dragging ? terrainGround(terrain) : undefined), [source, terrain, dragging]);
  useEffect(() => {
    if (source === 'terrain' && terrainG === undefined) return; // mid-drag: keep the previous grid
    const g = source === 'scan' ? scanGround(model, hf) : source === 'terrain' ? terrainG ?? null : null;
    useStore.setState({ ground: g });
  }, [source, model?.offset.x, model?.offset.y, model?.rotationDeg, model?.scale, model?.unitsScale, model?.elevationM, hf, terrainG]); // eslint-disable-line react-hooks/exhaustive-deps
}
