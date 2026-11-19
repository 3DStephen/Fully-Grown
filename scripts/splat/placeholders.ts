// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Fill the plant library with rule-drawn stand-in trees, one per species, so the "Plant models" view works before
// real generated models exist.   npm run splat:placeholders
// Stand-ins are marked as such; a real model for a species (npm run splat:add) always replaces its stand-in in use.
import { BUILTIN_SPECIES } from '../../src/data';
import { measureCloud } from '../../src/lib/render/splat/cloud';
import { hash01 } from '../../src/lib/render/splat/library';
import { writePly } from '../../src/lib/render/splat/ply';
import { proceduralTree } from '../../src/lib/render/splat/procedural';
import { linkedHeight } from '../../src/lib/plants';
import { saveAsset } from './lib';

const rgb = (hex: string): [number, number, number] => { const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
for (const sp of BUILTIN_SPECIES) {
  const vine = !!sp.trellisOnly;
  const width = vine ? sp.vineSpacingM?.default ?? 1.8 : sp.defaultTargetSpreadM ?? 3;
  const height = vine ? sp.trellisHeightM ?? 1.8 : linkedHeight(sp, width);
  const [r, g, b] = rgb(sp.color), leaf: [number, number, number] = [0.25 * r + 0.1, 0.35 * g + 0.22, 0.25 * b + 0.06];   // species color, pulled toward leaf green
  const cloud = proceduralTree({ canopyDiameterM: width, heightM: height, trunkHeightM: Math.min(sp.trunkHeightM, height * 0.6), leafRgb: leaf, splats: 9000, seed: Math.floor(hash01(sp.id) * 1e9) });
  const id = `${sp.id}__standin`;
  saveAsset({ id, speciesId: sp.id, file: `${id}.ply`, placeholder: true, maturity: 'mature', season: 'summer', light: 'noon', measured: measureCloud(cloud, '+z'), source: { generator: 'procedural', note: 'Stand-in: size and leaf color only, not a likeness.' }, addedAt: new Date().toISOString() }, writePly(cloud));
  console.log(`stand-in for ${sp.id}`);
}
