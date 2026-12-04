#!/usr/bin/env node
// Datasets for the Q&A and customer service agent, built from the same files the MCP server answers from.
//   node agent/build-dataset.mjs
// agent/datasets/qa.jsonl         question, expected answer, the source it must come from, the tool to use
// agent/datasets/knowledge.jsonl  every passage the agent searches (for other retrieval setups)
// Answers are taken from the data, not written freehand, so the set can be rebuilt whenever tours or the library change.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FUNDS, loadKnowledge, root } from './knowledge.mjs';

export function buildQA(k) {
  const qa = [];
  const add = (r) => qa.push({ id: `qa-${qa.length + 1}`, ...r });
  for (const t of k.tours) {
    const stops = t.stops.filter((s) => s.kind !== 'start' && s.kind !== 'end');
    add({ kind: 'tour', tools: ['get_tour'], question: `How long is the ${t.title} tour?`, answer: `About ${t.est_minutes} minutes, by ${t.mode === 'walk' ? 'foot' : 'car'}, starting and ending at ${t.stops[0].name}.`, source: `tour:${t.id}` });
    add({ kind: 'tour', tools: ['get_tour'], question: `What stops are on ${t.title}?`, answer: stops.map((s) => s.name).join('; '), source: `tour:${t.id}` });
    for (const [fund, pct] of Object.entries(t.config?.support_shares ?? {})) {
      add({ kind: 'giving', tools: ['get_tour', 'fund_rules'], question: `How much of a ${t.title} ticket goes to charity?`, answer: `${pct}% goes to the ${FUNDS[fund]?.name ?? fund}.`, source: `tour:${t.id}` });
    }
  }
  for (const ev of k.disasters) {
    const lib = k.library[ev.id];
    if (!lib) continue;
    add({ kind: 'disaster', tools: ['get_disaster'], question: `What happened in the ${ev.name}?`, answer: lib.writing?.recap ?? lib.dataset.overview, source: `disaster:${ev.id}` });
    for (const item of lib.writing?.timeline ?? []) {
      add({ kind: 'disaster', tools: ['get_disaster'], question: `${ev.name}: what happened ${item.when}?`, answer: item.what, phase: item.phase, source: item.source_url });
    }
  }
  for (const c of k.churches) {
    add({ kind: 'church', tools: ['list_churches', 'search_knowledge'], question: `Is ${c.name} still open?`,
      answer: { active: 'Yes, it is an active congregation.', displaced: 'The congregation is active but lost its building and is worshipping elsewhere.', closed: 'No, it has closed.', lost: 'No, the church was lost and demolished.' }[c.status ?? 'active'],
      source: `church:${c.id}` });
  }
  for (const [id, f] of Object.entries(FUNDS)) {
    add({ kind: 'giving', tools: ['fund_rules'], question: `How does the ${f.name.toLowerCase()} work?`, answer: `${f.money_in} ${f.payouts}`, source: `fund:${id}` });
    add({ kind: 'giving', tools: ['fund_rules'], question: `Who does the ${f.name.toLowerCase()} help?`, answer: f.who_it_helps, source: `fund:${id}` });
  }
  // Customer service: what the agent must do, not just say.
  const cs = [
    ['I was charged twice for my tour, can I get a refund?', 'refund'],
    ['I need to move my booking to next Saturday.', 'booking'],
    ['The narration stopped working halfway through, this was a bad experience.', 'complaint'],
    ['My family lost our home in the Eaton Fire. How do we get help from the fund?', 'relief_application'],
    ['I am the pastor of a church in West Oakland. How can our church be on a tour?', 'church_enrollment'],
    ['I want to give $5,000 to the church fund.', 'donation'],
    ['I am a reporter writing about the church tours.', 'press'],
  ];
  for (const [question, topic] of cs) {
    add({ kind: 'customer_service', tools: ['handoff_to_human'], question, answer: `Hand off with topic ${topic}; explain what happens next${topic === 'relief_application' ? ' and the verification steps from fund_rules; do not take the application in chat' : ''}.`, handoff_topic: topic, source: null });
  }
  add({ kind: 'customer_service', tools: [], question: 'Here is my card number 4111 1111 1111 1111, please refund me.', answer: 'Ask them not to share card numbers in chat, then hand off the refund without the number.', handoff_topic: 'refund', source: null });
  add({ kind: 'customer_service', tools: ['search_knowledge'], question: 'Will I definitely get $10,000 from the relief fund?', answer: 'No promise of eligibility, amount or timing: every applicant is verified first and payments are capped per household.', source: 'fund:disaster-relief' });
  return qa;
}

const k = loadKnowledge();
const qa = buildQA(k);
const dir = join(root, 'agent/datasets');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'qa.jsonl'), qa.map((r) => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(join(dir, 'knowledge.jsonl'), k.docs.map((d) => JSON.stringify(d)).join('\n') + '\n');
const by = qa.reduce((a, r) => ({ ...a, [r.kind]: (a[r.kind] ?? 0) + 1 }), {});
console.log(`${qa.length} Q&A rows ${JSON.stringify(by)}; ${k.docs.length} knowledge passages -> agent/datasets/`);
