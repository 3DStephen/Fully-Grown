// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Vertical stack of status icons at the upper right of a tree (drawn in screen pixels inside a Px group).
import type { Plant } from '../types';
import { SPECIES_MAP } from '../data';
import { formatLength } from '../lib/units';
import type { Warning } from '../lib/warnings';

const SIZE = 16, GAP = 2;
const AMBER = '#F59F00', GREEN = '#2F9E44', RED = '#E03131', GRAY = '#ADB5BD', DARK = '#495057';

export type SunStatus = 'ok' | 'low' | 'bad' | 'unknown';
export function sunStatus(hours: number | undefined, minH: number, idealH: number): SunStatus {
  if (hours == null) return 'unknown';
  return hours < minH - 0.05 ? 'bad' : hours < idealH - 0.05 ? 'low' : 'ok';
}

/** White glyphs drawn inside a 15 px circle, centered at 0,0. */
const GLYPHS: Record<string, React.ReactNode> = {
  sun: <g stroke="#fff" strokeWidth={1.3} strokeLinecap="round" fill="#fff">
    <circle r={2.6} stroke="none" />
    {[0, 45, 90, 135, 180, 225, 270, 315].map(a => <line key={a} x1={0} y1={-4} x2={0} y2={-5.4} transform={`rotate(${a})`} />)}
  </g>,
  chill: <g stroke="#fff" strokeWidth={1.2} strokeLinecap="round">
    {[0, 60, 120].map(a => <line key={a} x1={0} y1={-4.6} x2={0} y2={4.6} transform={`rotate(${a})`} />)}
  </g>,
  frost: <g fill="#fff"><rect x={-1.3} y={-5} width={2.6} height={6.5} rx={1.3} /><circle cy={2.6} r={2.4} /></g>,
  pollination: <g fill="#fff">
    {[0, 72, 144, 216, 288].map(a => <circle key={a} cy={-2.6} r={1.8} transform={`rotate(${a})`} />)}
    <circle r={1.3} fill={AMBER} />
  </g>,
  water: <path d="M0 -5C2.6 -1.4 3.4 0.4 3.4 1.7A3.4 3.4 0 0 1 -3.4 1.7C-3.4 0.4 -2.6 -1.4 0 -5Z" fill="#fff" />,
  size: <path d="M-4.5 0H4.5M-4.5 0L-2.3 -2.2M-4.5 0L-2.3 2.2M4.5 0L2.3 -2.2M4.5 0L2.3 2.2" stroke="#fff" strokeWidth={1.3} strokeLinecap="round" fill="none" />,
  pruned: <g stroke="#fff" strokeWidth={1.1} fill="none">
    <path d="M-3.5 -4L2.6 2.2M3.5 -4L-2.6 2.2" /><circle cx={-3.2} cy={3.3} r={1.5} /><circle cx={3.2} cy={3.3} r={1.5} />
  </g>,
  locked: <g fill="#fff"><rect x={-3.2} y={-0.8} width={6.4} height={5} rx={0.8} /><path d="M-2.1 -0.8V-2.4A2.1 2.1 0 0 1 2.1 -2.4V-0.8" stroke="#fff" strokeWidth={1.2} fill="none" /></g>,
};

/** The lock badge alone (vine rows, which have no status stack), drawn in screen pixels. */
export function LockBadge({ title = 'Locked: Arrange will not move it' }: { title?: string }) {
  return (
    <g data-badge="locked" data-testid="trellis-locked">
      <title>{title}</title>
      <circle r={SIZE / 2} fill={DARK} stroke="#fff" strokeWidth={1.5} />
      {GLYPHS.locked}
    </g>
  );
}

const WARNING_ORDER = ['chill', 'frost', 'pollination', 'water', 'size'];

interface Item { key: string; color: string; title: string; ring?: boolean; status?: string }

export function StatusStack({ plant, rPx, sunHours, computing, warnings }: {
  plant: Plant; rPx: number; sunHours?: number; computing: boolean; warnings: Warning[];
}) {
  const sp = SPECIES_MAP[plant.speciesId];
  if (!sp) return null;
  const items: Item[] = [];
  const st = sunStatus(sunHours, sp.minSunHoursPerDay, sp.idealSunHoursPerDay);
  const hrs = sunHours != null ? `${sunHours.toFixed(1)} h/day of direct sun` : computing ? 'Sun: computing…' : 'Sun: not computed (needs a planting zone)';
  items.push({
    key: 'sun', status: st, ring: st === 'bad',
    color: st === 'ok' ? GREEN : st === 'low' ? AMBER : st === 'bad' ? RED : GRAY,
    title: `${hrs}${sunHours != null ? ` — needs ${sp.minSunHoursPerDay}+, ideal ${sp.idealSunHoursPerDay}` : ''}${st === 'bad' ? ' (too little sun)' : st === 'low' ? ' (below ideal)' : ''}`,
  });
  for (const id of WARNING_ORDER) {
    const w = warnings.filter(x => x.id === id);
    if (w.length) items.push({ key: id, color: AMBER, title: w.map(x => x.message).join('\n') });
  }
  if (plant.prunedToFit) items.push({ key: 'pruned', color: DARK, title: `Pruned to fit (was ${formatLength(plant.prunedToFit.originalDiameterM)})` });
  if (plant.locked) items.push({ key: 'locked', color: DARK, title: 'Locked: the optimizer will not move it' });

  // upper right of the canopy circle (screen space); hug the circle but never sit on the trunk
  const k = Math.max(rPx * 0.7, 10);
  const x0 = k + 8, y0 = -k - SIZE / 2;
  return (
    <g className="status-stack" data-testid="status-stack">
      {items.map((it, i) => (
        <g key={it.key} transform={`translate(${x0} ${y0 + i * (SIZE + GAP)})`} data-badge={it.key} data-status={it.status}>
          <title>{it.title}</title>
          {it.ring && <circle r={SIZE / 2 + 2.5} fill="none" stroke={RED} strokeWidth={1.5} className="sun-alert" />}
          <circle r={SIZE / 2} fill={it.color} stroke="#fff" strokeWidth={1.5} />
          {GLYPHS[it.key]}
        </g>
      ))}
    </g>
  );
}
