// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Saved pictures. Each one is a small record plus its layers as PNG files, kept in this browser (IndexedDB, like the
// site scan), not in the .plants file. Layers:
//   base    the 3D view as photographed
//   ai      exactly what the AI pass returned (never edited afterwards)
//   final   ai with repairs pasted in
import { del, get, set } from 'idb-keyval';
import type { AiSettings } from './comfy';
import type { LightSetting } from './shots';
import type { ScreenBox, Shot } from './types';

export type StoredLayer = 'base' | 'ai' | 'final';
export interface StoredPicture {
  id: string; label: string; createdAt: string;
  shot: Shot; light?: LightSetting;
  width: number; height: number;
  /** Which layers exist. */
  layers: StoredLayer[];
  /** Settings of the last AI pass, and how long it took. */
  ai?: { settings: AiSettings; at: string; seconds: number };
  repairs: { at: string; box: ScreenBox; note: string }[];
  /** Words suggested for the AI pass when the picture was taken (what is in view, light). */
  suggestedPrompt?: string;
}
const INDEX = 'pictures:index';
const key = (id: string, layer: StoredLayer) => `pictures:${id}:${layer}`;

export const listPictures = async (): Promise<StoredPicture[]> => ((await get<StoredPicture[]>(INDEX)) ?? []);
export async function savePicture(p: StoredPicture, layers: Partial<Record<StoredLayer, Blob>> = {}): Promise<StoredPicture[]> {
  for (const [name, blob] of Object.entries(layers)) if (blob) await set(key(p.id, name as StoredLayer), blob);
  const have = new Set([...p.layers, ...(Object.keys(layers) as StoredLayer[])]);
  const rec = { ...p, layers: (['base', 'ai', 'final'] as StoredLayer[]).filter(l => have.has(l)) };
  const all = [rec, ...(await listPictures()).filter(q => q.id !== p.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  await set(INDEX, all);
  return all;
}
export const loadLayer = (id: string, layer: StoredLayer) => get<Blob>(key(id, layer));
export async function deletePicture(id: string): Promise<StoredPicture[]> {
  for (const l of ['base', 'ai', 'final'] as StoredLayer[]) await del(key(id, l));
  const all = (await listPictures()).filter(q => q.id !== id);
  await set(INDEX, all);
  return all;
}
/** Drop the AI result and its repairs (back to the plain picture). */
export async function clearAi(p: StoredPicture): Promise<StoredPicture[]> {
  await del(key(p.id, 'ai')); await del(key(p.id, 'final'));
  return savePicture({ ...p, layers: ['base'], ai: undefined, repairs: [] });
}
