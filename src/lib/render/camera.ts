// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Camera math for render shots, in the plan frame (x right, y up-screen, z up; meters). No three.js: toThree()
// hands the numbers to the 3D view. A shot's camera is the single source for the guide passes, the manifest's
// screen boxes and the photo match, so all three agree by construction.
import type { Vec2 } from '../../types';
import { groundAt, type Ground } from '../ground';
import { planToWorld, type SceneBounds } from '../scene3d';
import { RENDER_DEFAULTS } from './config';
import type { CameraPose, Vec3 } from './types';

const RAD = Math.PI / 180;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Camera axes in the plan frame: f = viewing direction, r = picture right, u = picture up. */
export interface CameraBasis { f: Vec3; r: Vec3; u: Vec3 }
export function cameraBasis(pose: Pick<CameraPose, 'yawDeg' | 'pitchDeg' | 'rollDeg'>): CameraBasis {
  const y = pose.yawDeg * RAD, p = pose.pitchDeg * RAD, ro = pose.rollDeg * RAD;
  const f = { x: Math.cos(p) * Math.cos(y), y: Math.cos(p) * Math.sin(y), z: Math.sin(p) };
  const r0 = { x: Math.sin(y), y: -Math.cos(y), z: 0 };          // level right-hand direction
  const u0 = cross(r0, f);
  const c = Math.cos(ro), s = Math.sin(ro);                      // roll clockwise: the top tips to the right
  return {
    f,
    r: { x: r0.x * c - u0.x * s, y: r0.y * c - u0.y * s, z: r0.z * c - u0.z * s },
    u: { x: u0.x * c + r0.x * s, y: u0.y * c + r0.y * s, z: u0.z * c + r0.z * s },
  };
}

/** Focal length in pixels for a vertical field of view and a picture height. */
export const focalPx = (fovYDeg: number, heightPx: number) => heightPx / 2 / Math.tan((fovYDeg * RAD) / 2);
export const fovYFromFocalPx = (fPx: number, heightPx: number) => (2 * Math.atan(heightPx / 2 / fPx)) / RAD;
/** Horizontal field of view of a picture `aspect` (= width / height) wide. */
export const fovXDeg = (fovYDeg: number, aspect: number) => (2 * Math.atan(aspect * Math.tan((fovYDeg * RAD) / 2))) / RAD;
/** Focal length in pixels from a photo's "35 mm equivalent" focal length (EXIF FocalLengthIn35mmFilm). That number is
 *  defined on the diagonal of a 36 x 24 mm frame (43.27 mm). */
export const focalPxFrom35mm = (f35mm: number, widthPx: number, heightPx: number) => (f35mm * Math.hypot(widthPx, heightPx)) / 43.2666;

export interface Projected { u: number; v: number; depth: number }
/** Plan point -> picture pixel (origin top-left, v down) and distance along the viewing direction. null = behind the camera. */
export function project(pose: CameraPose, widthPx: number, heightPx: number, p: Vec3, basis: CameraBasis = cameraBasis(pose)): Projected | null {
  const d = { x: p.x - pose.eye.x, y: p.y - pose.eye.y, z: p.z - pose.eye.z };
  const depth = dot(d, basis.f);
  if (depth < RENDER_DEFAULTS.nearM) return null;
  const f = focalPx(pose.fovYDeg, heightPx);
  return { u: widthPx / 2 + (f * dot(d, basis.r)) / depth, v: heightPx / 2 - (f * dot(d, basis.u)) / depth, depth };
}

/** A level camera at `eye` aimed at `target`. */
export function lookAt(eye: Vec3, target: Vec3, fovYDeg: number): CameraPose {
  const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
  return { eye, yawDeg: Math.atan2(dy, dx) / RAD, pitchDeg: Math.atan2(dz, Math.hypot(dx, dy)) / RAD, rollDeg: 0, fovYDeg };
}

/** "Stand here, look there": eye height above the ground at `at`, aimed a little above the ground at `toward`. */
export function standingPose(at: Vec2, toward: Vec2, ground: Ground | null, opts: { eyeHeightM?: number; fovYDeg?: number } = {}): CameraPose {
  const eye = { x: at.x, y: at.y, z: groundAt(ground, at) + (opts.eyeHeightM ?? RENDER_DEFAULTS.eyeHeightM) };
  const target = { x: toward.x, y: toward.y, z: groundAt(ground, toward) + RENDER_DEFAULTS.standingLookAtHeightM };
  return lookAt(eye, target, opts.fovYDeg ?? RENDER_DEFAULTS.standingFovYDeg);
}

/** A drone-like view of the whole plan. `headingDeg` = the direction the camera looks on the plan (yaw convention). */
export function aerialPose(b: SceneBounds, aspect: number, opts: { headingDeg?: number; elevationDeg?: number; fovYDeg?: number; centerZ?: number } = {}): CameraPose {
  const fovY = opts.fovYDeg ?? RENDER_DEFAULTS.aerialFovYDeg;
  const elev = (opts.elevationDeg ?? RENDER_DEFAULTS.aerialElevationDeg) * RAD, yaw = (opts.headingDeg ?? 90) * RAD;
  const half = (Math.min(fovY, fovXDeg(fovY, aspect)) * RAD) / 2;
  const dist = (b.radius * RENDER_DEFAULTS.aerialMargin) / Math.sin(half);
  const target = { x: b.cx, y: b.cy, z: opts.centerZ ?? 0 };
  const eye = { x: target.x - Math.cos(elev) * Math.cos(yaw) * dist, y: target.y - Math.cos(elev) * Math.sin(yaw) * dist, z: target.z + Math.sin(elev) * dist };
  return lookAt(eye, target, fovY);
}

/** The same camera for three.js (world frame: Y up, plan +y -> -Z, like scene3d.planToWorld). */
export function toThree(pose: CameraPose): { position: [number, number, number]; target: [number, number, number]; up: [number, number, number]; fovYDeg: number } {
  const { f, u } = cameraBasis(pose), e = pose.eye;
  return { position: planToWorld(e.x, e.y, e.z), target: planToWorld(e.x + f.x, e.y + f.y, e.z + f.z), up: planToWorld(u.x, u.y, u.z), fovYDeg: pose.fovYDeg };
}

/**
 * Where the sun is relative to the viewing direction, in degrees: 0 = straight ahead (the subject is backlit),
 * +90 = from the right, -90 = from the left, 180 = behind the camera. `sun` points from the ground toward the sun
 * (lib/sun/solar.ts SunDir).
 */
export function sunBearingFromView(pose: CameraPose, sun: { x: number; y: number }): number {
  const b = pose.yawDeg - Math.atan2(sun.y, sun.x) / RAD;
  return ((((b + 180) % 360) + 360) % 360) - 180 || 0;
}
