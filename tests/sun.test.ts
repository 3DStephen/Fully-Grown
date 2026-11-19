// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { SPECIES_MAP } from '../src/data';
import { computeSun } from '../src/lib/sun/analysis';
import { buildPrimitives, rayHits } from '../src/lib/sun/primitives';
import { shadowShapes } from '../src/lib/sun/shadows';
import { buildSamples, sampleDays, sunDirection } from '../src/lib/sun/solar';
import { computeWarnings } from '../src/lib/warnings';
import { bbox } from '../src/lib/geometry';
import { ft } from '../src/lib/units';
import { addPlant, addStructure, lot } from './helpers';

const LAT = 32.7157, LON = -117.1611;
// solar noon in San Diego on the winter solstice ≈ 11:47 PST = 19:47 UTC
const NOON = new Date(Date.UTC(2025, 11, 21, 19, 47));

describe('sun position', () => {
  it('at solar noon the sun is due south (northern hemisphere), so shadows point north', () => {
    const d = sunDirection(NOON, LAT, LON, 0);
    expect(Math.abs(d.x)).toBeLessThan(0.02);
    expect(d.y).toBeLessThan(0);                       // sun toward −Y (south) → shadow toward +Y (north)
    expect(d.altitudeDeg).toBeCloseTo(90 - LAT - 23.44, 0);
  });
  it('a structure shadow points north at solar noon, and follows the north angle', () => {
    const p = lot(60, 60);
    addStructure(p, 28, 28, 32, 32, 5);
    const shape = (north: number) => {
      const d = sunDirection(NOON, LAT, LON, north);
      return bbox(shadowShapes(p, SPECIES_MAP, d, 12).flatMap(s => s.rings.flat()));
    };
    const s0 = shape(0);
    expect(s0.maxY).toBeGreaterThan(32 + 5);            // reaches well north of the building
    expect(s0.minY).toBeCloseTo(28, 1);
    expect(s0.minX).toBeGreaterThan(27.8); expect(s0.maxX).toBeLessThan(32.2);
    const s90 = shape(90);                               // true north now points to plan +X
    expect(s90.maxX).toBeGreaterThan(32 + 5);
    expect(s90.maxY).toBeLessThan(32.2);
    const s180 = shape(180);
    expect(s180.minY).toBeLessThan(28 - 5);
  });
  it('morning sun is in the east, afternoon in the west; summer days are longer', () => {
    const am = sunDirection(new Date(Date.UTC(2025, 5, 21, 16, 0)), LAT, LON, 0); // 9 am PDT
    const pm = sunDirection(new Date(Date.UTC(2025, 5, 22, 0, 0)), LAT, LON, 0);  // 5 pm PDT
    expect(am.x).toBeGreaterThan(0.3); expect(pm.x).toBeLessThan(-0.3);
    const hours = (preset: 'summerSolstice' | 'winterSolstice') => {
      const s = buildSamples(sampleDays({ preset, gridResolutionM: 1 }), LAT, LON, 0);
      return s.count * s.dtHours;
    };
    expect(hours('summerSolstice')).toBeGreaterThan(13.5);
    expect(hours('winterSolstice')).toBeLessThan(10.2);
    expect(sampleDays({ preset: 'growingSeason', gridResolutionM: 1 })).toHaveLength(35);
    expect(sampleDays({ preset: 'annual', gridResolutionM: 1 })).toHaveLength(53);
  });
});

describe('ray tests', () => {
  it('canopy, trunk and structure block rays that pass through them', () => {
    const p = lot(40, 40);
    addStructure(p, 10, 10, 14, 14, 3);
    const pl = addPlant(p, 'cara_cara_orange', { x: 30, y: 30 });
    const prims = buildPrimitives(p, SPECIES_MAP);
    const prism = prims.find(q => q.type === 'prism')!;
    const canopy = prims.find(q => q.type === 'canopy' && q.id === pl.id)!;
    const trunk = prims.find(q => q.type === 'trunk')!;
    const up = [0, 0, 1] as const, slant = [0, -Math.SQRT1_2, Math.SQRT1_2] as const; // 45° sun to the south
    expect(rayHits(prism, 12, 12, 0.05, ...up)).toBe(true);
    expect(rayHits(prism, 12, 16, 0.05, ...slant)).toBe(true);    // 2 m north of a 3 m wall, 45° sun
    expect(rayHits(prism, 12, 17.5, 0.05, ...slant)).toBe(false); // 3.5 m north: clear
    expect(rayHits(prism, 12, 8, 0.05, ...slant)).toBe(false);    // south side: clear
    expect(rayHits(canopy, 30, 30, 0.05, ...up)).toBe(true);
    expect(rayHits(canopy, 30 + canopy.a + 0.1, 30, 0.05, ...up)).toBe(false);
    expect(rayHits(trunk, 30, 30.3, 0.05, ...slant)).toBe(true);
    expect(rayHits(trunk, 30.5, 30.3, 0.05, ...slant)).toBe(false);
  });
});

describe('heatmap', () => {
  it('ground north of a building gets less sun than ground south of it; canopy density matters', () => {
    const p = lot(30, 40);
    p.settings.sun = { preset: 'winterSolstice', gridResolutionM: ft(2) };
    addStructure(p, 10, 18, 20, 22, 5);
    const r = computeSun(p, SPECIES_MAP)!;
    const at = (x: number, y: number) => r.grid[Math.floor((y - r.minY) / r.cell) * r.nx + Math.floor((x - r.minX) / r.cell)];
    expect(at(15, 24)).toBeLessThan(0.5);
    expect(at(15, 12)).toBeGreaterThan(8);
    expect(at(15, 20)).toBe(0); // inside the footprint
    expect(r.maxHours).toBeLessThan(10.2);

    // deciduous tree: leaf-off in December shades far less than an evergreen of the same size
    const q = lot(30, 40);
    q.settings.sun = { preset: 'winterSolstice', gridResolutionM: ft(2) };
    const fig = addPlant(q, 'white_madeira_fig', { x: 8, y: 15 }, { targetCanopyDiameterM: 4 });
    const orange = addPlant(q, 'cara_cara_orange', { x: 22, y: 15 }, { targetCanopyDiameterM: 4 });
    const r2 = computeSun(q, SPECIES_MAP)!;
    const at2 = (x: number, y: number) => r2.grid[Math.floor((y - r2.minY) / r2.cell) * r2.nx + Math.floor((x - r2.minX) / r2.cell)];
    expect(at2(8, 18)).toBeGreaterThan(at2(22, 18) + 1);
    expect(r2.plantHours[fig.id]).toBeGreaterThan(8);
    expect(r2.plantHours[orange.id]).toBeGreaterThan(8);
  });
  it('per-plant sun hours drop in the shade of a tall building and raise a warning', () => {
    const p = lot(30, 40);
    addStructure(p, 5, 10, 25, 14, 12);
    const shaded = addPlant(p, 'santa_teresa_lemon', { x: 15, y: 18.5 }, { targetCanopyDiameterM: 2 });
    const open = addPlant(p, 'santa_teresa_lemon', { x: 15, y: 34 }, { targetCanopyDiameterM: 2 });
    p.settings.sun = { preset: 'winterSolstice', gridResolutionM: ft(2) };
    const r = computeSun(p, SPECIES_MAP)!;
    expect(r.plantHours[shaded.id]).toBeLessThan(2);
    expect(r.plantHours[open.id]).toBeGreaterThan(8);
    const w = computeWarnings(p, SPECIES_MAP, r);
    expect(w.get(shaded.id)!.some(x => x.id === 'sun')).toBe(true);
    expect((w.get(open.id) ?? []).some(x => x.id === 'sun')).toBe(false);
  });
});

describe('horticultural warnings', () => {
  it('chill hours, pollination partner, mixed water and canopy size', () => {
    const p = lot(60, 60);
    const apricot = addPlant(p, 'flora_gold_apricot', { x: 10, y: 50 });
    const reed = addPlant(p, 'reed_avocado', { x: 10, y: 10 });
    const fuerte = addPlant(p, 'fuerte_avocado', { x: 50, y: 50 });
    let w = computeWarnings(p, SPECIES_MAP, null);
    expect(w.get(apricot.id)!.find(x => x.id === 'chill')!.message).toMatch(/needs up to 400 chill hours; your site averages 154 h \(73-314\)/);
    expect(w.get(reed.id)!.some(x => x.id === 'pollination')).toBe(true);
    fuerte.pos = { x: 20, y: 10 };
    w = computeWarnings(p, SPECIES_MAP, null);
    expect((w.get(reed.id) ?? []).some(x => x.id === 'pollination')).toBe(false);
    const fig = addPlant(p, 'white_madeira_fig', { x: 10, y: 17 }, { targetCanopyDiameterM: 1 });
    w = computeWarnings(p, SPECIES_MAP, null);
    expect(w.get(fig.id)!.map(x => x.id)).toEqual(expect.arrayContaining(['water', 'size']));
    expect(w.get(reed.id)!.some(x => x.id === 'water')).toBe(true);
  });
});

describe('heatmap under canopies', () => {
  const grid = (r: any) => (x: number, y: number) => r.grid[Math.floor((y - r.minY) / r.cell) * r.nx + Math.floor((x - r.minX) / r.cell)];
  it('a dense tree in an open field is not shaded by itself; its shadow falls outside it', () => {
    const p = lot(30, 40);
    p.settings.sun = { preset: 'winterSolstice', gridResolutionM: ft(2) };
    addPlant(p, 'reed_avocado', { x: 15, y: 15 }, { targetCanopyDiameterM: 5 }); // density 0.9
    const at = grid(computeSun(p, SPECIES_MAP)!);
    for (const [x, y] of [[15, 15], [13.5, 15], [16.5, 15], [15, 13.5], [15, 16.5]]) expect(at(x, y)).toBeGreaterThan(9.3); // ≈ full winter day
    expect(at(15, 19.5)).toBeLessThan(at(15, 15) - 2);  // just north of the canopy: in its winter shadow
  });
  it('a canopy shaded on one side shows less sun on that side', () => {
    const p = lot(30, 40);
    p.settings.sun = { preset: 'annual', gridResolutionM: ft(1) };
    addStructure(p, 4, 5, 11.5, 25, 9);                           // tall building just west of the tree
    addPlant(p, 'cara_cara_orange', { x: 15, y: 15 }, { targetCanopyDiameterM: 4 });
    const r = computeSun(p, SPECIES_MAP)!;
    const at = grid(r);
    expect(at(13.4, 15)).toBeLessThan(at(16.6, 15) - 0.5);       // west half gets less (afternoon sun blocked)
    expect(at(16.6, 15)).toBeGreaterThan(r.plantHours[Object.keys(r.plantHours)[0]] - 1.5);
  });
  it('beds under a canopy still use ground-level sun', () => {
    const p = lot(30, 40);
    p.settings.sun = { preset: 'summerSolstice', gridResolutionM: ft(2) }; // high sun: the ground under the canopy is shaded
    addPlant(p, 'reed_avocado', { x: 15, y: 15 }, { targetCanopyDiameterM: 6 });
    p.areas.push({ id: 'bed', kind: 'area', areaType: 'flowerBed', label: 'Bed', locked: false, includeInOptimizer: false, style: {}, hidden: false,
      path: { closed: true, anchors: [[14, 14], [16, 14], [16, 16], [14, 16]].map(([x, y]) => ({ p: { x, y }, smooth: false })) } });
    const r = computeSun(p, SPECIES_MAP)!;
    expect(r.areaHours.bed).toBeLessThan(grid(r)(15, 15) - 5);  // bed under a 90% dense canopy vs the canopy itself
  });
});

describe('heatmap surfaces', () => {
  it('ground view: a tree shades the ground under itself; canopy view: its top is sunnier than the shaded ground', async () => {
    const { lot, addPlant } = await import('./helpers');
    const { computeSun } = await import('../src/lib/sun/analysis');
    const { SPECIES_MAP } = await import('../src/data');
    const p = lot(30, 30);
    p.settings.sun.preset = 'summerSolstice';
    addPlant(p, 'reed_avocado', { x: 15, y: 15 }, { targetCanopyDiameterM: 4 });
    const r = computeSun(p, SPECIES_MAP)!;
    const c = Math.floor(15 / r.cell) * r.nx + Math.floor(15 / r.cell);
    const open = Math.floor(5 / r.cell) * r.nx + Math.floor(5 / r.cell);
    expect(r.groundGrid[c]).toBeLessThan(r.groundGrid[open] - 4); // dense evergreen: deep shade under it
    expect(r.grid[c]).toBeGreaterThan(r.groundGrid[c] + 4);       // its own top is in the sun
    expect(r.groundGrid[open]).toBeCloseTo(r.grid[open], 5);      // away from trees both agree
  });
});
