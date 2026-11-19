// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useRef, useState } from 'react';
import { setViewMode, useStore } from '../store';
import { Icon } from './icons';
import { SPECIES_MAP } from '../data';
import { buildExport, type ExportPreset } from '../lib/export';
import { newProject } from '../lib/factory';
import { shrinkBackground, withBackgroundScale } from '../lib/background';
import type { Project } from '../types';
import { downloadBlob, loadSlot, packProject, unpackProject, type SlotName, type Snapshot } from '../lib/persistence';

type SaveHandle = { name: string; createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> };
let fileHandle: SaveHandle | null = null;

export async function saveProject(saveAs: boolean) {
  // a big background photo is shrunk first (≤ 4096 px WebP): it was ~100 MB of every save, and it is only a tracing reference
  if (useStore.getState().bgBlob) {
    try {
      const r = await shrinkBackground(useStore.getState().bgBlob!);
      if (r) {
        useStore.setState({ bgBlob: r.blob });
        useStore.getState().update(p => { withBackgroundScale(p as Project, r.factor); }, { history: false });
      }
    } catch { /* keep the original photo */ }
  }
  const st = useStore.getState();
  const blob = await packProject(st.project, st.bgBlob);
  const picker = (window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<SaveHandle> }).showSaveFilePicker;
  if (picker) {
    try {
      if (!fileHandle || saveAs) {
        fileHandle = await picker({ suggestedName: st.fileName, types: [{ description: 'Fully Grown project', accept: { 'application/zip': ['.plants'] } }] });
      }
      const w = await fileHandle.createWritable();
      await w.write(blob);
      await w.close();
      useStore.setState({ fileName: fileHandle.name });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  downloadBlob(blob, st.fileName);
}

/** Load a PNG/JPG as the background image and start two-point alignment. */
export async function importBackground(file: File | undefined) {
  if (!file) return;
  let f: Blob = file;
  try { const r = await shrinkBackground(file); if (r) f = r.blob; } catch { /* use the original */ }
  const bmp = await createImageBitmap(f);
  const st = useStore.getState();
  // initial placement: 80% of the visible width, centered. Alignment then sets the real scale.
  const el = document.querySelector('.canvas-wrap') as HTMLElement | null;
  const viewW = (el?.clientWidth ?? 800) / st.view.scale;
  const scale = (viewW * 0.8) / bmp.width;
  st.update(p => {
    p.background = {
      blobKey: f.type === 'image/jpeg' ? 'background.jpg' : f.type === 'image/webp' ? 'background.webp' : 'background.png', opacity: 0.6, visible: true, locked: false,
      transform: { scale, rotationDeg: 0, offset: { x: st.view.cx - (scale * bmp.width) / 2, y: st.view.cy + (scale * bmp.height) / 2 } },
    };
  });
  useStore.setState({ bgBlob: f, showBackground: true, selection: [], bgAlign: { stage: 'image', imagePts: [], planPts: [] } });
}

export function TopBar() {
  const s = useStore();
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<'export' | 'restore' | null>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const bgRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveProject(e.shiftKey); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const open = async (f: File | undefined) => {
    if (!f) return;
    try {
      const { project, background } = await unpackProject(f);
      fileHandle = null;
      s.loadProject(project, background, f.name);
    } catch (e) { window.alert(`Could not open file: ${(e as Error).message}`); }
  };
  const item = (label: string, fn: () => void, testId?: string) => <button data-testid={testId} onClick={() => { setMenu(false); fn(); }}>{label}</button>;

  return (
    <div className="topbar">
      <span className="brand"><Icon name="leaf" size={22} /><b>Orchard Planner</b></span>
      <span className="file" title="Project file">{s.fileName.replace(/\.plants$/, '')}</span>
      <span className="grow" />
      <span className="seg views" role="tablist" aria-label="View">
        <button className={s.viewMode === '2d' ? 'on' : ''} data-testid="view-2d" title="Plan from above" onClick={() => setViewMode('2d')}>Plan</button>
        <button className={s.viewMode === '3d' && s.ground3d === 'scan' ? 'on' : ''} data-testid="view-3d" title="3D on the imported site scan" onClick={() => setViewMode('scan')}>3D Scan</button>
        <button className={s.viewMode === '3d' && s.ground3d === 'terrain' ? 'on' : ''} data-testid="view-3d-terrain" title="3D on your ground shapes" onClick={() => setViewMode('terrain')}>3D Terrain</button>
      </span>
      <button className={`heat-btn ${s.showHeatmap ? 'on' : ''}`} aria-pressed={s.showHeatmap} data-testid="heatmap-toggle"
        title={s.showHeatmap ? 'Hide the sun map' : 'Show the sun map: hours of direct sun on the ground'}
        onClick={() => useStore.setState({ showHeatmap: !s.showHeatmap })}><Icon name="sun" size={18} /> Sun map</button>
      <span className="grow" />
      <button className="icon-btn" onClick={s.undo} disabled={!s.past.length} title="Undo (Ctrl+Z)" data-testid="undo"><Icon name="undo" /></button>
      <button className="icon-btn" onClick={s.redo} disabled={!s.future.length} title="Redo (Ctrl+Shift+Z)" data-testid="redo"><Icon name="redo" /></button>
      <button className="icon-btn" onClick={() => useStore.setState({ fitRequest: s.fitRequest + 1 })} title="Show everything (F)" data-testid="fit"><Icon name="fit" /></button>
      <button className="icon-btn" onClick={() => useStore.setState({ settingsOpen: true })} title="Settings: spacing rules, snapping, location" data-testid="settings-open"><Icon name="gear" /></button>
      <div className="menu">
        <button className="icon-btn" data-testid="file-menu" title="File" onClick={() => setMenu(!menu)}><Icon name="menu" /></button>
        {menu && (
          <div className="dropdown right" onMouseLeave={() => setMenu(false)}>
            {item('New garden', () => { if (window.confirm('Start a new garden? Unsaved changes stay in the autosave backups.')) { fileHandle = null; s.loadProject(newProject(), null, 'garden.plants'); } })}
            {item('Open…', () => openRef.current?.click())}
            {item('Save', () => void saveProject(false), 'menu-save')}
            {item('Save as…', () => void saveProject(true))}
            <hr />
            {item('Export for 3D apps…', () => setDialog('export'), 'menu-export')}
            {item('Background photo…', () => bgRef.current?.click())}
            <hr />
            {item('Restore a backup…', () => setDialog('restore'))}
          </div>
        )}
      </div>

      <input ref={openRef} type="file" accept=".plants,.zip" hidden data-testid="open-input" onChange={e => { void open(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={bgRef} type="file" accept="image/png,image/jpeg" hidden data-testid="bg-input" onChange={e => { void importBackground(e.target.files?.[0]); e.target.value = ''; }} />
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'restore' && <RestoreDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const [preset, setPreset] = useState<ExportPreset>('unreal');
  const [shapes, setShapes] = useState(true);
  const run = () => {
    const st = useStore.getState();
    const data = buildExport(st.project, SPECIES_MAP, preset, shapes);
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${st.fileName.replace(/\.plants$/, '')}-${preset}.json`);
    onClose();
  };
  return (
    <div className="modal" onClick={onClose}>
      <div className="dialog" onClick={e => e.stopPropagation()}>
        <h3>Export JSON</h3>
        <label className="row"><span>Preset</span>
          <select value={preset} onChange={e => setPreset(e.target.value as ExportPreset)} data-testid="export-preset">
            <option value="unreal">Unreal — Z-up, centimeters, left-handed</option>
            <option value="web">Web / three.js — Y-up, meters, right-handed</option>
          </select>
        </label>
        <label className="row"><span>Include shapes</span><div><input type="checkbox" checked={shapes} onChange={e => setShapes(e.target.checked)} /></div></label>
        <div className="btns"><button onClick={onClose}>Cancel</button><button className="primary" onClick={run} data-testid="export-run">Export</button></div>
      </div>
    </div>
  );
}

export function RestoreDialog({ onClose }: { onClose: () => void }) {
  const [slots, setSlots] = useState<[SlotName, Snapshot | undefined][] | null>(null);
  useEffect(() => {
    void Promise.all((['working', 'backup1', 'backup2'] as SlotName[]).map(async n => [n, await loadSlot(n)] as [SlotName, Snapshot | undefined])).then(setSlots);
  }, []);
  const names: Record<SlotName, string> = { working: 'Latest autosave', backup1: 'Backup 1', backup2: 'Backup 2 (oldest)' };
  return (
    <div className="modal" onClick={onClose}>
      <div className="dialog" onClick={e => e.stopPropagation()}>
        <h3>Restore from autosave</h3>
        {!slots ? <p>Loading…</p> : slots.every(([, v]) => !v) ? <p>No autosaves yet.</p> : slots.map(([n, v]) => v && (
          <div className="slot" key={n}>
            <span>{names[n]} — {new Date(v.savedAt).toLocaleString()} ({v.project.plants.length} plants)</span>
            <button onClick={() => { useStore.getState().loadProject(v.project, v.background); onClose(); }}>Restore</button>
          </div>
        ))}
        <div className="btns"><button onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}
