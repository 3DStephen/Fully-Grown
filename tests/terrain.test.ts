// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { newProject, newTerrainFace, newWalkPath, newTrellis } from '../src/lib/factory';
import { coincidentTerrainPoints, extrudeEdge, faceSlopeDeg, setTerrainZ } from '../src/lib/terrain';
import { terrainGround } from '../src/lib/ground';
import { drapePolygon, pathRibbon, terrainMesh, trellisBoxes } from '../src/lib/scene3d';
import type { PenPath } from '../src/types';

const poly = (pts: [number, number, number?][], closed = true): PenPath => ({ closed, anchors: pts.map(([x, y, z]) => ({ p: { x, y }, smooth: false, ...(z != null ? { z } : {}) })) });
const DEG23 = Math.tan((23 * Math.PI) / 180);

describe('terrain tool', () => {
  it('extruding an edge adds a face outward and lower; with Down = Out × tan 23° the new face slopes 23°', () => {
    const p = newProject();
    const yard = newTerrainFace(p, poly([[0, 0, 0], [30, 0, 0], [30, 30, 0], [0, 30, 0]])); // counter-clockwise
    const path = extrudeEdge(yard, 0, 10, 10 * DEG23)!;                                   // edge (0,0)→(30,0): outward is south
    expect(path.anchors.map(a => [a.p.x, a.p.y, +(a.z ?? 0).toFixed(3)])).toEqual([[0, 0, 0], [0, -10, -4.245], [30, -10, -4.245], [30, 0, 0]]);
    const hill = newTerrainFace(p, path);
    expect(faceSlopeDeg(hill)).toBeCloseTo(23, 1);
    expect(faceSlopeDeg(yard)).toBeCloseTo(0, 5);
    // same edge of a clockwise outline still goes outward
    const cw = newTerrainFace(p, poly([[0, 0, 0], [0, 30, 0], [30, 30, 0], [30, 0, 0]]));
    expect(extrudeEdge(cw, 3, 10, 1)!.anchors[1].p).toEqual({ x: 30, y: -10 });
  });

  it('points shared by faces are welded: raising one raises all of them', () => {
    const p = newProject();
    p.terrain.push(newTerrainFace(p, poly([[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]])));
    p.terrain.push(newTerrainFace(p, extrudeEdge(p.terrain[0], 0, 5, 2)!));
    expect(coincidentTerrainPoints(p, { x: 10, y: 0 })).toHaveLength(2);
    setTerrainZ(p, { x: 10, y: 0 }, 1.5);
    expect(p.terrain[0].path.anchors[1].z).toBe(1.5);
    expect(p.terrain[1].path.anchors[3].z).toBe(1.5);
    expect(p.terrain[0].path.anchors[0].z).toBe(0);
  });
});

describe('3D geometry on the ground', () => {
  const p = newProject();
  p.terrain.push(newTerrainFace(p, poly([[-50, 0, 0], [50, 0, 0], [50, 50, 0], [-50, 50, 0]])));
  p.terrain.push(newTerrainFace(p, poly([[-50, 0, 0], [50, 0, 0], [50, -10, -10 * DEG23], [-50, -10, -10 * DEG23]])));
  const g = terrainGround(p.terrain);

  it('a flat area is split finely and follows the slope; on flat ground it stays two triangles', () => {
    const sq = [{ x: 0, y: -8 }, { x: 4, y: -8 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(drapePolygon(sq, null, 0.04).length).toBe(2 * 9);
    const d = drapePolygon(sq, g, 0.04, 0.75);
    expect(d.length / 9).toBeGreaterThan(100);
    let lo = Infinity, hi = -Infinity;
    for (let i = 2; i < d.length; i += 3) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
    expect(hi).toBeCloseTo(0.04, 2);
    expect(lo).toBeCloseTo(-8 * DEG23 + 0.04, 1);
  });

  it('path ribbons and vine rows follow the slope', () => {
    const w = newWalkPath(p, poly([[0, 5], [0, -9]], false), 'gravel', 1);
    const r = pathRibbon(w, g, 0.06);
    const zs = Array.from(r).filter((_, i) => i % 3 === 2);
    expect(Math.max(...zs)).toBeCloseTo(0.06, 2);
    expect(Math.min(...zs)).toBeLessThan(-3.5);
    const t = newTrellis(p, poly([[5, 5], [5, -9]], false));
    const boxes = trellisBoxes(t, [{ x: 5, y: 5 }, { x: 5, y: -9 }], g, 0.5, 0.3);
    expect(boxes.length / (36 * 3)).toBe(28); // 14 m in 0.5 m boxes, 12 triangles each
    const flat = trellisBoxes(t, [{ x: 5, y: 5 }, { x: 5, y: -9 }], null, 0.5, 0.3);
    expect(flat.length / (36 * 3)).toBe(1);
    t.elevationOffsetM = 0.5;
    const raised = trellisBoxes(t, [{ x: 5, y: 5 }, { x: 5, y: 4 }], g, 0.5, 0.3);
    expect(Math.min(...Array.from(raised).filter((_, i) => i % 3 === 2))).toBeCloseTo(0.8, 2);
  });

  it('terrain mesh: each face triangulated with its own point heights', () => {
    const m = terrainMesh(p.terrain);
    expect(m.length).toBe(4 * 9);
    expect(Math.min(...Array.from(m).filter((_, i) => i % 3 === 2))).toBeCloseTo(-10 * DEG23, 3);
  });
});
