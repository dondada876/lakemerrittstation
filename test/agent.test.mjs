import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadKnowledge, search, fundStatus } from '../agent/knowledge.mjs';
import { handle, makeHandlers, TOOLS } from '../agent/mcp-server.mjs';
import { buildDataset, phaseOfClip, phaseOfHeading, splitArticle } from '../engine/library.mjs';

const root = join(import.meta.dirname, '..');
const k = loadKnowledge();

test('library: headings and clips sort into before, start, during, end and recovery', () => {
  assert.equal(phaseOfHeading('Background'), 'before');
  assert.equal(phaseOfHeading('Origins'), 'start');
  assert.equal(phaseOfHeading('Firefighting response and difficulties'), 'during');
  assert.equal(phaseOfHeading('Aftermath'), 'end');
  assert.equal(phaseOfHeading('Rebuilding'), 'recovery');
  assert.equal(phaseOfClip('Paradise five years later: rebuilding'), 'recovery');
  assert.equal(phaseOfClip('Evidence recovered as investigators search'), 'overview');
  assert.equal(phaseOfClip('DAY AFTER FIRE FOOTAGE'), 'end');
  assert.equal(phaseOfClip('Maui wildfire escape'), 'during');
  const text = 'Lead.\n\n== Background ==\nWind.\n\n== Response ==\nCrews.\n\n=== Rebuilding ===\nHomes.\n\n== References ==\nx';
  const { lead, sections } = splitArticle(text, 'u');
  assert.equal(lead, 'Lead.');
  assert.deepEqual(sections.map((s) => [s.heading, s.phase]), [['Background', 'before'], ['Response', 'during'], ['Response / Rebuilding', 'recovery']]);
  const ds = buildDataset({ id: 'x', name: 'X' }, { title: 'X', url: 'u', text }, [{ video_id: 'v', title: 'X rebuild' }]);
  assert.equal(ds.clips.recovery[0].video_id, 'v');
});

test('library: every disaster has a dataset; Oakland 1991 is fully written with real clip ids', () => {
  for (const ev of k.disasters) assert.ok(k.library[ev.id], ev.id);
  const { dataset, writing } = k.library['oakland-hills-1991'];
  const ids = new Set(Object.values(dataset.clips).flat().map((c) => c.video_id));
  for (const ch of writing.documentary.chapters) for (const id of ch.clip_ids) assert.ok(ids.has(id), id);
  assert.deepEqual([...new Set(writing.documentary.chapters.map((c) => c.phase))], ['before', 'start', 'during', 'end', 'recovery']);
  assert.ok(writing.treatise.sections.every((s) => s.source_urls.length));
});

test('church tour: every church stop is sourced, in the collection and seeded in the church fund', () => {
  const t = k.tours.find((x) => x.id === 'lake-merritt-save-the-churches');
  const sql = readFileSync(join(root, 'db/migrations/004_church_fund.sql'), 'utf8');
  assert.equal(t.config.support_shares['church-fund'], 45);
  const ids = new Set(k.churches.map((c) => c.id));
  for (const s of t.stops.filter((x) => x.church_id)) {
    assert.ok(s.sources.length, s.slug);
    assert.ok(ids.has(s.church_id), s.church_id);
    assert.ok(sql.includes(`('${s.church_id}',`), `${s.church_id} seeded`);
    assert.ok(s.script.split(/\s+/).length <= 110, s.slug);
  }
  assert.deepEqual(t.config.churches, t.stops.filter((x) => x.church_id).map((x) => x.church_id));
});

test('agent: search finds the right passage', () => {
  assert.match(search(k.docs, 'which church burned in 2023')[0].id, /fame-site|north-oakland/);
  assert.equal(search(k.docs, 'how do I apply for help after losing my home', { type: 'fund' })[0].id, 'fund:disaster-relief');
  assert.deepEqual(search(k.docs, ''), []);
});

test('agent: MCP protocol and tools', async () => {
  const h = makeHandlers(k, { env: {}, fetchImpl: async () => { throw new Error('no network in tests'); } });
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, h);
  assert.equal(init.result.serverInfo.name, 'lake-merritt-station');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, h), null);
  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, h);
  assert.equal(list.result.tools.length, TOOLS.length);
  for (const tool of TOOLS) assert.ok(h[tool.name], tool.name);
  const call = (name, args) => handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } }, h);
  const tour = JSON.parse((await call('get_tour', { tour_id: 'lake-merritt-firestorm-1991' })).result.content[0].text);
  assert.ok(tour.funds['disaster-relief'].includes('45%'));
  const bad = await call('handoff_to_human', { topic: 'refund', summary: 'card 4111 1111 1111 1111' });
  assert.equal(bad.result.isError, true);
  const ok = JSON.parse((await call('handoff_to_human', { topic: 'refund', summary: 'charged twice' })).result.content[0].text);
  assert.equal(ok.queued, false);
  assert.equal((await call('nope', {})).error.code, -32602);
  assert.equal((await fundStatus('church-fund', { env: {} })).connected, false);
});

test('agent: the Q&A dataset routes service requests to a person', () => {
  const rows = readFileSync(join(root, 'agent/datasets/qa.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const cs = rows.filter((r) => r.kind === 'customer_service');
  assert.ok(cs.some((r) => r.handoff_topic === 'relief_application'));
  assert.ok(cs.some((r) => r.handoff_topic === 'church_enrollment'));
  assert.ok(rows.filter((r) => r.kind !== 'customer_service').every((r) => r.answer && r.source));
});
