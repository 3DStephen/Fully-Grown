// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Make identity images: same prompt, N services, one run number per batch.
//   npm run lab:generate -- reed_avocado white_madeira_fig        # all 3 services
//   npm run lab:generate -- reed_avocado --provider bfl --count 2  # one service, 2 tries
//   npm run lab:generate -- --all                                  # every built-in species
//   npm run lab:generate -- reed_avocado --ref out/reed_avocado/r2-gemini.png   # use a favorite as a reference image
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROVIDERS, ProviderId, RenderMeta, SharpModule, buildPrompt, loadEnv, loadProviders, loadSharp, loadStyle, loadState, nextRun, normalize, parseProviderId, plantDir, readJson, root, saveState } from './lib';
import { providers as realProviders } from './providers';

export interface GenerateOptions { plants: string[]; providerIds?: ProviderId[]; count?: number; ref?: string; subjectOverride?: string; log?: (s: string) => void;
  /** For tests: stand-ins for the real services, the environment and sharp. Left out, the real ones are used. */
  services?: typeof realProviders; env?: Record<string, string | undefined>; importSharp?: () => Promise<SharpModule> }

/** Services with a key run; the rest are skipped before any run is created, so they leave no failed rows. */
export function splitByKey(ids: readonly ProviderId[], env: Record<string, string | undefined>, cfg: Record<string, { envKey: string }>) {
  return { ready: ids.filter((id) => env[cfg[id].envKey]), missing: ids.filter((id) => !env[cfg[id].envKey]) };
}

export async function generate(o: GenerateOptions): Promise<RenderMeta[]> {
  const log = o.log ?? console.log, style = loadStyle(), env = o.env ?? loadEnv(), cfg = loadProviders(), providers = o.services ?? realProviders;
  const { ready: ids, missing } = splitByKey(o.providerIds ?? [...PROVIDERS], env, cfg);
  if (missing.length) log(`Skipping ${missing.map((id) => `${id} (${cfg[id].envKey} not set)`).join(', ')}: keys go in scripts/render-lab/.env`);
  if (!ids.length) throw new Error('No service has a key: copy scripts/render-lab/.env.example to .env and add at least one key.');
  // Checked before any service is called or any run is created, so a missing sharp can't waste paid images.
  const sharp = await loadSharp(o.importSharp);
  const made: RenderMeta[] = [];
  for (const plant of o.plants) {
    const state = loadState(plant);
    if (o.subjectOverride) state.subject = o.subjectOverride;
    saveState(plant, state);
    const prompt = buildPrompt(style, state.subject), run = nextRun(plant);
    log(`\n${plant}  run ${run}\n${prompt}\n`);
    for (let n = 0; n < (o.count ?? 1); n++) {
      await Promise.all(ids.map(async (id) => {
        const key = env[cfg[id].envKey]!;
        const suffix = (o.count ?? 1) > 1 ? `-${n + 1}` : '';
        const base = `r${run}-${id}${suffix}`;
        const meta: RenderMeta = { file: base + '.png', plant, provider: id, model: '', run, prompt, subject: state.subject, styleVersion: style.version,
          seed: null, referenceImage: o.ref ?? null, estCostUsd: cfg[id].estCostUsd, seconds: 0, madeAt: new Date().toISOString() };
        const t0 = Date.now();
        try {
          const r = await providers[id]({ prompt, width: style.widthPx, height: style.heightPx, referenceImage: o.ref }, key);
          writeFileSync(join(plantDir(plant), meta.file), await normalize(r.bytes, style, sharp));
          meta.model = r.model; meta.seed = r.seed;
          log(`  ${id}: ok (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
        } catch (e: any) {
          meta.error = String(e.message ?? e); meta.estCostUsd = 0;
          log(`  ${id}: FAILED ${meta.error}`);
        }
        meta.seconds = Math.round((Date.now() - t0) / 1000);
        writeFileSync(join(plantDir(plant), base + '.json'), JSON.stringify(meta, null, 2));
        made.push(meta);
      }));
    }
  }
  return made;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const provider = opt('--provider'), count = Number(opt('--count') ?? 1), ref = opt('--ref');
  const all = args.includes('--all');
  const plants = all ? (readJson(join(root, 'src/data/species.json')).species as any[]).map((s) => s.id) : args.filter((a) => !a.startsWith('--'));
  if (!plants.length) { console.error('usage: npm run lab:generate -- <species id...> | --all  [--provider gemini|openai|bfl] [--count N] [--ref image.png]'); process.exit(1); }
  Promise.resolve().then(() => generate({ plants, providerIds: provider ? [parseProviderId(provider)] : undefined, count, ref })).then((made) => {
    const cost = made.reduce((s, m) => s + m.estCostUsd, 0);
    console.log(`\n${made.filter((m) => !m.error).length}/${made.length} images, about $${cost.toFixed(2)}. Review: npm run lab:review`);
  }).catch((e) => { console.error(String(e?.message ?? e)); process.exitCode = 1; });
}
