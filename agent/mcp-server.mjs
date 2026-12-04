#!/usr/bin/env node
// Lake Merritt Station knowledge as an MCP server (stdio, no dependencies), for the Hermes agent or any MCP client.
// Hermes (~/.hermes/config.yaml):
//   mcp_servers:
//     lake-merritt-station:
//       command: node
//       args: ["/path/to/lakemerrittstation/agent/mcp-server.mjs"]
// Tools answer from tours, the disaster library, the churches and the fund rules in this repository, and hand anything
// that needs a person (refunds, bookings, applications, complaints) to the team.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { FUNDS, fundStatus, loadKnowledge, search } from './knowledge.mjs';

const PROTOCOL = '2025-06-18';
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });

export const TOOLS = [
  { name: 'search_knowledge', description: 'Search tours, stops, the disaster library, churches and fund rules. Use first for any question; answer only from what it returns and cite the sources.',
    inputSchema: { type: 'object', properties: { query: str('The question or keywords'), type: str('Optional filter', { enum: ['tour', 'stop', 'disaster', 'church', 'fund', 'station'] }), limit: { type: 'integer', minimum: 1, maximum: 10 } }, required: ['query'] } },
  { name: 'list_tours', description: 'All tours with id, title, mode, length and which funds each supports.',
    inputSchema: { type: 'object', properties: { station: str('Station id, e.g. lake-merritt') } } },
  { name: 'get_tour', description: 'One tour: stops in order, length, where it starts, and where the money goes.',
    inputSchema: { type: 'object', properties: { tour_id: str('Tour id from list_tours') }, required: ['tour_id'] } },
  { name: 'get_disaster', description: 'The library entry for one disaster: recap, timeline, and what happened before, at the start, during, at the end and in the recovery, with clips.',
    inputSchema: { type: 'object', properties: { event_id: str('e.g. oakland-hills-1991'), phase: str('Optional', { enum: ['before', 'start', 'during', 'end', 'recovery'] }) }, required: ['event_id'] } },
  { name: 'list_churches', description: 'Churches on our church tours, with status (active, displaced, closed, lost).', inputSchema: { type: 'object', properties: {} } },
  { name: 'fund_rules', description: 'How a fund works: money in, who it helps, how to apply or enroll, verification and payouts.',
    inputSchema: { type: 'object', properties: { fund: str('Which fund', { enum: Object.keys(FUNDS) }) }, required: ['fund'] } },
  { name: 'fund_status', description: 'Live totals for a fund (raised, paid out, households or churches helped). No personal data.',
    inputSchema: { type: 'object', properties: { fund: str('Which fund', { enum: Object.keys(FUNDS) }) }, required: ['fund'] } },
  { name: 'handoff_to_human', description: 'Pass the conversation to the team: refunds, booking changes, complaints, relief applications, church enrollment, press, anything you cannot answer from the tools. Do not include card numbers, ID numbers or bank details.',
    inputSchema: { type: 'object', properties: { topic: str('Kind of request', { enum: ['refund', 'booking', 'complaint', 'relief_application', 'church_enrollment', 'donation', 'press', 'other'] }), summary: str('What the customer needs, in one or two sentences'), urgent: { type: 'boolean' } }, required: ['topic', 'summary'] } },
];

const SENSITIVE = /\b(\d[ -]?){13,19}\b|\b\d{3}-\d{2}-\d{4}\b|routing|account number|password/i;

export function makeHandlers(k = loadKnowledge(), { env = process.env, fetchImpl = fetch } = {}) {
  const tourSummary = (t) => ({ id: t.id, title: t.title, mode: t.mode, est_minutes: t.est_minutes, station: t.station_id,
    supports: t.config?.supports ?? [], shares: t.config?.support_shares ?? {} });
  return {
    search_knowledge: ({ query, type, limit }) => search(k.docs, query, { type, limit })
      .map(({ id, type: kind, title, text, sources, score }) => ({ id, type: kind, title, text: text.length > 1200 ? `${text.slice(0, 1200)}...` : text, sources, score })),
    list_tours: ({ station } = {}) => k.tours.filter((t) => !station || t.station_id === station).map(tourSummary),
    get_tour: ({ tour_id }) => {
      const t = k.tours.find((x) => x.id === tour_id);
      if (!t) throw new Error(`no tour ${tour_id}; call list_tours`);
      return { ...tourSummary(t), route_note: t.config?.route_note, stops: t.stops.map((s) => ({ seq: s.seq, name: s.name, kind: s.kind, script: s.script, church_id: s.church_id })),
        funds: Object.fromEntries((t.config?.supports ?? []).filter((f) => FUNDS[f]).map((f) => [f, FUNDS[f].money_in])) };
    },
    get_disaster: ({ event_id, phase }) => {
      const ev = k.disasters.find((e) => e.id === event_id);
      const lib = k.library[event_id];
      if (!ev || !lib) throw new Error(`no library entry for ${event_id}`);
      const w = lib.writing;
      const phases = phase ? { [phase]: lib.dataset.phases[phase] } : lib.dataset.phases;
      return { id: ev.id, name: ev.name, year: ev.year, kind: ev.kind, source: lib.dataset.article.url,
        recap: w?.recap ?? lib.dataset.overview, timeline: w?.timeline ?? null,
        treatise: w ? w.treatise.sections.filter((s) => !phase || s.phase === phase).map((s) => ({ phase: s.phase, heading: s.heading, body: s.body })) : null,
        sections: w ? undefined : Object.fromEntries(Object.entries(phases).map(([p, ss]) => [p, ss.map((s) => ({ heading: s.heading, text: s.text.slice(0, 1500) }))])),
        clips: phase ? lib.dataset.clips[phase] : lib.dataset.clips,
        relief_fund: 'disaster-relief' };
    },
    list_churches: () => k.churches.map(({ id, name, denomination, founded_year, status, address }) => ({ id, name, denomination, founded_year, status, address })),
    fund_rules: ({ fund }) => {
      if (!FUNDS[fund]) throw new Error(`unknown fund ${fund}`);
      return FUNDS[fund];
    },
    fund_status: ({ fund }) => fundStatus(fund, { env, fetchImpl }),
    handoff_to_human: async ({ topic, summary, urgent = false }) => {
      if (SENSITIVE.test(summary)) throw new Error('remove card, ID or bank numbers from the summary; the team will collect them securely');
      const ticket = { topic, summary, urgent, created_at: new Date().toISOString() };
      if (!env.SUPPORT_HANDOFF_URL) return { queued: false, ...ticket, note: 'No handoff channel is connected yet; tell the customer the team will follow up through the channel they used.' };
      const res = await fetchImpl(env.SUPPORT_HANDOFF_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ticket) });
      return { queued: res.ok, ...ticket };
    },
  };
}

export async function handle(msg, handlers) {
  const { id, method, params } = msg;
  if (id === undefined) return null; // notification
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize':
      return ok({ protocolVersion: params?.protocolVersion ?? PROTOCOL, capabilities: { tools: {} },
        serverInfo: { name: 'lake-merritt-station', version: '0.1.0' },
        instructions: 'Answer only from these tools and cite sources. Hand refunds, bookings, applications and complaints to a human.' });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call': {
      const fn = handlers[params?.name];
      if (!fn) return { jsonrpc: '2.0', id, error: { code: -32602, message: `unknown tool ${params?.name}` } };
      try {
        const out = await fn(params.arguments ?? {});
        return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: e.message }], isError: true });
      }
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const handlers = makeHandlers();
  const rl = createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n'); }
    const res = await handle(msg, handlers);
    if (res) process.stdout.write(JSON.stringify(res) + '\n');
  });
}
