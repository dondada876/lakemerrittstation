// Station and tour checks shared by tools and tests. No dependencies.

const EARTH_M = 6371008.8;
const ID = /^[a-z0-9-]{2,64}$/;
const STOP_KINDS = new Set(['start', 'stop', 'drive_by', 'end']);
const MODES = new Set(['drive', 'walk', 'bike', 'transit']);
const TIERS = new Set(['free', 'audio', 'ai_guide', 'fsd', 'hosted']);

export function metersBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(h));
}

// Straight-line length of the route. Road distance is longer; use it only as a floor.
export function routeMeters(stops) {
  let m = 0;
  for (let i = 1; i < stops.length; i++) m += metersBetween(stops[i - 1], stops[i]);
  return m;
}

// The stop whose trigger circle the position is inside, nearest first; null when none.
export function stopAt(stops, position) {
  let best = null;
  for (const s of stops) {
    const d = metersBetween(s, position);
    if (d <= s.trigger_radius_m && (!best || d < best.d)) best = { stop: s, d };
  }
  return best ? best.stop : null;
}

const validPoint = (p) =>
  p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 &&
  !(p.lat === 0 && p.lng === 0);

export function checkStation(st) {
  const errors = [];
  if (!ID.test(st.id ?? '')) errors.push(`station id "${st.id}" must be lowercase letters, digits and dashes`);
  if (!st.name) errors.push('station needs a name');
  if (!validPoint(st.center)) errors.push('station center needs a real lat/lng');
  if (!(st.radius_m >= 200 && st.radius_m <= 50000)) errors.push('radius_m must be 200 to 50,000');
  if (st.pickup && !validPoint(st.pickup)) errors.push('pickup needs a real lat/lng');
  return errors;
}

export function checkTour(tour, stations = []) {
  const errors = [];
  if (!ID.test(tour.id ?? '')) errors.push(`tour id "${tour.id}" must be lowercase letters, digits and dashes`);
  if (!stations.some((s) => s.id === tour.station_id)) errors.push(`tour ${tour.id}: unknown station "${tour.station_id}"`);
  if (!MODES.has(tour.mode)) errors.push(`tour ${tour.id}: mode must be one of ${[...MODES].join(', ')}`);
  if (!TIERS.has(tour.tier)) errors.push(`tour ${tour.id}: tier must be one of ${[...TIERS].join(', ')}`);
  const stops = tour.stops ?? [];
  if (stops.length < 2) errors.push(`tour ${tour.id}: needs at least 2 stops`);
  const slugs = new Set();
  stops.forEach((s, i) => {
    const at = `tour ${tour.id} stop ${i + 1}`;
    if (s.seq !== i + 1) errors.push(`${at}: seq should be ${i + 1}, is ${s.seq}`);
    if (!ID.test(s.slug ?? '')) errors.push(`${at}: bad slug "${s.slug}"`);
    if (slugs.has(s.slug)) errors.push(`${at}: slug "${s.slug}" used twice`);
    slugs.add(s.slug);
    if (!STOP_KINDS.has(s.kind)) errors.push(`${at}: kind must be one of ${[...STOP_KINDS].join(', ')}`);
    if (!validPoint(s)) errors.push(`${at}: needs a real lat/lng`);
    if (!(s.trigger_radius_m >= 25 && s.trigger_radius_m <= 2000)) errors.push(`${at}: trigger_radius_m must be 25 to 2,000`);
    if (s.sponsored && !s.business_id) errors.push(`${at}: a sponsored stop must name its business`);
  });
  if (stops.length && stops[0].kind !== 'start') errors.push(`tour ${tour.id}: first stop must be the start`);
  if (stops.length && stops.at(-1).kind !== 'end') errors.push(`tour ${tour.id}: last stop must be the end`);
  // Trigger circles that overlap make two stops talk over each other.
  for (let i = 1; i < stops.length - 1; i++) {
    for (let j = i + 1; j < stops.length - 1; j++) {
      const a = stops[i], b = stops[j];
      if (metersBetween(a, b) < Math.max(a.trigger_radius_m, b.trigger_radius_m)) {
        errors.push(`tour ${tour.id}: stops "${a.slug}" and "${b.slug}" trigger on top of each other`);
      }
    }
  }
  return errors;
}
