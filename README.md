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
| `tools/to-sql.mjs` | Turns the station and tour files into SQL for the schema |
| `test/` | `npm test` |

## Add a station

1. Copy `stations/_template.json` to `stations/<id>.json` and fill in the center, radius and airports.
2. Add its tours under `tours/`.
3. `npm test`, then `node tools/to-sql.mjs > out.sql` and apply `out.sql` (it can be applied again safely).
4. Collect its station map: the same kind of list `public.lms_places` holds for Lake Merritt.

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
  narration and voice.
