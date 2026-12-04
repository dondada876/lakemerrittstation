#!/usr/bin/env node
// Video -> tour clips. Transcribe a video (Deepgram), find the moments that talk about each tour stop, and attach them
// to the stops as embedded clips (the platform's own player with start/end times, credited, never re-uploaded).
//
//   node engine/clips.mjs --video=c8sYscREWws --media=<direct media URL or local file> [--apply]
//   node engine/clips.mjs --video=c8sYscREWws --transcript=<saved Deepgram JSON> [--apply]
//
// Writes clips/<video>.json (chapters for the website + clips per stop). --apply adds the clips to tours/*.json
// under config.media so they travel with the tour into the database.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Words a narrator uses for a stop that its name alone would miss.
export const ALIASES = {
  'rotary-nature-center': ['bird island', 'birds', 'wildlife refuge', 'refuge', 'nature center', 'pelican', 'heron', 'egret', 'geese'],
  'necklace-of-lights': ['necklace', 'lights', 'lamp'],
  'lake-merritt-pergola': ['pergola', 'necklace', 'embarcadero'],
  'cleveland-cascade': ['cascade', 'stairway', 'waterfall'],
  'childrens-fairyland': ['fairyland', 'puppet'],
  'sailboat-house': ['boating', 'sailboat', 'kayak', 'boat'],
  'lake-chalet': ['boathouse', 'boat house', 'chalet'],
  'municipal-boat-house': ['boathouse', 'boat house', 'chalet'],
  'channel-park': ['channel', 'estuary', 'tide', 'tidal', 'measure dd', 'sewer'],
  'lake-merritt-channel': ['channel', 'estuary', 'tide', 'tidal', 'measure dd', 'sewer', 'dam'],
  'camron-stanford-house': ['camron', 'stanford house', 'victorian'],
  'gardens-at-lake-merritt': ['garden', 'gardens', 'botanical'],
  'lakeshore-avenue': ['lakeshore', 'dredg', 'silt'],
  'start': ['samuel merritt', 'ohlone', 'lagoon', 'stewardship'],
};

const STOP_WORDS = new Set(['the', 'of', 'and', 'at', 'lake', 'merritt', 'oakland', 'house', 'park', 'center', 'for', 'a']);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ');

export function termsFor(stop) {
  const fromName = norm(stop.name).split(' ').filter((w) => w.length > 3 && !STOP_WORDS.has(w));
  return [...new Set([...fromName, ...(ALIASES[stop.slug] ?? [])])];
}

// Deepgram utterances -> windows of about `target` seconds, never splitting a sentence.
export function windows(dg, target = 30) {
  const utts = dg.results?.utterances ?? [];
  const out = [];
  let cur = null;
  for (const u of utts) {
    if (!cur) cur = { start: u.start, end: u.end, text: u.transcript };
    else { cur.end = u.end; cur.text += ` ${u.transcript}`; }
    if (cur.end - cur.start >= target) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

export function score(text, terms) {
  const t = ` ${norm(text)} `;
  return terms.reduce((n, term) => n + (t.includes(term) ? (term.includes(' ') ? 3 : 2) : 0), 0);
}

const embed = (video, start, end) =>
  `https://www.youtube-nocookie.com/embed/${video}?start=${Math.floor(start)}&end=${Math.ceil(end)}`;

// For every stop on every tour, the best-matching window (if any scores at least `min`).
export function matchStops(video, wins, tours, { min = 4 } = {}) {
  const clips = [];
  for (const t of tours) {
    for (const s of t.stops) {
      const terms = termsFor(s);
      let best = null;
      for (const w of wins) {
        const sc = score(w.text, terms);
        if (sc >= min && (!best || sc > best.score)) best = { ...w, score: sc };
      }
      if (best) {
        clips.push({
          tour_id: t.id, slug: s.slug, stop: s.name, start: best.start, end: best.end, score: best.score,
          quote: best.text.slice(0, 280), embed_url: embed(video, best.start, best.end),
        });
      }
    }
  }
  return clips;
}

// Chapters for the website: every window, labelled with the stop it talks about most.
export function chapters(video, wins, tours) {
  const stops = tours.flatMap((t) => t.stops);
  return wins.map((w, i) => {
    let label = null, top = 0;
    for (const s of stops) {
      const sc = score(w.text, termsFor(s));
      if (sc > top) { top = sc; label = s.name; }
    }
    return { n: i + 1, start: w.start, end: w.end, label: top >= 4 ? label : null, text: w.text, embed_url: embed(video, w.start, w.end) };
  });
}

export async function transcribe(media) {
  const url = 'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&utterances=true&paragraphs=true';
  const local = !/^https?:\/\//.test(media);
  const res = await fetch(url, {
    method: 'POST',
    // The network proxy adds the real Deepgram key for this host; elsewhere set DEEPGRAM_API_KEY.
    headers: { authorization: `Token ${process.env.DEEPGRAM_API_KEY ?? 'proxy'}`, 'content-type': local ? 'application/octet-stream' : 'application/json' },
    body: local ? readFileSync(media) : JSON.stringify({ url: media }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Deepgram ${res.status}: ${body.err_msg ?? JSON.stringify(body).slice(0, 200)}`);
  return body;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split(/=(.*)/s).slice(0, 2)));
  if (!args.video || !(args.media || args.transcript)) {
    console.error('usage: node engine/clips.mjs --video=<youtube id> (--media=<url|file> | --transcript=<file>) [--apply]');
    process.exit(2);
  }
  const cache = join(root, '.cache/transcripts', `${args.video}.json`);
  let dg;
  if (args.transcript) dg = JSON.parse(readFileSync(args.transcript, 'utf8'));
  else if (existsSync(cache)) dg = JSON.parse(readFileSync(cache, 'utf8'));
  else {
    dg = await transcribe(args.media);
    mkdirSync(dirname(cache), { recursive: true });
    writeFileSync(cache, JSON.stringify(dg));
  }
  const tourFiles = readdirSync(join(root, 'tours')).filter((f) => f.endsWith('.json') && !f.startsWith('_'));
  const tours = tourFiles.map((f) => JSON.parse(readFileSync(join(root, 'tours', f), 'utf8')));
  const wins = windows(dg);
  const result = {
    video: args.video, source: `https://www.youtube.com/watch?v=${args.video}`, duration: dg.metadata?.duration ?? null,
    permission: args.permission ?? 'creator permission on file', chapters: chapters(args.video, wins, tours),
    clips: matchStops(args.video, wins, tours),
  };
  mkdirSync(join(root, 'clips'), { recursive: true });
  writeFileSync(join(root, 'clips', `${args.video}.json`), JSON.stringify(result, null, 1) + '\n');
  console.log(`${wins.length} chapters, ${result.clips.length} stop clips -> clips/${args.video}.json`);
  if ('apply' in args) {
    for (const [i, t] of tours.entries()) {
      const mine = result.clips.filter((c) => c.tour_id === t.id);
      if (!mine.length) continue;
      const media = { ...(t.config.media ?? {}) };
      for (const c of mine) {
        media[c.slug] = [...(media[c.slug] ?? []).filter((m) => m.video !== args.video),
          { video: args.video, start: c.start, end: c.end, embed_url: c.embed_url }];
      }
      t.config.media = media;
      writeFileSync(join(root, 'tours', tourFiles[i]), JSON.stringify(t, null, 1) + '\n');
    }
    console.log('clips added to tours/*.json config.media');
  }
}
