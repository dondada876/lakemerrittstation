#!/usr/bin/env node
// Step 1 of the tour engine: one job per planned tour.
//   node engine/plan.mjs              -> summary
//   node engine/plan.mjs --sql        -> SQL that fills station_network.tour_jobs (safe to apply again)
//   node engine/plan.mjs --only=san-francisco-oakland,los-angeles
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));

export function planJobs(metros, themes, { walk = true } = {}) {
  const jobs = [];
  for (const m of metros) {
    for (const t of themes.drive) {
      for (let v = 1; v <= t.count; v++) {
        jobs.push({ id: `${m.id}-${t.theme}-${v}`, metro_id: m.id, theme: t.theme, variant: v, mode: 'drive' });
      }
    }
    if (!walk) continue;
    for (const t of themes.walk_companions ?? []) {
      for (let v = 1; v <= t.count; v++) {
        jobs.push({ id: `${m.id}-walk-${t.theme}-${v}`, metro_id: m.id, theme: t.theme, variant: v, mode: 'walk' });
      }
    }
  }
  return jobs;
}

export function jobsSql(jobs) {
  const q = (v) => `'${String(v).replaceAll("'", "''")}'`;
  const rows = jobs.map((j) => `(${q(j.id)}, ${q(j.metro_id)}, ${q(j.theme)}, ${j.variant}, ${q(j.mode)})`);
  const out = ['begin;'];
  for (let i = 0; i < rows.length; i += 500) {
    out.push(
      `insert into station_network.tour_jobs (id, metro_id, theme, variant, mode) values\n${rows.slice(i, i + 500).join(',\n')}\n` +
        'on conflict (id) do nothing;',
    );
  }
  out.push('commit;');
  return out.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  let metros = read('catalog/metros.json').metros;
  if (args.only) metros = metros.filter((m) => args.only.split(',').includes(m.id));
  const jobs = planJobs(metros, read('catalog/themes.json'), { walk: args.walk !== 'false' });
  if ('sql' in args) process.stdout.write(jobsSql(jobs));
  else {
    const drive = jobs.filter((j) => j.mode === 'drive').length;
    console.log(`${metros.length} metros, ${jobs.length} jobs: ${drive} drive tours, ${jobs.length - drive} walking companions`);
  }
}
