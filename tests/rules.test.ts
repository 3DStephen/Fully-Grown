// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { SPECIES_MAP } from '../src/data';
import { newTrellis } from '../src/lib/factory';
import { linkedHeight, plantHeight } from '../src/lib/plants';
import { buildRuleContext, evaluateRules, findValidSpot, plantCircle, plantPenalty } from '../src/lib/rules';
import { ft } from '../src/lib/units';
import { addPlant, addStructure, lot } from './helpers';

const ids = (m: ReturnType<typeof evaluateRules>, id: string) => (m.get(id) ?? []).map(v => v.ruleId);

describe('hard rules', () => {
  it('a plant in the open has no violations', () => {
    const p = lot();
    const a = addPlant(p, 'cara_cara_orange', { x: 15, y: 20 });
    expect(evaluateRules(p).has(a.id)).toBe(false);
  });
  it('canopy gap uses edge-to-edge distance and the larger of the two gaps', () => {
    const p = lot();
    const a = addPlant(p, 'cara_cara_orange', { x: 10, y: 20 }, { targetCanopyDiameterM: 3 });
    const b = addPlant(p, 'cara_cara_orange', { x: 10 + 3 + ft(8) - 0.06, y: 20 }, { targetCanopyDiameterM: 3 });
    let r = evaluateRules(p);
    expect(ids(r, a.id)).toEqual(['canopyGap']);
    expect(ids(r, b.id)).toEqual(['canopyGap']);
    const v = r.get(a.id)![0];
    expect(v.otherObjectId).toBe(b.id);
    expect(v.required).toBeCloseTo(ft(8));
    expect(v.actual).toBeCloseTo(ft(8) - 0.06);
    b.pos.x += 0.04;
    expect(evaluateRules(p).size).toBe(0);
    a.gapOverrideM = ft(12); // per-plant override raises the pair requirement
    r = evaluateRules(p);
    expect(r.get(b.id)![0].required).toBeCloseTo(ft(12));
    a.gapOverrideM = ft(2); // a smaller override does not lower it below the other plant's gap
    expect(evaluateRules(p).size).toBe(0);
  });
  it('structure clearance, including a per-structure override and trunks inside the structure', () => {
    const p = lot();
    const s = addStructure(p, 10, 10, 20, 20);
    const a = addPlant(p, 'santa_teresa_lemon', { x: 15, y: 20 + 1.5 + ft(10) - 0.05 }, { targetCanopyDiameterM: 3 });
    expect(ids(evaluateRules(p), a.id)).toEqual(['structureClearance']);
    s.clearanceOverrideM = ft(5);
    expect(evaluateRules(p).size).toBe(0);
    a.pos = { x: 15, y: 15 };
    const v = evaluateRules(p).get(a.id)!.find(x => x.ruleId === 'structureClearance')!;
    expect(v.actual).toBeLessThan(0);
  });
  it('trunk setback, trunk outside and canopy overhang', () => {
    const p = lot();
    const a = addPlant(p, 'santa_teresa_lemon', { x: ft(3) - 0.05, y: 20 }, { targetCanopyDiameterM: 1 });
    expect(ids(evaluateRules(p), a.id)).toEqual(['trunkSetback']);
    a.pos.x = -1;
    expect(ids(evaluateRules(p), a.id)).toContain('trunkInside');
    // trunk OK (1.5 m in), but a 5 m canopy crosses the line by 1.0 m > 3 ft overhang
    a.pos.x = 1.5; a.targetCanopyDiameterM = 5;
    expect(ids(evaluateRules(p), a.id)).toEqual(['overhang']);
    a.targetCanopyDiameterM = 2 * (1.5 + ft(3)) - 0.01;
    expect(evaluateRules(p).size).toBe(0);
  });
  it('trellis foliage band takes part in the gap rule; vines respect the boundary', () => {
    const p = lot();
    const t = newTrellis(p, { closed: false, anchors: [{ p: { x: 5, y: 10 }, smooth: false }, { p: { x: 25, y: 10 }, smooth: false }] });
    p.trellises.push(t);
    const a = addPlant(p, 'white_madeira_fig', { x: 15, y: 10 + t.foliageHalfWidthM + 1.5 + ft(8) - 0.05 }, { targetCanopyDiameterM: 3 });
    expect(ids(evaluateRules(p), a.id)).toEqual(['trellisGap']);
    a.pos.y += 0.1;
    expect(evaluateRules(p).size).toBe(0);
    t.path = { closed: false, anchors: [{ p: { x: 0.2, y: 10 }, smooth: false }, { p: { x: 0.2, y: 30 }, smooth: false }] };
    expect(ids(evaluateRules(p), t.id)).toContain('vineEdge');
    t.path = { closed: false, anchors: [{ p: { x: -2, y: 10 }, smooth: false }, { p: { x: -2, y: 30 }, smooth: false }] };
    expect(ids(evaluateRules(p), t.id)).toEqual(['vineEdge']);
  });
  it('findValidSpot returns the nearest position that satisfies every rule', () => {
    const p = lot();
    addPlant(p, 'cara_cara_orange', { x: 15, y: 20 }, { targetCanopyDiameterM: 3 });
    const b = addPlant(p, 'cara_cara_orange', { x: 16, y: 20 }, { targetCanopyDiameterM: 3 });
    const ctx = buildRuleContext(p);
    const c = plantCircle(b, p.settings.globalGapM);
    expect(plantPenalty(ctx, c)).toBeGreaterThan(0);
    const spot = findValidSpot(ctx, c, ft(20))!;
    expect(spot).not.toBeNull();
    expect(plantPenalty(ctx, { ...c, pos: spot })).toBe(0);
    expect(Math.hypot(spot.x - 15, spot.y - 20)).toBeLessThan(3 + ft(8) + 0.3);
    expect(findValidSpot(ctx, c, 0.5)).toBeNull();
  });
});

describe('canopy sizing', () => {
  it('linked height: canopy about as tall as wide (ratio 1.05) on top of the trunk, never clamped', () => {
    const sp = SPECIES_MAP['cara_cara_orange'];
    expect(linkedHeight(sp, 2.4384)).toBeCloseTo(sp.trunkHeightM + 2.4384 * 1.05); // 8 ft canopy → 8.4 ft canopy + trunk
    expect(linkedHeight(sp, 100)).toBeCloseTo(sp.trunkHeightM + 105);
    expect(linkedHeight(sp, 0.1)).toBeCloseTo(sp.trunkHeightM + 0.105);
    const p = lot();
    const pl = addPlant(p, 'cara_cara_orange', { x: 5, y: 5 }, { heightLinked: false, heightOverrideM: 2 });
    expect(plantHeight(pl, sp)).toBe(2);
  });
});

describe('planting zones', () => {
  it('trunks must be inside a zone; shared edges between touching zones are not setback lines', async () => {
    const { addZone } = await import('./helpers');
    const p = lot(20, 20);
    addZone(p, 20, 0, 40, 20);                       // touches zone 1 along x = 20
    const a = addPlant(p, 'santa_teresa_lemon', { x: 20.3, y: 10 }, { targetCanopyDiameterM: 2 });
    expect(evaluateRules(p).has(a.id)).toBe(false);  // right on the shared edge: fine
    a.pos = { x: 39.5, y: 10 };
    expect(ids(evaluateRules(p), a.id)).toEqual(['trunkSetback']);
    a.pos = { x: 50, y: 10 };
    expect(ids(evaluateRules(p), a.id)).toContain('trunkInside');
  });
  it('v1 projects with a property boundary migrate to one planting zone', async () => {
    const { migrate } = await import('../src/lib/persistence');
    const old = { schemaVersion: 1, settings: {}, boundary: { id: 'b1', kind: 'boundary', label: 'Property boundary', locked: false, includeInOptimizer: true, style: {}, hidden: false,
      path: { closed: true, anchors: [{ p: { x: 0, y: 0 }, smooth: false }, { p: { x: 9, y: 0 }, smooth: false }, { p: { x: 9, y: 9 }, smooth: false }] } },
      structures: [], areas: [], paths: [], trellises: [{ id: 't1', kind: 'trellis' }], plants: [] };
    const p = migrate(old);
    expect(p.schemaVersion).toBe(5);
    expect(p.zones).toHaveLength(1);
    expect(p.zones[0]).toMatchObject({ id: 'b1', kind: 'zone', label: 'Planting zone 1' });
    expect(p.zones[0].optimizer.weights.sun).toBe(8);
    expect(p.trellises[0].allowRotation).toBe(false);
    expect(p.zones[0].optimizer.weights.room).toBe(7);
    expect(p.settings.trellisGapM).toBeCloseTo(ft(8));
    expect((p as any).boundary).toBeUndefined();
  });
  it('v3 projects migrate to v5 unchanged (no site model, flat ground, no terrain)', async () => {
    const { migrate } = await import('../src/lib/persistence');
    const p = migrate({ schemaVersion: 3, settings: {}, zones: [], structures: [], areas: [], paths: [], trellises: [], plants: [{ id: 'p1', kind: 'plant', locked: true, includeInOptimizer: true }] });
    expect(p.schemaVersion).toBe(5);
    expect(p.model).toBeUndefined();
    expect(p.plants[0].locked).toBe(true);
    expect(p.settings.groundSource).toBe('flat');
    expect(p.terrain).toEqual([]);
  });
  it('v4 → v5: "trees on its ground" becomes the project ground setting; the scan shows in 2D', async () => {
    const { migrate } = await import('../src/lib/persistence');
    const model = { fileName: 'a.fbx', sizeBytes: 1, unitsScale: 1, scale: 1, rotationDeg: 0, offset: { x: 0, y: 0 }, elevationM: 0, visible: true, opacity: 1, castShadows: true };
    const on = migrate({ schemaVersion: 4, settings: {}, zones: [], structures: [], areas: [], paths: [], trellises: [], plants: [], model: { ...model, plantsOnGround: true } });
    expect(on.settings.groundSource).toBe('scan');
    expect(on.model).toMatchObject({ show2d: true });
    expect((on.model as any).plantsOnGround).toBeUndefined();
    const off = migrate({ schemaVersion: 4, settings: {}, zones: [], structures: [], areas: [], paths: [], trellises: [], plants: [], model: { ...model, plantsOnGround: false } });
    expect(off.settings.groundSource).toBe('flat');
  });
});

describe('trellis rules', () => {
  const line = (pts: [number, number][]) => ({ closed: false, anchors: pts.map(([x, y]) => ({ p: { x, y }, smooth: false })) });
  it('uses the trellis clearance (project default or per-trellis override), not the tree gap', () => {
    const p = lot(30, 30);
    const t = newTrellis(p, line([[5, 10], [25, 10]]));
    p.trellises.push(t);
    const a = addPlant(p, 'white_madeira_fig', { x: 15, y: 10 + t.foliageHalfWidthM + 1.5 + ft(5) }, { targetCanopyDiameterM: 3, gapOverrideM: ft(1) });
    expect(ids(evaluateRules(p), a.id)).toEqual(['trellisGap']);   // default trellis clearance 8 ft
    p.settings.trellisGapM = ft(4);
    expect(evaluateRules(p).size).toBe(0);
    t.gapOverrideM = ft(6);
    expect(evaluateRules(p).get(a.id)![0].required).toBeCloseTo(ft(6));
  });
  it('measures clearance to the true nearest point of a curved trellis (no bounding-box penalty)', () => {
    const p = lot(40, 40);
    const R = 8, k = 0.5522847498 * R;
    // quarter-circle trellis of radius 8 m centered on (20, 20)
    const t = newTrellis(p, { closed: false, anchors: [
      { p: { x: 28, y: 20 }, out: { x: 28, y: 20 + k }, smooth: true }, { p: { x: 20, y: 28 }, in: { x: 20 + k, y: 28 }, smooth: true },
    ] });
    p.trellises.push(t);
    // a tree inside the curve's bounding box, but exactly clearance + 5 cm from the arc
    const clearance = p.settings.trellisGapM, r = 1;
    const d = R - t.foliageHalfWidthM - clearance - r - 0.05;
    const a = addPlant(p, 'santa_teresa_lemon', { x: 20 + d * Math.SQRT1_2, y: 20 + d * Math.SQRT1_2 }, { targetCanopyDiameterM: 2 * r });
    expect(evaluateRules(p).has(a.id)).toBe(false);
    a.pos = { x: 20 + (d + 0.1) * Math.SQRT1_2, y: 20 + (d + 0.1) * Math.SQRT1_2 };
    const v = evaluateRules(p).get(a.id)!.find(x => x.ruleId === 'trellisGap')!;
    expect(clearance - v.actual).toBeCloseTo(0.05, 1);              // short by ~5 cm, i.e. measured to the arc itself
  });
  it('keeps vines the structure clearance away, and flags foliage overlapping another trellis', () => {
    const p = lot(30, 30);
    addStructure(p, 10, 10, 14, 14);
    const t = newTrellis(p, line([[5, 12], [9.8, 12]]));
    p.trellises.push(t);
    expect(ids(evaluateRules(p), t.id)).toEqual(['trellisStructure']);
    // just outside the structure but closer than the 10 ft clearance
    t.path = line([[5, 14 + t.foliageHalfWidthM + ft(10) - 0.05], [20, 14 + t.foliageHalfWidthM + ft(10) - 0.05]]);
    expect(ids(evaluateRules(p), t.id)).toEqual(['trellisStructure']);
    t.path = line([[5, 14 + t.foliageHalfWidthM + ft(10) + 0.01], [20, 14 + t.foliageHalfWidthM + ft(10) + 0.01]]);
    expect(evaluateRules(p).has(t.id)).toBe(false);
    t.path = line([[5, 26], [20, 26]]);
    expect(evaluateRules(p).has(t.id)).toBe(false);
    const u = newTrellis(p, line([[12, 26 - 3], [12, 29]]));
    p.trellises.push(u);
    expect(ids(evaluateRules(p), t.id)).toContain('trellisOverlap');
  });
});

describe('autosave migration', () => {
  it('loadSlot upgrades a v1 autosave', async () => {
    const store = new Map<string, unknown>();
    const { vi } = await import('vitest');
    vi.doMock('idb-keyval', () => ({ get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => { store.set(k, v); }, del: async (k: string) => { store.delete(k); } }));
    vi.resetModules();
    const { loadSlot } = await import('../src/lib/persistence');
    store.set('landscaping-tool:working', { savedAt: 1, background: null, project: { schemaVersion: 1, settings: {}, structures: [], areas: [], paths: [], trellises: [], plants: [],
      boundary: { id: 'b1', kind: 'boundary', label: 'Property boundary', locked: false, includeInOptimizer: true, style: {}, hidden: false, path: { closed: true, anchors: [] } } } });
    const snap = await loadSlot('working');
    expect(snap!.project.schemaVersion).toBe(5);
    expect(snap!.project.zones[0].id).toBe('b1');
    vi.doUnmock('idb-keyval');
  });
});

describe('exact-limit tolerance', () => {
  it('vine foliage exactly at the zone-edge clearance passes, with one zone or two touching zones', async () => {
    const { addZone } = await import('./helpers');
    for (const zones of [1, 2]) {
      const p = lot(zones === 1 ? ft(80) : ft(40), ft(30));
      if (zones === 2) addZone(p, ft(40), 0, ft(80), ft(30));   // touching zones: outline comes from a union
      const t = newTrellis(p, { closed: false, anchors: [{ p: { x: ft(10), y: ft(3) }, smooth: false }, { p: { x: ft(52), y: ft(3) }, smooth: false }] });
      t.foliageHalfWidthM = ft(1);   // foliage reaches past the clearance: only the wire counts
      p.trellises.push(t);
      expect(evaluateRules(p).has(t.id)).toBe(false);
      t.path.anchors.forEach(a => { a.p = { ...a.p, y: ft(3) - 0.06 }; });
      t.path = { ...t.path };
      expect(evaluateRules(p).get(t.id)?.map(v => v.ruleId)).toContain('vineEdge'); // 6 cm short is still caught (tolerance is 1.5 in)
    }
  });
});


describe('v2 → v3 migration', () => {
  it('turns "optimizer may not move it" into Locked, and spread into room', async () => {
    const { migrate } = await import('../src/lib/persistence');
    const p = migrate({ schemaVersion: 2, settings: {}, zones: [{ id: 'z', kind: 'zone', optimizer: { weights: { sun: 8, winter: 5, water: 4, pollination: 6, microsite: 4, spread: 2 }, shrinkToFit: true } }],
      structures: [], areas: [], paths: [], plants: [{ id: 'a', locked: false, includeInOptimizer: false }, { id: 'b', locked: false, includeInOptimizer: true }],
      trellises: [{ id: 't', locked: false, includeInOptimizer: false }] });
    expect(p.plants.map(x => [x.locked, x.includeInOptimizer])).toEqual([[true, true], [false, true]]);
    expect(p.trellises[0].locked).toBe(true);
    expect((p.zones[0].optimizer.weights as any).spread).toBeUndefined();
    expect(p.zones[0].optimizer.weights.room).toBe(7);
  });
});

describe('existing foliage (ignore rules)', () => {
  it('may sit outside every zone, is never flagged or moved, but others keep their distance from it', async () => {
    const { optimize, zoneParticipants, DEFAULT_WEIGHTS } = await import('../src/lib/optimizer/optimizer');
    const { computeWarnings } = await import('../src/lib/warnings');
    const p = lot(30, 30);
    const oak = addPlant(p, 'black_mulberry', { x: 33, y: 15 }, { targetCanopyDiameterM: 8, ignoreRules: true, locked: true }); // outside the zone
    const tree = addPlant(p, 'cara_cara_orange', { x: 27, y: 15 }, { targetCanopyDiameterM: 3 });
    const r = evaluateRules(p);
    expect(r.has(oak.id)).toBe(false);
    expect(ids(r, tree.id)).toContain('canopyGap');                      // the orange must clear the existing tree
    expect(computeWarnings(p, SPECIES_MAP).has(oak.id)).toBe(false);
    // a vine row next to it is flagged on the vine row
    const t = newTrellis(p, { closed: false, anchors: [{ p: { x: 26.5, y: 5 }, smooth: false }, { p: { x: 26.5, y: 25 }, smooth: false }] });
    p.trellises.push(t);
    expect(evaluateRules(p).get(t.id)!.some(v => v.ruleId === 'trellisGap' && v.otherObjectId === oak.id)).toBe(true);
    p.trellises = [];
    // the optimizer leaves it alone and keeps the orange clear of it
    oak.locked = false; // even if unlocked, existing foliage never moves
    expect(zoneParticipants(p, p.zones[0]).plants.map(x => x.id)).toEqual([tree.id]);
    const l = optimize({ project: p, species: SPECIES_MAP, zoneId: p.zones[0].id, trees: [tree], weights: DEFAULT_WEIGHTS, shrinkToFit: true, seed: 1, iterations: 400, starts: 2 })[0];
    expect(l.feasible).toBe(true);
    expect(l.plants.map(x => x.id)).toEqual([tree.id]);
    expect(evaluateRules({ ...p, plants: [oak, ...l.plants] }).size).toBe(0);
  }, 60000);
});

describe('tolerance', () => {
  it('ignores shortfalls under 1.5 in', () => {
    const p = lot();
    const a = addPlant(p, 'cara_cara_orange', { x: 10, y: 20 }, { targetCanopyDiameterM: 3 });
    addPlant(p, 'cara_cara_orange', { x: 10 + 3 + ft(8) - 0.03, y: 20 }, { targetCanopyDiameterM: 3 });
    expect(evaluateRules(p).has(a.id)).toBe(false);
  });
});

describe('ignore spacing zone', () => {
  it('plants and vine rows in a zone that ignores spacing are not flagged', async () => {
    const p = lot();
    const a = addPlant(p, 'cara_cara_orange', { x: 10, y: 20 }, { targetCanopyDiameterM: 3 });
    const b = addPlant(p, 'cara_cara_orange', { x: 11, y: 20 }, { targetCanopyDiameterM: 3 });
    expect(evaluateRules(p).has(a.id)).toBe(true);
    p.zones[0].ignoreSpacing = true;
    p.zones = [...p.zones];
    const r = evaluateRules(p);
    expect(r.has(a.id)).toBe(false);
    expect(r.has(b.id)).toBe(false);
  });
});
