// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useStore, type Tool } from '../store';
import type { AreaType, PathStyle, Project, Species } from '../types';
import { SPECIES_MAP, TREE_SPECIES } from '../data';
import { useState } from 'react';
import { speciesIcon } from '../lib/icons';
import { isCustomSpecies } from '../data';
import { CustomPlantDialog } from './CustomPlantDialog';
import { dist } from '../lib/geometry';
import { formatFeet } from '../lib/units';
import { speciesName } from '../lib/plants';
import { LenInput } from './inputs';
import { Icon } from './icons';
import { Pencil, Plus, Search, Sprout } from 'lucide-react';
import { Btn, Divider, Surface } from './ui/Button';
import { cn } from './ui/cn';

/** Plain-language names (DESIGN.md): what a gardener would call each thing. */
export const TOOL_INFO: Record<Tool, { label: string; key: string; icon: string; tip: string }> = {
  select: { label: 'Select', key: 'V', icon: 'select', tip: 'Click something to select it. Drag a selected thing (or its round points) to move it.' },
  zone: { label: 'Garden area', key: 'Z', icon: 'zone', tip: 'Where trees may grow. Click around its edge; click the first point to finish.' },
  structure: { label: 'Building', key: 'S', icon: 'building', tip: 'House, shed, deck. Click its corners; click the first point to finish.' },
  area: { label: 'Lawn & beds', key: 'P', icon: 'area', tip: 'Lawn, patio, flower or vegetable bed. Click its corners; click the first point to finish.' },
  path: { label: 'Path', key: 'L', icon: 'pathLine', tip: 'Click along the middle of the path. Double-click or Enter to finish.' },
  trellis: { label: 'Grape row', key: 'T', icon: 'grape', tip: 'Click along the trellis wire. Vines are placed for you. Double-click or Enter to finish.' },
  terrain: { label: 'Ground shape', key: 'G', icon: 'ground', tip: 'Model a slope: draw a flat shape, then extrude an edge down in Details.' },
  measure: { label: 'Measure', key: 'M', icon: 'measure', tip: 'Drag to measure a distance.' },
  datum: { label: 'Reference point', key: 'D', icon: 'measure', tip: 'Click to place the reference point that positions are measured from.' },
};
const DRAW: Tool[] = ['zone', 'structure', 'area', 'path', 'trellis', 'terrain'];

/** Floating tool rail (DESIGN.md §4): Select, the drawing tools, Measure, then Plants (opens the plant tray). */
export function Toolbar() {
  const tool = useStore(s => s.tool);
  const setTool = useStore(s => s.setTool);
  const trayOpen = useStore(s => s.trayOpen);
  const b = (t: Tool) => {
    const i = TOOL_INFO[t];
    return (
      <Btn key={t} size="icon" active={tool === t} tip={<><b className="font-medium">{i.label}</b> · {i.tip}</>} shortcut={i.key} tipSide="right"
        data-testid={`tool-${t}`} aria-label={i.label} onClick={() => setTool(t)}>
        <Icon name={i.icon} size={20} />
      </Btn>
    );
  };
  return (
    <Surface className="pointer-events-auto flex flex-col gap-1 p-1 max-md:flex-row max-md:overflow-x-auto" aria-label="Tools" role="toolbar">
      {b('select')}
      {DRAW.map(b)}
      {b('measure')}
      <Divider />
      <Btn size="icon" tip="Plants: drag a tree onto the plan" tipSide="right" aria-label="Plants" data-testid="plants-open"
        className={trayOpen ? 'bg-fg text-surface hover:bg-fg hover:text-surface' : ''} aria-expanded={trayOpen}
        onClick={() => useStore.setState({ trayOpen: !trayOpen })}>
        <Sprout size={20} strokeWidth={1.5} aria-hidden="true" />
      </Btn>
    </Surface>
  );
}

/** The plant tray: every tree, drag (or click, then click the plan) to plant. Grapes come from Grape rows. */
export function Palette() {
  const ghost = useStore(s => s.ghostSpecies);
  useStore(s => s.project.customSpecies); // re-render when user-defined plants change
  const [editing, setEditing] = useState<Species | 'new' | null>(null);
  const [q, setQ] = useState('');
  const list = TREE_SPECIES.filter(sp => !q || speciesName(sp).toLowerCase().includes(q.toLowerCase()));
  return (
    <Surface className="pointer-events-auto flex max-h-full w-72 flex-col gap-2 overflow-hidden p-3 shadow-pop" data-testid="plant-tray">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Plants</span>
        <span className="text-xs text-fg-3">Drag onto the plan</span>
      </div>
      <label className="flex h-9 items-center gap-2 rounded-ctl bg-muted px-2.5 text-fg-3">
        <Search size={16} strokeWidth={1.5} aria-hidden="true" />
        <input className="ui w-full border-0 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-3" placeholder="Search plants" value={q} onChange={e => setQ(e.target.value)} aria-label="Search plants" />
      </label>
      <div className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1">
        {list.map(sp => (
          <div key={sp.id} data-testid={`palette-${sp.id}`}
            className={cn('group flex h-12 shrink-0 cursor-grab touch-none select-none items-center gap-2.5 rounded-ctl px-2 transition-colors hover:bg-muted active:cursor-grabbing', ghost === sp.id && 'bg-accent-soft')}
            onPointerDown={e => { if ((e.target as Element).closest('.edit')) return; e.preventDefault(); useStore.setState({ ghostSpecies: sp.id, tool: 'select', trayOpen: false }); }}>
            <img src={speciesIcon(sp)} alt="" draggable={false} className="h-8 w-8" />
            <div className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-sm font-medium">{speciesName(sp)}</span>
              <span className="truncate font-mono text-xs text-fg-3">{formatFeet(sp.defaultTargetSpreadM!, 0)} canopy{isCustomSpecies(sp.id) ? ' · my plant' : ''}</span>
            </div>
            {isCustomSpecies(sp.id)
              ? <button className="edit ui cursor-pointer rounded-ctl p-1.5 text-fg-3 hover:bg-line hover:text-fg" title="Edit this plant" data-testid={`edit-${sp.id}`} onClick={() => setEditing(sp)}><Pencil size={14} /></button>
              : <i className="h-2.5 w-2.5 rounded-full" style={{ background: sp.color }} />}
          </div>
        ))}
        {!list.length && <div className="px-2 py-3 text-[13px] text-fg-3">No plant matches “{q}”.</div>}
      </div>
      <Btn size="sm" variant="ghost" className="justify-start" data-testid="new-plant" onClick={() => setEditing('new')}><Plus size={16} strokeWidth={1.5} aria-hidden="true" />Add your own plant</Btn>
      <div className="px-1 text-xs text-fg-3">Grapes: draw a Grape row; vines are placed for you.</div>
      {editing && <CustomPlantDialog species={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Surface>
  );
}

const HINTS: Partial<Record<Tool, string>> = Object.fromEntries((Object.keys(TOOL_INFO) as Tool[]).filter(t => t !== 'select').map(t => [t, TOOL_INFO[t].tip]));

export function OptionBar() {
  const s = useStore();
  const al = s.bgAlign;
  if (al) {
    const bg = s.project.background;
    const setScale = (m: number) => {
      if (!bg || al.imagePts.length < 2) return;
      const [a1, a2] = al.imagePts;
      const t = bg.transform, r = (t.rotationDeg * Math.PI) / 180;
      const rot = (a: { x: number; y: number }) => ({ x: a.x * Math.cos(r) - a.y * Math.sin(r), y: a.x * Math.sin(r) + a.y * Math.cos(r) });
      const w1 = { x: t.offset.x + t.scale * rot(a1).x, y: t.offset.y + t.scale * rot(a1).y };
      const ns = m / dist(a1, a2);
      s.update(p => {
        (p as Project).background!.transform = { scale: ns, rotationDeg: t.rotationDeg, offset: { x: w1.x - ns * rot(a1).x, y: w1.y - ns * rot(a1).y } };
        (p as Project).background!.locked = true;
      });
      useStore.setState({ bgAlign: null });
    };
    return (
      <div className="optionbar pointer-events-auto flex flex-wrap items-center gap-3 rounded-panel bg-warn-soft px-4 py-2 shadow-pop" data-testid="align-bar">
        {al.stage === 'image'
          ? <span><b>Align background:</b> click reference point {al.imagePts.length + 1} of 2 on the image.</span>
          : <span><b>Align background:</b> click where point {al.planPts.length + 1} belongs on the plan — or type the real distance between the two points: <LenInput value={undefined} placeholder="e.g. 50'" min={0.01} onChange={setScale} testId="align-distance" /> (Enter)</span>}
        <button onClick={() => useStore.setState({ bgAlign: null })}>Cancel</button>
      </div>
    );
  }
  const hint = s.ghostSpecies ? `Placing ${speciesName(SPECIES_MAP[s.ghostSpecies])}: click or let go on the plan` : HINTS[s.tool];
  if (!hint && s.tool !== 'area' && s.tool !== 'path') return null; // calm: nothing to say while selecting
  return (
    <div className="optionbar pointer-events-auto flex max-w-[min(720px,calc(100vw-32px))] flex-wrap items-center gap-3 rounded-panel bg-surface px-4 py-2 text-[13px] shadow-float ring-1 ring-black/[.03]" data-testid="hint-bar">
      {s.tool === 'area' && <label>Kind{' '}
        <select value={s.areaType} data-testid="area-type" onChange={e => useStore.setState({ areaType: e.target.value as AreaType })}>
          <option value="hardscape">Patio / paving</option><option value="lawn">Lawn</option><option value="bed">Planting bed</option><option value="flowerBed">Flower bed</option><option value="vegGarden">Vegetable garden</option><option value="groundcover">Groundcover</option>
        </select></label>}
      {s.tool === 'path' && <>
        <label>Style{' '}
          <select value={s.pathStyle} data-testid="path-style" onChange={e => useStore.setState({ pathStyle: e.target.value as PathStyle })}>
            <option value="dirt">Dirt</option><option value="gravel">Gravel</option><option value="flagstone">Flagstone</option><option value="stairs">Stairs</option>
          </select></label>
        <label>Width <LenInput value={s.pathWidthM} min={0.1} onChange={m => useStore.setState({ pathWidthM: m })} /></label>
      </>}
      <span className="hint text-fg-2">{hint}</span>
    </div>
  );
}
