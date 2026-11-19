// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Photo matching: find the camera that took a photo, from a few points the owner marks in the photo and on the plan.
//
// The owner drops pins: "this spot in the photo is that corner of the building / that fence post / the foot of that
// tree". Each pin gives two equations; the camera has seven unknowns (where it stood: 3, where it pointed: 3, how wide
// the lens is: 1). Helps that cut the pins needed:
//   - the photo's EXIF focal length (lens known)            -> one unknown fewer
//   - "I stood about here" on the plan + a handheld height   -> a good start and a tie-breaker
//   - phones are held nearly level                           -> roll stays near zero
// Solved by least squares on the pin errors in pixels (Levenberg-Marquardt, numeric derivatives, several starts).
// Lens distortion is ignored: fine for a phone's main camera, not for its ultra-wide.
import type { Id, Vec2 } from '../../types';
import { groundAt, type Ground } from '../ground';
import { cameraBasis, focalPx, fovYFromFocalPx, lookAt } from './camera';
import { RENDER_DEFAULTS } from './config';
import type { CameraPose, Pin, Vec3 } from './types';

const RAD = Math.PI / 180;
const EXACT_PRIOR_PX = 4;           // one sigma off a prior costs as much as one pin being this many pixels off

export type MatchWarning =
  | 'too-few-pins'              // fewer pins than unknowns: the answer leans on the priors
  | 'flat-pins-unknown-lens'    // all pins at one height and no EXIF lens: add a roof corner or another raised point
  | 'high-error'                // some pin is probably on the wrong spot
  | 'pin-behind-camera';

export interface MatchInput {
  pins: Pin[];
  photoW: number; photoH: number;
  focalPriorPx?: number;
  standHere?: Vec2;
  /** Photo taken by a person standing on the ground (default true): keeps the camera near eye height. */
  handheld?: boolean;
  ground?: Ground | null;
  /** A camera to start from, e.g. the last solve or the current 3D view. */
  initial?: CameraPose;
  /** "I was facing this way": plan direction, degrees counter-clockwise from +X (the yaw convention). */
  lookDirDeg?: number;
  /** How far off the hints may be (defaults in config.photoMatch). */
  lookDirSigmaDeg?: number; standHereSigmaM?: number; focalSigmaRel?: number;
  /** How far off a hand-placed pin typically is, in photo pixels. Sets how much the pins count against the hints, and
   *  beyond about this distance a pin's pull stops growing (so one bad pin cannot drag the camera). Default: exact pins. */
  pinSigmaPx?: number;
}
export interface MatchResult {
  pose: CameraPose;
  rmsPx: number;
  /** Per pin, how far the solved camera puts it from where it was clicked. */
  pinErrors: { pinId: Id; errorPx: number }[];
  /** With a high error and 5+ pins: the pin whose removal makes the rest fit (at least twice as well). A misplaced
   *  pin drags the whole fit, so it is NOT simply the pin with the largest error; each pin is left out in turn. */
  suspectPinId?: Id;
  warnings: MatchWarning[];
  iterations: number;
}

// parameters: eye x, y, z (m), yaw, pitch, roll (rad), log(focal px)
type Params = [number, number, number, number, number, number, number];
const toPose = (p: Params, photoH: number): CameraPose => ({
  eye: { x: p[0], y: p[1], z: p[2] }, yawDeg: p[3] / RAD, pitchDeg: p[4] / RAD, rollDeg: p[5] / RAD, fovYDeg: fovYFromFocalPx(Math.exp(p[6]), photoH),
});
const fromPose = (c: CameraPose, photoH: number): Params => [c.eye.x, c.eye.y, c.eye.z, c.yawDeg * RAD, c.pitchDeg * RAD, c.rollDeg * RAD, Math.log(focalPx(c.fovYDeg, photoH))];

function residuals(p: Params, inp: MatchInput, raw = false): number[] {
  const basis = cameraBasis({ yawDeg: p[3] / RAD, pitchDeg: p[4] / RAD, rollDeg: p[5] / RAD });
  const f = Math.exp(p[6]), out: number[] = [];
  for (const pin of inp.pins) {
    const dx = pin.world.x - p[0], dy = pin.world.y - p[1], dz = pin.world.z - p[2];
    const zc = dx * basis.f.x + dy * basis.f.y + dz * basis.f.z;
    if (zc < 0.05) { const pen = 1e3 + (0.05 - zc) * 1e3; out.push(pen, pen); continue; }   // behind the camera: push it back in front
    let du = inp.photoW / 2 + (f * (dx * basis.r.x + dy * basis.r.y + dz * basis.r.z)) / zc - pin.image.u;
    let dv = inp.photoH / 2 - (f * (dx * basis.u.x + dy * basis.u.y + dz * basis.u.z)) / zc - pin.image.v;
    if (inp.pinSigmaPx && !raw) {          // Huber: full pull up to 1.5 sigma, then only growing like a square root
      const d = Math.hypot(du, dv), k = 1.5 * inp.pinSigmaPx;
      if (d > k) { const g = Math.sqrt(k * (2 * d - k)) / d; du *= g; dv *= g; }
    }
    out.push(du, dv);
  }
  if (raw) return out;
  const pm = RENDER_DEFAULTS.photoMatch, PRIOR_PX = inp.pinSigmaPx ?? EXACT_PRIOR_PX;
  const standSigma = inp.standHereSigmaM ?? pm.standHereSigmaM;
  if (inp.standHere) out.push((PRIOR_PX * (p[0] - inp.standHere.x)) / standSigma, (PRIOR_PX * (p[1] - inp.standHere.y)) / standSigma);
  if (inp.lookDirDeg != null) {
    const off = Math.atan2(Math.sin(p[3] - inp.lookDirDeg * RAD), Math.cos(p[3] - inp.lookDirDeg * RAD));
    out.push((PRIOR_PX * off) / ((inp.lookDirSigmaDeg ?? pm.easy.lookDirSigmaDeg) * RAD));
  }
  if (inp.handheld !== false) {
    const g = groundAt(inp.ground ?? null, inp.standHere ?? { x: p[0], y: p[1] });
    out.push((PRIOR_PX * (p[2] - g - RENDER_DEFAULTS.eyeHeightM)) / pm.eyeHeightSigmaM);
  }
  out.push((PRIOR_PX * p[5]) / (pm.rollSigmaDeg * RAD));
  if (inp.focalPriorPx) out.push((PRIOR_PX * (p[6] - Math.log(inp.focalPriorPx))) / (inp.focalSigmaRel ?? pm.focalSigmaRel));
  return out;
}
const sumSq = (r: number[]) => r.reduce((s, v) => s + v * v, 0);

/** Solve A x = b for a small dense system (Gaussian elimination with pivoting). null = singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-14) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j]; x[r] = s / M[r][r]; }
  return x;
}

const STEP: Params = [1e-4, 1e-4, 1e-4, 1e-6, 1e-6, 1e-6, 1e-6];
function refine(start: Params, inp: MatchInput, maxIter = 80): { p: Params; cost: number; iterations: number } {
  let p = [...start] as Params, r = residuals(p, inp), cost = sumSq(r), lambda = 1e-3, it = 0;
  for (; it < maxIter; it++) {
    const J: number[][] = r.map(() => new Array<number>(7).fill(0));
    for (let k = 0; k < 7; k++) {
      const a = [...p] as Params, b = [...p] as Params; a[k] += STEP[k]; b[k] -= STEP[k];
      const ra = residuals(a, inp), rb = residuals(b, inp);
      for (let i = 0; i < r.length; i++) J[i][k] = (ra[i] - rb[i]) / (2 * STEP[k]);
    }
    const A = Array.from({ length: 7 }, (_, i) => Array.from({ length: 7 }, (_, j) => J.reduce((s, row) => s + row[i] * row[j], 0)));
    const g = Array.from({ length: 7 }, (_, i) => J.reduce((s, row, n) => s + row[i] * r[n], 0));
    let stepped = false;
    while (lambda < 1e12) {
      const d = solve(A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-12 : v))), g.map(v => -v));
      if (d) {
        const q = p.map((v, i) => v + d[i]) as Params, rq = residuals(q, inp), cq = sumSq(rq);
        if (cq < cost) { const gain = cost - cq; p = q; r = rq; cost = cq; lambda *= 0.3; stepped = gain > 1e-12 * (1 + cost); break; }
      }
      lambda *= 10;
    }
    if (!stepped) break;
  }
  return { p, cost, iterations: it };
}

/** Starting cameras: where the owner said they stood (or a ring around the pins), aimed at the pins, a few lenses. */
function starts(inp: MatchInput): Params[] {
  const n = inp.pins.length, g = inp.ground ?? null;
  const c: Vec3 = { x: 0, y: 0, z: 0 };
  for (const pin of inp.pins) { c.x += pin.world.x / n; c.y += pin.world.y / n; c.z += pin.world.z / n; }
  const spread = Math.max(2, ...inp.pins.map(pin => Math.hypot(pin.world.x - c.x, pin.world.y - c.y)));
  const eyes: Vec3[] = [];
  const at = (x: number, y: number) => eyes.push({ x, y, z: groundAt(g, { x, y }) + RENDER_DEFAULTS.eyeHeightM });
  if (inp.standHere) at(inp.standHere.x, inp.standHere.y);
  else for (const k of [1.5, 3]) for (let a = 0; a < 8; a++) at(c.x + Math.cos((a * Math.PI) / 4) * spread * k, c.y + Math.sin((a * Math.PI) / 4) * spread * k);
  const fovs = inp.focalPriorPx ? [fovYFromFocalPx(inp.focalPriorPx, inp.photoH)] : RENDER_DEFAULTS.photoMatch.fallbackFovYDeg;
  const out: Params[] = inp.initial ? [fromPose(inp.initial, inp.photoH)] : [];
  for (const eye of eyes) for (const fov of fovs) out.push(fromPose(lookAt(eye, c, fov), inp.photoH));
  if (inp.lookDirDeg != null) for (const eye of eyes.slice(0, 1)) for (const fov of fovs) out.push(fromPose({ eye, yawDeg: inp.lookDirDeg, pitchDeg: 0, rollDeg: 0, fovYDeg: fov }, inp.photoH));
  return out;
}

/** Find the camera. Throws when there are no pins at all; otherwise always answers, with warnings to show the owner. */
export function solvePhotoMatch(inp: MatchInput): MatchResult {
  if (!inp.pins.length) throw new Error('photo match needs at least one pin');
  let best: ReturnType<typeof refine> | null = null;
  for (const s of starts(inp)) {
    const res = refine(s, inp);
    if (!best || res.cost < best.cost) best = res;
  }
  const pose = toPose(best!.p, inp.photoH);
  pose.yawDeg = ((((pose.yawDeg + 180) % 360) + 360) % 360) - 180;
  const pinRes = residuals(best!.p, inp, true); // the pins' plain misses, two numbers each
  const pinErrors = inp.pins.map((pin, i) => ({ pinId: pin.id, errorPx: Math.hypot(pinRes[2 * i], pinRes[2 * i + 1]) }));
  const rmsPx = Math.sqrt(pinErrors.reduce((s, e) => s + e.errorPx * e.errorPx, 0) / pinErrors.length);

  const warnings: MatchWarning[] = [];
  const pm = RENDER_DEFAULTS.photoMatch;
  const need = inp.focalPriorPx && inp.standHere ? pm.minPins : 4;
  if (inp.pins.length < need) warnings.push('too-few-pins');
  const zs = inp.pins.map(p => p.world.z);
  if (!inp.focalPriorPx && Math.max(...zs) - Math.min(...zs) < 0.3) warnings.push('flat-pins-unknown-lens');
  if (pinErrors.some(e => e.errorPx >= 1e3)) warnings.push('pin-behind-camera');
  else if (rmsPx > (pm.goodRmsPx * Math.max(inp.photoW, inp.photoH)) / 2000) warnings.push('high-error');
  let suspectPinId: Id | undefined;
  if (warnings.includes('high-error') && inp.pins.length >= 5) {
    let bestRms = rmsPx / 2;
    for (const pin of inp.pins) {
      const rest = { ...inp, pins: inp.pins.filter(q => q !== pin) };
      const res = refine(best!.p, rest);
      const rr = residuals(res.p, rest, true);
      const rms = Math.sqrt(rest.pins.reduce((s, _q, i) => s + rr[2 * i] ** 2 + rr[2 * i + 1] ** 2, 0) / rest.pins.length);
      if (rms < bestRms) { bestRms = rms; suspectPinId = pin.id; }
    }
  }
  return { pose, rmsPx, pinErrors, suspectPinId, warnings, iterations: best!.iterations };
}
