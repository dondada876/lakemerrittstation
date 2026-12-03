-- Partner packages. Prices are the public list prices. Stations and tours come from
-- stations/*.json and tours/*.json through tools/to-sql.mjs.
begin;

insert into station_network.packages (code, name, billing, price_cents, term_months, includes, requires, sort) values
  ('listed_annual', 'Listed', 'annual', 25000, 12,
   '["Directory listing and map pin", "Your own store in the network (you upload your products)", "Shown near tour stops"]', '{}', 10),
  ('bookings_annual', 'Products + Bookings', 'annual', 100000, 12,
   '["Everything in Listed", "We load your products", "Online bookings", "Express setup"]', '{}', 20),
  ('bookings_monthly', 'Products + Bookings (monthly)', 'monthly', 10000, 12,
   '["Same as Products + Bookings, paid $100 a month for 12 months"]', '{}', 21),
  ('camera_kit', 'Camera kit, installed', 'one_time', 250000, null,
   '["Cameras, edge device and wiring installed", "Live seat availability without a host", "Counts only: no audio, no face recognition, video stays on site"]',
   '{bookings_annual,bookings_monthly}', 30)
on conflict (code) do nothing;

commit;
