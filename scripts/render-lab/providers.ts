// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// One adapter per image service. Each takes the same request and returns PNG/JPEG bytes.
// Verified against the vendors' docs on 2026-11-16; request shapes change, so check providers.json first when one fails.
import { readFileSync } from 'node:fs';
import { ProviderId, loadProviders, sleep } from './lib';

export interface GenRequest { prompt: string; width: number; height: number; seed?: number; referenceImage?: string }
export interface GenResult { bytes: Uint8Array; model: string; seed: number | null }

const b64 = (path: string) => readFileSync(path).toString('base64');
const mime = (path: string) => (/\.jpe?g$/i.test(path) ? 'image/jpeg' : 'image/png');

async function postJson(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

// Google: generateContent with image output. Reference images go in as extra inlineData parts. No seed.
async function gemini(req: GenRequest, key: string): Promise<GenResult> {
  const { model } = loadProviders().gemini;
  const parts: any[] = [{ text: req.prompt }];
  if (req.referenceImage) parts.push({ inline_data: { mime_type: mime(req.referenceImage), data: b64(req.referenceImage) } });
  const data = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': key }, {
    contents: [{ parts }],
    generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1', imageSize: '1K' } },
  });
  const img = data.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data && !p.thought);
  if (!img) throw new Error('no image in response: ' + JSON.stringify(data).slice(0, 400));
  return { bytes: Buffer.from(img.inlineData.data, 'base64'), model, seed: null };
}

// OpenAI: /images/generations, or /images/edits when a reference image is given. Base64 back. No seed.
async function openai(req: GenRequest, key: string): Promise<GenResult> {
  const { model, quality } = loadProviders().openai;
  const size = `${req.width}x${req.height}`;
  const data = req.referenceImage
    ? await postJson('https://api.openai.com/v1/images/edits', { Authorization: `Bearer ${key}` }, {
        model, prompt: req.prompt, size, quality, output_format: 'png',
        images: [{ image_url: `data:${mime(req.referenceImage)};base64,${b64(req.referenceImage)}` }] })
    : await postJson('https://api.openai.com/v1/images/generations', { Authorization: `Bearer ${key}` }, {
        model, prompt: req.prompt, size, quality, output_format: 'png', n: 1 });
  return { bytes: Buffer.from(data.data[0].b64_json, 'base64'), model, seed: null };
}

// Black Forest Labs: POST then poll polling_url until status Ready; image at result.sample (URL, expires in 10 min).
async function bfl(req: GenRequest, key: string): Promise<GenResult> {
  const { endpoint } = loadProviders().bfl;
  const seed = req.seed ?? Math.floor(Math.random() * 2 ** 31);
  const body: any = { prompt: req.prompt, width: req.width, height: req.height, seed, output_format: 'png' };
  if (req.referenceImage) body.input_image = b64(req.referenceImage);   // editing input; unverified field name for this endpoint
  const sub = await postJson(`https://api.bfl.ai/v1/${endpoint}`, { 'x-key': key, accept: 'application/json' }, body);
  for (let i = 0; i < 240; i++) {
    await sleep(1000);
    const pr = await fetch(sub.polling_url, { headers: { 'x-key': key, accept: 'application/json' } });
    if (!pr.ok) throw new Error(`BFL: polling failed, HTTP ${pr.status}: ${(await pr.text()).slice(0, 400)}`);
    const poll = await pr.json();
    if (poll.status === 'Ready') {
      const img = await fetch(poll.result.sample);
      if (!img.ok) throw new Error(`BFL: image download failed, HTTP ${img.status} (the link expires after 10 minutes)`);
      return { bytes: new Uint8Array(await img.arrayBuffer()), model: endpoint, seed };
    }
    if (poll.status === 'Error' || poll.status === 'Failed') throw new Error('BFL: ' + JSON.stringify(poll).slice(0, 400));
  }
  throw new Error('BFL: timed out after 4 minutes');
}

export const providers: Record<ProviderId, (req: GenRequest, key: string) => Promise<GenResult>> = { gemini, openai, bfl };
