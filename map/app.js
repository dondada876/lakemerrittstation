/* Lake Merritt Station map: verified places and events from Supabase, sign-in by email link,
   saved places per member. Data © OpenStreetMap contributors (ODbL). */
(() => {
  const C = window.LMS_CONFIG;
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n).toLocaleString("en-US");

  const GROUPS = {
    eat: { label: "Eat & drink", v: "--eat" }, shop: { label: "Shop", v: "--shop" },
    health: { label: "Health", v: "--health" }, serve: { label: "Services", v: "--serve" },
    do: { label: "Things to do", v: "--do" }, community: { label: "Parks, schools & community", v: "--community" },
    other: { label: "Other", v: "--other" },
  };
  const groupOf = (p) => {
    if (["food", "cafe", "bar"].includes(p.our_category)) return "eat";
    if (["grocery", "retail"].includes(p.our_category)) return "shop";
    if (p.our_category === "health") return "health";
    if (["services", "bank", "auto_ev"].includes(p.our_category)) return "serve";
    if ((p.sector || "").startsWith("Public")) return "community";
    if (["attraction", "venue", "lodging"].includes(p.our_category)) return "do";
    return "other";
  };
  const nice = (c) => (c || "").replace(/_/g, " ").replace(/^\w/, (x) => x.toUpperCase());
  const color = (g) => getComputedStyle(document.documentElement).getPropertyValue(GROUPS[g].v).trim();

  const S = { places: [], events: [], saved: new Set(), user: null, tab: "places", group: "all", q: "", sel: null, markers: new Map() };

  function toast(m) { const t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500); }

  /* ---------- map ---------- */
  const map = L.map("map", { preferCanvas: true, zoomControl: true }).setView(C.center, 14);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  const evLayer = L.layerGroup().addTo(map);
  // BWOOPS trains (estimated from BART timing), read from the public positioning API. Spec: lms-map-trains.
  if (window.LMSTrains) window.LMSTrains.attach(map, C.trains);

  function drawMarkers() {
    layer.clearLayers(); S.markers.clear();
    for (const p of filtered()) {
      const g = groupOf(p), sel = S.sel && S.sel.id === p.id;
      const m = L.circleMarker([p.lat, p.lng], {
        radius: sel ? 9 : 5.5, weight: sel ? 3 : 1.5, color: sel ? "#14232e" : color(g),
        fillColor: color(g), fillOpacity: p.status === "auto_verified" ? 0.9 : 0.35,
      }).bindTooltip(esc(p.name));
      m.on("click", () => pick(p.id, false));
      m.addTo(layer); S.markers.set(p.id, m);
    }
  }
  function drawEventMarkers() {
    evLayer.clearLayers();
    for (const e of S.events.filter((e) => e.lat && e.lng)) {
      L.marker([e.lat, e.lng], { title: e.title }).bindPopup(`<b>${esc(e.title)}</b><br>${esc(when(e))}<br>${esc(e.venue_name || "")}`).addTo(evLayer);
    }
  }

  /* ---------- list ---------- */
  function filtered() {
    const q = S.q.trim().toLowerCase();
    return S.places.filter((p) => (S.group === "all" || groupOf(p) === S.group) &&
      (!q || p.name.toLowerCase().includes(q) || (p.address || "").toLowerCase().includes(q) || nice(p.category).toLowerCase().includes(q) || (p.cuisine_family || "").toLowerCase().includes(q)));
  }
  function drawChips() {
    const n = {}; S.places.forEach((p) => { const g = groupOf(p); n[g] = (n[g] || 0) + 1; });
    $("chips").innerHTML = `<button class="chip" data-g="all" aria-pressed="${S.group === "all"}">All ${fmt(S.places.length)}</button>` +
      Object.entries(GROUPS).filter(([g]) => n[g]).map(([g, o]) =>
        `<button class="chip" data-g="${g}" aria-pressed="${S.group === g}"><span class="dot" style="background:var(${o.v})"></span>${o.label} ${fmt(n[g])}</button>`).join("");
  }
  function row(p) {
    const g = groupOf(p);
    return `<button class="row" data-id="${esc(p.id)}" aria-current="${S.sel && S.sel.id === p.id}">
      <span class="dot" style="background:var(${GROUPS[g].v})"></span>
      <span style="min-width:0"><span class="nm">${esc(p.name)}</span><span class="sub">${esc(nice(p.category))} · ${(+p.miles_from_center).toFixed(1)} mi</span></span>
      <span class="pill ${p.status === "auto_verified" ? "v" : "l"}">${p.status === "auto_verified" ? "Verified" : "Likely open"}</span></button>`;
  }
  function drawList() {
    const box = $("list"); $("filters").hidden = S.tab !== "places";
    if (S.tab === "places") {
      const list = filtered(); $("count").textContent = `${fmt(list.length)} places · nearest first · checked ${C.checkedOn}`;
      box.innerHTML = list.slice(0, 400).map(row).join("") + (list.length > 400 ? `<p class="empty">Showing the nearest 400. Search or pick a type to narrow down.</p>` : "");
    } else if (S.tab === "events") {
      $("count").textContent = `${S.events.length} upcoming events`;
      box.innerHTML = S.events.length ? S.events.map((e) => `<button class="row" data-ev="${esc(e.id)}"><span class="dot" style="background:var(--gold)"></span>
        <span style="min-width:0"><span class="nm">${esc(e.title)}</span><span class="sub">${esc(when(e))}${e.venue_name ? " · " + esc(e.venue_name) : ""}</span></span><span></span></button>`).join("")
        : `<p class="empty">No upcoming events yet. Parks, schools and venues around the lake are adding their calendars.</p>`;
    } else {
      if (!S.user) { $("count").textContent = "My places"; box.innerHTML = `<p class="empty">Sign in to save places and find them here.</p>`; return; }
      const mine = S.places.filter((p) => S.saved.has(p.id));
      $("count").textContent = `${mine.length} saved`;
      box.innerHTML = mine.length ? mine.map(row).join("") : `<p class="empty">Tap ♡ Save on any place to keep it here.</p>`;
    }
  }
  const when = (e) => {
    const d = e.start_date ? new Date(e.start_date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
    const t = e.all_day ? "all day" : (e.start_time || "").slice(0, 5);
    return [d, t].filter(Boolean).join(" · ");
  };

  /* ---------- detail ---------- */
  function pick(id, pan = true) {
    S.sel = S.places.find((p) => p.id === id) || null;
    drawMarkers(); drawList(); drawDetail();
    if (S.sel && pan) map.setView([S.sel.lat, S.sel.lng], Math.max(map.getZoom(), 16));
  }
  function drawDetail() {
    const p = S.sel, el = $("detail");
    if (!p) { el.hidden = true; return; }
    const saved = S.saved.has(p.id);
    const proof = (p.evidence || "").split("; ").filter((x) => /website live|name on site|phone on site|address on site|hours published|OSM checked/.test(x)).slice(0, 4).join(" · ");
    el.hidden = false;
    el.innerHTML = `<button class="close" aria-label="Close">×</button>
      <div class="eyebrow">${esc(nice(p.category))}${p.cuisine_family && p.cuisine_family !== "Unclassified" ? " · " + esc(p.cuisine_family) : ""}</div>
      <h2>${esc(p.name)}</h2>
      <span class="pill ${p.status === "auto_verified" ? "v" : "l"}">${p.status === "auto_verified" ? "Verified open" : "Likely open"}</span>
      <dl>${p.address ? `<dt>Address</dt><dd>${esc(p.address)}</dd>` : ""}${p.hours ? `<dt>Hours</dt><dd>${esc(p.hours)}</dd>` : ""}
      ${p.phone ? `<dt>Phone</dt><dd><a href="tel:${esc(p.phone.replace(/[^+\d]/g, ""))}">${esc(p.phone)}</a></dd>` : ""}
      ${p.website ? `<dt>Website</dt><dd><a href="${esc(p.website)}" target="_blank" rel="noopener">${esc(p.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""))}</a></dd>` : ""}
      <dt>From the lake</dt><dd>${(+p.miles_from_center).toFixed(1)} miles</dd></dl>
      <div class="acts"><button class="btn primary" id="save">${saved ? "♥ Saved" : "♡ Save"}</button>
      <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}" target="_blank" rel="noopener">Directions</a></div>
      <p class="proof">Checked ${esc(C.checkedOn)}${proof ? ": " + esc(proof) : ""}. Something wrong? Tell us after you sign in.</p>`;
    el.querySelector(".close").onclick = () => { S.sel = null; drawMarkers(); drawList(); drawDetail(); };
    $("save").onclick = () => toggleSave(p.id);
  }

  /* ---------- auth + saved ---------- */
  async function toggleSave(id) {
    if (!S.user) { openAuth(); return; }
    if (S.saved.has(id)) {
      const { error } = await sb.from("lms_place_favorites").delete().eq("place_id", id);
      if (error) return toast("Could not remove it. Try again.");
      S.saved.delete(id);
    } else {
      const { error } = await sb.from("lms_place_favorites").insert({ place_id: id });
      if (error) return toast("Could not save it. Try again.");
      S.saved.add(id); toast("Saved to My places.");
    }
    drawDetail(); if (S.tab === "saved") drawList();
  }
  async function loadSaved() {
    S.saved = new Set();
    if (!S.user) return;
    const { data } = await sb.from("lms_place_favorites").select("place_id");
    (data || []).forEach((r) => S.saved.add(r.place_id));
  }
  function drawWho() {
    $("who").innerHTML = S.user
      ? `<span>${esc(S.user.email)}</span><button class="btn" id="signout">Sign out</button>`
      : `<button class="btn" id="signin">Sign in</button>`;
    if (S.user) $("signout").onclick = async () => { await sb.auth.signOut(); };
    else $("signin").onclick = openAuth;
  }
  function openAuth() { $("authmsg").textContent = ""; $("auth").showModal(); setTimeout(() => $("email").focus(), 50); }
  $("authcancel").onclick = () => $("auth").close();
  $("authform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("email").value.trim();
    if (!email) return;
    $("authsend").disabled = true; $("authmsg").textContent = "Sending…";
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    $("authsend").disabled = false;
    $("authmsg").textContent = error ? `Could not send the link: ${error.message}` : `Check ${email} for your sign-in link. You can close this.`;
  });
  sb.auth.onAuthStateChange(async (_evt, session) => {
    S.user = session ? session.user : null;
    await loadSaved(); drawWho(); drawDetail(); drawList();
  });

  /* ---------- events wiring ---------- */
  document.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    S.tab = b.dataset.tab;
    document.querySelectorAll(".tabs button").forEach((x) => x.setAttribute("aria-selected", x === b));
    drawList();
  });
  $("chips").addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (!b) return; S.group = b.dataset.g; drawChips(); drawMarkers(); drawList(); });
  $("q").addEventListener("input", (e) => { S.q = e.target.value; drawMarkers(); drawList(); });
  $("list").addEventListener("click", (e) => {
    const r = e.target.closest("[data-id]"); if (r) return pick(r.dataset.id);
    const ev = e.target.closest("[data-ev]"); if (!ev) return;
    const x = S.events.find((y) => String(y.id) === ev.dataset.ev);
    if (x && x.lat && x.lng) map.setView([x.lat, x.lng], 16); else if (x && x.source_url) window.open(x.source_url, "_blank", "noopener");
  });

  /* ---------- load ---------- */
  async function loadPlaces() {
    const cols = "id,name,category,our_category,sector,cuisine_family,status,lat,lng,address,phone,website,hours,miles_from_center,evidence";
    let out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("lms_places").select(cols).order("miles_from_center").range(from, from + 999);
      if (error) { $("count").textContent = "Could not load places. Refresh to try again."; return; }
      out = out.concat(data); if (data.length < 1000) break;
    }
    S.places = out;
  }
  async function loadEvents() {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await sb.from("lms_events").select("id,title,start_date,end_date,start_time,all_day,venue_name,lat,lng,source_url")
      .or(`start_date.gte.${today},end_date.gte.${today}`).order("start_date").limit(100);
    S.events = data || [];
  }
  Promise.all([loadPlaces(), loadEvents()]).then(() => { drawChips(); drawMarkers(); drawEventMarkers(); drawList(); });
})();
