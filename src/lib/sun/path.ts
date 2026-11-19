// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Sun-path diagram data: the sun's arc over the day on the solstices and equinoxes, as in the sun charts of
// building-design programs. Pure: positions in the unit disc, plan frame (x right, y up), north rotated by northAngleDeg.
import { sunDirection } from './solar';
import { DEFAULTS } from '../config';

export interface PathPoint { x: number; y: number; altitudeDeg: number; hour: number }
export interface SunArc { id: 'winter' | 'equinox' | 'summer'; label: string; color: string; points: PathPoint[] }
export interface SunPathData { arcs: SunArc[]; hourLines: { hour: number; pts: { x: number; y: number }[] }[]; north: { x: number; y: number } }

const DAYS: { id: SunArc['id']; label: string; month: number; day: number; color: string }[] = [
  { id: 'summer', label: 'Jun 21', month: 6, day: 21, color: '#e8590c' },
  { id: 'equinox', label: 'Mar 20 / Sep 22', month: 3, day: 20, color: '#2f9e44' },
  { id: 'winter', label: 'Dec 21', month: 12, day: 21, color: '#1c7ed6' },
];

/**
 * Equidistant sun chart: the horizon is the unit circle, the zenith is the center (radius = (90° − altitude) / 90°).
 * Points are every 30 minutes of the computer's local clock (like the 3D time scrubber) while the sun is above the horizon.
 */
export function sunPath(lat: number, lon: number, northAngleDeg: number): SunPathData {
  const Y = DEFAULTS.referenceYear;
  const arcs: SunArc[] = [];
  for (const d of DAYS) {
    const points: PathPoint[] = [];
    for (let m = 0; m < 24 * 60; m += 30) {
      const s = sunDirection(new Date(Y, d.month - 1, d.day, Math.floor(m / 60), m % 60), lat, lon, northAngleDeg);
      if (s.altitudeDeg < 0) continue;
      const r = (90 - s.altitudeDeg) / 90, h = Math.hypot(s.x, s.y) || 1;
      points.push({ x: (s.x / h) * r, y: (s.y / h) * r, altitudeDeg: s.altitudeDeg, hour: m / 60 });
    }
    arcs.push({ id: d.id, label: d.label, color: d.color, points });
  }
  // the same clock hour across the three days (the figure-eight "hour lines")
  const hourLines: SunPathData['hourLines'] = [];
  for (let hour = 5; hour <= 19; hour++) {
    const pts = arcs.map(a => a.points.find(p => p.hour === hour)).filter((p): p is PathPoint => !!p).map(p => ({ x: p.x, y: p.y }));
    if (pts.length === arcs.length) hourLines.push({ hour, pts });
  }
  const t = (northAngleDeg * Math.PI) / 180;
  return { arcs, hourLines, north: { x: Math.sin(t), y: Math.cos(t) } };
}
