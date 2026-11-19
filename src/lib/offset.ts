// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import ClipperLib from 'clipper-lib';
import type { Vec2 } from '../types';

const SCALE = 1000; // clipper works on integers; 1 mm resolution
type IP = { X: number; Y: number };
const toIP = (poly: Vec2[]): IP[] => poly.map(p => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const fromIP = (rings: IP[][]): Vec2[][] => rings.map(r => r.map(p => ({ x: p.X / SCALE, y: p.Y / SCALE })));

/** Offset a closed polygon outward (delta > 0) or inward (delta < 0), with round corners. May return several rings. */
export function offsetPolygon(poly: Vec2[], delta: number): Vec2[][] {
  if (poly.length < 3) return [];
  const path = toIP(poly);
  if (!ClipperLib.Clipper.Orientation(path)) path.reverse();
  return offsetIP([path], delta);
}

/** Offset rings that already have clipper orientation (e.g. the output of unionPolygons, holes included). */
export function offsetRings(rings: Vec2[][], delta: number): Vec2[][] {
  return rings.length ? offsetIP(rings.map(toIP), delta) : [];
}

function offsetIP(paths: IP[][], delta: number): Vec2[][] {
  const co = new ClipperLib.ClipperOffset(2, 5); // miter limit, arc tolerance (5 mm)
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out: IP[][] = [];
  co.Execute(out, delta * SCALE);
  return fromIP(out);
}

/** Merge polygons into outer rings + holes (holes have opposite orientation). */
export function unionPolygons(polys: Vec2[][]): Vec2[][] {
  const paths = polys.filter(p => p.length >= 3).map(p => {
    const ip = toIP(p);
    if (!ClipperLib.Clipper.Orientation(ip)) ip.reverse();
    return ip;
  });
  if (!paths.length) return [];
  const c = new ClipperLib.Clipper();
  c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const out: IP[][] = [];
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return fromIP(out);
}

function execute(clipType: number, subject: IP[][], clip: IP[][]): Vec2[][] {
  const c = new ClipperLib.Clipper();
  if (subject.length) c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const out: IP[][] = [];
  c.Execute(clipType, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return fromIP(out);
}
const oriented = (rings: Vec2[][]) => rings.filter(r => r.length >= 3).map(toIP);
const positive = (polys: Vec2[][]) => polys.filter(p => p.length >= 3).map(p => {
  const ip = toIP(p);
  if (!ClipperLib.Clipper.Orientation(ip)) ip.reverse();
  return ip;
});

/** subject − clip. `subject` keeps its orientation (may contain holes); clip polygons are treated as solid. */
export function differenceRings(subject: Vec2[][], clipPolys: Vec2[][]): Vec2[][] {
  return execute(ClipperLib.ClipType.ctDifference, oriented(subject), positive(clipPolys));
}

/** Band of half-width `delta` around an open polyline, with round ends. */
export function offsetOpenLine(pts: Vec2[], delta: number): Vec2[][] {
  if (pts.length < 2 || delta <= 0) return [];
  const co = new ClipperLib.ClipperOffset(2, 5);
  co.AddPath(toIP(pts), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
  const out: IP[][] = [];
  co.Execute(out, delta * SCALE);
  return fromIP(out);
}

/** Regular polygon approximating a circle. */
export function circlePolygon(c: Vec2, r: number, segments = 40): Vec2[] {
  return Array.from({ length: segments }, (_, i) => ({ x: c.x + r * Math.cos((2 * Math.PI * i) / segments), y: c.y + r * Math.sin((2 * Math.PI * i) / segments) }));
}

/** subject ∩ clip (both treated as solid outer polygons). */
export function intersectPolygons(subject: Vec2[][], clipPolys: Vec2[][]): Vec2[][] {
  return execute(ClipperLib.ClipType.ctIntersection, positive(subject), positive(clipPolys));
}
