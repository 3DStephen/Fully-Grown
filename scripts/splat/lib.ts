// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Shared by the plant-library scripts: where the library lives and how it is saved.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SplatAsset, SplatLibrary } from '../../src/lib/render/splat/library';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LIB_DIR = join(ROOT, 'public', 'splats');
export const LIB_FILE = join(LIB_DIR, 'library.json');

export function readLibrary(): SplatLibrary {
  if (!existsSync(LIB_FILE)) return { version: 1, assets: [] };
  return JSON.parse(readFileSync(LIB_FILE, 'utf8')) as SplatLibrary;
}
export function saveAsset(asset: SplatAsset, bytes: Uint8Array) {
  mkdirSync(LIB_DIR, { recursive: true });
  writeFileSync(join(LIB_DIR, asset.file), bytes);
  const lib = readLibrary();
  lib.assets = [...lib.assets.filter(a => a.id !== asset.id), asset].sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(LIB_FILE, JSON.stringify(lib, null, 2) + '\n');
}
export const ft = (m: number) => `${(m / 0.3048).toFixed(1)} ft`;
