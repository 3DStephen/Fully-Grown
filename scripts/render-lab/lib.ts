// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Shared pieces of the render lab: paths, keys, prompt building, per-plant state, image normalizing.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = dirname(fileURLToPath(import.meta.url));
export const root = join(here, '..', '..');
export const outDir = join(here, 'out');
export const PROVIDERS = ['gemini', 'openai', 'bfl'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export interface Style {
  version: number; widthPx: number; heightPx: number;
  preamble: string; view: string; light: string; background: string; season: string; finish: string; negative: string;
}
export interface RenderMeta {
  file: string; plant: string; provider: ProviderId; model: string; run: number;
  prompt: string; subject: string; styleVersion: number; seed: number | null; referenceImage: string | null;
  estCostUsd: number; seconds: number; madeAt: string; error?: string;
}
export interface PlantState {
  subject: string;                 // the plant description part of the prompt (editable in the review page)
  favorite: string | null;         // file name of the chosen image
  notes: Record<string, string>;   // per file
  scores: Record<string, { species?: number; clean?: number; splat?: number }>;  // per file, 1-5
}

export function loadEnv(): Record<string, string> {
  const p = join(here, '.env');
  const env: Record<string, string> = { ...process.env } as any;
  if (existsSync(p)) for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) env[m[1]] = m[2];
  }
  return env;
}
export const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
export const loadStyle = (): Style => readJson(join(here, 'style.json'));
export const loadProviders = () => readJson(join(here, 'providers.json'));

const m2ft = (m: number) => Math.round(m / 0.3048);
const cm2in = (cm: number) => Math.round(cm / 2.54);

/** First-draft subject text for a species, from species.json (sizes) + species-visual.json (looks). */
export function defaultSubject(speciesId: string): string {
  const sp = (readJson(join(root, 'src/data/species.json')).species as any[]).find((s) => s.id === speciesId);
  const vis = (readJson(join(root, 'src/data/species-visual.json')).species as any[]).find((s) => s.speciesId === speciesId);
  if (!sp) throw new Error(`unknown species ${speciesId}`);
  const spread = sp.defaultTargetSpreadM ?? 2, trunk = sp.trunkHeightM ?? 0.6;
  const height = trunk + spread * 1.05;                                   // same link as the app (config canopyHeightRatio)
  const parts = [`${sp.displayName}${vis?.botanicalName ? ` (${vis.botanicalName})` : ''}`];
  parts.push(`about ${m2ft(spread)} feet wide and ${m2ft(height)} feet tall`);
  if (vis?.maintainedForm) parts.push(vis.maintainedForm.replace(/^Kept small it is/, 'a mature plant kept compact by yearly pruning:'));
  else if (vis?.form) parts.push(vis.form);
  if (trunk > 0.3) parts.push(`trunk clear of branches for the first ${m2ft(trunk)} feet`);
  if (vis?.foliage) parts.push(vis.foliage + (vis.leafLengthCm ? ` Leaves ${cm2in(vis.leafLengthCm[0])} to ${cm2in(vis.leafLengthCm[1])} inches long.` : ''));
  if (vis?.bark) parts.push(`Bark: ${vis.bark}`);
  if (vis?.fruit?.look) parts.push(`A realistic amount of fruit: ${vis.fruit.look}, partly hidden by leaves`);
  if (vis?.avoid?.length) parts.push(`Not: ${vis.avoid.join('; ')}`);
  return parts.map((t) => t[0].toUpperCase() + t.slice(1)).join('. ').replace(/\.\./g, '.') + '.';
}

export function buildPrompt(style: Style, subject: string): string {
  const i = subject.indexOf('. ');                      // first sentence of the subject = the plant name for the preamble
  const name = (i < 0 ? subject : subject.slice(0, i)).replace(/\.$/, ''), rest = i < 0 ? '' : subject.slice(i + 2);
  return [style.preamble.replace('{plant}', name), rest, style.view, style.light, style.background,
    style.season, style.finish, style.negative].filter(Boolean).join(' ');
}

/** Plant ids are species ids: lower-case letters, digits and underscores. Anything else could reach outside out/. */
export const isPlantId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9_]+$/.test(s);
/** The only image names the lab writes: r<run>-<service>[-<n>].png */
const IMAGE_NAME = new RegExp(`^r\\d+-(${PROVIDERS.join('|')})(-\\d+)?\\.png$`);
export const isImageFile = (s: unknown): s is string => typeof s === 'string' && IMAGE_NAME.test(s);

/** A service name from the command line; a typo is refused by name instead of silently running nothing or everything. */
export function parseProviderId(s: string): ProviderId {
  if (!(PROVIDERS as readonly string[]).includes(s)) throw new Error(`unknown service "${s}": use ${PROVIDERS.join(', ')}`);
  return s as ProviderId;
}
export const speciesIds = (): string[] => (readJson(join(root, 'src/data/species.json')).species as any[]).map((s) => s.id);

/** The review page answers only requests addressed to this computer (no DNS rebinding) and made by its own page. */
export const REVIEW_PORT = 7788;
const LOCAL_HOSTS = [`127.0.0.1:${REVIEW_PORT}`, `localhost:${REVIEW_PORT}`];
export const isLocalHost = (host: unknown) => typeof host === 'string' && LOCAL_HOSTS.includes(host.toLowerCase());
export const isLocalOrigin = (origin: unknown) =>
  origin === undefined || (typeof origin === 'string' && LOCAL_HOSTS.some((h) => origin.toLowerCase() === `http://${h}`));

export function plantDir(plant: string) {
  if (!isPlantId(plant)) throw new Error(`invalid plant id ${JSON.stringify(plant)}`);
  const d = join(outDir, plant); mkdirSync(d, { recursive: true }); return d;
}
export function loadState(plant: string): PlantState {
  const p = join(plantDir(plant), 'state.json');
  return existsSync(p) ? readJson(p) : { subject: defaultSubject(plant), favorite: null, notes: {}, scores: {} };
}
export function saveState(plant: string, s: PlantState) { writeFileSync(join(plantDir(plant), 'state.json'), JSON.stringify(s, null, 2)); }
export function listMeta(plant: string): RenderMeta[] {
  return readdirSync(plantDir(plant)).filter((f) => /^r\d+-.*\.json$/.test(f)).map((f) => readJson(join(plantDir(plant), f)))
    .sort((a, b) => a.run - b.run || a.provider.localeCompare(b.provider));
}
export function nextRun(plant: string): number { return listMeta(plant).reduce((m, x) => Math.max(m, x.run), 0) + 1; }
/** Only folders named for a known species: a mistyped folder in out/ can't break the review page. */
export function listPlants(known: readonly string[] = speciesIds()): string[] {
  return existsSync(outDir) ? readdirSync(outDir, { withFileTypes: true }).filter((d) => d.isDirectory() && known.includes(d.name)).map((d) => d.name) : [];
}

/** Every service returns slightly different files; force one size and PNG so the splat step sees identical input. */
const importSharp = () => import('sharp');
export type SharpModule = Awaited<ReturnType<typeof importSharp>>;
/** Loads sharp, keeping its own error (a missing package and a broken native build need different fixes). */
export async function loadSharp(load: () => Promise<SharpModule> = importSharp): Promise<SharpModule> {
  try { return await load(); }
  catch (e: any) { throw new Error(`sharp could not be loaded: ${String(e?.message ?? e)}. Run npm install; sharp gives every service the same size and format.`); }
}
export async function normalize(bytes: Uint8Array, style: Style, sharp?: SharpModule): Promise<Uint8Array> {
  // No fallback: a set of mixed sizes and formats would defeat the point of the lab.
  const mod = sharp ?? await loadSharp();
  return new Uint8Array(await mod.default(bytes).resize(style.widthPx, style.heightPx, { fit: 'cover' }).png().toBuffer());
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
