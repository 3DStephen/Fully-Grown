// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Hand-built terrain model helpers (SPEC §13.3): welded points, slopes, extruding an edge.
import type { Id, PenPath, Project, TerrainFace, Vec2 } from '../types';
import { polygonArea } from './geometry';

const WELD_M = 0.01;
/** Every terrain point at this plan position (within 1 cm), in any face. */
export function coincidentTerrainPoints(p: Pick<Project, 'terrain'>, at: Vec2): { id: Id; index: number }[] {
  const out: { id: Id; index: number }[] = [];
  for (const f of p.terrain) f.path.anchors.forEach((a, index) => { if (Math.hypot(a.p.x - at.x, a.p.y - at.y) < WELD_M) out.push({ id: f.id, index }); });
  return out;
}
/** Set the height of a terrain point and of every point welded to it. */
export function setTerrainZ(p: Pick<Project, 'terrain'>, at: Vec2, z: number) {
  for (const q of coincidentTerrainPoints(p, at)) p.terrain.find(f => f.id === q.id)!.path.anchors[q.index].z = z;
}

/** Steepest slope of a face in degrees (from its plane through the corner points, least squares). */
export function faceSlopeDeg(f: TerrainFace): number {
  const pts = f.path.anchors.map(a => ({ x: a.p.x, y: a.p.y, z: a.z ?? 0 }));
  if (pts.length < 3) return 0;
  // fit z = ax + by + c
  const n = pts.length;
  let sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  for (const q of pts) { sx += q.x; sy += q.y; sz += q.z; sxx += q.x * q.x; syy += q.y * q.y; sxy += q.x * q.y; sxz += q.x * q.z; syz += q.y * q.z; }
  const mx = sx / n, my = sy / n, mz = sz / n;
  const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my, cxz = sxz / n - mx * mz, cyz = syz / n - my * mz;
  const det = cxx * cyy - cxy * cxy;
  if (Math.abs(det) < 1e-12) return 0;
  const a = (cxz * cyy - cyz * cxy) / det, b = (cyz * cxx - cxz * cxy) / det;
  return (Math.atan(Math.hypot(a, b)) * 180) / Math.PI;
}

/**
 * New face built off the edge from point i to point i+1: the edge's two points plus two new ones pushed `outM`
 * outward (away from the face) and `downM` lower. The new face shares (welds to) the edge.
 */
export function extrudeEdge(face: TerrainFace, i: number, outM: number, downM: number): PenPath | null {
  const n = face.path.anchors.length;
  if (n < 2) return null;
  const a = face.path.anchors[i], b = face.path.anchors[(i + 1) % n];
  const dx = b.p.x - a.p.x, dy = b.p.y - a.p.y, L = Math.hypot(dx, dy);
  if (L < 1e-6) return null;
  // outward normal: right of the edge for a counter-clockwise outline, left for clockwise
  const ccw = polygonArea(face.path.anchors.map(q => q.p)) > 0;
  const nx = (ccw ? dy : -dy) / L, ny = (ccw ? -dx : dx) / L;
  const za = a.z ?? 0, zb = b.z ?? 0;
  return {
    closed: true,
    anchors: [
      { p: { ...a.p }, smooth: false, z: za },
      { p: { x: a.p.x + nx * outM, y: a.p.y + ny * outM }, smooth: false, z: za - downM },
      { p: { x: b.p.x + nx * outM, y: b.p.y + ny * outM }, smooth: false, z: zb - downM },
      { p: { ...b.p }, smooth: false, z: zb },
    ],
  };
}
