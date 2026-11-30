// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// App-level defaults that are NOT plant data (plant numbers live in src/data/species.json).
import { ft } from './units';

export const DEFAULTS = {
  /** smallest canopy the edge handle can drag a tree down to (m) */
  minCanopyDragM: 0.3,
  globalGapM: ft(8),
  trellisGapM: ft(8),                // tree canopy edge to vine foliage edge
  vineEdgeClearanceM: ft(3),         // vine wire (trunks/posts) to the planting zone outline; foliage doesn't count
  structureClearanceM: ft(10),
  overhangM: ft(3),
  trunkSetbackM: ft(3),
  gridSpacingM: ft(5),
  minorGridM: ft(1),
  snapStepM: ft(1 / 6),              // placements snap to a 2 in grid
  ruleToleranceM: 0.0381,            // hard rules pass when short by up to 1.5 in (an "8.00 ft needs 8.00 ft" near miss is fine)
  probeCanopyM: ft(7),               // "room left": how many more trees of this canopy would fit
  structureHeightM: ft(15),
  pathWidthM: ft(3),
  trellisPostMaxGapM: ft(20),
  stairTreadM: ft(14 / 12),
  nudgeM: ft(0.5),
  nudgeBigM: ft(5),
  snapSearchMaxM: ft(20),
  trunkRadiusM: 0.15,            // [DEFAULT] SPEC §11.2
  canopyHeightRatio: 1.05,       // [DEFAULT] linked height: canopy is about as tall as it is wide (owner: "nearly 1:1, could be slightly higher")
  trellisFoliageBottomM: ft(1),  // foliage box starts ~1 ft above ground
  label3dFullM: ft(50),          // 3D labels: full size within this camera distance
  label3dHideM: ft(150),         // 3D labels: gone beyond this distance (shrink and fade in between)
  label3dMinScale: 0.4,          // 3D labels: size just inside label3dHideM, as a fraction of full size
  scrubPxPerStep: 2,
  structureGroundRingM: ft(1),   // default structure base: lowest ground this far outside the footprint
  terrainShadowRangeM: 120,      // how far the sun analysis looks for hills that block the sun
  horizonBins: 64,               // directions in the per-cell terrain horizon table
  trellisSegmentM: 0.5,
  stairRiseM: 0.165,             // stairs in 3D: one step is about this tall (6.5 in); the count follows the height change of the path
  trunkIntoCanopy: 0.6,          // 3D trunk reaches this fraction of the canopy's vertical semi-axis into the canopy          // vine foliage boxes are split this fine so the row follows the ground             // drag-to-adjust number boxes: screen pixels per step
  heatmapSampleZ: 0.05,
  snapAboveAreaM: 0.6096,        // 3D point drags inside a garden area ignore scan faces more than this (2 ft) above its surface (canopies, roofs)
  heatReachUpM: 0.3048,          // 3D heatmap is drawn on surfaces up to 1 ft above the garden area
  heatReachDownM: 1.2192,        // ...and up to 4 ft below it
  minSunAltitudeDeg: 2,
  sunDayStep: 7,
  sunMinuteStep: 15,
  bedSunHours: { full: 6, part: 3 }, // [DEFAULT] full ≥ 6 h, part 3–6 h, shade < 3 h
  mixedWaterExtraM: ft(10),          // [DEFAULT] mixed-water check distance = globalGap + this
  partnerDistanceM: 15.2,            // fallback when a species has no maxPartnerDistanceM
  frostMarginF: 3,                   // [DEFAULT] warn when site record low is within this of a frost-tender species' threshold
  micrositeRangeM: 6,                // [DEFAULT] how far a structure's warm south/west face reaches
  referenceYear: 2025,               // non-leap year used for all sun sampling dates
  fillMinWidthM: ft(3),              // gap fill: no bed narrower than this
  fillMaxSizeM: ft(6),               // gap fill: no bed longer than this in any direction (bigger gaps are split)
  fillClearanceM: ft(1),             // gap fill: walking room around trees, structures, paths, other areas
  fillSplitGapM: ft(1),              // gap fill: stepping gap between split beds
};

/** Default optimizer priority weights (SPEC §12.2). */
export const DEFAULT_WEIGHTS = { sun: 8, winter: 5, water: 4, pollination: 6, microsite: 4, room: 7 };
