# lakemerrittstation.com: verified business cards (December 2, 2026)

Copy everything in this folder into the live site's root, keeping the same paths, then purge the
Cloudflare cache for those paths. Nothing here deletes or renames an existing file, so rollback is
putting the previous copies of the changed pages back (the old scripts and `catalog-v1.json` stay).

## What changes

| File | Change |
|---|---|
| `restaurant.html`, `shopping.html`, `museum.html`, `hotel.html`, `doctor.html`, `fitness.html`, `beauty.html`, `music.html`, `traveling.html` | Template placeholder cards ("Mexican Food in Chicago", "DR. Leslie Alexander", "Antonio Corte Hotel", fake 5.0 ratings and prices) replaced by real businesses near the lake, verified open on Dec 2, 2026. Fake result counts and category counts replaced with real ones; the sidebar search now opens the directory; fake filters (price range, "special search keys") hidden |
| `event.html` | Placeholder events replaced by event hosts near the lake (parks, venues, libraries, museums) linking to their own calendars |
| `listing-map.html`, `listing-sidebar1.html`, `listing-sidebar2.html` | Placeholder cards replaced by the nearest verified businesses |
| `listing.html`, `demo/lake-guide/listing.html` | Same page; loads `lms-directory-v10.js` instead of `v9` |
| `business-details.html` | Same page; loads `business-detail-v2.js`; button typos fixed ("Please loging for chat", "massager to saller" became "Call the business", "Visit their website") |
| `assets/js/lms-directory-v10.js` | The existing v9 directory with five edits: reads the verified catalog; shows "Verified open" or "Likely open", real hours, "Checked Dec 2, 2026" |
| `assets/js/business-detail-v2.js` | The existing detail script reading the verified catalog: open status, hours table, call and website buttons |
| `assets/js/lms-global-search-v1.js` | Search suggestions come from the verified catalog (falls back to v1) |
| `directory-data/catalog-v2.json`, `index-v2.json` | 1,725 places confirmed or likely open (from 7,220 checked), same format as v1 plus `verification`, `hours`, `checked_on`, `cuisine` |

| Every page (44) | Menu regrouped: "Pages" becomes **Guide** with four buckets (Explore, Wellness & Services, Events & Catering, For Business); "Home 1/2/3" renamed **Explore Lake Merritt**, **Events & Catering**, **For Business**; template-only links removed (detail pages, sidebar variants, error page, missing About page) |
| `index-2.html` | Themed **Events & Catering** home: real event hosts, real numbers, catering section; removed fake testimonials, "Hongkong Garden" cities, a fake 4.9/5 rating and 555 phone number, "Food Points in London", tour search bar, placeholder images |
| `index-3.html` | Themed **For Business** home: claim your listing, real verified businesses, ASI 360 Plus, catering partner kitchens, real numbers; removed fake partners, app promo, testimonials, placeholder images; the hero is no longer hidden from screen readers |

Businesses that could not be confirmed open (needs a call or visit) and those that look closed are
left out of the public directory, matching the map at map.lakemerrittstation.com.

## Rebuild

`asi360-projects/lake_merritt/site_update/build.py` regenerates this folder from the live pages and
the latest verification run.
