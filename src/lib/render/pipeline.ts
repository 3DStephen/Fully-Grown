// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// One render, start to finish. Everything that needs a browser (drawing the guide passes with three.js, encoding
// images) or a network (the render service) is passed in, so this file stays testable in Node.
//
//   shot -> manifest (plan only) -> guide passes (3D view) -> manifest tightened by the ID pass -> trust map
//        -> prompt -> lowered to the service -> service -> kept pixels restored -> checks -> outcome
import type { Project, SpeciesMap } from '../../types';
import type { Ground } from '../ground';
import type { StylePresetId } from './config';
import { idLevelsFor } from './ids';
import { buildManifest, idIndexMap, refineWithIdPass } from './manifest';
import { compilePrompt } from './prompt';
import { lower } from './provider';
import { keptPixelDrift } from './qa';
import { buildTrustRaster, composite, type PixelClass } from './trust';
import type { BaseSource, GuidePasses, Raster, RenderManifest, RenderOutcome, RenderPacket, RenderProvider, RenderStage, Shot } from './types';
import type { VisualMap } from './visual';

export interface PipelineInput {
  project: Project; shot: Shot; ground: Ground | null; baseSource: BaseSource;
  species?: SpeciesMap; visuals?: VisualMap;
  style?: StylePresetId; stage?: RenderStage; seed?: number;
}
export interface PipelineDeps {
  /** Draws the guide passes for a shot (guides.three.ts in the app; a fake in tests). */
  renderGuides(shot: Shot, manifest: RenderManifest): Promise<GuidePasses>;
  provider: RenderProvider;
  now?: () => Date;
}

/** What each ID-pass index is, for the trust map. */
export function pixelClasses(project: Project): PixelClass[] {
  const ids = idIndexMap(project), out: PixelClass[] = new Array(ids.size).fill('none');
  for (const s of project.structures) out[ids.get(s.id)!] = 'structure';
  for (const a of [...project.areas, ...project.paths]) out[ids.get(a.id)!] = 'surface';
  for (const t of project.trellises) out[ids.get(t.id)!] = 'vine';
  for (const p of project.plants) out[ids.get(p.id)!] = p.ignoreRules ? 'plant.existing' : 'plant.new';
  return out;
}

/** FNV-1a over the manifest text and every pass's pixels: changes when anything a service would see changes. */
export function packetHash(manifest: RenderManifest, passes: GuidePasses, style: string): string {
  let h = 0x811c9dc5;
  const byte = (b: number) => { h ^= b; h = Math.imul(h, 0x01000193); };
  const text = JSON.stringify(manifest) + style;
  for (let i = 0; i < text.length; i++) byte(text.charCodeAt(i) & 0xff);
  for (const name of Object.keys(passes).sort()) {
    const r = passes[name as keyof GuidePasses] as Raster;
    for (let i = 0; i < name.length; i++) byte(name.charCodeAt(i));
    for (let i = 0; i < r.data.length; i++) byte(r.data[i]);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export async function renderShot(inp: PipelineInput, deps: PipelineDeps, signal?: AbortSignal): Promise<RenderOutcome> {
  const stage = inp.stage ?? 'plants', style = inp.style ?? 'documentary';
  const levels = idLevelsFor(idIndexMap(inp.project).size);
  let manifest = buildManifest(inp);
  const passes = { ...(await deps.renderGuides(inp.shot, manifest)) };
  if (passes.instanceId) {
    manifest = refineWithIdPass(manifest, passes.instanceId, levels);
    passes.trust ??= buildTrustRaster(passes.instanceId, pixelClasses(inp.project), inp.baseSource, stage, levels);
  }
  const caps = deps.provider.capabilities;
  const prompt = compilePrompt(manifest, { style, maxChars: caps.maxPromptChars });
  const packet: RenderPacket = { shot: inp.shot, manifest, passes, style, hash: packetHash(manifest, passes, style) };
  const req = lower(packet, prompt, caps, stage, inp.seed);
  const res = await deps.provider.render(req, signal);

  const start = req.images.find(i => i.role === 'base')?.raster;
  const sameSize = !!start && !!passes.trust && start.width === res.image.width && start.height === res.image.height && passes.trust.width === start.width;
  const findings = sameSize ? [keptPixelDrift(start!, res.image, passes.trust!)] : [];
  if (prompt.summarized) findings.push({ check: 'plant-present', severity: 'info', message: `${prompt.summarized} small or distant plants were described as a group, not one by one.`, value: prompt.summarized });
  return {
    image: sameSize ? composite(start!, res.image, passes.trust!) : res.image,
    packetHash: packet.hash, provider: deps.provider.id, model: res.model, seed: res.seed, costUsd: res.costUsd,
    degraded: [...req.degraded, ...res.notes], findings, createdAt: (deps.now?.() ?? new Date()).toISOString(),
  };
}
