// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useMemo, useState } from 'react';
import { PLANTED_AREAS, type AnyObject, type AreaType, type PathStyle, type PenPath, type Plant, type Project, type SunReq } from '../types';
import { useDisplayProject, useStore } from '../store';
import { GRAPE, SPECIES_MAP, TREE_SPECIES } from '../data';
import { findObject, removeObjects, resolvedStyle } from '../lib/factory';
import { dist, flattenPath, outlineStats } from '../lib/geometry';
import { plantHeight, speciesName } from '../lib/plants';
import { evaluateRules } from '../lib/rules';
import { actualVineSpacing, isStraightTrellis, trellisLength, vinePositions } from '../lib/trellis';
import { formatArea, formatFeet, formatLength, toFt, ft } from '../lib/units';
import { computeWarnings, isMuted, MUTABLE_WARNINGS, WARNING_NAMES } from '../lib/warnings';
import { muteWarning, unmuteWarning } from '../lib/mute';
import { LenInput, NumInput, Row, Section, Toggle } from './inputs';
import { Icon } from './icons';
import { duplicateObjects, addObject } from '../lib/factory';
import { autoStructureBase, groundAt, type Ground } from '../lib/ground';
import { extrudeEdge, faceSlopeDeg, setTerrainZ } from '../lib/terrain';
import { newTerrainFace } from '../lib/factory';
import { GettingStarted } from './GettingStarted';

type Mut<T> = (fn: (o: T) => void) => void;

/** Read-only size of a planting zone: plan-axis bounds, perimeter and interior area. */
function ZoneStats({ path }: { path: PenPath }) {
  const st = useMemo(() => outlineStats(flattenPath(path)), [path]);
  return (
    <div className="zone-stats" data-testid="zone-stats">
      <Row label="Width (bounds)" title="Left-to-right extent on the plan"><span data-testid="zone-width">{formatLength(st.width)}</span></Row>
      <Row label="Height (bounds)" title="Bottom-to-top extent on the plan"><span data-testid="zone-height">{formatLength(st.height)}</span></Row>
      <Row label="Perimeter"><span data-testid="zone-perimeter">{formatLength(st.perimeter)}</span></Row>
      <Row label="Area"><span data-testid="zone-area">{formatArea(st.area)}</span></Row>
    </div>
  );
}

/** Plain-language names (DESIGN.md). */
export const KIND_NAMES: Record<AnyObject['kind'], string> = { plant: 'Tree', zone: 'Garden area', structure: 'Building', area: 'Lawn & beds', path: 'Path', trellis: 'Grape row', terrain: 'Ground shape' };

export function Properties() {
  const project = useDisplayProject();
  const selection = useStore(s => s.selection);
  const selAnchor = useStore(s => s.selAnchor);
  const tool = useStore(s => s.tool);
  const sun = useStore(s => s.sun);
  const update = useStore(s => s.update);
  const ground = useStore(s => s.ground);
  const violations = useMemo(() => evaluateRules(project), [project]);
  const warnings = useMemo(() => computeWarnings(project, SPECIES_MAP, sun), [project, sun]);

  const objs = selection.map(id => findObject(project, id)).filter(Boolean) as AnyObject[];
  if (!objs.length) return <GettingStarted />;

  const mutAll = (fn: (o: AnyObject) => void) => update(p => { for (const o of objs) { const t = findObject(p as Project, o.id); if (t) fn(t); } });
  const del = () => { update(p => removeObjects(p as Project, new Set(selection))); useStore.setState({ selection: [], selAnchor: null }); };

  if (objs.length > 1) {
    const allPlants = objs.every(o => o.kind === 'plant');
    return (
      <div className="panel">
        <h3>{objs.length} objects selected</h3>
        <div className="btns">
          <button onClick={() => mutAll(o => { if (o.kind === 'plant' || o.kind === 'trellis') o.locked = true; })}>Keep in place</button>
          <button onClick={() => mutAll(o => { if (o.kind === 'plant' || o.kind === 'trellis') o.locked = false; })}>Let Arrange move them</button>
        </div>
        <div className="btns">

        </div>
        {allPlants && (
          <Row label="Change species">
            <select value="" onChange={e => { const sp = SPECIES_MAP[e.target.value]; if (sp) mutAll(o => { if (o.kind === 'plant') { o.speciesId = sp.id; o.targetCanopyDiameterM = sp.defaultTargetSpreadM!; delete o.prunedToFit; } }); }}>
              <option value="">Choose…</option>
              {TREE_SPECIES.map(sp => <option key={sp.id} value={sp.id}>{speciesName(sp)}</option>)}
            </select>
          </Row>
        )}
        <button className="danger" onClick={del}>Delete selected</button>
      </div>
    );
  }

  const o = objs[0];
  const mut: Mut<AnyObject> = fn => update(p => { const t = findObject(p as Project, o.id); if (t) fn(t); });
  const v = violations.get(o.id), w = warnings.get(o.id);
  const dup = () => {
    const copies = duplicateObjects(project, [o.id]);
    const off = ft(3);
    update(p => { for (const c of copies) { if (c.kind === 'plant') c.pos = { x: c.pos.x + off, y: c.pos.y - off }; else c.path = { ...c.path, anchors: c.path.anchors.map(a => ({ ...a, p: { x: a.p.x + off, y: a.p.y - off }, ...(a.in ? { in: { x: a.in.x + off, y: a.in.y - off } } : {}), ...(a.out ? { out: { x: a.out.x + off, y: a.out.y - off } } : {}) })) }; addObject(p as Project, c); } });
    useStore.setState({ selection: copies.map(c => c.id), selAnchor: null });
  };

  return (
    <div className="panel details" data-testid="properties">
      <div className="det-head">
        <span className="kind">{KIND_NAMES[o.kind]}</span>
        <div className="name-row">
          <input className="name" aria-label="Name" value={o.label} onChange={e => mut(t => { t.label = e.target.value; })} />
          <button className="icon-btn" title="Duplicate" data-testid="duplicate" onClick={dup}><Icon name="copy" size={18} /></button>
          <button className="icon-btn danger-icon" title="Delete (Del)" data-testid="delete" onClick={del}><Icon name="trash" size={18} /></button>
        </div>
      </div>
      {!v && !w && o.kind !== 'terrain' && o.kind !== 'zone' && <div className="status ok"><Icon name="check" size={16} /> Looks good</div>}
      {v && <div className="issues error" data-testid="violations"><b>Needs attention</b>{v.map((x, i) => <div key={i}>{x.message}</div>)}</div>}
      {w && <div className="issues warn" data-testid="warnings"><b>Heads up</b>{w.map((x, i) => (
        <div key={i}>{x.message}{o.kind === 'plant' && MUTABLE_WARNINGS.includes(x.id) && (
          <> <button className="link" data-testid={`mute-${x.id}`} title={`Hide this warning on every ${speciesName(SPECIES_MAP[o.speciesId])}. Review muted warnings in Settings.`}
            onClick={() => muteWarning(o.speciesId, x.id)}>Don't warn me for {speciesName(SPECIES_MAP[o.speciesId])}</button></>
        )}</div>
      ))}</div>}
      {o.kind === 'plant' && MUTABLE_WARNINGS.filter(id => isMuted(project, o.speciesId, id)).map(id => (
        <div className="note" key={id} data-testid={`muted-${id}`}>{WARNING_NAMES[id]} warning muted for this kind of tree. <button className="link" onClick={() => unmuteWarning(o.speciesId, id)}>Unmute</button></div>
      ))}

      {o.kind === 'plant' && <PlantProps plant={o} project={project} mut={mut as Mut<Plant>} sunHours={sun?.plantHours[o.id]} ground={ground} />}
      {o.kind === 'terrain' && <TerrainProps face={o} index={selAnchor?.id === o.id ? selAnchor.index : null} />}

      {o.kind === 'structure' && <>
        <Row label="Height"><LenInput value={o.heightM} onChange={m => mut(t => { if (t.kind === 'structure') t.heightM = m; })} /></Row>
        <Row label="Sits at height" title="Height of the bottom of the building. Blank = the lowest ground just around it. Drag to line it up with the scan.">
          <LenInput testId="structure-base" value={o.baseElevationM} fallback={autoStructureBase(o, ground)} min={-1e3} placeholder={`ground ${formatLength(autoStructureBase(o, ground))}`} onChange={m => mut(t => { if (t.kind === 'structure') t.baseElevationM = m; })} />
          <ResetLink show={o.baseElevationM != null} onClick={() => mut(t => { if (t.kind === 'structure') delete t.baseElevationM; })} />
        </Row>
        <Section id="spacing" title="Spacing">
          <Row label="Trees stay this far away" title="Canopy edge to this building. Blank = the Settings value.">
            <LenInput value={o.clearanceOverrideM} placeholder={`default ${formatLength(project.settings.structureClearanceM)}`} onChange={m => mut(t => { if (t.kind === 'structure') t.clearanceOverrideM = m; })} />
            <ResetLink show={o.clearanceOverrideM != null} onClick={() => mut(t => { if (t.kind === 'structure') delete t.clearanceOverrideM; })} />
          </Row>
        </Section>
      </>}

      {o.kind === 'area' && <>
        <Row label="Type">
          <select value={o.areaType} onChange={e => mut(t => { if (t.kind === 'area') t.areaType = e.target.value as AreaType; })}>
            <option value="hardscape">Patio / paving</option><option value="lawn">Lawn</option><option value="bed">Planting bed</option><option value="flowerBed">Flower bed</option><option value="vegGarden">Vegetable garden</option><option value="groundcover">Groundcover</option>
          </select>
        </Row>
        {PLANTED_AREAS.includes(o.areaType) && <>
          <Row label="Sun need">
            <select value={o.sunRequirement ?? 'full'} onChange={e => mut(t => { if (t.kind === 'area') t.sunRequirement = e.target.value as SunReq; })}>
              <option value="full">Full sun</option><option value="part">Part sun</option><option value="shade">Shade</option>
            </select>
          </Row>
          {sun?.areaHours[o.id] != null && <div className="note">Direct sun: {sun.areaHours[o.id].toFixed(1)} h/day (average)</div>}
        </>}
      </>}

      {o.kind === 'area' && o.generatedBy && (
        <div className="note" data-testid="generated-note">Created by "Fill gaps". Refilling replaces it. <button className="link" onClick={() => mut(t => { if (t.kind === 'area') delete t.generatedBy; })}>Keep as my own</button></div>
      )}
      {o.kind === 'zone' && <ZoneStats path={o.path} />}
      {(o.kind === 'zone' || o.kind === 'area') && <Toggle label="Follow the 3D scan surface" testId="conform-model" title="Off (default): straight lines between the points, so tree canopies or roofs in the scan under the area don't count as ground. On: the area drapes over the scan or terrain." checked={!!o.conformToModel} onChange={c => mut(t => { if (t.kind === 'zone' || t.kind === 'area') t.conformToModel = c; })} />}
      {o.kind === 'zone' && <Toggle label="Ignore spacing rules" testId="ignore-spacing" title="Plants and vine rows inside this zone get no gap, setback, overhang or clearance checks (dense plantings)." checked={!!o.ignoreSpacing} onChange={c => mut(t => { if (t.kind === 'zone') { if (c) t.ignoreSpacing = true; else delete t.ignoreSpacing; } })} />}
      {o.kind === 'zone' && <div className="note">Trees must have their trunk inside a planting zone. Setback and overhang are measured from the outline of all zones together. Optimizer counts and priorities for this zone are in the Optimizer panel.</div>}

      {o.kind === 'path' && <>
        <Row label="Style">
          <select value={o.pathStyle} onChange={e => mut(t => { if (t.kind === 'path') t.pathStyle = e.target.value as PathStyle; })}>
            <option value="dirt">Dirt</option><option value="gravel">Gravel</option><option value="flagstone">Flagstone</option><option value="stairs">Stairs</option>
          </select>
        </Row>
        <Row label="Width"><LenInput value={o.widthM} min={0.1} onChange={m => mut(t => { if (t.kind === 'path') t.widthM = m; })} /></Row>
      </>}

      {o.kind === 'trellis' && (() => {
        const vines = vinePositions(o), range = GRAPE.vineSpacingM!.recommendedRange;
        return <>
          <div className="note strong" data-testid="vine-tally">{formatLength(trellisLength(o))} trellis → {vines.length} vine{vines.length === 1 ? '' : 's'}</div>
          {vines.length > 1 && Math.abs(actualVineSpacing(o) - o.vineSpacingM) > 0.005 && (
            <div className="note" data-testid="vine-actual">Spread evenly: {formatLength(actualVineSpacing(o))} apart</div>
          )}
          <Row label="Vines apart"><LenInput value={o.vineSpacingM} min={0.2} onChange={m => mut(t => { if (t.kind === 'trellis') t.vineSpacingM = m; })} /></Row>
          <div className="note">Recommended {toFt(range[0]).toFixed(0)}–{toFt(range[1]).toFixed(0)} ft (UC guidance, see species.json)</div>
          <Row label="Height"><LenInput value={o.heightM} min={0.3} onChange={m => mut(t => { if (t.kind === 'trellis') t.heightM = m; })} /></Row>
          <Row label="Raise / lower" title="The row follows the ground. This moves all of it up or down.">
            <LenInput testId="trellis-offset" value={o.elevationOffsetM ?? 0} min={-1e3} onChange={m => mut(t => { if (t.kind === 'trellis') t.elevationOffsetM = m; })} />
            <ResetLink show={!!o.elevationOffsetM} onClick={() => mut(t => { if (t.kind === 'trellis') delete t.elevationOffsetM; })} />
          </Row>
          <Row label="Leaves reach out"><LenInput value={o.foliageHalfWidthM} min={0.05} onChange={m => mut(t => { if (t.kind === 'trellis') t.foliageHalfWidthM = m; })} /></Row>
          <Toggle label="Keep in place" testId="locked" title="Arrange never moves it. You can still move it yourself." checked={o.locked} onChange={c => mut(t => { t.locked = c; })} />
          <Section id="spacing" title="Spacing & arranging">
            <Row label="Trees stay this far away" title="Tree canopy edge to this row's foliage edge. Blank = the Settings value.">
              <LenInput testId="trellis-gap" value={o.gapOverrideM} placeholder={`default ${formatLength(project.settings.trellisGapM)}`} onChange={m => mut(t => { if (t.kind === 'trellis') t.gapOverrideM = m; })} />
              <ResetLink show={o.gapOverrideM != null} onClick={() => mut(t => { if (t.kind === 'trellis') delete t.gapOverrideM; })} />
            </Row>
            {!o.locked && (
              <Toggle label={`Arrange may turn it (${isStraightTrellis(o) ? '45° steps' : 'any angle'})`} testId="allow-rotation" checked={o.allowRotation} onChange={c => mut(t => { if (t.kind === 'trellis') t.allowRotation = c; })} />
            )}
          </Section>
          <details className="section-lite">
            <summary>Name or color each vine ({vines.length})</summary>
            {vines.map(vn => (
              <div className="vine" key={vn.index}>
                <input value={o.vineOverrides[vn.index]?.label ?? ''} placeholder={`Grape #${vn.index + 1}`}
                  onChange={e => mut(t => { if (t.kind === 'trellis') t.vineOverrides[vn.index] = { ...t.vineOverrides[vn.index], label: e.target.value || undefined }; })} />
                <input type="color" value={o.vineOverrides[vn.index]?.color ?? GRAPE.color}
                  onChange={e => mut(t => { if (t.kind === 'trellis') t.vineOverrides[vn.index] = { ...t.vineOverrides[vn.index], color: e.target.value }; })} />
              </div>
            ))}
          </details>
        </>;
      })()}

      {tool === 'select' && o.kind !== 'plant' && <AnchorProps obj={o} index={selAnchor?.id === o.id ? selAnchor.index : null} project={project} ground={ground} />}

      {(o.kind === 'area' || o.kind === 'path') && (
        <Section id="arranging" title="Arranging">
          <Toggle label="No tree trunks here" testId="include-opt" title="On = Arrange will not put a tree trunk here" checked={o.includeInOptimizer} onChange={c => mut(t => { t.includeInOptimizer = c; })} />
        </Section>
      )}
      <Section id="look" title="Look">
        <DisplayProps obj={o} mut={mut} />
        <StyleProps obj={o} mut={mut} />
      </Section>
    </div>
  );
}

function PlantProps({ plant, project, mut, sunHours, ground }: { plant: Plant; project: Project; mut: Mut<Plant>; sunHours?: number; ground: Ground | null }) {
  const gz = groundAt(ground, plant.pos);
  const sp = SPECIES_MAP[plant.speciesId];
  const min = sp.minMaintainableSpreadM!, max = sp.matureSpreadM![1], nat0 = sp.matureSpreadM![0];
  const d = plant.targetCanopyDiameterM;
  const pct = (m: number) => `${Math.max(0, Math.min(100, ((m - min) / (max - min)) * 100))}%`;
  const datum = project.datum ?? { x: 0, y: 0 };
  return <>
    <Row label="Kind">
      <select value={plant.speciesId} onChange={e => mut(t => { const n = SPECIES_MAP[e.target.value]; t.speciesId = n.id; t.targetCanopyDiameterM = n.defaultTargetSpreadM!; delete t.prunedToFit; })}>
        {TREE_SPECIES.map(s => <option key={s.id} value={s.id}>{speciesName(s)}</option>)}
      </select>
    </Row>
    <Row label="Canopy width"><LenInput testId="canopy-input" value={d} min={0.1} onChange={m => mut(t => { t.targetCanopyDiameterM = m; delete t.prunedToFit; })} /></Row>
    <div className="slider" title={`Slider: smallest maintainable (${formatFeet(min)}) to largest natural spread (${formatFeet(max)}). Shaded: natural unpruned range.`}>
      <div className="shade" style={{ left: pct(nat0), right: 0 }} />
      <input type="range" data-testid="canopy-slider" min={min} max={max} step={0.01} value={Math.max(min, Math.min(max, d))}
        onChange={e => mut(t => { t.targetCanopyDiameterM = +e.target.value; delete t.prunedToFit; })} />
      <div className="ends"><span>{formatFeet(min, 0)}</span><span>natural {formatFeet(nat0, 0)}–{formatFeet(max, 0)}</span></div>
    </div>
    {plant.prunedToFit && (
      <div className="note strong">✂ Pruned to fit: {formatLength(plant.prunedToFit.originalDiameterM)} → {formatLength(d)}{' '}
        <button className="link" onClick={() => mut(t => { t.targetCanopyDiameterM = t.prunedToFit!.originalDiameterM; delete t.prunedToFit; })}>restore</button></div>
    )}
    <div className="facts">
      <span title="Average direct sun per day">☀ {sunHours != null ? `${sunHours.toFixed(1)} h sun` : 'sun…'} <small>needs {sp.minSunHoursPerDay}+</small></span>
      <span>💧 {sp.waterNeed} water</span>
      <span>{sp.deciduous ? 'Loses leaves in winter' : 'Evergreen'}{sp.pollination.avocadoFloweringType ? ` · type ${sp.pollination.avocadoFloweringType}` : ''}</span>
    </div>
    {!plant.ignoreRules && <Toggle label="Keep in place" testId="locked" title="Arrange never moves it. You can still move it yourself." checked={plant.locked} onChange={c => mut(t => { t.locked = c; })} />}
    <Toggle label="Already planted" testId="ignore-rules" title="A tree that is already growing here: may be anywhere, never flagged or moved; other trees keep their distance from it. Drawn black."
      checked={!!plant.ignoreRules} onChange={c => mut(t => { t.ignoreRules = c || undefined; if (c) t.locked = true; })} />
    <Section id="tree-size" title="Height">
      <Toggle label="Height follows width" checked={plant.heightLinked} onChange={c => mut(t => { t.heightLinked = c; if (!c && t.heightOverrideM == null) t.heightOverrideM = plantHeight(plant, sp); })} />
      <Row label="Height"><LenInput testId="height-input" value={plantHeight(plant, sp)} min={sp.trunkHeightM} disabled={plant.heightLinked} onChange={m => mut(t => { t.heightOverrideM = m; })} /></Row>
    </Section>
    <Section id="position" title="Position">
      <Row label={project.datum ? 'X (from reference)' : 'X'}><LenInput value={plant.pos.x - datum.x} min={-1e6} onChange={m => mut(t => { t.pos.x = m + datum.x; })} /></Row>
      <Row label={project.datum ? 'Y (from reference)' : 'Y'}><LenInput value={plant.pos.y - datum.y} min={-1e6} onChange={m => mut(t => { t.pos.y = m + datum.y; })} /></Row>
      <Row label="Ground height" title="Height of the trunk base. Blank = the ground under it. Drag the box to set it.">
        <LenInput testId="base-elevation" value={plant.elevationOverrideM} fallback={gz} placeholder={`ground ${formatLength(gz)}`} min={-1e3} onChange={m => mut(t => { t.elevationOverrideM = m; })} />
        <ResetLink show={plant.elevationOverrideM != null} onClick={() => mut(t => { delete t.elevationOverrideM; })} />
      </Row>
    </Section>
    <Section id="spacing" title="Spacing">
      <Row label="Room around it" title="Canopy edge-to-edge gap for this tree. Blank = the Settings value.">
        <LenInput value={plant.gapOverrideM} placeholder={`default ${formatLength(project.settings.globalGapM)}`} onChange={m => mut(t => { t.gapOverrideM = m; })} />
        <ResetLink show={plant.gapOverrideM != null} onClick={() => mut(t => { delete t.gapOverrideM; })} />
      </Row>
    </Section>
  </>;
}

function AnchorProps({ obj, index, project, ground }: { obj: Exclude<AnyObject, Plant>; index: number | null; project: Project; ground: Ground | null }) {
  const update = useStore(s => s.update);
  if (index == null || !obj.path.anchors[index]) return <div className="note">Drag a point to move it, or click it to type its position. Double-click an edge to add a point; Delete removes the selected point. Double-click a point to toggle corner / smooth.</div>;
  const datum = project.datum ?? { x: 0, y: 0 };
  const a = obj.path.anchors[index], n = obj.path.anchors.length;
  const hasNext = obj.path.closed || index < n - 1;
  const next = obj.path.anchors[(index + 1) % n];
  const move = (fn: (p: { x: number; y: number }) => { x: number; y: number }, which = index) => update(p => {
    const t = findObject(p as Project, obj.id);
    if (!t || t.kind === 'plant') return;
    const an = t.path.anchors[which];
    const np = fn(an.p), dx = np.x - an.p.x, dy = np.y - an.p.y;
    an.p = np;
    if (an.in) an.in = { x: an.in.x + dx, y: an.in.y + dy };
    if (an.out) an.out = { x: an.out.x + dx, y: an.out.y + dy };
  });
  return (
    <fieldset>
      <legend>Point {index + 1} of {n}</legend>
      <Row label={project.datum ? 'X (from reference)' : 'X'}><LenInput testId="anchor-x" value={a.p.x - datum.x} min={-1e6} onChange={m => move(p => ({ x: m + datum.x, y: p.y }))} /></Row>
      <Row label={project.datum ? 'Y (from reference)' : 'Y'}><LenInput testId="anchor-y" value={a.p.y - datum.y} min={-1e6} onChange={m => move(p => ({ x: p.x, y: m + datum.y }))} /></Row>
      {obj.kind === 'terrain' && (
        <Row label="Elevation" title="Height of this point. Points shared with other terrain faces move with it.">
          <LenInput testId="point-z" value={a.z ?? 0} min={-1e3} onChange={m => update(p => setTerrainZ(p as Project, a.p, m))} />
        </Row>
      )}
      {obj.kind === 'path' && (() => {
        const gz = groundAt(ground, a.p);
        return (
          <Row label="Elevation" title="The path follows the ground. Set a height here where the ground is wrong (e.g. scan noise under a tree); the path blends to it.">
            <LenInput testId="point-z" value={a.z} fallback={gz} placeholder={`ground ${formatLength(gz)}`} min={-1e3} onChange={m => update(p => { const t = findObject(p as Project, obj.id); if (t && t.kind === 'path') t.path.anchors[index].z = m; })} />
            <ResetLink show={a.z != null} onClick={() => update(p => { const t = findObject(p as Project, obj.id); if (t && t.kind === 'path') delete t.path.anchors[index].z; })} />
          </Row>
        );
      })()}
      {hasNext && (
        <Row label="Edge to next point" title="Straight-line length to the next point. Editing moves the next point along the edge.">
          <LenInput testId="edge-length" value={dist(a.p, next.p)} min={0.01} onChange={m => {
            const l = dist(a.p, next.p) || 1;
            move(() => ({ x: a.p.x + ((next.p.x - a.p.x) / l) * m, y: a.p.y + ((next.p.y - a.p.y) / l) * m }), (index + 1) % n);
          }} />
        </Row>
      )}
    </fieldset>
  );
}

/** Display options that apply to every object: see-through (2D and 3D), hidden in 3D, casts shadow. */
function DisplayProps({ obj, mut }: { obj: AnyObject; mut: Mut<AnyObject> }) {
  const op = Math.round((obj.opacity ?? 1) * 100);
  const casts = obj.kind === 'structure' || obj.kind === 'plant' || obj.kind === 'trellis';
  return (
    <>
      <Row label="See-through">
        <input type="range" min={0} max={100} step={5} value={op} data-testid="obj-opacity" onChange={e => mut(t => { const v = +e.target.value / 100; if (v >= 1) delete t.opacity; else t.opacity = v; })} />
        <span className="pct">{op}%</span>
      </Row>
      <Toggle label="Hide in 3D" testId="hide-3d" checked={!!obj.hidden3d} onChange={c => mut(t => { if (c) t.hidden3d = true; else delete t.hidden3d; })} />
      {casts && <Toggle label="Casts shadow" testId="cast-shadow" title="Off: no shadow in 3D or in the sun results (e.g. when the scan already has it)" checked={obj.castShadow !== false} onChange={c => mut(t => { if (c) delete t.castShadow; else t.castShadow = false; })} />}
    </>
  );
}

/** Terrain face: slope, and building the next face off one of its edges. */
function TerrainProps({ face, index }: { face: Extract<AnyObject, { kind: 'terrain' }>; index: number | null }) {
  const update = useStore(s => s.update);
  const [out, setOut] = useState(ft(10));
  const [down, setDown] = useState(ft(4));
  const n = face.path.anchors.length;
  const extrude = () => {
    if (index == null) return;
    const path = extrudeEdge(face, index, out, down);
    if (!path) return;
    let id = '';
    update(p => { const f = newTerrainFace(p as Project, path); id = f.id; p.terrain.push(f); });
    useStore.setState({ selection: [id], selAnchor: { id, index: 2 } });
  };
  const slope = (Math.atan2(down, Math.max(1e-6, out)) * 180) / Math.PI;
  return <>
    <div className="note" data-testid="face-slope">Slope {faceSlopeDeg(face).toFixed(1)}° · {n} points</div>
    <fieldset>
      <legend>Add a slope</legend>
      <div className="note" style={{ minHeight: '2.6em' }}>{index == null ? 'Click a point: the edge from it to the next point is extruded.' : `Edge from point ${index + 1} to point ${((index + 1) % n) + 1}. A new face is added outward and lower; drag its points to adjust.`}</div>
      <Row label="Out"><LenInput testId="extrude-out" value={out} min={0.1} onChange={setOut} /></Row>
      <Row label="Down"><LenInput testId="extrude-down" value={down} min={-1e3} onChange={setDown} /></Row>
      <div className="note">= {slope.toFixed(1)}° slope</div>
      <button data-testid="extrude" disabled={index == null} onClick={extrude}>Add slope from this edge</button>
    </fieldset>
  </>;
}

function StyleProps({ obj, mut }: { obj: AnyObject; mut: Mut<AnyObject> }) {
  const st = resolvedStyle(obj, obj.kind === 'plant' ? SPECIES_MAP[obj.speciesId]?.color : undefined);
  const has = Object.keys(obj.style).length > 0;
  return (
    <>
      <div className="sub">Colors{has ? ' (custom)' : ''}</div>
      <Row label="Stroke">
        <input type="color" value={st.stroke} onChange={e => mut(t => { t.style.strokeColor = e.target.value; })} />
        <NumInput value={Math.round(st.strokeOpacity * 100)} min={0} max={100} step={5} onChange={n => mut(t => { t.style.strokeOpacity = n / 100; })} /> %
      </Row>
      <Row label="Fill">
        <input type="color" value={st.fill} onChange={e => mut(t => { t.style.fillColor = e.target.value; })} />
        <NumInput value={Math.round(st.fillOpacity * 100)} min={0} max={100} step={5} onChange={n => mut(t => { t.style.fillOpacity = n / 100; })} /> %
      </Row>
      {has && <button className="link" onClick={() => mut(t => { t.style = {}; })}>Reset to default colors</button>}
    </>
  );
}
void ft;

/** A "reset" link that keeps its space when hidden, so the input next to it never shifts. */
function ResetLink({ show, onClick }: { show: boolean; onClick: () => void }) {
  return <button className="link" style={{ visibility: show ? 'visible' : 'hidden' }} tabIndex={show ? 0 : -1} onClick={onClick}>reset</button>;
}
