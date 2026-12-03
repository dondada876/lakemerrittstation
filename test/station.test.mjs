import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStation, checkTour, metersBetween, routeMeters, stopAt } from '../lib/station.mjs';
import { buildSql, load } from '../tools/to-sql.mjs';

const stations = load('stations');
const tours = load('tours');

test('every station config passes its checks', () => {
  assert.ok(stations.some((s) => s.id === 'lake-merritt' && s.core), 'Lake Merritt Station is the core station');
  for (const s of stations) assert.deepEqual(checkStation(s), [], s.id);
});

test('every tour passes its checks', () => {
  assert.ok(tours.length >= 1);
  for (const t of tours) assert.deepEqual(checkTour(t, stations), [], t.id);
});

test('SF FSD tour starts and ends at the SFO pickup and stays in San Francisco', () => {
  const t = tours.find((x) => x.id === 'sf-fsd-v1');
  const sf = stations.find((s) => s.id === 'san-francisco');
  assert.equal(t.stops[0].kind, 'start');
  assert.equal(t.stops.at(-1).kind, 'end');
  assert.ok(metersBetween(t.stops[0], sf.pickup) < 50);
  for (const s of t.stops.slice(1, -1)) {
    assert.ok(metersBetween(s, sf.center) < 15000, `${s.slug} is too far from the station`);
  }
  const km = routeMeters(t.stops) / 1000;
  assert.ok(km > 40 && km < 120, `straight-line loop length ${km.toFixed(1)} km`);
});

test('distance math matches a known pair', () => {
  // Ferry Building to Fort Point is about 7.6 km in a straight line.
  const d = metersBetween({ lat: 37.795549, lng: -122.393475 }, { lat: 37.810959, lng: -122.477754 });
  assert.ok(Math.abs(d - 7600) < 400, String(d));
});

test('stopAt finds the stop whose circle the car is in, and nothing between stops', () => {
  const t = tours.find((x) => x.id === 'sf-fsd-v1');
  const fort = t.stops.find((s) => s.slug === 'fort-point');
  assert.equal(stopAt(t.stops, { lat: fort.lat + 0.0005, lng: fort.lng })?.slug, 'fort-point');
  assert.equal(stopAt(t.stops, { lat: 37.70, lng: -122.30 }), null);
});

test('checks catch broken tours', () => {
  const bad = {
    id: 'bad', station_id: 'nowhere', mode: 'fly', tier: 'free',
    stops: [
      { seq: 1, slug: 'a', kind: 'stop', lat: 0, lng: 0, trigger_radius_m: 10 },
      { seq: 3, slug: 'a', kind: 'stop', lat: 37.8, lng: -122.4, trigger_radius_m: 100, sponsored: true },
    ],
  };
  const errs = checkTour(bad, stations).join('\n');
  for (const want of ['unknown station', 'mode must be', 'seq should be 2', 'used twice', 'real lat/lng', 'trigger_radius_m', 'sponsored stop', 'first stop', 'last stop']) {
    assert.match(errs, new RegExp(want));
  }
});

test('SQL builder escapes quotes and refuses invalid input', () => {
  const st = [{ id: 'x-station', name: "O'Hare's", center: { lat: 1, lng: 1 }, radius_m: 1000 }];
  assert.match(buildSql(st, []), /O''Hare''s/);
  assert.throws(() => buildSql([{ ...st[0], radius_m: 5 }], []), /radius_m/);
});
