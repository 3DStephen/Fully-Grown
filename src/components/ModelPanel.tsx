// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useRef } from 'react';
import { useStore } from '../store';
import { importModelFile } from '../hooks';
import { matchToBackground, modelScale, MODEL_UNITS } from '../lib/model';
import { clearModelFile } from '../lib/persistence';
import { toFt } from '../lib/units';
import { LenInput, NumInput, Row } from './inputs';

/** View tab → Site model: import a scan (FBX / GLB), place it, align it to the background image (SPEC §13.2). */
export function ModelPanel() {
  const s = useStore();
  const m = s.project.model;
  const obj = s.modelObj;
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (fn: (x: NonNullable<typeof m>) => void) => s.update(p => { if (p.model) fn(p.model); });
  const status = s.modelStatus.state === 'loading' ? s.modelStatus.message
    : s.modelStatus.state === 'missing' || s.modelStatus.state === 'error' ? s.modelStatus.message
    : m && obj ? `${m.fileName} · ${Math.round(obj.triangles / 1000)}k triangles · ${toFt((obj.bounds.maxX - obj.bounds.minX) * modelScale(m)).toFixed(0)} × ${toFt((obj.bounds.maxY - obj.bounds.minY) * modelScale(m)).toFixed(0)} ft`
    : 'Import a 3D scan of the site (.fbx, .glb). It shows in 2D (from above) and in the 3D Import view, and can be the ground everything stands on.';

  const match = async () => {
    const bg = s.project.background, blob = s.bgBlob;
    if (!m || !obj || !bg || !blob) return;
    const bmp = await createImageBitmap(blob);
    const r = matchToBackground(m, obj.bounds, bg, bmp.width, bmp.height);
    bmp.close();
    if (!r) return;
    if (r.ratioMismatch > 0.02 && !window.confirm(`The image's proportions differ from the model's footprint by ${Math.round(r.ratioMismatch * 100)}%. The width will match; the height won't. Continue?`)) return;
    set(x => { x.scale = r.placement.scale; x.rotationDeg = r.placement.rotationDeg; x.offset = r.placement.offset; });
  };

  return (
    <div data-testid="model-panel">
      <div className="note" data-testid="model-status">{status}</div>
      <div className="btns">
        <button data-testid="model-import" onClick={() => fileRef.current?.click()}>{m ? 'Replace…' : 'Import model…'}</button>
        <button disabled={!m} onClick={() => { s.update(p => { delete p.model; }); useStore.setState({ modelObj: null, modelStatus: { state: 'idle' } }); void clearModelFile(); }}>Remove</button>
      </div>
      <Row label="Show in 3D"><input type="checkbox" checked={!!m?.visible} disabled={!m} onChange={e => set(x => { x.visible = e.target.checked; })} /></Row>
      <Row label="Units"><select value={m?.unitsScale ?? 1} disabled={!m} onChange={e => set(x => { x.unitsScale = +e.target.value; })}>
        {MODEL_UNITS.map(u => <option key={u.label} value={u.scale}>{u.label}</option>)}
      </select></Row>
      <Row label="Scale ×"><NumInput value={m?.scale ?? 1} step={0.001} min={0.0001} disabled={!m} testId="model-scale" onChange={n => set(x => { x.scale = n; })} /></Row>
      <Row label="Rotation (°)">
        <div className="model-rot">
          <input type="range" min={-180} max={180} step={0.1} value={m?.rotationDeg ?? 0} disabled={!m} data-testid="model-rot-slider" onChange={e => set(x => { x.rotationDeg = +e.target.value; })}
            onPointerDown={() => { s.checkpoint(); useStore.setState({ scrubbing: true }); }} onPointerUp={() => useStore.setState({ scrubbing: false })} onPointerCancel={() => useStore.setState({ scrubbing: false })} onBlur={() => useStore.setState({ scrubbing: false })} />
          <NumInput value={m?.rotationDeg ?? 0} step={0.1} min={-180} max={180} digits={2} disabled={!m} testId="model-rot" onChange={n => set(x => { x.rotationDeg = n; })} />
        </div>
      </Row>
      <Row label="Move left ↔ right"><LenInput value={m?.offset.x ?? 0} min={-1e6} step={0.0254} disabled={!m} testId="model-x" onChange={v => set(x => { x.offset = { ...x.offset, x: v }; })} /></Row>
      <Row label="Move down ↔ up"><LenInput value={m?.offset.y ?? 0} min={-1e6} step={0.0254} disabled={!m} testId="model-y" onChange={v => set(x => { x.offset = { ...x.offset, y: v }; })} /></Row>
      <Row label="Raise / lower"><LenInput value={m?.elevationM ?? 0} min={-1e6} step={0.0254} disabled={!m} testId="model-z" onChange={v => set(x => { x.elevationM = v; })} /></Row>
      <div className="note">Drag inside a box left / right to adjust (1 in per step; hold Shift for 10×, Alt for finer), or click to type.</div>
      <button data-testid="model-match" disabled={!m || !obj || !s.project.background || !s.bgBlob} onClick={() => void match()} title="The background image is an ortho render of this model: lay the model exactly over it">Match background image</button>
      <Row label="Opacity"><input type="range" min={0.1} max={1} step={0.05} value={m?.opacity ?? 1} disabled={!m} onChange={e => set(x => { x.opacity = +e.target.value; })} /></Row>
      <Row label="Casts shadows"><input type="checkbox" checked={!!m?.castShadows} disabled={!m} onChange={e => set(x => { x.castShadows = e.target.checked; })} /></Row>
      <Row label="Show in 2D" title="Draw a top-down image of the scan under the 2D plan"><input type="checkbox" data-testid="model-show2d" checked={!!m?.show2d} disabled={!m} onChange={e => set(x => { x.show2d = e.target.checked; })} /></Row>
      <div className="note">The file stays in this browser, not in the .plants file: import it again on another computer.</div>
      <input ref={fileRef} type="file" accept=".fbx,.glb,.gltf" hidden data-testid="model-input" onChange={e => { const f = e.target.files?.[0]; if (f) void importModelFile(f); e.target.value = ''; }} />
    </div>
  );
}
