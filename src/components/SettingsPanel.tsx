// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect } from 'react';
import { useStore } from '../store';
import type { ClimateData } from '../types';
import { LenInput, NumInput, Row } from './inputs';
import { DEFAULTS } from '../lib/config';
import { SPECIES_MAP } from '../data';
import { speciesName } from '../lib/plants';
import { WARNING_NAMES } from '../lib/warnings';
import { unmuteWarning } from '../lib/mute';

const NONE: { speciesId: string; warningId: string }[] = [];

export function SettingsPanel() {
  const settings = useStore(s => s.project.settings);
  const muted = useStore(s => s.project.mutedWarnings) ?? NONE;
  const datum = useStore(s => s.project.datum);
  const update = useStore(s => s.update);
  const set = (fn: (st: typeof settings) => void) => update(p => fn(p.settings));
  const c = settings.climate;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') useStore.setState({ settingsOpen: false }); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const setC = (fn: (c: ClimateData) => void) => update(p => fn(p.settings.climate));

  return (
    <div className="modal" onClick={() => useStore.setState({ settingsOpen: false })}>
    <div className="dialog wide settings-dialog" data-testid="settings-dialog" onClick={e => e.stopPropagation()}>
      <div className="dialog-head"><h3>Settings</h3><button className="icon-btn" data-testid="settings-close" title="Close" onClick={() => useStore.setState({ settingsOpen: false })}>✕</button></div>
      <div className="cols">
      <div>
      <fieldset>
        <legend>Spacing rules</legend>
        <Row label="Between trees" title="Canopy edge to canopy edge"><LenInput testId="gap-input" value={settings.globalGapM} onChange={m => set(s => { s.globalGapM = m; })} /></Row>
        <Row label="Trees to grape rows" title="Canopy edge to trellis foliage edge (each trellis can override)"><LenInput testId="trellis-gap-default" value={settings.trellisGapM} onChange={m => set(s => { s.trellisGapM = m; })} /></Row>
        <Row label="Grape rows to garden edge" title="Vine wire (posts, trunks, curve) to the garden area outline. Foliage may reach past it."><LenInput testId="vine-edge" value={settings.vineEdgeClearanceM ?? DEFAULTS.vineEdgeClearanceM} onChange={m => set(s => { s.vineEdgeClearanceM = m; })} /></Row>
        <Row label="Trees to buildings" title="Canopy edge to structure"><LenInput value={settings.structureClearanceM} onChange={m => set(s => { s.structureClearanceM = m; })} /></Row>
        <Row label="Branches past the edge" title="How far a canopy may cross the planting zone outline"><LenInput value={settings.overhangM} onChange={m => set(s => { s.overhangM = m; })} /></Row>
        <Row label="Trunk to the edge" title="Trunk center to the planting zone outline. Rule of thumb, not code."><LenInput value={settings.trunkSetbackM} onChange={m => set(s => { s.trunkSetbackM = m; })} /></Row>
      </fieldset>
      <fieldset>
        <legend>Drawing</legend>
        <Row label="Snap placements to grid"><input type="checkbox" checked={settings.snapToGrid} onChange={e => set(s => { s.snapToGrid = e.target.checked; })} /></Row>
        <Row label="Snap step" title="Points, trees and moves land on multiples of this (default 2 in)"><LenInput value={settings.snapStepM ?? DEFAULTS.snapStepM} min={0.01} onChange={m => set(s => { s.snapStepM = m; })} /></Row>
        <Row label="Snap to points"><input type="checkbox" checked={settings.snapToPoints} onChange={e => set(s => { s.snapToPoints = e.target.checked; })} /></Row>
        <Row label="North angle (°)" title="Clockwise rotation of true north from the top of the plan. You can also drag the compass."><NumInput value={Math.round(settings.northAngleDeg * 10) / 10} min={-360} max={360} step={1} onChange={n => set(s => { s.northAngleDeg = ((n % 360) + 360) % 360; })} /></Row>
        <div className="btns">
          <button onClick={() => useStore.setState({ settingsOpen: false, tool: 'datum' })}>{datum ? 'Move' : 'Place'} reference point</button>
          {datum && <button className="quiet" onClick={() => update(p => { delete p.datum; })}>Remove it</button>}
        </div>
        <div className="note">Positions are shown from the reference point when there is one.</div>
      </fieldset>
      <fieldset className="muted-list" data-testid="muted-list">
        <legend>Muted warnings</legend>
        {!muted.length ? <div className="note">None. Use "Mute" on a chill or frost warning in a tree's properties.</div> : muted.map(m => (
          <div className="slot" key={`${m.speciesId}:${m.warningId}`}>
            <span>{WARNING_NAMES[m.warningId]} — all {SPECIES_MAP[m.speciesId] ? speciesName(SPECIES_MAP[m.speciesId]) : m.speciesId}</span>
            <button className="link" onClick={() => unmuteWarning(m.speciesId, m.warningId)}>Unmute</button>
          </div>
        ))}
      </fieldset>
      </div>
      <div>
      <fieldset>
        <legend>Location &amp; climate</legend>
        <Row label="Name"><input value={settings.location.label} onChange={e => set(s => { s.location.label = e.target.value; })} /></Row>
        <Row label="Latitude"><NumInput value={settings.location.lat} min={-90} max={90} step={0.0001} onChange={n => set(s => { s.location.lat = n; })} /></Row>
        <Row label="Longitude"><NumInput value={settings.location.lon} min={-180} max={180} step={0.0001} onChange={n => set(s => { s.location.lon = n; })} /></Row>
        <Row label="Chill hours (<45°F)"><NumInput value={c.chillHours.below45F} min={0} onChange={n => setC(x => { x.chillHours.below45F = n; })} /></Row>
        <Row label="Chill range low"><NumInput value={c.chillHours.below45F_range[0]} min={0} onChange={n => setC(x => { x.chillHours.below45F_range[0] = n; })} /></Row>
        <Row label="Chill range high"><NumInput value={c.chillHours.below45F_range[1]} min={0} onChange={n => setC(x => { x.chillHours.below45F_range[1] = n; })} /></Row>
        <Row label="Avg winter low (°F)"><NumInput value={c.avgWinterLowF} onChange={n => setC(x => { x.avgWinterLowF = n; })} /></Row>
        <Row label="Record low (°F)"><NumInput value={c.recordLowF} onChange={n => setC(x => { x.recordLowF = n; })} /></Row>
        <Row label="Frost days / year"><NumInput value={c.frostDaysPerYear} min={0} onChange={n => setC(x => { x.frostDaysPerYear = n; })} /></Row>
        <Row label="USDA zone"><input value={c.usdaZone} onChange={e => setC(x => { x.usdaZone = e.target.value; })} /></Row>
        <Row label="Sunset zone"><input value={c.sunsetZone ?? ''} onChange={e => setC(x => { x.sunsetZone = e.target.value; })} /></Row>
        <div className="note">Grid weather data (~1–10 km) captures coastal vs inland but not yard-level cold pockets.</div>
      </fieldset>
      </div>
      </div>
    </div>
    </div>
  );
}
