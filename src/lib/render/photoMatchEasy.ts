// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Photo matching for everyone: "I stood here, facing there" and two or more pins, all placed by hand and allowed to be
// well off. The app's job is a best guess from every clue it has, not a survey: where the owner said they stood, which
// way they faced, a phone's usual lens (or the photo's EXIF), a hand-held height, a level horizon, and the pins. It
// always answers; `quality` says how far to trust the answer and `message` what would improve it. The owner can add
// pins later and solve again from the last answer.
import type { Vec2 } from '../../types';
import { groundAt, type Ground } from '../ground';
import { focalPxFrom35mm, fovYFromFocalPx, project } from './camera';
import { RENDER_DEFAULTS } from './config';
import { solvePhotoMatch, type MatchResult } from './photoMatch';
import type { CameraPose, Pin } from './types';

export interface EasyMatchInput {
  photoW: number; photoH: number;
  /** Where the photo was taken from, on the plan. */
  standHere: Vec2;
  /** Any plan point in the direction the camera faced. */
  lookToward: Vec2;
  pins: Pin[];
  /** EXIF "FocalLengthIn35mmFilm", when the photo has it. */
  focal35mm?: number;
  ground?: Ground | null;
  /** The last answer, when refining. */
  previous?: CameraPose;
}
export type MatchQuality = 'good' | 'rough' | 'guess';
export interface EasyMatchResult extends MatchResult {
  quality: MatchQuality;
  /** One plain sentence for the owner. */
  message: string;
  /** Typical pin miss, scaled to a 2000 px photo. */
  typicalMissPx: number;
}

export function easyPhotoMatch(inp: EasyMatchInput): EasyMatchResult {
  const e = RENDER_DEFAULTS.photoMatch.easy, long = Math.max(inp.photoW, inp.photoH), k = long / 2000;
  const lookDirDeg = (Math.atan2(inp.lookToward.y - inp.standHere.y, inp.lookToward.x - inp.standHere.x) * 180) / Math.PI;
  const focalPriorPx = focalPxFrom35mm(inp.focal35mm ?? e.phoneFocal35mm, inp.photoW, inp.photoH);
  if (!inp.pins.length) {
    const eye = { x: inp.standHere.x, y: inp.standHere.y, z: groundAt(inp.ground ?? null, inp.standHere) + RENDER_DEFAULTS.eyeHeightM };
    return { pose: { eye, yawDeg: lookDirDeg, pitchDeg: 0, rollDeg: 0, fovYDeg: fovYFromFocalPx(focalPriorPx, inp.photoH) }, rmsPx: 0, pinErrors: [], warnings: ['too-few-pins'], iterations: 0,
      quality: 'guess', typicalMissPx: 0, message: 'Placed from where you stood and which way you faced. Add two pins to line it up.' };
  }
  const solve = (pins: Pin[], initial?: CameraPose) => solvePhotoMatch({
    pins, photoW: inp.photoW, photoH: inp.photoH, ground: inp.ground, initial,
    standHere: inp.standHere, standHereSigmaM: e.standHereSigmaM, lookDirDeg, lookDirSigmaDeg: e.lookDirSigmaDeg,
    focalPriorPx, focalSigmaRel: inp.focal35mm ? RENDER_DEFAULTS.photoMatch.focalSigmaRel : e.focalSigmaRelNoExif,
    pinSigmaPx: e.pinSigmaPx * k,
  });
  let res = solve(inp.pins, inp.previous);
  const misses = res.pinErrors.map(p => p.errorPx / k).sort((a, b) => a - b), typicalMissPx = misses[Math.floor((misses.length - 1) / 2)];
  const n = inp.pins.length, worst = res.pinErrors.reduce((a, b) => (b.errorPx > a.errorPx ? b : a));
  const offPin = res.suspectPinId ?? (n >= 3 && worst.errorPx / k > e.roughPx && worst.errorPx / k > 3 * Math.max(typicalMissPx, e.goodPx / 2) ? worst.pinId : undefined);
  if (offPin && n >= 4) {
    // solve again without the pin that does not fit, so it cannot pull the camera; its miss is still reported
    const again = solve(inp.pins.filter(p => p.id !== offPin), res.pose);
    const bad = inp.pins.find(p => p.id === offPin)!, at = project(again.pose, inp.photoW, inp.photoH, bad.world);
    res = { ...again, pinErrors: [...again.pinErrors, { pinId: offPin, errorPx: at ? Math.hypot(at.u - bad.image.u, at.v - bad.image.v) : Infinity }] };
  }
  let quality: MatchQuality, message: string;
  if (n < e.minPins) { quality = 'guess'; message = 'One pin only: add a second one, far from the first, to fix the direction and distance.'; }
  else if (typicalMissPx > e.roughPx) { quality = 'guess'; message = 'The pins disagree with each other. Check that each one marks the same spot in the photo and on the plan.'; }
  else if (offPin) { quality = 'rough'; message = 'One pin does not fit the others (highlighted). Move it or remove it.'; }
  else if (n === 2) { quality = 'rough'; message = 'Lined up from two pins. A third pin, ideally on something raised like a roof corner, will confirm it.'; }
  else if (typicalMissPx > e.goodPx) { quality = 'rough'; message = 'Roughly lined up. Nudge the pins or add one more for a closer match.'; }
  else { quality = 'good'; message = 'Lined up.'; }
  return { ...res, suspectPinId: offPin, quality, message, typicalMissPx };
}
