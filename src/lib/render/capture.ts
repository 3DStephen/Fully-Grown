// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Taking a picture off the 3D view's own canvas. The canvas has whatever shape the window gives it; a shot has its own
// shape (landscape, portrait ...). The picture is the largest centered piece of the canvas with the shot's shape, and
// the camera's field of view is widened when needed so that piece shows exactly what the shot's camera would.
import type { Shot } from './types';

const RAD = Math.PI / 180;
export interface CapturePlan {
  /** Vertical field of view to give the on-screen camera while capturing. */
  cameraFovYDeg: number;
  /** The piece of the canvas to keep, in canvas pixels. */
  crop: { x: number; y: number; w: number; h: number };
  /** Size of the saved picture: the shot's size, but never larger than the piece it is cut from. */
  outW: number; outH: number;
}
export function capturePlan(canvasW: number, canvasH: number, shot: Pick<Shot, 'widthPx' | 'heightPx' | 'pose'>): CapturePlan {
  const want = shot.widthPx / shot.heightPx, have = canvasW / canvasH;
  let w = canvasW, h = canvasH, fov = shot.pose.fovYDeg;
  if (have > want) w = Math.round(canvasH * want);            // canvas too wide: cut the sides, vertical view unchanged
  else {                                                       // canvas too tall: cut top and bottom, so widen the view to compensate
    h = Math.round(canvasW / want);
    fov = (2 * Math.atan(Math.tan((shot.pose.fovYDeg * RAD) / 2) * (canvasH / h))) / RAD;
  }
  const k = Math.min(1, shot.widthPx / w);
  return { cameraFovYDeg: fov, crop: { x: Math.round((canvasW - w) / 2), y: Math.round((canvasH - h) / 2), w, h }, outW: Math.round(w * k), outH: Math.round(h * k) };
}
