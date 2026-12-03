
## BWOOPS trains (December 3, 2026)

`trains.js` adds BART lines, stations and live trains, read in the browser from the public BWOOPS positioning API
(`https://positioning.bwoops.com/v1/network` once, `/v1/snapshot` every 5 s). No server of ours, no copy of the data.
Trains move between polls using the snapshot's own frames, are labelled "estimated from BART timing", turn grey when
the feed is late and hide when it stops. Polling stops when the layer is off or the tab is hidden. The CSP in
`_headers` allows `positioning.bwoops.com`.

Tests: `node --test tests/trains.test.js` (12 unit tests) and `node tests/trains-live.js [shot.png]` (12 live checks
under the real CSP). Spec: `asi360-projects/specs/platform/lms-map-trains`.
