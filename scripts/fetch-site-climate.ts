// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// One-time site climate fetch (SPEC §10).  Run with:  npm run fetch-site
//
// Reads the address from scripts/site.config.json (keep that file private / git-ignored), geocodes it with the
// US Census geocoder, downloads ~10 years of hourly temperatures from the Open-Meteo archive (ERA5 reanalysis)
// and writes src/data/site.local.json. The running app never touches the network; it only reads that file.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const configPath = join(here, 'site.config.json');
const outPath = join(here, '..', 'src', 'data', 'site.local.json');
const FALLBACK = { label: 'San Diego, CA', lat: 32.7157, lon: -117.1611 };

async function getJson(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

async function geocode(address: string): Promise<{ lat: number; lon: number } | null> {
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(address)}&benchmark=Public_AR_Current&format=json`;
  const m = (await getJson(url))?.result?.addressMatches?.[0];
  return m ? { lat: m.coordinates.y, lon: m.coordinates.x } : null;
}

/** Utah chill-unit weight for one hour at temperature F (Richardson et al. 1974). */
function utahUnit(f: number): number {
  if (f <= 34) return 0;
  if (f <= 36) return 0.5;
  if (f <= 48) return 1;
  if (f <= 54) return 0.5;
  if (f <= 60) return 0;
  if (f <= 65) return -0.5;
  return -1;
}

function usdaZone(avgExtremeMinF: number): string {
  const zone = Math.floor((avgExtremeMinF + 60) / 10) + 1;
  const half = avgExtremeMinF - (zone - 1) * 10 + 60 < 5 ? 'a' : 'b';
  return `${zone}${half}`;
}

async function main() {
  const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {};
  const previous = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : {};
  const years: number = config.years ?? 10;

  let loc = FALLBACK, label = FALLBACK.label, geocodeSource = 'fallback: San Diego city center';
  if (config.address) {
    const g = await geocode(config.address);
    if (g) { loc = { ...g, label: 'Home' }; label = previous.label ?? 'Home'; geocodeSource = `US Census Geocoder, Public_AR_Current benchmark (fetched ${new Date().toISOString().slice(0, 10)})`; }
    else console.warn('Address not found by the Census geocoder; using San Diego city center.');
  }

  // whole "winter years": Aug 1 → Jul 31, ending with the most recent complete one
  const now = new Date();
  const endYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const start = `${endYear - years}-08-01`, end = `${endYear}-07-31`;
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${loc.lat}&longitude=${loc.lon}&start_date=${start}&end_date=${end}` +
    `&hourly=temperature_2m&temperature_unit=fahrenheit&timezone=America%2FLos_Angeles`;
  console.log('Downloading hourly temperatures', start, '→', end);
  const data = await getJson(url);
  const times: string[] = data.hourly.time, temps: (number | null)[] = data.hourly.temperature_2m;

  const winters = new Map<number, { below45: number; mid: number; utah: number }>();
  const dailyMin = new Map<string, number>();
  let recordLow = Infinity, recordLowDate = '';
  for (let i = 0; i < times.length; i++) {
    const t = temps[i];
    if (t == null) continue;
    const day = times[i].slice(0, 10);
    const y = +day.slice(0, 4), m = +day.slice(5, 7);
    dailyMin.set(day, Math.min(dailyMin.get(day) ?? Infinity, t));
    if (t < recordLow) { recordLow = t; recordLowDate = day; }
    if (m >= 11 || m <= 2) { // chill season Nov 1 – Feb 28/29, keyed by the year it starts in
      const key = m >= 11 ? y : y - 1;
      const w = winters.get(key) ?? { below45: 0, mid: 0, utah: 0 };
      if (t < 45) w.below45++;
      if (t >= 32 && t < 45) w.mid++;
      w.utah += utahUnit(t);
      winters.set(key, w);
    }
  }
  const complete = [...winters.entries()].filter(([y]) => y >= endYear - years && y < endYear).sort((a, b) => a[0] - b[0]);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const below = complete.map(([, w]) => w.below45);

  const winterMins: number[] = [];
  const yearMin = new Map<number, number>();
  let frostDays = 0;
  for (const [day, min] of dailyMin) {
    const y = +day.slice(0, 4), m = +day.slice(5, 7);
    if (m === 12 || m <= 2) winterMins.push(min);
    if (min <= 32) frostDays++;
    const wy = m >= 8 ? y : y - 1;
    yearMin.set(wy, Math.min(yearMin.get(wy) ?? Infinity, min));
  }
  const avgExtremeMin = mean([...yearMin.values()]);

  const site = {
    label,
    lat: +loc.lat.toFixed(5), lon: +loc.lon.toFixed(5),
    geocodeSource,
    climateGridPoint: { lat: data.latitude, lon: data.longitude, elevationM: data.elevation },
    source: `Open-Meteo Historical Weather API (ERA5-based reanalysis), hourly temperature_2m, ${start} to ${end}, America/Los_Angeles`,
    fetchedAt: new Date().toISOString().slice(0, 10),
    chillHours: {
      season: `Nov 1 - Feb 28/29, mean of ${complete.length} winters`,
      below45F: Math.round(mean(below)),
      between32and45F: Math.round(mean(complete.map(([, w]) => w.mid))),
      // Utah units summed over the chill season with negative hours ignored (the plain Utah model goes negative in mild climates)
      utahModelUnits: Math.round(mean(complete.map(([, w]) => Math.max(0, w.utah)))),
      below45F_byWinter: Object.fromEntries(complete.map(([y, w]) => [y, w.below45])),
      below45F_range: [Math.min(...below), Math.max(...below)],
    },
    avgWinterLowF: +mean(winterMins).toFixed(1),
    avgAnnualExtremeMinF: +avgExtremeMin.toFixed(1),
    recordLowF: +recordLow.toFixed(1),
    recordLowDate,
    frostDaysPerYear: +(frostDays / years).toFixed(1),
    usdaZone: usdaZone(avgExtremeMin),
    usdaZoneSource: 'derived from the average annual extreme minimum in this dataset',
    // Sunset zone cannot be derived from temperature data: keep whatever was entered before.
    sunsetZone: previous.sunsetZone,
    sunsetZoneSource: previous.sunsetZoneSource,
    caveats: previous.caveats ?? [
      'Reanalysis grid (~9-25 km) smooths extremes: real yard lows on clear, still nights can be several degrees colder.',
      'All values are editable in Settings.',
    ],
  };
  writeFileSync(outPath, JSON.stringify(site, null, 2) + '\n');
  console.log(`Wrote ${outPath}`);
  console.log(`Chill hours <45F: ${site.chillHours.below45F} (range ${site.chillHours.below45F_range.join('-')}), USDA ${site.usdaZone}, record low ${site.recordLowF} F`);
}

main().catch(e => {
  console.error('fetch-site failed:', e.message);
  console.error('src/data/site.local.json was left unchanged.');
  process.exit(1);
});
