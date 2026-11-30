// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import type { ReactNode } from 'react';
import { ContextMenu } from 'radix-ui';
import { Copy, Eye, Maximize, PanelRight, Pin, Settings, Sprout, Sun, Trash2 } from 'lucide-react';
import { setPanel, useStore } from '../store';
import { findObject } from '../lib/factory';
import { deleteSelection, duplicateSelection, toggleHidden3d, toggleKeepInPlace } from '../lib/actions';
import type { AnyObject, Project } from '../types';
import { CItem, CLabel, CSep, MENU_CONTENT } from './ui/Menu';
import { KIND_NAMES } from './Properties';

/** Right-click (long-press on touch) anywhere on the plan: the full action list for what is under the pointer. */
export function CanvasMenu({ children }: { children: ReactNode }) {
  const viewMode = useStore(s => s.viewMode);
  const selection = useStore(s => s.selection);
  const project = useStore(s => s.project);
  const objs = selection.map(id => findObject(project, id)).filter(Boolean) as AnyObject[];
  const o = objs[0];
  const lockable = objs.filter(x => x.kind === 'plant' || x.kind === 'trellis');
  const locked = lockable.length > 0 && lockable.every(x => (x as { locked?: boolean }).locked);
  const plants = objs.filter(x => x.kind === 'plant');
  const planted = plants.length > 0 && plants.every(x => x.kind === 'plant' && x.ignoreRules);
  const details = () => useStore.setState({ panel: 'properties', inspector: useStore.getState().inspector === 'pinned' ? 'pinned' : 'auto' });
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild disabled={viewMode === '3d'}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={MENU_CONTENT} data-testid="canvas-menu" collisionPadding={8}>
          {objs.length ? <>
            <CLabel>{objs.length > 1 ? `${objs.length} selected` : `${KIND_NAMES[o.kind]} · ${o.label}`}</CLabel>
            <CItem icon={<PanelRight size={16} />} onSelect={details} testId="menu-details">Details</CItem>
            <CItem icon={<Copy size={16} />} shortcut="Alt drag" onSelect={() => duplicateSelection()} testId="menu-duplicate">Duplicate</CItem>
            <CSep />
            {lockable.length > 0 && <CItem icon={<Pin size={16} />} checked={locked || undefined} onSelect={() => toggleKeepInPlace()} testId="menu-lock">Keep in place</CItem>}
            {plants.length > 0 && <CItem checked={planted || undefined} onSelect={() => useStore.getState().update(p => { for (const x of plants) { const t = findObject(p as Project, x.id); if (t?.kind === 'plant') t.ignoreRules = !planted; } })} testId="menu-planted">Already planted</CItem>}
            <CItem icon={<Eye size={16} />} checked={objs.every(x => x.hidden3d) || undefined} onSelect={() => toggleHidden3d()}>Hide in 3D</CItem>
            <CSep />
            <CItem icon={<Trash2 size={16} />} shortcut="Del" danger onSelect={() => deleteSelection()} testId="menu-delete">Delete</CItem>
          </> : <>
            <CItem icon={<Sprout size={16} />} onSelect={() => useStore.setState({ trayOpen: true })}>Add a tree…</CItem>
            <CItem icon={<Sun size={16} />} onSelect={() => { useStore.setState({ showHeatmap: true }); setPanel('sun'); }}>Check the sun</CItem>
            <CItem icon={<Maximize size={16} />} shortcut="F" onSelect={() => useStore.setState(st => ({ fitRequest: st.fitRequest + 1 }))}>Show everything</CItem>
            <CSep />
            <CItem icon={<Settings size={16} />} onSelect={() => useStore.setState({ settingsOpen: true })}>Settings…</CItem>
          </>}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
