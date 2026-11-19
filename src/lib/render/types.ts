// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Types for the gen-AI render pipeline. See docs/genai-render-plan.md for the design. Pure data: no three.js, no DOM.
//
// Vocabulary:
//   Shot      a saved camera (from above, standing in the garden, or matched to a photo) plus a date and time
//   Guide     an image rendered by the app from that camera (depth, object IDs ...) that pins the layout down
//   Manifest  the list of what is in the frame, in words and numbers (species, sizes, season, materials)
//   Trust     per pixel, how much of the base image (photo / scan / plain 3D) must survive: 1 keep, 0 regenerate
//   Packet    shot + guides + manifest: everything a render service gets, and nothing else
import type { GroundSource, Id, Vec2 } from '../../types';
import type { SemanticClass, StylePresetId } from './config';

export interface Vec3 { x: number; y: number; z: number }

// ---------- camera and shots ----------
/** Pinhole camera in the plan frame (x right, y up-screen, z up; meters). */
export interface CameraPose {
  eye: Vec3;
  /** Direction the camera looks, on the plan: degrees counter-clockwise from plan +X. */
  yawDeg: number;
  /** Tilt: positive looks up, negative down. */
  pitchDeg: number;
  /** Rotation of the picture about the viewing direction, clockwise as seen by the viewer (0 = level). */
  rollDeg: number;
  /** Vertical field of view. */
  fovYDeg: number;
}

export type ShotKind = 'aerial' | 'standing' | 'matched';
/** The same clock the Sun tab's scrubber uses: a local date and minutes after midnight. */
export interface ShotWhen { date: string; minutes: number }

export interface Shot {
  id: Id; label: string; kind: ShotKind;
  pose: CameraPose;
  widthPx: number; heightPx: number;
  when: ShotWhen;
  /** Only for kind 'matched'. */
  match?: PhotoMatch;
}

/** One correspondence: this spot in the photo is that point of the plan. */
export interface Pin {
  id: Id;
  /** Photo pixel, origin top-left, v down. */
  image: { u: number; v: number };
  /** Plan point with its height (ground, or the top of a building ...). */
  world: Vec3;
  note?: string;
}
export interface PhotoMatch {
  photoBlobKey: string;            // the photo stays in the browser, like the scan
  photoW: number; photoH: number;
  pins: Pin[];
  /** Focal length in photo pixels when the photo's EXIF gives one (see camera.focalPxFrom35mm). */
  focalPriorPx?: number;
  /** "I stood about here" on the plan. */
  standHere?: Vec2;
  /** When the photo was taken; a matched shot defaults to it so the photo's own shadows and season agree. */
  takenAt?: ShotWhen;
  rmsPx?: number;                  // last solve's error, for the UI
}

// ---------- guide passes ----------
/** A plain RGBA image, 8 bits per channel, rows top to bottom. Encoding to PNG is the caller's job. */
export interface Raster { width: number; height: number; data: Uint8ClampedArray }

export type PassName =
  | 'base'        // what the place looks like from this camera today: the matched photo, the scan, or the plain 3D view
  | 'beauty'      // the app's own 3D view with the plan's objects in it (a blocking render)
  | 'depth'       // distance from the camera, near = bright (inverse depth, like the depth estimators control models know)
  | 'normal'      // surface direction in camera space (optional)
  | 'instanceId'  // one flat color per object, no lighting, no smoothing (ids.ts)
  | 'semantic'    // one flat color per kind of thing (config.SEMANTIC_CLASSES)
  | 'trust'       // gray: white = keep the base pixel, black = regenerate (trust.ts)
  | 'shadow'      // gray: how much the plan's NEW objects darken the base at this time of day
  | 'annotation'; // the base with numbered outlines, for services that take no mask or control image
export type GuidePasses = Partial<Record<PassName, Raster>>;

/** Where the base image came from. Decides how much it is trusted (trust.ts). */
export type BaseSource = 'photo' | 'scan' | 'ortho' | 'primitive';

// ---------- manifest ----------
export interface ScreenBox { u0: number; v0: number; u1: number; v1: number }
export interface ScreenFootprint {
  box: ScreenBox;            // clipped to the frame
  center: { u: number; v: number };
  /** Share of the frame, 0-1. From the box until the ID pass gives the true pixel count (manifest.refineWithIdPass). */
  coverage: number;
  /** True once coverage comes from counted pixels (so things hidden behind others have dropped out). */
  counted: boolean;
}

/** How the planned size relates to what the species does on its own. */
export type SizeClass =
  | 'natural'      // within the species' unpruned mature range
  | 'maintained'   // a mature tree kept smaller by regular pruning: dense, compact, thick-trunked for its size
  | 'hardPruned'   // below the smallest size the species is normally kept at
  | 'oversized'    // above the natural range
  | 'unknown';

export interface SeasonState {
  month: number;
  leafOn: boolean;
  flowering: boolean;
  fruit: 'none' | 'unripe' | 'ripe';
  fruitLabel?: string;       // e.g. "breba"
}

export interface PlantInstance {
  id: Id; label: string; speciesId: string;
  kind: 'tree' | 'vine';
  canopyDiameterM: number; heightM: number; trunkHeightM: number;
  base: Vec3;
  sizeClass: SizeClass;
  /** Already on site (Plant.ignoreRules): with a photo or scan it is kept, not invented. */
  existing: boolean;
  season: SeasonState;
  distanceM: number;
  screen: ScreenFootprint;
  /** Index into the ID pass (ids.ts). */
  idIndex: number;
  /** One paragraph for the render model: species look at this size and season. */
  description: string;
}
export interface SurfaceInstance {
  id: Id; label: string; semantic: SemanticClass; material: string;
  screen: ScreenFootprint; idIndex: number;
}
export interface StructureInstance {
  id: Id; label: string; heightM: number;
  /** Also present in the imported scan (Structure.inScan). */
  inScan: boolean;
  screen: ScreenFootprint; idIndex: number;
}

export interface RenderManifest {
  version: 1;
  shot: { kind: ShotKind; widthPx: number; heightPx: number; fovYDeg: number; pitchDeg: number; eyeAboveGroundM: number };
  when: ShotWhen & { month: number };
  sun: {
    night: boolean; altitudeDeg: number;
    /** Where the sun is relative to the viewing direction: 0 = straight ahead (backlit), +90 = from the right,
     *  180 = behind the camera. */
    bearingFromViewDeg: number;
  };
  /** Climate only. Never the address, the location label or exact coordinates. */
  site: { usdaZone: string; sunsetZone?: string; latitudeBand: string; groundSource: GroundSource };
  baseSource: BaseSource;
  plants: PlantInstance[];
  surfaces: SurfaceInstance[];
  structures: StructureInstance[];
  /** Ground with nothing drawn on it. */
  unplannedGround: { inZone: string; outside: string };
}

export interface RenderPacket {
  shot: Shot;
  manifest: RenderManifest;
  passes: GuidePasses;
  style: StylePresetId;
  /** Same plan + shot + passes -> same hash. Marks stored renders as out of date. */
  hash: string;
}

// ---------- prompt ----------
export interface CompiledPrompt {
  /** Everything in one text, for services with a single prompt box. */
  text: string;
  /** The same content per object, for services that take a prompt per masked region. */
  regions: { idIndex: number; id: Id; text: string }[];
  negative: string;
  /** Plants left out of the per-plant list because they are tiny in this frame. */
  summarized: number;
}

// ---------- providers ----------
export type ControlKind = 'depth' | 'normal' | 'semantic' | 'edges';
export interface ProviderCapabilities {
  /** Takes a starting image and edits it. */
  baseImage: boolean;
  /** 'binary' = repaint/keep; 'soft' = partial strength per pixel; 'none' = decides by itself what to change. */
  mask: 'none' | 'binary' | 'soft';
  controls: ControlKind[];
  /** A prompt per masked region. */
  regionalPrompts: boolean;
  /** Extra pictures used as look references (species photos, the house, an earlier render). */
  referenceImages: number;
  seed: boolean;
  maxLongSidePx: number;
  maxPromptChars: number;
}

export type RenderStage =
  | 'plate'    // clean the site only (scan cleanup, remove what the plan replaces); no new plants. Cached per shot.
  | 'plants'   // put the plan's objects into the plate
  | 'refine';  // fix regions that failed the check, or upscale

export type ImageRole = 'base' | 'mask' | `control.${ControlKind}` | 'reference' | 'annotation';
/** A packet translated to what one service can take (provider.lower). */
export interface LoweredRequest {
  stage: RenderStage;
  images: { role: ImageRole; pass: PassName; raster: Raster }[];
  prompt: string;
  negative: string;
  regions: CompiledPrompt['regions'];
  seed?: number;
  /** What was lost in translation, e.g. "no mask: sending an annotated image instead". Shown with the result. */
  degraded: string[];
}

export interface ProviderResult { image: Raster; model: string; seed?: number; costUsd?: number; notes: string[] }

export interface RenderProvider {
  id: string; label: string;
  capabilities: ProviderCapabilities;
  /** True when calling it sends data off this computer. The UI must say so and show what is sent. */
  remote: boolean;
  render(req: LoweredRequest, signal?: AbortSignal): Promise<ProviderResult>;
}

// ---------- checks and result ----------
export interface QaFinding {
  check: 'kept-pixels' | 'plant-present' | 'plant-size' | 'extra-object' | 'structure-shape';
  severity: 'info' | 'warn' | 'fail';
  objectId?: Id;
  message: string;
  value?: number;
}
export interface RenderOutcome {
  image: Raster;
  packetHash: string;
  provider: string; model: string; seed?: number; costUsd?: number;
  degraded: string[];
  findings: QaFinding[];
  createdAt: string;
}
