// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { applyPlacement, buildSplatScene, cleanCloud, detectUp, emptyCloud, hash01, measureCloud, parsePly, pickAsset, place, proceduralTree, upRotation, writePly, UP_AXES } from '../src/lib/render';
import type { SplatAsset, SplatCloud, SplatLibrary, UpAxis } from '../src/lib/render';
import { newTrellis } from '../src/lib/factory';
import { addPlant, lot } from './helpers';

const tree = () => proceduralTree({ canopyDiameterM: 3, heightM: 4, trunkHeightM: 1, leafRgb: [0.2, 0.4, 0.15], splats: 6000, seed: 7 });
/** The same cloud stored with a different axis pointing up (inverse of upRotation). */
function stored(c: SplatCloud, up: UpAxis): SplatCloud {
  const R = upRotation(up), out = emptyCloud(c.count);
  out.scale.set(c.scale); out.rot.set(c.rot); out.color.set(c.color); out.opacity.set(c.opacity);
  for (let i = 0; i < c.count; i++) {
    const [x, y, z] = [c.pos[i * 3], c.pos[i * 3 + 1], c.pos[i * 3 + 2]];
    out.pos.set([R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z], i * 3);   // transpose
  }
  return out;
}
const asset = (c: SplatCloud, up: UpAxis, extra: Partial<SplatAsset> = {}): SplatAsset => ({ id: 'a', speciesId: 'reed_avocado', file: 'a.ply', maturity: 'mature', season: 'summer', light: 'noon', measured: measureCloud(c, up), addedAt: '', ...extra });

describe('splat files', () => {
  it('writes and reads back the same splats', () => {
    const c = tree(), back = parsePly(writePly(c));
    expect(back.count).toBe(c.count);
    for (const k of [0, 17, c.count - 1]) {
      for (let j = 0; j < 3; j++) { expect(back.pos[k * 3 + j]).toBeCloseTo(c.pos[k * 3 + j], 4); expect(back.scale[k * 3 + j]).toBeCloseTo(c.scale[k * 3 + j], 4); expect(back.color[k * 3 + j]).toBeCloseTo(c.color[k * 3 + j], 4); }
      expect(back.opacity[k]).toBeCloseTo(c.opacity[k], 4);
    }
  });
  it('refuses files that are not splat .ply', () => {
    expect(() => parsePly(new TextEncoder().encode('hello'))).toThrow(/Not a .ply/);
    expect(() => parsePly(new TextEncoder().encode('ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nend_header\n0\n'))).toThrow(/binary/);
  });
  it('reads plain colored point files too (uchar red green blue, no splat fields)', () => {
    const head = new TextEncoder().encode('ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n');
    const bytes = new Uint8Array(head.length + 15); bytes.set(head);
    const v = new DataView(bytes.buffer, head.length); v.setFloat32(0, 1, true); v.setFloat32(4, 2, true); v.setFloat32(8, 3, true); v.setUint8(12, 255); v.setUint8(13, 0); v.setUint8(14, 51);
    const c = parsePly(bytes);
    expect([...c.pos]).toEqual([1, 2, 3]); expect(c.color[0]).toBe(1); expect(c.color[2]).toBeCloseTo(0.2); expect(c.opacity[0]).toBe(1);
  });
});

describe('measuring a plant model', () => {
  it('finds which way is up, whatever axis the file uses', () => {
    for (const up of UP_AXES) { const d = detectUp(stored(tree(), up)); expect(d.up, up).toBe(up); expect(d.confident, up).toBe(true); }
  });
  it('measures ground, height, trunk position and canopy width', () => {
    const m = measureCloud(tree(), '+z');
    expect(m.groundZ).toBeCloseTo(0, 0); expect(m.height).toBeGreaterThan(3.6); expect(m.height).toBeLessThan(4.1);
    expect(Math.hypot(m.trunkX, m.trunkY)).toBeLessThan(0.15);
    expect(m.canopyDiameter).toBeGreaterThan(2.6); expect(m.canopyDiameter).toBeLessThan(3.4);
    expect(m.trunkHeight).toBeGreaterThan(0.3); expect(m.trunkHeight).toBeLessThan(1.8);
    const y = measureCloud(stored(tree(), '-y'), '-y');
    expect(y.height).toBeCloseTo(m.height, 3); expect(y.canopyDiameter).toBeCloseTo(m.canopyDiameter, 3);
  });
  it('drops faint, huge and stray blobs and nothing else', () => {
    const c = tree(), n = c.count;
    c.opacity[10] = 0.01;                               // faint
    c.scale.set([50, 50, 50], 20 * 3);                  // a background smear
    c.pos.set([40, 0, 2], 30 * 3);                      // a floater far away
    const { cloud, report } = cleanCloud(c);
    expect(report).toEqual({ kept: n - 3, faint: 1, huge: 1, stray: 1 }); expect(cloud.count).toBe(n - 3);
  });
});

describe('placing models on the plan', () => {
  it('trunk on the plant, foot on the ground, canopy as wide as planned, in any file orientation', () => {
    for (const up of ['+z', '+y', '-x'] as UpAxis[]) {
      const c = stored(tree(), up), a = asset(c, up), m = a.measured, R = upRotation(up);
      const p = place(a, { id: 'p1', speciesId: 'reed_avocado', pos: { x: 10, y: 20 }, baseZ: 1.5, canopyDiameterM: 6, heightM: m.height * (6 / m.canopyDiameter) });
      // the model's foot, in file coordinates (inverse of the up rotation = transpose)
      const foot = [m.trunkX, m.trunkY, m.groundZ], file = (q: number[]): [number, number, number] => [R[0] * q[0] + R[3] * q[1] + R[6] * q[2], R[1] * q[0] + R[4] * q[1] + R[7] * q[2], R[2] * q[0] + R[5] * q[1] + R[8] * q[2]];
      const f = applyPlacement(p.matrix, file(foot));
      expect(f[0]).toBeCloseTo(10, 5); expect(f[1]).toBeCloseTo(20, 5); expect(f[2]).toBeCloseTo(1.5, 5);
      const edge = applyPlacement(p.matrix, file([m.trunkX + m.canopyDiameter / 2, m.trunkY, m.groundZ + m.height]));
      expect(Math.hypot(edge[0] - 10, edge[1] - 20)).toBeCloseTo(3, 5); expect(edge[2] - 1.5).toBeCloseTo(p.heightM, 5);
      expect(p.heightClamped).toBe(false); expect(p.scaleZ).toBeCloseTo(p.scaleXY, 6);
    }
  });
  it('canopy width always wins; height is met only within the stretch limit', () => {
    const a = asset(tree(), '+z'), t = { id: 'p1', speciesId: 'reed_avocado', pos: { x: 0, y: 0 }, baseZ: 0, canopyDiameterM: 3 };
    const tall = place(a, { ...t, heightM: 30 });
    expect(tall.heightClamped).toBe(true); expect(tall.scaleZ / tall.scaleXY).toBeCloseTo(1.3, 6);
    const ok = place(a, { ...t, heightM: a.measured.height * (3 / a.measured.canopyDiameter) * 1.1 });
    expect(ok.heightClamped).toBe(false); expect(ok.scaleZ / ok.scaleXY).toBeCloseTo(1.1, 6);
    expect(place(a, { ...t, heightM: 30 }, { uniform: true }).scaleZ).toBe(tall.scaleXY);
  });
  it('a plant keeps its turn forever; different plants get different turns', () => {
    const a = asset(tree(), '+z'), t = { speciesId: 'reed_avocado', pos: { x: 0, y: 0 }, baseZ: 0, canopyDiameterM: 3, heightM: 4 };
    expect(place(a, { ...t, id: 'p1' }).yawDeg).toBe(place(a, { ...t, id: 'p1' }).yawDeg);
    expect(place(a, { ...t, id: 'p1' }).yawDeg).not.toBe(place(a, { ...t, id: 'p2' }).yawDeg);
    expect(hash01('p1')).toBeGreaterThanOrEqual(0); expect(hash01('p1')).toBeLessThan(1);
  });
  it('a real model replaces the stand-in for its species', () => {
    const c = tree(), lib: SplatLibrary = { version: 1, assets: [asset(c, '+z', { id: 'standin', placeholder: true }), asset(c, '+z', { id: 'real' })] };
    for (const key of ['a', 'b', 'c', 'd']) expect(pickAsset(lib, 'reed_avocado', key)!.id).toBe('real');
    expect(pickAsset(lib, 'white_madeira_fig', 'a')).toBeNull();
  });
  it('builds the garden: one model per tree and vine, and says which species have none', () => {
    const p = lot(30, 40), c = tree();
    const reed = addPlant(p, 'reed_avocado', { x: 5, y: 5 }), fig = addPlant(p, 'white_madeira_fig', { x: 12, y: 5 });
    addPlant(p, 'reed_avocado', { x: 20, y: 5 }, { hidden: true });
    const row = newTrellis(p, { closed: false, anchors: [{ x: 2, y: 20 }, { x: 14, y: 20 }].map(q => ({ p: q, smooth: false })) }); p.trellises.push(row);
    const lib: SplatLibrary = { version: 1, assets: [asset(c, '+z'), asset(c, '+z', { id: 'g', speciesId: 'grape' })] };
    const s = buildSplatScene(p, lib, null);
    expect(s.missing).toEqual(['white_madeira_fig']);
    expect(s.covered.has(reed.id)).toBe(true); expect(s.covered.has(fig.id)).toBe(false); expect(s.covered.has(row.id)).toBe(true);
    const vines = s.placements.filter(q => q.targetId.startsWith(row.id + ':'));
    expect(vines.length).toBeGreaterThan(2); expect(vines.every(v => v.yawDeg === 0)).toBe(true);   // facing along the row (plan +x)
    expect(s.placements.length).toBe(1 + vines.length);
    expect(buildSplatScene(p, lib, null, { vines: false }).placements.length).toBe(1);
  });
});
