{
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const C = {blue:"#0077BA", orange:"#F39200", navy:"#062B45", pale:"#CFE3F1", grey:"#9FB6C6"};
const DATA = window.DECK_DATA, CELLS = window.DECK_CELLS;

/* ---------------- slides ---------------- */
const slides = [...document.querySelectorAll(".slide")];
const notes = document.getElementById("notes");
let cur = -1;
slides.forEach((s, i) => { const n = document.createElement("div"); n.className = "num"; n.textContent = i + 1; s.appendChild(n); });
function go(i) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  if (i === cur) return;
  if (cur >= 0) slides[cur].classList.remove("on");
  cur = i; const s = slides[i]; s.classList.add("on");
  if (location.hash !== "#" + (i + 1)) history.replaceState(null, "", "#" + (i + 1));
  const a = s.querySelector("aside"); notes.textContent = a ? a.textContent.trim() : "";
  s.querySelectorAll(".map").forEach(initMap);
  if (s.id === "lite") { initLite(); worker.warm(); }
}
function fromHash() { const n = parseInt(location.hash.slice(1), 10); go(isNaN(n) ? 0 : n - 1); }
window.addEventListener("hashchange", fromHash);
document.addEventListener("keydown", e => {
  const t = e.target.tagName;
  if (t === "TEXTAREA" || t === "INPUT" || t === "SELECT") { if (e.key === "Escape") e.target.blur(); return; }
  if (["ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); go(cur + 1); }
  else if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); go(cur - 1); }
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(slides.length - 1);
  else if (e.key === "n" || e.key === "N") notes.classList.toggle("on");
});
// phones: swipe left/right, or tap the outer fifth of the screen; maps, code and forms keep their touches
// pointer events work the same in Firefox, Chrome and Safari; #deck has touch-action:none so the browser doesn't steal the swipe
let t0 = null;
const busy = el => el.closest(".map, #coast .seg, .cell, form, a, button, input, select, textarea, #notes");
document.addEventListener("pointerdown", e => {
  t0 = e.isPrimary && !busy(e.target) ? {x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse"} : null;
});
document.addEventListener("pointercancel", () => { t0 = null; });
document.addEventListener("pointerup", e => {
  if (!t0) return;
  const dx = e.clientX - t0.x, dy = e.clientY - t0.y, w = innerWidth;
  if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(cur + (dx < 0 ? 1 : -1));
  else if (t0.touch && Math.abs(dx) < 10 && Math.abs(dy) < 10) { if (e.clientX > 0.8 * w) go(cur + 1); else if (e.clientX < 0.2 * w) go(cur - 1); }
  t0 = null;
});

/* ---------------- colours ---------------- */
function mix(a, b, t) {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
function ramp(t) { return t < .55 ? mix(C.pale, C.blue, t / .55) : mix(C.blue, C.orange, (t - .55) / .45); }
const PART_COLORS = [C.blue, C.orange, C.navy, "#7A8C99", "#5FB0E0", "#B86E00"];

/* ---------------- network maps ---------------- */
const maps = {};            // cell id -> NetMap
const state = {};           // cell id -> {picks, blocked}
for (const id in CELLS) state[id] = JSON.parse(JSON.stringify(CELLS[id].state));

class NetMap {
  constructor(el, net) {
    this.el = el; this.net = net; this.d = DATA[net] || net; this.directed = net === "inpe_drive";
    this.map = L.map(el, {zoomControl: true, attributionControl: true, preferCanvas: true, zoomSnap: .25});
    L.tileLayer(TILES, {attribution: ATTR, maxZoom: 19}).addTo(this.map);
    this.r = L.canvas({tolerance: 7, padding: .3});
    this.overlay = L.layerGroup().addTo(this.map);
    this.legend = document.createElement("div"); this.legend.className = "legend"; this.legend.hidden = true; el.appendChild(this.legend);
    this.draw();
  }
  draw() {
    if (this.base) this.base.remove();
    this.base = L.layerGroup().addTo(this.map);
    this.edges = {}; this.lines = []; this.nodes = {}; this.pos = {};
    for (const [id, lon, lat] of this.d.nodes) this.pos[id] = [lat, lon];
    for (const e of this.d.edges) {
      const [id, u, v, len, hw, name, oneway, geom] = e;
      const ll = geom.map(([x, y]) => [y, x]);
      const pl = L.polyline(ll, {renderer: this.r, color: C.grey, weight: 2.5, opacity: .9, interactive: true});
      pl.e = e; pl.addTo(this.base); this.lines.push(pl);
      this.edges[u + "-" + v] = pl;
      if (!this.directed && !this.edges[v + "-" + u]) this.edges[v + "-" + u] = pl;
      if (this.directed && oneway) this.arrow(ll);
      pl.on("click", ev => { L.DomEvent.stop(ev); this.onEdge && this.onEdge(e); });
    }
    for (const [id] of this.d.nodes) {
      this.nodes[id] = L.circleMarker(this.pos[id], {renderer: this.r, radius: 2.6, color: "#fff", weight: 1, fillColor: C.navy, fillOpacity: 1, interactive: false}).addTo(this.base);
    }
    const b = L.latLngBounds(Object.values(this.pos));
    this.bounds = b; this.map.fitBounds(b, {padding: [16, 16]});
  }
  arrow(ll) {
    if (ll.length < 2) return;
    const m = Math.floor((ll.length - 1) / 2), a = ll[m], b = ll[m + 1];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = Math.cos(mid[0] * Math.PI / 180);
    let dx = (b[1] - a[1]) * k, dy = b[0] - a[0]; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
    const s = 0.00009, w = 0.00005;
    const tip = [mid[0] + dy * s, mid[1] + dx * s / k];
    const l = [mid[0] - dy * s * .3 + dx * w, mid[1] - dx * s * .3 / k - dy * w / k];
    const r = [mid[0] - dy * s * .3 - dx * w, mid[1] - dx * s * .3 / k + dy * w / k];
    L.polygon([tip, l, r], {renderer: this.r, stroke: false, fillColor: C.navy, fillOpacity: .85, interactive: false}).addTo(this.base);
  }
  resetStyle() {
    this.overlay.clearLayers(); this.legend.hidden = true;
    for (const pl of this.lines) pl.setStyle({color: C.grey, weight: 2.5, dashArray: null, opacity: .9});
    for (const id in this.nodes) this.nodes[id].setStyle({fillColor: C.navy, radius: 2.6});
  }
  apply(p, st) {
    this.resetStyle();
    if (p.kind === "values") this.values(p);
    if (p.kind === "routes") this.routes(p.routes);
    if (p.kind === "parts") this.parts(p.parts, st);
    this.marks(st);
  }
  values(p) {
    const vals = p.items.map(it => it[it.length - 1]);
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const inv = /^steps/.test(p.label);
    const tOf = v => { let t = (v - lo) / span; if (p.on === "edges") t = Math.sqrt(t); return inv ? 1 - t : t; };
    if (p.on === "nodes") {
      for (const id in this.nodes) this.nodes[id].setStyle({fillColor: "#D5DEE5", radius: 2});
      for (const [id, v] of p.items) { const t = tOf(v), n = this.nodes[id]; if (n) { n.setStyle({fillColor: ramp(t), radius: 3 + 4 * t}); n.bringToFront(); } }
    } else {
      const sorted = [...p.items].sort((a, b) => a[2] - b[2]);
      for (const [u, v, val] of sorted) { const pl = this.edges[u + "-" + v]; if (pl) { const t = tOf(val); pl.setStyle({color: ramp(t), weight: 2 + 5 * t}); pl.bringToFront(); } }
      for (const id in this.nodes) this.nodes[id].setStyle({radius: 1.6});
    }
    const fmt = x => Math.abs(x) >= 100 ? Math.round(x).toLocaleString("en") : +x.toFixed(2);
    const [a, b] = inv ? [hi, lo] : [lo, hi];
    this.legend.innerHTML = `<div>${esc(p.label)}</div><div class="ramp"></div><div class="ends"><span>${fmt(a)}</span><span>${fmt(b)}</span></div>`;
    this.legend.hidden = false;
  }
  path(route) {
    const ll = [];
    for (let i = 0; i < route.length - 1; i++) {
      const u = route[i], v = route[i + 1];
      let pl = this.edges[u + "-" + v], g;
      if (pl) { g = pl.getLatLngs(); if (pl.e[1] !== u) g = [...g].reverse(); } else g = [this.pos[u], this.pos[v]];
      ll.push(...g);
    }
    return ll;
  }
  routes(rs) {
    rs.forEach((r, i) => L.polyline(this.path(r), i === 0 ? {color: C.orange, weight: 7, opacity: .95} : {color: C.blue, weight: 4, dashArray: "8 7", opacity: 1}).addTo(this.overlay));
  }
  parts(parts, st) {
    const where = {};
    parts.forEach((p, i) => p.forEach(n => where[n] = i));
    for (const pl of this.lines) { const [, u, v] = pl.e; const i = where[u]; pl.setStyle({color: i === where[v] ? PART_COLORS[Math.min(i, 5)] : C.grey, weight: i === where[v] && i > 0 ? 4.5 : 3}); }
    for (const id in this.nodes) this.nodes[id].setStyle({fillColor: PART_COLORS[Math.min(where[id] ?? 0, 5)], radius: where[id] > 0 ? 3.6 : 2.4});
    for (const [u, v] of st.blocked || []) {
      const pl = this.edges[u + "-" + v]; if (pl) pl.setStyle({color: "#000", weight: 5, dashArray: "3 6"});
    }
    this.legend.innerHTML = `<b style="color:${C.blue}">●</b> largest piece &nbsp; <b style="color:${C.orange}">●</b> cut off &nbsp; <b>- -</b> blocked`;
    this.legend.hidden = false;
  }
  marks(st) {
    (st.picks || []).forEach((n, i) => { if (this.pos[n]) L.circleMarker(this.pos[n], {radius: 9, color: "#fff", weight: 3, fillColor: i ? C.blue : C.orange, fillOpacity: 1}).bindTooltip(i ? "B" : "A", {permanent: true, direction: "top", offset: [0, -8]}).addTo(this.overlay); });
  }
  nearest(latlng) {
    const p = this.map.latLngToContainerPoint(latlng); let best = null, bd = 30;
    for (const id in this.pos) { const q = this.map.latLngToContainerPoint(this.pos[id]); const d = p.distanceTo(q); if (d < bd) { bd = d; best = +id; } }
    return best;
  }
  show() { this.map.invalidateSize(); }
}

function initMap(el) {
  if (el.id === "snmap") return;
  const cid = el.dataset.cell;
  if (maps[cid]) { maps[cid].show(); return; }
  const m = new NetMap(el, el.dataset.net); maps[cid] = m;
  const mode = el.dataset.mode;
  if (mode === "pick2" || mode === "pick1") {
    m.map.on("click", ev => {
      const n = m.nearest(ev.latlng); if (n === null) return;
      const st = state[cid];
      if (mode === "pick1") st.picks = [n];
      else st.picks = st.picks.length >= 2 ? [n] : [...st.picks, n];
      if (st.picks.length === (mode === "pick1" ? 1 : 2)) runCell(cid); else m.apply({kind: "none"}, st);
    });
  }
  if (mode === "block") {
    m.onEdge = e => {
      const st = state[cid], u = e[1], v = e[2];
      const i = st.blocked.findIndex(([a, b]) => (a === u && b === v) || (a === v && b === u));
      if (i >= 0) st.blocked.splice(i, 1); else st.blocked.push([u, v]);
      runCell(cid);
    };
  }
  setTimeout(() => { m.show(); m.map.fitBounds(m.bounds, {padding: [16, 16]}); const last = CELLS[cid].show.at(-1); if (last) m.apply(last, state[cid]); }, 30);
}

/* ---------------- python (main thread, for the code cells) ---------------- */
const pyst = document.getElementById("pyst");
let py = null;
const pyReady = (async () => {
  await new Promise((ok, bad) => { const s = document.createElement("script"); s.src = PYODIDE + "pyodide.js"; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  py = await loadPyodide({indexURL: PYODIDE});
  await py.loadPackage("networkx");
  py.FS.writeFile("deck_lib.py", window.DECK_LIB);
  py.runPython("import sys, json\nsys.path.insert(0, '.')\nimport networkx as nx, deck_lib\nfrom js import deckSink\ndeck_lib.set_sink(lambda p: deckSink(json.dumps(p)))");
  for (const name in DATA) { py.globals.set("_s", JSON.stringify(DATA[name])); py.runPython(`deck_lib.register(${JSON.stringify(name)}, json.loads(_s))`); }
  pyst.textContent = "Python: ready";
  return py;
})().catch(e => { pyst.textContent = "Python could not load (offline?). Cached results still shown."; throw e; });

let sinkTo = null;
window.deckSink = s => { if (sinkTo) sinkTo.push(JSON.parse(s)); };

const cellEls = {};
document.querySelectorAll(".cell").forEach(el => {
  const id = el.dataset.cell, c = CELLS[id];
  el.innerHTML = `<textarea spellcheck="false" aria-label="Python code"></textarea><div class="bar"><button type="button">Run ▶</button><span class="badge">cached result, computed before class</span></div><pre></pre>`;
  const ta = el.querySelector("textarea"); ta.value = c.code; ta.rows = c.code.split("\n").length;
  ta.addEventListener("keydown", e => { if (e.key === "Tab") { e.preventDefault(); ta.setRangeText("    ", ta.selectionStart, ta.selectionEnd, "end"); } if (e.key === "Enter" && (e.ctrlKey || e.shiftKey)) { e.preventDefault(); runCell(id); } });
  el.querySelector("pre").textContent = c.out;
  el.querySelector("button").onclick = () => runCell(id);
  cellEls[id] = el;
});

async function runCell(id) {
  const el = cellEls[id], btn = el.querySelector("button"), badge = el.querySelector(".badge"), pre = el.querySelector("pre");
  btn.disabled = true; badge.className = "badge"; badge.textContent = py ? "running…" : "waiting for Python to load…";
  try { await pyReady; } catch { badge.textContent = "Python is not available offline"; btn.disabled = false; return; }
  await new Promise(r => setTimeout(r, 20));
  const out = [], shown = []; sinkTo = shown;
  py.setStdout({batched: s => out.push(s)}); py.setStderr({batched: s => out.push(s)});
  py.globals.set("_code", el.querySelector("textarea").value);
  py.globals.set("_state", JSON.stringify(state[id]));
  const t0 = performance.now(); let err = null;
  try {
    py.runPython("deck_lib.set_state(**json.loads(_state))\n_env = {'nx': nx, **{k: getattr(deck_lib, k) for k in ['load', 'picks', 'blocked', 'show', 'show_route', 'show_parts']}}\nexec(_code, _env)");
  } catch (e) { err = String(e.message || e).trim().split("\n").filter(l => !/File "<exec>"|^\s*\^+\s*$/.test(l)).slice(-2).join("\n"); }
  sinkTo = null;
  pre.className = err ? "err" : ""; pre.textContent = out.join("\n") + (err ? (out.length ? "\n" : "") + err : "");
  badge.className = "badge live"; badge.textContent = `computed live in your browser · ${((performance.now() - t0) / 1000).toFixed(2)} s`;
  btn.disabled = false;
  const m = maps[id];
  if (m) { if (shown.length) m.apply(shown.at(-1), state[id]); else m.apply({kind: "none"}, state[id]); }
}

/* ---------------- hook: the coastal road ---------------- */
{
  const towns = ["Bertioga", "Boracéia", "Barra do Una", "Juquehy", "Barra do Sahy", "Camburi", "Boiçucanga", "Maresias", "Toque-Toque", "São Sebastião", "Caraguatatuba"];
  const W = 1200, H = 360, n = towns.length;
  const P = towns.map((t, i) => { const f = i / (n - 1); return [190 + f * (W - 400), 270 - Math.sin(f * Math.PI) * 60 - f * 70]; });
  const cut = new Set();
  const box = document.getElementById("coast");
  function render() {
    const reach = new Set([0, n - 1]);
    for (let i = 1; i < n; i++) if (!cut.has(i - 1) && reach.has(i - 1)) reach.add(i); else if (cut.has(i - 1)) break;
    for (let i = n - 2; i >= 0; i--) if (!cut.has(i) && reach.has(i + 1)) reach.add(i); else if (cut.has(i)) break;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Schematic of the coastal highway linking villages between Bertioga and Caraguatatuba">`;
    s += `<text x="${W / 2}" y="${H - 14}" text-anchor="middle" style="fill:#4A5D6B;font-style:italic;font-size:20px">Atlantic Ocean</text>`;
    s += `<text x="${W / 2}" y="40" text-anchor="middle" style="fill:#4A5D6B;font-style:italic;font-size:20px">Serra do Mar</text>`;
    const [x0, y0] = P[0], [x1, y1] = P[n - 1];
    s += `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - 150}" stroke="#062B45" stroke-width="8"/><text class="exit" x="${x0 + 14}" y="${y0 - 130}">SP-098 · to São Paulo</text>`;
    s += `<line x1="${x1}" y1="${y1}" x2="${x1}" y2="${y1 - 120}" stroke="#062B45" stroke-width="8"/><text class="exit" text-anchor="end" x="${x1 - 14}" y="${y1 - 100}">Tamoios SP-099 · to São José dos Campos</text>`;
    for (let i = 0; i < n - 1; i++) s += `<line class="seg${cut.has(i) ? " cut" : ""}" data-i="${i}" x1="${P[i][0]}" y1="${P[i][1]}" x2="${P[i + 1][0]}" y2="${P[i + 1][1]}"><title>Block or reopen this segment</title></line>`;
    P.forEach(([x, y], i) => { s += `<circle class="town${reach.has(i) ? "" : " iso"}" cx="${x}" cy="${y}" r="13"/>`; if (i > 0 && i < n - 1) s += `<text transform="translate(${x + 6},${y + 30}) rotate(35)">${towns[i]}</text>`; else s += `<text x="${x + (i ? 22 : -22)}" text-anchor="${i ? "start" : "end"}" y="${y + 6}" style="font-weight:700">${towns[i]}</text>`; });
    box.innerHTML = s + "</svg>";
    box.querySelectorAll(".seg").forEach(l => l.addEventListener("click", () => { const i = +l.dataset.i; cut.has(i) ? cut.delete(i) : cut.add(i); render(); }));
  }
  render();
}

/* ---------------- 18-city ranking ---------------- */
{
  const R = [["Berlin", .91], ["Buenos Aires", .91], ["Barcelona", .90], ["Paris", .90], ["Atlanta", .90], ["Los Angeles", .89], ["Salt Lake City", .89], ["Beijing", .83], ["Toulouse", .82], ["Wichita", .80], ["São Paulo", .80], ["Rio de Janeiro", .67], ["Amsterdam", .66], ["Manhattan", .56], ["Madrid", .54], ["London", .31], ["São José dos Campos", .28], ["Cardiff", .28]];
  document.getElementById("bars").innerHTML = R.map(([c, v]) => { const me = c === "São José dos Campos"; return `<span class="${me ? "me-l" : ""}">${c}</span><div><div class="b${me ? " me" : ""}" style="width:${v * 100}%"></div></div><span class="v">${Math.round(v * 100)}%</span>`; }).join("");
}

/* ---------------- homework copy ---------------- */
document.getElementById("hwcopy").onclick = async ev => {
  try { await navigator.clipboard.writeText(document.getElementById("hwcode").textContent); ev.target.textContent = "Copied"; } catch { ev.target.textContent = "Select the code and copy it"; }
};

/* ---------------- streetnets lite ---------------- */
const worker = (() => {
  let w = null, seq = 0; const wait = {};
  const src = `importScripts("${PYODIDE}pyodide.js");
let py, ready;
async function init(lib) {
  py = await loadPyodide({indexURL: "${PYODIDE}"});
  await py.loadPackage(["micropip", "networkx", "geopandas", "requests"]);
  await py.runPythonAsync("import micropip\\nawait micropip.install(['osmnx', 'pyodide-http'])\\nimport pyodide_http\\npyodide_http.patch_all()");
  py.FS.writeFile("deck_lib.py", lib);
  py.runPython("import sys, json\\nsys.path.insert(0, '.')\\nimport deck_lib, osmnx as ox, networkx as nx\\nox.settings.use_cache = False\\nox.settings.overpass_rate_limit = False\\nox.settings.requests_timeout = 90");
}
const JOB = \`
m = json.loads(_m)
if m["cmd"] == "retrieve":
    G, last = None, None
    for url in ["https://overpass-api.de/api", "https://maps.mail.ru/osm/tools/overpass/api", "https://overpass.private.coffee/api"]:
        ox.settings.overpass_url = url
        try:
            G = ox.graph_from_point((m["lat"], m["lon"]), dist=m["dist"], network_type=m["kind"])
            break
        except Exception as e:
            last = e
    if G is None:
        raise last
    d = deck_lib.to_deck_json(G, "retrieved")
    _out = json.dumps({"data": d, "stats": deck_lib.stats(d)})
else:
    deck_lib.register("x", m["data"])
    s = nx.edge_betweenness_centrality(deck_lib.load("x"), weight="length")
    _out = json.dumps([[int(u), int(v), float(b)] for (u, v), b in s.items()])
_out\`;
onmessage = async ev => {
  const m = ev.data;
  try {
    if (!ready) ready = init(m.lib);
    await ready;
    if (m.cmd === "warm") return postMessage({id: m.id, ok: true});
    py.globals.set("_m", JSON.stringify(m));
    postMessage({id: m.id, ok: true, result: py.runPython(JOB)});
  } catch (e) { postMessage({id: m.id, ok: false, error: String(e.message || e).trim().split("\\n").slice(-1)[0]}); }
};`;
  function start() {
    if (w) return;
    w = new Worker(URL.createObjectURL(new Blob([src], {type: "text/javascript"})));
    w.onmessage = ev => { const p = wait[ev.data.id]; delete wait[ev.data.id]; ev.data.ok ? p.ok(ev.data.result) : p.bad(new Error(ev.data.error)); };
  }
  function call(msg) { start(); const id = ++seq; return new Promise((ok, bad) => { wait[id] = {ok, bad}; w.postMessage({...msg, id, lib: window.DECK_LIB}); }); }
  let warmed = null;
  return {call, warm: () => warmed || (warmed = call({cmd: "warm"}).catch(() => {}))};
})();

let lite = null;
function initLite() {
  if (lite) { lite.nm.show(); return; }
  const el = document.getElementById("snmap"), form = document.getElementById("snform");
  const status = document.getElementById("snstatus"), metrics = document.getElementById("snmetrics"), code = document.getElementById("sncode");
  const nm = new NetMap(el, DATA.inpe_campus);
  const groupColor = hw => /^(motorway|trunk)/.test(hw) ? C.orange : /^(primary|secondary|tertiary)/.test(hw) ? C.blue : C.grey;
  let current = {data: DATA.inpe_campus, stats: window.DECK_STATS.inpe_campus};
  let box = null;
  const val = () => ({lat: +form.lat.value, lon: +form.lon.value, dist: +form.dist.value, kind: form.kind.value});
  function drawBox() {
    const {lat, lon, dist} = val(), dl = dist / 111320, dk = dl / Math.cos(lat * Math.PI / 180);
    if (box) box.remove();
    box = L.rectangle([[lat - dl, lon - dk], [lat + dl, lon + dk]], {color: C.navy, weight: 2, fill: false, dashArray: "6 6", interactive: false}).addTo(nm.map);
    code.textContent = `import osmnx as ox\nG = ox.graph_from_point((${lat.toFixed(4)}, ${lon.toFixed(4)}),\n                        dist=${dist}, network_type="${val().kind}")`;
  }
  function paint() {
    nm.resetStyle();
    for (const pl of nm.lines) pl.setStyle({color: groupColor(pl.e[4]), weight: groupColor(pl.e[4]) === C.grey ? 2 : 3.5});
    nm.legend.innerHTML = `<b style="color:${C.orange}">━</b> Group A highways &nbsp; <b style="color:${C.blue}">━</b> Group B arterials &nbsp; <b style="color:${C.grey}">━</b> Group C local`;
    nm.legend.hidden = false;
    const s = current.stats;
    metrics.innerHTML = [["Intersections (nodes)", s.nodes.toLocaleString("en")], ["Street segments (edges)", s.edges.toLocaleString("en")], ["Total street length", s.km + " km"], ["Avg. segment length", s.avg + " m"], ["Group A (highways)", s.A + "%"], ["Group B (arterials)", s.B + "%"], ["Group C (local)", s.C + "%"]].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join("");
  }
  function load(res) { current = res; nm.d = res.data; nm.draw(); paint(); drawBox(); }
  nm.map.on("click", ev => { form.lat.value = ev.latlng.lat.toFixed(6); form.lon.value = ev.latlng.lng.toFixed(6); drawBox(); });
  ["dist", "kind", "lat", "lon"].forEach(k => form[k].addEventListener("change", drawBox));
  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    const v = val(); if (v.dist > 1500) { status.textContent = "Keep the box at 1500 m or less so it stays fast."; return; }
    const key = `sn:${v.lat.toFixed(4)},${v.lon.toFixed(4)},${v.dist},${v.kind}`;
    let hit = null; try { hit = JSON.parse(localStorage.getItem(key)); } catch {}
    if (v.lat.toFixed(4) === "-23.2085" && v.lon.toFixed(4) === "-45.8600" && v.dist === 500 && v.kind === "all") hit = {data: DATA.inpe_campus, stats: window.DECK_STATS.inpe_campus};
    if (hit) { load(hit); status.textContent = "Loaded from this browser's cache."; return; }
    const t0 = performance.now(); status.textContent = "Loading osmnx and downloading from OpenStreetMap… (10–60 s)";
    const tick = setInterval(() => status.textContent = `Downloading from OpenStreetMap… ${Math.round((performance.now() - t0) / 1000)} s`, 1000);
    try {
      const res = JSON.parse(await worker.call({cmd: "retrieve", ...v}));
      try { localStorage.setItem(key, JSON.stringify(res)); } catch {}
      load(res); status.textContent = `Retrieved in ${Math.round((performance.now() - t0) / 1000)} s and saved in this browser.`;
    } catch (e) { status.textContent = "Could not retrieve: " + e.message + ". Try a smaller box or again in a minute."; }
    clearInterval(tick);
  });
  document.getElementById("snbet").onclick = async () => {
    const t0 = performance.now(); status.textContent = "Computing betweenness for every segment…";
    try {
      const items = JSON.parse(await worker.call({cmd: "bet", data: current.data}));
      nm.apply({kind: "values", on: "edges", label: "share of shortest routes", items}, {});
      status.textContent = `Chokepoints in orange · ${((performance.now() - t0) / 1000).toFixed(1)} s`;
    } catch (e) { status.textContent = "Could not compute: " + e.message; }
  };
  lite = {nm}; paint(); drawBox();
  setTimeout(() => { nm.show(); nm.map.fitBounds(nm.bounds, {padding: [16, 16]}); }, 30);
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c])); }

fromHash();
}
