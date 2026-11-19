// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// What things look like, as the owner tells it: a few words and, weighing much more, photos. Kept per object id beside
// the project (not inside it yet: no schema change until the editing UI exists).
//
// What a photo means depends on the object:
//   a Building                 -> its colors, materials and style (the plan still decides its shape and size)
//   a tree that is Already planted -> this exact tree: its shape, trunk and density are the truth
//   a new plant                -> style only (how the owner likes it kept); the plan's sizes override the photo
// A Building with no description and no photo gets ONE fixed generic house, the same words every time, so it cannot
// change between pictures.
import type { Id, Structure } from '../../types';
import type { RenderManifest } from './types';

export interface PhotoRef { blobKey: string; addedAt: string; note?: string }
export interface ObjectLook {
  description?: string;
  photos?: PhotoRef[];
  /** Buildings only: standing today, or part of the plan (a deck to be built). Default: existing. */
  status?: 'existing' | 'planned';
}
export type Looks = Record<Id, ObjectLook>;

export type RefUse = 'colors-and-style' | 'this-exact-tree' | 'style-only';
export const REF_INSTRUCTION: Record<RefUse, string> = {
  'colors-and-style': 'Reference photo of this building: take its wall, roof and trim colors, materials and style from the photo. Its footprint, height and position come from the guide images, not the photo.',
  'this-exact-tree': 'Reference photo of this very tree as it stands today: reproduce its trunk, branching, density and leaf color faithfully. Remove only dead twigs and debris.',
  'style-only': 'Reference photo for style only (how this kind of plant is kept). Size, position and shape come from the guide images and the listed measurements, never from the photo.',
};
export const refUse = (kind: 'structure' | 'plant', existing: boolean): RefUse => (kind === 'structure' ? 'colors-and-style' : existing ? 'this-exact-tree' : 'style-only');

/** The one generic house. Do not vary these words per picture: sameness is the point. */
export const GENERIC_BUILDING = {
  id: 'generic-house-1',
  text: 'a plain single-family house: smooth light warm-gray stucco walls, white trim, a medium-gray asphalt-shingle roof with a low pitch and short eaves, simple rectangular windows with white frames, no shutters, no ornament',
  planned: 'newly built and clean, in materials matching the rest of the property',
};

/** The BUILDINGS line for one Building. */
export function buildingText(s: Pick<Structure, 'label'>, look: ObjectLook | undefined, haveRealBase: boolean): { text: string; generic: boolean } {
  const planned = look?.status === 'planned', said = look?.description?.trim(), photos = look?.photos?.length ?? 0;
  const parts: string[] = [];
  if (said) parts.push(said.replace(/\.+$/, ''));
  if (photos) parts.push(`see its ${photos > 1 ? `${photos} reference photos` : 'reference photo'} for colors and style`);
  const generic = !said && !photos && (planned || !haveRealBase);
  if (generic) parts.push(planned ? `a structure ${GENERIC_BUILDING.planned}` : GENERIC_BUILDING.text);
  if (planned) parts.push('not in the base image yet: add it exactly where the guide images show it');
  else if (haveRealBase) parts.push('real: keep it as the base image shows it');
  return { text: parts.join('; '), generic };
}

/** Extra words for a plant line, from the owner. */
export function plantLookText(look: ObjectLook | undefined, existing: boolean): string {
  const said = look?.description?.trim(), photos = look?.photos?.length ?? 0, parts: string[] = [];
  if (said) parts.push(`Owner's note: ${said.replace(/\.+$/, '')}.`);
  if (photos) parts.push(existing ? 'It is shown in its reference photo: match that tree.' : 'Its reference photo shows the style only; the sizes above stand.');
  return parts.join(' ');
}

export interface ReferenceImage { objectId: Id; idIndex: number; blobKey: string; use: RefUse; instruction: string }
/** Which reference photos to send when a service takes only `max` of them: the objects filling most of the frame
 *  first, one photo each, then second photos. Buildings and existing trees go before style-only references. */
export function referencesFor(m: RenderManifest, looks: Looks, max: number): ReferenceImage[] {
  type Cand = { objectId: Id; idIndex: number; coverage: number; use: RefUse; photos: PhotoRef[] };
  const cands: Cand[] = [];
  for (const s of m.structures) if (looks[s.id]?.photos?.length) cands.push({ objectId: s.id, idIndex: s.idIndex, coverage: s.screen.coverage, use: 'colors-and-style', photos: looks[s.id].photos! });
  for (const p of m.plants) if (looks[p.id]?.photos?.length) cands.push({ objectId: p.id, idIndex: p.idIndex, coverage: p.screen.coverage, use: refUse('plant', p.existing), photos: looks[p.id].photos! });
  const rank = (c: Cand) => (c.use === 'style-only' ? 0 : 1);
  cands.sort((a, b) => rank(b) - rank(a) || b.coverage - a.coverage);
  const out: ReferenceImage[] = [];
  for (let round = 0; out.length < max && cands.some(c => c.photos.length > round); round++)
    for (const c of cands) if (out.length < max && c.photos[round]) out.push({ objectId: c.objectId, idIndex: c.idIndex, blobKey: c.photos[round].blobKey, use: c.use, instruction: REF_INSTRUCTION[c.use] });
  return out;
}
