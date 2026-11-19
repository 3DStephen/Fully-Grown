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

/** Left rail, top: Select, the drawing tools, Measure. */
export function Toolbar() {
  const tool = useStore(s => s.tool);
  const setTool = useStore(s => s.setTool);
  const b = (t: Tool) => {
    const i = TOOL_INFO[t];
    return (
      <button key={t} className={`tool ${tool === t ? 'on' : ''}`} title={`${i.tip} (${i.key})`} data-testid={`tool-${t}`} onClick={() => setTool(t)}>
        <Icon name={i.icon} /><span>{i.label}</span><kbd>{i.key}</kbd>
      </button>
    );
  };
  return (
    <div className="toolbar">
      {b('select')}
      <h4>Draw</h4>
      {DRAW.map(b)}
      {b('measure')}
    </div>
  );
}

export function Palette() {
  const ghost = useStore(s => s.ghostSpecies);
  useStore(s => s.project.customSpecies); // re-render when user-defined plants change
  const [editing, setEditing] = useState<Species | 'new' | null>(null);
  return (
    <div className="palette">
      <h4>Trees <small>drag onto the plan</small></h4>
      {TREE_SPECIES.map(sp => (
        <div key={sp.id} className={`card ${ghost === sp.id ? 'on' : ''}`} data-testid={`palette-${sp.id}`}
          onPointerDown={e => { if ((e.target as Element).closest('.edit')) return; e.preventDefault(); useStore.setState({ ghostSpecies: sp.id, tool: 'select' }); }}>
          <img src={speciesIcon(sp)} alt="" draggable={false} />
          <div><b>{speciesName(sp)}</b><span>{formatFeet(sp.defaultTargetSpreadM!, 0)} canopy{isCustomSpecies(sp.id) ? ' · my plant' : ''}</span></div>
          {isCustomSpecies(sp.id)
            ? <button className="edit" title="Edit this plant" data-testid={`edit-${sp.id}`} onClick={() => setEditing(sp)}>✎</button>
            : <i style={{ background: sp.color }} />}
        </div>
      ))}
      <button className="new-plant" data-testid="new-plant" onClick={() => setEditing('new')}>+ My own plant…</button>
      <div className="note">Grapes: draw a Grape row; vines are placed for you.</div>
      {editing && <CustomPlantDialog species={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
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
      <div className="optionbar align" data-testid="align-bar">
        {al.stage === 'image'
          ? <span><b>Align background:</b> click reference point {al.imagePts.length + 1} of 2 on the image.</span>
          : <span><b>Align background:</b> click where point {al.planPts.length + 1} belongs on the plan — or type the real distance between the two points: <LenInput value={undefined} placeholder="e.g. 50'" min={0.01} onChange={setScale} testId="align-distance" /> (Enter)</span>}
        <button onClick={() => useStore.setState({ bgAlign: null })}>Cancel</button>
      </div>
    );
  }
  return (
    <div className="optionbar">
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
      <span className="hint">{s.ghostSpecies ? `Placing ${speciesName(SPECIES_MAP[s.ghostSpecies])}` : HINTS[s.tool] ?? (s.selection.length ? 'Drag it to move. Drag a round point to reshape; double-click an edge to add a point. Delete removes it. Esc to deselect.' : 'Click something to select it, or drag a tree in from the left. Drag empty space to pick several.')}</span>
    </div>
  );
}
