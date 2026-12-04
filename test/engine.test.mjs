import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planJobs, jobsSql } from '../engine/plan.mjs';
import { NOT_A_STOP, buildTour, displayName, orderLoop, pickStops } from '../lib/route.mjs';
import { applyScripts, buildRequest, SCRIPT_SCHEMA, MODEL } from '../engine/write.mjs';
import { searchPoints, metroTitle } from '../engine/research.mjs';
import { checkTour, metersBetween, routeMeters } from '../lib/station.mjs';
import { buildSql, load } from '../tools/to-sql.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const metros = read('catalog/metros.json').metros;
const themes = read('catalog/themes.json');
const stations = load('stations');
const tours = load('tours');

test('catalog: 50 metros, 100 drive themes each, 5,000 drive tours with unique ids', () => {
  assert.equal(metros.length, 50);
  assert.equal(new Set(metros.map((m) => m.id)).size, 50);
  assert.equal(themes.drive.reduce((n, t) => n + t.count, 0), 100);
  const jobs = planJobs(metros, themes);
  assert.equal(jobs.filter((j) => j.mode === 'drive').length, 5000);
  assert.equal(new Set(jobs.map((j) => j.id)).size, jobs.length);
  for (const j of jobs) assert.match(j.id, /^[a-z0-9-]{2,80}$/);
  assert.match(jobsSql(jobs.slice(0, 3)), /on conflict \(id\) do nothing/);
});

test('research helpers: titles and search rings', () => {
  assert.equal(metroTitle(metros.find((m) => m.id === 'new-york')), 'New York City');
  assert.equal(metroTitle(metros.find((m) => m.id === 'san-francisco-oakland')), 'San Francisco, California');
  const pts = searchPoints({ lat: 37.8, lng: -122.27 }, 1);
  assert.equal(pts.length, 7);
  for (const p of pts.slice(1)) assert.ok(Math.abs(metersBetween(pts[0], p) - 8000) < 50);
});

const fake = (title, lat, lng, extract = 'A historic landmark park.') => ({ pageid: title, title, lat, lng, extract, url: `https://x/${title}` });
const start = { name: 'Start', lat: 37.8, lng: -122.25 };
const places = [
  fake('North Park', 37.81, -122.25), fake('East Museum', 37.8, -122.237), fake('South Historic House', 37.79, -122.25),
  fake('West Theater', 37.8, -122.263), fake('Too Close Park', 37.8001, -122.2501), fake("California's 9th congressional district", 37.805, -122.24),
];

test('route: picks spaced stops, skips non-places, makes a loop without crossings', () => {
  assert.ok(NOT_A_STOP.test("California's 9th congressional district"));
  assert.ok(NOT_A_STOP.test('Oakland, California'));
  assert.ok(!NOT_A_STOP.test('Pier 39, San Francisco'));
  assert.equal(displayName('Altenheim (Oakland, California)'), 'Altenheim');
  const picks = pickStops(places, { start, count: 10, minSpacing: 600, maxFromStart: 5000, keywords: ['park', 'museum', 'historic', 'theater'] });
  const names = picks.map((p) => p.title);
  assert.ok(!names.includes('Too Close Park'));
  assert.ok(!names.some((n) => n.includes('congressional')));
  assert.equal(picks.length, 4);
  const loop = orderLoop(start, picks);
  // A square visited in order is 4 sides; a crossing would be longer.
  const len = routeMeters([start, ...loop, start]);
  const bad = routeMeters([start, picks[0], picks[2], picks[1], picks[3], start]);
  assert.ok(len <= bad + 1);
  const tour = buildTour({ id: 'x-tour', station_id: 's', title: 'X', mode: 'drive', tier: 'fsd', start, places: picks });
  assert.deepEqual(checkTour(tour, [{ id: 's' }]), []);
  assert.ok(tour.est_minutes > 0);
});

test('write: request asks for JSON matching the schema, answers fold back into the tour', () => {
  const tour = buildTour({ id: 'x-tour', station_id: 's', title: 'X', mode: 'drive', tier: 'fsd', start, places: places.slice(0, 4) });
  const req = buildRequest(tour, { places });
  assert.equal(req.model, MODEL);
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.output_config.format.schema, SCRIPT_SCHEMA);
  assert.match(req.messages[0].content, /A historic landmark park/);
  const mid = tour.stops.slice(1, -1);
  const out = {
    title: 'New title', intro: 'Hello.', outro: 'Bye.',
    stops: mid.map((s, i) => ({ slug: s.slug, keep: i !== 0, script: `About ${s.name}.`, source_urls: [s.source_url] })),
  };
  const done = applyScripts(tour, out);
  assert.equal(done.stops.length, tour.stops.length - 1, 'the dropped stop is gone');
  assert.equal(done.stops[0].script, 'Hello.');
  assert.equal(done.stops.at(-1).script, 'Bye.');
  done.stops.forEach((s, i) => assert.equal(s.seq, i + 1));
  assert.deepEqual(checkTour(done, [{ id: 's' }]), []);
});

test('the Lake Merritt tours: narrated, sourced, and loop from the station', () => {
  const lm = stations.find((s) => s.id === 'lake-merritt');
  const ids = ['lake-merritt-around-the-lake', 'lake-merritt-history', 'lake-merritt-holiday-lights', 'lake-merritt-local',
    'lake-merritt-fsd-oakland', 'lake-merritt-firestorm-1991', 'lake-merritt-loma-prieta-1989'];
  for (const id of ids) {
    const t = tours.find((x) => x.id === id);
    assert.ok(t, id);
    assert.deepEqual(checkTour(t, stations), [], id);
    assert.ok(metersBetween(t.stops[0], lm.center) < 30, `${id} starts at the station`);
    assert.ok(metersBetween(t.stops.at(-1), lm.center) < 30, `${id} ends at the station`);
    for (const s of t.stops) {
      assert.ok(s.script && s.script.length > 20, `${id}/${s.slug} has narration`);
      assert.ok(s.lms_place_id || s.sources.length || s.slug === 'splash-pad-park', `${id}/${s.slug} names a source or is a station-map business`);
    }
    assert.ok(t.config.sources.length >= 1);
  }
});

test('SQL carries narration and station-map links', () => {
  const sql = buildSql(stations, tours);
  assert.match(sql, /lms_place_id, script, notes\) values/);
  assert.match(sql, /'osm:node:9958226497'/);
  assert.match(sql, /Necklace of Lights/);
});

test('clips: a transcript is cut into chapters and matched to the right tour stops', async () => {
  const { windows, matchStops, chapters, termsFor } = await import('../engine/clips.mjs');
  const u = (start, end, transcript) => ({ start, end, transcript });
  const dg = { results: { utterances: [
    u(0, 12, 'Welcome. This film is about stewardship of the lake.'),
    u(12, 31, 'Volunteers pull trash from the water every week.'),
    u(31, 50, 'Out on the bird islands, pelicans and herons nest in the wildlife refuge.'),
    u(50, 64, 'The refuge was the first of its kind.'),
    u(64, 80, 'At night the necklace of lights circles the shore and the lamp posts glow.'),
    u(80, 96, 'Back in 1941 the lights went dark.'),
  ] } };
  const wins = windows(dg, 30);
  assert.equal(wins.length, 3);
  assert.equal(wins[0].start, 0);
  assert.equal(wins[1].end, 64);
  assert.ok(termsFor({ slug: 'cleveland-cascade', name: 'Cleveland Cascade' }).includes('cascade'));
  const clips = matchStops('VID', wins, tours);
  const bird = clips.find((c) => c.tour_id === 'lake-merritt-around-the-lake' && c.slug === 'rotary-nature-center');
  assert.ok(bird, 'the bird islands moment is attached to the nature center stop');
  assert.equal(bird.start, 31);
  assert.match(bird.embed_url, /embed\/VID\?start=31&end=64/);
  const necklace = clips.find((c) => c.tour_id === 'lake-merritt-holiday-lights' && c.slug === 'necklace-of-lights');
  assert.equal(necklace.start, 64);
  const ch = chapters('VID', wins, tours);
  assert.equal(ch.length, 3);
  assert.equal(ch[0].label, null, 'a window about nothing specific gets no label');
});

test('collections: a named landmark list becomes a looped tour from the airport', async () => {
  const { buildCollection } = await import('../engine/collection.mjs');
  const research = { places: [
    { pageid: 1, title: 'Pier', lat: 34.0, lng: -118.49, extract: 'A pier.', url: 'https://x/Pier' },
    { pageid: 2, title: 'Observatory', lat: 34.118, lng: -118.3, extract: 'An observatory.', url: 'https://x/Obs' },
    { pageid: 3, title: 'Tower', lat: 34.051, lng: -118.254, extract: 'A tower.', url: 'https://x/Tower' },
  ] };
  const spec = { id: 'la-test', metro_id: 'los-angeles', title: 'T', mode: 'drive', tier: 'fsd',
    start: { name: 'Airport', lat: 33.9416, lng: -118.4085 }, seeds: ['Pier', 'Observatory', 'Tower'], config: {} };
  const { tour, notFound } = await buildCollection(spec, research);
  assert.deepEqual(notFound, []);
  assert.equal(tour.stops.length, 5);
  assert.deepEqual(checkTour(tour, [{ id: 'los-angeles' }]), []);
  assert.equal(tour.config.sources.length, 3);
});

test('every station supports disaster relief and the community fund; disaster tours give 40-50%', () => {
  for (const s of stations) assert.deepEqual(s.supports, ['disaster-relief', 'lms-community'], s.id);
  for (const t of tours.filter((x) => x.config?.collection === 'disasters')) {
    const share = t.config.support_shares?.['disaster-relief'];
    assert.ok(share >= 40 && share <= 50, `${t.id} gives ${share}%`);
  }
});
