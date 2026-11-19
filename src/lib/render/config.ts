// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Defaults for the gen-AI render pipeline (docs/genai-render-plan.md). App defaults only: how plants LOOK lives in
// src/data/species-visual.json, plant numbers in species.json. Nothing in src/lib/render is used by the app yet.
import type { AreaType, PathStyle } from '../../types';

export const RENDER_DEFAULTS = {
  eyeHeightM: 1.6,                 // standing shots: camera this far above the ground
  standingLookAtHeightM: 1.2,      // standing shots aim at this height above the ground at the target
  standingFovYDeg: 55,             // about a phone's main camera held sideways (24-26 mm equivalent)
  aerialFovYDeg: 40,
  aerialElevationDeg: 40,          // drone-like view: this far above the horizon, looking down
  aerialMargin: 1.15,              // room around the plan in an aerial shot
  nearM: 0.1,                      // points closer than this to the camera count as behind it
  outputLongSidePx: 2048,
  minCoverageForOwnLine: 0.002,    // plants covering less of the frame than this are summarized, not described one by one
  maxPlantLines: 40,
  trunkCaliperPerSpread: 1 / 18,   // [DEFAULT] trunk thickness = canopy width / 18 when species-visual.json has none
  fruitLeadMonths: 2,              // unripe fruit shows this many months before a harvest window opens
  idLevels: 6,                     // ID-mask colors use this many steps per channel (6 -> 215 objects; raised automatically)
  keepThreshold: 0.999,            // trust at or above this = the base pixel is copied back untouched
  photoMatch: {
    minPins: 3,                    // with a known lens and a "stood here" point; otherwise 4+ (see photoMatch.ts)
    goodRmsPx: 6,                  // at a 2000 px long side; scaled with the photo size
    standHereSigmaM: 3,            // how much the "I stood here" point is trusted
    eyeHeightSigmaM: 0.5,
    rollSigmaDeg: 3,               // phones are held close to level
    focalSigmaRel: 0.08,           // EXIF focal length is trusted to about 8 %
    fallbackFovYDeg: [45, 55, 68], // starting guesses when the lens is unknown
    // the easy flow (photoMatchEasy.ts): "I stood here, facing there" plus two or more pins, clicked by hand
    easy: {
      minPins: 2,
      lookDirSigmaDeg: 25,         // the direction arrow is a rough gesture
      standHereSigmaM: 2,
      phoneFocal35mm: 26,          // [DEFAULT] a phone's main camera, as a 35 mm-equivalent focal length, when the photo has no EXIF
      focalSigmaRelNoExif: 0.25,   // without EXIF the lens is only loosely assumed
      pinSigmaPx: 40,              // at a 2000 px long side: a hand-placed pin is this far off without it being a mistake
      goodPx: 40, roughPx: 120,    // result called good / rough / a guess by the typical pin miss (same scale)
    },
  },
  splat: {
    libraryUrl: '/splats/library.json',
    maxStretch: 1.3,               // pictures: a plant model may be squashed or stretched this much to hit the plan's height; canopy width always wins.
                                   // The 3D view never stretches (models keep their proportions; the height may differ from the plan's)
    measure: { groundQuantile: 0.005, footSlice: 0.08, crownFrom: 0.25, canopyQuantile: 0.97, crownStartsAt: 0.35, slices: 40 },
    clean: { minOpacity: 0.04, reachQuantile: 0.98, maxScaleOfReach: 0.5, strayBeyondReach: 1.6 },
  },
  picture: {
    lightOffsetMin: 60,            // morning = this long after sunrise, evening = this long before sunset
    orbitShots: 8,
    orbitElevationDeg: 35,
    longSidePx: 1536,
    repair: { marginFrac: 0.35, minSidePx: 256, multipleOf: 64, featherPx: 12 },
  },
};

/** What each drawn surface is made of, in words a render model understands. */
export const AREA_MATERIAL: Record<AreaType, string> = {
  hardscape: 'paved patio (plain concrete or pavers)',
  lawn: 'mown lawn',
  bed: 'planting bed: bare soil under wood-chip mulch, no plants unless listed',
  flowerBed: 'flower bed: low mixed perennials over mulch',
  vegGarden: 'vegetable garden: rows of low vegetables in dark soil',
  groundcover: 'low evergreen groundcover',
};
export const PATH_MATERIAL: Record<PathStyle, string> = {
  dirt: 'compacted dirt path',
  gravel: 'gravel path',
  flagstone: 'flagstone path with narrow gaps',
  stairs: 'simple garden steps',
};
/** Ground nobody drew anything on. Never invent lawn or planting there. */
export const UNPLANNED_GROUND = {
  inZone: 'bare soil under a thin layer of wood-chip mulch',
  outside: 'unchanged from the photo or scan; with neither, plain bare ground',
};

/** Classes of the semantic guide pass. Colors follow the ADE20K palette that segmentation ControlNets were trained
 *  on. [VERIFY] against the palette of whichever control model is chosen before relying on them. */
export const SEMANTIC_CLASSES = {
  sky: { rgb: [6, 230, 230], word: 'sky' },
  building: { rgb: [180, 120, 120], word: 'building' },
  tree: { rgb: [4, 200, 3], word: 'tree' },
  plant: { rgb: [204, 255, 4], word: 'shrub or vine' },
  grass: { rgb: [4, 250, 7], word: 'lawn' },
  earth: { rgb: [120, 120, 70], word: 'soil or mulch' },
  path: { rgb: [255, 31, 0], word: 'path' },
  paving: { rgb: [140, 140, 140], word: 'paving' },
  stairs: { rgb: [255, 224, 0], word: 'steps' },
  fence: { rgb: [255, 184, 6], word: 'trellis or fence' },
  other: { rgb: [0, 0, 0], word: 'unknown' },
} as const;
export type SemanticClass = keyof typeof SEMANTIC_CLASSES;

export const AREA_CLASS: Record<AreaType, SemanticClass> = {
  hardscape: 'paving', lawn: 'grass', bed: 'earth', flowerBed: 'plant', vegGarden: 'plant', groundcover: 'plant',
};

/**
 * The house style: a believable photo of a real yard, not a listing photo or an inspiration board. One preset for now;
 * the words are data so they can be tuned against the golden shots without touching code.
 */
export const STYLE_PRESETS = {
  documentary: {
    label: 'Natural photo',
    positive: [
      'an unedited photograph of a real residential garden, taken by its owner',
      'everything in focus, natural exposure, true-to-life color, no filter',
      'ordinary upkeep: mulch and bare soil visible between plants, a few fallen leaves, nothing staged',
      'each plant is a believable specimen of its species at the stated size: correct leaf size, branching, bark and color',
    ],
    negative: [
      'any plant, tree, flower, pot or planter that is not in the list',
      'garden furniture, string lights, fire pits, water features, statues, people, pets, vehicles',
      'lawn or flowers where the list says soil, mulch, gravel or paving',
      'blossom or fruit out of season; fruit in unrealistic quantity',
      'perfectly round or symmetrical trees, topiary shapes, identical copies of the same tree',
      'golden-hour glow, lens flare, shallow depth of field, HDR, oversaturated greens, magazine styling',
      'changing the house, fences, neighboring buildings or the camera position',
    ],
  },
} as const;
export type StylePresetId = keyof typeof STYLE_PRESETS;
