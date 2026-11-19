// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Instant shadow outlines for the time scrubber (SPEC §11.4): projected silhouettes on flat ground.
import type { Project, SpeciesMap, Vec2 } from '../../types';
import { polygonArea } from '../geometry';
import { buildPrimitives, primDensity } from './primitives';

export interface ShadowShape { rings: Vec2[][]; density: number }

const ccw = (r: Vec2[]) => (polygonArea(r) < 0 ? r.slice().reverse() : r);

/** dir = unit vector toward the sun; returns ground-plane shadow polygons. */
export function shadowShapes(project: Project, species: SpeciesMap, dir: { x: number; y: number; z: number }, month: number): ShadowShape[] {
  if (dir.z <= 0.02) return [];
  const kx = dir.x / dir.z, ky = dir.y / dir.z; // ground shift per meter of height
  const out: ShadowShape[] = [];
  for (const p of buildPrimitives(project, species)) {
    const density = primDensity(p, month);
    if (p.type === 'canopy') {
      // Squash z so the ellipsoid becomes a sphere of radius a; its shadow is an ellipse stretched along the sun azimuth.
      const h = Math.hypot(dir.x, dir.y);
      const altS = Math.atan2(dir.z * (p.a / p.b), h);
      const major = p.a / Math.sin(altS), minor = p.a;
      const ux = h > 1e-9 ? dir.x / h : 1, uy = h > 1e-9 ? dir.y / h : 0;
      const cx = p.cx - kx * p.cz, cy = p.cy - ky * p.cz;
      const ring: Vec2[] = [];
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * 2 * Math.PI, m = Math.cos(a) * major, n = Math.sin(a) * minor;
        ring.push({ x: cx + ux * m - uy * n, y: cy + uy * m + ux * n });
      }
      out.push({ rings: [ring], density });
      continue;
    }
    let base: Vec2[];
    if (p.type === 'trunk') {
      base = Array.from({ length: 8 }, (_, i) => ({ x: p.cx + p.a * Math.cos((i / 8) * 2 * Math.PI), y: p.cy + p.a * Math.sin((i / 8) * 2 * Math.PI) }));
    } else {
      base = [];
      for (let i = 0; i < p.poly.length; i += 2) base.push({ x: p.poly[i], y: p.poly[i + 1] });
    }
    const lo = base.map(q => ({ x: q.x - kx * p.z0, y: q.y - ky * p.z0 }));
    const hi = base.map(q => ({ x: q.x - kx * p.z1, y: q.y - ky * p.z1 }));
    const rings: Vec2[][] = [ccw(lo), ccw(hi)];
    for (let i = 0; i < base.length; i++) {
      const j = (i + 1) % base.length;
      rings.push(ccw([lo[i], lo[j], hi[j], hi[i]]));
    }
    out.push({ rings, density });
  }
  return out;
}
