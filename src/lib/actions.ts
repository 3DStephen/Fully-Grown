// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
/** Actions on the selection, shared by Details, the context bar and the right-click menu (one behaviour, three places). */
import { useStore } from '../store';
import type { Id, Project } from '../types';
import { addObject, duplicateObjects, findObject, removeObjects } from './factory';
import { ft } from './units';

export function duplicateSelection(ids: Id[] = useStore.getState().selection) {
  const st = useStore.getState();
  if (!ids.length) return;
  const copies = duplicateObjects(st.project, ids);
  const off = ft(3);
  const shift = (v: { x: number; y: number }) => ({ x: v.x + off, y: v.y - off });
  st.update(p => {
    for (const c of copies) {
      if (c.kind === 'plant') c.pos = shift(c.pos);
      else c.path = { ...c.path, anchors: c.path.anchors.map(a => ({ ...a, p: shift(a.p), ...(a.in ? { in: shift(a.in) } : {}), ...(a.out ? { out: shift(a.out) } : {}) })) };
      addObject(p as Project, c);
    }
  });
  useStore.setState({ selection: copies.map(c => c.id), selAnchor: null });
}

export function deleteSelection(ids: Id[] = useStore.getState().selection) {
  if (!ids.length) return;
  useStore.getState().update(p => removeObjects(p as Project, new Set(ids)));
  useStore.setState({ selection: [], selAnchor: null });
}

/** Keep in place (trees and grape rows only). On a mixed selection: all on, unless all are already on. */
export function toggleKeepInPlace(ids: Id[] = useStore.getState().selection) {
  const st = useStore.getState();
  const objs = ids.map(id => findObject(st.project, id)).filter(o => o && (o.kind === 'plant' || o.kind === 'trellis'));
  if (!objs.length) return;
  const on = !objs.every(o => (o as { locked?: boolean }).locked);
  st.update(p => { for (const o of objs) { const t = findObject(p as Project, o!.id); if (t && (t.kind === 'plant' || t.kind === 'trellis')) t.locked = on; } });
}

export function toggleHidden3d(ids: Id[] = useStore.getState().selection) {
  const st = useStore.getState();
  const objs = ids.map(id => findObject(st.project, id)).filter(Boolean);
  if (!objs.length) return;
  const hide = !objs.every(o => o!.hidden3d);
  st.update(p => { for (const o of objs) { const t = findObject(p as Project, o!.id); if (t) { if (hide) t.hidden3d = true; else delete t.hidden3d; } } });
}
