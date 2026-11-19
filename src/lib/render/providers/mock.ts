// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// A stand-in render service: no network, no AI. It returns the starting picture with the "repaint" areas tinted, so
// the whole pipeline (packet -> lowering -> result -> kept pixels restored -> checks -> stored picture) and the UI can
// be built and tested before any real service is chosen. `drift` simulates a service that also disturbs kept areas.
import type { LoweredRequest, ProviderCapabilities, ProviderResult, RenderProvider } from '../types';

export const MOCK_CAPABILITIES: ProviderCapabilities = {
  baseImage: true, mask: 'soft', controls: ['depth', 'semantic'], regionalPrompts: true, referenceImages: 0, seed: true, maxLongSidePx: 4096, maxPromptChars: 20000,
};

export function mockProvider(caps: Partial<ProviderCapabilities> = {}, opts: { drift?: number } = {}): RenderProvider & { last: LoweredRequest | null } {
  const provider = {
    id: 'mock', label: 'Preview only (no AI)', remote: false,
    capabilities: { ...MOCK_CAPABILITIES, ...caps },
    last: null as LoweredRequest | null,
    async render(req: LoweredRequest): Promise<ProviderResult> {
      provider.last = req;
      const base = req.images.find(i => i.role === 'base')?.raster;
      if (!base) throw new Error('mock provider needs a base image');
      const mask = req.images.find(i => i.role === 'mask')?.raster;
      const out = new Uint8ClampedArray(base.data), drift = opts.drift ?? 0;
      for (let i = 0; i < out.length; i += 4) {
        const k = mask ? mask.data[i] / 255 : 1;                 // 1 = repaint
        out[i] = base.data[i] * (1 - k) + 96 * k + drift;         // a flat leaf green where the plan adds things
        out[i + 1] = base.data[i + 1] * (1 - k) + 140 * k + drift;
        out[i + 2] = base.data[i + 2] * (1 - k) + 72 * k + drift;
      }
      return { image: { width: base.width, height: base.height, data: out }, model: 'mock-1', seed: req.seed, costUsd: 0, notes: ['Preview only: no render service was called.'] };
    },
  };
  return provider;
}
