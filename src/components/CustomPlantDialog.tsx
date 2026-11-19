// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Define or edit a user plant. Values are the owner's own; they are stored in the project, not in species.json.
import { useState } from 'react';
import { nanoid } from 'nanoid';
import type { Species } from '../types';
import { useStore } from '../store';
import { genericFruitIcon } from '../lib/icons';
import { cToF, fToC, ft } from '../lib/units';
import { LenInput, NumInput, Row } from './inputs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A complete species with neutral defaults for everything the form doesn't ask about. */
export function blankSpecies(): Species {
  return {
    id: `custom_${nanoid(8)}`, commonName: 'Fruit tree', variety: '', displayName: '', color: '#7FA650', icon: 'generic',
    matureHeightM: [ft(10), ft(15)], matureSpreadM: [ft(10), ft(15)], minMaintainableSpreadM: ft(6), defaultTargetSpreadM: ft(10),
    trunkHeightM: ft(2), chillHoursRequired: null, minTempToleranceC: fToC(28), frostTender: false, warmthPreference: 'neutral',
    sunRequirement: 'full', minSunHoursPerDay: 6, idealSunHoursPerDay: 8, waterNeed: 'medium',
    deciduous: false, leafOffMonths: [], shadeDensityLeafOn: 0.8, shadeDensityLeafOff: 0.2,
    pollination: { selfFertile: true, partnerBenefit: 'none' }, harvestWindows: [],
    estimates: ['all values entered by the owner'], sources: [],
  };
}

export function CustomPlantDialog({ species, onClose }: { species: Species | null; onClose: () => void }) {
  const [sp, setSp] = useState<Species>(() => (species ? structuredClone(species) : blankSpecies()));
  const plants = useStore(s => s.project.plants);
  const used = species ? plants.filter(p => p.speciesId === species.id).length : 0;
  const set = (patch: Partial<Species>) => setSp(x => ({ ...x, ...patch }));

  const [hMin, hMax] = sp.matureHeightM!, [, wMax] = sp.matureSpreadM!;
  const errors: string[] = [];
  if (!sp.displayName?.trim()) errors.push('Give the plant a name.');
  if (!(sp.minMaintainableSpreadM! <= sp.defaultTargetSpreadM! && sp.defaultTargetSpreadM! <= wMax)) errors.push('Canopy widths must go smallest ≤ typical ≤ largest.');
  if (!(hMin <= hMax)) errors.push('Height range: the low value must not be above the high value.');
  if (hMin <= sp.trunkHeightM) errors.push('Mature height must be taller than the 2 ft trunk.');
  if (sp.minSunHoursPerDay > sp.idealSunHoursPerDay) errors.push('Minimum sun can\'t be more than ideal sun.');

  const save = () => {
    if (errors.length) return;
    const clean: Species = {
      ...sp, displayName: sp.displayName!.trim(), variety: sp.displayName!.trim(),
      matureSpreadM: [Math.min(sp.defaultTargetSpreadM!, wMax), wMax],
      sunRequirement: sp.minSunHoursPerDay >= 6 ? 'full' : sp.minSunHoursPerDay >= 3 ? 'part' : 'shade',
      leafOffMonths: sp.deciduous ? sp.leafOffMonths : [], shadeDensityLeafOff: sp.deciduous ? sp.shadeDensityLeafOff : sp.shadeDensityLeafOn,
    };
    useStore.getState().update(p => {
      p.customSpecies ??= [];
      const i = p.customSpecies.findIndex(x => x.id === clean.id);
      if (i >= 0) p.customSpecies[i] = clean; else p.customSpecies.push(clean);
    });
    onClose();
  };
  const remove = () => {
    if (!species || used) return;
    useStore.getState().update(p => { p.customSpecies = (p.customSpecies ?? []).filter(x => x.id !== species.id); });
    onClose();
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="dialog wide" onClick={e => e.stopPropagation()} data-testid="plant-dialog">
        <h3><img src={genericFruitIcon(sp.color)} alt="" width={28} style={{ verticalAlign: 'middle', marginRight: 6 }} />{species ? 'Edit plant' : 'New plant'}</h3>
        <div className="cols">
          <div>
            <Row label="Name"><input value={sp.displayName ?? ''} placeholder="e.g. Persimmon" data-testid="cp-name" autoFocus onChange={e => set({ displayName: e.target.value })} /></Row>
            <Row label="Color"><input type="color" value={sp.color} onChange={e => set({ color: e.target.value })} /></Row>
            <Row label="Typical canopy width" title="Size a new tree starts at on the plan"><LenInput testId="cp-width" value={sp.defaultTargetSpreadM} min={0.3} onChange={m => set({ defaultTargetSpreadM: m })} /></Row>
            <Row label="Smallest (kept pruned)"><LenInput value={sp.minMaintainableSpreadM} min={0.3} onChange={m => set({ minMaintainableSpreadM: m })} /></Row>
            <Row label="Largest natural width"><LenInput value={wMax} min={0.3} onChange={m => set({ matureSpreadM: [sp.matureSpreadM![0], m] })} /></Row>
            <Row label="Mature height, low"><LenInput value={hMin} min={0.3} onChange={m => set({ matureHeightM: [m, hMax] })} /></Row>
            <Row label="Mature height, high"><LenInput value={hMax} min={0.3} onChange={m => set({ matureHeightM: [hMin, m] })} /></Row>
            <Row label="Canopy shade (%)" title="How much light the canopy blocks when in leaf"><NumInput value={Math.round(sp.shadeDensityLeafOn * 100)} min={0} max={100} step={5} onChange={n => set({ shadeDensityLeafOn: n / 100 })} /></Row>
          </div>
          <div>
            <Row label="Minimum sun (h/day)"><NumInput value={sp.minSunHoursPerDay} min={0} max={14} step={0.5} onChange={n => set({ minSunHoursPerDay: n })} /></Row>
            <Row label="Ideal sun (h/day)"><NumInput value={sp.idealSunHoursPerDay} min={0} max={14} step={0.5} onChange={n => set({ idealSunHoursPerDay: n })} /></Row>
            <Row label="Water need">
              <select value={sp.waterNeed} onChange={e => set({ waterNeed: e.target.value as Species['waterNeed'] })}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
              </select>
            </Row>
            <Row label="Chill hours needed" title="Leave blank if none"><input className="len" value={sp.chillHoursRequired == null ? '' : String(sp.chillHoursRequired)} placeholder="none"
              onChange={e => { const v = parseFloat(e.target.value); set({ chillHoursRequired: e.target.value.trim() === '' || !isFinite(v) ? null : v }); }} /></Row>
            <Row label="Cold damage below (°F)"><NumInput value={Math.round(cToF(sp.minTempToleranceC))} min={-60} max={60} onChange={n => set({ minTempToleranceC: fToC(n) })} /></Row>
            <Row label="Frost tender"><input type="checkbox" checked={sp.frostTender} onChange={e => set({ frostTender: e.target.checked })} /></Row>
            <Row label="Likes">
              <select value={sp.warmthPreference} onChange={e => set({ warmthPreference: e.target.value as Species['warmthPreference'] })}>
                <option value="warm">Warm spots</option><option value="neutral">No preference</option><option value="cool">Cool spots</option>
              </select>
            </Row>
            <Row label="Drops leaves in winter"><input type="checkbox" data-testid="cp-deciduous" checked={sp.deciduous}
              onChange={e => set({ deciduous: e.target.checked, leafOffMonths: e.target.checked && !sp.leafOffMonths.length ? [12, 1, 2] : sp.leafOffMonths })} /></Row>
            {sp.deciduous && (
              <div className="months">
                {MONTHS.map((m, i) => (
                  <label key={m}><input type="checkbox" checked={sp.leafOffMonths.includes(i + 1)}
                    onChange={e => set({ leafOffMonths: e.target.checked ? [...sp.leafOffMonths, i + 1].sort((a, b) => a - b) : sp.leafOffMonths.filter(x => x !== i + 1) })} />{m}</label>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="note">These values are yours and aren't checked against any source. The plant is saved with this project.</div>
        {errors.length > 0 && <div className="issues warn">{errors.map(e => <div key={e}>{e}</div>)}</div>}
        <div className="btns">
          {species && <button className="danger" disabled={used > 0} title={used ? `Used by ${used} tree(s) on the plan` : ''} onClick={remove}>Delete{used ? ` (used by ${used})` : ''}</button>}
          <span className="grow" />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" data-testid="cp-save" disabled={errors.length > 0} onClick={save}>{species ? 'Save' : 'Add plant'}</button>
        </div>
      </div>
    </div>
  );
}
