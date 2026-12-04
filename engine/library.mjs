#!/usr/bin/env node
// The disaster library: for every disaster in a collection, a dataset of what happened before, at the start, during,
// at the end and in the recovery after, each part with its sources and the ClipCity clips that show it; then a recap,
// a documentary script and a treatise written from that dataset only.
//
//   node engine/library.mjs [--collection=disasters] [--only=oakland-hills-1991] [--clips=<ClipCity topic feed>] [--packets]
//
// Writes library/<event>/dataset.json. With Anthropic credentials and @anthropic-ai/sdk it also writes
// library/<event>/writing.json and treatise.md; otherwise (or with --packets) the exact request goes to
// library/<event>/packet.json for another runner or the Batches API.
// Text: Wikipedia, CC BY-SA 4.0; every section keeps its article URL.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wiki } from './research.mjs';
import { MODEL } from './write.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PHASES = ['before', 'start', 'during', 'end', 'recovery'];

// Section headings to phases. Checked in this order; unmatched sections are kept as 'context'.
const SKIP = /^(see also|references|notes|external links|further reading|bibliography|sources|gallery|citations|footnotes|explanatory notes)$/i;
const HEADING_RULES = [
  ['recovery', /recover|rebuil|reconstruct|legacy|relief|memorial|litigation|lawsuit|investigat|inquiry|insurance|long[- ]term|reform|commemorat|lessons|clean-?up|retirement|in popular culture|aid\b/i],
  ['end', /aftermath|contain|extinguish|dissipat|casualt|fatalit|death toll|losses/i],
  ['start', /ignition|origin|outbreak|onset|formation|landfall|mainshock|^the (fire|earthquake|tornado|flood)$|initial|first day/i],
  ['before', /background|cause|prelude|precursor|geolog|tectonic|setting|conditions|forecast|preparat|warning|meteorological history|climate|fuel|history$/i],
  ['during', /progress|spread|timeline|chronolog|evacuat|response|rescue|firefight|impact|damage|effects|events|course|day \d|destruction/i],
];

export function phaseOfHeading(h) {
  for (const [phase, re] of HEADING_RULES) if (re.test(h)) return phase;
  return 'context';
}

// Plain-text article (exsectionformat=wiki) into its lead and sections; subsections take their parent's phase
// unless their own heading says otherwise.
export function splitArticle(text, url) {
  const parts = text.split(/\n(={2,4}) (.+?) \1\n/);
  const lead = parts[0].trim();
  const sections = [];
  let parent = null;
  for (let i = 1; i < parts.length; i += 3) {
    const level = parts[i].length, heading = parts[i + 1].trim(), body = (parts[i + 2] ?? '').trim();
    if (level === 2) parent = heading;
    if (SKIP.test(heading) || (level > 2 && SKIP.test(parent))) continue;
    let phase = phaseOfHeading(heading);
    if (phase === 'context' && level > 2) phase = phaseOfHeading(parent);
    if (body) sections.push({ heading: level > 2 ? `${parent} / ${heading}` : heading, phase, text: body, source_url: url });
  }
  return { lead, sections };
}

// Clips by title: what part of the story they show. Whole-story documentaries are 'overview'.
const CLIP_RULES = [
  ['recovery', /rebuil|\brecover(y|ing)?\b|years? later|anniversary|remember|then and now|comeback|restor|legacy|lessons|return(s|ed|ing)? (home|to)/i],
  ['before', /warning|forecast|before (it|the)|prepar|what caused|why (it|the)|how it started/i],
  ['end', /aftermath|after the|day after|contain|damage|destruction|devastation|survey|what('s| is) left/i],
  ['start', /begins|breaking|first moments?|when it hit|landfall|ignit|struck|moment/i],
  ['during', /live|footage|escape|evacuat|burning|inferno|as it happened|minute by minute|caught on|dashcam|real time|chilling|rescue|surviv/i],
];

export function phaseOfClip(title) {
  for (const [phase, re] of CLIP_RULES) if (re.test(title)) return phase;
  return 'overview';
}

export function buildDataset(event, article, clips = []) {
  const { lead, sections } = splitArticle(article.text, article.url);
  const phases = Object.fromEntries([...PHASES, 'context'].map((p) => [p, sections.filter((s) => s.phase === p)]));
  const byPhase = Object.fromEntries([...PHASES, 'overview'].map((p) => [p, []]));
  for (const c of clips) byPhase[phaseOfClip(c.title)].push(c);
  return {
    id: event.id, name: event.name, kind: event.kind, place: event.place, year: event.year,
    article: { title: article.title, url: article.url, license: 'CC BY-SA 4.0' },
    overview: lead,
    phases,
    clips: byPhase,
    counts: Object.fromEntries([...PHASES, 'context'].map((p) => [p, phases[p].length])),
  };
}

export const WRITING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['recap', 'timeline', 'documentary', 'treatise'],
  properties: {
    recap: { type: 'string', description: '120-180 words: what happened, to whom, and where recovery stands, for a tour stop or a share card' },
    timeline: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['phase', 'when', 'what', 'source_url'],
        properties: { phase: { type: 'string', enum: PHASES }, when: { type: 'string' }, what: { type: 'string' }, source_url: { type: 'string' } },
      },
    },
    documentary: {
      type: 'object', additionalProperties: false, required: ['title', 'logline', 'chapters'],
      properties: {
        title: { type: 'string' },
        logline: { type: 'string' },
        chapters: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['phase', 'title', 'narration', 'clip_ids'],
            properties: {
              phase: { type: 'string', enum: PHASES },
              title: { type: 'string' },
              narration: { type: 'string', description: '150-300 spoken words' },
              clip_ids: { type: 'array', items: { type: 'string' }, description: 'video_ids from the clips given, in play order' },
            },
          },
        },
      },
    },
    treatise: {
      type: 'object', additionalProperties: false, required: ['title', 'sections'],
      properties: {
        title: { type: 'string' },
        sections: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['phase', 'heading', 'body', 'source_urls'],
            properties: {
              phase: { type: 'string', enum: [...PHASES, 'overview'] },
              heading: { type: 'string' },
              body: { type: 'string', description: 'Prose paragraphs' },
              source_urls: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
};

const SYSTEM = `You write the library entry for one disaster: a recap, a timeline, a documentary script and a treatise. It is used for tour narration, a documentary cut from real clips, a fundraiser for the people who lost everything, and as the knowledge base a customer service agent answers from.

Use only facts stated in the source sections given. If the sources do not say it, do not say it: no guessed dates, numbers, names, causes or blame. Where sources give a figure, keep it exact. Tell it in five parts: before (what set it up), start, during, end, and recovery after (rebuilding, what changed, what is still unfinished).

Write about victims with dignity: no graphic detail beyond what the sources state, no speculation about individuals. Documentary chapters use only clip ids from the list given, chosen by their titles to fit the chapter. Treatise sections are thorough prose that cites the source URLs it relies on.`;

export function buildRequest(ds) {
  const sec = (s) => `<section phase="${s.phase}" heading="${s.heading}" url="${s.source_url}">\n${s.text}\n</section>`;
  const parts = [...PHASES, 'context'].flatMap((p) => ds.phases[p].map(sec));
  const clips = Object.entries(ds.clips).flatMap(([p, cs]) => cs.map((c) => `<clip id="${c.video_id}" guessed_phase="${p}" channel="${c.channel ?? ''}">${c.title}</clip>`));
  return {
    model: MODEL,
    max_tokens: 32000,
    system: SYSTEM,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: WRITING_SCHEMA } },
    messages: [{
      role: 'user',
      content: `Disaster: ${ds.name} (${ds.kind}, ${ds.place}, ${ds.year})\n\n<overview url="${ds.article.url}">\n${ds.overview}\n</overview>\n\n${parts.join('\n\n')}\n\n<clips>\n${clips.join('\n')}\n</clips>\n\nWrite the library entry.`,
    }],
  };
}

export function treatiseMarkdown(ds, w) {
  const lines = [`# ${w.treatise.title}`, '', w.recap, ''];
  for (const s of w.treatise.sections) {
    lines.push(`## ${s.heading}`, '', s.body, '', ...s.source_urls.map((u) => `- ${u}`), '');
  }
  lines.push('---', `Sources: ${ds.article.url} (Wikipedia, ${ds.article.license}).`, '');
  return lines.join('\n');
}

async function fetchArticle(title) {
  const body = await wiki({ action: 'query', prop: 'extracts|info', inprop: 'url', explaintext: '1', exsectionformat: 'wiki', redirects: '1', titles: title });
  const p = body.query?.pages?.[0];
  if (!p || p.missing || !p.extract) return null;
  return { title: p.title, url: p.fullurl, text: p.extract };
}

async function client() {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return new Anthropic();
  } catch {
    return null;
  }
}

async function write(anthropic, request) {
  const res = await anthropic.beta.messages.stream({ ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage();
  if (res.stop_reason === 'refusal') throw new Error('declined');
  if (res.stop_reason === 'max_tokens') throw new Error('ran out of output tokens');
  return JSON.parse(res.content.find((b) => b.type === 'text').text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  const spec = JSON.parse(readFileSync(join(root, 'catalog/collections', `${args.collection ?? 'disasters'}.json`), 'utf8'));
  const clipsPath = args.clips ?? join(root, '../clipcity-x360/deploy/clipcityx360-com/public/topics', `${spec.id}.json`);
  const feed = existsSync(clipsPath) ? JSON.parse(readFileSync(clipsPath, 'utf8')) : { events: [] };
  const clipsFor = new Map(feed.events.map((e) => [e.id, e.videos]));
  const only = args.only?.split(',');
  const anthropic = 'packets' in args ? null : await client();
  for (const ev of spec.events.filter((e) => !only || only.includes(e.id))) {
    const article = await fetchArticle(ev.wiki ?? ev.name);
    if (!article) { console.log(`${ev.id}: no article for "${ev.wiki ?? ev.name}"`); continue; }
    const ds = buildDataset(ev, article, clipsFor.get(ev.id) ?? []);
    const dir = join(root, 'library', ev.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'dataset.json'), JSON.stringify(ds, null, 1) + '\n');
    const req = buildRequest(ds);
    if (anthropic) {
      try {
        const w = await write(anthropic, req);
        writeFileSync(join(dir, 'writing.json'), JSON.stringify({ written_by: MODEL, ...w }, null, 1) + '\n');
        writeFileSync(join(dir, 'treatise.md'), treatiseMarkdown(ds, w));
      } catch (e) { console.log(`${ev.id}: writing failed: ${e.message}`); }
    } else {
      writeFileSync(join(dir, 'packet.json'), JSON.stringify({ custom_id: ev.id, params: req }, null, 1) + '\n');
    }
    const n = Object.values(ds.clips).reduce((a, c) => a + c.length, 0);
    console.log(`${ev.id}: ${JSON.stringify(ds.counts)} clips ${n}${anthropic ? '' : ' (packet written)'}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}
