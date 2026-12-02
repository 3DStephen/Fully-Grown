// The render lab skips services without a key before it creates a run (scripts/render-lab/generate.ts).
import { describe, expect, it } from 'vitest';
import { splitByKey } from '../scripts/render-lab/generate';

const cfg = { gemini: { envKey: 'GEMINI_API_KEY' }, openai: { envKey: 'OPENAI_API_KEY' }, bfl: { envKey: 'BFL_API_KEY' } };

describe('render lab keys', () => {
  it('runs only the services that have a key', () => {
    expect(splitByKey(['gemini', 'openai', 'bfl'], { OPENAI_API_KEY: 'k' }, cfg)).toEqual({ ready: ['openai'], missing: ['gemini', 'bfl'] });
  });
  it('treats an empty key as missing', () => {
    expect(splitByKey(['bfl'], { BFL_API_KEY: '' }, cfg)).toEqual({ ready: [], missing: ['bfl'] });
  });
});
