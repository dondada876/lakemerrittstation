// Smoke test for lakemerrittstation.com.
//   node tests/smoke.js https://lakemerrittstation.com            (the live site)
//   node tests/smoke.js https://lakemerrittstation.com site-update (live site with site-update/ files swapped in, before deploying)
// Exits 1 if any check fails. Needs Playwright (Chromium).
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const BASE = (process.argv[2] || 'https://lakemerrittstation.com').replace(/\/$/, ''), OVERLAY = process.argv[3];
const FAKE = ['Page List 1', '>Home 1<', 'Hongkong Garden', 'Leslie Alexander', 'Food Points in London', '555-0123', 'massager to saller',
  'loging for chat', 'Mexican Food in Chicago', 'Antonio  Corte Hotel', 'Dr. Frances Sutton', 'Our Happy Clients', 'Positive Reviews'];
const results = []; const ok = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail });
(async () => {
  const b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
  if (OVERLAY) await ctx.route(BASE + '/**', async route => {
    const u = new URL(route.request().url()); let p = decodeURIComponent(u.pathname).replace(/^\//, '');
    if (p === '' || p.endsWith('/')) p += 'index.html'; if (!p.includes('.')) p += '.html';
    const f = path.join(OVERLAY, p);
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(f),
      contentType: p.endsWith('.json') ? 'application/json' : p.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    return route.continue();
  });
  const page = await ctx.newPage(); let errors = []; page.on('pageerror', e => errors.push(e.message));
  async function visit(p, wait = 1500) { errors = []; const r = await page.goto(BASE + p, { waitUntil: 'networkidle', timeout: 90000 }); await page.waitForTimeout(wait); return r ? r.status() : 0; }
  const pages = ['/', '/index-2.html', '/index-3.html', '/restaurant.html', '/doctor.html', '/hotel.html', '/shopping.html',
    '/museum.html', '/fitness.html', '/beauty.html', '/music.html', '/event.html', '/traveling.html', '/listing-map.html'];
  for (const p of pages) {
    const st = await visit(p); const html = await page.content();
    ok(`${p} loads`, st === 200 && errors.length === 0, `HTTP ${st}${errors.length ? ', JS error: ' + errors[0] : ''}`);
    const fake = FAKE.filter(s => html.includes(s)); ok(`${p} has no template filler`, !fake.length, fake.join(', '));
    if (!['/', '/index-2.html'].includes(p)) {
      const n = await page.$$eval('.vs-listing', els => els.filter(e => /Verified open|Likely open|Posts events/.test(e.textContent)).length);
      if (p !== '/index-2.html' && p !== '/') ok(`${p} shows verified cards`, n >= 6, `${n} verified cards`);
    }
    const zeros = await page.$$eval('.media-counter h2, .counter-number', els => els.filter(e => /^0+\s*K?\+?$/.test(e.textContent.trim())).length).catch(() => 0);
    ok(`${p} counters show real numbers`, zeros === 0, `${zeros} counters stuck at 00`);
  }
  await visit('/demo/lake-guide/listing?category=all&q=thai&page=1&limit=24', 2500);
  ok('directory ready', await page.evaluate(() => document.documentElement.dataset.directoryStatus) === 'ready');
  const thai = await page.$$eval('.vs-listing', els => els.filter(e => /Verified open|Likely open/.test(e.textContent)).length);
  ok('directory search "thai" returns verified places', thai >= 5, `${thai} cards`);
  await visit('/business-details?id=osm%3Anode%3A13969268632', 2000);
  ok('business detail page ready', await page.evaluate(() => document.documentElement.dataset.businessStatus) === 'ready');
  ok('business detail shows open status', /Verified open|Likely open/i.test(await page.textContent('body')));
  const cat = await page.evaluate(async () => { try { const r = await fetch('/directory-data/catalog-v2.json'); return r.ok ? (await r.json()).length : 0; } catch (e) { return 0; } });
  ok('verified catalog loads', cat >= 1500, `${cat} places`);
  await visit('/', 1000);
  const links = await page.$$eval('.main-menu .mega-menu-wrap a[href]', as => [...new Set(as.map(a => a.href))]);
  ok('Guide menu present', links.length >= 20, `${links.length} links`);
  for (const href of links) {
    if (!href.startsWith(BASE)) continue;
    const r = await page.request.get(href.split('#')[0]).catch(() => null);
    const st = r ? r.status() : 0; if (st >= 400 || !st) ok(`menu link ${href.replace(BASE, '')}`, false, `HTTP ${st}`);
  }
  await b.close();
  const failed = results.filter(r => !r.pass);
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  (' + r.detail + ')' : ''}`);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})();
