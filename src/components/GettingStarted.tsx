// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { setPanel, useStore } from '../store';
import { polygonArea } from '../lib/geometry';
import { flattenPath } from '../lib/geometry';
import { Icon } from './icons';
import { motion } from 'motion/react';
import { Surface } from './ui/Button';

/** Shown in Details when nothing is selected: the next step, then a short summary of the garden (DESIGN.md §1). */
export function GettingStarted() {
  const s = useStore();
  const p = s.project;
  const sqft = p.zones.reduce((t, z) => t + Math.abs(polygonArea(flattenPath(z.path))), 0) / 0.09290304;
  const steps: { done: boolean; title: string; text: string; action?: { label: string; run: () => void; testId?: string } }[] = [
    { done: !!p.background || !!p.model, title: 'Show your yard', text: 'Add an aerial photo (or a 3D scan) to trace over. Optional.',
      action: { label: 'Add a photo or scan', run: () => setPanel('layers'), testId: 'gs-photo' } },
    { done: p.zones.length > 0, title: 'Draw where trees can grow', text: 'Click around the edge of the space with Garden area.',
      action: { label: 'Draw a garden area', run: () => s.setTool('zone'), testId: 'gs-zone' } },
    { done: p.plants.length > 0, title: 'Add trees', text: 'Drag a tree from the list on the left onto the plan.' },
    { done: s.showHeatmap && !!s.sun, title: 'Check the sun', text: 'See how many hours of sun each spot gets.',
      action: { label: 'Show the sun', run: () => { useStore.setState({ showHeatmap: true }); setPanel('sun'); }, testId: 'gs-sun' } },
    { done: !!s.opt.layouts, title: 'Arrange', text: 'Let the app suggest the best spots for your trees.',
      action: { label: 'Arrange trees', run: () => setPanel('optimizer'), testId: 'gs-arrange' } },
  ];
  const next = steps.findIndex(x => !x.done);
  return (
    <div className="panel getting-started" data-testid="settings">
      <h3>{next < 0 ? 'Your garden' : 'Getting started'}</h3>
      <ol className="steps">
        {steps.map((st, i) => (
          <li key={st.title} className={`${st.done ? 'done' : ''} ${i === next ? 'next' : ''}`}>
            <span className="dot">{st.done ? <Icon name="check" size={14} /> : i + 1}</span>
            <div>
              <b>{st.title}</b>
              {i === next && <p>{st.text}</p>}
              {i === next && st.action && <button className="primary" data-testid={st.action.testId} onClick={st.action.run}>{st.action.label}</button>}
            </div>
          </li>
        ))}
      </ol>
      <div className="summary">
        <div><b>{p.plants.length}</b><span>trees</span></div>
        <div><b>{p.trellises.length}</b><span>grape rows</span></div>
        <div><b>{Math.round(sqft).toLocaleString()}</b><span>sq ft to plant</span></div>
      </div>
      <button className="wide" data-testid="open-settings" onClick={() => useStore.setState({ settingsOpen: true })}><Icon name="gear" size={18} /> Spacing rules, location & more</button>
    </div>
  );
}

/** Top-left progress chip: "3 of 5 basics". Click opens the checklist; after the last step it celebrates once and goes. */
export function BasicsChip() {
  const s = useStore();
  const p = s.project;
  const done = [!!p.background || !!p.model, p.zones.length > 0, p.plants.length > 0, s.showHeatmap && !!s.sun, !!s.opt.layouts].filter(Boolean).length;
  let celebrated = false;
  try { celebrated = localStorage.getItem('fully-grown:basics-done') === '1'; } catch { /* no storage: show it */ }
  if (done === 5) {
    if (!celebrated) { try { localStorage.setItem('fully-grown:basics-done', '1'); } catch { /* ignore */ } }
    if (celebrated) return null;
  }
  const open = () => useStore.setState({ panel: 'properties', inspector: 'pinned', selection: [] });
  return (
    <Surface className="pointer-events-auto">
      <button className="ui flex h-10 cursor-pointer items-center gap-2.5 rounded-panel px-3.5 text-[13px] text-fg-2 hover:text-fg active:scale-[.97]" onClick={open} data-testid="basics-chip"
        title="Getting started: the five basics">
        <span className="flex gap-[3px]">
          {[0, 1, 2, 3, 4].map(i => (
            <motion.span key={i} className="h-1 w-3.5 rounded-full" initial={false}
              animate={{ backgroundColor: i < done ? 'var(--accent)' : 'var(--line)', scale: i === done - 1 ? [1, 1.25, 1] : 1 }} transition={{ type: 'spring', stiffness: 400, damping: 20 }} />
          ))}
        </span>
        {done === 5 ? 'Basics done. Nice work!' : `${done} of 5 basics`}
      </button>
    </Surface>
  );
}
