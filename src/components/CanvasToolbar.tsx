// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { Layers, Maximize, Minus, Plus, Redo2, Sparkles, Sun, Undo2, type LucideIcon } from 'lucide-react';
import { setPanel, useStore, type Panel } from '../store';
import { Btn, Surface } from './ui/Button';

/** Bottom floating toolbar (DESIGN.md §4): undo/redo, the lenses (Sun, Arrange), Layers, zoom. */
export function CanvasToolbar() {
  const s = useStore();
  const lens = (id: Panel, label: string, Ico: LucideIcon, tip: string) => (
    <Btn size="md" active={s.panel === id} data-testid={`tab-${id}`} tip={tip} aria-label={label}
      onClick={() => setPanel(s.panel === id ? 'properties' : id)}>
      <Ico size={20} strokeWidth={1.5} aria-hidden="true" /><span className="max-md:hidden">{label}</span>
    </Btn>
  );
  const zoom = (k: number) => useStore.setState(st => ({ view: { ...st.view, scale: Math.max(1.5, Math.min(600, st.view.scale * k)) } }));
  const in3d = s.viewMode === '3d';
  return (
    <Surface role="toolbar" aria-label="View and history" className="pointer-events-auto flex items-center gap-1 p-1.5">
      <Btn size="icon" onClick={s.undo} disabled={!s.past.length} tip="Undo" shortcut="Ctrl Z" data-testid="undo" aria-label="Undo"><Undo2 size={20} strokeWidth={1.5} /></Btn>
      <Btn size="icon" onClick={s.redo} disabled={!s.future.length} tip="Redo" shortcut="Ctrl ⇧ Z" data-testid="redo" aria-label="Redo"><Redo2 size={20} strokeWidth={1.5} /></Btn>
      <div className="mx-1 h-6 w-px bg-line" />
      <span className="px-1 text-xs text-fg-3 max-md:hidden">Lens</span>
      {lens('sun', 'Sun', Sun, 'Sun: hours of sun on the ground, shadows at any moment')}
      {lens('optimizer', 'Arrange', Sparkles, 'Arrange: let the app suggest the best spots for your trees')}
      <div className="mx-1 h-6 w-px bg-line" />
      {lens('layers', 'Layers', Layers, 'Layers: what is shown, the ground, every object')}
      {!in3d && <>
        <div className="mx-1 h-6 w-px bg-line max-md:hidden" />
        <Btn size="icon" className="max-md:hidden" onClick={() => zoom(1 / 1.25)} tip="Zoom out" shortcut="Ctrl −" aria-label="Zoom out"><Minus size={20} strokeWidth={1.5} /></Btn>
        <Btn size="icon" className="max-md:hidden" onClick={() => zoom(1.25)} tip="Zoom in" shortcut="Ctrl +" aria-label="Zoom in"><Plus size={20} strokeWidth={1.5} /></Btn>
        <Btn size="icon" onClick={() => useStore.setState({ fitRequest: s.fitRequest + 1 })} tip="Show everything" shortcut="F" data-testid="fit" aria-label="Show everything"><Maximize size={20} strokeWidth={1.5} /></Btn>
      </>}
    </Surface>
  );
}
