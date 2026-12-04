#!/usr/bin/env node
// Turns stations/*.json and tours/*.json into SQL for the station_network schema.
//   node tools/to-sql.mjs > /tmp/stations-and-tours.sql
//   node tools/to-sql.mjs --drafts=san-francisco-oakland   also includes engine drafts (and a station row for the metro)
// Exits non-zero, writing nothing, if any station or tour fails its checks.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStation, checkTour, routeMeters } from '../lib/station.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (dir) =>
  readdirSync(join(root, dir))
    .filter((f) => f.endsWith('.json') && !f.startsWith('_') && !f.startsWith('.'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(root, dir, f), 'utf8')));

const q = (v) => (v == null ? 'null' : `'${String(v).replaceAll("'", "''")}'`);
const point = (p) => `st_setsrid(st_makepoint(${Number(p.lng)}, ${Number(p.lat)}), 4326)::geography`;

export function buildSql(stations, tours) {
  const errors = [...stations.flatMap(checkStation), ...tours.flatMap((t) => checkTour(t, stations))];
  if (errors.length) throw new Error(errors.join('\n'));
  const out = ['begin;'];
  for (const s of stations) {
    const { id, name, kind = 'station', status = 'planned', center, radius_m, airports = [], timezone, ...rest } = s;
    out.push(
      `insert into station_network.stations (id, name, kind, status, center, radius_m, timezone, airports, config) values ` +
        `(${q(id)}, ${q(name)}, ${q(kind)}, ${q(status)}, ${point(center)}, ${Number(radius_m)}, ${q(timezone ?? 'America/Los_Angeles')}, ` +
        `array[${airports.map(q).join(', ')}]::text[], ${q(JSON.stringify({ address: center.address, ...rest }))}::jsonb)\n` +
        `on conflict (id) do update set name = excluded.name, kind = excluded.kind, status = excluded.status, center = excluded.center, ` +
        `radius_m = excluded.radius_m, timezone = excluded.timezone, airports = excluded.airports, config = excluded.config, updated_at = now();`,
    );
  }
  for (const t of tours) {
    const km = Math.round(routeMeters(t.stops) / 100) / 10;
    out.push(
      `insert into station_network.tours (id, station_id, title, mode, tier, status, est_minutes, distance_km, config) values ` +
        `(${q(t.id)}, ${q(t.station_id)}, ${q(t.title)}, ${q(t.mode)}, ${q(t.tier)}, ${q(t.status ?? 'draft')}, ` +
        `${t.est_minutes ?? 'null'}, ${km}, ${q(JSON.stringify(t.config ?? {}))}::jsonb)\n` +
        `on conflict (id) do update set station_id = excluded.station_id, title = excluded.title, mode = excluded.mode, tier = excluded.tier, ` +
        `status = excluded.status, est_minutes = excluded.est_minutes, distance_km = excluded.distance_km, config = excluded.config, updated_at = now();`,
      `delete from station_network.tour_stops where tour_id = ${q(t.id)};`,
    );
    for (const s of t.stops) {
      out.push(
        `insert into station_network.tour_stops (tour_id, seq, slug, name, kind, location, trigger_radius_m, venue_slug, business_id, sponsored, lms_place_id, script, notes) values ` +
          `(${q(t.id)}, ${s.seq}, ${q(s.slug)}, ${q(s.name)}, ${q(s.kind)}, ${point(s)}, ${Number(s.trigger_radius_m)}, ` +
          `${q(s.venue_slug)}, ${s.business_id ? `${q(s.business_id)}::uuid` : 'null'}, ${s.sponsored ? 'true' : 'false'}, ` +
          `${q(s.lms_place_id)}, ${q(s.script)}, ${q(s.notes)});`,
      );
    }
  }
  out.push('commit;');
  return out.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const stations = load('stations');
    const tours = load('tours');
    const drafts = process.argv.find((a) => a.startsWith('--drafts='))?.split('=')[1];
    if (drafts) {
      const extra = load(join('drafts', drafts));
      for (const t of extra) {
        if (!stations.some((s) => s.id === t.station_id)) {
          const metro = JSON.parse(readFileSync(join(root, 'catalog/metros.json'), 'utf8')).metros.find((m) => m.id === t.station_id);
          const s0 = t.stops[0];
          stations.push({ id: t.station_id, name: metro?.name ?? t.station_id, center: { lat: s0.lat, lng: s0.lng }, radius_m: 20000, supports: ['disaster-relief', 'lms-community'] });
        }
      }
      tours.push(...extra);
    }
    process.stdout.write(buildSql(stations, tours));
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}

export { load };
