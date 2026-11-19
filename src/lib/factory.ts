// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { nanoid } from 'nanoid';
import { PLANTED_AREAS, type AnyObject, type Area, type AreaType, type Id, type PathStyle, type PenPath, type Plant, type PlantingZone, type Project, type Settings, type Species, type Structure, type TerrainFace, type Trellis, type Vec2, type WalkPath, type ZoneOptimizerPrefs } from '../types';
import { GRAPE, SITE } from '../data';
import { DEFAULT_WEIGHTS, DEFAULTS } from './config';
import { ft } from './units';
import { nextPlantLabel } from './plants';

const id = (prefix: string) => `${prefix}_${nanoid(6)}`;
const count = (n: number, word: string) => `${word} ${n + 1}`;
const base = (label: string, includeInOptimizer: boolean) => ({ label, locked: false, includeInOptimizer, style: {}, hidden: false });

export function defaultSettings(): Settings {
  const { label, ...climate } = SITE;
  return {
    location: { label: label ?? 'San Diego, CA', lat: SITE.lat ?? 32.7157, lon: SITE.lon ?? -117.1611 },
    climate,
    northAngleDeg: 0,
    globalGapM: DEFAULTS.globalGapM,
    trellisGapM: DEFAULTS.trellisGapM,
    vineEdgeClearanceM: DEFAULTS.vineEdgeClearanceM,
    structureClearanceM: DEFAULTS.structureClearanceM,
    overhangM: DEFAULTS.overhangM,
    trunkSetbackM: DEFAULTS.trunkSetbackM,
    gridSpacingM: DEFAULTS.gridSpacingM,
    groundSource: 'flat',
    snapToGrid: true, snapToPoints: true, snapStepM: DEFAULTS.snapStepM,
    sun: { preset: 'annual', gridResolutionM: ft(1) },
  };
}

export function newProject(): Project {
  return { schemaVersion: 5, settings: defaultSettings(), zones: [], structures: [], areas: [], paths: [], trellises: [], plants: [], overrideZones: [], terrain: [] };
}

export function newPlant(project: Project, sp: Species, pos: Vec2, extra: Plant[] = []): Plant {
  return {
    ...base(nextPlantLabel(project, sp, extra), true), id: id('p'), kind: 'plant', speciesId: sp.id, pos,
    targetCanopyDiameterM: sp.defaultTargetSpreadM!, heightLinked: true,
  };
}
export const defaultZonePrefs = (): ZoneOptimizerPrefs => ({
  weights: { ...DEFAULT_WEIGHTS }, shrinkToFit: true, fillGaps: false, fillMinWidthM: DEFAULTS.fillMinWidthM, fillMaxSizeM: DEFAULTS.fillMaxSizeM, fillClearanceM: DEFAULTS.fillClearanceM,
});
export const newZone = (project: Project, path: PenPath): PlantingZone => ({
  ...base(count(project.zones.length, 'Garden area'), true), id: id('z'), kind: 'zone', path, optimizer: defaultZonePrefs(),
});
export const newStructure = (project: Project, path: PenPath): Structure => ({
  ...base(count(project.structures.length, 'Building'), true), id: id('s'), kind: 'structure', path, heightM: DEFAULTS.structureHeightM, inScan: true,
});
export const newTerrainFace = (project: Project, path: PenPath): TerrainFace => ({
  ...base(count(project.terrain.length, 'Ground shape'), false), id: id('g'), kind: 'terrain', path,
});
export const AREA_NAMES: Record<AreaType, string> = { hardscape: 'Patio', lawn: 'Lawn', bed: 'Planting bed', flowerBed: 'Flower bed', vegGarden: 'Vegetable garden', groundcover: 'Groundcover' };
export const newArea = (project: Project, path: PenPath, areaType: AreaType): Area => ({
  ...base(count(project.areas.filter(a => a.areaType === areaType).length, AREA_NAMES[areaType]), false), id: id('a'), kind: 'area', areaType, path,
  ...(PLANTED_AREAS.includes(areaType) ? { sunRequirement: 'full' as const } : {}),
});
export const newWalkPath = (project: Project, path: PenPath, pathStyle: PathStyle, widthM: number): WalkPath => ({
  ...base(count(project.paths.length, 'Path'), false), id: id('w'), kind: 'path', path, pathStyle, widthM,
});
export const newTrellis = (project: Project, path: PenPath): Trellis => ({
  ...base('Grape Vine', true), locked: true, id: id('t'), kind: 'trellis', path, species: 'grape',
  vineSpacingM: GRAPE.vineSpacingM!.default, heightM: GRAPE.trellisHeightM!, foliageHalfWidthM: GRAPE.foliageHalfWidthM!, allowRotation: false, vineOverrides: {},
});

export function allObjects(p: Project): AnyObject[] {
  return [...p.terrain, ...p.zones, ...p.areas, ...p.paths, ...p.structures, ...p.trellises, ...p.plants];
}
export const findObject = (p: Project, objId: Id): AnyObject | undefined => allObjects(p).find(o => o.id === objId);

export function removeObjects(p: Project, ids: Set<Id>) {
  p.zones = p.zones.filter(o => !ids.has(o.id));
  p.structures = p.structures.filter(o => !ids.has(o.id));
  p.areas = p.areas.filter(o => !ids.has(o.id));
  p.paths = p.paths.filter(o => !ids.has(o.id));
  p.trellises = p.trellises.filter(o => !ids.has(o.id));
  p.plants = p.plants.filter(o => !ids.has(o.id));
  p.terrain = p.terrain.filter(o => !ids.has(o.id));
}

/** Default stroke/fill per object (SPEC §7.4); user Style overrides win. */
export function resolvedStyle(o: AnyObject, speciesColor?: string) {
  const d = ((): { stroke: string; strokeOpacity: number; fill: string; fillOpacity: number } => {
    switch (o.kind) {
      case 'zone': return { stroke: '#000000', strokeOpacity: 1, fill: '#ffffff', fillOpacity: 0 };
      case 'structure': return { stroke: '#3B4A5A', strokeOpacity: 1, fill: '#3B4A5A', fillOpacity: 0.25 };
      case 'area': return ({
        hardscape: { stroke: '#8A8F98', strokeOpacity: 1, fill: '#C9CCD1', fillOpacity: 1 },
        lawn: { stroke: '#6FA35A', strokeOpacity: 1, fill: '#BFE3A8', fillOpacity: 1 },
        bed: { stroke: '#7E8F4E', strokeOpacity: 1, fill: '#DCE5C3', fillOpacity: 1 },
        flowerBed: { stroke: '#C2588F', strokeOpacity: 1, fill: '#F4C6DD', fillOpacity: 1 },
        vegGarden: { stroke: '#8C6A3F', strokeOpacity: 1, fill: '#E6D5B3', fillOpacity: 1 },
        groundcover: { stroke: '#5E9C76', strokeOpacity: 1, fill: '#CDE8D6', fillOpacity: 1 },
      })[o.areaType];
      case 'path': return ({
        dirt: { stroke: '#D8C3A0', strokeOpacity: 1, fill: '#D8C3A0', fillOpacity: 1 },
        gravel: { stroke: '#D5D5D2', strokeOpacity: 1, fill: '#D5D5D2', fillOpacity: 1 },
        flagstone: { stroke: '#B9B2A6', strokeOpacity: 1, fill: '#B9B2A6', fillOpacity: 1 },
        stairs: { stroke: '#BDBDBD', strokeOpacity: 1, fill: '#BDBDBD', fillOpacity: 1 },
      })[o.pathStyle];
      case 'trellis': return { stroke: '#7A5230', strokeOpacity: 1, fill: GRAPE.color, fillOpacity: 0.2 };
      case 'plant': return { stroke: speciesColor ?? '#2F5D3A', strokeOpacity: 0.8, fill: speciesColor ?? '#2F5D3A', fillOpacity: 0.3 };
      case 'terrain': return { stroke: '#8a7a5c', strokeOpacity: 1, fill: '#c9b99a', fillOpacity: 0.35 };
    }
  })();
  return {
    stroke: o.style.strokeColor ?? d.stroke, strokeOpacity: o.style.strokeOpacity ?? d.strokeOpacity,
    fill: o.style.fillColor ?? d.fill, fillOpacity: o.style.fillOpacity ?? d.fillOpacity,
  };
}

/** Copies of objects for Alt-drag duplicate: new ids, same everything else. Trees get a fresh label and are unlocked. */
export function duplicateObjects(p: Project, ids: Id[]): AnyObject[] {
  const out: AnyObject[] = [];
  for (const objId of ids) {
    const o = findObject(p, objId);
    if (!o) continue;
    const prefix = { zone: 'z', structure: 's', area: 'a', path: 'w', trellis: 't', plant: 'p', terrain: 'g' }[o.kind];
    const copy = structuredClone(o) as AnyObject;
    copy.id = id(prefix);
    if (copy.kind === 'plant') { copy.locked = false; delete copy.prunedToFit; }
    if (copy.kind === 'area') delete copy.generatedBy;
    out.push(copy);
  }
  return out;
}

export function addObject(p: Project, o: AnyObject) {
  switch (o.kind) {
    case 'zone': p.zones.push(o); break;
    case 'structure': p.structures.push(o); break;
    case 'area': p.areas.push(o); break;
    case 'path': p.paths.push(o); break;
    case 'trellis': p.trellises.push(o); break;
    case 'plant': p.plants.push(o); break;
    case 'terrain': p.terrain.push(o); break;
  }
}
