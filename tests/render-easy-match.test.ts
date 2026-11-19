// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { easyPhotoMatch, fovYFromFocalPx, focalPxFrom35mm, project, rng } from '../src/lib/render';
import type { CameraPose, Pin, Vec3 } from '../src/lib/render';

// A phone photo (portrait, 3000 x 4000) taken from the patio toward the house; the truth the solver has to find.
const W = 3000, H = 4000;
const truth: CameraPose = { eye: { x: 12, y: 3, z: 1.55 }, yawDeg: 80, pitchDeg: 4, rollDeg: 1, fovYDeg: fovYFromFocalPx(focalPxFrom35mm(26, W, H), H) };
const spots: Vec3[] = [
  { x: 8, y: 24, z: 0 }, { x: 17, y: 22, z: 3 }, { x: 10, y: 30, z: 4.5 }, { x: 15, y: 14, z: 0 }, { x: 19, y: 30, z: 4.5 }, { x: 11, y: 12, z: 0.9 },
];
/** Pins clicked by hand: each up to `noisePx` off. */
function pins(n: number, noisePx: number, seed = 3): Pin[] {
  const r = rng(seed);
  return spots.slice(0, n).map((world, i) => { const p = project(truth, W, H, world)!; return { id: `pin${i}`, world, image: { u: p.u + (r() * 2 - 1) * noisePx, v: p.v + (r() * 2 - 1) * noisePx } }; });
}
const yawOff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** How far the solved camera puts known plan points from where the true camera sees them, as a share of the photo width. */
function reprojection(pose: CameraPose): number {
  let worst = 0;
  for (const s of spots) { const a = project(truth, W, H, s)!, b = project(pose, W, H, s); worst = Math.max(worst, b ? Math.hypot(a.u - b.u, a.v - b.v) / W : 9); }
  return worst;
}
// the owner's hints: stood "about there" (1.5 m off), facing "that way" (about 15 degrees off)
const hints = { photoW: W, photoH: H, standHere: { x: 13, y: 4.2 }, lookToward: { x: 13 + 10 * Math.cos((65 * Math.PI) / 180), y: 4.2 + 10 * Math.sin((65 * Math.PI) / 180) } };

describe('easy photo match', () => {
  it('no pins: the camera is where the owner said, facing where they said', () => {
    const r = easyPhotoMatch({ ...hints, pins: [] });
    expect(r.quality).toBe('guess'); expect(r.pose.eye.x).toBe(13); expect(r.pose.yawDeg).toBeCloseTo(65, 6); expect(r.pose.eye.z).toBeCloseTo(1.6, 6);
  });
  it('two sloppy pins and rough hints give a usable camera', () => {
    const r = easyPhotoMatch({ ...hints, pins: pins(2, 60) });
    expect(r.quality).toBe('rough'); expect(r.message).toMatch(/third pin/);
    expect(yawOff(r.pose.yawDeg, truth.yawDeg)).toBeLessThan(6);
    expect(Math.hypot(r.pose.eye.x - truth.eye.x, r.pose.eye.y - truth.eye.y)).toBeLessThan(3);
    expect(reprojection(r.pose)).toBeLessThan(0.12);
    // far better than the hints alone
    expect(reprojection(r.pose)).toBeLessThan(0.5 * reprojection(easyPhotoMatch({ ...hints, pins: [] }).pose));
  });
  it('more pins tighten it; hand-placed pins 40 px off still count as lined up', () => {
    const two = easyPhotoMatch({ ...hints, pins: pins(2, 40) }), six = easyPhotoMatch({ ...hints, pins: pins(6, 40) });
    expect(six.quality).toBe('good');
    expect(reprojection(six.pose)).toBeLessThan(0.04);
    expect(reprojection(six.pose)).toBeLessThanOrEqual(reprojection(two.pose));
    expect(yawOff(six.pose.yawDeg, truth.yawDeg)).toBeLessThan(2);
  });
  it('one pin on the wrong spot is pointed out and does not wreck the match', () => {
    const p = pins(6, 20); p[3] = { ...p[3], image: { u: p[3].image.u + 900, v: p[3].image.v - 500 } };
    const r = easyPhotoMatch({ ...hints, pins: p });
    expect(r.suspectPinId).toBe('pin3'); expect(r.quality).toBe('rough'); expect(r.message).toMatch(/does not fit/);
    expect(reprojection(r.pose)).toBeLessThan(0.08);
  });
  it('refining from the last answer stays put', () => {
    const p = pins(4, 30), a = easyPhotoMatch({ ...hints, pins: p }), b = easyPhotoMatch({ ...hints, pins: p, previous: a.pose });
    expect(yawOff(a.pose.yawDeg, b.pose.yawDeg)).toBeLessThan(0.5);
  });
});
