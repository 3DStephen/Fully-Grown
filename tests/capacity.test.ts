// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { roomLeft } from '../src/lib/capacity';
import { SPECIES_MAP } from '../src/data';
import { DEFAULT_WEIGHTS, optimize, zoneParticipants } from '../src/lib/optimizer/optimizer';
import { evaluateRules } from '../src/lib/rules';
import { applyLayout } from '../src/store';
import { ft } from '../src/lib/units';
import { addPlant, lot } from './helpers';

describe('room left', () => {
  it('counts more 7 ft trees and the longest new vine row in an empty zone', () => {
    const p = lot(ft(30), ft(30));
    // centers must stay 3 ft in: a 24 × 24 ft square; trees 15 ft apart (7 ft canopy + 8 ft gap) → 2 × 2
    const r = roomLeft(p, p.zones[0].id);
    expect(r.trees).toBe(4);
    // longest straight row: the wire stays 3 ft in from each edge (foliage doesn't count) → a 24 ft square,
    // diagonal ≈ 33.9 ft → 5 vines at 6 ft
    expect(r.vineRow.lengthM / 0.3048).toBeGreaterThan(33);
    expect(r.vineRow.lengthM / 0.3048).toBeLessThan(34);
    expect(r.vineRow.vines).toBe(5);
  });
  it('trees already placed use up room; auto-filled beds do not', () => {
    const p = lot(ft(30), ft(30));
    addPlant(p, 'cara_cara_orange', { x: ft(8), y: ft(8) });
    const before = roomLeft(p, p.zones[0].id).trees;
    expect(before).toBeLessThan(4);
    p.areas.push({ id: 'bed', kind: 'area', areaType: 'bed', label: 'Planting bed', locked: false, includeInOptimizer: false, style: {}, hidden: false, generatedBy: p.zones[0].id,
      path: { closed: true, anchors: [[0, 0], [ft(30), 0], [ft(30), ft(30)], [0, ft(30)]].map(([x, y]) => ({ p: { x, y }, smooth: false })) } });
    expect(roomLeft(p, p.zones[0].id).trees).toBe(before);
  });
});

describe('optimizer leaves room for more trees', () => {
  it('with the room priority, trees hug the edges and more room is left than when it is off', () => {
    const p = lot(ft(60), ft(45));
    for (let i = 0; i < 3; i++) addPlant(p, 'santa_teresa_lemon', { x: 1, y: 1 });
    const zone = p.zones[0], parts = zoneParticipants(p, zone);
    const zero = { sun: 0, winter: 0, water: 0, pollination: 0, microsite: 0, room: 0 };
    const go = (weights: typeof DEFAULT_WEIGHTS) => optimize({ project: p, species: SPECIES_MAP, zoneId: zone.id, trees: parts.plants, weights, shrinkToFit: true, seed: 3, iterations: 900, starts: 3 })[0];
    const tight = go({ ...zero, room: 10 });
    const loose = go({ ...zero, water: 1 });
    expect(tight.feasible).toBe(true);
    expect(evaluateRules(applyLayout(p, { ...tight, replaces: parts.plants.map(x => x.id) })).size).toBe(0);
    expect(tight.roomLeft!.trees).toBeGreaterThanOrEqual(loose.roomLeft!.trees);
    expect(tight.roomLeft!.trees).toBeGreaterThanOrEqual(3);
    // placements are on the 2 in grid
    for (const pl of tight.plants) {
      expect(Math.abs(pl.pos.x / ft(1 / 6) - Math.round(pl.pos.x / ft(1 / 6)))).toBeLessThan(1e-6);
      expect(Math.abs(pl.pos.y / ft(1 / 6) - Math.round(pl.pos.y / ft(1 / 6)))).toBeLessThan(1e-6);
    }
  }, 120000);
});
