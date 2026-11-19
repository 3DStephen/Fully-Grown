// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// The manifest: what is in the frame, in words and numbers. Built from the plan alone (no image needed), then
// tightened with the ID pass once the 3D view has rendered it (refineWithIdPass).
//
// It is the only description of the garden a render service gets. Privacy rule: climate yes, address no. The
// location label and exact coordinates never go in.
import type { Project, SpeciesMap, Vec2 } from '../../types';
import { SPECIES_MAP } from '../../data';
import { DEFAULTS } from '../config';
import { flattenPath, segmentBand } from '../geometry';
import { groundAt, plantBase, structureBase, trellisZ, type Ground } from '../ground';
import { canopyEllipsoid, plantHeight } from '../plants';
import { sunDirection } from '../sun/solar';
import { vineCount, trellisLength } from '../trellis';
import { cameraBasis, project as projectPoint, sunBearingFromView } from './camera';
import { AREA_CLASS, AREA_MATERIAL, PATH_MATERIAL, UNPLANNED_GROUND } from './config';
import { RENDER_DEFAULTS } from './config';
import { decodeId } from './ids';
import { seasonFor } from './season';
import type { BaseSource, PlantInstance, Raster, RenderManifest, ScreenFootprint, Shot, StructureInstance, SurfaceInstance, Vec3 } from './types';
import { BUILTIN_VISUALS, describePlant, sizeClass, visualFor, type VisualMap } from './visual';

export interface ManifestInput {
  project: Project;
  shot: Shot;
  ground: Ground | null;
  baseSource: BaseSource;
  species?: SpeciesMap;
  visuals?: VisualMap;
}

/** Bounding box on screen of some plan points; null when none of them is in front of the camera or the box misses the frame. */
function footprint(shot: Shot, pts: Vec3[], fill = 1): ScreenFootprint | null {
  const basis = cameraBasis(shot.pose), W = shot.widthPx, H = shot.heightPx;
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const p of pts) {
    const q = projectPoint(shot.pose, W, H, p, basis);
    if (!q) continue;
    u0 = Math.min(u0, q.u); u1 = Math.max(u1, q.u); v0 = Math.min(v0, q.v); v1 = Math.max(v1, q.v);
  }
  if (u0 === Infinity) return null;
  const box = { u0: Math.max(0, u0), v0: Math.max(0, v0), u1: Math.min(W, u1), v1: Math.min(H, v1) };
  if (box.u1 <= box.u0 || box.v1 <= box.v0) return null;
  return { box, center: { u: (box.u0 + box.u1) / 2, v: (box.v0 + box.v1) / 2 }, coverage: ((box.u1 - box.u0) * (box.v1 - box.v0) * fill) / (W * H), counted: false };
}

const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Points on a canopy ellipsoid plus the foot of the trunk: enough for a screen box from any side. */
function canopyPoints(cx: number, cy: number, cz: number, a: number, b: number, baseZ: number): Vec3[] {
  const pts: Vec3[] = [{ x: cx, y: cy, z: baseZ }, { x: cx, y: cy, z: cz + b }, { x: cx, y: cy, z: cz - b }];
  for (let k = 0; k < 12; k++) {
    const t = (k * Math.PI) / 6;
    pts.push({ x: cx + a * Math.cos(t), y: cy + a * Math.sin(t), z: cz });
    pts.push({ x: cx + a * 0.7071 * Math.cos(t), y: cy + a * 0.7071 * Math.sin(t), z: cz + b * 0.7071 });
  }
  return pts;
}

/** Sun at the shot's date and time (the same local clock as the Sun tab's scrubber). */
function sunAt(project: Project, shot: Shot) {
  const [y, m, d] = shot.when.date.split('-').map(Number);
  const s = project.settings;
  const dir = sunDirection(new Date(y, (m || 1) - 1, d || 1, 0, shot.when.minutes), s.location.lat, s.location.lon, s.northAngleDeg);
  return { dir, month: m || 1, night: dir.altitudeDeg <= DEFAULTS.minSunAltitudeDeg };
}

export function buildManifest(inp: ManifestInput): RenderManifest {
  const { project, shot, ground } = inp, species = inp.species ?? SPECIES_MAP, visuals = inp.visuals ?? BUILTIN_VISUALS;
  const sun = sunAt(project, shot);
  const onGround = (p: Vec2, lift = 0): Vec3 => ({ x: p.x, y: p.y, z: groundAt(ground, p) + lift });
  const ids = idIndexMap(project);

  const structures: StructureInstance[] = [];
  for (const s of project.structures) {
    const idIndex = ids.get(s.id)!, base = structureBase(s, ground), pts = flattenPath(s.path);
    const screen = footprint(shot, pts.flatMap(p => [{ x: p.x, y: p.y, z: base }, { x: p.x, y: p.y, z: base + s.heightM }]));
    if (screen) structures.push({ id: s.id, label: s.label, heightM: s.heightM, inScan: s.inScan, screen, idIndex });
  }

  const surfaces: SurfaceInstance[] = [];
  for (const a of project.areas) {
    const idIndex = ids.get(a.id)!, screen = footprint(shot, flattenPath(a.path).map(p => onGround(p)));
    if (screen) surfaces.push({ id: a.id, label: a.label, semantic: AREA_CLASS[a.areaType], material: AREA_MATERIAL[a.areaType], screen, idIndex });
  }
  for (const w of project.paths) {
    const line = flattenPath(w.path), edge: Vec2[] = [];                       // both edges of the ribbon, not its center line
    for (let i = 1; i < line.length; i++) edge.push(...segmentBand(line[i - 1], line[i], w.widthM / 2));
    const idIndex = ids.get(w.id)!, screen = footprint(shot, edge.map(p => onGround(p)));
    if (screen) surfaces.push({ id: w.id, label: w.label, semantic: w.pathStyle === 'stairs' ? 'stairs' : 'path', material: `${PATH_MATERIAL[w.pathStyle]}, ${(w.widthM / 0.3048).toFixed(1)} ft wide`, screen, idIndex });
  }

  const plants: PlantInstance[] = [];
  for (const t of project.trellises) {
    const idIndex = ids.get(t.id)!, sp = species[t.species];
    if (!sp) continue;
    const line = flattenPath(t.path);
    const screen = footprint(shot, line.flatMap(p => { const z = trellisZ(t, ground, p); return [{ x: p.x, y: p.y, z }, { x: p.x, y: p.y, z: z + t.heightM }]; }));
    if (!screen || !line.length) continue;
    const mid = line[Math.floor(line.length / 2)], base = { x: mid.x, y: mid.y, z: trellisZ(t, ground, mid) };
    const visual = visualFor(sp, visuals), season = seasonFor(sp, visual, sun.month);
    plants.push({
      id: t.id, label: t.label, speciesId: sp.id, kind: 'vine', canopyDiameterM: t.foliageHalfWidthM * 2, heightM: t.heightM, trunkHeightM: sp.trunkHeightM,
      base, sizeClass: 'unknown', existing: false, season, distanceM: dist3(base, shot.pose.eye), screen, idIndex,
      description: describePlant({ label: t.label, sp, visual, canopyDiameterM: t.foliageHalfWidthM * 2, heightM: t.heightM, sizeClass: 'unknown', season, existing: false, vineCount: vineCount(trellisLength(t), t.vineSpacingM) }),
    });
  }
  for (const p of project.plants) {
    const idIndex = ids.get(p.id)!, sp = species[p.speciesId];
    if (!sp) continue;
    const baseZ = plantBase(p, ground), e = canopyEllipsoid(p, sp, baseZ);
    const screen = footprint(shot, canopyPoints(e.cx, e.cy, e.cz, e.a, e.b, baseZ), Math.PI / 4);
    if (!screen) continue;
    const visual = visualFor(sp, visuals), season = seasonFor(sp, visual, sun.month), size = sizeClass(sp, p.targetCanopyDiameterM), heightM = plantHeight(p, sp);
    plants.push({
      id: p.id, label: p.label, speciesId: sp.id, kind: 'tree', canopyDiameterM: p.targetCanopyDiameterM, heightM, trunkHeightM: sp.trunkHeightM,
      base: { x: p.pos.x, y: p.pos.y, z: baseZ }, sizeClass: size, existing: !!p.ignoreRules, season,
      distanceM: dist3({ x: e.cx, y: e.cy, z: e.cz }, shot.pose.eye), screen, idIndex,
      description: describePlant({ label: p.label, sp, visual, canopyDiameterM: p.targetCanopyDiameterM, heightM, sizeClass: size, season, existing: !!p.ignoreRules }),
    });
  }

  const s = project.settings, lat = s.location.lat;
  return {
    version: 1,
    shot: { kind: shot.kind, widthPx: shot.widthPx, heightPx: shot.heightPx, fovYDeg: shot.pose.fovYDeg, pitchDeg: shot.pose.pitchDeg, eyeAboveGroundM: shot.pose.eye.z - groundAt(ground, shot.pose.eye) },
    when: { ...shot.when, month: sun.month },
    sun: { night: sun.night, altitudeDeg: sun.dir.altitudeDeg, bearingFromViewDeg: sunBearingFromView(shot.pose, sun.dir) },
    site: { usdaZone: s.climate.usdaZone, sunsetZone: s.climate.sunsetZone, latitudeBand: `about ${Math.round(Math.abs(lat))} degrees ${lat >= 0 ? 'north' : 'south'}`, groundSource: s.groundSource },
    baseSource: inp.baseSource,
    plants, surfaces, structures,
    unplannedGround: { ...UNPLANNED_GROUND },
  };
}

/** ID-pass index of every object: structures, areas, paths, vine rows, plants, in plan order. The guide renderer
 *  (guides.three.ts) must color objects with this same map, visible in the shot or not. */
export function idIndexMap(p: Project): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of [...p.structures, ...p.areas, ...p.paths, ...p.trellises, ...p.plants]) m.set(o.id, m.size);
  return m;
}

/**
 * Replace the estimated screen boxes with what the ID pass really shows: true pixel counts, and objects fully hidden
 * behind others (or outside the frame) drop out of the lists.
 */
export function refineWithIdPass(m: RenderManifest, id: Raster, levels: number = RENDER_DEFAULTS.idLevels): RenderManifest {
  const stats = new Map<number, { n: number; u0: number; v0: number; u1: number; v1: number }>();
  const d = id.data, W = id.width, H = id.height;
  for (let v = 0, i = 0; v < H; v++) for (let u = 0; u < W; u++, i += 4) {
    const k = decodeId(d[i], d[i + 1], d[i + 2], levels);
    if (k < 0) continue;
    const s = stats.get(k);
    if (!s) stats.set(k, { n: 1, u0: u, v0: v, u1: u + 1, v1: v + 1 });
    else { s.n++; if (u < s.u0) s.u0 = u; if (u + 1 > s.u1) s.u1 = u + 1; if (v < s.v0) s.v0 = v; if (v + 1 > s.v1) s.v1 = v + 1; }
  }
  const sx = m.shot.widthPx / W, sy = m.shot.heightPx / H;      // the ID pass may be rendered smaller than the shot
  const fix = <T extends { idIndex: number; screen: ScreenFootprint }>(list: T[]): T[] => list.flatMap(o => {
    const s = stats.get(o.idIndex);
    if (!s) return [];
    const box = { u0: s.u0 * sx, v0: s.v0 * sy, u1: s.u1 * sx, v1: s.v1 * sy };
    return [{ ...o, screen: { box, center: { u: (box.u0 + box.u1) / 2, v: (box.v0 + box.v1) / 2 }, coverage: s.n / (W * H), counted: true } }];
  });
  return { ...m, plants: fix(m.plants), surfaces: fix(m.surfaces), structures: fix(m.structures) };
}
