// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useRef, useState } from 'react';
import { flyToSelection, setCamPreset, setViewMode, setViewRotation, useStore } from '../store';
import { importBackground } from './TopBar';
import { LenInput, Row, Section, Toggle } from './inputs';
import { ModelPanel } from './ModelPanel';
import { ObjectsList } from './ObjectsPanel';
import { useSplatLibrary } from './splatLibrary';
import type { GroundSource } from '../types';
import type { ShadeMode } from '../lib/scene3d';

/** The one ground setting (SPEC §13.4): what trees, vines, paths and buildings stand on, in Plan, 3D and the sun. */
export function GroundPicker() {
  const source = useStore(s => s.project.settings.groundSource);
  const hasModel = useStore(s => !!s.project.model);
  const loaded = useStore(s => !!s.modelObj?.hf);
  const faces = useStore(s => s.project.terrain.length);
  const update = useStore(s => s.update);
  return (
    <>
      <Row label="Everything stands on">
        <select value={source} data-testid="ground-source" onChange={e => update(p => { p.settings.groundSource = e.target.value as GroundSource; })}>
          <option value="flat">Flat ground</option>
          <option value="scan" disabled={!hasModel}>The site scan</option>
          <option value="terrain" disabled={!faces}>My ground shapes{faces ? ` (${faces})` : ''}</option>
        </select>
      </Row>
      <div className="note" style={{ minHeight: '2.6em' }}>{source === 'scan' && !loaded ? 'The scan file isn’t loaded in this browser: flat ground until it is.'
        : 'Used for heights in Plan and 3D and for the sun: hills block the sun.'}</div>
    </>
  );
}

/** Layers tab: what is drawn, what everything stands on, and every object in the garden. */
export function ViewPanel() {
  const s = useStore();
  const bg = s.project.background;
  const m = s.project.model;
  const rot = s.view.rot;
  const [text, setText] = useState(String(Math.round(rot)));
  useEffect(() => setText(String(Math.round(rot * 10) / 10)), [rot]);
  const commitRot = () => { const v = parseFloat(text); if (isFinite(v)) setViewRotation(v); else setText(String(rot)); };
  const fileRef = useRef<HTMLInputElement>(null);
  const in3d = () => { if (s.viewMode === '2d') setViewMode(s.ground3d); };
  const plantLib = useSplatLibrary();
  const realModels = plantLib.assets.filter(x => !x.placeholder).length;

  return (
    <div className="panel" data-testid="view-panel">
      <h3>Layers</h3>
      <div className="card">
        <Toggle label="Grid" checked={s.showGrid} testId="toggle-showGrid" onChange={v => useStore.setState({ showGrid: v })} />
        <Toggle label="Names" checked={s.showLabels} testId="toggle-showLabels" onChange={v => useStore.setState({ showLabels: v })} />
        <Toggle label="Garden areas" checked={s.showZones} testId="toggle-showZones" onChange={v => useStore.setState({ showZones: v })} />
        {bg && <Toggle label="Background photo" checked={s.showBackground && bg.visible} testId="toggle-showBackground"
          onChange={v => { useStore.setState({ showBackground: v }); s.update(p => { p.background!.visible = v; }); }} />}
        {m && <Toggle label="Site scan in Plan" checked={m.show2d} testId="model-show2d" onChange={v => s.update(p => { p.model!.show2d = v; })} />}
      </div>
      <div className="card"><GroundPicker /></div>

      <ObjectsList />

      <Section id="bg" title="Background photo" defaultOpen={!bg}>
        {!bg ? (
          <>
            <div className="note">An aerial photo or survey of your yard to draw over.</div>
            <button className="primary" data-testid="bg-import" onClick={() => fileRef.current?.click()}>Add a photo…</button>
          </>
        ) : (
          <>
            <Row label="Opacity"><input type="range" min={0.05} max={1} step={0.05} value={bg.opacity} onChange={e => s.update(p => { p.background!.opacity = +e.target.value; }, { history: false })} /></Row>
            <Toggle label="Locked in place" title="Unlocked: drag empty space with Select to move the photo" checked={!!bg.locked} onChange={v => s.update(p => { p.background!.locked = v; })} />
            <div className="btns">
              <button onClick={() => useStore.setState({ bgAlign: { stage: 'image', imagePts: [], planPts: [] }, showBackground: true })}>Line up (2 points)…</button>
              <button onClick={() => fileRef.current?.click()}>Replace…</button>
              <button className="quiet" onClick={() => { s.update(p => { delete p.background; }); useStore.setState({ bgBlob: null }); }}>Remove</button>
            </div>
          </>
        )}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={e => { void importBackground(e.target.files?.[0]); e.target.value = ''; }} />
      </Section>

      <Section id="scan" title="Site scan (3D model)"><ModelPanel /></Section>

      <Section id="3d" title="3D view">
        <Row label="Look">
          <select value={s.shade3d} data-testid="shade3d" onChange={e => useStore.setState({ shade3d: e.target.value as ShadeMode })}>
            <option value="color">Color</option><option value="clay">Clay</option>
          </select>
        </Row>
        <Toggle label="Plant models" title="Draw trees and vines as models from the plant library instead of simple shapes" checked={s.plantModels3d && plantLib.assets.length > 0} testId="toggle-plantModels"
          onChange={v => { useStore.setState({ plantModels3d: v }); if (v) in3d(); }} />
        <div className="note">{!plantLib.assets.length ? 'No plant models yet. Add one with: npm run splat:add (see scripts/splat/README.md).'
          : realModels ? `${realModels} species with a real model; the rest use stand-ins or simple shapes.` : 'Stand-in models only: sizes are right, the look is not the species yet.'}</div>
        <div className="btns">
          <button data-testid="cam-iso" onClick={() => { in3d(); setCamPreset('iso'); }}>Overview</button>
          <button data-testid="cam-top" onClick={() => { in3d(); setCamPreset('top'); }}>From above</button>
          <button data-testid="cam-south" onClick={() => { in3d(); setCamPreset('south'); }}>From the south</button>
        </div>
        <button data-testid="fly-to" disabled={!s.selection.length} onClick={() => { in3d(); flyToSelection(); }}>Go to selection</button>
        <div className="note">Sunlight follows the time on the Sun tab. Names appear as you get close.</div>
      </Section>

      <Section id="rot" title="Turn the plan">
        <div className="view-rot">
          <input type="range" min={-180} max={180} step={1} value={rot} data-testid="view-rot" onChange={e => setViewRotation(+e.target.value)} />
          <input className="deg" value={text} data-testid="view-rot-input" onChange={e => setText(e.target.value)} onBlur={commitRot}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />°
          <button className="link" style={{ visibility: rot !== 0 ? 'visible' : 'hidden' }} onClick={() => setViewRotation(0)}>reset</button>
        </div>
        <div className="note">Turns the plan on screen only. North turns with it.</div>
        <Row label="Grid spacing"><LenInput value={s.project.settings.gridSpacingM} min={0.3} onChange={v => s.update(p => { p.settings.gridSpacingM = v; })} /></Row>
      </Section>
    </div>
  );
}
