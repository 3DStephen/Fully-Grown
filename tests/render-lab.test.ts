// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Input checks of the render lab's review server (scripts/render-lab). The server itself is tested by hand.
import { describe, expect, it } from 'vitest';
import { isImageFile, isLocalHost, isLocalOrigin, isPlantId, parseProviderId, speciesIds } from '../scripts/render-lab/lib';

describe('render lab input checks', () => {
  it('accepts species ids and rejects anything that could leave out/', () => {
    expect(isPlantId('reed_avocado')).toBe(true);
    for (const bad of ['../x', '..', 'a/b', 'a\\b', '', 'Reed_Avocado', 'x.y', '%2e%2e', null, undefined, 42]) expect(isPlantId(bad)).toBe(false);
  });

  it("accepts only the lab's own image names", () => {
    for (const ok of ['r3-gemini.png', 'r12-bfl-2.png']) expect(isImageFile(ok)).toBe(true);
    for (const bad of ['../state.json', 'r3-gemini.json', 'state.png', 'r3-gemini.png/..', '..%2fr1-bfl.png', '../../r1-bfl.png', '', null])
      expect(isImageFile(bad)).toBe(false);
  });

  it('refuses a service name it does not know, by name', () => {
    expect(parseProviderId('bfl')).toBe('bfl');
    expect(() => parseProviderId('bfi')).toThrow(/unknown service "bfi".*gemini, openai, bfl/);
    expect(() => parseProviderId('')).toThrow(/unknown service/);
  });

  it('image names use only the known services', () => {
    expect(isImageFile('r3-midjourney.png')).toBe(false);
    expect(isImageFile('r3-openai-2.png')).toBe(true);
  });

  it('knows every built-in species, and every id is a valid plant id', () => {
    expect(speciesIds()).toContain('reed_avocado');
    expect(speciesIds().every(isPlantId)).toBe(true);
  });

  it('answers only requests addressed to this computer, from its own page', () => {
    for (const ok of ['127.0.0.1:7788', 'localhost:7788', 'LOCALHOST:7788']) expect(isLocalHost(ok)).toBe(true);
    for (const bad of ['evil.example:7788', '127.0.0.1:80', '192.168.1.5:7788', '', undefined]) expect(isLocalHost(bad)).toBe(false);
    for (const ok of [undefined, 'http://127.0.0.1:7788', 'http://localhost:7788']) expect(isLocalOrigin(ok)).toBe(true);
    for (const bad of ['https://evil.example', 'http://localhost:5173', 'null', '']) expect(isLocalOrigin(bad)).toBe(false);
  });
});
