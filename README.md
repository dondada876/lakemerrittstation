# Lake Merritt Station: station network framework

Lake Merritt Station is the core. Every other station (San Francisco, San Jose, anywhere) uses the same
database, code and tour format. A new station is a config file, not new code.

## What is here

| Path | What |
|---|---|
| `db/migrations/001_station_network.sql` | Postgres schema `station_network`: stations, partner packages, partner businesses, subscriptions, camera kits, seat zones, availability counts, tours and stops, and a ranked sales list (`v_prospects`) built from the station map (`public.lms_places`) |
| `db/seeds/001_packages.sql` | Partner packages and their list prices |
| `stations/*.json` | One file per station: center, radius, airports, planned tours. `_template.json` starts a new one |
| `tours/*.json` | One file per tour: ordered stops with map points, trigger radius and driving notes |
| `lib/station.mjs` | Checks for stations and tours, distance math, and which stop a car or walker is at |
| `tools/to-sql.mjs` | Turns the station and tour files into SQL for the schema (`--drafts=<metro>` adds engine drafts) |
| `catalog/metros.json` | The 50 largest US metro areas, the rollout list |
| `catalog/themes.json` | The 100 drive tours each metro gets (holiday, history, scenic ...) and 30 walking companions |
| `engine/` | The tour engine: plan, research, draft, write (below) |
| `lib/route.mjs` | Picks stops for a theme, spaces them so triggers never overlap, and orders them into a loop |
| `test/` | `npm test` |

## Add a station

1. Copy `stations/_template.json` to `stations/<id>.json` and fill in the center, radius and airports.
2. Add its tours under `tours/`.
3. `npm test`, then `node tools/to-sql.mjs > out.sql` and apply `out.sql` (it can be applied again safely).
4. Collect its station map: the same kind of list `public.lms_places` holds for Lake Merritt.

## Lake Merritt flagship tours

Hand-built and narrated from sourced facts (each tour lists its sources in `config.sources`):

| Tour | Mode | Length | What |
|---|---|---|---|
| `lake-merritt-around-the-lake` | walk | 5.4 km, ~110 min | The full loop: Bird Islands and the first wildlife refuge, Fairyland, Camron-Stanford House, the channel, Lakeshore Avenue built on dredged silt, Cleveland Cascade, the Necklace of Lights |
| `lake-merritt-history` | drive (FSD) | ~35 min | How Oakland made a lake: Rancho San Antonio, the sewer years, Merritt's 1868 dam, City Beautiful, Measure DD |
| `lake-merritt-holiday-lights` | evening drive (FSD) | ~40 min | Necklace of Lights (lit 1925, dark for the WWII blackout in 1941, relit 1987), Cascade, Cathedral, Paramount (opened December 16, 1931), Fox, Grand Lake |
| `lake-merritt-local` | walk | ~60 min | Grand Lake businesses from the station map. Each says only its name and address until the business records its own partner segment |
| `lake-merritt-fsd-oakland` | drive (FSD) | ~150 min | Lake, hills and waterfront: Mountain View Cemetery, Joaquin Miller Park, Chabot, Chinatown, Old Oakland, Jack London Square, the theaters |
| `lake-merritt-firestorm-1991` | drive (FSD) | ~60 min | The 1991 Oakland Hills firestorm on its path: Lake Temescal, the Caldecott, Hiller Highlands (Will Wright and The Sims), Grizzly Peak, the Claremont. Public roads and an overlook only. 45% to the relief fund |
| `lake-merritt-loma-prieta-1989` | drive (FSD) | ~45 min | The 1989 earthquake in Oakland: the lost cathedral of Saint Francis de Sales, City Hall, the Cypress Freeway collapse on what is now Mandela Parkway. 45% to the relief fund |

| `lake-merritt-save-the-churches` | drive (FSD) | ~80 min | Save Oakland's Churches: Christ the Light, First Presbyterian (1853), St. Augustine's, the FAME site (burned 2023), North Oakland Missionary Baptist (saved by its neighbors in 2023), the lost Saint Francis de Sales, First Unitarian, Corinthian Baptist, Beth Eden, St. James (services every week since 1858), Brooklyn Presbyterian (closed 1972). 45% to the churches |

A stop can carry `video_search` (`queries`, `match`) so ClipCity's pop-up feed finds the stop's story (the Cypress
collapse) instead of whatever is there today (a bike ride on Mandela Parkway).

## Every tour gives back: the disaster relief fund

`db/migrations/002_causes.sql`: every tour supports the causes in its station's `supports` list (`disaster-relief` and
the Lake Merritt Station community fund). A tour can set its own share in `config.support_shares`; disaster tours give
45% of each sale. `v_tour_causes` shows them; `cause_ledger` records what each paid order (or direct donation) owes each
cause and when it was paid out. A cause cannot be `confirmed` until it names its beneficiary and its share.

`db/migrations/003_relief_fund.sql`: the money goes to the people who lost everything.

1. **In:** tour sales (the tour's share) and direct donations, as `cause_ledger` rows for `disaster-relief`.
2. **Apply:** a household applies for a listed disaster (`disaster_events`: Oakland Hills 1991, Loma Prieta 1989,
   Palisades, Eaton, Lahaina, Camp) with what they lost and whether we may tell their story.
3. **Verify:** FEMA registration, an insurance claim, an address inside the damage area, a partner referral or reviewed
   documents. Who checked and when is required.
4. **Out:** `relief_disbursements`. The database refuses a payment to anyone not verified and anything over the
   event's per-household cap. `v_relief_fund` shows raised, donated, paid out and households helped.

Applicant details live only in the database (row level security on), never in Git, files or reports.

The stories come from ClipCity's `disasters` topic feed (`catalog/collections/disasters.json`: 16 fires, earthquakes,
hurricanes, a tornado and a flood, from San Francisco 1906 to Hurricane Melissa in Jamaica).

## The church fund

`db/migrations/004_church_fund.sql`: every church tour puts money back in the bank for the churches on its route.
`record_church_sale(order, tour, amount[, church])` splits the tour's `church-fund` share (45%) equally between the
route's open churches, or gives all of it to the church the rider picked. A church that has not signed up yet still
earns; its money is held until it enrolls as a partner with a payout account, and the database refuses to pay anyone
else. `v_church_fund` shows raised, held, paid out and months covered against the church's own monthly need: the goal
is a year's reserve, a church that can stand on its own. Closed and demolished churches are on the tour for their story
only. Clips: ClipCity's `churches` story feed (`catalog/collections/churches.json`: closures, mergers, fires,
comebacks, conversions, inside historic churches, and every church on the route) and migration 052 channels.

## The disaster library

`node engine/library.mjs [--only=<event>]`: for each disaster in `catalog/collections/disasters.json`, the full
Wikipedia article split into **before, start, during, end and recovery**, each part with its source and the ClipCity
clips that show it (`library/<event>/dataset.json`). Claude then writes, from that dataset only, a recap, a timeline, a
documentary script (chapters with clip ids in play order) and a treatise (`writing.json`, `treatise.md`). Without
credentials it writes the request to `packet.json`. All 16 datasets are built; Oakland 1991 is fully written.

## The Q&A and customer service agent (Hermes)

`agent/mcp-server.mjs` is an MCP server (stdio, no dependencies) over the tours, the library, the churches and the fund
rules: `search_knowledge`, `list_tours`, `get_tour`, `get_disaster`, `list_churches`, `fund_rules`, `fund_status`,
`handoff_to_human`. `agent/hermes/` has the Hermes config and the `lake-merritt-concierge` skill (what to answer, what to
hand to a person, how to talk about money, survivors and churches). `node agent/build-dataset.mjs` rebuilds
`agent/datasets/qa.jsonl` (questions with sourced answers and the customer service cases) and `knowledge.jsonl`.

## Tour engine: 5,000 tours

Every metro goes through the same four steps. Each step writes files, so a run can stop and pick up again.

```
node engine/plan.mjs [--sql]                      # 50 metros x 100 drive tours (+ 30 walks) -> tour_jobs
node engine/research.mjs --metro=<id>             # Wikipedia places + summaries + URLs -> .cache/research/
node engine/draft.mjs --metro=<id> [--station=]   # route each job: themed stops, spaced, looped -> drafts/<metro>/
node engine/write.mjs --metro=<id> [--packets]    # narration from the sources only -> scripts in each draft
node tools/to-sql.mjs --drafts=<id> > out.sql     # load into the database
```

- Research and draft take a few minutes per metro and cost nothing. San Francisco-Oakland around Lake Merritt Station:
  455 sourced places, 112 tours drafted, 18 walks skipped where too few places fit.
- `write.mjs` calls Claude (`claude-opus-5-5`, JSON output checked against a schema, with server-side fallback on a declined
  request). It needs `npm install` and Anthropic credentials (`ant auth login`, or `ANTHROPIC_API_KEY`). Without them it writes
  each tour's exact request to `drafts/<metro>/packets/` for another runner or the Batches API.
- The model only uses facts in the sources it is given, and marks weak stops `keep: false` so they are dropped.
- Curated collections (`catalog/collections/*.json`, built with `node engine/collection.mjs <file>`) make a tour from a
  named list of landmarks instead of a theme: the Miami and LA open-world drives start at the airport and loop the real
  places behind the open-world games.
- Video clips (`node engine/clips.mjs --video=<id> --media=<file or URL>`): Deepgram transcribes the video, each
  30-second chapter is matched to the tour stops it talks about, and `--apply` attaches the moments to the stops as
  embedded clips (the platform's own player with start and end times, credited, never re-uploaded). Output goes to
  `clips/<video>.json`, which also lists chapters for the website.
- Pop-up videos: ClipCity (`ingest/tour_videos.py` in clipcity-x360) searches every stop of every tour, ranks the
  videos and writes one feed per tour that the player reads when the listener reaches a stop.
- Live 360 cameras: `stations/lake-merritt.json` ranks 15 camera sites around the lake (own, partner and city).
- Still to build: voice (ElevenLabs), a listen-back check (Deepgram transcribes the audio and it is compared with the script),
  and a human review pass before a tour is published.

## Partner packages

| Code | Package | What it does |
|---|---|---|
| `listed_annual` | Listed | Listing, map pin, and the business's own store in the network, products uploaded by the business |
| `bookings_annual` / `bookings_monthly` | Products + Bookings | We load the products and run bookings. Paid yearly, or monthly for 12 months |
| `camera_kit` | Camera kit, installed | Live seat availability without a host. Needs an active Products + Bookings package |

Prices are in the seed file and the `packages` table, so they change without a code release.
Each partner's store links to the Medusa network through `businesses.medusa_store_id`.

## Camera kits: privacy rules the database enforces

- Video only. `audio_recording` cannot be true (California requires every party's consent to record a conversation).
- No face recognition. `face_recognition` cannot be true.
- Video stays on the premises. Only seat counts (`availability_signals`) leave the building.
- A kit cannot be marked `active` until privacy signage is posted.

## SF FSD tour (`tours/sf-fsd-v1.json`)

A loop from the SFO hotel strip in Millbrae through the Mission, Chinatown, the Embarcadero, the Marina, the Presidio,
the Golden Gate Bridge, Lands End and Golden Gate Park. 17 points; about 63 km in straight lines, more on the road.
Map points come from OpenStreetMap.

It is a draft. Before it goes live:
- Drive the route once and time it.
- Write and fact-check the narration for each stop.
- Confirm toll handling and FSD on the rental cars.

Marketing says "routes FSD (Supervised) can follow": the renter drives and stays attentive. Audio plays through the
car over Bluetooth, so no one touches a screen while driving.

## Status

- Schema, seed and generated SQL are tested against Postgres 16 with PostGIS. They have **not** been applied to
  the production database.
- Not built yet: public tour player, partner sign-up and Stripe checkout, Medusa store setup, camera edge software,
  voice, and narration for the engine drafts (it needs API credentials).
