// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useStore } from '../store';
import type { SunPreset } from '../types';
import { ft, toFt } from '../lib/units';
import { DEFAULTS } from '../lib/config';
import { sunDirection } from '../lib/sun/solar';

const fmtTime = (min: number) => {
  const h = Math.floor(min / 60), m = min % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export function BottomBar() {
  const s = useStore();
  const sun = s.project.settings.sun;
  const setSun = (fn: (x: typeof sun) => void) => s.update(p => fn(p.settings.sun));
  const Y = DEFAULTS.referenceYear;
  const [y, m, d] = s.scrub.date.split('-').map(Number);
  const dir = s.scrub.enabled && y ? sunDirection(new Date(y, m - 1, d, 0, s.scrub.minutes), s.project.settings.location.lat, s.project.settings.location.lon, s.project.settings.northAngleDeg) : null;
  const setScrub = (x: Partial<typeof s.scrub>) => useStore.setState({ scrub: { ...s.scrub, ...x } });
  return (
    <div className="bottombar">
      <label>Sun{' '}
        <select value={sun.preset} data-testid="sun-preset" onChange={e => setSun(x => { x.preset = e.target.value as SunPreset; if (x.preset === 'custom' && !x.customRange) x.customRange = [`${Y}-03-01`, `${Y}-10-31`]; })}>
          <option value="growingSeason">Growing season (Mar–Oct)</option><option value="annual">Annual</option>
          <option value="winterSolstice">Winter solstice</option><option value="summerSolstice">Summer solstice</option><option value="custom">Custom range</option>
        </select>
      </label>
      {sun.preset === 'custom' && <>
        <input type="date" value={sun.customRange?.[0] ?? ''} onChange={e => setSun(x => { x.customRange = [e.target.value, x.customRange?.[1] ?? `${Y}-10-31`]; })} />
        <input type="date" value={sun.customRange?.[1] ?? ''} onChange={e => setSun(x => { x.customRange = [x.customRange?.[0] ?? `${Y}-03-01`, e.target.value]; })} />
      </>}
      <label>Grid{' '}
        <select value={toFt(sun.gridResolutionM).toFixed(1)} onChange={e => setSun(x => { x.gridResolutionM = ft(+e.target.value); })}>
          <option value="0.5">0.5 ft</option><option value="1.0">1 ft</option><option value="2.0">2 ft</option>
        </select>
      </label>
      <label><input type="checkbox" checked={s.showHeatmap} data-testid="heatmap-check" onChange={e => useStore.setState({ showHeatmap: e.target.checked })} /> Heatmap</label>
      <input type="range" min={0.1} max={1} step={0.05} value={s.heatmapOpacity} title="Heatmap opacity" onChange={e => useStore.setState({ heatmapOpacity: +e.target.value })} />
      <span className="status" data-testid="sun-status">
        {!s.project.zones.length ? 'Draw a planting zone to compute sun'
          : s.sunProgress != null ? `Computing sun… ${Math.round(s.sunProgress * 100)}%`
          : s.sun ? `Sun ready (${s.sun.dayCount} day${s.sun.dayCount === 1 ? '' : 's'} sampled, clear skies)` : 'Waiting…'}
      </span>
      <span className="grow" />
      <label><input type="checkbox" checked={s.scrub.enabled} data-testid="scrub-check" onChange={e => setScrub({ enabled: e.target.checked })} /> Shadows at</label>
      <input type="date" value={s.scrub.date} disabled={!s.scrub.enabled} onChange={e => setScrub({ date: e.target.value })} />
      <input type="range" className="time" min={0} max={1435} step={5} value={s.scrub.minutes} disabled={!s.scrub.enabled} data-testid="scrub-time" onChange={e => setScrub({ minutes: +e.target.value })} />
      <span className="time-label">{fmtTime(s.scrub.minutes)}{dir ? (dir.altitudeDeg > 0 ? ` · sun ${dir.altitudeDeg.toFixed(0)}° high` : ' · night') : ''}</span>
    </div>
  );
}
