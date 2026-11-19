// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import type { PenPath, Plant, Project, Structure, Vec2 } from '../src/types';
import { SPECIES_MAP } from '../src/data';
import { newPlant, newProject, newStructure, newZone } from '../src/lib/factory';

export const rectPath = (x0: number, y0: number, x1: number, y1: number): PenPath => ({
  closed: true,
  anchors: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map(p => ({ p, smooth: false })),
});

/** Project with one rectangular planting zone (meters). */
export function lot(w = 30, h = 40): Project {
  const p = newProject();
  p.zones.push(newZone(p, rectPath(0, 0, w, h)));
  return p;
}
export function addZone(p: Project, x0: number, y0: number, x1: number, y1: number) {
  const z = newZone(p, rectPath(x0, y0, x1, y1));
  p.zones.push(z);
  return z;
}
export function addPlant(p: Project, speciesId: string, pos: Vec2, patch: Partial<Plant> = {}): Plant {
  const pl = { ...newPlant(p, SPECIES_MAP[speciesId], pos), ...patch };
  p.plants.push(pl);
  return pl;
}
export function addStructure(p: Project, x0: number, y0: number, x1: number, y1: number, heightM = 4.5): Structure {
  const s = { ...newStructure(p, rectPath(x0, y0, x1, y1)), heightM };
  p.structures.push(s);
  return s;
}
