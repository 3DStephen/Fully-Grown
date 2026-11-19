// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The AI pass, run on this computer by ComfyUI (a free program that runs image models on your own graphics card).
// ComfyUI takes a "graph": a list of steps (load a model, load a picture, add noise and redraw, save). This file builds
// that graph for the one job the app needs: take the picture of the 3D view and redraw it lightly so it reads as a
// photo, without moving anything. It uses only ComfyUI's built-in steps, so no add-ons have to be installed.
//
//   strength (ComfyUI calls it "denoise")  0 = give the picture back unchanged ... 1 = ignore it and invent everything
//   structure lock (a "ControlNet")        optional second model that holds outlines in place while details are redrawn
//   seed                                   the random start; same picture + same settings + same seed = same result
//
// buildGraph() is pure and tested. ComfyClient talks to ComfyUI over HTTP (through the dev server, see vite.config.ts).
export interface AiSettings {
  checkpoint: string;
  /** '' = no structure lock. */
  controlnet: string;
  controlStrength: number;
  strength: number;
  steps: number; cfg: number;
  sampler: string; scheduler: string;
  seed: number;
  positive: string; negative: string;
}
export const AI_DEFAULTS: AiSettings = {
  checkpoint: '', controlnet: '', controlStrength: 0.6, strength: 0.4, steps: 24, cfg: 5, sampler: 'dpmpp_2m', scheduler: 'karras', seed: 1,
  positive: '', negative: '',
};
/** Settings a repair uses on top of the picture's own: stronger, because the point is to change that part. */
export const REPAIR_STRENGTH = 0.65;

export type ComfyNode = { class_type: string; inputs: Record<string, unknown> };
export type ComfyGraph = Record<string, ComfyNode>;
export interface GraphInput {
  /** Name ComfyUI gave the uploaded picture. */
  image: string;
  /** Uploaded mask (white = redraw); only that part changes. */
  mask?: string;
  settings: AiSettings;
  /** File name prefix for the result inside ComfyUI's output folder. */
  prefix?: string;
}
export const SAVE_NODE = 'save';

/** The graph for one pass. Node ids are words so an error from ComfyUI names the step. */
export function buildGraph(inp: GraphInput): ComfyGraph {
  const s = inp.settings;
  if (!s.checkpoint) throw new Error('Choose a model first.');
  const g: ComfyGraph = {
    model: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: s.checkpoint } },
    picture: { class_type: 'LoadImage', inputs: { image: inp.image } },
    encode: { class_type: 'VAEEncode', inputs: { pixels: ['picture', 0], vae: ['model', 2] } },
    positive: { class_type: 'CLIPTextEncode', inputs: { text: s.positive, clip: ['model', 1] } },
    negative: { class_type: 'CLIPTextEncode', inputs: { text: s.negative, clip: ['model', 1] } },
    sample: {
      class_type: 'KSampler',
      inputs: {
        model: ['model', 0], positive: ['positive', 0], negative: ['negative', 0], latent_image: ['encode', 0],
        seed: Math.max(0, Math.floor(s.seed)), steps: Math.max(1, Math.round(s.steps)), cfg: s.cfg, sampler_name: s.sampler, scheduler: s.scheduler,
        denoise: Math.min(1, Math.max(0.01, s.strength)),
      },
    },
    decode: { class_type: 'VAEDecode', inputs: { samples: ['sample', 0], vae: ['model', 2] } },
    [SAVE_NODE]: { class_type: 'SaveImage', inputs: { images: ['decode', 0], filename_prefix: inp.prefix ?? 'garden' } },
  };
  if (s.controlnet && s.controlStrength > 0) {
    g.lockModel = { class_type: 'ControlNetLoader', inputs: { control_net_name: s.controlnet } };
    g.outlines = { class_type: 'Canny', inputs: { image: ['picture', 0], low_threshold: 0.1, high_threshold: 0.3 } };
    g.lock = {
      class_type: 'ControlNetApplyAdvanced',
      inputs: { positive: ['positive', 0], negative: ['negative', 0], control_net: ['lockModel', 0], image: ['outlines', 0], strength: s.controlStrength, start_percent: 0, end_percent: 1, vae: ['model', 2] },
    };
    g.sample.inputs.positive = ['lock', 0]; g.sample.inputs.negative = ['lock', 1];
  }
  if (inp.mask) {
    g.maskPicture = { class_type: 'LoadImage', inputs: { image: inp.mask } };
    g.mask = { class_type: 'ImageToMask', inputs: { image: ['maskPicture', 0], channel: 'red' } };
    g.masked = { class_type: 'SetLatentNoiseMask', inputs: { samples: ['encode', 0], mask: ['mask', 0] } };
    g.sample.inputs.latent_image = ['masked', 0];
  }
  return g;
}
/** The ComfyUI steps a graph uses (to check they exist before running). */
export const graphClasses = (g: ComfyGraph) => [...new Set(Object.values(g).map(n => n.class_type))].sort();

export interface ComfyStatus { ok: boolean; message: string; checkpoints: string[]; controlnets: string[]; samplers: string[]; schedulers: string[]; gpu?: string }

type Fetch = typeof fetch;
const options = (info: unknown, cls: string, field: string): string[] => {
  const f = (info as Record<string, { input?: { required?: Record<string, unknown[]> } }>)?.[cls]?.input?.required?.[field];
  const first = Array.isArray(f) ? f[0] : undefined;
  if (Array.isArray(first)) return first.filter((x): x is string => typeof x === 'string');
  const o = Array.isArray(f) && typeof f[1] === 'object' && f[1] ? (f[1] as { options?: unknown }).options : undefined;   // newer ComfyUI: ["COMBO", { options: [...] }]
  return Array.isArray(o) ? o.filter((x): x is string => typeof x === 'string') : [];
};

export class ComfyClient {
  constructor(private base = '/comfy', private fetcher: Fetch = (...a) => fetch(...a)) {}
  private async json(path: string, init?: RequestInit): Promise<unknown> {
    const r = await this.fetcher(this.base + path, init);
    if (!r.ok) { let detail = ''; try { detail = JSON.stringify(await r.json()).slice(0, 600); } catch { /* not JSON */ } throw new Error(`ComfyUI answered ${r.status}${detail ? `: ${detail}` : ''}`); }
    return r.json();
  }
  /** Is ComfyUI running, and which models does it have? Never throws. */
  async status(): Promise<ComfyStatus> {
    const none: ComfyStatus = { ok: false, message: '', checkpoints: [], controlnets: [], samplers: [], schedulers: [] };
    try {
      const [ck, cn, ks, stats] = await Promise.all([
        this.json('/object_info/CheckpointLoaderSimple'), this.json('/object_info/ControlNetLoader'), this.json('/object_info/KSampler'), this.json('/system_stats').catch(() => null),
      ]);
      const checkpoints = options(ck, 'CheckpointLoaderSimple', 'ckpt_name'), controlnets = options(cn, 'ControlNetLoader', 'control_net_name');
      const gpu = (stats as { devices?: { name?: string }[] } | null)?.devices?.[0]?.name;
      return {
        ok: true, checkpoints, controlnets, gpu, samplers: options(ks, 'KSampler', 'sampler_name'), schedulers: options(ks, 'KSampler', 'scheduler'),
        message: checkpoints.length ? `Connected: ${checkpoints.length} model${checkpoints.length > 1 ? 's' : ''}, ${controlnets.length} structure lock${controlnets.length === 1 ? '' : 's'}.` : 'Connected, but ComfyUI has no model yet (put one in ComfyUI/models/checkpoints and press Check again).',
      };
    } catch (e) {
      return { ...none, message: `ComfyUI is not answering. Start it (run_nvidia_gpu.bat) and press Check again. (${e instanceof Error ? e.message : String(e)})` };
    }
  }
  /** Send a picture; returns the name to use in a graph. */
  async upload(blob: Blob, name: string): Promise<string> {
    const form = new FormData();
    form.append('image', blob, name); form.append('overwrite', 'true');
    const r = (await this.json('/upload/image', { method: 'POST', body: form })) as { name: string; subfolder?: string };
    return r.subfolder ? `${r.subfolder}/${r.name}` : r.name;
  }
  /** Run a graph and return the saved picture. `onProgress` gets a short status text while waiting. */
  async run(graph: ComfyGraph, onProgress?: (text: string) => void, signal?: AbortSignal): Promise<Blob> {
    const sent = (await this.json('/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: graph, client_id: 'landscaping-tool' }), signal })) as { prompt_id?: string; node_errors?: Record<string, unknown> };
    if (!sent.prompt_id) throw new Error(`ComfyUI refused the job: ${JSON.stringify(sent.node_errors ?? sent).slice(0, 600)}`);
    const started = Date.now();
    for (;;) {
      if (signal?.aborted) { await this.fetcher(this.base + '/interrupt', { method: 'POST' }).catch(() => {}); throw new Error('Stopped.'); }
      await new Promise(r => setTimeout(r, 700));
      const h = ((await this.json(`/history/${sent.prompt_id}`)) as Record<string, { outputs?: Record<string, { images?: { filename: string; subfolder: string; type: string }[] }>; status?: { status_str?: string; messages?: unknown[] } }>)[sent.prompt_id];
      const secs = Math.round((Date.now() - started) / 1000);
      if (!h) { onProgress?.(`Working… ${secs} s${secs < 90 ? '' : ' (the first run loads the model, which can take a few minutes)'}`); continue; }
      if (h.status?.status_str === 'error') throw new Error(`ComfyUI failed: ${JSON.stringify(h.status.messages?.slice(-1) ?? '').slice(0, 800)}`);
      const img = h.outputs?.[SAVE_NODE]?.images?.[0];
      if (!img) throw new Error('ComfyUI finished without a picture.');
      const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder, type: img.type });
      const r = await this.fetcher(`${this.base}/view?${q}`);
      if (!r.ok) throw new Error(`Could not fetch the result (${r.status}).`);
      return r.blob();
    }
  }
}

/** Does this model need the gentle settings of the "Flux" family? (No negative prompt, guidance 1.) Guessed from the
 *  file name; only used to suggest settings, never to block. */
export function suggestSettings(checkpoint: string): Partial<AiSettings> {
  const n = checkpoint.toLowerCase();
  if (/flux|z[-_]?image|qwen/.test(n)) return { cfg: 1, sampler: 'euler', scheduler: 'simple', steps: /schnell|turbo|distill/.test(n) ? 8 : 20 };
  if (/turbo|lightning|hyper|dmd|lcm/.test(n)) return { cfg: 1.5, sampler: 'euler_ancestral', scheduler: 'sgm_uniform', steps: 8 };
  return { cfg: 5, sampler: 'dpmpp_2m', scheduler: 'karras', steps: 24 };
}
