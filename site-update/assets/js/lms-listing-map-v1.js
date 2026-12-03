/* Lake Merritt Station: fills the Direx template's map slot (.listing-map) with a live map.
   Same sources as the rest of the platform, nothing copied:
   - verified places: /directory-data/catalog-v2.json (this site)
   - BART lines, stations, live trains: https://positioning.bwoops.com (BWOOPS), animated with /map/trains.js
   - LakeGrid lawn grid and 360 views: https://500grandlive.com/lakegrid/ (500 Grand Live)
   Map engine: MapLibre GL + OpenFreeMap (no key). Spec: asi360-projects specs/platform/map-engine. */
(function () {
  "use strict";
  var slot = document.querySelector(".listing-map");
  if (!slot) return;
  var LIB = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl";
  var STYLE = "https://tiles.openfreemap.org/styles/liberty";
  var BWOOPS = "https://positioning.bwoops.com";
  var LAKEGRID = "https://500grandlive.com/lakegrid";
  var GRID4 = LAKEGRID + "/grid4/";
  var VIEW360 = LAKEGRID + "/sphere.html?img=" + LAKEGRID + "/360/spheres/zone-a2-sphere-3s.jpg&rot=1&bright=1.12";
  var CENTER = [-122.2585, 37.8045];

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var GROUPS = [
    ["eat", "#c47a12", /restaurant|cafe|fast_food|bar|pub|bakery|ice_cream|food|biergarten|deli|confectionery|beverages|wine|alcohol/],
    ["shop", "#c4513a", /shop|clothes|supermarket|convenience|gift|books|jewelry|florist|hardware|furniture|mall|department/],
    ["health", "#2f6fb5", /doctor|dentist|pharmacy|clinic|hospital|veterinary|optician|chemist|health/],
    ["community", "#3f8f4f", /park|school|place_of_worship|library|community|kindergarten|college|university|playground|garden/],
    ["do", "#6b54b8", /theatre|cinema|museum|arts|gallery|attraction|events|nightclub|music|fitness|sports|hotel|guest_house/]
  ];
  function groupOf(cat) { cat = String(cat || ""); for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i][2].test(cat)) return GROUPS[i]; return ["other", "#1f7f86"]; }

  function load(tag, attrs) { return new Promise(function (ok, bad) { var el = document.createElement(tag); for (var k in attrs) el[k] = attrs[k]; el.onload = ok; el.onerror = bad; document.head.appendChild(el); }); }

  // Replace the template's placeholder embed with the map container, keeping the slot and its animation classes.
  var height = (slot.querySelector("iframe") || {}).height || 520;
  slot.innerHTML = '<div id="lms-map" style="position:relative;width:100%;height:' + height + 'px;border-radius:20px;overflow:hidden"></div>' +
    '<div class="lms-map-bar" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;font-size:14px">' +
    '<span class="custom-checkbox lms-toggle" style="display:inline-block;margin-right:16px"><input type="checkbox" id="lms-l-places" checked><label for="lms-l-places">Places</label></span>' +
    '<span class="custom-checkbox lms-toggle" style="display:inline-block;margin-right:16px"><input type="checkbox" id="lms-l-trains" checked><label for="lms-l-trains">BART trains (live)</label></span>' +
    '<span class="custom-checkbox lms-toggle" style="display:inline-block;margin-right:16px"><input type="checkbox" id="lms-l-grid" checked><label for="lms-l-grid">Lawn grid</label></span>' +
    '<a class="vs-btn style4" style="padding:6px 14px" href="' + VIEW360 + '" target="_blank" rel="noopener">360&deg; lake view</a>' +
    '<a class="vs-btn style4" style="padding:6px 14px" href="' + GRID4 + '" target="_blank" rel="noopener">Book a lawn spot</a>' +
    '<span id="lms-map-note" style="color:#5a6b78"></span></div>';

  Promise.all([load("link", { rel: "stylesheet", href: LIB + ".css" }), load("script", { src: LIB + ".js" }),
               load("script", { src: "/map/trains.js" }).catch(function () { return null; })]).then(start).catch(function () {
    document.getElementById("lms-map-note").textContent = "The map could not load. The list of places still works.";
  });

  function start() {
    var maplibregl = window.maplibregl, T = window.LMSTrains;
    var map = new maplibregl.Map({ container: "lms-map", style: STYLE, center: CENTER, zoom: 14, attributionControl: { compact: true } });
    window.LMSListingMap = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    map.on("load", function () {
      addPlaces(map);
      addGrid(map);
      if (T) addTrains(map, T);
      map.getStyle().layers.forEach(function (l) { if (/^poi/.test(l.id)) map.setPaintProperty(l.id, "icon-opacity", 0.35); });
    });
    toggle(map, "lms-l-places", ["lms-clusters", "lms-cluster-count", "lms-places"]);
    toggle(map, "lms-l-trains", ["lms-bart-lines", "lms-bart-stations", "lms-trains"]);
    toggle(map, "lms-l-grid", ["lms-grid-fill", "lms-grid-line"]);
  }

  function toggle(map, id, layers) {
    document.getElementById(id).addEventListener("change", function (e) {
      layers.forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", e.target.checked ? "visible" : "none"); });
      if (id === "lms-l-trains") map.fire(e.target.checked ? "lms:trains-on" : "lms:trains-off");
    });
  }

  function addPlaces(map) {
    fetch("/directory-data/catalog-v2.json").then(function (r) { return r.json(); }).then(function (rows) {
      var features = rows.filter(function (p) { return p.latitude && p.longitude; }).map(function (p) {
        var g = groupOf(p.category);
        return { type: "Feature", geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
          properties: { id: p.id, name: p.name, category: String(p.category || "").replace(/_/g, " "), color: g[1],
            hours: p.hours || "", address: p.address || "", verified: p.verification === "verified_open" ? "Verified open" : "Likely open" } };
      });
      map.addSource("lms-places", { type: "geojson", data: { type: "FeatureCollection", features: features }, cluster: true, clusterMaxZoom: 15, clusterRadius: 42 });
      map.addLayer({ id: "lms-clusters", type: "circle", source: "lms-places", filter: ["has", "point_count"],
        paint: { "circle-color": "#13213b", "circle-opacity": 0.85, "circle-stroke-color": "#d6a640", "circle-stroke-width": 2,
          "circle-radius": ["step", ["get", "point_count"], 14, 25, 18, 100, 24] } });
      map.addLayer({ id: "lms-cluster-count", type: "symbol", source: "lms-places", filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 12 }, paint: { "text-color": "#ffffff" } });
      map.addLayer({ id: "lms-places", type: "circle", source: "lms-places", filter: ["!", ["has", "point_count"]],
        paint: { "circle-color": ["get", "color"], "circle-radius": 6, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } });
      map.on("click", "lms-clusters", function (e) {
        var f = e.features[0];
        map.getSource("lms-places").getClusterExpansionZoom(f.properties.cluster_id).then(function (z) { map.easeTo({ center: f.geometry.coordinates, zoom: z }); });
      });
      map.on("click", "lms-places", function (e) {
        var p = e.features[0].properties;
        new window.maplibregl.Popup({ offset: 10 }).setLngLat(e.features[0].geometry.coordinates).setHTML(
          "<b>" + esc(p.name) + "</b><br>" + esc(p.category) + " &middot; " + esc(p.verified) +
          (p.hours ? "<br>" + esc(p.hours) : "") + (p.address ? "<br>" + esc(p.address) : "") +
          '<br><a href="/business-details?id=' + encodeURIComponent(p.id) + '">Details</a>').addTo(map);
      });
      ["lms-clusters", "lms-places"].forEach(function (l) {
        map.on("mouseenter", l, function () { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", l, function () { map.getCanvas().style.cursor = ""; });
      });
      document.getElementById("lms-map-note").textContent = features.length.toLocaleString() + " verified places";
    });
  }

  function addGrid(map) {
    // LakeGrid's lawn squares (500 Grand Live). Shown from street zoom; each square links to Grid4 booking.
    fetch(LAKEGRID + "/data/grass-cells.geojson").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (g) {
      map.addSource("lms-grid", { type: "geojson", data: g });
      map.addLayer({ id: "lms-grid-fill", type: "fill", source: "lms-grid", minzoom: 15.5, paint: { "fill-color": "#9bd14b", "fill-opacity": 0.28 } });
      map.addLayer({ id: "lms-grid-line", type: "line", source: "lms-grid", minzoom: 15.5, paint: { "line-color": "#4f7d1d", "line-width": 0.6, "line-opacity": 0.7 } });
      map.on("click", "lms-grid-fill", function (e) {
        var p = e.features[0].properties;
        new window.maplibregl.Popup().setLngLat(e.lngLat).setHTML("<b>Lawn square " + esc(p.id) + "</b><br>Zone " + esc(p.zone) +
          '<br><a href="' + GRID4 + '" target="_blank" rel="noopener">Book in Grid4</a> &middot; <a href="' + VIEW360 + '" target="_blank" rel="noopener">360&deg; view</a>').addTo(map);
      });
    }).catch(function () { var c = document.getElementById("lms-l-grid"); if (c) c.parentNode.style.display = "none"; });
  }

  function addTrains(map, T) {
    var snap = null, received = 0, poll = null, anim = null;
    fetch(BWOOPS + "/v1/network", { credentials: "omit" }).then(function (r) { return r.json(); }).then(function (n) {
      map.addSource("lms-bart-lines", { type: "geojson", data: { type: "FeatureCollection", features: T.routesToDraw(n.routes) } });
      map.addLayer({ id: "lms-bart-lines", type: "line", source: "lms-bart-lines", paint: { "line-color": ["get", "color"], "line-width": 3.5, "line-opacity": 0.85 } }, "lms-clusters");
      map.addSource("lms-bart-stations", { type: "geojson", data: n.stations });
      map.addLayer({ id: "lms-bart-stations", type: "circle", source: "lms-bart-stations", paint: { "circle-radius": 4.5, "circle-color": "#ffffff", "circle-stroke-color": "#13213b", "circle-stroke-width": 2 } });
      map.addSource("lms-trains", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "lms-trains", type: "circle", source: "lms-trains", paint: { "circle-radius": 7, "circle-color": ["get", "color"],
        "circle-stroke-color": "#13213b", "circle-stroke-width": 2.5, "circle-opacity": ["case", ["get", "stale"], 0.45, 1] } });
      map.on("click", "lms-trains", function (e) { new window.maplibregl.Popup({ offset: 10 }).setLngLat(e.features[0].geometry.coordinates).setHTML(e.features[0].properties.popup).addTo(map); });
      startTrains();
    }).catch(function () {});
    function fetchSnap() {
      fetch(BWOOPS + "/v1/snapshot", { credentials: "omit", cache: "no-cache" }).then(function (r) { return r.json(); })
        .then(function (s) { if (T.valid(s)) { snap = s; received = Date.now() / 1000; } }).catch(function () {});
    }
    function draw() {
      if (!snap || !map.getSource("lms-trains")) return;
      var now = Date.now() / 1000, st = T.stateAt(snap, now, received);
      var t = st === "live" ? T.secondsInto(snap, now, received) : Infinity;
      var feats = st === "unavailable" ? [] : snap.trains.features.map(function (f) {
        var p = T.frameAt(f, t);
        return { type: "Feature", geometry: { type: "Point", coordinates: p.coordinate },
          properties: { color: T.safeColor(f.properties.color), stale: st === "stale", popup: T.popupHtml(f.properties) } };
      });
      map.getSource("lms-trains").setData({ type: "FeatureCollection", features: feats });
    }
    function startTrains() { if (poll || document.hidden) return; fetchSnap(); poll = setInterval(fetchSnap, 5000); anim = setInterval(draw, 250); }
    function stopTrains() { clearInterval(poll); clearInterval(anim); poll = anim = null; }
    map.on("lms:trains-on", startTrains); map.on("lms:trains-off", stopTrains);
    document.addEventListener("visibilitychange", function () { document.hidden ? stopTrains() : startTrains(); });
  }
})();
