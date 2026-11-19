// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { lazy, Suspense, useEffect, useRef } from 'react';
import { selectFromList, setPanel, useStore, type Panel } from './store';
import { useAutosave, useGround, useSiteModel, useSunAnalysis } from './hooks';
import { Canvas } from './components/Canvas';
import { TopBar } from './components/TopBar';
import { OptionBar, Palette, Toolbar } from './components/Toolbar';
import { Properties } from './components/Properties';
import { OptimizerPanel } from './components/OptimizerPanel';
import { ViewPanel } from './components/ViewPanel';
import { SunPanel } from './components/SunPanel';
import { SettingsPanel } from './components/SettingsPanel';
// three.js is only downloaded the first time the 3D view is opened
const Scene3D = lazy(() => import('./components/Scene3D').then(m => ({ default: m.Scene3D })));

const TABS: { id: Panel; label: string }[] = [
  { id: 'properties', label: 'Details' }, { id: 'layers', label: 'Layers' }, { id: 'sun', label: 'Sun' }, { id: 'optimizer', label: 'Arrange' },
];

function RightPanel() {
  const panel = useStore(s => s.panel);
  const selection = useStore(s => s.selection);
  // selecting something on the plan always brings its properties up
  const prev = useRef(selection);
  useEffect(() => {
    // a new selection opens Details, except a click in the Layers list (finding things there)
    if (selection !== prev.current && selection.length && panel !== 'properties' && !selectFromList.now) setPanel('properties');
    selectFromList.now = false;
    prev.current = selection;
  }, [selection, panel]);
  const sheetOpen = useStore(s => s.sheetOpen);
  return (
    <div className={`right ${sheetOpen ? '' : 'collapsed'}`}>
      {/* phone layout: the panel is a bottom sheet; this handle folds it */}
      <button className="sheet-handle" aria-label={sheetOpen ? 'Fold panel' : 'Open panel'} onClick={() => useStore.setState({ sheetOpen: !sheetOpen })}><i /></button>
      <div className="tabs">
        {TABS.map(t => (
          <button key={t.id} className={panel === t.id ? 'on' : ''} data-testid={`tab-${t.id}`} onClick={() => { setPanel(t.id); useStore.setState({ sheetOpen: true }); }}>{t.label}</button>
        ))}
      </div>
      <div className="panel-scroll">
        {panel === 'optimizer' ? <OptimizerPanel /> : panel === 'layers' ? <ViewPanel /> : panel === 'sun' ? <SunPanel /> : <Properties />}
      </div>
    </div>
  );
}

export default function App() {
  useSunAnalysis();
  useSiteModel();
  useGround();
  const { pending, dismiss } = useAutosave();
  const loadProject = useStore(s => s.loadProject);
  const viewMode = useStore(s => s.viewMode);
  const settingsOpen = useStore(s => s.settingsOpen);
  return (
    <div className="app">
      <TopBar />
      {pending && (
        <div className="restore" data-testid="restore-banner">
          An autosaved design from {new Date(pending.savedAt).toLocaleString()} was found.
          <button className="primary" data-testid="restore-yes" onClick={() => { loadProject(pending.project, pending.background); dismiss(); }}>Restore it</button>
          <button onClick={dismiss}>Start fresh</button>
        </div>
      )}
      <div className="main">
        <div className="left" aria-label="Add"><Toolbar /><Palette /></div>
        <div className="center">
          <OptionBar />
          {/* the 2D canvas stays mounted under the 3D view: it owns the keyboard shortcuts and keeps its zoom */}
          <div className="stage"><Canvas />{viewMode === '3d' && <Suspense fallback={<div className="view3d loading">Loading 3D view…</div>}><Scene3D /></Suspense>}</div>
        </div>
        <RightPanel />
      </div>
      {settingsOpen && <SettingsPanel />}
    </div>
  );
}
