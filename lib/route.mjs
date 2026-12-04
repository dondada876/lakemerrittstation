// Turns a pile of researched places into a drivable or walkable loop. No network, no dependencies.
import { metersBetween } from './station.mjs';

// Defaults per mode: how many stops, how far apart, how big each trigger circle is.
export const MODE_RULES = {
  drive: { stops: 10, minSpacing: 600, radius: 150, maxFromStart: 15000, kmh: 30, dwellMin: 4 },
  walk: { stops: 8, minSpacing: 150, radius: 50, maxFromStart: 1300, kmh: 4.5, dwellMin: 3 },
};

const slugify = (s) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'stop';

// Score a place for a theme: keyword hits in its title and summary, plus a little for having a summary at all.
export function themeScore(place, keywords = []) {
  const text = `${place.title} ${place.extract ?? ''}`.toLowerCase();
  let score = place.extract ? 1 : 0;
  for (const k of keywords) if (text.includes(k)) score += place.title.toLowerCase().includes(k) ? 3 : 1;
  return score;
}

// Pages with coordinates that are not places a tour can stop at.
const US_STATE = '(Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)';
// Pages with coordinates that are not places a tour can stop at: districts, the city page itself,
// and "Neighborhood, City, State" pages whose single point says little about where to go.
export const NOT_A_STOP = new RegExp(
  `(congressional district|assembly district|senate district|school district|census|zip code|^list of|\\(disambiguation\\)|metropolitan area|^[^,]+, ${US_STATE}$|, [^,]+, ${US_STATE}$)`,
  'i',
);

// Best-scoring places, keeping them far enough apart that trigger circles never overlap.
export function pickStops(places, { start, count, minSpacing, maxFromStart, keywords = [], exclude = new Set() }) {
  const ranked = places
    .filter((p) => !exclude.has(p.pageid ?? p.title) && !NOT_A_STOP.test(p.title) && metersBetween(start, p) <= maxFromStart)
    .map((p) => ({ ...p, score: themeScore(p, keywords) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const chosen = [];
  for (const p of ranked) {
    if (chosen.length >= count) break;
    if (metersBetween(start, p) < minSpacing) continue;
    if (chosen.every((c) => metersBetween(c, p) >= minSpacing)) chosen.push(p);
  }
  return chosen;
}

// Nearest-neighbour loop from the start, then 2-opt to remove crossings. Good enough for 10-20 stops.
export function orderLoop(start, stops) {
  const left = [...stops];
  const route = [];
  let at = start;
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (metersBetween(at, left[i]) < metersBetween(at, left[bi])) bi = i;
    at = left.splice(bi, 1)[0];
    route.push(at);
  }
  const path = [start, ...route, start];
  const len = (p) => p.slice(1).reduce((m, s, i) => m + metersBetween(p[i], s), 0);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < path.length - 2; i++) {
      for (let j = i + 1; j < path.length - 1; j++) {
        const next = [...path.slice(0, i), ...path.slice(i, j + 1).reverse(), ...path.slice(j + 1)];
        if (len(next) + 1 < len(path)) { path.splice(0, path.length, ...next); improved = true; }
      }
    }
  }
  return path.slice(1, -1);
}

// "Altenheim (Oakland, California)" -> "Altenheim"
export const displayName = (title) => title.replace(/\s*\([^)]*\)\s*$/, '');

// A tour file in the same shape as tours/*.json, ready for checkTour and to-sql.
export function buildTour({ id, station_id, title, mode, tier, start, places, sources = [], config = {} }) {
  const rules = MODE_RULES[mode];
  const ordered = orderLoop(start, places);
  const seen = new Set(['start', 'end']);
  const stops = [
    { seq: 1, slug: 'start', name: start.name, kind: 'start', lat: start.lat, lng: start.lng, trigger_radius_m: rules.radius },
    ...ordered.map((p, i) => {
      let slug = slugify(p.title);
      while (seen.has(slug)) slug += '-2';
      seen.add(slug);
      return {
        seq: i + 2, slug, name: displayName(p.title), kind: 'stop', lat: p.lat, lng: p.lng,
        trigger_radius_m: rules.radius, source_url: p.url,
      };
    }),
    { seq: ordered.length + 2, slug: 'end', name: start.name, kind: 'end', lat: start.lat, lng: start.lng, trigger_radius_m: rules.radius },
  ];
  let meters = 0;
  for (let i = 1; i < stops.length; i++) meters += metersBetween(stops[i - 1], stops[i]);
  // Road distance runs about 1.3x straight-line in a city grid.
  const est_minutes = Math.round(((meters * 1.3) / 1000 / rules.kmh) * 60 + ordered.length * rules.dwellMin);
  return { id, station_id, title, mode, tier, status: 'draft', est_minutes, config: { ...config, sources }, stops };
}
