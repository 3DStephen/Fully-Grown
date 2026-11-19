// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Ready-made cameras for "Create a Picture": a ring of orbit shots, the overview from above, both frame orientations,
// and the three light settings (morning, midday, evening). All of it is derived from the plan, so the same shot can be
// asked for again next month and lands on the same camera.
import { getTimes } from 'suncalc';
import type { Settings, Species } from '../../types';
import type { SceneBounds } from '../scene3d';
import { aerialPose } from './camera';
import { RENDER_DEFAULTS } from './config';
import type { Shot, ShotWhen } from './types';

export type Orientation = 'landscape' | 'portrait' | 'square';
const ASPECT: Record<Orientation, number> = { landscape: 3 / 2, portrait: 2 / 3, square: 1 };
/** Pixel size of a frame, sides rounded to a multiple of 8 (what image services accept). */
export function frameSize(o: Orientation, longSidePx: number = RENDER_DEFAULTS.picture.longSidePx): { widthPx: number; heightPx: number } {
  const a = ASPECT[o], snap = (v: number) => Math.max(8, Math.round(v / 8) * 8);
  return a >= 1 ? { widthPx: snap(longSidePx), heightPx: snap(longSidePx / a) } : { widthPx: snap(longSidePx * a), heightPx: snap(longSidePx) };
}
export const orientationOf = (s: Pick<Shot, 'widthPx' | 'heightPx'>): Orientation => (s.widthPx > s.heightPx ? 'landscape' : s.widthPx < s.heightPx ? 'portrait' : 'square');

export interface AerialOptions { headingDeg?: number; elevationDeg?: number; orientation?: Orientation; longSidePx?: number; centerZ?: number }
/** One view of the whole garden from above. `headingDeg` = the plan direction the camera looks (90 = toward plan +y). */
export function aerialShot(b: SceneBounds, when: ShotWhen, opts: AerialOptions = {}): Shot {
  const size = frameSize(opts.orientation ?? 'landscape', opts.longSidePx), heading = opts.headingDeg ?? 90, elev = opts.elevationDeg ?? RENDER_DEFAULTS.picture.orbitElevationDeg;
  return {
    id: `aerial-${Math.round(heading)}-${Math.round(elev)}-${orientationOf(size)}`, label: 'From above', kind: 'aerial', ...size, when,
    pose: aerialPose(b, size.widthPx / size.heightPx, { headingDeg: heading, elevationDeg: elev, centerZ: opts.centerZ }),
  };
}
/** A ring of cameras around the garden, evenly spaced, all the same height and distance: an orbit. */
export function orbitShots(b: SceneBounds, when: ShotWhen, opts: AerialOptions & { count?: number } = {}): Shot[] {
  const n = Math.max(1, opts.count ?? RENDER_DEFAULTS.picture.orbitShots), start = opts.headingDeg ?? 90;
  return Array.from({ length: n }, (_, i) => ({ ...aerialShot(b, when, { ...opts, headingDeg: (start + (360 * i) / n) % 360 }), label: `Orbit ${i + 1} of ${n}` }));
}
/** The same shot in another frame shape. From-above shots are re-fitted so the whole garden stays in frame; standing
 *  and matched shots keep their camera (a matched photo cannot be re-framed). */
export function withOrientation(shot: Shot, o: Orientation, b?: SceneBounds): Shot {
  if (shot.kind === 'matched' || orientationOf(shot) === o) return shot;
  const size = frameSize(o, Math.max(shot.widthPx, shot.heightPx));
  const pose = shot.kind === 'aerial' && b ? aerialPose(b, size.widthPx / size.heightPx, { headingDeg: shot.pose.yawDeg, elevationDeg: -shot.pose.pitchDeg, fovYDeg: shot.pose.fovYDeg }) : shot.pose;
  return { ...shot, ...size, pose, id: shot.id.replace(/-(landscape|portrait|square)$/, '') + `-${o}` };
}

export type LightSetting = 'morning' | 'midday' | 'evening';
export const LIGHT_LABEL: Record<LightSetting, string> = { morning: 'Morning', midday: 'Midday', evening: 'Evening' };
const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
/** Clock times (minutes after local midnight, like the Sun tab) of the three light settings on a date: an hour after
 *  sunrise, solar noon (the sun at its highest, not 12:00), an hour before sunset. */
export function lightTimes(settings: Pick<Settings, 'location'>, date: string): Record<LightSetting, number> {
  const [y, m, d] = date.split('-').map(Number), off = RENDER_DEFAULTS.picture.lightOffsetMin;
  const t = getTimes(new Date(y, m - 1, d, 12), settings.location.lat, settings.location.lon);
  const noon = minutesOf(t.solarNoon);
  const ok = (d: Date | null): d is Date => !!d && !Number.isNaN(d.getTime());
  const rise = ok(t.sunrise) ? minutesOf(t.sunrise) : noon - 360, set = ok(t.sunset) ? minutesOf(t.sunset) : noon + 360;   // polar day or night: no sunrise
  return { morning: Math.min(noon, rise + off), midday: noon, evening: Math.max(noon, set - off) };
}
/** A shot at one of the three light settings (same camera, same date). */
export function withLight(shot: Shot, light: LightSetting, settings: Pick<Settings, 'location'>): Shot {
  return { ...shot, id: `${shot.id.replace(/@(morning|midday|evening)$/, '')}@${light}`, when: { date: shot.when.date, minutes: lightTimes(settings, shot.when.date)[light] } };
}
/** The date pictures default to: the middle of the species' first peak harvest month, else mid-July. */
export function showcaseDate(year: number, species?: Species): string {
  const w = species?.harvestWindows?.[0], month = w ? w.peakMonths[0] ?? w.startMonth : 7;
  return `${year}-${String(month).padStart(2, '0')}-15`;
}
