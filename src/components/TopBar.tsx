// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useRef, useState } from 'react';
import { setViewMode, useStore } from '../store';
import { DropdownMenu } from 'radix-ui';
import { ChevronDown, Download, FilePlus, FolderOpen, History, Image as ImageIcon, Save, Settings, Sprout, Upload } from 'lucide-react';
import { Btn, Segmented } from './ui/Button';
import { DItem, DLabel, DSep, MENU_CONTENT } from './ui/Menu';
import { getTheme, setTheme, type ThemeChoice } from './ui/theme';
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
  const [theme, setThemeState] = useState<ThemeChoice>(getTheme());
  const pickTheme = (t: ThemeChoice) => { setTheme(t); setThemeState(t); };
  const name = s.fileName.replace(/\.plants$/, '');

  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-3">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button className="ui flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-ctl px-2.5 font-medium text-fg hover:bg-muted active:scale-[.97] data-[state=open]:bg-muted" data-testid="file-menu" title="Project: open, save, export, settings">
            <Sprout size={20} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate" data-testid="project-name">{name}</span>
            <ChevronDown size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={6} className={MENU_CONTENT}>
            <DLabel>Fully Grown</DLabel>
            <DItem icon={<FilePlus size={16} />} onSelect={() => { if (window.confirm('Start a new garden? Unsaved changes stay in the autosave backups.')) { fileHandle = null; s.loadProject(newProject(), null, 'garden.plants'); } }}>New garden</DItem>
            <DItem icon={<FolderOpen size={16} />} onSelect={() => openRef.current?.click()}>Open…</DItem>
            <DItem icon={<Save size={16} />} shortcut="Ctrl S" onSelect={() => void saveProject(false)} testId="menu-save">Save</DItem>
            <DItem shortcut="Ctrl ⇧ S" onSelect={() => void saveProject(true)}>Save as…</DItem>
            <DSep />
            <DItem icon={<Download size={16} />} onSelect={() => setDialog('export')} testId="menu-export">Export for 3D apps…</DItem>
            <DItem icon={<ImageIcon size={16} />} onSelect={() => bgRef.current?.click()}>Background photo…</DItem>
            <DItem icon={<History size={16} />} onSelect={() => setDialog('restore')}>Restore a backup…</DItem>
            <DSep />
            <DItem icon={<Settings size={16} />} onSelect={() => useStore.setState({ settingsOpen: true })} testId="settings-open">Settings: spacing, snapping, location</DItem>
            <DSep />
            <DLabel>Theme</DLabel>
            {(['light', 'dark', 'system'] as ThemeChoice[]).map(t => (
              <DItem key={t} checked={theme === t} onSelect={() => pickTheme(t)} testId={`theme-${t}`}>{t === 'system' ? 'Match computer' : t === 'light' ? 'Light' : 'Dark'}</DItem>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <div className="absolute left-1/2 -translate-x-1/2">
        <Segmented label="View" value={s.viewMode} onChange={v => setViewMode(v === '2d' ? '2d' : s.ground3d)}
          options={[{ value: '2d', label: '2D', testId: 'view-2d', tip: 'Plan from above (Tab)' }, { value: '3d', label: '3D', testId: 'view-3d', tip: 'Walk around it in 3D (Tab)' }]} />
      </div>

      <div className="flex items-center gap-2">
        <Btn variant="primary" size="md" onClick={() => setDialog('export')} data-testid="export-open" tip="Export the layout as JSON for Unreal or three.js">
          <Upload size={16} strokeWidth={1.5} aria-hidden="true" /><span className="max-sm:hidden">Export</span>
        </Btn>
      </div>

      <input ref={openRef} type="file" accept=".plants,.zip" hidden data-testid="open-input" onChange={e => { void open(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={bgRef} type="file" accept="image/png,image/jpeg" hidden data-testid="bg-input" onChange={e => { void importBackground(e.target.files?.[0]); e.target.value = ''; }} />
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'restore' && <RestoreDialog onClose={() => setDialog(null)} />}
    </header>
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
