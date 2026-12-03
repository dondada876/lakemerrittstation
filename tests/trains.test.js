// node --test tests/trains.test.js
// Unit tests for the BWOOPS trains layer (spec: asi360-projects specs/platform/lms-map-trains).
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../map/trains.js");

const feature = (frames) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: frames[0].coordinate }, frames });
const snap = (extra = {}) => ({ schema_version: 1, computed_epoch: 1000, valid_until: 1010, feed_state: "live", trains: { type: "FeatureCollection", features: [] }, ...extra });

test("AC-T.1 position blends between frames and clamps at the ends", () => {
  const f = feature([
    { offset: 0, coordinate: [-122.0, 37.0], bearing: 90 },
    { offset: 10, coordinate: [-121.0, 38.0], bearing: 90 },
  ]);
  assert.deepEqual(T.frameAt(f, 5).coordinate, [-121.5, 37.5]);
  assert.deepEqual(T.frameAt(f, -3).coordinate, [-122.0, 37.0]);
  assert.deepEqual(T.frameAt(f, 99).coordinate, [-121.0, 38.0]);
});

test("AC-T.1 uses the two frames around t, not the first and last", () => {
  const f = feature([
    { offset: 0, coordinate: [0, 0], bearing: 0 },
    { offset: 1, coordinate: [1, 0], bearing: 0 },
    { offset: 2, coordinate: [1, 1], bearing: 0 },
  ]);
  assert.deepEqual(T.frameAt(f, 1.5).coordinate, [1, 0.5]);
});

test("a train without frames stays at its point", () => {
  const f = { geometry: { type: "Point", coordinates: [-122.2, 37.8] }, properties: { bearing: 45 } };
  const p = T.frameAt(f, 4);
  assert.deepEqual(p.coordinate, [-122.2, 37.8]);
  assert.equal(p.bearing, 45);
});

test("AC-T.2 bearing blends the short way round", () => {
  const f = feature([
    { offset: 0, coordinate: [0, 0], bearing: 350 },
    { offset: 2, coordinate: [0, 0], bearing: 10 },
  ]);
  assert.equal(Math.round(T.frameAt(f, 1).bearing), 0);
  assert.equal(Math.round(T.frameAt(f, 0.5).bearing), 355);
  assert.equal(T.lerpBearing(10, 350, 0.5), 0);
});

test("AC-T.3 live, stale and unavailable by age past valid_until", () => {
  const s = snap();
  assert.equal(T.state(s, 1005), "live");
  assert.equal(T.state(s, 1030), "live");
  assert.equal(T.state(s, 1031), "stale");
  assert.equal(T.state(s, 1130), "stale");
  assert.equal(T.state(s, 1131), "unavailable");
  assert.equal(T.state(null, 1000), "unavailable");
});

test("AC-T.4 rejects snapshots with the wrong shape", () => {
  assert.equal(T.valid(snap()), true);
  assert.equal(T.valid(snap({ schema_version: 2 })), false);
  assert.equal(T.valid(snap({ trains: null })), false);
  assert.equal(T.valid(snap({ trains: { type: "FeatureCollection" } })), false);
  assert.equal(T.valid(snap({ computed_epoch: "x" })), false);
  assert.equal(T.valid("nope"), false);
});

test("AC-T.5 a device clock that is far off uses time since the snapshot arrived", () => {
  const s = snap();
  assert.equal(T.secondsInto(s, 1004, 1000), 4); // clock fine: now - computed
  assert.equal(T.secondsInto(s, 9999, 9997), 2); // clock hours off: now - received
  assert.equal(T.secondsInto(s, -500, -503), 3);
});

test("AC-T.5 a far-off clock does not make a fresh snapshot look stale", () => {
  const s = snap();
  assert.equal(T.stateAt(s, 99999, 99998), "live");
  assert.equal(T.stateAt(s, 99999, 99999 - 40), "stale");
});

test("AC-T.6 popup escapes text and says the position is estimated", () => {
  const html = T.popupHtml({
    line: "Yellow", color: "#FFFF33", destination: "<script>x</script>", next: "19th St Oakland",
    etaMinutes: 2, delay: 120, cars: 10, position_kind: "schedule_estimate",
  });
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.match(html, /estimated/i);
  assert.match(html, /19th St Oakland/);
  assert.match(html, /2 min/);
  assert.match(html, /2 min late/);
  assert.match(html, /10 cars/);
});

test("popup handles missing fields and on-time trains", () => {
  const html = T.popupHtml({ line: "Blue", delay: 0 });
  assert.match(html, /On time/);
  assert.ok(!html.includes("undefined"));
  assert.ok(!html.includes("null"));
});

test("one route per line is drawn, not both directions", () => {
  const routes = { features: [
    { properties: { line: "Yellow", route: "1" }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } },
    { properties: { line: "Yellow", route: "2" }, geometry: { type: "LineString", coordinates: [[1, 1], [0, 0]] } },
    { properties: { line: "Blue", route: "11" }, geometry: { type: "LineString", coordinates: [[0, 1], [1, 0]] } },
  ] };
  assert.deepEqual(T.routesToDraw(routes).map((r) => r.properties.route), ["1", "11"]);
});

test("colours from the API are only used when they are plain hex colours", () => {
  assert.equal(T.safeColor("#FFFF33"), "#FFFF33");
  assert.equal(T.safeColor("red;background:url(x)"), "#5a6b78");
  assert.equal(T.safeColor(undefined), "#5a6b78");
});
