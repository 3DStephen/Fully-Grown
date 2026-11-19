// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Manifest -> words. The prompt never decides layout (the guide images do that); it says what each thing IS, how big,
// what season, and what must not be invented. Kept as plain text sections so a person can read exactly what a
// service was told.
import { RENDER_DEFAULTS, STYLE_PRESETS, type StylePresetId } from './config';
import { buildingText, plantLookText, type Looks } from './looks';
import type { CompiledPrompt, PlantInstance, RenderManifest } from './types';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')}`;

function shotSentence(m: RenderManifest): string {
  const s = m.shot;
  if (s.kind === 'aerial') return `A drone photograph looking down ${Math.round(-s.pitchDeg)} degrees from about ${Math.round(s.eyeAboveGroundM / 0.3048)} ft above the ground.`;
  return `A photograph taken by a person standing in the garden, camera ${s.eyeAboveGroundM.toFixed(1)} m above the ground${s.kind === 'matched' ? ' (this is the same viewpoint as the base photo)' : ''}.`;
}
function sunSentence(m: RenderManifest): string {
  const day = Number(m.when.date.split('-')[2]) || 1;
  const part = day <= 10 ? 'Early' : day <= 20 ? 'Mid' : 'Late';
  const when = `${part} ${MONTHS[m.when.month - 1]}, ${clock(m.when.minutes)} local time.`;
  if (m.sun.night) return `${when} The sun is down: soft, even dusk light with no cast shadows.`;
  const a = m.sun.altitudeDeg, b = m.sun.bearingFromViewDeg;
  const height = a < 12 ? 'very low' : a < 30 ? 'low' : a < 60 ? 'at mid height' : 'high';
  const side = Math.abs(b) < 30 ? 'ahead of the camera, so subjects are backlit' : Math.abs(b) > 150 ? 'behind the camera' : `${Math.abs(b) > 90 ? 'behind and to' : 'to'} the ${b > 0 ? 'right' : 'left'}`;
  return `${when} Clear sky. The sun is ${height} (${Math.round(a)} degrees up), ${side}; shadows fall accordingly and match the guide images.`;
}
const baseSentence: Record<RenderManifest['baseSource'], string> = {
  photo: 'The base image is a real photo of this place. Everything outside the listed objects stays exactly as photographed.',
  scan: 'The base image is a 3D scan of this place seen from the camera. Buildings, fences and ground are real: keep their shapes, positions and colors, but repair what scanning broke (melted edges, smeared textures, blobby foliage) so it reads as a clean photograph.',
  ortho: 'The base image is the plan draped with an aerial photo of this place. Roofs and ground colors are real: keep them.',
  primitive: 'The base image is a plain 3D blocking model. Buildings are simple volumes: finish each one as described under BUILDINGS, identically in every picture, and draw no attention to them.',
};

function plantLine(n: number, p: PlantInstance, looks?: Looks): string {
  const extra = plantLookText(looks?.[p.id], p.existing);
  const where = `${p.screen.center.u < 0 ? 0 : Math.round(p.screen.center.u)},${Math.round(p.screen.center.v)}`;
  return `${n}. [object ${p.idIndex + 1}] "${p.label}", ${Math.round(p.distanceM / 0.3048)} ft from the camera, centered near pixel ${where}: ${p.description}${extra ? ` ${extra}` : ''}`;
}

export interface PromptOptions {
  style?: StylePresetId; maxChars?: number;
  /** The owner's descriptions and reference photos, per object id (looks.ts). */
  looks?: Looks;
}
/** The full prompt. Plants that are tiny in this frame are counted by species instead of described, and more of them
 *  are folded away if the text would not fit `maxChars`. */
export function compilePrompt(m: RenderManifest, opts: PromptOptions = {}): CompiledPrompt {
  const style = STYLE_PRESETS[opts.style ?? 'documentary'];
  const ranked = [...m.plants].sort((a, b) => b.screen.coverage - a.screen.coverage);
  let keep = Math.min(RENDER_DEFAULTS.maxPlantLines, ranked.filter(p => p.screen.coverage >= RENDER_DEFAULTS.minCoverageForOwnLine).length);

  const build = (count: number) => {
    const own = ranked.slice(0, count), rest = ranked.slice(count);
    const tally = new Map<string, number>();
    for (const p of rest) tally.set(p.label, (tally.get(p.label) ?? 0) + 1);
    const lines = [
      'SCENE', shotSentence(m), sunSentence(m),
      `Climate: USDA zone ${m.site.usdaZone}${m.site.sunsetZone ? `, Sunset zone ${m.site.sunsetZone}` : ''}, latitude ${m.site.latitudeBand}. Plants are at their mature size.`,
      '', 'WHAT IS FIXED', baseSentence[m.baseSource],
      'The guide images fix where every object is and how large. Do not move, add, remove or resize anything. Each numbered object below fills its own region of the object-ID guide and nothing else does.',
      '', 'GROUND',
      ...m.surfaces.map(s => `- [object ${s.idIndex + 1}] "${s.label}": ${s.material}.`),
      `- Ground inside the garden with nothing drawn on it: ${m.unplannedGround.inZone}.`,
      `- Ground elsewhere: ${m.unplannedGround.outside}.`,
      ...(m.structures.length ? ['', 'BUILDINGS', ...m.structures.map(s => `- [object ${s.idIndex + 1}] "${s.label}", ${Math.round(s.heightM / 0.3048)} ft tall: ${buildingText(s, opts.looks?.[s.id], m.baseSource !== 'primitive').text}.`)] : []),
      '', `PLANTS (${m.plants.length} in view, largest first)`,
      ...own.map((p, i) => plantLine(i + 1, p, opts.looks)),
      ...(rest.length ? [`Also ${rest.length} small or distant plant${rest.length > 1 ? 's' : ''}, kept as simple as the guide shows: ${[...tally].map(([l, n]) => `${n} x ${l}`).join(', ')}.`] : []),
      ...(m.plants.length ? [] : ['None. Do not add any.']),
      '', 'STYLE', ...style.positive.map(s => `- ${s}`),
    ];
    return { text: lines.join('\n'), summarized: rest.length };
  };

  let out = build(keep);
  const negative = style.negative.join('; ');
  while (opts.maxChars && out.text.length + negative.length > opts.maxChars && keep > 0) out = build(--keep);
  return {
    text: out.text, negative, summarized: out.summarized,
    regions: [
      ...m.plants.map(p => ({ idIndex: p.idIndex, id: p.id, text: [p.description, plantLookText(opts.looks?.[p.id], p.existing)].filter(Boolean).join(' ') })),
      ...m.surfaces.map(s => ({ idIndex: s.idIndex, id: s.id, text: s.material })),
      ...m.structures.map(s => ({ idIndex: s.idIndex, id: s.id, text: `building "${s.label}": ${buildingText(s, opts.looks?.[s.id], m.baseSource !== 'primitive').text}` })),
    ],
  };
}

/** A short prompt for the light AI pass over a picture of the 3D view. Small image models read only the first few
 *  dozen words, so this names the scene, the light and the plants in view, and nothing else. No sizes: the picture
 *  already fixes them. */
export function passPrompt(m: RenderManifest, opts: { style?: StylePresetId } = {}): { positive: string; negative: string } {
  const names = new Map<string, number>();
  for (const p of [...m.plants].sort((a, b) => b.screen.coverage - a.screen.coverage)) names.set(p.label, (names.get(p.label) ?? 0) + 1);
  const plants = [...names].slice(0, 8).map(([l, n]) => (n > 1 ? `${l} trees` : `${l} tree`).toLowerCase());
  const a = m.sun.altitudeDeg, light = m.sun.night ? 'soft dusk light' : a < 20 ? 'low warm sunlight, long shadows' : a < 50 ? 'clear daylight, mid-height sun' : 'bright midday sun, short shadows';
  const view = m.shot.kind === 'aerial' ? 'drone photograph looking down at a residential backyard garden' : 'photograph of a residential backyard garden taken at eye level';
  const positive = [`${view}`, light, plants.length ? `fruit trees: ${plants.join(', ')}` : '', 'wood-chip mulch and bare soil between plants', 'realistic leaves, bark and branches', 'natural color, sharp focus, unedited photo'].filter(Boolean).join(', ');
  const negative = ['illustration, 3d render, cartoon, painting', 'blurry, smooth blobs, plastic', 'extra trees, flowers, furniture, people', 'oversaturated, HDR, lens flare', ...(opts.style ? [] : [])].join(', ');
  return { positive, negative };
}
