// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronRight, Copy, Pin, Trash2, TriangleAlert } from 'lucide-react';
import { useDisplayProject, useStore } from '../store';
import { SPECIES_MAP } from '../data';
import type { AnyObject } from '../types';
import { findObject } from '../lib/factory';
import { flattenPath } from '../lib/geometry';
import { evaluateRules } from '../lib/rules';
import { deleteSelection, duplicateSelection, toggleKeepInPlace } from '../lib/actions';
import { rotScreen } from './Canvas';
import { KIND_NAMES } from './Properties';
import { useDockOpen } from './Dock';
import { Btn, Surface, Tip } from './ui/Button';
import { cn } from './ui/cn';

/** World bounding box of the selection, or null. */
function bounds(objs: AnyObject[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of objs) {
    const pts = o.kind === 'plant' ? [{ x: o.pos.x - o.targetCanopyDiameterM / 2, y: o.pos.y - o.targetCanopyDiameterM / 2 }, { x: o.pos.x + o.targetCanopyDiameterM / 2, y: o.pos.y + o.targetCanopyDiameterM / 2 }] : flattenPath(o.path);
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** Small action bar that floats above what is selected (DESIGN.md §4, concept C). In 3D it sits at the top of the view. */
export function ContextBar() {
  const project = useDisplayProject();
  const selection = useStore(s => s.selection);
  const view = useStore(s => s.view);
  const dragging = useStore(s => s.dragging);
  const tool = useStore(s => s.tool);
  const viewMode = useStore(s => s.viewMode);
  const inspector = useStore(s => s.inspector);
  const panel = useStore(s => s.panel);
  const dockOpen = useDockOpen();
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = document.querySelector('.canvas-wrap');
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const violations = useMemo(() => evaluateRules(project), [project]);

  const objs = selection.map(id => findObject(project, id)).filter(Boolean) as AnyObject[];
  const ghost = useStore(s => s.ghostSpecies);
  const show = objs.length > 0 && !dragging && tool === 'select' && !ghost;
  let left = size.w / 2, top = 12, below = false;
  if (show && viewMode === '2d') {
    const b = bounds(objs);
    if (b) {
      const corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([x, y]) => {
        const [dx, dy] = rotScreen((x - view.cx) * view.scale, -(y - view.cy) * view.scale, view.rot);
        return { x: size.w / 2 + dx, y: size.h / 2 + dy };
      });
      const minY = Math.min(...corners.map(c => c.y)), maxY = Math.max(...corners.map(c => c.y));
      left = (Math.min(...corners.map(c => c.x)) + Math.max(...corners.map(c => c.x))) / 2;
      top = minY - 60;
      if (top < 8) { top = maxY + 12; below = true; }
      const offscreen = Math.max(...corners.map(c => c.x)) < 0 || Math.min(...corners.map(c => c.x)) > size.w || maxY < 0 || minY > size.h;
      if (offscreen) { left = size.w / 2; top = 12; below = false; }
      top = Math.min(Math.max(8, top), size.h - 140);
      // stay clear of the tool rail on the left and the panel on the right
      left = Math.min(Math.max(left, 260), size.w - (dockOpen ? 372 : 16) - 220);
    }
  }
  const o = objs[0];
  const issues = objs.flatMap(x => violations.get(x.id) ?? []);
  const lockable = objs.filter(x => x.kind === 'plant' || x.kind === 'trellis');
  const locked = lockable.length > 0 && lockable.every(x => (x as { locked?: boolean }).locked);
  const detailsOpen = panel === 'properties' && inspector !== 'closed';
  const sp = o?.kind === 'plant' ? SPECIES_MAP[o.speciesId] : undefined;

  return (
    <>
      {show && (
        <motion.div key="ctx" className="pointer-events-none absolute z-[5]" style={{ left, top }}
          initial={{ opacity: 0, y: below ? -4 : 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
          <Surface role="toolbar" aria-label="Selection actions" data-testid="context-bar"
            className="pointer-events-auto flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap p-1.5 shadow-pop">
            <span className="flex items-center gap-2 px-2 text-[13px] font-medium">
              {sp && <i className="h-3 w-3 rounded-full" style={{ background: sp.color }} />}
              {objs.length > 1 ? `${objs.length} selected` : o.label || KIND_NAMES[o.kind]}
              {objs.length === 1 && <span className="font-normal text-fg-3">{KIND_NAMES[o.kind]}</span>}
            </span>
            {issues.length > 0
              ? <Tip content={issues.map(i => i.message).join(' · ')}><span className="flex h-6 items-center gap-1 rounded-full bg-bad-soft px-2 text-xs text-bad" data-testid="ctx-issues"><TriangleAlert size={12} />{issues.length === 1 ? 'Needs attention' : `${issues.length} problems`}</span></Tip>
              : o.kind === 'plant' && objs.length === 1 && <span className="flex h-6 items-center gap-1 rounded-full bg-accent-soft px-2 text-xs text-accent"><Check size={12} />Looks good</span>}
            <div className="mx-1 h-5 w-px bg-line" />
            {lockable.length > 0 && (
              <Btn size="iconSm" active={locked} tip={locked ? 'Kept in place: Arrange won’t move it' : 'Keep in place'} data-testid="ctx-lock" aria-label="Keep in place"
                onClick={() => toggleKeepInPlace()}><Pin size={16} strokeWidth={1.5} /></Btn>
            )}
            <Btn size="iconSm" tip="Duplicate" shortcut="Alt drag" data-testid="ctx-duplicate" aria-label="Duplicate" onClick={() => duplicateSelection()}><Copy size={16} strokeWidth={1.5} /></Btn>
            <Btn size="iconSm" variant="danger" tip="Delete" shortcut="Del" data-testid="ctx-delete" aria-label="Delete" onClick={() => deleteSelection()}><Trash2 size={16} strokeWidth={1.5} /></Btn>
            <div className="mx-1 h-5 w-px bg-line" />
            <Btn size="sm" data-testid="ctx-details" className={cn(detailsOpen && 'text-accent')} aria-expanded={detailsOpen}
              onClick={() => useStore.setState(st => ({ panel: 'properties', inspector: detailsOpen ? 'closed' : st.inspector === 'pinned' ? 'pinned' : 'auto' }))}>
              Details<ChevronRight size={16} strokeWidth={1.5} className={cn('transition-transform', detailsOpen && 'rotate-180')} />
            </Btn>
          </Surface>
        </motion.div>
      )}
    </>
  );
}
