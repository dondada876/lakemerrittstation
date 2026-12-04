#!/usr/bin/env node
// Curated tours from a named list of landmarks (catalog/collections/*.json) instead of a keyword theme.
//   node engine/collection.mjs catalog/collections/miami-open-world.json
// Landmarks already in .cache/research/<metro>.json are reused; the rest are fetched from Wikipedia by title and
// added to that cache, so write.mjs can narrate the tour from the same sources.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wiki } from './research.mjs';
import { buildTour } from '../lib/route.mjs';
import { checkTour } from '../lib/station.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function fetchTitles(titles) {
  const out = [];
  for (let i = 0; i < titles.length; i += 20) {
    const body = await wiki({
      action: 'query', prop: 'coordinates|extracts|info', exintro: '1', explaintext: '1', exlimit: '20', inprop: 'url',
      redirects: '1', titles: titles.slice(i, i + 20).join('|'),
    });
    const redirects = new Map((body.query?.redirects ?? []).map((r) => [r.to, r.from]));
    for (const pg of body.query?.pages ?? []) {
      const c = pg.coordinates?.[0];
      if (pg.missing || !c) continue;
      out.push({
        pageid: pg.pageid, title: pg.title, asked: redirects.get(pg.title) ?? pg.title, lat: c.lat, lng: c.lon,
        extract: (pg.extract ?? '').trim().slice(0, 1500), url: pg.fullurl,
      });
    }
  }
  return out;
}

export async function buildCollection(spec, research) {
  const known = new Map(research.places.map((p) => [p.title, p]));
  const missing = spec.seeds.filter((t) => !known.has(t));
  const fetched = missing.length ? await fetchTitles(missing) : [];
  for (const p of fetched) { known.set(p.asked, p); research.places.push(p); }
  const places = spec.seeds.map((t) => known.get(t)).filter(Boolean);
  const notFound = spec.seeds.filter((t) => !known.has(t));
  const tour = buildTour({
    id: spec.id, station_id: spec.metro_id, title: spec.title, mode: spec.mode, tier: spec.tier, start: spec.start, places,
    sources: places.map((p) => p.url), config: { ...spec.config, pitch: spec.pitch, metro_id: spec.metro_id },
  });
  return { tour, notFound, research };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) { console.error('usage: node engine/collection.mjs catalog/collections/<name>.json'); process.exit(2); }
  const spec = JSON.parse(readFileSync(join(process.cwd(), file), 'utf8'));
  const cache = join(root, '.cache/research', `${spec.metro_id}.json`);
  const research = existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')) : { metro_id: spec.metro_id, places: [] };
  const { tour, notFound } = await buildCollection(spec, research);
  mkdirSync(dirname(cache), { recursive: true });
  writeFileSync(cache, JSON.stringify(research, null, 1));
  const errors = checkTour(tour, [{ id: spec.metro_id }]);
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  const dir = join(root, 'drafts', spec.metro_id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${tour.id}.json`), JSON.stringify(tour, null, 1) + '\n');
  console.log(`${tour.id}: ${tour.stops.length - 2} stops, ~${tour.est_minutes} min -> drafts/${spec.metro_id}/`);
  if (notFound.length) console.log(`  not found on Wikipedia (check the title): ${notFound.join(', ')}`);
}
