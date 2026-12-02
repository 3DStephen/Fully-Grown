// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Data model — see SPEC.md §5 and §6. All lengths in meters, angles in degrees. Schema version 5.
export type Id = string;
export type Vec2 = { x: number; y: number };
export type HexColor = string;

export interface Anchor {
  p: Vec2;
  in?: Vec2; // absolute coords; undefined = corner
  out?: Vec2;
  smooth: boolean;
  /** Elevation of this point (m). Terrain faces: the point's height (default 0). Paths: an override of the ground
   *  height at this point (photogrammetry noise); the path follows the ground and blends between overrides. */
  z?: number;
}
export interface PenPath { anchors: Anchor[]; closed: boolean }

export interface Style {
  strokeColor?: HexColor; strokeOpacity?: number;
  fillColor?: HexColor; fillOpacity?: number;
}

export interface BaseObject {
  id: Id; label: string; locked: boolean;
  includeInOptimizer: boolean;
  style: Style; hidden: boolean;
  /** Display only, 2D and 3D: 0–1 multiplier on the whole object (default 1). */
  opacity?: number;
  /** Not drawn in the 3D view (still drawn in 2D, still part of rules and analysis). */
  hidden3d?: boolean;
  /** Casts shadow in 3D and in the sun analysis (default true). Structures, trees and vines. */
  castShadow?: boolean;
}

/** Optimizer preferences stored per planting zone. */
export interface ZoneOptimizerPrefs {
  weights: { sun: number; winter: number; water: number; pollination: number; microsite: number; room: number };
  counts?: Record<string, number>; // unused since v3 (the optimizer works on the trees already in the zone); kept so old files load
  shrinkToFit: boolean;
  fillGaps?: boolean;          // fill leftover space with curved planting beds
  fillMinWidthM?: number;      // default 3 ft
  fillMaxSizeM?: number;       // default 6 ft: no bed longer than this in any direction
  fillClearanceM?: number;     // default 1 ft
}
/** Planting zone (replaces the single property boundary). Trunks must be inside a zone; setback and overhang
 *  are measured from the outline of all zones merged together. */
export interface PlantingZone extends BaseObject {
  kind: 'zone'; path: PenPath; optimizer: ZoneOptimizerPrefs;
  /** true = the zone's surface follows the ground (scan or terrain) in 3D and in the sun analysis. Default (off): straight
   *  lines between its points, whose heights are Anchor.z or the ground under the point (§13.5). */
  conformToModel?: boolean;
  /** true = no spacing rules for plants and vine rows inside this zone (dense plantings): gaps, setbacks, overhang, clearances. */
  ignoreSpacing?: boolean;
}
export interface Structure extends BaseObject {
  kind: 'structure'; path: PenPath;
  heightM: number;
  inScan: boolean;
  clearanceOverrideM?: number;
  /** Elevation of the footprint's bottom (m). Unset = the lowest ground just around the footprint. */
  baseElevationM?: number;
}
export type AreaType = 'hardscape' | 'lawn' | 'bed' | 'flowerBed' | 'vegGarden' | 'groundcover';
/** Area types that are planted and get a sun requirement. */
export const PLANTED_AREAS: AreaType[] = ['bed', 'flowerBed', 'vegGarden', 'groundcover'];
export type SunReq = 'full' | 'part' | 'shade';
export interface Area extends BaseObject {
  kind: 'area'; areaType: AreaType; path: PenPath;
  sunRequirement?: SunReq;
  conformToModel?: boolean;      // like a garden area: default straight lines between the points; true drapes over the ground
  /** set on beds created by "Fill gaps": the zone that made them. Refilling replaces them. */
  generatedBy?: Id;
}
export type PathStyle = 'dirt' | 'gravel' | 'flagstone' | 'stairs';
export interface WalkPath extends BaseObject {
  kind: 'path'; path: PenPath;
  widthM: number;
  pathStyle: PathStyle; // spec names this `style`; renamed because BaseObject.style is the Style override (see DECISIONS.md)
}
export interface Trellis extends BaseObject {
  kind: 'trellis'; path: PenPath;
  species: 'grape';
  vineSpacingM: number;
  heightM: number;
  foliageHalfWidthM: number;
  gapOverrideM?: number;       // canopy edge to foliage edge; else settings.trellisGapM
  allowRotation: boolean;      // optimizer may rotate it (straight: 45° steps; curved: any angle)
  elevationOffsetM?: number;   // the row follows the ground; this raises/lowers all of it (default 0)
  vineOverrides: Record<number, { label?: string; color?: HexColor }>;
}
export interface Plant extends BaseObject {
  kind: 'plant'; speciesId: string;
  pos: Vec2;
  elevationOverrideM?: number;
  targetCanopyDiameterM: number;
  heightLinked: boolean;
  heightOverrideM?: number;
  gapOverrideM?: number;
  prunedToFit?: { originalDiameterM: number };
  /** Existing foliage: may sit anywhere, never flagged or moved, drawn black. Other plants still keep their distance. */
  ignoreRules?: boolean;
}
/** One face of the hand-built terrain model (SPEC §13.3): a polygon whose points carry heights (Anchor.z).
 *  Points at the same plan position in different faces are kept at the same height (welded). */
export interface TerrainFace extends BaseObject { kind: 'terrain'; path: PenPath }

export type GroundSource = 'flat' | 'scan' | 'terrain';

export interface OverrideZone extends BaseObject {
  kind: 'overrideZone'; path: PenPath;
  mode: 'flatten' | 'excludeFromShadows'; flattenElevationM?: number;
}

export type SunPreset = 'growingSeason' | 'annual' | 'winterSolstice' | 'summerSolstice' | 'custom';

export interface ClimateData {
  lat: number; lon: number; elevationM?: number; source: string; fetchedAt: string;
  chillHours: { below45F: number; between32and45F: number; utahModelUnits: number; below45F_range: [number, number] };
  avgWinterLowF: number;
  recordLowF: number;
  frostDaysPerYear: number;
  usdaZone: string;
  sunsetZone?: string;
}

export interface Settings {
  location: { label: string; lat: number; lon: number };
  climate: ClimateData;
  northAngleDeg: number;
  globalGapM: number;
  trellisGapM: number;
  vineEdgeClearanceM?: number;                 // vine foliage edge to planting zone edge, default 3 ft
  structureClearanceM: number;
  overhangM: number;
  trunkSetbackM: number;
  gridSpacingM: number;
  /** What everything stands on, in 2D, 3D and the sun analysis (SPEC §13.4). */
  groundSource: GroundSource;
  snapToGrid: boolean; snapToPoints: boolean;
  snapStepM?: number;                          // placement snap increment, default 2 in
  sun: { preset: SunPreset; customRange?: [string, string]; gridResolutionM: number };
}

export interface BackgroundImage {
  blobKey: string;
  // world = offset + scale * R(rotationDeg) * (u, -v), with (u, v) image pixels (v down)
  transform: { scale: number; rotationDeg: number; offset: Vec2 };
  opacity: number; visible: boolean;
  locked?: boolean;
}

/** Imported site scan (FBX / GLB), SPEC §13.2. The file itself is kept in the browser (IndexedDB), not in the .plants zip. */
export interface SiteModel {
  fileName: string; sizeBytes: number;
  unitsScale: number;        // meters per model unit (1 = meters, 0.01 = centimeters, 0.3048 = feet …)
  scale: number;             // extra multiplier on top of unitsScale, default 1
  rotationDeg: number;       // plan rotation, counter-clockwise
  offset: Vec2;              // plan position of the model origin
  elevationM: number;        // plan z of the model origin (model up = plan z)
  visible: boolean;
  opacity: number;
  castShadows: boolean;      // in the 3D view
  show2d: boolean;           // draw a top-down render of the scan under the 2D plan
}

export interface Project {
  schemaVersion: 5;
  settings: Settings;
  datum?: Vec2;
  zones: PlantingZone[];
  structures: Structure[]; areas: Area[]; paths: WalkPath[];
  trellises: Trellis[]; plants: Plant[]; overrideZones: OverrideZone[];
  terrain: TerrainFace[];
  background?: BackgroundImage;
  model?: SiteModel;
  /** Warnings the owner muted; muting applies to every tree of that species. */
  mutedWarnings?: { speciesId: string; warningId: string }[];
  /** Plants the owner defined in the app (ids start with "custom_"). Saved with the project. */
  customSpecies?: Species[];
  speciesOverrides?: Record<string, Partial<Species>>;
}

export type AnyObject = PlantingZone | Structure | Area | WalkPath | Trellis | Plant | TerrainFace;
export type ShapeObject = PlantingZone | Structure | Area | WalkPath | Trellis | TerrainFace;

export interface Species {
  id: string; commonName: string; variety: string;
  displayName?: string;                 // common name shown in the UI, e.g. "Reed Avocado"
  color: HexColor; icon: string;
  matureHeightM?: [number, number];
  matureSpreadM?: [number, number];
  minMaintainableSpreadM?: number;
  defaultTargetSpreadM?: number;
  trunkHeightM: number;
  chillHoursRequired?: number | [number, number] | null;
  chillNote?: string;
  minTempToleranceC: number;
  frostTender: boolean;
  warmthPreference: 'warm' | 'neutral' | 'cool';
  sunRequirement: SunReq;
  minSunHoursPerDay: number;
  idealSunHoursPerDay: number;
  waterNeed: 'low' | 'medium' | 'high';
  deciduous: boolean;
  leafOffMonths: number[];
  shadeDensityLeafOn: number;
  shadeDensityLeafOff: number;
  pollination: {
    selfFertile: boolean | 'partial';
    avocadoFloweringType?: 'A' | 'B';
    partnerBenefit: 'required' | 'recommended' | 'none';
    partnerRule?: string;
    maxPartnerDistanceM?: number;
  };
  harvestWindows: { startMonth: number; endMonth: number; peakMonths: number[]; label?: string }[];
  estimates?: string[];
  sources?: { fields: string[]; title: string; url: string }[];
  trellisOnly?: boolean;
  vineSpacingM?: { default: number; recommendedRange: [number, number] };
  trellisHeightM?: number;
  foliageHalfWidthM?: number;
  habit?: string;
}
export type SpeciesMap = Record<string, Species>;
