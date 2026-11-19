// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The plant library: one frozen splat model per species (later: per maturity and season), made once and reused in
// every view and every picture, so a tree can never change between renders. This file is the catalog format and the
// rule that puts a model at a plan position at the plan's size.
import type { Vec2 } from '../../../types';
import { RENDER_DEFAULTS } from '../config';
import { upRotation, type CloudMeasure, type UpAxis } from './cloud';

export type Maturity = 'mature' | `year${number}`;
export type PlantSeason = 'summer' | 'dormant' | 'flower' | 'fruit';

export interface SplatAsset {
  id: string;
  speciesId: string;
  /** File name next to library.json. */
  file: string;
  /** A rule-drawn stand-in, not a likeness of the species. Any real model for the species is used instead. */
  placeholder?: boolean;
  maturity: Maturity;
  season: PlantSeason;
  /** Light baked into the model's colors. Test assets are all 'noon'. */
  light: 'noon';
  measured: Omit<CloudMeasure, 'count'> & { count: number };
  source?: { generator?: string; image?: string; note?: string };
  addedAt: string;
}
export interface SplatLibrary { version: 1; assets: SplatAsset[] }
export const EMPTY_LIBRARY: SplatLibrary = { version: 1, assets: [] };

/** Stable 0-1 number from a text (FNV-1a). The same plant always gets the same turn, in every session. */
export function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) / 4294967296;
}

export interface AssetWant { maturity?: Maturity; season?: PlantSeason }
/** The model for a plant: real before placeholder, then the wanted maturity and season, then (several equal
 *  candidates) one picked by the plant's id so it stays the same. null = no model for this species. */
export function pickAsset(lib: SplatLibrary, speciesId: string, key: string, want: AssetWant = {}): SplatAsset | null {
  const all = lib.assets.filter(a => a.speciesId === speciesId);
  if (!all.length) return null;
  const score = (a: SplatAsset) => (a.placeholder ? 0 : 4) + (a.maturity === (want.maturity ?? 'mature') ? 2 : 0) + (a.season === (want.season ?? 'summer') ? 1 : 0);
  const best = Math.max(...all.map(score)), top = all.filter(a => score(a) === best).sort((a, b) => a.id.localeCompare(b.id));
  return top[Math.floor(hash01(key) * top.length) % top.length];
}

export interface PlaceTarget {
  id: string; speciesId: string;
  pos: Vec2; baseZ: number;
  canopyDiameterM: number; heightM: number;
  /** Fixed turn (grape vines face along their row). Default: a stable turn from the id. */
  yawDeg?: number;
}
export interface SplatPlacement {
  targetId: string; assetId: string; file: string; placeholder: boolean;
  /** 4x4, column-major (three.js Matrix4.fromArray): the model's own coordinates -> the plan frame (x, y, z up; meters). */
  matrix: number[];
  scaleXY: number; scaleZ: number; yawDeg: number;
  /** The plan's height could not be met within maxStretch; the model stands at `heightM` instead. */
  heightClamped: boolean; heightM: number;
}

type M4 = number[]; // row-major
const mul = (a: M4, b: M4): M4 => { const o = new Array<number>(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c]; return o; };
const translate = (x: number, y: number, z: number): M4 => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];

/** Stand a model on the plan: trunk on the plant's position, foot on the ground, canopy exactly as wide as planned. */
export function place(asset: SplatAsset, t: PlaceTarget, opts: { uniform?: boolean } = {}): SplatPlacement {
  const m = asset.measured, max = RENDER_DEFAULTS.splat.maxStretch;
  const scaleXY = t.canopyDiameterM / Math.max(1e-9, m.canopyDiameter);
  const wantZ = t.heightM / Math.max(1e-9, m.height);
  const scaleZ = opts.uniform ? scaleXY : Math.min(scaleXY * max, Math.max(scaleXY / max, wantZ));
  const yawDeg = t.yawDeg ?? hash01(t.id) * 360, a = (yawDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const R = upRotation(m.up);
  const up: M4 = [R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1];
  const rowMajor = [translate(t.pos.x, t.pos.y, t.baseZ), [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], [scaleXY, 0, 0, 0, 0, scaleXY, 0, 0, 0, 0, scaleZ, 0, 0, 0, 0, 1], translate(-m.trunkX, -m.trunkY, -m.groundZ), up].reduce(mul);
  const matrix = new Array<number>(16);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) matrix[k * 4 + r] = rowMajor[r * 4 + k];
  return { targetId: t.id, assetId: asset.id, file: asset.file, placeholder: !!asset.placeholder, matrix, scaleXY, scaleZ, yawDeg, heightClamped: Math.abs(scaleZ - wantZ) > 1e-6 * wantZ, heightM: m.height * scaleZ };
}

/** Apply a placement matrix to a point in the model's own coordinates. */
export function applyPlacement(matrix: number[], p: [number, number, number]): [number, number, number] {
  return [0, 1, 2].map(r => matrix[r] * p[0] + matrix[4 + r] * p[1] + matrix[8 + r] * p[2] + matrix[12 + r]) as [number, number, number];
}
