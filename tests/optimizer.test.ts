// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import type { Plant, Project, Trellis } from '../src/types';
import { SPECIES_MAP } from '../src/data';
import { allObjects, newArea, newTrellis, newTerrainFace, newWalkPath } from '../src/lib/factory';
import { withGapFill } from '../src/lib/fill';
import { flattenPath } from '../src/lib/geometry';
import { DEFAULT_WEIGHTS, optimize, zoneParticipants, type Layout, type OptInput } from '../src/lib/optimizer/optimizer';
import { evaluateRules } from '../src/lib/rules';
import { applyLayout } from '../src/store';
import { ft } from '../src/lib/units';
import { addPlant, addStructure, addZone, lot } from './helpers';

const run = (project: Project, patch: Partial<OptInput> = {}): Layout[] => {
  const zone = project.zones[0];
  const parts = zoneParticipants(project, zone);
  const layouts = optimize({
    project, species: SPECIES_MAP, zoneId: zone.id, trees: parts.plants, trellises: parts.trellises,
    weights: DEFAULT_WEIGHTS, shrinkToFit: true, seed: 7, iterations: 500, starts: 4, ...patch,
  });
  const replaces = (patch.trees ?? parts.plants).map(p => p.id);
  return layouts.map(l => ({ ...l, replaces }));
};
const straightTrellis = (p: Project, x0: number, y0: number, x1: number, y1: number, patch: Partial<Trellis> = {}) => {
  const t = { ...newTrellis(p, { closed: false, anchors: [{ p: { x: x0, y: y0 }, smooth: false }, { p: { x: x1, y: y1 }, smooth: false }] }), ...patch };
  p.trellises.push(t);
  return t;
};

describe('optimizer', () => {
  it('places a fixed set of trees with no hard-rule violations and never moves locked plants', () => {
    const p = lot(30, 40);
    addStructure(p, 10, 16, 20, 24, 4.5);
    const locked = addPlant(p, 'white_madeira_fig', { x: 5, y: 5 }, { locked: true });
    for (const id of ['reed_avocado', 'fuerte_avocado', 'cara_cara_orange', 'santa_teresa_lemon', 'flora_gold_apricot', 'black_mulberry']) addPlant(p, id, { x: 1, y: 1 });
    const layouts = run(p);
    expect(layouts.length).toBeGreaterThanOrEqual(3);
    expect(layouts.length).toBeLessThanOrEqual(5);
    for (const l of layouts) {
      expect(l.feasible).toBe(true);
      expect(l.didntFit).toHaveLength(0);
      expect(l.plants.map(x => x.speciesId).sort()).toEqual(p.plants.filter(x => !x.locked).map(x => x.speciesId).sort());
      expect(l.plants.some(x => x.id === locked.id)).toBe(false);
      const after = applyLayout(p, l);
      expect(after.plants.find(x => x.id === locked.id)!.pos).toEqual({ x: 5, y: 5 });
      expect(evaluateRules(after).size).toBe(0);
      expect(l.score).toBeGreaterThan(0);
      for (const v of Object.values(l.breakdown)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1.0001); }
    }
  }, 120000);

  it('shrinks to fit in a tight zone, never below the species minimum, and reports what was pruned', () => {
    const p = lot(ft(26), ft(26));
    const trees: Plant[] = ['black_mulberry', 'fuerte_avocado', 'white_madeira_fig', 'cheena_jackfruit'].map(id => addPlant(p, id, { x: 1, y: 1 }));
    const best = run(p, { trees })[0];
    expect(best.pruned.length).toBeGreaterThan(0);
    for (const pl of best.plants) {
      expect(pl.targetCanopyDiameterM).toBeGreaterThanOrEqual(SPECIES_MAP[pl.speciesId].minMaintainableSpreadM! - 1e-9);
      const pr = best.pruned.find(x => x.id === pl.id);
      if (pr) { expect(pl.prunedToFit!.originalDiameterM).toBeCloseTo(pr.originalM); expect(pr.newM).toBeLessThan(pr.originalM); }
      else expect(pl.prunedToFit).toBeUndefined();
    }
    if (best.feasible) expect(evaluateRules(applyLayout(p, best)).size).toBe(0);
    const noShrink = run(p, { trees, shrinkToFit: false })[0];
    expect(noShrink.pruned).toHaveLength(0);
    expect(noShrink.didntFit.length).toBeGreaterThan(0);
    expect(noShrink.plants.length).toBe(trees.length); // never removes a tree, even when it can't fit
    // the crowded ones stay and are flagged by the rules (red), nothing else is
    const flagged = [...evaluateRules(applyLayout(p, noShrink)).keys()];
    expect(flagged.length).toBeGreaterThan(0);
    for (const id of flagged) expect(trees.map(t => t.id)).toContain(id);
  }, 120000);

  it('works on one planting zone at a time: other zones keep their trees', () => {
    const p = lot(30, 20);                    // zone 1: y 0..20
    addZone(p, 0, 26, 30, 46);                // zone 2, separate
    for (let i = 0; i < 3; i++) addPlant(p, 'santa_teresa_lemon', { x: 6 + i * 9, y: 10 }); // in zone 1
    const other = addPlant(p, 'cara_cara_orange', { x: 15, y: 36 });                       // in zone 2
    const parts = zoneParticipants(p, p.zones[0]);
    expect(parts.plants.map(x => x.id)).not.toContain(other.id);
    for (const l of run(p)) {
      for (const pl of l.plants) expect(pl.pos.y).toBeLessThanOrEqual(20);
      const after = applyLayout(p, l);
      expect(after.plants).toHaveLength(4);
      expect(after.plants.find(x => x.id === other.id)!.pos).toEqual({ x: 15, y: 36 });
    }
  }, 120000);

  it('respects no-trunk areas', () => {
    const p = lot(40, 40);
    for (let i = 0; i < 3; i++) addPlant(p, 'santa_teresa_lemon', { x: 1, y: 1 });
    p.areas.push({ id: 'a1', kind: 'area', areaType: 'lawn', label: 'Lawn', locked: false, includeInOptimizer: true, style: {}, hidden: false,
      path: { closed: true, anchors: [{ x: 0, y: 18 }, { x: 40, y: 18 }, { x: 40, y: 40 }, { x: 0, y: 40 }].map(q => ({ p: q, smooth: false })) } });
    for (const l of run(p)) for (const pl of l.plants) expect(pl.pos.y).toBeLessThanOrEqual(18);
  }, 120000);

  it('weights change the result: pollination weight pulls the avocado pair together', () => {
    const p = lot(70, 70);
    addPlant(p, 'reed_avocado', { x: 1, y: 1 });
    addPlant(p, 'fuerte_avocado', { x: 1, y: 1 });
    const zero = { sun: 0, winter: 0, water: 0, pollination: 0, microsite: 0, room: 0 };
    const sep = (l: Layout) => Math.hypot(l.plants[0].pos.x - l.plants[1].pos.x, l.plants[0].pos.y - l.plants[1].pos.y);
    const together = run(p, { weights: { ...zero, pollination: 10 }, iterations: 800 });
    const apart = run(p, { weights: { ...zero, sun: 10 }, iterations: 800 });
    expect(sep(together[0])).toBeLessThanOrEqual(15.2 + 1e-6);
    expect(together[0].breakdown.pollination).toBeCloseTo(1);
    expect(sep(apart[0])).toBeGreaterThan(sep(together[0]) + 5);
  }, 120000);
});

describe('optimizer with trellises', () => {
  it('moves an included trellis and keeps it rule-valid; a straight trellis only rotates to 45° headings', () => {
    const p = lot(30, 30);
    const t = straightTrellis(p, 3, 3, 3 + 1.83 * 5, 4.2, { locked: false, allowRotation: true }); // drawn at ~7.5°
    for (let i = 0; i < 2; i++) addPlant(p, 'cara_cara_orange', { x: 1, y: 1 });
    expect(zoneParticipants(p, p.zones[0]).trellises).toHaveLength(1);
    for (const l of run(p, { iterations: 700 })) {
      expect(l.trellises).toHaveLength(1);
      const pts = flattenPath(l.trellises[0].path);
      const heading = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
      expect(Math.abs(((heading % 45) + 45) % 45 - 22.5)).toBeGreaterThan(22.5 - 0.01); // multiple of 45°
      expect(Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)).toBeCloseTo(Math.hypot(1.83 * 5, 1.2), 6); // rigid move
      const after = applyLayout(p, l);
      expect(evaluateRules(after).size).toBe(0);
      expect(after.trellises[0].id).toBe(t.id);
    }
  }, 120000);

  it('without rotation the trellis keeps its heading; locked trellises do not move', () => {
    const p = lot(30, 30);
    straightTrellis(p, 3, 3, 12, 4.2, { locked: false, allowRotation: false });
    const fixed = straightTrellis(p, 3, 26, 12, 26, { locked: true });
    addPlant(p, 'santa_teresa_lemon', { x: 1, y: 1 });
    const parts = zoneParticipants(p, p.zones[0]);
    expect(parts.trellises.map(x => x.id)).not.toContain(fixed.id);
    for (const l of run(p, { iterations: 500 })) {
      const pts = flattenPath(l.trellises[0].path);
      expect(Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x)).toBeCloseTo(Math.atan2(1.2, 9), 9);
      expect(applyLayout(p, l).trellises.find(x => x.id === fixed.id)!.path).toBe(fixed.path);
    }
  }, 120000);

  it('rotates a curved trellis freely and keeps its shape', () => {
    const p = lot(36, 36);
    const k = 0.5522847498 * 6;
    p.trellises.push({ ...newTrellis(p, { closed: false, anchors: [
      { p: { x: 10, y: 4 }, out: { x: 10, y: 4 + k }, smooth: true }, { p: { x: 4, y: 10 }, in: { x: 4 + k, y: 10 }, smooth: true },
    ] }), locked: false, allowRotation: true });
    addPlant(p, 'white_madeira_fig', { x: 1, y: 1 });
    const L0 = flattenPath(p.trellises[0].path);
    const chord = (q: { x: number; y: number }[]) => Math.hypot(q[q.length - 1].x - q[0].x, q[q.length - 1].y - q[0].y);
    for (const l of run(p, { iterations: 500 })) {
      const pts = flattenPath(l.trellises[0].path);
      expect(chord(pts)).toBeCloseTo(chord(L0), 6);
      expect(evaluateRules(applyLayout(p, l)).size).toBe(0);
    }
  }, 120000);
});

describe('Arrange never deletes anything', () => {
  it('after applying any layout (with gap fill on) every object that was in the scene is still there', () => {
    const p = lot(ft(30), ft(30));
    addStructure(p, 2, 2, 5, 5);
    p.areas.push(newArea(p, { closed: true, anchors: [{ p: { x: 20, y: 3 }, smooth: false }, { p: { x: 24, y: 3 }, smooth: false }, { p: { x: 24, y: 6 }, smooth: false }] }, 'lawn'));
    p.paths.push(newWalkPath(p, { closed: false, anchors: [{ p: { x: 1, y: 8 }, smooth: false }, { p: { x: 8, y: 8 }, smooth: false }] }, 'stairs', 1));
    p.terrain.push(newTerrainFace(p, { closed: true, anchors: [{ p: { x: 0, y: 0 }, smooth: false, z: 0 }, { p: { x: 3, y: 0 }, smooth: false, z: 1 }, { p: { x: 3, y: 3 }, smooth: false, z: 1 }] }));
    straightTrellis(p, 12, 20, 22, 20);
    const trees = ['black_mulberry', 'fuerte_avocado', 'white_madeira_fig', 'cheena_jackfruit', 'garden_rose'].map(id => addPlant(p, id, { x: 1, y: 1 }));
    addPlant(p, 'reed_avocado', { x: 25, y: 25 }, { locked: true });
    addPlant(p, 'cara_cara_orange', { x: 16, y: 12 }, { ignoreRules: true, locked: true });
    p.zones[0].optimizer.fillGaps = true;
    const before = allObjects(p).map(o => o.id);
    for (const shrinkToFit of [true, false]) {
      for (const l of run(p, { trees, shrinkToFit, iterations: 300, starts: 2 })) {
        const filled = withGapFill(applyLayout(p, l), p.zones[0].id);
        const after = new Set(allObjects(filled).map(o => o.id));
        for (const id of before) expect(after.has(id)).toBe(true);
        expect(filled.plants.length).toBe(p.plants.length);
        expect(filled.trellises.length).toBe(p.trellises.length);
        expect(filled.structures.length + filled.paths.length + filled.terrain.length + filled.zones.length)
          .toBe(p.structures.length + p.paths.length + p.terrain.length + p.zones.length);
      }
    }
  }, 180000);
});
