// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useStore } from '../store';
import type { SunPreset } from '../types';
import { SPECIES_MAP } from '../data';
import { DEFAULTS } from '../lib/config';
import { ft, toFt } from '../lib/units';
import { sunDirection } from '../lib/sun/solar';
import { sunStatus } from './StatusStack';
import { Row } from './inputs';
import { GroundPicker } from './ViewPanel';

const fmtTime = (min: number) => {
  const h = Math.floor(min / 60), m = min % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const DOT = { ok: '#2F9E44', low: '#F59F00', bad: '#E03131', unknown: '#ADB5BD' };

/** Everything about sun: analysis period, heatmap, shadows at an instant, and per-object results. */
export function SunPanel() {
  const s = useStore();
  const sun = s.project.settings.sun;
  const setSun = (fn: (x: typeof sun) => void) => s.update(p => fn(p.settings.sun));
  const Y = DEFAULTS.referenceYear;
  const [y, m, d] = s.scrub.date.split('-').map(Number);
  const loc = s.project.settings.location;
  const dir = s.scrub.enabled && y ? sunDirection(new Date(y, m - 1, d, 0, s.scrub.minutes), loc.lat, loc.lon, s.project.settings.northAngleDeg) : null;
  const setScrub = (x: Partial<typeof s.scrub>) => useStore.setState({ scrub: { ...s.scrub, ...x } });
  const status = !s.project.zones.length ? 'Draw a planting zone to compute sun'
    : s.sunProgress != null ? `Computing sun… ${Math.round(s.sunProgress * 100)}%`
    : s.sun ? `Sun ready (${s.sun.dayCount} day${s.sun.dayCount === 1 ? '' : 's'} sampled, clear skies)` : 'Waiting…';
  const beds = s.project.areas.filter(a => s.sun?.areaHours[a.id] != null);

  return (
    <div className="panel" data-testid="sun-panel">
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-[13px] text-fg-2">Sun map on the plan</span>
        <button role="switch" aria-checked={s.showHeatmap} data-testid="heatmap-toggle" title="Hours of direct sun on the ground"
          onClick={() => useStore.setState({ showHeatmap: !s.showHeatmap })}
          className={`ui relative h-[22px] w-[38px] shrink-0 cursor-pointer rounded-full transition-colors ${s.showHeatmap ? 'bg-accent' : 'bg-line-2'}`}>
          <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white shadow transition-[left] duration-150 ${s.showHeatmap ? 'left-[19px]' : 'left-[3px]'}`} />
        </button>
      </div>
      <div className="note" data-testid="sun-status">{status}</div>
      <fieldset>
        <legend>Analysis period</legend>
        <select value={sun.preset} data-testid="sun-preset" onChange={e => setSun(x => { x.preset = e.target.value as SunPreset; if (x.preset === 'custom' && !x.customRange) x.customRange = [`${Y}-03-01`, `${Y}-10-31`]; })}>
          <option value="annual">Annual average</option><option value="growingSeason">Growing season (Mar–Oct)</option>
          <option value="winterSolstice">Winter solstice</option><option value="summerSolstice">Summer solstice</option><option value="custom">Custom range</option>
        </select>
        {sun.preset === 'custom' && <div className="btns">
          <input type="date" value={sun.customRange?.[0] ?? ''} onChange={e => setSun(x => { x.customRange = [e.target.value, x.customRange?.[1] ?? `${Y}-10-31`]; })} />
          <input type="date" value={sun.customRange?.[1] ?? ''} onChange={e => setSun(x => { x.customRange = [x.customRange?.[0] ?? `${Y}-03-01`, e.target.value]; })} />
        </div>}
        <GroundPicker />
        <Row label="Grid resolution">
          <select value={toFt(sun.gridResolutionM).toFixed(1)} onChange={e => setSun(x => { x.gridResolutionM = ft(+e.target.value); })}>
            <option value="0.5">0.5 ft</option><option value="1.0">1 ft</option><option value="2.0">2 ft</option>
          </select>
        </Row>
      </fieldset>
      <fieldset>
        <legend>Heatmap</legend>
        <Row label="Sun path in Plan" title="The arc of the sun through the seasons, drawn on the plan while the sun map is on"><input type="checkbox" checked={s.showSunPath} data-testid="sunpath-check" onChange={e => useStore.setState({ showSunPath: e.target.checked })} /></Row>
        <Row label="Opacity"><input type="range" min={0.1} max={1} step={0.05} value={s.heatmapOpacity} onChange={e => useStore.setState({ heatmapOpacity: +e.target.value })} /></Row>
        <div className="note">Average hours of direct sun per day. Under a tree the ground shows its shade; the tree itself shows the sun on its canopy.</div>
      </fieldset>
      <fieldset>
        <legend>Shadows at a moment</legend>
        <Row label="Show shadows"><input type="checkbox" checked={s.scrub.enabled} data-testid="scrub-check" onChange={e => setScrub({ enabled: e.target.checked })} /></Row>
        <Row label="Date"><input type="date" value={s.scrub.date} disabled={!s.scrub.enabled} onChange={e => setScrub({ date: e.target.value })} /></Row>
        <input type="range" className="wide" min={0} max={1435} step={5} value={s.scrub.minutes} disabled={!s.scrub.enabled} data-testid="scrub-time" onChange={e => setScrub({ minutes: +e.target.value })} />
        <div className="note">{fmtTime(s.scrub.minutes)}{dir ? (dir.altitudeDeg > 0 ? ` · sun ${dir.altitudeDeg.toFixed(0)}° high` : ' · night') : ''}</div>
      </fieldset>
      {s.sun && (
        <fieldset>
          <legend>Results</legend>
          <table className="sun-table" data-testid="sun-table">
            <tbody>
              {s.project.plants.map(p => {
                const sp = SPECIES_MAP[p.speciesId], h = s.sun!.plantHours[p.id];
                const st = sunStatus(h, sp.minSunHoursPerDay, sp.idealSunHoursPerDay);
                return (
                  <tr key={p.id} onClick={() => useStore.setState({ selection: [p.id], panel: 'properties' })}>
                    <td><i style={{ background: DOT[st] }} /></td><td>{p.label}</td>
                    <td className="num">{h?.toFixed(1)} h</td><td className="num muted">needs {sp.minSunHoursPerDay}+</td>
                  </tr>
                );
              })}
              {beds.map(a => (
                <tr key={a.id} onClick={() => useStore.setState({ selection: [a.id], panel: 'properties' })}>
                  <td /><td>{a.label}</td><td className="num">{s.sun!.areaHours[a.id].toFixed(1)} h</td><td className="num muted">{a.sunRequirement ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </fieldset>
      )}
    </div>
  );
}
