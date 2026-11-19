// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { setPanel, useStore } from '../store';
import { polygonArea } from '../lib/geometry';
import { flattenPath } from '../lib/geometry';
import { Icon } from './icons';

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
