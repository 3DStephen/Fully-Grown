// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Comlink from 'comlink';
import { applyLayout, useStore } from '../store';
import { withGapFill } from '../lib/fill';
import { flattenPath, pointInPolygon } from '../lib/geometry';
import { trellisPivot } from '../lib/trellis';
import { roomLeft, type RoomLeft } from '../lib/capacity';
import { DEFAULTS } from '../lib/config';
import { LenInput, Row } from './inputs';
import type { PlantingZone, Project, ZoneOptimizerPrefs } from '../types';
import { SPECIES_MAP } from '../data';
import { WEIGHT_LABELS, zoneParticipants, type Layout, type OptInput, type OptWeights } from '../lib/optimizer/optimizer';
import { formatLength, toFt } from '../lib/units';
import type { OptimizerWorkerApi } from '../workers/optimizer.worker';

const KEYS = Object.keys(WEIGHT_LABELS) as (keyof OptWeights)[];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Room for 3 more 7 ft trees · 42 ft vine row (7 vines)" */
function RoomText({ room }: { room: RoomLeft }) {
  const probe = Math.round(toFt(DEFAULTS.probeCanopyM));
  return (
    <span data-testid="room-left">
      Room for <b>{room.trees}</b> more {probe} ft tree{room.trees === 1 ? '' : 's'}
      {' · '}{room.vineRow.vines
        ? <>a <b>{Math.floor(toFt(room.vineRow.lengthM))} ft</b> vine row ({plural(room.vineRow.vines, 'vine')})</>
        : 'no room for a vine row'}
    </span>
  );
}

/**
 * Optimizer: rearranges the unlocked trees and vines already in a planting zone. Results come first; settings
 * are tucked away in a collapsible section.
 */
export function OptimizerPanel() {
  const s = useStore();
  const opt = s.opt;
  const worker = useRef<Worker | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const setOpt = (x: Partial<typeof opt>) => useStore.setState(st => ({ opt: { ...st.opt, ...x } }));

  const zones = s.project.zones;
  const selectedZone = zones.find(z => s.selection.includes(z.id));
  const zone: PlantingZone | undefined = zones.find(z => z.id === opt.zoneId) ?? selectedZone ?? zones[0];
  useEffect(() => { if (zone && zone.id !== opt.zoneId && !opt.running) setOpt({ zoneId: zone.id, layouts: null, preview: -1 }); });
  useEffect(() => () => { worker.current?.terminate(); }, []);

  const project = s.project;
  const parts = zone ? zoneParticipants(project, zone) : { plants: [], trellises: [] };
  const prefs = zone?.optimizer;
  const zonePoly = zone ? flattenPath(zone.path) : [];
  const locked = [
    ...project.plants.filter(p => p.locked && pointInPolygon(p.pos, zonePoly)),
    ...project.trellises.filter(t => t.locked && t.path.anchors.length >= 2 && pointInPolygon(trellisPivot(t), zonePoly)),
  ].length;
  const moving = parts.plants.length + parts.trellises.length;
  const currentRoom = useMemo(() => (zone ? roomLeft(project, zone.id) : null), [project, zone]);

  /** Zone preferences are saved in the project (not undoable on their own). */
  const setPrefs = (fn: (p: ZoneOptimizerPrefs) => void) => {
    if (!zone) return;
    s.update(p => { const z = p.zones.find(x => x.id === zone.id); if (z) fn(z.optimizer as ZoneOptimizerPrefs); }, { history: false });
  };
  /** Replace (fill on) or remove (fill off) this zone's auto-filled beds in the working design. */
  const refill = () => {
    if (!zone) return;
    const st = useStore.getState();
    const next = withGapFill(st.project, zone.id, st.sun);
    if (next !== st.project) st.update(p => { (p as Project).areas = next.areas; });
  };
  const setFill = (fn: (p: ZoneOptimizerPrefs) => void) => {
    setPrefs(fn);
    if (!opt.layouts || opt.preview < 0) refill(); // previews refill on their own
  };

  const cancel = () => { worker.current?.terminate(); worker.current = null; setOpt({ running: false, progress: 0, message: '' }); };

  const run = async () => {
    if (!zone || !prefs || !moving) return;
    setConfirm(false); setApplied(null);
    const st = useStore.getState();
    st.checkpoint(); // the current design is kept as an undo step
    const input: OptInput = {
      project: st.project, species: SPECIES_MAP, zoneId: zone.id, trees: parts.plants, trellises: parts.trellises,
      weights: prefs.weights, shrinkToFit: prefs.shrinkToFit, seed: Math.floor(Math.random() * 1e9),
      timeBudgetMs: Math.min(45000, 12000 + (parts.plants.length + parts.trellises.length * 3) * 1500),
    };
    const replaces = parts.plants.map(p => p.id);
    setOpt({ running: true, progress: 0, message: 'Starting…', layouts: null, preview: -1 });
    const w = new Worker(new URL('../workers/optimizer.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    try {
      const api = Comlink.wrap<OptimizerWorkerApi>(w);
      let done = false; // a late progress message must not overwrite the result
      const layouts = (await api.run(input, Comlink.proxy((f: number, message: string) => { if (worker.current === w && !done) setOpt({ progress: f, message }); })))
        .map(l => ({ ...l, replaces }));
      done = true;
      if (worker.current !== w) return;
      setOpt({ running: false, layouts, preview: layouts.length ? 0 : -1, progress: 1, message: layouts.length ? '' : 'No layout found' });
    } catch (e) {
      if (worker.current === w) setOpt({ running: false, message: `Optimizer failed: ${(e as Error).message}` });
    } finally {
      w.terminate();
      if (worker.current === w) worker.current = null;
    }
  };

  const apply = (l: Layout) => {
    const next = withGapFill(applyLayout(s.project, l), zone!.id, useStore.getState().sun);
    s.update(p => { (p as Project).plants = next.plants; (p as Project).trellises = next.trellises; (p as Project).areas = next.areas; });
    setApplied(`Layout applied${l.didntFit.length ? ` — ${plural(l.didntFit.length, 'tree')} couldn't get enough room and ${l.didntFit.length === 1 ? 'is' : 'are'} marked in red` : ''}. Undo restores the previous design.`);
    setOpt({ layouts: null, preview: -1 });
    useStore.setState({ selection: [] });
  };

  if (!zone || !prefs) {
    return <div className="panel" data-testid="optimizer"><h3>Arrange trees</h3><div className="issues warn">First draw a Garden area (Z): Arrange finds the best spots inside it.</div></div>;
  }
  const layouts = opt.layouts ?? [];
  const n = layouts.length;
  const cur = opt.preview >= 0 ? layouts[opt.preview] : null;

  return (
    <div className="panel optimizer" data-testid="optimizer">
      <div className="opt-head">
        <h3>Arrange trees</h3>
        {zones.length > 1
          ? <select value={zone.id} disabled={opt.running} data-testid="opt-zone" onChange={e => setOpt({ zoneId: e.target.value, layouts: null, preview: -1 })}>
              {zones.map(z => <option key={z.id} value={z.id}>{z.label}</option>)}
            </select>
          : <span className="note">{zone.label}</span>}
      </div>

      {/* what will happen */}
      <div className="opt-summary" data-testid="opt-summary">
        <div>Rearranges <b>{plural(parts.plants.length, 'tree')}</b>{parts.trellises.length ? <> and <b>{plural(parts.trellises.length, 'vine row')}</b></> : null} in this zone.
          {' '}{locked ? `${plural(locked, 'locked object')} ${locked === 1 ? 'stays' : 'stay'} put.` : 'Nothing is locked.'}</div>
        {/* always shown, so nothing below (layout arrows) moves while flipping between layouts */}
        {currentRoom && <div className="room">Now: <RoomText room={currentRoom} /></div>}
      </div>

      {/* main action */}
      {confirm ? (
        <div className="issues warn" data-testid="opt-confirm">
          This will reposition {plural(moving, 'unlocked object')} in {zone.label}. {plural(locked, 'locked object')} will stay put. Continue?
          <div className="btns"><button onClick={() => setConfirm(false)}>Cancel</button><button className="primary" data-testid="opt-continue" onClick={() => void run()}>Continue</button></div>
        </div>
      ) : opt.running ? (
        <div className="opt-progress" data-testid="opt-progress">
          <progress value={opt.progress} max={1} />
          <div className="btns"><span className="note">{opt.message}</span><span className="grow" /><button onClick={cancel} data-testid="opt-cancel">Cancel</button></div>
        </div>
      ) : (
        <button className="primary wide" data-testid="opt-run" disabled={!moving} onClick={() => setConfirm(true)}>
          {n ? 'Generate new layouts' : 'Generate layouts'}
        </button>
      )}
      {!moving && !opt.running && <div className="note">Place trees in this zone (or unlock some) to optimize them.</div>}
      {!opt.running && opt.message && <div className="note">{opt.message}</div>}
      {applied && <div className="note strong">{applied}</div>}

      {/* results */}
      {n > 0 && !opt.running && (
        <div className="layouts" data-testid="layouts">
          <div className="layout-nav">
            <button onClick={() => setOpt({ preview: opt.preview <= -1 ? n - 1 : opt.preview - 1 })} aria-label="Previous">◀</button>
            <div className="chips">
              <button className={opt.preview === -1 ? 'on' : ''} onClick={() => setOpt({ preview: -1 })}>Current</button>
              {layouts.map((l, i) => (
                <button key={i} className={opt.preview === i ? 'on' : ''} data-testid={`layout-${i}`} onClick={() => setOpt({ preview: i })}>
                  {i + 1}<small>{l.score.toFixed(0)}</small>
                </button>
              ))}
            </div>
            <button onClick={() => setOpt({ preview: opt.preview >= n - 1 ? -1 : opt.preview + 1 })} aria-label="Next">▶</button>
          </div>
          {!cur ? (
            <div className="layout-card">
              <b>Current design</b>
              {currentRoom && <div className="room"><RoomText room={currentRoom} /></div>}
              <div className="note">Pick a layout above to preview it on the plan.</div>
            </div>
          ) : (
            <div className="layout-card on" data-testid="layout-card">
              <div className="head"><b>Layout {opt.preview + 1}</b><span>score <b>{cur.score.toFixed(0)}</b>{cur.feasible ? '' : ' · has rule violations'}</span></div>
              {cur.roomLeft && <div className="room"><RoomText room={cur.roomLeft} /></div>}
              {KEYS.map(k => (
                <div className="bar" key={k} title={`${WEIGHT_LABELS[k]}: ${(cur.breakdown[k] * 100).toFixed(0)}%`}>
                  <span>{WEIGHT_LABELS[k]}</span><i><em style={{ width: `${cur.breakdown[k] * 100}%` }} /></i><b>{(cur.breakdown[k] * 100).toFixed(0)}</b>
                </div>
              ))}
              {cur.pruned.length > 0 && (
                <div className="pruned" data-testid="pruned-list"><b>✂ Pruned to fit</b>
                  {cur.pruned.map(p => <div key={p.id}>{p.label}: {formatLength(p.originalM)} → {formatLength(p.newM)} (−{Math.round((1 - p.newM / p.originalM) * 100)}%)</div>)}
                </div>
              )}
              {cur.didntFit.length > 0 && <div className="pruned" data-testid="didnt-fit"><b>Too crowded (kept, marked red)</b>{cur.didntFit.map(p => <div key={p.id}>{p.label}</div>)}</div>}
              <div className="btns">
                <button onClick={() => setOpt({ layouts: null, preview: -1 })}>Discard all</button>
                <span className="grow" />
                <button className="primary" data-testid="opt-apply" onClick={() => apply(cur)}>Apply this layout</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* fill gaps: quick toggle, sizes in the settings below */}
      <label className="row fill-toggle"><span>Fill gaps with planting beds</span>
        <div><input type="checkbox" data-testid="fill-gaps" disabled={opt.running} checked={!!prefs.fillGaps} onChange={e => setFill(p => { p.fillGaps = e.target.checked; })} /></div></label>
      {prefs.fillGaps && <div className="note">Beds {Math.round(toFt(prefs.fillMinWidthM ?? DEFAULTS.fillMinWidthM))}–{Math.round(toFt(prefs.fillMaxSizeM ?? DEFAULTS.fillMaxSizeM))} ft fill the leftover space; they don't count against room for trees.
        {' '}<button className="link" data-testid="fill-refill" onClick={refill}>Refill now</button></div>}

      <details className="opt-settings" data-testid="opt-settings">
        <summary>Settings</summary>
        <fieldset disabled={opt.running}>
          <legend>Priorities (0–10)</legend>
          {KEYS.map(k => (
            <label className="row weight" key={k}><span>{WEIGHT_LABELS[k]}</span>
              <div><input type="range" min={0} max={10} step={1} value={prefs.weights[k]} data-testid={`weight-${k}`} onChange={e => setPrefs(p => { p.weights[k] = +e.target.value; })} /><b>{prefs.weights[k]}</b></div>
            </label>
          ))}
          <label className="row"><span>Shrink canopies to fit</span><div><input type="checkbox" checked={prefs.shrinkToFit} onChange={e => setPrefs(p => { p.shrinkToFit = e.target.checked; })} /></div></label>
        </fieldset>
        <fieldset disabled={opt.running} data-testid="fill-section">
          <legend>Planting beds</legend>
          <Row label="Minimum width" title="No bed narrower than this"><LenInput testId="fill-min-width" value={prefs.fillMinWidthM ?? DEFAULTS.fillMinWidthM} min={0.3} onChange={m => setFill(p => { p.fillMinWidthM = m; })} /></Row>
          <Row label="Maximum size" title="No bed longer than this in any direction; bigger gaps are split into equal patches"><LenInput testId="fill-max-size" value={prefs.fillMaxSizeM ?? DEFAULTS.fillMaxSizeM} min={0.3} onChange={m => setFill(p => { p.fillMaxSizeM = m; })} /></Row>
          <Row label="Clearance" title="Walking room left around trees, structures, vines, paths and your own areas"><LenInput value={prefs.fillClearanceM ?? DEFAULTS.fillClearanceM} onChange={m => setFill(p => { p.fillClearanceM = m; })} /></Row>
        </fieldset>
        <div className="note">Trees keep their species and count; the optimizer only moves them (and resizes canopies if shrink-to-fit is on). Locked trees and vines stay put. Unlock a vine row to let it move; tick "may rotate" on it to let it turn.</div>
      </details>
    </div>
  );
}
