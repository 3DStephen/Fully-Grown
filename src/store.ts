// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { create } from 'zustand';
import { produce, type Draft } from 'immer';
import { useMemo } from 'react';
import type { AreaType, Id, PathStyle, Plant, Project, Vec2 } from './types';
import { DEFAULTS } from './lib/config';
import { newProject } from './lib/factory';
import type { SunResult } from './lib/sun/analysis';
import { isMovable, type Layout } from './lib/optimizer/optimizer';
import { withGapFill } from './lib/fill';
import { syncCustomSpecies } from './data';
import type { CamPreset, ShadeMode } from './lib/scene3d';
import type { LoadedModel, TopImage } from './lib/model';
import type { Ground } from './lib/ground';

export type Tool = 'select' | 'zone' | 'structure' | 'area' | 'path' | 'trellis' | 'terrain' | 'datum' | 'measure';
/** scale = px per meter; rot = clockwise screen rotation of the whole plan in degrees (view only, never saved in the project) */
export interface View { cx: number; cy: number; scale: number; rot: number }

const ROT_KEY = 'landscaping-tool:viewRotation';
function savedRotation(): number {
  try { const v = parseFloat(localStorage.getItem(ROT_KEY) ?? ''); return isFinite(v) ? v : 0; } catch { return 0; }
}
/** Switch the right-panel tab. Leaving the Optimizer tab ends any layout preview. */
export function setPanel(panel: Panel) {
  useStore.setState(st => ({ panel, opt: panel === 'optimizer' ? st.opt : { ...st.opt, preview: -1 } }));
}
/** Set by the Layers list right before it selects something, so the panel stays on Layers for that one change. */
export const selectFromList = { now: false };
export type ViewChoice = '2d' | 'scan' | 'terrain';
/** 2D plan, 3D with the scan as the ground mesh, or 3D with the terrain model. The 3D camera is kept across switches. */
export const setViewMode = (v: ViewChoice) => useStore.setState(v === '2d' ? { viewMode: '2d' } : { viewMode: '3d', ground3d: v });
export const setCamPreset = (preset: CamPreset) => useStore.setState(st => ({ camRequest: { preset, n: st.camRequest.n + 1 } }));
export const flyToSelection = () => useStore.setState(st => ({ flyRequest: { id: st.selection[0] ?? null, n: st.flyRequest.n + 1 } }));
export function setViewRotation(deg: number) {
  const rot = ((((deg + 180) % 360) + 360) % 360) - 180; // −180..180
  try { localStorage.setItem(ROT_KEY, String(rot)); } catch { /* storage unavailable */ }
  useStore.setState(st => ({ view: { ...st.view, rot } }));
}
const HISTORY_CAP = 200;

export type Panel = 'properties' | 'layers' | 'sun' | 'optimizer';

export interface BgAlign { stage: 'image' | 'plan'; imagePts: Vec2[]; planPts: Vec2[] }

export interface AppState {
  project: Project; past: Project[]; future: Project[];
  revision: number;                 // bumps on every project change (drives autosave)
  fileName: string;
  tool: Tool; selection: Id[]; selAnchor: { id: Id; index: number } | null;
  areaType: AreaType; pathStyle: PathStyle; pathWidthM: number;
  panel: Panel;                     // right-panel tab
  settingsOpen: boolean;            // ⚙ Settings dialog
  /** Details panel: 'auto' opens on selection and closes on deselect, 'closed' stays shut until asked, 'pinned' stays open */
  inspector: 'auto' | 'closed' | 'pinned';
  /** the plant tray (Plants on the tool rail) is open */
  trayOpen: boolean;
  sheetOpen: boolean;               // phone layout: the details sheet is expanded
  showGrid: boolean; showLabels: boolean; showBackground: boolean; showHeatmap: boolean; showSunPath: boolean; heatmapOpacity: number;
  /** heatmap shows sun on the ground everywhere (default) or on tree canopies where trees stand */
  view: View; fitRequest: number;
  /** 3D viewer (display only, never saved): which view is shown, clay/color look, camera requests. */
  viewMode: '2d' | '3d'; shade3d: ShadeMode;
  /** 3D view: draw trees and vines as plant models from the plant library (public/splats) where one exists. */
  plantModels3d: boolean;
  /** "Create a Picture": cameras waiting to be photographed by the 3D view (components/PictureTaker.tsx), and progress text while it works. */
  pictureJob: { shots: import('./lib/render/types').Shot[]; n: number } | null;
  pictureBusy: string | null;
  /** The picture studio (components/PictureStudio.tsx): open or not, and the picture to show when it opens. */
  studioOpen: boolean; studioPick: string | null;
  /** which mesh the 3D view shows as the ground: the imported scan or the hand-built terrain */
  ground3d: 'scan' | 'terrain';
  /** last 3D camera, so switching 2D ↔ 3D comes back to the same view (not saved) */
  cam3d: { pos: [number, number, number]; target: [number, number, number] } | null;
  showZones: boolean;
  /** what everything stands on right now (from settings.groundSource; null = flat) */
  ground: Ground | null;
  scanTop: TopImage | null;
  camRequest: { preset: CamPreset; n: number };   // n bumps to re-apply the same preset
  flyRequest: { id: Id | null; n: number };        // fly the 3D camera to an object
  /** the object placed or drawn last; the next time 3D opens it starts on this object (then this is cleared) */
  lastPlacedId: Id | null;
  /** Parsed site model (three.js objects, never saved) and its load state. */
  modelObj: (LoadedModel & { fileName: string }) | null;
  modelStatus: { state: 'idle' | 'loading' | 'ready' | 'missing' | 'error'; message?: string };
  ghostSpecies: string | null;
  dragging: boolean;
  /** a number box is being drag-adjusted: edits skip history (one checkpoint at the start) and the sun waits */
  scrubbing: boolean;
  sun: SunResult | null; sunProgress: number | null;
  scrub: { enabled: boolean; date: string; minutes: number };
  bgBlob: Blob | null; bgAlign: BgAlign | null;
  opt: {
    running: boolean; progress: number; message: string;
    layouts: Layout[] | null; preview: number; // -1 = current design
    zoneId: Id | null;                         // planting zone being optimized
  };
  update: (fn: (p: Draft<Project>) => void, opts?: { history?: boolean }) => void;
  checkpoint: () => void;
  undo: () => void; redo: () => void;
  loadProject: (p: Project, bg: Blob | null, fileName?: string) => void;
  setTool: (t: Tool) => void;
}

export const useStore = create<AppState>()(set => ({
  project: newProject(), past: [], future: [], revision: 0, fileName: 'garden.plants',
  tool: 'select', selection: [], selAnchor: null,
  areaType: 'lawn', pathStyle: 'gravel', pathWidthM: DEFAULTS.pathWidthM,
  panel: 'properties', settingsOpen: false, inspector: 'auto', trayOpen: false, sheetOpen: true,
  showGrid: true, showLabels: true, showBackground: true, showHeatmap: false, showSunPath: true, heatmapOpacity: 0.7,
  view: { cx: 0, cy: 0, scale: 20, rot: savedRotation() }, fitRequest: 0,
  viewMode: '2d', shade3d: 'color', plantModels3d: false, pictureJob: null, pictureBusy: null, studioOpen: false, studioPick: null, ground3d: 'scan', cam3d: null, showZones: true, ground: null, scanTop: null,
  camRequest: { preset: 'iso', n: 0 }, flyRequest: { id: null, n: 0 }, lastPlacedId: null,
  modelObj: null, modelStatus: { state: 'idle' },
  ghostSpecies: null, dragging: false, scrubbing: false,
  sun: null, sunProgress: null,
  scrub: { enabled: false, date: `${DEFAULTS.referenceYear}-06-21`, minutes: 12 * 60 },
  bgBlob: null, bgAlign: null,
  opt: { running: false, progress: 0, message: '', layouts: null, preview: -1, zoneId: null },

  update: (fn, opts) => set(s => {
    const next = produce(s.project, fn);
    if (next === s.project) return s;
    const history = opts?.history ?? !s.scrubbing;
    return {
      project: next, revision: s.revision + 1,
      ...(history ? { past: [...s.past.slice(-(HISTORY_CAP - 1)), s.project], future: [] } : {}),
    };
  }),
  checkpoint: () => set(s => ({ past: [...s.past.slice(-(HISTORY_CAP - 1)), s.project], future: [] })),
  undo: () => set(s => {
    if (!s.past.length) return s;
    return { project: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.project, ...s.future], revision: s.revision + 1, selAnchor: null };
  }),
  redo: () => set(s => {
    if (!s.future.length) return s;
    return { project: s.future[0], future: s.future.slice(1), past: [...s.past, s.project], revision: s.revision + 1, selAnchor: null };
  }),
  loadProject: (p, bg, fileName) => set(s => ({
    project: p, bgBlob: bg, past: [], future: [], selection: [], selAnchor: null, revision: s.revision + 1,
    sun: null, fitRequest: s.fitRequest + 1, fileName: fileName ?? s.fileName,
    opt: { ...s.opt, layouts: null, preview: -1, zoneId: null },
  })),
  setTool: t => set({ tool: t, selAnchor: null, ghostSpecies: null }),
}));

/** Project with an optimizer layout applied: the plants it replaces are swapped out, moved trellises get new paths. */
export function applyLayout(project: Project, layout: Layout): Project {
  const replaces = new Set(layout.replaces ?? project.plants.filter(isMovable).map(p => p.id));
  const plants: Plant[] = [...project.plants.filter(p => !replaces.has(p.id)), ...layout.plants];
  const moved = new Map(layout.trellises.map(t => [t.id, t.path]));
  const trellises = project.trellises.map(t => (moved.has(t.id) ? { ...t, path: moved.get(t.id)! } : t));
  return { ...project, plants, trellises };
}

/** What the canvas shows: the working project, or an optimizer layout preview. */
export function useDisplayProject(): Project {
  const project = useStore(s => s.project);
  const layouts = useStore(s => s.opt.layouts);
  const preview = useStore(s => s.opt.preview);
  const zoneId = useStore(s => s.opt.zoneId);
  return useMemo(() => {
    if (!layouts || preview < 0 || !layouts[preview]) return project;
    const next = applyLayout(project, layouts[preview]);
    // gap fill follows the previewed layout (sun classification uses the latest heatmap)
    return zoneId ? withGapFill(next, zoneId, useStore.getState().sun) : next;
  }, [project, layouts, preview, zoneId]);
}

// keep user-defined plants registered with the species lists whenever the project changes
syncCustomSpecies(useStore.getState().project.customSpecies);
useStore.subscribe(st => syncCustomSpecies(st.project.customSpecies));
