// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Directions on a unit sphere used to sample the sun on a tree canopy's whole surface (3D heat colors).
// A tree's canopy is an ellipsoid; direction u maps to the surface point c + (a·ux, a·uy, b·uz).

export const CANOPY_DIRS = 96;
let cache: Float32Array | null = null;
/** CANOPY_DIRS roughly evenly spread unit vectors (Fibonacci lattice), x y z each. */
export function canopyUnitDirs(): Float32Array {
  if (cache) return cache;
  const out = new Float32Array(CANOPY_DIRS * 3), ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < CANOPY_DIRS; i++) {
    const z = 1 - (2 * (i + 0.5)) / CANOPY_DIRS, r = Math.sqrt(1 - z * z), phi = i * ga;
    out[i * 3] = r * Math.cos(phi); out[i * 3 + 1] = r * Math.sin(phi); out[i * 3 + 2] = z;
  }
  return (cache = out);
}
/** Index of the sample direction nearest a (not necessarily unit) vector. */
export function nearestCanopyDir(x: number, y: number, z: number): number {
  const d = canopyUnitDirs(), l = Math.hypot(x, y, z) || 1;
  let best = 0, bd = -Infinity;
  for (let i = 0; i < CANOPY_DIRS; i++) {
    const dot = (d[i * 3] * x + d[i * 3 + 1] * y + d[i * 3 + 2] * z) / l;
    if (dot > bd) { bd = dot; best = i; }
  }
  return best;
}
