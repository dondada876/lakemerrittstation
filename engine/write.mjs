#!/usr/bin/env node
// Step 4: write the narration for each drafted tour from its sources.
//   node engine/write.mjs --metro=san-francisco-oakland [--limit=5] [--packets]
// With Anthropic credentials (ANTHROPIC_API_KEY, or an `ant auth login` profile) and @anthropic-ai/sdk installed, it
// calls Claude and writes each stop's script into the draft. With --packets, or without them, it writes the exact
// request for each tour to drafts/<metro>/packets/ so another runner (or the Batches API) can send it.
//
// The model may only use facts in the sources given; it marks stops that do not make a good tour stop as keep=false.
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MODEL = 'claude-opus-5-5';

export const SCRIPT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'intro', 'stops', 'outro'],
  properties: {
    title: { type: 'string', description: 'Tour title for the store page, under 70 characters' },
    intro: { type: 'string', description: 'Spoken at the start point, 60-120 words' },
    stops: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['slug', 'keep', 'script', 'source_urls'],
        properties: {
          slug: { type: 'string' },
          keep: { type: 'boolean', description: 'false if this is not a place worth stopping at or the sources say too little' },
          script: { type: 'string', description: 'Spoken when the car or walker reaches the stop' },
          source_urls: { type: 'array', items: { type: 'string' }, description: 'The source URLs this script relies on' },
        },
      },
    },
    outro: { type: 'string', description: 'Spoken on return to the start point, 40-80 words, may invite the listener to the walking companion or a partner stop' },
  },
};

const SYSTEM = `You write narration for self-guided audio tours. Each script is read aloud by a voice when the listener reaches the stop.

Use only facts stated in the source text given for that stop. If a source does not say it, do not say it: no guessed dates, numbers, names or superlatives. Prefer one vivid, specific story over a list of facts.

Drive tours: the listener is driving. Keep each stop to 70-110 words, never ask them to read anything or look away from the road for long, and point to what is visible ("on your left", "ahead") only when the source makes the location clear. Walking tours: 90-150 words, and you may ask the listener to look closely at details.

Write in plain spoken English: short sentences, no headings, no lists, no parentheses, no URLs in the script.`;

export function buildRequest(tour, research) {
  const byUrl = new Map(research.places.map((p) => [p.url, p]));
  const lines = tour.stops
    .filter((s) => s.kind === 'stop' || s.kind === 'drive_by')
    .map((s) => {
      const src = byUrl.get(s.source_url);
      return `<stop slug="${s.slug}" name="${s.name}">\n<source url="${s.source_url}">\n${src?.extract ?? '(no source text)'}\n</source>\n</stop>`;
    });
  return {
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCRIPT_SCHEMA } },
    messages: [{
      role: 'user',
      content: `Tour: ${tour.title}\nMode: ${tour.mode}\nTheme: ${tour.config?.theme ?? 'general'}\nStart and end: ${tour.stops[0].name}\n\n${lines.join('\n\n')}\n\nWrite the intro, one script per stop in the same order with the same slugs, and the outro.`,
    }],
  };
}

// Fold the model's answer back into the tour; dropped stops are removed and the sequence renumbered.
export function applyScripts(tour, out) {
  const bySlug = new Map(out.stops.map((s) => [s.slug, s]));
  const stops = tour.stops
    .filter((s) => s.kind === 'start' || s.kind === 'end' || bySlug.get(s.slug)?.keep !== false)
    .map((s, i) => {
      const w = bySlug.get(s.slug);
      if (s.kind === 'start') return { ...s, seq: i + 1, script: out.intro };
      if (s.kind === 'end') return { ...s, seq: i + 1, script: out.outro };
      return { ...s, seq: i + 1, script: w?.script ?? null, sources: w?.source_urls ?? [s.source_url] };
    });
  return { ...tour, title: out.title || tour.title, stops, config: { ...tour.config, narrated_by: MODEL } };
}

async function client() {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return new Anthropic(); // resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile
  } catch {
    return null;
  }
}

export async function narrate(anthropic, request) {
  const res = await anthropic.beta.messages.create({
    ...request,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // a declined request is retried server-side on the recommended fallback model
  });
  if (res.stop_reason === 'refusal') throw new Error(`declined (${res.stop_details?.category ?? 'no category'})`);
  if (res.stop_reason === 'max_tokens') throw new Error('ran out of output tokens');
  const text = res.content.find((b) => b.type === 'text')?.text;
  if (!text) throw new Error('no text in response');
  return { out: JSON.parse(text), usage: res.usage };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  if (!args.metro) { console.error('usage: node engine/write.mjs --metro=<id> [--limit=] [--packets]'); process.exit(2); }
  const dir = join(root, 'drafts', args.metro);
  const research = JSON.parse(readFileSync(join(root, '.cache/research', `${args.metro}.json`), 'utf8'));
  let files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  const tours = files.map((f) => [f, JSON.parse(readFileSync(join(dir, f), 'utf8'))]).filter(([, t]) => !t.config?.narrated_by);
  const todo = args.limit ? tours.slice(0, Number(args.limit)) : tours;
  const anthropic = 'packets' in args ? null : await client();
  if (!anthropic) {
    mkdirSync(join(dir, 'packets'), { recursive: true });
    for (const [f, t] of todo) writeFileSync(join(dir, 'packets', f), JSON.stringify({ custom_id: t.id, params: buildRequest(t, research) }, null, 1));
    console.log(`${todo.length} request packets -> drafts/${args.metro}/packets/ (no SDK or credentials, or --packets given)`);
    process.exit(0);
  }
  let input = 0, output = 0;
  for (const [f, t] of todo) {
    try {
      const { out, usage } = await narrate(anthropic, buildRequest(t, research));
      input += usage.input_tokens; output += usage.output_tokens;
      writeFileSync(join(dir, f), JSON.stringify(applyScripts(t, out), null, 1) + '\n');
      console.log(`narrated ${t.id}`);
    } catch (e) {
      console.log(`failed ${t.id}: ${e.message}`);
    }
  }
  console.log(`tokens: ${input} in, ${output} out`);
}
