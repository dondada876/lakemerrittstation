# Deploying lakemerrittstation.com through the website factory: what is missing

Checked December 2, 2026 against Supabase `brand_control` (asi360-commerce), the infra registry
(`docs/engineering-handbook` branch) and the live site.

## Where things stand

- The factory (`clipcity-db:/opt/website-factory`, `launch.py --revision SHA --agent claude`) has **one**
  deployment target: `clipcity-x360 / main / clipcityx360.com`. There is no target, website or tenant row for
  Lake Merritt Station, so a release for it is refused.
- lakemerrittstation.com is served by Cloudflare (clean URLs like `/business-details` suggest Cloudflare Pages,
  likely account `68200bc2…`, registry `cloudflare-pages:don`). How it was last deployed is not recorded.
- **The full site is not in Git.** This repo holds only the changed files (`site-update/`). A factory deploy uploads
  a complete artifact, so deploying `site-update/` alone would remove every other page.

## Gaps, in order

| # | Gap | Fix | Who |
|---|---|---|---|
| G1 | Full site source not in Git | Commit the complete current site (from the machine that built it, or the Pages project's last deployment) to `site/` on branch `factory/lms-production`; then apply `site-update/` on top | Operator (has the source) |
| G2 | No factory target | Add tenant `lake-merritt-station`, website `main`, deployment target for `lakemerrittstation.com` (+ `www`), zone id, edge account id, repo `dondada876/lakemerrittstation`, `source_subdirectory = site`, `approved_git_revision` | Operator approval in `brand_control` |
| G3 | No Cloudflare credential for this account on the factory host | Scoped Cloudflare token for the account that holds lakemerrittstation.com, stored like Clip City's (`/etc/credstore.encrypted/…`), short expiry | Operator |
| G4 | Pages vs Workers | The factory deploys Workers static assets; this site appears to be on Pages. Either teach the factory Pages, or move the site to Workers assets as a planned cutover with rollback | Decision |
| G5 | Content smoke test not a gate | Run `tests/smoke.js` before release (with `site-update` overlay) and after (live); fail = automatic rollback to `rollback_reference` | Factory change |
| G6 | Registry has no lakemerrittstation.com service | Add domain, route, service and host records | Operator |
| G7 | Clip City's Cloudflare credential expires 2026-12-21 | Renew before it lapses | Operator |

## Smoke test

`node tests/smoke.js https://lakemerrittstation.com` checks 60 things: every main page loads without script errors,
no template filler ("Page List", fake doctors and hotels, 555 numbers, fake reviews), category pages show verified
businesses, counters show real numbers, the directory and search work, a business detail page shows open status,
the verified catalog loads, and every Guide menu link answers.

- Live site on December 2: **29 passed, 31 failed**.
- Live site with `site-update/` swapped in: **60 passed, 0 failed**.
