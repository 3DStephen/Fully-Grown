// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The render lab skips services without a key before it creates a run (scripts/render-lab/generate.ts).
import { describe, expect, it } from 'vitest';
import { generate, splitByKey } from '../scripts/render-lab/generate';

const cfg = { gemini: { envKey: 'GEMINI_API_KEY' }, openai: { envKey: 'OPENAI_API_KEY' }, bfl: { envKey: 'BFL_API_KEY' } };

describe('render lab keys', () => {
  it('runs only the services that have a key', () => {
    expect(splitByKey(['gemini', 'openai', 'bfl'], { OPENAI_API_KEY: 'k' }, cfg)).toEqual({ ready: ['openai'], missing: ['gemini', 'bfl'] });
  });
  it('treats an empty key as missing', () => {
    expect(splitByKey(['bfl'], { BFL_API_KEY: '' }, cfg)).toEqual({ ready: [], missing: ['bfl'] });
  });
});

describe('render lab generate()', () => {
  it('checks sharp before any service is called, keeping sharp\'s own message', async () => {
    const called: string[] = [];
    const never = async () => { called.push('called'); throw new Error('a paid service was called'); };
    const services = { gemini: never, openai: never, bfl: never };
    const env = { GEMINI_API_KEY: 'test', OPENAI_API_KEY: 'test', BFL_API_KEY: 'test' };   // fake keys: the services are stand-ins
    const importSharp = async () => { throw new Error('Cannot find module sharp-linux-x64'); };
    await expect(generate({ plants: ['reed_avocado'], services, env, importSharp, log: () => {} })).rejects.toThrow(/sharp could not be loaded.*Cannot find module sharp-linux-x64/);
    expect(called).toEqual([]);
  });

  it('says so when no service has a key, without calling anything', async () => {
    await expect(generate({ plants: ['reed_avocado'], env: {}, importSharp: async () => ({}) as any, services: {} as any, log: () => {} })).rejects.toThrow(/No service has a key/);
  });
});
