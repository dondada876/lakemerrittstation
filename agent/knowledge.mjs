// What the customer service and Q&A agent knows: tours, stations, the disaster library, the churches and the two funds.
// Everything comes from files in this repository, so every answer can name its source. No customer or applicant data
// is ever loaded here; live fund totals come from the database views (see fundStatus) and contain no personal data.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const jsonFiles = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')) : []);

export const FUNDS = {
  'disaster-relief': {
    name: 'Disaster relief fund',
    money_in: 'Disaster tours give 45% of each ticket (each tour can set its own share, 40-50%). Other tours from our stations also give a share, set when the fund\'s partner organization is confirmed. Anyone can also donate directly.',
    who_it_helps: 'Households that lost their home, business or income in a listed disaster: Oakland Hills fire 1991, Loma Prieta earthquake 1989, Palisades Fire 2025, Eaton Fire 2025, Lahaina fire 2023, Camp Fire 2018. More disasters are added as the fund grows.',
    how_to_apply: 'Apply through the relief application (the agent never takes applications in chat). You will be asked which disaster, where you lived or worked, what you lost, and a phone or email. Your details stay private in our database.',
    verification: 'Every applicant is verified before any payment: a FEMA registration, an insurance claim, an address inside the official damage area, a referral from a partner organization, or documents reviewed by our team.',
    payouts: 'Paid only to verified households, up to the per-household cap set for each disaster. The agent cannot promise eligibility, amounts or dates.',
    stories: 'We tell a survivor\'s story on a tour only if they say yes on their application.',
  },
  'church-fund': {
    name: 'Church fund',
    money_in: 'Church tours give 45% of each ticket to the churches on the route, split equally, or all of it to the one church the rider picks at checkout. Anyone can also give to a single church directly.',
    who_it_helps: 'Open churches on our church tours, including churches that lost their building and are still worshipping elsewhere. Churches that have closed or were demolished appear on tours for their story but do not receive money.',
    how_to_apply: 'A church joins by enrolling as a partner (a pastor or administrator contacts us; the agent hands this to the team). Until it enrolls, the money its tours earn is held for it.',
    verification: 'A church is paid only after it enrolls as a partner with a payout account in its own name.',
    payouts: 'The goal for each church is a reserve of about a year of what it says it needs each month, so it can stand on its own.',
    stories: 'Church stories come from public history and from what each church chooses to share.',
  },
};

export function loadKnowledge(dir = root) {
  const tours = jsonFiles(join(dir, 'tours')).map((f) => readJson(join(dir, 'tours', f)));
  const stations = jsonFiles(join(dir, 'stations')).map((f) => readJson(join(dir, 'stations', f)));
  const disasters = existsSync(join(dir, 'catalog/collections/disasters.json')) ? readJson(join(dir, 'catalog/collections/disasters.json')).events : [];
  const churchSpec = existsSync(join(dir, 'catalog/collections/churches.json')) ? readJson(join(dir, 'catalog/collections/churches.json')) : { events: [] };
  const churches = churchSpec.events.filter((e) => e.kind === 'oakland_church');
  const library = {};
  const libDir = join(dir, 'library');
  if (existsSync(libDir)) {
    for (const id of readdirSync(libDir)) {
      const ds = join(libDir, id, 'dataset.json');
      if (!existsSync(ds)) continue;
      const w = join(libDir, id, 'writing.json');
      library[id] = { dataset: readJson(ds), writing: existsSync(w) ? readJson(w) : null };
    }
  }
  return { tours, stations, disasters, churches, library, docs: buildDocs({ tours, stations, disasters, churches, library }) };
}

// Passages the search tool ranks: one per tour, stop, disaster phase section, church and fund.
export function buildDocs({ tours, stations, disasters, churches, library }) {
  const docs = [];
  for (const t of tours) {
    const stops = t.stops.filter((s) => s.kind !== 'start' && s.kind !== 'end');
    docs.push({ id: `tour:${t.id}`, type: 'tour', title: t.title,
      text: `${t.title}. A ${t.mode} tour of about ${t.est_minutes} minutes from ${t.stops[0]?.name}. Stops: ${stops.map((s) => s.name).join('; ')}. ${t.stops[0]?.script ?? ''}`,
      sources: t.config?.sources ?? [] });
    for (const s of stops) {
      if (s.script) docs.push({ id: `stop:${t.id}/${s.slug}`, type: 'stop', title: `${s.name} (${t.title})`, text: s.script, sources: s.sources ?? [] });
    }
  }
  for (const st of stations) {
    docs.push({ id: `station:${st.id}`, type: 'station', title: st.name,
      text: `${st.name} (${st.status}). Tours start and end here. Every tour supports: ${(st.supports ?? []).join(', ')}.`, sources: [] });
  }
  for (const ev of disasters) {
    const lib = library[ev.id];
    if (lib?.writing) docs.push({ id: `disaster:${ev.id}/recap`, type: 'disaster', title: `${ev.name} (${ev.year})`, text: lib.writing.recap, sources: [lib.dataset.article.url] });
    else if (lib) docs.push({ id: `disaster:${ev.id}/overview`, type: 'disaster', title: `${ev.name} (${ev.year})`, text: lib.dataset.overview, sources: [lib.dataset.article.url] });
    for (const [phase, secs] of Object.entries(lib?.dataset.phases ?? {})) {
      for (const s of secs) docs.push({ id: `disaster:${ev.id}/${phase}/${s.heading}`, type: 'disaster', title: `${ev.name}: ${s.heading} (${phase})`, text: s.text, sources: [s.source_url] });
    }
  }
  for (const c of churches) {
    docs.push({ id: `church:${c.id}`, type: 'church', title: c.name,
      text: `${c.name}, ${c.denomination ?? ''} church${c.founded_year ? ` founded ${c.founded_year}` : ''}, ${c.address ?? c.place}. Status: ${c.status ?? 'active'}.`, sources: [] });
  }
  for (const [id, f] of Object.entries(FUNDS)) {
    docs.push({ id: `fund:${id}`, type: 'fund', title: f.name, text: Object.values(f).join(' '), sources: [] });
  }
  return docs;
}

const tokens = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2);

// Small BM25 over the passages: enough for a few thousand documents with no dependencies.
export function search(docs, query, { type, limit = 5 } = {}) {
  const pool = type ? docs.filter((d) => d.type === type) : docs;
  const q = [...new Set(tokens(query))];
  if (!q.length) return [];
  const toks = pool.map((d) => tokens(`${d.title} ${d.title} ${d.text}`));
  const avg = toks.reduce((a, t) => a + t.length, 0) / (toks.length || 1);
  const df = Object.fromEntries(q.map((w) => [w, toks.filter((t) => t.includes(w)).length]));
  const scored = pool.map((d, i) => {
    const t = toks[i];
    let s = 0;
    for (const w of q) {
      const f = t.filter((x) => x === w).length;
      if (!f) continue;
      const idf = Math.log(1 + (pool.length - df[w] + 0.5) / (df[w] + 0.5));
      s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * t.length / avg));
    }
    return { d, s };
  });
  return scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map(({ d, s }) => ({ ...d, score: Number(s.toFixed(2)) }));
}

// Live totals from the database views (no personal data). Needs SUPABASE_URL and a key with read access to the views.
export async function fundStatus(fund, { env = process.env, fetchImpl = fetch } = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_KEY) return { connected: false, note: 'Live fund totals are not connected yet.' };
  const view = fund === 'church-fund' ? 'v_church_fund?select=id,name,status,raised_cents,paid_out_cents,months_covered' : 'v_relief_fund?select=*';
  const res = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/${view}`, {
    headers: { apikey: env.SUPABASE_KEY, authorization: `Bearer ${env.SUPABASE_KEY}`, 'accept-profile': 'station_network' },
  });
  if (!res.ok) return { connected: false, note: `Fund totals unavailable (HTTP ${res.status}).` };
  return { connected: true, rows: await res.json() };
}
