// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The picture studio: every picture made with "Create a Picture", with the tools to turn it into a photo and to
// judge the result. Left: the pictures. Middle: the picture, with a before/after slider. Right: the AI pass (run on
// this computer by ComfyUI), repair by region, and light adjustments that need no new render.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { AI_DEFAULTS, ComfyClient, REPAIR_STRENGTH, buildGraph, suggestSettings, type AiSettings, type ComfyStatus } from '../lib/render/comfy';
import { adjust, wipe, type Adjustment } from '../lib/render/layers';
import { applyRepair, buildRepair } from '../lib/render/repair';
import { clearAi, deletePicture, listPictures, loadLayer, savePicture, type StoredLayer, type StoredPicture } from '../lib/render/pictureStore';
import type { Raster, ScreenBox } from '../lib/render/types';
import { Row, Section, Toggle } from './inputs';

const SETTINGS_KEY = 'landscaping-tool:ai-settings';
const loadSettings = (): AiSettings => { try { return { ...AI_DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') }; } catch { return AI_DEFAULTS; } };

// ---------- pixels ----------
export async function blobToRaster(blob: Blob, width?: number, height?: number): Promise<Raster> {
  const bmp = await createImageBitmap(blob), w = width ?? bmp.width, h = height ?? bmp.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 0, 0, w, h); bmp.close();
  const d = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: d.data };
}
export function rasterToCanvas(r: Raster, target?: HTMLCanvasElement): HTMLCanvasElement {
  const c = target ?? document.createElement('canvas');
  if (c.width !== r.width || c.height !== r.height) { c.width = r.width; c.height = r.height; }
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0);
  return c;
}
export function rasterToBlob(r: Raster, width?: number, height?: number): Promise<Blob> {
  let c = rasterToCanvas(r);
  if (width && height && (width !== r.width || height !== r.height)) {
    const s = document.createElement('canvas'); s.width = width; s.height = height;
    const ctx = s.getContext('2d')!; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(c, 0, 0, width, height); c = s;
  }
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('could not encode the picture'))), 'image/png'));
}
const download = (blob: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); };
const snap8 = (v: number) => Math.max(64, Math.round(v / 8) * 8);

function Thumb({ p, on, pick }: { p: StoredPicture; on: boolean; pick: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const layer: StoredLayer = p.layers.includes('final') ? 'final' : 'base';
  useEffect(() => {
    let live = true, made: string | null = null;
    void loadLayer(p.id, layer).then(b => { if (b && live) { made = URL.createObjectURL(b); setUrl(made); } });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [p.id, layer, p.ai?.at, p.repairs.length]);
  return (
    <button className={`studio-thumb ${on ? 'on' : ''}`} onClick={pick} title={p.label} data-testid={`studio-thumb-${p.id}`}>
      {url ? <img src={url} alt="" /> : <span />}
      <small>{p.label}{p.layers.includes('ai') ? ' · AI' : ''}</small>
    </button>
  );
}

type View = 'base' | 'ai' | 'final';
const VIEW_LABEL: Record<View, string> = { base: 'Plain', ai: 'AI, as returned', final: 'Final' };

export function PictureStudio({ onClose }: { onClose: () => void }) {
  const pick = useStore(s => s.studioPick);
  const [pictures, setPictures] = useState<StoredPicture[]>([]);
  const [id, setId] = useState<string | null>(pick);
  const [layers, setLayers] = useState<Partial<Record<View, Raster>>>({});
  const [view, setView] = useState<View>('final');
  const [compare, setCompare] = useState(false);
  const [split, setSplit] = useState(0.5);
  const [adj, setAdj] = useState<Adjustment>({});
  const [settings, setSettings] = useState<AiSettings>(loadSettings);
  const [status, setStatus] = useState<ComfyStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const [box, setBox] = useState<ScreenBox | null>(null);
  const [note, setNote] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const abort = useRef<AbortController | null>(null);
  const client = useMemo(() => new ComfyClient(), []);
  const pic = pictures.find(p => p.id === id) ?? null;

  useEffect(() => { void listPictures().then(all => { setPictures(all); setId(cur => (cur && all.some(p => p.id === cur) ? cur : all[0]?.id ?? null)); }); }, [pick]);
  useEffect(() => { if (pick) setId(pick); }, [pick]);
  const check = useCallback(() => { setStatus(null); void client.status().then(setStatus); }, [client]);
  useEffect(check, [check]);
  useEffect(() => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, positive: '' })); } catch { /* storage unavailable */ } }, [settings]);
  // first model found becomes the choice; a model that is gone is dropped
  useEffect(() => {
    if (!status?.ok) return;
    setSettings(s => {
      const checkpoint = status.checkpoints.includes(s.checkpoint) ? s.checkpoint : status.checkpoints[0] ?? '';
      const controlnet = status.controlnets.includes(s.controlnet) ? s.controlnet : '';
      return checkpoint === s.checkpoint && controlnet === s.controlnet ? s : { ...s, checkpoint, controlnet, ...(checkpoint !== s.checkpoint ? suggestSettings(checkpoint) : {}) };
    });
  }, [status]);

  // load the chosen picture's layers
  const picKey = pic ? `${pic.id}|${pic.layers.join()}|${pic.ai?.at ?? ''}|${pic.repairs.length}` : '';
  useEffect(() => {
    let live = true;
    setBox(null); setMarking(false);
    if (!pic) { setLayers({}); return; }
    void (async () => {
      const out: Partial<Record<View, Raster>> = {};
      for (const l of pic.layers) { const b = await loadLayer(pic.id, l); if (b) out[l] = await blobToRaster(b, pic.width, pic.height); }
      if (live) setLayers(out);
    })();
    return () => { live = false; };
  }, [picKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // the picture's own words: its last AI pass, else what was suggested when it was taken
  useEffect(() => {
    if (!pic) return;
    setSettings(s => ({ ...s, positive: pic.ai?.settings.positive ?? pic.suggestedPrompt ?? s.positive, negative: pic.ai?.settings.negative ?? (s.negative || 'illustration, 3d render, cartoon, painting, blurry, plastic, extra trees, flowers, furniture, people, oversaturated') }));
  }, [pic?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownName: View = layers[view] ? view : layers.final ? 'final' : layers.ai ? 'ai' : 'base';
  const shown = useMemo(() => {
    let r = layers[shownName];
    if (!r) return null;
    if (compare && layers.base && shownName !== 'base') r = wipe(layers.base, r, split);
    if (adj.exposure || adj.warmth || (adj.saturation ?? 1) !== 1 || (adj.contrast ?? 1) !== 1) r = adjust(r, adj);
    return r;
  }, [layers, shownName, compare, split, adj]);
  useEffect(() => { if (shown && canvas.current) rasterToCanvas(shown, canvas.current); }, [shown]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const runAi = async () => {
    if (!pic || !layers.base) return;
    setError(null); setBusy('Sending the picture…');
    const t0 = Date.now(); abort.current = new AbortController();
    try {
      const w = snap8(pic.width), h = snap8(pic.height);
      const name = await client.upload(await rasterToBlob(layers.base, w, h), `garden_${pic.id}.png`);
      const out = await client.run(buildGraph({ image: name, settings, prefix: `garden_${pic.id}` }), setBusy, abort.current.signal);
      const sized = await rasterToBlob(await blobToRaster(out, pic.width, pic.height));
      setPictures(await savePicture({ ...pic, repairs: [], ai: { settings, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000) } }, { ai: sized, final: sized }));
      setView('final');
    } catch (e) { fail(e); } finally { setBusy(null); abort.current = null; }
  };
  const runRepair = async () => {
    const current = layers.final ?? layers.base;
    if (!pic || !box || !current || !layers.base) return;
    setError(null); setBusy('Sending that part…');
    abort.current = new AbortController();
    try {
      const l = { base: layers.base, raw: layers.ai ?? layers.base, final: current };
      const req = buildRepair(l, { kind: 'box', box }, note.trim());
      if (!req) throw new Error('Nothing is marked.');
      // image models work badly on tiny pictures: send the piece enlarged, shrink the answer back
      const bw = req.box.u1 - req.box.u0, bh = req.box.v1 - req.box.v0, k = Math.max(1, 1024 / Math.max(bw, bh)), w = snap8(bw * k), h = snap8(bh * k);
      const image = await client.upload(await rasterToBlob(req.current, w, h), `garden_${pic.id}_part.png`);
      const mask = await client.upload(await rasterToBlob(req.mask, w, h), `garden_${pic.id}_mask.png`);
      const s: AiSettings = { ...settings, strength: Math.max(settings.strength, REPAIR_STRENGTH), positive: [note.trim(), settings.positive].filter(Boolean).join(', ') };
      const out = await client.run(buildGraph({ image, mask, settings: s, prefix: `garden_${pic.id}_part` }), setBusy, abort.current.signal);
      const final = applyRepair(l, req, await blobToRaster(out, bw, bh));
      setPictures(await savePicture({ ...pic, repairs: [...pic.repairs, { at: new Date().toISOString(), box: req.box, note: note.trim() }] }, { final: await rasterToBlob(final) }));
      setBox(null); setMarking(false); setNote(''); setView('final');
    } catch (e) { fail(e); } finally { setBusy(null); abort.current = null; }
  };

  // marking a region: drag on the picture
  const drag = useRef<{ u: number; v: number } | null>(null);
  const at = (e: React.PointerEvent) => { const c = canvas.current!, r = c.getBoundingClientRect(); return { u: Math.round(((e.clientX - r.left) / r.width) * c.width), v: Math.round(((e.clientY - r.top) / r.height) * c.height) }; };
  const onDown = (e: React.PointerEvent) => { if (!marking) return; drag.current = at(e); (e.target as Element).setPointerCapture(e.pointerId); setBox(null); };
  const onMove = (e: React.PointerEvent) => { if (!drag.current) return; const a = drag.current, b = at(e); setBox({ u0: Math.min(a.u, b.u), v0: Math.min(a.v, b.v), u1: Math.max(a.u, b.u), v1: Math.max(a.v, b.v) }); };
  const onUp = () => { drag.current = null; setBox(b => (b && b.u1 - b.u0 > 8 && b.v1 - b.v0 > 8 ? b : null)); };

  const set = <K extends keyof AiSettings>(k: K, v: AiSettings[K]) => setSettings(s => ({ ...s, [k]: v }));
  const num = (k: keyof AiSettings, min: number, max: number, step: number) => (
    <input type="number" min={min} max={max} step={step} value={settings[k] as number} data-testid={`ai-${k}`} onChange={e => { const v = parseFloat(e.target.value); if (isFinite(v)) set(k, Math.min(max, Math.max(min, v)) as never); }} />
  );
  const slider = (label: string, k: keyof Adjustment, min: number, max: number, neutral: number) => (
    <Row label={label}><input type="range" min={min} max={max} step={0.05} value={adj[k] ?? neutral} onChange={e => setAdj(a => ({ ...a, [k]: +e.target.value }))} onDoubleClick={() => setAdj(a => ({ ...a, [k]: neutral }))} /></Row>
  );
  const ready = !!status?.ok && !!settings.checkpoint;

  return (
    <div className="studio" data-testid="picture-studio">
      <div className="studio-list">
        <div className="studio-head"><b>Pictures</b><button onClick={onClose} data-testid="studio-close">Close</button></div>
        {!pictures.length && <div className="note">No pictures yet. Close this, go to the 3D view and press Create a Picture.</div>}
        {pictures.map(p => <Thumb key={p.id} p={p} on={p.id === id} pick={() => setId(p.id)} />)}
      </div>

      <div className="studio-main">
        {pic && shown ? (
          <>
            <div className="studio-tabs">
              {(['base', 'ai', 'final'] as View[]).map(v => <button key={v} className={shownName === v ? 'on' : ''} disabled={!layers[v]} onClick={() => setView(v)} data-testid={`studio-view-${v}`}>{VIEW_LABEL[v]}</button>)}
              <span className="grow" />
              <label className="studio-check"><input type="checkbox" checked={compare} disabled={shownName === 'base'} onChange={e => setCompare(e.target.checked)} data-testid="studio-compare" /> Before / after</label>
            </div>
            <div className="studio-stage">
              <div className="studio-frame" style={{ aspectRatio: `${pic.width} / ${pic.height}`, ['--ar' as string]: pic.width / pic.height }}>
                <canvas ref={canvas} className={marking ? 'marking' : ''} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} data-testid="studio-canvas" />
                {compare && shownName !== 'base' && <i className="studio-split" style={{ left: `${split * 100}%` }} />}
                {box && <i className="studio-box" style={{ left: `${(box.u0 / pic.width) * 100}%`, top: `${(box.v0 / pic.height) * 100}%`, width: `${((box.u1 - box.u0) / pic.width) * 100}%`, height: `${((box.v1 - box.v0) / pic.height) * 100}%` }} />}
              </div>
            </div>
            <input className="studio-slider" type="range" min={0} max={1} step={0.005} value={split} style={{ visibility: compare && shownName !== 'base' ? 'visible' : 'hidden' }} onChange={e => setSplit(+e.target.value)} data-testid="studio-split" />
            <div className="note">{pic.label} · {pic.width} × {pic.height} px{pic.ai ? ` · AI pass took ${pic.ai.seconds} s, strength ${pic.ai.settings.strength}, seed ${pic.ai.settings.seed}` : ' · no AI pass yet'}{pic.repairs.length ? ` · ${pic.repairs.length} repair${pic.repairs.length > 1 ? 's' : ''}` : ''}</div>
          </>
        ) : <div className="note studio-empty">{pic ? 'Loading…' : 'Pick a picture on the left.'}</div>}
      </div>

      <div className="studio-side panel">
        <h3>Make it a photo</h3>
        <div className="card">
          <div className={`note ${status?.ok ? '' : 'strong'}`} data-testid="ai-status">{status ? status.message : 'Looking for ComfyUI…'}</div>
          <div className="btns"><button onClick={check}>Check again</button></div>
          <Row label="Model"><select value={settings.checkpoint} disabled={!status?.checkpoints.length} data-testid="ai-checkpoint" onChange={e => setSettings(s => ({ ...s, checkpoint: e.target.value, ...suggestSettings(e.target.value) }))}>
            {!status?.checkpoints.length && <option value="">none found</option>}{status?.checkpoints.map(c => <option key={c} value={c}>{c}</option>)}</select></Row>
          <Row label="Strength" title="How much the AI may redraw. Low keeps the picture; high invents.">{num('strength', 0.05, 1, 0.05)}</Row>
          <Row label="Structure lock" title="An optional second model (ControlNet) that holds outlines in place"><select value={settings.controlnet} data-testid="ai-controlnet" onChange={e => set('controlnet', e.target.value)}>
            <option value="">Off</option>{status?.controlnets.map(c => <option key={c} value={c}>{c}</option>)}</select></Row>
          <Row label="Seed" title="Same seed, same settings, same picture: same result. Keep one seed for a whole set.">{num('seed', 0, 2 ** 31, 1)}</Row>
          <div className="note">What the picture shows:</div>
          <textarea rows={5} value={settings.positive} data-testid="ai-positive" onChange={e => set('positive', e.target.value)} />
          {pic?.suggestedPrompt && settings.positive !== pic.suggestedPrompt && <button className="link" onClick={() => set('positive', pic.suggestedPrompt!)}>Use the suggested words</button>}
          <div className="btns">
            {busy ? <button onClick={() => abort.current?.abort()}>Stop</button> : <button className="primary" disabled={!ready || !pic} onClick={() => void runAi()} data-testid="ai-run">{pic?.layers.includes('ai') ? 'Run again' : 'Run the AI pass'}</button>}
            {pic?.layers.includes('ai') && !busy && <button className="quiet" onClick={() => void clearAi(pic).then(setPictures)}>Discard AI result</button>}
          </div>
          {busy && <div className="note" data-testid="ai-busy">{busy}</div>}
          {error && <div className="note strong studio-error" data-testid="ai-error">{error}</div>}
        </div>
        <Section id="ai-more" title="More AI settings">
          <Row label="Lock strength">{num('controlStrength', 0, 1.5, 0.05)}</Row>
          <Row label="Steps">{num('steps', 1, 80, 1)}</Row>
          <Row label="Guidance" title="How strictly the words are followed (CFG). About 5 for SDXL, 1 for Flux-type and turbo models.">{num('cfg', 0, 15, 0.5)}</Row>
          <Row label="Sampler"><select value={settings.sampler} onChange={e => set('sampler', e.target.value)}>{(status?.samplers.length ? status.samplers : [settings.sampler]).map(x => <option key={x}>{x}</option>)}</select></Row>
          <Row label="Schedule"><select value={settings.scheduler} onChange={e => set('scheduler', e.target.value)}>{(status?.schedulers.length ? status.schedulers : [settings.scheduler]).map(x => <option key={x}>{x}</option>)}</select></Row>
          <div className="note">What it must not show:</div>
          <textarea rows={3} value={settings.negative} data-testid="ai-negative" onChange={e => set('negative', e.target.value)} />
        </Section>

        <Section id="ai-repair" title="Repair a part" defaultOpen>
          <Toggle label="Mark a part" checked={marking} testId="repair-mark" onChange={v => { setMarking(v); if (!v) setBox(null); }} />
          <div className="note">{marking ? (box ? 'Say what is wrong, then redo it.' : 'Drag a box over the part that looks wrong.') : 'Redo only one part of the picture. The rest cannot change.'}</div>
          {marking && <>
            <textarea rows={2} placeholder="What should be there? e.g. avocado leaves, larger and darker" value={note} data-testid="repair-note" onChange={e => setNote(e.target.value)} />
            <div className="btns"><button className="primary" disabled={!box || !ready || !!busy} onClick={() => void runRepair()} data-testid="repair-run">Redo this part</button></div>
          </>}
          {!!pic?.repairs.length && <div className="note">{pic.repairs.map((r, i) => <div key={i}>{i + 1}. {r.note || '(no note)'}</div>)}</div>}
        </Section>

        <Section id="ai-adjust" title="Adjust (no new render)">
          {slider('Brightness', 'exposure', -1.5, 1.5, 0)}{slider('Warmth', 'warmth', -1, 1, 0)}{slider('Color', 'saturation', 0, 2, 1)}{slider('Contrast', 'contrast', 0.5, 1.5, 1)}
          <div className="btns"><button onClick={() => setAdj({})}>Reset</button></div>
        </Section>

        <div className="btns">
          <button disabled={!shown || !pic} data-testid="studio-save" onClick={() => { if (shown && pic) void rasterToBlob(shown).then(b => download(b, `${pic.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${shownName}.png`)); }}>Save as PNG</button>
          <button className="quiet" disabled={!pic} onClick={() => { if (pic && confirmDelete(pic)) void deletePicture(pic.id).then(all => { setPictures(all); setId(all[0]?.id ?? null); }); }}>Delete picture</button>
        </div>
      </div>
    </div>
  );
}
// a second press within 4 s deletes: no browser dialog, nothing to mis-click
let armed: { id: string; at: number } | null = null;
function confirmDelete(p: StoredPicture): boolean {
  const now = Date.now();
  if (armed && armed.id === p.id && now - armed.at < 4000) { armed = null; return true; }
  armed = { id: p.id, at: now };
  useStore.setState({ pictureBusy: 'Press Delete picture again to delete it' });
  setTimeout(() => { if (useStore.getState().pictureBusy?.startsWith('Press Delete')) useStore.setState({ pictureBusy: null }); }, 4000);
  return false;
}
