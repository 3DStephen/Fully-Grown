// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { SPECIES_MAP } from '../src/data';
import { buildExport, convertPoint } from '../src/lib/export';
import { newTrellis } from '../src/lib/factory';
import { addPlant, addStructure, lot } from './helpers';

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vec = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z];

describe('export transforms', () => {
  it('unreal: Z-up, centimeters, left-handed', () => {
    const X = vec(convertPoint('unreal', 1, 0, 0)), Y = vec(convertPoint('unreal', 0, 1, 0)), Z = vec(convertPoint('unreal', 0, 0, 1));
    expect(Z).toEqual([0, 0, 100]);                // elevation stays on Z, in cm
    expect(Y).toEqual([100, 0, 0]);                // plan "up" → Unreal +X (up in Unreal's top view)
    expect(X).toEqual([0, 100, 0]);                // plan "right" → Unreal +Y
    expect(cross(X, Y)[2]).toBeLessThan(0);        // image of a right-handed basis is left-handed
  });
  it('web: Y-up, meters, right-handed', () => {
    const X = vec(convertPoint('web', 1, 0, 0)), Y = vec(convertPoint('web', 0, 1, 0)), Z = vec(convertPoint('web', 0, 0, 1));
    expect(Z).toEqual([0, 1, 0]);
    expect(X).toEqual([1, 0, 0]);
    expect(Y).toEqual([0, 0, -1]);
    cross(X, Y).forEach((v, i) => expect(v).toBeCloseTo(Z[i])); // handedness preserved
  });
  it('exports plants, vines and shapes with datum-relative positions', () => {
    const p = lot(30, 40);
    p.datum = { x: 2, y: 3 };
    p.settings.northAngleDeg = 12.5;
    const a = addPlant(p, 'reed_avocado', { x: 12, y: 8 }, { locked: true, targetCanopyDiameterM: 3, prunedToFit: { originalDiameterM: 4 } });
    addStructure(p, 20, 20, 25, 28, 4.572);
    p.trellises.push(newTrellis(p, { closed: false, anchors: [{ p: { x: 5, y: 30 }, smooth: false }, { p: { x: 5 + 1.83 * 3, y: 30 }, smooth: false }] }));
    const u = buildExport(p, SPECIES_MAP, 'unreal') as any;
    expect(u.meta).toMatchObject({ preset: 'unreal', units: 'cm', upAxis: 'Z', handedness: 'left', northAngleDeg: 12.5, schemaVersion: 1 });
    expect(u.plants[0]).toMatchObject({
      id: a.id, label: 'Reed Avocado', species: 'reed_avocado', color: '#2F5D3A',
      position: { x: 800, y: 1200, z: 0 }, positionFromDatum: { x: 500, y: 1000, z: 0 },
      canopyDiameter: 300, trunkHeight: 61, pruned: true, originalCanopyDiameter: 400, locked: true,
    });
    expect(u.vines).toHaveLength(3);
    expect(u.vines[0]).toMatchObject({ label: 'Grape #1', species: 'grape', color: '#5E6BC4' });
    expect(u.shapes.map((s: any) => s.type)).toEqual(['plantingZone', 'structure', 'trellis']);
    expect(u.shapes[1].height).toBeCloseTo(457.2);
    expect(u.shapes[0].points).toHaveLength(4);
    const w = buildExport(p, SPECIES_MAP, 'web', false) as any;
    expect(w.meta).toMatchObject({ units: 'm', upAxis: 'Y', handedness: 'right' });
    expect(w.plants[0].position).toEqual({ x: 12, y: 0, z: -8 });
    expect(w.plants[0].canopyDiameter).toBe(3);
    expect(w.shapes).toBeUndefined();
  });
});
