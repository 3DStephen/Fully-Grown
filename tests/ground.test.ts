// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { autoStructureBase, groundAt, zoneSurface, pathProfile, plantBase, rasterize, terrainGround, terrainOutline, terrainTriangles, triangulate } from '../src/lib/ground';
import { newProject, newTerrainFace, newWalkPath } from '../src/lib/factory';
import { computeSun } from '../src/lib/sun/analysis';
import { SPECIES_MAP } from '../src/data';
import type { PenPath, Project } from '../src/types';
import { addPlant, addStructure, addZone, lot } from './helpers';

const poly = (pts: [number, number, number?][], closed = true): PenPath => ({ closed, anchors: pts.map(([x, y, z]) => ({ p: { x, y }, smooth: false, ...(z != null ? { z } : {}) })) });
/** Flat yard (z 0) from y = 0 north, and a single hillside face dropping 23° to the south (the owner's site, simplified). */
function site(drop = Math.tan((23 * Math.PI) / 180) * 10): Project {
  const p = newProject();
  p.terrain.push(newTerrainFace(p, poly([[0, 0, 0], [30, 0, 0], [30, 30, 0], [0, 30, 0]])));
  p.terrain.push(newTerrainFace(p, poly([[0, 0, 0], [30, 0, 0], [30, -10, -drop], [0, -10, -drop]])));
  return p;
}

describe('terrain and ground heights', () => {
  it('triangulates convex and concave outlines in either winding', () => {
    expect(triangulate([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])).toHaveLength(6);
    const L = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 }, { x: 0, y: 2 }];
    expect(triangulate(L)).toHaveLength(12);
    expect(triangulate(L.slice().reverse())).toHaveLength(12);
  });

  it('terrain faces: flat yard at 0, hillside down to −4.24 m over 10 m (23°)', () => {
    const g = terrainGround(site().terrain)!;
    expect(groundAt(g, { x: 15, y: 15 })).toBeCloseTo(0, 2);
    expect(groundAt(g, { x: 15, y: -5 })).toBeCloseTo(-2.12, 1);
    expect(groundAt(g, { x: 15, y: -9.5 })).toBeCloseTo(-4.03, 1);
    expect(groundAt(g, { x: 200, y: 200 })).toBe(0); // off the surface
    expect(groundAt(null, { x: 1, y: 1 })).toBe(0);  // flat
  });

  it('curved terrain edges interpolate heights between points', () => {
    const p = newProject();
    const f = newTerrainFace(p, poly([[0, 0, 0], [10, 0, 10], [10, 10, 10], [0, 10, 0]]));
    const out = terrainOutline(f);
    expect(out[0].z).toBe(0);
    expect(out.find(q => q.x === 10 && q.y === 0)!.z).toBe(10);
    expect(terrainTriangles([f]).length).toBe(2 * 9);
  });

  it('rasterize keeps the highest surface (a scan’s roof wins over the ground under it)', () => {
    const tris = Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 2, 2, 5, 4, 2, 5, 2, 4, 5]);
    const hf = rasterize(tris, 50)!;
    const g = { hf, place: { offset: { x: 0, y: 0 }, rotationDeg: 0, scale: 1, elevationM: 0 } };
    expect(groundAt(g, { x: 2.6, y: 2.6 })).toBeCloseTo(5, 0);
    expect(groundAt(g, { x: 6, y: 1 })).toBeCloseTo(0, 3);
  });

  it('placement: rotated, scaled, raised grids map back to the plan', () => {
    const hf = rasterize(Float32Array.from([0, 0, 1, 10, 0, 1, 0, 10, 1, 10, 0, 1, 10, 10, 1, 0, 10, 1]), 40)!;
    const g = { hf, place: { offset: { x: 100, y: 0 }, rotationDeg: 90, scale: 2, elevationM: 3 } };
    expect(groundAt(g, { x: 90, y: 10 })).toBeCloseTo(3 + 2 * 1, 3); // grid (5, 5) → plan (100 − 10, 10)
    expect(groundAt(g, { x: 110, y: 10 })).toBe(0);                  // off the rotated footprint
  });

  it('trees and structures stand on the ground; overrides win', () => {
    const p = site();
    const g = terrainGround(p.terrain);
    const t = addPlant(p, 'reed_avocado', { x: 15, y: -5 });
    expect(plantBase(t, g)).toBeCloseTo(-2.12, 1);
    expect(plantBase({ ...t, elevationOverrideM: 1 }, g)).toBe(1);
    const s = addStructure(p, 5, 1, 10, 6, 4);
    expect(autoStructureBase(s, g)).toBeCloseTo(0, 2);
    const s2 = addStructure(p, 5, -6, 10, -1, 4); // on the slope: sits at its low side
    expect(autoStructureBase(s2, g)).toBeLessThan(-2.5);
  });

  it('paths follow the ground; a point with its own height pulls the path to it, blending to the next point', () => {
    const p = site();
    const g = terrainGround(p.terrain);
    const w = newWalkPath(p, poly([[15, 5], [15, -9]], false), 'gravel', 1);
    const prof = pathProfile(w, g, 0.5);
    expect(prof[0].z).toBeCloseTo(0, 2);
    expect(prof[prof.length - 1].z).toBeLessThan(-3.5);
    w.path.anchors[0].z = 1; // raised start point: +1 at the start, fading to 0 at the end
    const raised = pathProfile(w, g, 0.5);
    expect(raised[0].z).toBeCloseTo(1, 2);
    const mid = raised[Math.floor(raised.length / 2)], mid0 = prof[Math.floor(prof.length / 2)];
    expect(mid.z - mid0.z).toBeCloseTo(0.5, 1);
    expect(raised[raised.length - 1].z).toBeCloseTo(prof[prof.length - 1].z, 2);
  });

  it('sun: a hill rising to the south shades the yard below it; the same yard on flat ground does not', () => {
    const p = newProject();
    p.settings.sun.preset = 'winterSolstice';
    p.settings.sun.gridResolutionM = 1;
    addZone(p, 0, 0, 20, 20);
    p.terrain.push(newTerrainFace(p, poly([[-40, -1, 0], [60, -1, 0], [60, 40, 0], [-40, 40, 0]])));
    p.terrain.push(newTerrainFace(p, poly([[-40, -1, 0], [60, -1, 0], [60, -15, 12], [-40, -15, 12]]))); // 12 m bank to the south
    const flat = computeSun(p, SPECIES_MAP, undefined, null)!;
    const hill = computeSun(p, SPECIES_MAP, undefined, terrainGround(p.terrain))!;
    const at = (r: typeof flat, x: number, y: number) => r.grid[Math.floor(y) * r.nx + Math.floor(x)];
    expect(at(flat, 10, 2)).toBeGreaterThan(8);
    expect(at(hill, 10, 2)).toBeLessThan(at(flat, 10, 2) - 3);      // close below the bank: much less winter sun
    expect(at(hill, 10, 18)).toBeGreaterThan(at(hill, 10, 2));      // farther north: more
  });

  it('sun: objects with cast shadow off leave no shadow', () => {
    const p = lot(30, 30);
    p.settings.sun.preset = 'winterSolstice';
    const s = addStructure(p, 10, 10, 20, 14, 6);
    const shaded = computeSun(p, SPECIES_MAP)!;
    s.castShadow = false;
    const open = computeSun(p, SPECIES_MAP)!;
    const c = Math.floor(16 / shaded.cell) * shaded.nx + Math.floor(15 / shaded.cell); // just north of the building
    expect(shaded.grid[c]).toBeLessThan(open.grid[c] - 2);
  });
});

describe('garden areas that do not follow the model', () => {
  // a scan whose "ground" has a 6 m tall tree-canopy bump in the middle of a flat yard
  const bump = () => {
    const tris: number[] = [];
    const quad = (x0: number, y0: number, x1: number, y1: number, z: number) => tris.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z);
    quad(0, 0, 30, 30, 0); quad(10, 10, 20, 20, 6);   // rasterize keeps the highest surface
    return { hf: rasterize(Float32Array.from(tris), 300, 0.1)!, place: { offset: { x: 0, y: 0 }, rotationDeg: 0, scale: 1, elevationM: 0 } };
  };
  it('uses straight lines between the points instead of the canopy under the area', () => {
    const g = bump(), p = lot(30, 30);
    expect(groundAt(g, { x: 15, y: 15 })).toBeGreaterThan(5);
    const surf = zoneSurface(p.zones, g);
    expect(surf(15, 15)).toBeCloseTo(0, 1);                 // the corners are on the flat ground → flat in between
    p.zones[0].path.anchors[0].z = 3;                      // a point snapped to something 3 m up: the surface tilts toward it
    expect(zoneSurface(p.zones, g)(1, 1)).toBeGreaterThan(1);
    p.zones[0].conformToModel = true;                      // opted in: the area follows the scan again (no own surface)
    expect(Number.isNaN(zoneSurface(p.zones, g)(15, 15))).toBe(true);
  });
  it('the sun analysis samples that surface, not the canopy', () => {
    const g = bump(), p = lot(30, 30);
    const flat = computeSun(p, SPECIES_MAP, undefined, g)!;
    p.zones[0].conformToModel = true;
    const follow = computeSun(p, SPECIES_MAP, undefined, g)!;
    const c = Math.floor(15 / p.settings.sun.gridResolutionM) * flat.nx + Math.floor(15 / p.settings.sun.gridResolutionM);
    expect(flat.groundZ![c]).toBeCloseTo(0, 1);
    expect(follow.groundZ![c]).toBeGreaterThan(5);
  }, 60000);
});

describe('canopy mask', () => {
  it('a scanned tree top over a cell blocks the sun unless it is masked as a modelled canopy', async () => {
    const { horizonTan, IDENTITY_PLACE } = await import('../src/lib/ground');
    const n = 40, z = new Float32Array(n * n).fill(0);
    for (let j = 15; j < 25; j++) for (let i = 15; i < 25; i++) z[j * n + i] = 5; // 5 m "canopy" in the scan
    const hf = { nx: n, ny: n, minX: 0, minY: 0, cell: 0.5, z } as never;
    const g = { hf, place: IDENTITY_PLACE };
    expect(horizonTan(g, 10, 10, 0.1, 1, 0)).toBeGreaterThan(1);
    expect(horizonTan(g, 10, 10, 0.1, 1, 0, 120, [{ cx: 10, cy: 10, a: 4, z0: 1, z1: 7 }])).toBeLessThan(0.1);
  });
});
