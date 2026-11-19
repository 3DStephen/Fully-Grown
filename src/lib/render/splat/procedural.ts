// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// A stand-in tree made of splats, drawn by rule (trunk, a few limbs, a crown of leaf blobs). Used by the tests and as a
// placeholder in the plant library until a real generated splat for the species is added. It is NOT a species likeness:
// only the size, the trunk height and the leaf color follow the plan.
import { emptyCloud, type SplatCloud } from './ply';

export interface ProceduralTree { canopyDiameterM: number; heightM: number; trunkHeightM: number; leafRgb: [number, number, number]; splats?: number; seed?: number }

/** Small deterministic random generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** z up, trunk at the origin, ground at z = 0, meters. */
export function proceduralTree(t: ProceduralTree): SplatCloud {
  const n = t.splats ?? 8000, r = rng(t.seed ?? 1), c = emptyCloud(n);
  const R = t.canopyDiameterM / 2, crownH = Math.max(0.2, t.heightM - t.trunkHeightM), cz = t.trunkHeightM + crownH / 2;
  const nTrunk = Math.round(n * 0.06), nLimb = Math.round(n * 0.08);
  const limbs = Array.from({ length: 5 }, (_, k) => { const a = (k / 5) * Math.PI * 2 + r(); return { dx: Math.cos(a) * R * 0.6, dy: Math.sin(a) * R * 0.6, dz: crownH * (0.35 + 0.3 * r()) }; });
  const put = (i: number, x: number, y: number, z: number, s: [number, number, number], rgb: [number, number, number], a: number) => {
    c.pos.set([x, y, z], i * 3); c.scale.set(s, i * 3); c.color.set(rgb, i * 3); c.opacity[i] = a;
    const q = [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5], l = Math.hypot(...q) || 1;
    c.rot.set(q.map(v => v / l), i * 4);
  };
  const bark = (): [number, number, number] => { const k = 0.85 + 0.3 * r(); return [0.36 * k, 0.27 * k, 0.2 * k]; };
  const girth = Math.max(0.04, t.canopyDiameterM / 18 / 2);
  for (let i = 0; i < n; i++) {
    if (i < nTrunk) {
      const h = r() * (t.trunkHeightM + crownH * 0.3), a = r() * Math.PI * 2, g = girth * (1.2 - 0.5 * (h / t.heightM));
      put(i, Math.cos(a) * g, Math.sin(a) * g, h, [g * 0.6, g * 0.6, g * 1.2], bark(), 0.95);
    } else if (i < nTrunk + nLimb) {
      const L = limbs[i % limbs.length], f = r(), g = girth * 0.5 * (1 - 0.6 * f);
      put(i, L.dx * f + (r() - 0.5) * g, L.dy * f + (r() - 0.5) * g, t.trunkHeightM + L.dz * f, [g, g, g * 1.5], bark(), 0.95);
    } else {
      // leaves: denser toward the outside of the crown, in loose clumps
      const u = r() * 2 - 1, a = r() * Math.PI * 2, rad = Math.cbrt(0.25 + 0.75 * r()), s = Math.sqrt(1 - u * u);
      const lump = 1 + 0.12 * Math.sin(a * 5 + u * 7);
      const x = Math.cos(a) * s * rad * R * lump, y = Math.sin(a) * s * rad * R * lump, z = cz + u * rad * (crownH / 2);
      const leaf = Math.max(0.03, R * 0.035), shade = 0.55 + 0.45 * rad * (0.6 + 0.4 * (u + 1) / 2) + (r() - 0.5) * 0.15;
      put(i, x, y, z, [leaf * (0.8 + r()), leaf * (0.5 + 0.5 * r()), leaf * 0.15], [t.leafRgb[0] * shade, t.leafRgb[1] * shade, t.leafRgb[2] * shade], 0.85);
    }
  }
  return c;
}
