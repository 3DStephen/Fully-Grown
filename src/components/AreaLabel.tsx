// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Icon + size text drawn at the roomiest point of an area (inside a Px group, screen pixels).
import type { Area, AreaType, PenPath, Vec2 } from '../types';
import { distToPolyline, flattenPath, labelPoint, polygonArea, shapeDimensions } from '../lib/geometry';
import { toFt } from '../lib/units';

interface Info { at: Vec2; room: number; width: number; length: number; sqft: number }
const cache = new WeakMap<PenPath, Info>();
/** Label anchor, how much room it has (meters to the nearest edge), oriented width × length and area. */
export function areaInfo(a: Area): Info {
  let i = cache.get(a.path);
  if (!i) {
    const poly = flattenPath(a.path);
    const at = labelPoint(poly);
    const { width, length } = shapeDimensions(poly);
    i = { at, room: distToPolyline(at, poly, true), width, length, sqft: Math.abs(polygonArea(poly)) / 0.09290304 };
    cache.set(a.path, i);
  }
  return i;
}

const ftText = (m: number) => `${Math.round(toFt(m))}'`;
const COLORS: Record<AreaType, string> = { bed: '#66773A', hardscape: '#6c727c', lawn: '#4F8A3A', flowerBed: '#B03F7C', vegGarden: '#7A5A2E', groundcover: '#3F7F59' };
const GLYPH: Record<AreaType, React.ReactNode> = {
  bed: <g><path d="M0 5V-1" stroke="#fff" strokeWidth={1.4} strokeLinecap="round" /><path d="M0 0C-1 -4 -4 -4 -5 -3C-4 0 -2 1 0 0ZM0 -1C1 -5 4 -5 5 -4C4 -1 2 0 0 -1Z" fill="#fff" /></g>,
  flowerBed: <g>{[0, 72, 144, 216, 288].map(r => <circle key={r} cy={-3} r={2.4} fill="#fff" transform={`rotate(${r})`} />)}<circle r={1.8} fill="#FCC419" /></g>,
  vegGarden: <g><path d="M-1.2 -1.5L1.2 -1.5L0 6Z" fill="#FD7E14" /><path d="M0 -1.5C-2 -5 -4 -5 -4 -5M0 -1.5C0 -5 0 -6 0 -6M0 -1.5C2 -5 4 -5 4 -5" stroke="#fff" strokeWidth={1.3} fill="none" strokeLinecap="round" /></g>,
  lawn: <path d="M-4 4L-3 -2M-1 4L0 -4M2 4L3 -2" stroke="#fff" strokeWidth={1.4} strokeLinecap="round" fill="none" />,
  groundcover: <g fill="#fff"><ellipse cx={-2} cy={1} rx={2.6} ry={1.5} transform="rotate(-30 -2 1)" /><ellipse cx={2} cy={-1} rx={2.6} ry={1.5} transform="rotate(-30 2 -1)" /></g>,
  hardscape: <g fill="#fff"><rect x={-4.5} y={-4.5} width={4} height={4} /><rect x={0.5} y={-4.5} width={4} height={4} /><rect x={-4.5} y={0.5} width={4} height={4} /><rect x={0.5} y={0.5} width={4} height={4} /></g>,
};

export function AreaLabel({ area, scale }: { area: Area; scale: number }) {
  const i = areaInfo(area);
  const roomPx = i.room * scale;
  if (roomPx < 14) return null; // too small on screen: hover the area or select it for details
  const showText = roomPx >= 24;
  return (
    <g pointerEvents="none" data-testid="area-label">
      <circle r={9} fill={COLORS[area.areaType]} stroke="#fff" strokeWidth={1.5} />
      {GLYPH[area.areaType]}
      {showText && <text y={21} textAnchor="middle" fontSize={10} fill="#333" stroke="#fff" strokeWidth={3} paintOrder="stroke" data-testid="area-size">
        {ftText(i.width)} × {ftText(i.length)} · {Math.round(i.sqft).toLocaleString()} sq ft
      </text>}
    </g>
  );
}
