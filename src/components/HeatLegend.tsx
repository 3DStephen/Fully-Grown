// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Legend for the sun map: how many hours of direct sun each color means. Shown in Plan and 3D whenever the sun map is on.
import { useStore } from '../store';
import { RAMP } from './Canvas';

export function HeatLegend({ className = '' }: { className?: string }) {
  const sun = useStore(s => s.sun);
  const computing = useStore(s => s.sunProgress != null);
  const max = sun ? Math.max(1, Math.ceil(sun.maxHours)) : 0;
  const step = max > 8 ? 2 : 1;
  const ticks: number[] = [];
  for (let h = 0; h <= max; h += step) ticks.push(h);
  if (ticks[ticks.length - 1] !== max) ticks.push(max);
  return (
    <div className={`legend ${className}`} data-testid="legend">
      <div className="legend-title">Direct sun, hours per day{sun ? '' : computing ? ' (calculating…)' : ' (needs a garden area)'}</div>
      <div className="ramp" style={{ background: `linear-gradient(to right, ${RAMP.map(c => `rgb(${c.join(',')})`).join(',')})`, opacity: sun ? 1 : 0.35 }} />
      <div className="ticks-abs">
        {sun && ticks.map(h => <span key={h} style={{ left: `${(h / max) * 100}%` }}>{h}</span>)}
      </div>
    </div>
  );
}
