-- Church fund: every church tour puts money back in the bank for the churches on its route, until each one can
-- stand on its own. Additive. Not applied yet. Needs 002_causes.sql.
--
-- Money in:  a church tour's 'church-fund' share (config.support_shares, 45% on the Lake Merritt church tour) is split
--            equally between the open churches in the tour's config.churches; direct gifts name one church.
-- Held:      a church that has not signed up yet still earns its share; it is held until the church enrolls.
-- Out:       only to a church that has enrolled as a partner with a payout account.
-- Goal:      self-sufficient = a reserve of goal_months x the monthly amount the church says it needs.

begin;

create table station_network.churches (
  id                 text primary key check (id ~ '^[a-z0-9-]{2,48}$'),
  name               text not null,
  denomination       text,
  founded_year       integer,
  address            text,
  location           geography(Point, 4326),
  lms_place_id       text,
  wiki_url           text,
  status             text not null default 'active'
                     check (status in ('active', 'at_risk', 'displaced', 'closed', 'lost')),   -- closed and lost: story only
  enrollment         text not null default 'listed'
                     check (enrollment in ('listed', 'invited', 'partner', 'declined')),
  payout_ref         text,              -- the church's payout account (for example a Stripe connected account id)
  monthly_need_cents integer check (monthly_need_cents is null or monthly_need_cents > 0),  -- the church's own figure
  goal_months        integer not null default 12 check (goal_months between 1 and 60),
  story_topic_event  text,              -- item id in the ClipCity churches feed
  created_at         timestamptz not null default now(),
  check (enrollment <> 'partner' or payout_ref is not null)
);

create table station_network.church_ledger (
  id            bigint generated always as identity primary key,
  church_id     text not null references station_network.churches(id),
  tour_id       text references station_network.tours(id) on delete set null,   -- null: a direct gift
  order_ref     text not null,
  amount_cents  integer not null check (amount_cents >= 0),
  created_at    timestamptz not null default now(),
  paid_out_at   timestamptz,
  payout_ref    text,
  unique (church_id, order_ref)
);

-- Money leaves only for an enrolled partner church.
create function station_network.check_church_payout() returns trigger
language plpgsql as $$
declare e text;
begin
  if new.paid_out_at is not null and old.paid_out_at is null then
    select enrollment into e from station_network.churches where id = new.church_id;
    if e <> 'partner' then
      raise exception 'church % has not enrolled as a partner (enrollment %)', new.church_id, e;
    end if;
    if new.payout_ref is null then
      raise exception 'a payout needs its payout_ref';
    end if;
  end if;
  return new;
end $$;
create trigger church_ledger_payout before update on station_network.church_ledger
  for each row execute function station_network.check_church_payout();

-- Record a paid church tour order: the tour's church-fund share, split equally between its open churches, or all of
-- it to the one church the rider chose at checkout (p_church_id). Returns the rows written. Safe to call twice.
create function station_network.record_church_sale(p_order_ref text, p_tour_id text, p_amount_cents integer,
                                                   p_church_id text default null)
returns setof station_network.church_ledger
language plpgsql as $$
declare
  pct numeric;
  pot integer;
  ids text[];
  n integer;
  i integer;
begin
  select share_pct into pct from station_network.v_tour_causes where tour_id = p_tour_id and cause_id = 'church-fund';
  if pct is null then
    return;
  end if;
  select array_agg(c.id order by c.id) into ids
  from station_network.tours t
  cross join lateral jsonb_array_elements_text(coalesce(t.config -> 'churches', '[]'::jsonb)) as x(id)
  join station_network.churches c on c.id = x.id
  where t.id = p_tour_id and c.status in ('active', 'at_risk', 'displaced') and c.enrollment <> 'declined';
  if p_church_id is not null and p_church_id = any(ids) then
    ids := array[p_church_id];
  end if;
  n := coalesce(array_length(ids, 1), 0);
  if n = 0 then
    return;
  end if;
  pot := floor(p_amount_cents * pct / 100);
  for i in 1 .. n loop
    return query
      insert into station_network.church_ledger (church_id, tour_id, order_ref, amount_cents)
      values (ids[i], p_tour_id, p_order_ref, pot / n + case when i <= pot % n then 1 else 0 end)
      on conflict (church_id, order_ref) do nothing
      returning *;
  end loop;
end $$;

-- Where each church stands: raised, held for it, paid to it, and how close it is to standing on its own.
create view station_network.v_church_fund as
select c.id, c.name, c.status, c.enrollment,
       coalesce(sum(l.amount_cents), 0)                                          as raised_cents,
       coalesce(sum(l.amount_cents) filter (where l.tour_id is null), 0)         as gifts_cents,
       coalesce(sum(l.amount_cents) filter (where l.paid_out_at is null), 0)     as held_cents,
       coalesce(sum(l.amount_cents) filter (where l.paid_out_at is not null), 0) as paid_out_cents,
       c.monthly_need_cents,
       c.goal_months,
       case when c.monthly_need_cents is null then null
            else round(coalesce(sum(l.amount_cents), 0)::numeric / c.monthly_need_cents, 1) end as months_covered,
       case when c.monthly_need_cents is null then null
            else coalesce(sum(l.amount_cents), 0) >= c.monthly_need_cents * c.goal_months end as self_sufficient
from station_network.churches c
left join station_network.church_ledger l on l.church_id = c.id
group by c.id;

insert into station_network.churches (id, name, denomination, founded_year, address, location, wiki_url, status, story_topic_event) values
  ('christ-the-light', 'Cathedral of Christ the Light', 'Catholic', 2008, '2121 Harrison St, Oakland',
   'POINT(-122.2631 37.8105)', 'https://en.wikipedia.org/wiki/Cathedral_of_Christ_the_Light_(Oakland,_California)', 'active', 'christ-the-light'),
  ('first-presbyterian', 'First Presbyterian Church of Oakland', 'Presbyterian (PCUSA)', 1853, 'Oakland',
   'POINT(-122.2649 37.8155)', 'https://en.wikipedia.org/wiki/First_Presbyterian_Church_of_Oakland', 'active', 'first-presbyterian'),
  ('st-augustines', 'St. Augustine''s Episcopal Church', 'Episcopal', 1893, '525 29th St, Oakland',
   'POINT(-122.2669 37.8183)', 'https://en.wikipedia.org/wiki/Trinity_Church_(Oakland,_California)', 'active', 'st-augustines'),
  ('first-ame', 'First African Methodist Episcopal Church (FAME)', 'AME', 1858, '3701 Telegraph Ave, Oakland (building lost)',
   'POINT(-122.2657 37.8259)', 'https://en.wikipedia.org/wiki/First_African_Methodist_Episcopal_Church_(Oakland,_California)', 'displaced', 'first-ame'),
  ('north-oakland-missionary-baptist', 'North Oakland Missionary Baptist Church', 'Baptist', 1904, '1060 32nd St, Emeryville',
   'POINT(-122.279 37.8234)', 'https://en.wikipedia.org/wiki/North_Oakland_Missionary_Baptist_Church', 'active', 'north-oakland-missionary-baptist'),
  ('saint-francis-de-sales', 'Cathedral of Saint Francis de Sales', 'Catholic', 1886, 'Grove St, Oakland (demolished 1993)',
   'POINT(-122.2727 37.811)', 'https://en.wikipedia.org/wiki/Cathedral_of_Saint_Francis_de_Sales_(Oakland,_California)', 'lost', 'saint-francis-de-sales'),
  ('first-unitarian', 'First Unitarian Church of Oakland', 'Unitarian Universalist', 1891, '685 14th St, Oakland',
   'POINT(-122.2767 37.8064)', 'https://en.wikipedia.org/wiki/First_Unitarian_Church_of_Oakland', 'active', 'first-unitarian'),
  ('corinthian-baptist', 'Corinthian Baptist Church', 'Baptist', null, '9th and Castro St, Oakland',
   'POINT(-122.2786 37.8042)', 'https://en.wikipedia.org/wiki/Greek_Orthodox_Church_of_the_Assumption', 'active', 'corinthian-baptist'),
  ('beth-eden', 'Beth Eden Baptist Church', 'Baptist', 1890, '1183 10th St, Oakland',
   'POINT(-122.2875 37.8064)', 'https://en.wikipedia.org/wiki/Beth_Eden_Baptist_Church_(Oakland,_California)', 'active', 'beth-eden'),
  ('st-james', 'St. James Episcopal Church (Iglesia Episcopal de Santiago)', 'Episcopal', 1858, 'Oakland',
   'POINT(-122.2461 37.7917)', 'https://en.wikipedia.org/wiki/Church_of_St._James_the_Apostle', 'active', 'st-james'),
  ('brooklyn-presbyterian', 'Brooklyn Presbyterian Church', 'Presbyterian', 1861, 'Clinton, Oakland (closed 1972)',
   'POINT(-122.2476 37.7912)', 'https://en.wikipedia.org/wiki/Brooklyn_Presbyterian_Church_(Oakland,_California)', 'closed', 'brooklyn-presbyterian')
on conflict (id) do nothing;

alter table station_network.churches      enable row level security;
alter table station_network.church_ledger enable row level security;
alter view  station_network.v_church_fund set (security_invoker = true);

commit;
