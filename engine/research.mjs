#!/usr/bin/env node
// Step 2: collect the places a metro's tours can visit, each with a sourced summary.
//   node engine/research.mjs --metro=san-francisco-oakland [--lat=37.80 --lng=-122.26] [--rings=1]
// Source: Wikipedia (geosearch + article intros), cached in .cache/research/<metro>.json.
// Every place keeps its article URL, so every spoken fact can be traced to a page.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://en.wikipedia.org/w/api.php';
const UA = 'station-tour-engine/0.1 (tour research script)';
const STATES = {
  AL: 'Alabama', AZ: 'Arizona', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DC: 'D.C.', FL: 'Florida',
  GA: 'Georgia', IL: 'Illinois', IN: 'Indiana', KY: 'Kentucky', MA: 'Massachusetts', MD: 'Maryland', MI: 'Michigan',
  MN: 'Minnesota', MO: 'Missouri', NC: 'North Carolina', NV: 'Nevada', NY: 'New York', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VA: 'Virginia',
  WA: 'Washington', WI: 'Wisconsin',
};
// Articles whose title is not "City, State".
const TITLE_OVERRIDES = { 'new-york': 'New York City', 'washington-dc': 'Washington, D.C.' };
// Things that have coordinates but make poor tour stops.
const SKIP = /^(list of|.*\b(school|elementary|middle school|high school|station \(|apartments?|census|zip code|bart station|church of jesus christ.*ward)\b)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function wiki(params, { tries = 6, fetchImpl = fetch } = {}) {
  const url = `${API}?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`;
  for (let i = 0; i < tries; i++) {
    const res = await fetchImpl(url, { headers: { 'user-agent': UA } });
    if (res.ok) {
      const body = await res.json();
      if (!body.error) return body;
      if (body.error.code !== 'ratelimited') throw new Error(`Wikipedia: ${body.error.info}`);
    } else if (res.status !== 429 && res.status < 500) {
      throw new Error(`Wikipedia HTTP ${res.status}`);
    }
    await sleep(2000 * 2 ** i); // 2s, 4s, 8s ... on rate limits and server errors
  }
  throw new Error('Wikipedia kept rate-limiting; try again later');
}

export function metroTitle(m) {
  return TITLE_OVERRIDES[m.id] ?? `${m.primary_city}, ${STATES[m.state] ?? m.state}`;
}

async function center(m) {
  const body = await wiki({ action: 'query', prop: 'coordinates', titles: metroTitle(m), redirects: '1' });
  const c = body.query?.pages?.[0]?.coordinates?.[0];
  if (!c) throw new Error(`no coordinates for ${metroTitle(m)}`);
  return { lat: c.lat, lng: c.lon };
}

// Points to search around: the center, then rings of 6 points every ~8 km.
export function searchPoints(c, rings) {
  const pts = [c];
  for (let r = 1; r <= rings; r++) {
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k;
      const d = 8000 * r;
      pts.push({ lat: c.lat + (d * Math.cos(a)) / 111320, lng: c.lng + (d * Math.sin(a)) / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
    }
  }
  return pts;
}

export async function research(m, { lat, lng, rings = 1, log = () => {} } = {}) {
  const c = lat != null ? { lat: Number(lat), lng: Number(lng) } : await center(m);
  const places = new Map();
  for (const p of searchPoints(c, rings)) {
    const body = await wiki({ action: 'query', list: 'geosearch', gscoord: `${p.lat}|${p.lng}`, gsradius: '10000', gslimit: '500' });
    for (const g of body.query?.geosearch ?? []) {
      if (!SKIP.test(g.title)) places.set(g.pageid, { pageid: g.pageid, title: g.title, lat: g.lat, lng: g.lon });
    }
    log(`geosearch ${p.lat.toFixed(3)},${p.lng.toFixed(3)}: ${places.size} places so far`);
    await sleep(1000);
  }
  const ids = [...places.keys()];
  for (let i = 0; i < ids.length; i += 20) {
    const body = await wiki({
      action: 'query', prop: 'extracts|info', exintro: '1', explaintext: '1', exlimit: '20', inprop: 'url',
      pageids: ids.slice(i, i + 20).join('|'),
    });
    for (const pg of body.query?.pages ?? []) {
      const p = places.get(pg.pageid);
      if (p) Object.assign(p, { extract: (pg.extract ?? '').trim().slice(0, 1500), url: pg.fullurl });
    }
    log(`summaries ${Math.min(i + 20, ids.length)}/${ids.length}`);
    await sleep(1000);
  }
  return {
    metro_id: m.id, center: c, collected_at: new Date().toISOString(),
    source: 'Wikipedia (CC BY-SA 4.0); keep each place url as its citation',
    places: [...places.values()].filter((p) => p.extract),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  const metros = JSON.parse(readFileSync(join(root, 'catalog/metros.json'), 'utf8')).metros;
  const m = metros.find((x) => x.id === args.metro);
  if (!m) { console.error('usage: node engine/research.mjs --metro=<id from catalog/metros.json>'); process.exit(2); }
  const out = join(root, '.cache/research', `${m.id}.json`);
  if (existsSync(out) && !('refresh' in args)) { console.error(`${out} exists; pass --refresh to collect again`); process.exit(0); }
  const data = await research(m, { lat: args.lat, lng: args.lng, rings: Number(args.rings ?? 1), log: (s) => console.error(s) });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(data, null, 1));
  console.error(`${data.places.length} places with summaries -> ${out}`);
}
