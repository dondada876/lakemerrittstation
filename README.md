# Lake Merritt Station

## Map (`map/`)

Static site: verified places and events around Lake Merritt, sign-in by email link, saved places
per member. No build step.

- Data: Supabase project `asi360-commerce`, tables `lms_places` (7,088 places from the
  December 2, 2026 verification run; the public sees only the 1,725 confirmed or likely open),
  `lms_place_favorites` (each member sees only their own), and the existing `lms_events`.
- Map tiles and place data © OpenStreetMap contributors (ODbL).

### Deploy on Cloudflare Pages (one time)

1. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → `dondada876/lakemerrittstation`.
2. Production branch `main` (or deploy this branch as a preview first). Build command: none.
   Build output directory: `map`.
3. Custom domain: `map.lakemerrittstation.com` (or a path on the main site later).

### Supabase settings (one time, dashboard)

1. Authentication → URL Configuration: Site URL `https://map.lakemerrittstation.com`; add redirect
   URLs `https://map.lakemerrittstation.com/**` and the `*.pages.dev` preview URL.
2. Authentication → Emails → SMTP: set a real sender (for example Amazon SES on the Lightsail/AWS
   account). Supabase's built-in mailer only sends a few emails an hour and is meant for testing.
3. Optional: Authentication → Providers → Google, for "Sign in with Google".

### Before heavy traffic

The standard OpenStreetMap tile servers are for light use. Switch `tileLayer` in `map/app.js` to a
paid or self-hosted tile service before promoting the map widely.
