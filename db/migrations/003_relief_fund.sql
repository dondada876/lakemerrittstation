-- Disaster relief fund: 40-50% of every disaster tour sale (config.support_shares), a share of every other tour,
-- plus direct donations, paid out to verified victims.
-- Additive. Not applied yet. Needs 002_causes.sql.
--
-- Money in:  cause_ledger rows for cause 'disaster-relief' (tour sales: share_pct of each order; donations: tour_id null).
-- Money out: relief_disbursements, only to applicants whose loss has been verified for a listed disaster.
-- Applicant details are personal data: they live only in this database (row level security on, no public access),
-- never in Git, files or reports.

begin;

-- The disasters whose victims the fund can pay.
create table station_network.disaster_events (
  id                text primary key check (id ~ '^[a-z0-9-]{2,48}$'),
  name              text not null,
  kind              text not null check (kind in ('wildfire', 'earthquake', 'hurricane', 'flood', 'tornado', 'storm', 'other')),
  started_on        date not null,
  place             text not null,
  area              geography(MultiPolygon, 4326),   -- the official burn or damage area, when loaded
  status            text not null default 'open' check (status in ('open', 'closed')),
  max_award_cents   integer check (max_award_cents is null or max_award_cents > 0),   -- per household
  story_topic_event text,                            -- event id in the ClipCity disasters feed
  created_at        timestamptz not null default now()
);

-- A person or household asking for help.
create table station_network.relief_applicants (
  id                 uuid primary key default gen_random_uuid(),
  event_id           text not null references station_network.disaster_events(id),
  full_name          text not null,
  email              text,
  phone              text,
  address_at_event   text not null,                  -- where they lived or worked when it happened
  location           geography(Point, 4326),
  household_size     integer check (household_size between 1 and 30),
  loss               text not null check (loss in ('home_destroyed', 'home_damaged', 'displaced', 'business_lost', 'income_lost', 'other')),
  story_consent      boolean not null default false, -- may we tell their story on tours (never without a yes)
  evidence_refs      text[] not null default '{}',   -- storage keys of uploaded proof, not the files
  status             text not null default 'submitted'
                     check (status in ('submitted', 'verifying', 'verified', 'rejected', 'paid', 'closed')),
  verified_method    text check (verified_method in ('fema_registration', 'insurance_claim', 'address_in_damage_area',
                                                     'partner_referral', 'documents_reviewed')),
  verified_by        text,
  verified_at        timestamptz,
  notes              text,
  created_at         timestamptz not null default now(),
  check (email is not null or phone is not null),
  check (status not in ('verified', 'paid') or (verified_method is not null and verified_by is not null and verified_at is not null))
);
create index on station_network.relief_applicants (event_id, status);

-- Money paid to an applicant.
create table station_network.relief_disbursements (
  id            bigint generated always as identity primary key,
  applicant_id  uuid not null references station_network.relief_applicants(id),
  amount_cents  integer not null check (amount_cents > 0),
  payout_ref    text not null unique,              -- the payment record (bank transfer, check, Stripe payout)
  approved_by   text not null,
  paid_at       timestamptz not null default now()
);

-- No payment to anyone who is not verified, and never above the event's per-household cap.
create function station_network.check_disbursement() returns trigger
language plpgsql as $$
declare
  a station_network.relief_applicants;
  cap integer;
  already bigint;
begin
  select * into a from station_network.relief_applicants where id = new.applicant_id;
  if a.status not in ('verified', 'paid') then
    raise exception 'applicant % is not verified (status %)', new.applicant_id, a.status;
  end if;
  select max_award_cents into cap from station_network.disaster_events where id = a.event_id;
  select coalesce(sum(amount_cents), 0) into already from station_network.relief_disbursements where applicant_id = new.applicant_id;
  if cap is not null and already + new.amount_cents > cap then
    raise exception 'award cap of % cents for % exceeded', cap, a.event_id;
  end if;
  return new;
end $$;
create trigger relief_disbursements_check before insert on station_network.relief_disbursements
  for each row execute function station_network.check_disbursement();

-- What the fund holds: everything owed to it by sales and donations, minus everything paid out.
create view station_network.v_relief_fund as
select (select coalesce(sum(amount_cents), 0) from station_network.cause_ledger where cause_id = 'disaster-relief') as raised_cents,
       (select coalesce(sum(amount_cents), 0) from station_network.cause_ledger where cause_id = 'disaster-relief' and tour_id is null) as donated_cents,
       (select coalesce(sum(amount_cents), 0) from station_network.relief_disbursements) as paid_out_cents,
       (select count(*) from station_network.relief_applicants where status in ('verified', 'paid')) as verified_households;

insert into station_network.disaster_events (id, name, kind, started_on, place, story_topic_event) values
  ('oakland-hills-1991', 'Oakland Hills firestorm (Tunnel Fire)', 'wildfire', '1991-10-20', 'Oakland and Berkeley, CA', 'oakland-hills-1991'),
  ('loma-prieta-1989', 'Loma Prieta earthquake', 'earthquake', '1989-10-17', 'San Francisco Bay Area, CA', 'loma-prieta-1989'),
  ('palisades-2025', 'Palisades Fire', 'wildfire', '2025-01-07', 'Pacific Palisades, Los Angeles, CA', 'palisades-2025'),
  ('eaton-2025', 'Eaton Fire', 'wildfire', '2025-01-07', 'Altadena and Pasadena, CA', 'eaton-2025'),
  ('lahaina-2023', 'Lahaina fire', 'wildfire', '2023-08-08', 'Lahaina, Maui, HI', 'lahaina-2023'),
  ('camp-2018', 'Camp Fire', 'wildfire', '2018-11-08', 'Paradise, CA', 'camp-2018')
on conflict (id) do nothing;

alter table station_network.disaster_events       enable row level security;
alter table station_network.relief_applicants     enable row level security;
alter table station_network.relief_disbursements  enable row level security;
alter view  station_network.v_relief_fund set (security_invoker = true);

commit;
