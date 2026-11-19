// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { aerialPose, cameraBasis, focalPx, focalPxFrom35mm, fovYFromFocalPx, lookAt, project, standingPose, sunBearingFromView, toThree } from '../src/lib/render/camera';
import { solvePhotoMatch } from '../src/lib/render/photoMatch';
import { decodeId, idColor, idLevelsFor } from '../src/lib/render/ids';
import type { CameraPose, Pin, Vec3 } from '../src/lib/render/types';

const W = 2000, H = 1500;

describe('render camera', () => {
  it('looking along +X: plan -y is picture right, +z is picture up', () => {
    const pose: CameraPose = { eye: { x: 0, y: 0, z: 1.6 }, yawDeg: 0, pitchDeg: 0, rollDeg: 0, fovYDeg: 60 };
    const b = cameraBasis(pose);
    expect(b.r.y).toBeCloseTo(-1); expect(b.u.z).toBeCloseTo(1);
    const c = project(pose, W, H, { x: 10, y: 0, z: 1.6 })!;
    expect(c.u).toBeCloseTo(W / 2); expect(c.v).toBeCloseTo(H / 2); expect(c.depth).toBeCloseTo(10);
    expect(project(pose, W, H, { x: 10, y: -2, z: 1.6 })!.u).toBeGreaterThan(W / 2);   // to the right
    expect(project(pose, W, H, { x: 10, y: 0, z: 3 })!.v).toBeLessThan(H / 2);         // higher = up the picture
    expect(project(pose, W, H, { x: -1, y: 0, z: 1.6 })).toBeNull();                   // behind
  });

  it('a point at the edge of the vertical field of view lands on the top row', () => {
    const pose: CameraPose = { eye: { x: 0, y: 0, z: 0 }, yawDeg: 90, pitchDeg: 0, rollDeg: 0, fovYDeg: 50 };
    const top = project(pose, W, H, { x: 0, y: 10, z: 10 * Math.tan((25 * Math.PI) / 180) })!;
    expect(top.v).toBeCloseTo(0, 6);
    expect(fovYFromFocalPx(focalPx(50, H), H)).toBeCloseTo(50);
  });

  it('35 mm-equivalent focal length: 24 mm on a 4:3 photo is about a 53 degree vertical view', () => {
    expect(fovYFromFocalPx(focalPxFrom35mm(24, 4000, 3000), 3000)).toBeGreaterThan(52);
    expect(fovYFromFocalPx(focalPxFrom35mm(24, 4000, 3000), 3000)).toBeLessThan(57);
  });

  it('standing and aerial shots look at their target; the aerial one fits the whole plan', () => {
    const s = standingPose({ x: 0, y: 0 }, { x: 0, y: 10 }, null);
    expect(s.eye.z).toBeCloseTo(1.6); expect(s.yawDeg).toBeCloseTo(90); expect(s.pitchDeg).toBeLessThan(0);
    const b = { cx: 5, cy: 5, radius: 20, minX: -10, minY: -10, maxX: 20, maxY: 20 };
    const a = aerialPose(b, 16 / 9);
    const c = project(a, 1600, 900, { x: 5, y: 5, z: 0 })!;
    expect(c.u).toBeCloseTo(800); expect(c.v).toBeCloseTo(450);
    for (const [dx, dy] of [[20, 0], [-20, 0], [0, 20], [0, -20]]) {
      const q = project(a, 1600, 900, { x: 5 + dx, y: 5 + dy, z: 0 })!;
      expect(q.u).toBeGreaterThan(0); expect(q.u).toBeLessThan(1600); expect(q.v).toBeGreaterThan(0); expect(q.v).toBeLessThan(900);
    }
  });

  it('hands three.js the same camera (Y up, plan +y -> -Z)', () => {
    const t = toThree(lookAt({ x: 1, y: 2, z: 3 }, { x: 1, y: 12, z: 3 }, 45));
    expect(t.position).toEqual([1, 3, -2]);
    expect(t.target[2]).toBeCloseTo(-3); expect(t.up[1]).toBeCloseTo(1);
  });

  it('sun bearing: ahead, right, behind', () => {
    const pose = lookAt({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 45);
    expect(sunBearingFromView(pose, { x: 1, y: 0 })).toBeCloseTo(0);
    expect(sunBearingFromView(pose, { x: 0, y: -1 })).toBeCloseTo(90);
    expect(Math.abs(sunBearingFromView(pose, { x: -1, y: 0 }))).toBeCloseTo(180);
  });
});

describe('photo match', () => {
  // a house corner seen from the yard: ground points, roof points, a fence post
  const world: Vec3[] = [
    { x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: 10, y: 0, z: 4.5 }, { x: 0, y: 0, z: 4.5 },
    { x: 4, y: -6, z: 0 }, { x: -2, y: -3, z: 0 }, { x: 12, y: -5, z: 1.8 },
  ];
  const truth: CameraPose = { eye: { x: 3, y: -14, z: 1.55 }, yawDeg: 80, pitchDeg: 4, rollDeg: 1.2, fovYDeg: 55 };
  const pins = (noisePx = 0, n = world.length): Pin[] => world.slice(0, n).map((w, i) => {
    const p = project(truth, W, H, w)!;
    const j = (k: number) => noisePx * Math.sin(i * 12.9898 + k * 78.233);   // repeatable "noise"
    return { id: `pin${i}`, image: { u: p.u + j(1), v: p.v + j(2) }, world: w };
  });

  it('recovers the camera from 7 exact pins with no hints at all', () => {
    const r = solvePhotoMatch({ pins: pins(), photoW: W, photoH: H });
    expect(r.rmsPx).toBeLessThan(0.05);
    expect(r.pose.eye.x).toBeCloseTo(3, 1); expect(r.pose.eye.y).toBeCloseTo(-14, 1); expect(r.pose.eye.z).toBeCloseTo(1.55, 1);
    expect(r.pose.yawDeg).toBeCloseTo(80, 0); expect(r.pose.fovYDeg).toBeCloseTo(55, 0);
    expect(r.warnings).toEqual([]);
  });

  it('4 pins are enough with the lens from EXIF and a rough "I stood here"', () => {
    const r = solvePhotoMatch({ pins: pins(0, 4), photoW: W, photoH: H, focalPriorPx: focalPx(55, H), standHere: { x: 4, y: -13 } });
    expect(r.rmsPx).toBeLessThan(1);
    expect(Math.hypot(r.pose.eye.x - 3, r.pose.eye.y + 14)).toBeLessThan(0.5);
    expect(r.warnings).toEqual([]);
  });

  it('pins clicked a few pixels off still give a close camera and a small reported error', () => {
    const r = solvePhotoMatch({ pins: pins(3), photoW: W, photoH: H, standHere: { x: 2, y: -15 } });
    expect(r.rmsPx).toBeLessThan(6);
    expect(Math.hypot(r.pose.eye.x - 3, r.pose.eye.y + 14)).toBeLessThan(1);
    expect(Math.abs(r.pose.yawDeg - 80)).toBeLessThan(2);
  });

  it('a pin on the wrong spot is found by leaving each pin out in turn; too few or flat pins are flagged', () => {
    const bad = pins(); bad[4] = { ...bad[4], image: { u: bad[4].image.u + 250, v: bad[4].image.v - 120 } };
    const r = solvePhotoMatch({ pins: bad, photoW: W, photoH: H, standHere: { x: 3, y: -14 } });
    expect(r.warnings).toContain('high-error');
    expect(r.suspectPinId).toBe('pin4');
    const flat = solvePhotoMatch({ pins: pins().filter(p => p.world.z === 0).slice(0, 3), photoW: W, photoH: H });
    expect(flat.warnings).toEqual(expect.arrayContaining(['too-few-pins', 'flat-pins-unknown-lens']));
  });
});

describe('ID mask colors', () => {
  it('round-trip, never black, and grow past 215 objects', () => {
    for (let i = 0; i < 215; i++) { const c = idColor(i); expect(c.some(v => v > 0)).toBe(true); expect(decodeId(...c)).toBe(i); }
    expect(decodeId(0, 0, 0)).toBe(-1);
    expect(decodeId(49, 2, 0)).toBe(0);            // slightly off colors still decode
    expect(idLevelsFor(10)).toBe(6); expect(idLevelsFor(300)).toBe(7);
    expect(decodeId(...idColor(299, 7), 7)).toBe(299);
    expect(() => idColor(215)).toThrow();
  });
});
