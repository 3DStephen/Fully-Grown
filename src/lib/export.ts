// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// JSON export (SPEC §16).
//
// Internal plan space: x = screen right, y = screen up (plan), z = elevation up; meters; right-handed.
//
// Unreal preset  — Z-up, centimeters, left-handed. Unreal's top view shows +X up and +Y right, so
//   (X, Y, Z)_unreal = (y, x, z) × 100. Swapping two axes flips handedness, and the plan looks the same
//   in Unreal's Top viewport as it does here.
// Web/three.js preset — Y-up, meters, right-handed:
//   (X, Y, Z)_three = (x, z, −y). Seen from above with −Z "up the screen", the plan looks the same.
import type { Project, SpeciesMap, Vec2 } from '../types';
import { flattenPath } from './geometry';
import { plantHeight } from './plants';
import { vinePositions } from './trellis';

export type ExportPreset = 'unreal' | 'web';
export interface Vec3 { x: number; y: number; z: number }

const r3 = (n: number) => { const v = Math.round(n * 1000) / 1000; return v === 0 ? 0 : v; };

export function convertPoint(preset: ExportPreset, x: number, y: number, z: number): Vec3 {
  return preset === 'unreal'
    ? { x: r3(y * 100), y: r3(x * 100), z: r3(z * 100) }
    : { x: r3(x), y: r3(z), z: r3(-y) };
}
export const convertLength = (preset: ExportPreset, m: number) => r3(preset === 'unreal' ? m * 100 : m);

export function buildExport(project: Project, species: SpeciesMap, preset: ExportPreset, includeShapes = true, now = new Date()) {
  const P = (p: Vec2, z = 0) => convertPoint(preset, p.x, p.y, z);
  const L = (m: number) => convertLength(preset, m);
  const datum = project.datum ?? { x: 0, y: 0 };
  const rel = (p: Vec2, z = 0) => convertPoint(preset, p.x - datum.x, p.y - datum.y, z);

  const out: Record<string, unknown> = {
    meta: {
      app: 'Fully Grown', schemaVersion: 1, exported: now.toISOString(),
      preset, units: preset === 'unreal' ? 'cm' : 'm', upAxis: preset === 'unreal' ? 'Z' : 'Y',
      handedness: preset === 'unreal' ? 'left' : 'right',
      northAngleDeg: project.settings.northAngleDeg, datum: P(datum),
    },
    plants: project.plants.map(p => {
      const sp = species[p.speciesId];
      const z = p.elevationOverrideM ?? 0;
      return {
        id: p.id, label: p.label, species: p.speciesId, color: p.style.fillColor ?? sp.color,
        position: P(p.pos, z), positionFromDatum: rel(p.pos, z),
        canopyDiameter: L(p.targetCanopyDiameterM), height: L(plantHeight(p, sp)), trunkHeight: L(sp.trunkHeightM),
        pruned: !!p.prunedToFit, originalCanopyDiameter: p.prunedToFit ? L(p.prunedToFit.originalDiameterM) : null,
        locked: p.locked,
        ...(p.ignoreRules ? { existing: true } : {}),
      };
    }),
    vines: project.trellises.flatMap(t => vinePositions(t).map(v => ({
      id: `${t.id}_v${v.index + 1}`, label: v.label, trellisId: t.id, species: t.species,
      color: t.vineOverrides[v.index]?.color ?? species[t.species]?.color,
      position: P(v.pos), positionFromDatum: rel(v.pos),
    }))),
  };
  if (includeShapes) {
    const pts = (path: Parameters<typeof flattenPath>[0]) => flattenPath(path).map(p => P(p));
    const shapes: unknown[] = [];
    for (const z of project.zones) shapes.push({ id: z.id, label: z.label, type: 'plantingZone', closed: true, points: pts(z.path) });
    for (const s of project.structures) shapes.push({ id: s.id, label: s.label, type: 'structure', height: L(s.heightM), closed: true, points: pts(s.path) });
    for (const a of project.areas) shapes.push({ id: a.id, label: a.label, type: 'area', areaType: a.areaType, closed: true, points: pts(a.path) });
    for (const w of project.paths) shapes.push({ id: w.id, label: w.label, type: 'path', style: w.pathStyle, width: L(w.widthM), closed: false, points: pts(w.path) });
    for (const t of project.trellises) shapes.push({ id: t.id, label: t.label, type: 'trellis', height: L(t.heightM), foliageWidth: L(t.foliageHalfWidthM * 2), closed: false, points: pts(t.path) });
    out.shapes = shapes;
  }
  return out;
}
