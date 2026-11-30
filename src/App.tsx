// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { lazy, Suspense, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Tooltip } from 'radix-ui';
import { setViewMode, useStore } from './store';
import { useAutosave, useGround, useSiteModel, useSunAnalysis } from './hooks';
import { Canvas } from './components/Canvas';
import { TopBar } from './components/TopBar';
import { OptionBar, Palette, Toolbar } from './components/Toolbar';
import { SettingsPanel } from './components/SettingsPanel';
import { CanvasToolbar } from './components/CanvasToolbar';
import { Dock } from './components/Dock';
import { ContextBar } from './components/ContextBar';
import { CanvasMenu } from './components/CanvasMenu';
import { BasicsChip } from './components/GettingStarted';
import { Btn, Segmented, Surface } from './components/ui/Button';
// three.js is only downloaded the first time the 3D view is opened
const Scene3D = lazy(() => import('./components/Scene3D').then(m => ({ default: m.Scene3D })));

const spring = { type: 'spring', stiffness: 400, damping: 30 } as const;

/** Workspace (DESIGN.md §4): slim top bar, then the plan/3D scene with everything else floating over it. */
export default function App() {
  useSunAnalysis();
  useSiteModel();
  useGround();
  const { pending, dismiss } = useAutosave();
  const loadProject = useStore(s => s.loadProject);
  const viewMode = useStore(s => s.viewMode);
  const ground3d = useStore(s => s.ground3d);
  const settingsOpen = useStore(s => s.settingsOpen);
  const trayOpen = useStore(s => s.trayOpen);

  // Tab or ` switches 2D ↔ 3D (when no text box has the focus)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.key !== 'Tab' && e.key !== '`') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (t.closest('input, textarea, select, [contenteditable], [role=dialog], [role=menu]')) return;
      if (e.key === 'Tab' && t !== document.body && !t.closest('.stage')) return;
      e.preventDefault();
      const st = useStore.getState();
      setViewMode(st.viewMode === '2d' ? st.ground3d : '2d');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <Tooltip.Provider delayDuration={350}>
      <div className="flex h-full flex-col bg-app text-fg">
        <TopBar />
        <main className="relative min-h-0 flex-1 overflow-hidden">
          <CanvasMenu>
            {/* the 2D canvas stays mounted under the 3D view: it owns the keyboard shortcuts and keeps its zoom */}
            <div className="stage absolute inset-0">
              <Canvas />
              {viewMode === '3d' && <Suspense fallback={<div className="view3d loading">Loading 3D view…</div>}><Scene3D /></Suspense>}
            </div>
          </CanvasMenu>

          <ContextBar />

          {/* everything below floats over the scene; the layer itself lets clicks through */}
          <div className="pointer-events-none absolute inset-0 z-10">
            {/* top left: onboarding progress (2D) or the ground the 3D view stands on */}
            <div className="absolute left-4 top-4 flex items-center gap-2">
              {viewMode === '3d'
                ? <Surface className="pointer-events-auto flex items-center gap-2 py-1 pl-3 pr-1">
                    <span className="text-xs text-fg-3">Ground</span>
                    <Segmented size="sm" label="Ground in 3D" value={ground3d} onChange={v => setViewMode(v)}
                      options={[{ value: 'scan', label: 'Site scan', testId: 'view-3d-scan', tip: '3D on the imported site scan' }, { value: 'terrain', label: 'Ground shapes', testId: 'view-3d-terrain', tip: '3D on your ground shapes' }]} />
                  </Surface>
                : <BasicsChip />}
            </div>

            {/* top center: what the current tool does */}
            <div className="absolute left-1/2 top-4 -translate-x-1/2"><OptionBar /></div>

            {/* left: tool rail + plant tray */}
            <div className="absolute left-4 top-1/2 flex max-h-[calc(100%-120px)] -translate-y-1/2 items-start gap-2 max-md:bottom-[76px] max-md:left-2 max-md:right-2 max-md:top-auto max-md:translate-y-0 max-md:flex-col-reverse">
              <Toolbar />
              <AnimatePresence>
                {trayOpen && (
                  <motion.div key="tray" className="flex max-h-[min(560px,calc(100vh-200px))]" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={spring}>
                    <Palette />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* right: Details / Sun / Arrange / Layers */}
            <div className="absolute bottom-[84px] right-4 top-4 flex flex-col items-end max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:z-30">
              <Dock />
            </div>

            {/* bottom center: history, lenses, zoom */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 max-md:bottom-2"><CanvasToolbar /></div>
          </div>

          <AnimatePresence>
            {pending && (
              <motion.div className="absolute left-1/2 top-4 z-40 -translate-x-1/2" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={spring}>
                <Surface className="flex items-center gap-3 py-2 pl-4 pr-2 shadow-pop" data-testid="restore-banner">
                  <span className="text-[13px]">An autosaved design from {new Date(pending.savedAt).toLocaleString()} was found.</span>
                  <Btn variant="primary" size="sm" data-testid="restore-yes" onClick={() => { loadProject(pending.project, pending.background); dismiss(); }}>Restore it</Btn>
                  <Btn size="sm" onClick={dismiss}>Start fresh</Btn>
                </Surface>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
        {settingsOpen && <SettingsPanel />}
      </div>
    </Tooltip.Provider>
  );
}
