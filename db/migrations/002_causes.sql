-- Causes every tour supports: disaster relief and the local community. Additive. Not applied yet.
-- A tour gives to the causes in its config.supports; without that, to its station's config.supports.
-- A tour can set its own share in config.support_shares (disaster tours give 45% to disaster relief).
-- Shares and beneficiaries are set when the organisations are chosen (status 'confirmed'); nothing is pledged before that.

begin;

create table station_network.causes (
  id                 text primary key check (id ~ '^[a-z0-9-]{2,48}$'),
  name               text not null,
  kind               text not null check (kind in ('disaster_relief', 'church', 'community', 'other')),
  beneficiary_name   text,               -- the organisation that receives the money
  beneficiary_url    text,
  share_pct          numeric(5, 2) check (share_pct is null or share_pct between 0 and 100),   -- default share of each tour sale
  status             text not null default 'proposed' check (status in ('proposed', 'confirmed', 'paused')),
  story_topic        text,               -- ClipCity topic feed that tells its stories, e.g. 'fires'
  created_at         timestamptz not null default now(),
  check (status <> 'confirmed' or (beneficiary_name is not null and share_pct is not null))
);

-- What each sale owes each cause. Written when a paid order is confirmed; paid_out_at when the money is sent.
create table station_network.cause_ledger (
  id            bigint generated always as identity primary key,
  cause_id      text not null references station_network.causes(id),
  tour_id       text references station_network.tours(id) on delete set null,
  order_ref     text not null,           -- the payment record (Stripe) the amount came from
  amount_cents  integer not null check (amount_cents >= 0),
  created_at    timestamptz not null default now(),
  paid_out_at   timestamptz,
  unique (cause_id, order_ref)
);

-- Which causes each tour supports right now.
create view station_network.v_tour_causes as
select t.id as tour_id, c.id as cause_id, c.name, c.kind,
       coalesce((t.config -> 'support_shares' ->> c.id)::numeric, c.share_pct) as share_pct, c.status
from station_network.tours t
join station_network.stations s on s.id = t.station_id
cross join lateral jsonb_array_elements_text(coalesce(t.config -> 'supports', s.config -> 'supports', '[]'::jsonb)) as sup(cause_id)
join station_network.causes c on c.id = sup.cause_id;

insert into station_network.causes (id, name, kind, story_topic) values
  ('disaster-relief', 'Disaster relief: verified victims who lost everything', 'disaster_relief', 'disasters'),
  ('church-fund', 'Church fund: the churches on each church tour', 'church', 'churches'),
  ('lms-community', 'Lake Merritt Station community fund', 'community', null)
on conflict (id) do nothing;

alter table station_network.causes        enable row level security;
alter table station_network.cause_ledger  enable row level security;
alter view  station_network.v_tour_causes set (security_invoker = true);

commit;
