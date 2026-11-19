// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// .plants project files (zip) and IndexedDB autosave with 2 rolling backups (SPEC §17).
import JSZip from 'jszip';
import { del, get, set } from 'idb-keyval';
import type { Project } from '../types';
import { defaultSettings, defaultZonePrefs } from './factory';
import type { PlantingZone } from '../types';

export const CURRENT_SCHEMA = 5;

/** Schema migration stub: upgrade older project files step by step. */
export function migrate(raw: unknown): Project {
  const p = raw as Record<string, any>;
  if (!p || typeof p !== 'object' || !('schemaVersion' in p)) throw new Error('Not a Fully Grown project');
  if (p.schemaVersion > CURRENT_SCHEMA) throw new Error(`Project was saved by a newer version (schema ${p.schemaVersion})`);
  if (p.schemaVersion === 1) {
    // v1 → v2: the single property boundary becomes the first planting zone
    const b = p.boundary;
    p.zones = b ? [{ ...b, kind: 'zone', label: b.label === 'Property boundary' ? 'Planting zone 1' : b.label, optimizer: defaultZonePrefs() } as PlantingZone] : [];
    delete p.boundary;
    for (const t of p.trellises ?? []) t.allowRotation ??= false;
    p.schemaVersion = 2;
  }
  if (p.schemaVersion === 2) {
    // v2 → v3: trees and vines have one control, "Locked". Anything the optimizer wasn't allowed to move becomes locked.
    for (const o of [...(p.plants ?? []), ...(p.trellises ?? [])]) {
      if (o.includeInOptimizer === false) o.locked = true;
      o.includeInOptimizer = true;
    }
    // "Even use of space" (spread) became "Leave room for more trees" (room)
    for (const z of p.zones ?? []) {
      const w = z.optimizer?.weights;
      if (w && 'spread' in w) { delete w.spread; w.room = defaultZonePrefs().weights.room; }
    }
    p.schemaVersion = 3;
  }
  if (p.schemaVersion === 3) {
    // v3 → v4: optional imported site model (`model`). Nothing to convert; older files simply have none.
    p.schemaVersion = 4;
  }
  if (p.schemaVersion === 4) {
    // v4 → v5: one ground setting replaces the model's "trees on its ground"; terrain faces; scan drawn in 2D
    p.settings = p.settings ?? {};
    p.settings.groundSource = p.model && p.model.plantsOnGround !== false ? 'scan' : 'flat';
    if (p.model) { delete p.model.plantsOnGround; p.model.show2d = true; }
    p.terrain = [];
    p.schemaVersion = 5;
  }
  const d = defaultSettings();
  // the old default snap step (3 in) becomes the new default (2 in); anything the owner changed stays
  if (Math.abs((p.settings?.snapStepM ?? 0) - 0.0762) < 1e-6) delete p.settings.snapStepM;
  return {
    ...(p as Project), schemaVersion: 5,
    settings: { ...d, ...p.settings, sun: { ...d.sun, ...p.settings?.sun } },
    zones: (p.zones ?? []).map((z: PlantingZone) => ({ ...z, optimizer: { ...defaultZonePrefs(), ...z.optimizer, weights: { ...defaultZonePrefs().weights, ...z.optimizer?.weights } } })),
    structures: p.structures ?? [], areas: p.areas ?? [], paths: p.paths ?? [],
    trellises: p.trellises ?? [], plants: p.plants ?? [], overrideZones: p.overrideZones ?? [], terrain: p.terrain ?? [],
  };
}

export async function packProject(project: Project, background: Blob | null): Promise<Blob> {
  const zip = new JSZip();
  let p = project;
  if (background && project.background) {
    const name = `background.${background.type === 'image/jpeg' ? 'jpg' : background.type === 'image/webp' ? 'webp' : 'png'}`;
    p = { ...project, background: { ...project.background, blobKey: name } };
    zip.file(name, background);
  }
  zip.file('project.json', JSON.stringify(p, null, 2));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function unpackProject(file: Blob): Promise<{ project: Project; background: Blob | null }> {
  const zip = await JSZip.loadAsync(file);
  const json = zip.file('project.json');
  if (!json) throw new Error('project.json is missing from the file');
  const project = migrate(JSON.parse(await json.async('string')));
  let background: Blob | null = null;
  const key = project.background?.blobKey;
  if (key && zip.file(key)) {
    const data = await zip.file(key)!.async('uint8array');
    background = new Blob([data as BlobPart], { type: key.endsWith('.jpg') ? 'image/jpeg' : key.endsWith('.webp') ? 'image/webp' : 'image/png' });
  }
  return { project, background };
}

export interface Snapshot { project: Project; background: Blob | null; savedAt: number }
export type SlotName = 'working' | 'backup1' | 'backup2';
const key = (slot: SlotName) => `landscaping-tool:${slot}`;

/** Load an autosave slot, upgrading older formats (e.g. v1 property boundary → planting zone). */
export const loadSlot = async (slot: SlotName): Promise<Snapshot | undefined> => {
  try {
    const snap = await get<Snapshot>(key(slot));
    return snap ? { ...snap, project: migrate(snap.project) } : undefined;
  } catch { return undefined; }
};
export const saveWorking = (snap: Snapshot) => set(key('working'), snap).catch(() => undefined);

/** working → backup1 → backup2 */
export async function rotateBackups() {
  try {
    const [w, b1] = await Promise.all([get<Snapshot>(key('working')), get<Snapshot>(key('backup1'))]);
    if (b1) await set(key('backup2'), b1);
    if (w) await set(key('backup1'), w);
  } catch { /* storage unavailable */ }
}

// ---------- site model file (one slot, outside the autosave snapshots: it can be hundreds of MB) ----------
export interface ModelFile { fileName: string; blob: Blob }
const MODEL_KEY = 'landscaping-tool:model';
export const saveModelFile = (f: ModelFile) => set(MODEL_KEY, f).catch(() => undefined);
export const loadModelFile = async (): Promise<ModelFile | undefined> => { try { return await get<ModelFile>(MODEL_KEY); } catch { return undefined; } };
export const clearModelFile = () => del(MODEL_KEY).catch(() => undefined);

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
