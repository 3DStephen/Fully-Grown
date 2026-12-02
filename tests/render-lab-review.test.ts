// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The render lab's review server answers bad requests correctly (scripts/render-lab/review.ts).
// The handler runs on a throwaway port with stand-ins for the services and for the keys, so no test can reach a paid service,
// whatever is in scripts/render-lab/.env.
import { createServer, request, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handler } from '../scripts/render-lab/review';

let server: Server, port: number;
const calls: unknown[] = [];
let env: Record<string, string | undefined> = {};

beforeAll(async () => {
  const generate = (async (o: unknown) => { calls.push(o); return []; }) as any;
  server = createServer(handler({ generate, env: () => env }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** Raw request, because fetch won't let a test set the Host header. */
function send(method: string, path: string, opts: { host?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = request({ port, host: '127.0.0.1', method, path, headers: { Host: opts.host ?? `127.0.0.1:7788`, ...opts.headers } }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (c) => (text += c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject); req.end(opts.body);
  });
}
const json = { 'Content-Type': 'application/json' };
const gen = (body: unknown, extra: Record<string, string> = {}) => send('POST', '/api/generate', { headers: { ...json, ...extra }, body: JSON.stringify(body) });

describe('render lab review server', () => {
  it('403: a Host that is not this computer, and a POST from another site', async () => {
    expect((await send('GET', '/api/state', { host: 'evil.example:7788' })).status).toBe(403);
    expect((await gen({ plant: 'reed_avocado' }, { Origin: 'https://evil.example' })).status).toBe(403);
  });
  it('405: a method other than GET and POST', async () => {
    expect((await send('DELETE', '/api/state')).status).toBe(405);
  });
  it('415: a POST that is not JSON', async () => {
    expect((await send('POST', '/api/generate', { headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status).toBe(415);
  });
  it('413: a body over the limit', async () => {
    expect((await send('POST', '/api/state', { headers: json, body: JSON.stringify({ plant: 'x'.repeat(70 * 1024) }) })).status).toBe(413);
  });
  it('400: bad JSON, an unknown plant, an unknown service', async () => {
    expect((await send('POST', '/api/state', { headers: json, body: '{nope' })).status).toBe(400);
    expect((await gen({ plant: 'not_a_plant' })).status).toBe(400);
    env = { GEMINI_API_KEY: 'test' };
    expect((await gen({ plant: 'reed_avocado', provider: 'midjourney' })).status).toBe(400);
  });
  it('400 with the reason when none of the chosen services has a key, and nothing is generated', async () => {
    env = { OPENAI_API_KEY: 'test' };
    const r = await gen({ plant: 'reed_avocado', provider: 'bfl' });
    expect(r.status).toBe(400);
    expect(r.text).toMatch(/No key for bfl.*\.env/);
    env = {};
    expect((await gen({ plant: 'reed_avocado' })).status).toBe(400);
    expect(calls).toEqual([]);
  });
});
