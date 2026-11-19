// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Render services behind one interface. A service says what it can take (capabilities); lower() translates a packet
// into that, and records everything that was lost in translation so the result can say so.
//
// Three families exist today (see the plan, "Render services"):
//   A  instruction editors: one prompt + pictures, strong plant knowledge, no hard layout control, mostly no mask
//   B  control-conditioned diffusion: depth / segmentation / mask inputs, strict layout, weaker plant knowledge
//   C  A and B chained
// Nothing here talks to the network. The only provider in the repo is providers/mock.ts.
import type { CompiledPrompt, LoweredRequest, ProviderCapabilities, Raster, RenderPacket, RenderProvider, RenderStage } from './types';

/** Largest size with the same proportions whose long side fits. */
export function fitLongSide(w: number, h: number, maxLong: number): { width: number; height: number } {
  const k = Math.min(1, maxLong / Math.max(w, h));
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

/** Trust (white = keep) -> a repaint mask (white = repaint), hard-edged at one half. */
export function repaintMask(trust: Raster, soft: boolean): Raster {
  const out = new Uint8ClampedArray(trust.data.length);
  for (let i = 0; i < out.length; i += 4) {
    const g = soft ? 255 - trust.data[i] : trust.data[i] >= 128 ? 0 : 255;
    out[i] = out[i + 1] = out[i + 2] = g; out[i + 3] = 255;
  }
  return { width: trust.width, height: trust.height, data: out };
}

export function lower(packet: RenderPacket, prompt: CompiledPrompt, caps: ProviderCapabilities, stage: RenderStage = 'plants', seed?: number): LoweredRequest {
  const p = packet.passes, images: LoweredRequest['images'] = [], degraded: string[] = [];
  const add = (role: LoweredRequest['images'][number]['role'], pass: keyof typeof p) => { const raster = p[pass]; if (raster) images.push({ role, pass, raster }); return !!raster; };

  // the picture to start from: the place as it is, or the app's own 3D view when there is no photo or scan
  const start = stage === 'plate' || packet.manifest.baseSource !== 'primitive' ? (p.base ? 'base' : 'beauty') : (p.beauty ? 'beauty' : 'base');
  if (!caps.baseImage) degraded.push('This service starts from text only: it cannot keep the real site, and layout depends on the control images alone.');
  else if (!add('base', start)) degraded.push('No base image was rendered.');

  if (p.trust) {
    if (caps.mask === 'none') {
      if (!add('annotation', 'annotation')) degraded.push('This service takes no mask and no annotated picture was rendered: it decides by itself what to change.');
      else degraded.push('This service takes no mask: it gets a picture with numbered outlines instead. Kept areas are restored afterwards.');
    } else {
      images.push({ role: 'mask', pass: 'trust', raster: repaintMask(p.trust, caps.mask === 'soft') });
      if (caps.mask === 'binary') degraded.push('This service takes an all-or-nothing mask: "clean up, do not reinvent" areas are either kept as they are or fully repainted.');
    }
  }

  for (const [kind, pass] of [['depth', 'depth'], ['normal', 'normal'], ['semantic', 'semantic']] as const) {
    if (!p[pass]) continue;
    if (caps.controls.includes(kind)) add(`control.${kind}`, pass);
    else if (kind === 'depth') degraded.push('This service takes no depth image: object positions and sizes rely on the base picture and the prompt.');
  }

  let text = prompt.text;
  if (text.length > caps.maxPromptChars) { text = text.slice(0, caps.maxPromptChars); degraded.push('The description was cut to fit this service.'); }
  if (Math.max(packet.shot.widthPx, packet.shot.heightPx) > caps.maxLongSidePx) degraded.push(`This service renders at most ${caps.maxLongSidePx} px on the long side: the picture is rendered smaller and enlarged.`);
  return { stage, images, prompt: text, negative: prompt.negative, regions: caps.regionalPrompts ? prompt.regions : [], seed: caps.seed ? seed : undefined, degraded };
}

const registry = new Map<string, RenderProvider>();
export const registerProvider = (p: RenderProvider) => { registry.set(p.id, p); };
export const getProvider = (id: string) => registry.get(id);
export const listProviders = () => [...registry.values()];
