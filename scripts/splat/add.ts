// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Add a generated plant model (.ply) to the plant library.
//   npm run splat:add -- "D:\path\to\tree.ply" --species reed_avocado
// Options: --up +y | -y | +z | -z | +x | -x   which way is up in the file (default: worked out from the shape)
//          --id name                           library id (default: the species id)
//          --no-clean                          keep every blob (default: drop faint, huge and stray ones)
//          --note "text"                       where it came from
// The file is measured (ground, trunk, height, canopy width), cleaned, copied to public/splats/ and listed in
// public/splats/library.json. The 3D view then shows it at every tree of that species (Layers → 3D view → Plant models).
import { readFileSync } from 'node:fs';
import { SPECIES_MAP } from '../../src/data';
import { cleanCloud, detectUp, measureCloud, UP_AXES, type UpAxis } from '../../src/lib/render/splat/cloud';
import { parsePly, writePly } from '../../src/lib/render/splat/ply';
import { ft, saveAsset } from './lib';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--no-clean'));
const speciesId = opt('species');
if (!file || !speciesId) { console.error('Usage: npm run splat:add -- <file.ply> --species <species id>\nSpecies ids: ' + Object.keys(SPECIES_MAP).join(', ')); process.exit(1); }
const sp = SPECIES_MAP[speciesId];
if (!sp) { console.error(`Unknown species "${speciesId}". Known: ${Object.keys(SPECIES_MAP).join(', ')}`); process.exit(1); }

const raw = parsePly(new Uint8Array(readFileSync(file)));
const { cloud, report } = args.includes('--no-clean') ? { cloud: raw, report: null } : cleanCloud(raw);
const guess = detectUp(cloud), upArg = opt('up') as UpAxis | undefined;
if (upArg && !UP_AXES.includes(upArg)) { console.error(`--up must be one of ${UP_AXES.join(' ')}`); process.exit(1); }
const up = upArg ?? guess.up, m = measureCloud(cloud, up), id = opt('id') ?? speciesId;

saveAsset({ id, speciesId, file: `${id}.ply`, maturity: 'mature', season: 'summer', light: 'noon', measured: m, source: { generator: 'TripoSplat', note: opt('note') }, addedAt: new Date().toISOString() }, writePly(cloud));

const ratio = m.height / m.canopyDiameter;
console.log(`Added "${id}" for ${sp.displayName ?? sp.commonName}: ${cloud.count.toLocaleString()} blobs` + (report ? ` (dropped ${report.faint} faint, ${report.huge} huge, ${report.stray} stray)` : ''));
console.log(`Up is ${up}${upArg ? ' (as given)' : guess.confident ? ' (worked out from the shape)' : ' (a GUESS: the shape is ambiguous; if the tree lies on its side in the 3D view, run again with --up)'}.`);
console.log(`Shape: ${ratio.toFixed(2)} times as tall as wide; the crown starts ${(100 * m.trunkHeight / m.height).toFixed(0)} % of the way up.`);
console.log(`At a ${ft(sp.defaultTargetSpreadM ?? 3)} canopy it will stand ${ft((sp.defaultTargetSpreadM ?? 3) * ratio)} tall.`);
if (ratio > 2.5 || ratio < 0.4) console.log('That is an unusual shape for a tree: check --up.');
