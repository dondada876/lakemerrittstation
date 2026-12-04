-- Station network: stations, partner packages, partner businesses, tours, camera kits.
-- Target: Supabase project asi360-commerce (PostGIS 3.3 is installed there).
-- Additive only. Nothing here touches existing tables. Not applied yet: apply after review.
--
-- One station = one center point + radius. Lake Merritt Station is the first; any other
-- station (San Francisco, San Jose, ...) is a new row in station_network.stations, not new code.

begin;

create schema if not exists station_network;

-- Stations -----------------------------------------------------------------------------------------
create table station_network.stations (
  id            text primary key check (id ~ '^[a-z0-9-]{2,48}$'),
  name          text not null,
  kind          text not null default 'station' check (kind in ('station', 'day_trip')),
  status        text not null default 'planned' check (status in ('planned', 'pilot', 'live', 'paused')),
  center        geography(Point, 4326) not null,
  radius_m      integer not null check (radius_m between 200 and 50000),
  timezone      text not null default 'America/Los_Angeles',
  airports      text[] not null default '{}',
  config        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Packages a business can buy. Prices live here, not in code, so they can change without a release.
create table station_network.packages (
  code          text primary key check (code ~ '^[a-z0-9_]{2,48}$'),
  name          text not null,
  billing       text not null check (billing in ('annual', 'monthly', 'one_time')),
  price_cents   integer not null check (price_cents >= 0),
  term_months   integer check (term_months is null or term_months between 1 and 60),
  includes      jsonb not null default '[]'::jsonb,
  requires      text[] not null default '{}',     -- at least one of these package codes must be active first
  active        boolean not null default true,
  sort          integer not null default 0
);

-- Partner businesses -------------------------------------------------------------------------------
create table station_network.businesses (
  id                       uuid primary key default gen_random_uuid(),
  station_id               text not null references station_network.stations(id),
  lms_place_id             text unique,           -- public.lms_places.id when it came from the station map
  name                     text not null,
  category                 text,
  location                 geography(Point, 4326),
  address                  text,
  website                  text,
  phone                    text,
  status                   text not null default 'prospect'
                           check (status in ('prospect', 'contacted', 'onboarding', 'live', 'paused', 'churned')),
  medusa_store_id          text,                  -- the business's own store in the Medusa network
  medusa_sales_channel_id  text,
  notes                    text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index on station_network.businesses (station_id, status);
create index on station_network.businesses using gist (location);

-- What each business pays for. Stripe is the payment record; this row is what they are entitled to.
create table station_network.business_subscriptions (
  id                      uuid primary key default gen_random_uuid(),
  business_id             uuid not null references station_network.businesses(id) on delete cascade,
  package_code            text not null references station_network.packages(code),
  status                  text not null default 'pending'
                          check (status in ('pending', 'active', 'past_due', 'canceled', 'ended')),
  price_cents             integer not null check (price_cents >= 0),   -- price locked at signup
  starts_on               date,
  ends_on                 date,
  stripe_customer_id      text,
  stripe_subscription_id  text unique,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index on station_network.business_subscriptions (business_id, status);

-- Camera kits: availability without a host stand. Counts only, never faces or audio.
create table station_network.camera_kits (
  id                          uuid primary key default gen_random_uuid(),
  business_id                 uuid not null references station_network.businesses(id) on delete cascade,
  status                      text not null default 'quoted'
                              check (status in ('quoted', 'scheduled', 'installed', 'active', 'removed')),
  camera_count                integer not null default 2 check (camera_count between 1 and 16),
  edge_device_serial          text,
  installer                   text,
  installed_on                date,
  price_cents                 integer check (price_cents >= 0),
  cost_cents                  integer check (cost_cents >= 0),
  signage_posted              boolean not null default false,
  -- Privacy guarantees are enforced, not just documented:
  audio_recording             boolean not null default false check (audio_recording = false),
  face_recognition            boolean not null default false check (face_recognition = false),
  video_leaves_premises       boolean not null default false check (video_leaves_premises = false),
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  check (status not in ('active') or signage_posted)
);

-- A seating area or room a camera watches (patio, bar, dining room).
create table station_network.capacity_zones (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references station_network.businesses(id) on delete cascade,
  camera_kit_id  uuid references station_network.camera_kits(id) on delete set null,
  name           text not null,
  seats          integer not null check (seats between 1 and 2000),
  bookable       boolean not null default true,
  unique (business_id, name)
);

-- What the edge device reports: how many seats are taken. Nothing that identifies a person.
create table station_network.availability_signals (
  id           bigint generated always as identity primary key,
  zone_id      uuid not null references station_network.capacity_zones(id) on delete cascade,
  observed_at  timestamptz not null,
  occupied     integer not null check (occupied >= 0),
  confidence   numeric(4, 3) check (confidence between 0 and 1),
  received_at  timestamptz not null default now()
);
create index on station_network.availability_signals (zone_id, observed_at desc);

-- Tours ---------------------------------------------------------------------------------------------
create table station_network.tours (
  id            text primary key check (id ~ '^[a-z0-9-]{2,64}$'),
  station_id    text not null references station_network.stations(id),
  title         text not null,
  mode          text not null check (mode in ('drive', 'walk', 'bike', 'transit')),
  tier          text not null check (tier in ('free', 'audio', 'ai_guide', 'fsd', 'hosted')),
  status        text not null default 'draft' check (status in ('draft', 'review', 'live', 'retired')),
  est_minutes   integer check (est_minutes > 0),
  distance_km   numeric(6, 1) check (distance_km >= 0),
  config        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table station_network.tour_stops (
  tour_id           text not null references station_network.tours(id) on delete cascade,
  seq               integer not null check (seq >= 1),
  slug              text not null,
  name              text not null,
  kind              text not null default 'stop' check (kind in ('start', 'stop', 'drive_by', 'end')),
  location          geography(Point, 4326) not null,
  trigger_radius_m  integer not null default 150 check (trigger_radius_m between 25 and 2000),
  venue_slug        text,                       -- tev_catalog.venues.slug when it is a catalog venue
  business_id       uuid references station_network.businesses(id) on delete set null,
  sponsored         boolean not null default false,   -- shown and spoken as "Featured partner"
  lms_place_id      text,                       -- public.lms_places.id for a business on the station map
  script            text,                       -- narration spoken at this stop
  notes             text,
  primary key (tour_id, seq),
  unique (tour_id, slug),
  check (not sponsored or business_id is not null)
);

-- The production line: one row per planned tour (50 metros x 100 drive tours = 5,000 rows, plus walk companions).
create table station_network.tour_jobs (
  id           text primary key check (id ~ '^[a-z0-9-]{2,80}$'),
  metro_id     text not null,
  theme        text not null,
  variant      integer not null default 1,
  mode         text not null check (mode in ('drive', 'walk', 'bike', 'transit')),
  stage        text not null default 'planned'
               check (stage in ('planned', 'researched', 'drafted', 'checked', 'voiced', 'approved', 'live', 'failed')),
  attempts     integer not null default 0,
  last_error   text,
  updated_at   timestamptz not null default now(),
  unique (metro_id, theme, mode, variant)
);
create index on station_network.tour_jobs (stage, metro_id);

-- Sales list: businesses on the station map, ranked for outreach. Reads public.lms_places.
create view station_network.v_prospects as
select s.id                          as station_id,
       p.id                          as lms_place_id,
       p.name,
       p.our_category                as category,
       p.address,
       p.website,
       p.phone,
       p.readiness_score,
       p.agent_band,
       p.status                      as map_status,
       round((st_distance(s.center, st_setsrid(st_makepoint(p.lng, p.lat), 4326)::geography) / 1609.344)::numeric, 2)
                                     as miles,
       p.our_category in ('food', 'cafe', 'bar', 'venue') as camera_fit,
       b.status                      as partner_status
from station_network.stations s
join public.lms_places p
  on p.lat is not null and p.lng is not null
 and st_dwithin(s.center, st_setsrid(st_makepoint(p.lng, p.lat), 4326)::geography, s.radius_m)
left join station_network.businesses b on b.lms_place_id = p.id
where not coalesce(p.chain, false)
  and coalesce(p.status, '') <> 'likely_closed';

-- Locked down: only the service role reads or writes until public pages and policies are designed.
alter table station_network.stations              enable row level security;
alter table station_network.packages              enable row level security;
alter table station_network.businesses            enable row level security;
alter table station_network.business_subscriptions enable row level security;
alter table station_network.camera_kits           enable row level security;
alter table station_network.capacity_zones        enable row level security;
alter table station_network.availability_signals  enable row level security;
alter table station_network.tours                 enable row level security;
alter table station_network.tour_stops            enable row level security;
alter table station_network.tour_jobs             enable row level security;
alter view  station_network.v_prospects set (security_invoker = true);
revoke all on schema station_network from anon, authenticated;

commit;
