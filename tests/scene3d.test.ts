// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { labelFade, objectFocus, stairSteps, pathPolygons, planToWorld, presetCamera, sceneBounds, sceneSun, worldToPlan } from '../src/lib/scene3d';
import { newProject, newWalkPath } from '../src/lib/factory';
import { addPlant, addStructure, lot } from './helpers';
import type { PenPath } from '../src/types';

// the scrubber is local clock time (DECISIONS.md), so pin the zone the site is in
process.env.TZ = 'America/Los_Angeles';

describe('3D viewer helpers', () => {
  it('maps plan ↔ world like the Web export preset (Y up, plan +y → −Z)', () => {
    expect(planToWorld(2, 3, 4)).toEqual([2, 4, -3]);
    expect(worldToPlan(...planToWorld(2, 3, 0))).toEqual({ x: 2, y: 3 });
  });

  it('bounds cover zones, structures and canopies; empty plans get a default', () => {
    const p = lot(30, 40);
    addStructure(p, 10, 10, 20, 20);
    addPlant(p, 'reed_avocado', { x: 35, y: 5 }, { targetCanopyDiameterM: 6 }); // canopy reaches x = 38
    const b = sceneBounds(p);
    expect(b.minX).toBeCloseTo(0); expect(b.maxX).toBeCloseTo(38); expect(b.maxY).toBeCloseTo(40);
    expect(b.radius).toBeGreaterThan(20);
    expect(sceneBounds(newProject()).radius).toBe(30);
  });

  it('sun light follows the scrubber: noon in June is high, 2 AM is night', () => {
    const s = newProject().settings;
    const noon = sceneSun(s, { date: '2025-06-21', minutes: 12 * 60 });
    expect(noon.night).toBe(false);
    expect(noon.month).toBe(6);
    expect(noon.dir!.altitudeDeg).toBeGreaterThan(60);
    const night = sceneSun(s, { date: '2025-06-21', minutes: 2 * 60 });
    expect(night.night).toBe(true);
    expect(night.dir).toBeNull();
    expect(sceneSun(s, { date: 'garbage', minutes: 0 }).night).toBe(true);
  });

  it('path polygons: one band per segment, a joint disc between segments', () => {
    const path: PenPath = { closed: false, anchors: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }].map(p => ({ p, smooth: false })) };
    const w = newWalkPath(newProject(), path, 'gravel', 1);
    const { bands, joints } = pathPolygons(w);
    expect(bands).toHaveLength(2);
    expect(joints).toEqual([{ x: 10, y: 0 }]);
    expect(bands[0].map(p => p.y).sort()).toEqual([-0.5, -0.5, 0.5, 0.5]);
  });

  it('preset cameras look at the plan center from above the ground', () => {
    const b = sceneBounds(lot(30, 40));
    for (const preset of ['iso', 'top', 'south'] as const) {
      const c = presetCamera(preset, b);
      expect(c.target).toEqual(planToWorld(15, 20, 0));
      expect(c.position[1]).toBeGreaterThan(5);
    }
    expect(presetCamera('south', b).position[2]).toBeGreaterThan(-20); // south of the plan = larger world Z
    expect(presetCamera('top', b).position[1]).toBeGreaterThan(presetCamera('iso', b).position[1]);
  });

  it('fly-to focus: trees aim at the canopy, structures at half height, unknown ids give null', () => {
    const p = lot();
    const t = addPlant(p, 'reed_avocado', { x: 5, y: 5 });
    const s = addStructure(p, 10, 10, 20, 20, 6);
    expect(objectFocus(p, t.id)!.center).toEqual({ x: 5, y: 5 });
    expect(objectFocus(p, t.id)!.height).toBeGreaterThan(0);
    expect(objectFocus(p, s.id)).toMatchObject({ center: { x: 15, y: 15 }, height: 3 });
    expect(objectFocus(p, 'nope')).toBeNull();
  });

  it('labels: full within 50 ft, shrink and fade to nothing at 150 ft', () => {
    const ft = (f: number) => f * 0.3048;
    expect(labelFade(ft(10))).toEqual({ k: 1, opacity: 1 });
    expect(labelFade(ft(50))).toEqual({ k: 1, opacity: 1 });
    expect(labelFade(ft(150)).opacity).toBe(0);
    expect(labelFade(ft(400)).opacity).toBe(0);
    const mid = labelFade(ft(100));
    expect(mid.opacity).toBeCloseTo(0.5);
    expect(mid.k).toBeCloseTo(0.7);
    expect(labelFade(ft(149)).k).toBeGreaterThanOrEqual(0.4);   // appears small, not as a dot
  });
});

describe('stairs in 3D', () => {
  it('become real steps: one block per ~6.5 in of rise, topped at stepped heights', () => {
    const w = newWalkPath(newProject(), { closed: false, anchors: [{ p: { x: 0, y: 0 }, smooth: false, z: 0 }, { p: { x: 4, y: 0 }, smooth: false, z: 1.65 }] }, 'stairs', 1);
    const tris = stairSteps(w, null, 0);
    const tops = new Set<number>();
    for (let i = 2; i < tris.length; i += 3) tops.add(Math.round(tris[i] * 100) / 100);
    for (const z of [0.17, 0.33, 0.5, 0.66, 0.83, 0.99, 1.16, 1.32, 1.49, 1.65]) expect([...tops].some(t => Math.abs(t - z) < 0.02)).toBe(true); // 10 treads
    expect(Math.max(...tops)).toBeCloseTo(1.65, 2);
  });
  it('a flat stair is one slab', () => {
    const w = newWalkPath(newProject(), { closed: false, anchors: [{ p: { x: 0, y: 0 }, smooth: false }, { p: { x: 2, y: 0 }, smooth: false }] }, 'stairs', 1);
    expect(stairSteps(w, null, 0).length).toBeGreaterThan(0);
  });
});
