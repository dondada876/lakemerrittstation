// Live check of the BWOOPS trains layer on the Lake Merritt map (spec lms-map-trains, AC-T.7 and AC-T.8).
//   node tests/trains-live.js [screenshot.png]
// Serves map/ from disk under a stand-in address with the real Content-Security-Policy from map/_headers, so the
// browser enforces it; talks to the live positioning.bwoops.com and Supabase. Exits 1 on any failure.
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const DIR = path.join(__dirname, "..", "map");
const ORIGIN = "https://map.lms.test";
const CSP = fs.readFileSync(path.join(DIR, "_headers"), "utf8").match(/Content-Security-Policy:\s*(.+)/)[1].trim();
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
const results = []; const ok = (name, pass, detail = "") => results.push({ name, pass: !!pass, detail });

(async () => {
  const b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: process.argv[2] ? 2 : 1 });
  await ctx.route(ORIGIN + "/**", (route) => {
    let p = new URL(route.request().url()).pathname.replace(/^\//, "") || "index.html";
    const f = path.join(DIR, p);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "not found" });
    const headers = { "content-type": TYPES[path.extname(f)] || "application/octet-stream" };
    if (p.endsWith(".html")) headers["content-security-policy"] = CSP;
    return route.fulfill({ status: 200, headers, body: fs.readFileSync(f) });
  });
  const page = await ctx.newPage();
  const errors = [], csp = [], apiCalls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text()); });
  page.on("request", (r) => { if (r.url().startsWith("https://positioning.bwoops.com/")) apiCalls.push({ t: Date.now(), url: r.url() }); });

  await page.goto(ORIGIN + "/index.html", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.setViewportSize({ width: 1280, height: 860 });
  // Lake Merritt and the Oakland BART stations
  await page.evaluate(() => window.LMSTrains && window.LMSTrains.last && 0);
  let s = null;
  for (let i = 0; i < 40; i++) {
    s = await page.evaluate(() => window.LMSTrains && window.LMSTrains.last ? window.LMSTrains.last._state() : null);
    if (s && s.markers > 0 && s.lines > 0) break;
    await page.waitForTimeout(500);
  }
  ok("layer attached", !!s);
  ok("BART lines and stations drawn", s && s.lines >= 50, `${s && s.lines} line and station shapes`);
  ok("live trains drawn", s && s.markers > 0, `${s && s.markers} trains`);
  ok("train arrows in the page", (await page.locator(".bart-train").count()) > 0);
  ok("calls go to the positioning API", apiCalls.some((c) => c.url.endsWith("/v1/snapshot")) && apiCalls.some((c) => c.url.endsWith("/v1/network")));
  ok("no CSP violations", csp.length === 0, csp[0] || "");
  ok("no script errors", errors.length === 0, errors[0] || "");
  ok("attribution names BWOOPS and BART", /BWOOPS.*BART/.test(await page.locator(".leaflet-control-attribution").innerText()));

  // A popup says the position is estimated
  await page.evaluate(() => {
    const m = window.LMSTrains.last.trains.getLayers()[0];
    if (m) { m._map.setView(m.getLatLng(), 14); m.openPopup(); }
  });
  await page.waitForTimeout(800);
  const popup = await page.locator(".leaflet-popup-content").first().innerText().catch(() => "");
  ok("train popup says estimated", /estimated/i.test(popup) && /line/i.test(popup), popup.replace(/\s+/g, " ").slice(0, 120));

  // Animation moves trains between polls (at least one moving train changes position within 2 s)
  const before = await page.evaluate(() => window.LMSTrains.last.trains.getLayers().map((m) => m.getLatLng()).map((l) => [l.lat, l.lng]));
  await page.waitForTimeout(2000);
  const after = await page.evaluate(() => window.LMSTrains.last.trains.getLayers().map((m) => m.getLatLng()).map((l) => [l.lat, l.lng]));
  const moved = before.filter((p, i) => after[i] && (Math.abs(p[0] - after[i][0]) + Math.abs(p[1] - after[i][1])) > 1e-6).length;
  ok("trains move smoothly between polls", moved > 0, `${moved} of ${before.length} moved in 2 s`);

  if (process.argv[2]) {
    await page.evaluate(() => { const map = window.LMSTrains.last.trains._map; map.closePopup(); map.setView([37.8045, -122.262], 14); });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: process.argv[2] });
  }

  // AC-T.8: turning the trains layer off stops requests
  await page.locator(".leaflet-control-layers label", { hasText: "BART trains" }).locator("input").uncheck();
  const offAt = Date.now();
  await page.waitForTimeout(12000);
  const afterOff = apiCalls.filter((c) => c.t > offAt + 300).length;
  ok("no API calls while the trains layer is off", afterOff === 0, `${afterOff} calls in 12 s`);
  await page.locator(".leaflet-control-layers label", { hasText: "BART trains" }).locator("input").check();
  await page.waitForTimeout(1500);
  ok("turning it back on resumes", apiCalls.filter((c) => c.t > offAt + 12000).length > 0);

  await b.close();
  for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  (" + r.detail + ")" : ""}`);
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
