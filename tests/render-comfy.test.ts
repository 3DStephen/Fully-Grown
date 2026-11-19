// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { AI_DEFAULTS, ComfyClient, SAVE_NODE, buildGraph, graphClasses, passPrompt, buildManifest, standingPose, suggestSettings } from '../src/lib/render';
import type { AiSettings, Shot } from '../src/lib/render';
import { addPlant, lot } from './helpers';

const s: AiSettings = { ...AI_DEFAULTS, checkpoint: 'sd_xl_base_1.0.safetensors', positive: 'a garden', negative: 'cartoon' };

describe('the AI pass graph', () => {
  it('redraws the uploaded picture lightly with the chosen model and seed', () => {
    const g = buildGraph({ image: 'garden_a.png', settings: { ...s, strength: 0.35, seed: 7 } });
    expect(g.picture.inputs.image).toBe('garden_a.png'); expect(g.model.inputs.ckpt_name).toBe(s.checkpoint);
    expect(g.sample.inputs).toMatchObject({ denoise: 0.35, seed: 7, latent_image: ['encode', 0], positive: ['positive', 0], negative: ['negative', 0] });
    expect(g[SAVE_NODE].class_type).toBe('SaveImage');
    expect(graphClasses(g)).toEqual(['CLIPTextEncode', 'CheckpointLoaderSimple', 'KSampler', 'LoadImage', 'SaveImage', 'VAEDecode', 'VAEEncode']);   // built-in steps only
    expect(() => buildGraph({ image: 'a.png', settings: { ...s, checkpoint: '' } })).toThrow(/Choose a model/);
  });
  it('structure lock: outlines of the same picture steer both prompts', () => {
    const g = buildGraph({ image: 'a.png', settings: { ...s, controlnet: 'canny.safetensors', controlStrength: 0.6 } });
    expect(g.outlines).toMatchObject({ class_type: 'Canny', inputs: { image: ['picture', 0] } });
    expect(g.lock.inputs).toMatchObject({ control_net: ['lockModel', 0], image: ['outlines', 0], strength: 0.6 });
    expect(g.sample.inputs.positive).toEqual(['lock', 0]); expect(g.sample.inputs.negative).toEqual(['lock', 1]);
    expect(buildGraph({ image: 'a.png', settings: { ...s, controlnet: 'canny.safetensors', controlStrength: 0 } }).lock).toBeUndefined();
  });
  it('a repair only redraws under the mask', () => {
    const g = buildGraph({ image: 'part.png', mask: 'mask.png', settings: s });
    expect(g.mask).toMatchObject({ class_type: 'ImageToMask', inputs: { channel: 'red' } });
    expect(g.sample.inputs.latent_image).toEqual(['masked', 0]); expect(g.masked.inputs.samples).toEqual(['encode', 0]);
  });
  it('suggests gentler settings for turbo and Flux-type models', () => {
    expect(suggestSettings('sd_xl_base_1.0.safetensors').cfg).toBe(5);
    expect(suggestSettings('flux1-dev-fp8.safetensors')).toMatchObject({ cfg: 1, sampler: 'euler' });
    expect(suggestSettings('sdxl_lightning_8step.safetensors').steps).toBe(8);
  });
  it('the suggested words name the view, the light and the plants, with no sizes', () => {
    const p = lot(30, 40); addPlant(p, 'reed_avocado', { x: 10, y: 20 }); addPlant(p, 'reed_avocado', { x: 16, y: 22 }); addPlant(p, 'white_madeira_fig', { x: 20, y: 18 });
    const shot: Shot = { id: 's', label: '', kind: 'standing', widthPx: 640, heightPx: 480, when: { date: '2026-07-15', minutes: 720 }, pose: standingPose({ x: 15, y: 2 }, { x: 15, y: 20 }, null) };
    const t = passPrompt(buildManifest({ project: p, shot, ground: null, baseSource: 'primitive' }));
    expect(t.positive).toMatch(/eye level/); expect(t.positive).toMatch(/reed avocado trees/); expect(t.positive).toMatch(/white madeira fig tree/);
    expect(t.positive).not.toMatch(/\d/); expect(t.negative).toMatch(/3d render/);
  });
});

describe('talking to ComfyUI', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  it('reports the models found, in both list formats ComfyUI has used', async () => {
    const fake = (async (url: string) => {
      if (url.endsWith('/object_info/CheckpointLoaderSimple')) return json({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['a.safetensors', 'b.safetensors'], {}] } } } });
      if (url.endsWith('/object_info/ControlNetLoader')) return json({ ControlNetLoader: { input: { required: { control_net_name: ['COMBO', { options: ['canny.safetensors'] }] } } } });
      if (url.endsWith('/object_info/KSampler')) return json({ KSampler: { input: { required: { sampler_name: [['euler', 'dpmpp_2m']], scheduler: [['karras']] } } } });
      return json({ devices: [{ name: 'cuda:0 NVIDIA GeForce RTX 5080 Laptop GPU' }] });
    }) as unknown as typeof fetch;
    const st = await new ComfyClient('/comfy', fake).status();
    expect(st).toMatchObject({ ok: true, checkpoints: ['a.safetensors', 'b.safetensors'], controlnets: ['canny.safetensors'], samplers: ['euler', 'dpmpp_2m'] });
    expect(st.gpu).toMatch(/5080/); expect(st.message).toMatch(/2 models, 1 structure lock\./);
  });
  it('says so plainly when ComfyUI is not running, and never throws', async () => {
    const st = await new ComfyClient('/comfy', (async () => new Response('', { status: 502 })) as unknown as typeof fetch).status();
    expect(st.ok).toBe(false); expect(st.message).toMatch(/not answering/);
  });
  it('queues a graph, waits for it, and fetches the saved picture', async () => {
    const calls: string[] = []; let polls = 0;
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/prompt')) return json({ prompt_id: 'job1', node_errors: {} });
      if (url.endsWith('/history/job1')) return json(++polls < 2 ? {} : { job1: { status: { status_str: 'success' }, outputs: { [SAVE_NODE]: { images: [{ filename: 'garden_00001_.png', subfolder: '', type: 'output' }] } } } });
      if (url.includes('/view?')) return new Response(new Blob(['png']), { status: 200 });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const seen: string[] = [];
    const blob = await new ComfyClient('/comfy', fake).run(buildGraph({ image: 'a.png', settings: s }), t => seen.push(t));
    expect(await blob.text()).toBe('png'); expect(seen.length).toBe(1);
    expect(calls[0]).toBe('POST /comfy/prompt'); expect(calls.at(-1)).toBe('GET /comfy/view?filename=garden_00001_.png&subfolder=&type=output');
  }, 10_000);
  it('passes on ComfyUI’s own complaint when it refuses or fails a job', async () => {
    const refuse = (async () => json({ error: { message: 'Prompt outputs failed validation' }, node_errors: { model: 'ckpt_name not in list' } }, 400)) as unknown as typeof fetch;
    await expect(new ComfyClient('/comfy', refuse).run(buildGraph({ image: 'a.png', settings: s }))).rejects.toThrow(/400.*ckpt_name/);
    const failing = (async (url: string) => (url.endsWith('/prompt') ? json({ prompt_id: 'j' }) : json({ j: { status: { status_str: 'error', messages: [['execution_error', { exception_message: 'CUDA out of memory' }]] } } }))) as unknown as typeof fetch;
    await expect(new ComfyClient('/comfy', failing).run(buildGraph({ image: 'a.png', settings: s }))).rejects.toThrow(/out of memory/);
  }, 10_000);
});
