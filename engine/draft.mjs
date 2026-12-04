#!/usr/bin/env node
// Step 3: route each planned tour from the researched places. No narration yet (that is write.mjs).
//   node engine/draft.mjs --metro=san-francisco-oakland --station=lake-merritt [--theme=history] [--limit=5]
// Writes drafts/<metro>/<tour id>.json. Variants of a theme never reuse each other's stops.
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planJobs } from './plan.mjs';
import { MODE_RULES, buildTour, pickStops } from '../lib/route.mjs';
import { checkTour } from '../lib/station.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));
const TITLE = (s) => s.replace(/(^|-)(\w)/g, (_, d, c) => (d ? ' ' : '') + c.toUpperCase());

export function draftTours({ metro, station, research, themes, jobs }) {
  const start = { name: station.name, lat: station.center.lat, lng: station.center.lng };
  const used = new Map(); // theme+mode -> pageids already used by earlier variants
  const tours = [], skipped = [];
  for (const job of jobs) {
    const rules = MODE_RULES[job.mode];
    const theme = [...themes.drive, ...(themes.walk_companions ?? [])].find((t) => t.theme === job.theme && t.keywords)
      ?? themes.drive.find((t) => t.theme === job.theme);
    const key = `${job.theme}:${job.mode}`;
    const exclude = used.get(key) ?? new Set();
    const picks = pickStops(research.places, {
      start, count: rules.stops, minSpacing: rules.minSpacing, maxFromStart: rules.maxFromStart,
      keywords: theme?.keywords ?? [], exclude,
    });
    if (picks.length < 4) { skipped.push({ id: job.id, reason: `only ${picks.length} places fit` }); continue; }
    picks.forEach((p) => exclude.add(p.pageid));
    used.set(key, exclude);
    const tour = buildTour({
      id: job.id, station_id: station.id,
      title: `${metro.name}: ${TITLE(job.theme)} ${job.mode === 'drive' ? 'drive' : 'walk'} ${job.variant}`,
      mode: job.mode, tier: job.mode === 'drive' ? 'fsd' : 'audio', start, places: picks,
      sources: picks.map((p) => p.url),
      config: { job_id: job.id, metro_id: metro.id, theme: job.theme, generated: true },
    });
    const errors = checkTour(tour, [station]);
    if (errors.length) skipped.push({ id: job.id, reason: errors.join('; ') });
    else tours.push(tour);
  }
  return { tours, skipped };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  const metro = read('catalog/metros.json').metros.find((m) => m.id === args.metro);
  if (!metro) { console.error('usage: node engine/draft.mjs --metro=<id> [--station=<id>] [--theme=] [--limit=]'); process.exit(2); }
  const research = read(`.cache/research/${metro.id}.json`);
  const stations = readdirSync(join(root, 'stations')).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => read(`stations/${f}`));
  // A metro without a station yet gets one at its research center.
  const station = stations.find((s) => s.id === args.station)
    ?? { id: metro.id, name: metro.name, center: research.center, radius_m: 20000 };
  const themes = read('catalog/themes.json');
  let jobs = planJobs([metro], themes);
  if (args.theme) jobs = jobs.filter((j) => j.theme === args.theme);
  if (args.mode) jobs = jobs.filter((j) => j.mode === args.mode);
  if (args.limit) jobs = jobs.slice(0, Number(args.limit));
  const { tours, skipped } = draftTours({ metro, station, research, themes, jobs });
  const dir = join(root, 'drafts', metro.id);
  mkdirSync(dir, { recursive: true });
  for (const t of tours) writeFileSync(join(dir, `${t.id}.json`), JSON.stringify(t, null, 1) + '\n');
  console.log(`${tours.length} drafted -> drafts/${metro.id}/, ${skipped.length} skipped`);
  for (const s of skipped.slice(0, 10)) console.log(`  skipped ${s.id}: ${s.reason}`);
}
