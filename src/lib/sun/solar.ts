// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { getPosition } from 'suncalc';
import type { Settings } from '../../types';
import { DEFAULTS } from '../config';

export interface SunDir { x: number; y: number; z: number; altitudeDeg: number; azimuthDeg: number }

/**
 * Unit vector pointing from the ground toward the sun, in plan space (x right, y up-screen, z up).
 * northAngleDeg = clockwise rotation of true north from plan +Y.
 */
export function sunDirection(date: Date, lat: number, lon: number, northAngleDeg: number): SunDir {
  // suncalc v2 returns degrees; azimuth is a compass bearing (clockwise from north)
  const pos = getPosition(date, lat, lon);
  const azN = (pos.azimuth * Math.PI) / 180, alt = (pos.altitude * Math.PI) / 180;
  const ca = Math.cos(alt);
  const east = Math.sin(azN) * ca, north = Math.cos(azN) * ca;
  const t = (northAngleDeg * Math.PI) / 180;
  // plan-space unit vectors: north = (sin t, cos t), east = (cos t, −sin t)
  return {
    x: east * Math.cos(t) + north * Math.sin(t),
    y: -east * Math.sin(t) + north * Math.cos(t),
    z: Math.sin(alt),
    altitudeDeg: pos.altitude,
    azimuthDeg: ((pos.azimuth % 360) + 360) % 360,
  };
}

/** [month (1-12), day] pairs to sample for a preset. */
export function sampleDays(sun: Settings['sun'], dayStep = DEFAULTS.sunDayStep): { month: number; day: number }[] {
  const Y = DEFAULTS.referenceYear;
  let start: Date, end: Date;
  switch (sun.preset) {
    case 'winterSolstice': return [{ month: 12, day: 21 }];
    case 'summerSolstice': return [{ month: 6, day: 21 }];
    case 'annual': start = new Date(Date.UTC(Y, 0, 1)); end = new Date(Date.UTC(Y, 11, 31)); break;
    case 'custom': {
      const parse = (s: string | undefined, fb: Date) => {
        const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return m ? new Date(Date.UTC(Y, +m[2] - 1, +m[3])) : fb;
      };
      start = parse(sun.customRange?.[0], new Date(Date.UTC(Y, 2, 1)));
      end = parse(sun.customRange?.[1], new Date(Date.UTC(Y, 9, 31)));
      if (end < start) end = new Date(end.getTime() + 365 * 864e5); // range wraps the new year
      break;
    }
    default: start = new Date(Date.UTC(Y, 2, 1)); end = new Date(Date.UTC(Y, 9, 31));
  }
  const days: { month: number; day: number }[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += dayStep * 864e5) {
    const d = new Date(t);
    days.push({ month: d.getUTCMonth() + 1, day: d.getUTCDate() });
  }
  return days;
}

export interface SunSamples {
  /** x, y, z per sample */
  dirs: Float64Array; months: Uint8Array; count: number;
  dtHours: number; dayCount: number;
}

/** Sun direction samples for a list of days, every `minuteStep` minutes while altitude > minAltDeg. */
export function buildSamples(
  days: { month: number; day: number }[], lat: number, lon: number, northAngleDeg: number,
  minuteStep = DEFAULTS.sunMinuteStep, minAltDeg = DEFAULTS.minSunAltitudeDeg,
): SunSamples {
  const dirs: number[] = [], months: number[] = [];
  for (const { month, day } of days) {
    // local mean solar midnight, so each day is covered whole regardless of time zone
    const t0 = Date.UTC(DEFAULTS.referenceYear, month - 1, day) - (lon / 15) * 3600e3;
    for (let m = minuteStep / 2; m < 1440; m += minuteStep) {
      const d = sunDirection(new Date(t0 + m * 60e3), lat, lon, northAngleDeg);
      if (d.altitudeDeg > minAltDeg) { dirs.push(d.x, d.y, d.z); months.push(month); }
    }
  }
  return { dirs: Float64Array.from(dirs), months: Uint8Array.from(months), count: months.length, dtHours: minuteStep / 60, dayCount: days.length };
}
