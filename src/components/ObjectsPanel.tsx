// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { selectFromList, useStore } from '../store';
import type { AnyObject, Project } from '../types';
import { findObject } from '../lib/factory';
import { AREA_NAMES } from '../lib/factory';
import { Icon } from './icons';

const GROUPS: { title: string; get: (p: Project) => AnyObject[] }[] = [
  { title: 'Trees', get: p => p.plants },
  { title: 'Grape rows', get: p => p.trellises },
  { title: 'Buildings', get: p => p.structures },
  { title: 'Paths', get: p => p.paths },
  { title: 'Lawn & beds', get: p => p.areas },
  { title: 'Garden areas', get: p => p.zones },
  { title: 'Ground shapes', get: p => p.terrain },
];

/** Every object in the design, grouped by kind. Click selects (even objects hidden in 3D or see-through); double-click
 *  opens Properties. The 3D button hides / shows an object in the 3D view. */
export function ObjectsList() {
  const project = useStore(s => s.project);
  const selection = useStore(s => s.selection);
  const update = useStore(s => s.update);
  const select = (o: AnyObject, add: boolean) => (selectFromList.now = true, useStore.setState(st => ({ selection: add ? (st.selection.includes(o.id) ? st.selection.filter(x => x !== o.id) : [...st.selection, o.id]) : [o.id], selAnchor: null })));
  const toggle3d = (o: AnyObject) => update(p => { const t = findObject(p as Project, o.id); if (t) { if (t.hidden3d) delete t.hidden3d; else t.hidden3d = true; } });
  return (
    <div className="objlist" data-testid="objects-panel">
      <h4 className="list-title">In your garden</h4>
      {GROUPS.every(g => !g.get(project).length) && <div className="note">Nothing yet. Things you draw or plant are listed here.</div>}
      {GROUPS.map(g => {
        const list = g.get(project);
        if (!list.length) return null;
        return (
          <div key={g.title}>
            <h5>{g.title} ({list.length})</h5>
            {list.map(o => {
              const sub = o.kind === 'area' ? AREA_NAMES[o.areaType] : o.kind === 'plant' && o.ignoreRules ? 'existing' : '';
              const faded = (o.opacity ?? 1) < 1 || o.hidden3d;
              return (
                <div key={o.id} className={`obj ${selection.includes(o.id) ? 'on' : ''}`} data-testid={`obj-${o.id}`}
                  onClick={e => select(o, e.shiftKey)} onDoubleClick={() => useStore.setState({ selection: [o.id], panel: 'properties' })}>
                  <span className={`name ${faded ? 'dim' : ''}`}>{o.label}</span>
                  <span className="tag">{sub}{(o.opacity ?? 1) < 1 ? ` ${Math.round((o.opacity ?? 1) * 100)}%` : ''}</span>
                  <button className={o.hidden3d ? 'off' : ''} title={o.hidden3d ? 'Hidden in 3D: click to show' : 'Shown in 3D: click to hide'} data-testid={`obj-3d-${o.id}`}
                    onClick={e => { e.stopPropagation(); toggle3d(o); }}><Icon name={o.hidden3d ? 'eyeOff' : 'eye'} size={16} /></button>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
