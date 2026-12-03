/* BWOOPS trains on the Lake Merritt Station map.
   Reads the public BWOOPS positioning API in the browser: no server of our own, no copy of the data.
   Spec: asi360-projects specs/platform/lms-map-trains. Positions are estimated from BART timing, never GPS. */
(function (root) {
  "use strict";

  const API = "https://positioning.bwoops.com";
  const POLL_MS = 5000;          // the server recomputes every 3 s and caches for 1 s
  const STALE_AFTER = 20;        // seconds past valid_until before trains turn grey
  const HIDE_AFTER = 120;        // seconds past valid_until before trains are hidden
  const CLOCK_TRUST = 120;       // a device clock further off than this is not trusted

  /* ---------- pure helpers (tested in tests/trains.test.js) ---------- */

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeColor = (c) => (/^#[0-9a-fA-F]{3,8}$/.test(String(c || "")) ? c : "#5a6b78");

  function lerpBearing(a, b, t) {
    const d = ((((b - a) % 360) + 540) % 360) - 180;   // shortest signed difference
    return (((a + d * t) % 360) + 360) % 360;
  }

  // Position of one train t seconds after the snapshot was computed, from the snapshot's own frames.
  function frameAt(feature, t) {
    const frames = (feature.frames || []).slice().sort((x, y) => x.offset - y.offset);
    if (!frames.length) {
      return { coordinate: feature.geometry.coordinates.slice(0, 2), bearing: (feature.properties || {}).bearing ?? null };
    }
    if (t <= frames[0].offset) return { coordinate: frames[0].coordinate.slice(0, 2), bearing: frames[0].bearing };
    const last = frames[frames.length - 1];
    if (t >= last.offset) return { coordinate: last.coordinate.slice(0, 2), bearing: last.bearing };
    let i = 0;
    while (frames[i + 1].offset < t) i++;
    const a = frames[i], b = frames[i + 1];
    const k = (t - a.offset) / (b.offset - a.offset || 1);
    return {
      coordinate: [a.coordinate[0] + (b.coordinate[0] - a.coordinate[0]) * k, a.coordinate[1] + (b.coordinate[1] - a.coordinate[1]) * k],
      bearing: a.bearing == null || b.bearing == null ? (a.bearing ?? b.bearing) : lerpBearing(a.bearing, b.bearing, k),
    };
  }

  function valid(s) {
    return !!s && typeof s === "object" && s.schema_version === 1 && Number.isFinite(s.computed_epoch) &&
      Number.isFinite(s.valid_until) && !!s.trains && s.trains.type === "FeatureCollection" && Array.isArray(s.trains.features);
  }

  // Seconds since the snapshot was computed. If the device clock is far off, fall back to time since it arrived.
  function secondsInto(s, nowSec, receivedSec) {
    const byClock = nowSec - s.computed_epoch;
    return Math.abs(byClock) <= CLOCK_TRUST ? byClock : nowSec - receivedSec;
  }

  function state(s, nowSec) {
    if (!valid(s)) return "unavailable";
    const late = nowSec - s.valid_until;
    if (late <= STALE_AFTER) return "live";
    if (late <= HIDE_AFTER) return "stale";
    return "unavailable";
  }

  // State using the same clock rule as secondsInto, so a wrong device clock does not hide fresh trains.
  function stateAt(s, nowSec, receivedSec) {
    if (!valid(s)) return "unavailable";
    const t = secondsInto(s, nowSec, receivedSec);
    return state(s, s.computed_epoch + t);
  }

  function popupHtml(p) {
    const parts = [];
    parts.push(`<b style="color:${safeColor(p.color)};text-shadow:0 0 1px #000">●</b> <b>${esc(p.line || "BART")} line</b>`);
    if (p.destination) parts.push(`to ${esc(p.destination)}`);
    if (p.next) parts.push(`Next: ${esc(p.next)}${Number.isFinite(p.etaMinutes) ? ` in ${p.etaMinutes} min` : ""}`);
    if (Number.isFinite(p.delay)) parts.push(p.delay >= 60 ? `${Math.round(p.delay / 60)} min late` : "On time");
    if (Number.isFinite(p.cars)) parts.push(`${p.cars} cars`);
    parts.push(`<small>Position estimated from BART timing (BWOOPS), not GPS.</small>`);
    return parts.join("<br>");
  }

  function routesToDraw(routes) {
    const seen = new Set();
    return ((routes && routes.features) || []).filter((r) => {
      const line = (r.properties || {}).line;
      if (seen.has(line)) return false;
      seen.add(line);
      return true;
    });
  }

  /* ---------- Leaflet layer ---------- */

  function attach(map, opts) {
    const L = root.L;
    const o = Object.assign({ api: API, on: true }, opts || {});
    if (!map.getPane("bart-lines")) { map.createPane("bart-lines").style.zIndex = 380; }
    if (!map.getPane("bart-trains")) { map.createPane("bart-trains").style.zIndex = 620; }
    const lines = L.layerGroup();
    const trains = L.layerGroup();
    const markers = new Map();
    let snap = null, received = 0, timer = null, anim = null, netLoaded = false, notice = null;

    const status = L.control({ position: "bottomleft" });
    status.onAdd = () => { notice = L.DomUtil.create("div", "bart-status"); notice.hidden = true; return notice; };
    status.addTo(map);
    const say = (msg) => { if (!notice) return; notice.textContent = msg || ""; notice.hidden = !msg; };

    async function loadNetwork() {
      if (netLoaded) return;
      const r = await fetch(o.api + "/v1/network", { credentials: "omit" });
      if (!r.ok) throw new Error("network " + r.status);
      const n = await r.json();
      for (const rt of routesToDraw(n.routes)) {
        const ll = rt.geometry.coordinates.map(([x, y]) => [y, x]);
        L.polyline(ll, { pane: "bart-lines", color: "#1d2b36", weight: 6, opacity: 0.35, interactive: false }).addTo(lines);
        L.polyline(ll, { pane: "bart-lines", color: safeColor(rt.properties.color), weight: 3.5, opacity: 0.9, interactive: false }).addTo(lines);
      }
      for (const st of (n.stations && n.stations.features) || []) {
        const [x, y] = st.geometry.coordinates;
        L.circleMarker([y, x], { pane: "bart-lines", radius: 4, color: "#1d2b36", weight: 2, fillColor: "#fff", fillOpacity: 1 })
          .bindTooltip(`BART · ${esc(st.properties.name)}`).addTo(lines);
      }
      netLoaded = true;
    }

    async function poll() {
      try {
        const r = await fetch(o.api + "/v1/snapshot", { credentials: "omit", cache: "no-cache" });
        if (!r.ok) throw new Error("snapshot " + r.status);
        const s = await r.json();
        if (valid(s)) { snap = s; received = Date.now() / 1000; }
      } catch (e) { /* keep the last snapshot; draw() decides whether it is still usable */ }
      draw();
    }

    function icon(color, bearing, grey) {
      const c = grey ? "#8a969f" : safeColor(color);
      const rot = Number.isFinite(bearing) ? bearing : 0;
      return L.divIcon({
        className: "bart-train", iconSize: [22, 22], iconAnchor: [11, 11],
        html: `<svg viewBox="0 0 22 22" width="22" height="22" style="transform:rotate(${rot}deg)" aria-hidden="true">` +
          `<path d="M11 2 L17 17 L11 13.5 L5 17 Z" fill="${c}" stroke="#1d2b36" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
      });
    }

    function draw() {
      const now = Date.now() / 1000;
      const st = snap ? stateAt(snap, now, received) : "unavailable";
      if (st === "unavailable") {
        trains.clearLayers(); markers.clear();
        say(snap ? "BART positions are not updating right now." : "Loading BART trains…");
        return;
      }
      say(st === "stale" ? "BART positions are delayed; trains shown where last known." : "");
      const t = st === "live" ? secondsInto(snap, now, received) : Infinity;
      const seen = new Set();
      for (const f of snap.trains.features) {
        const id = f.properties.id || f.properties.tripId;
        seen.add(id);
        const p = frameAt(f, t);
        const ll = [p.coordinate[1], p.coordinate[0]];
        const grey = st === "stale";
        let m = markers.get(id);
        if (!m) {
          m = L.marker(ll, { pane: "bart-trains", icon: icon(f.properties.color, p.bearing, grey), keyboard: false, title: `${f.properties.line || "BART"} train` })
            .bindPopup("").addTo(trains);
          m._b = p.bearing; m._g = grey;
          markers.set(id, m);
        } else {
          m.setLatLng(ll);
          if (Math.abs((m._b ?? 0) - (p.bearing ?? 0)) > 3 || m._g !== grey) { m.setIcon(icon(f.properties.color, p.bearing, grey)); m._b = p.bearing; m._g = grey; }
        }
        m.setPopupContent(popupHtml(f.properties));
      }
      for (const [id, m] of markers) if (!seen.has(id)) { trains.removeLayer(m); markers.delete(id); }
    }

    function start() {
      if (timer || document.hidden || !map.hasLayer(trains)) return;
      loadNetwork().catch(() => say("BART lines could not be loaded."));
      poll();
      timer = setInterval(poll, POLL_MS);
      anim = setInterval(draw, 250);
    }
    function stop() { clearInterval(timer); clearInterval(anim); timer = anim = null; }

    map.on("overlayadd", (e) => { if (e.layer === trains) start(); });
    map.on("overlayremove", (e) => { if (e.layer === trains) { stop(); say(""); } });
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));

    L.control.layers(null, { "BART lines and stations": lines, "BART trains (live)": trains }, { collapsed: false, position: "topright" }).addTo(map);
    map.attributionControl.addAttribution('Trains: <a href="https://demo.bwoops.com/bart-pulse/">BWOOPS</a>, data from BART');
    if (o.on) { lines.addTo(map); trains.addTo(map); start(); }
    const handle = { lines, trains, start, stop, _state: () => ({ snap: !!snap, polling: !!timer, markers: markers.size, lines: lines.getLayers().length }) };
    api.last = handle;
    return handle;
  }

  const api = { frameAt, lerpBearing, valid, secondsInto, state, stateAt, popupHtml, routesToDraw, safeColor, attach };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LMSTrains = api;
})(typeof window !== "undefined" ? window : globalThis);
