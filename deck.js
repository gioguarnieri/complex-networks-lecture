{
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
const TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const ATTR = 'Base map &copy; Esri, HERE, Garmin &middot; streets &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const DATA = window.DECK_DATA, CELLS = window.DECK_CELLS;
// the coast map comes packed (py/build_cache.py, pack_coast): rebuild nodes [id, lon, lat] and edges [u, v, m, ref, geometry, local]
if (window.DECK_COAST) DATA.coast = (p => {
  const [x0, y0] = p.o, k = 1e-5, at = (x, y) => [+(x0 + x * k).toFixed(5), +(y0 + y * k).toFixed(5)];
  const nodes = p.x.map((x, i) => [i, ...at(x, p.y[i])]);
  const edges = p.e.map(([u, v, len, ri, local, steps = []]) => {
    const g = [at(p.x[u], p.y[u])]; let x = p.x[u], y = p.y[u];
    for (let j = 0; j < steps.length; j += 2) { x += steps[j]; y += steps[j + 1]; g.push(at(x, y)); }
    g.push(at(p.x[v], p.y[v]));
    return [u, v, len, p.refs[ri], g, local];
  });
  return {nodes, edges, exits: p.exits, villages: p.villages, disaster: p.disaster};
})(window.DECK_COAST);

// every colour comes from the tokens in tokens.css
const tok = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const C = {};
for (const k of ["net", "node", "rest", "halo", "q1", "q2", "q3", "q4", "c1", "c2", "c3"]) C[k] = tok("--map-" + k);
C.ink = tok("--color-ink"); C.paper = tok("--color-paper-3");
const RAMP = [C.q1, C.q2, C.q3, C.q4];

function baseLayer(map) {
  return L.tileLayer(TILES, {attribution: ATTR, maxNativeZoom: 16, maxZoom: 19}).addTo(map);
}
// a button under the zoom controls; every interactive map gets Reset, which puts the map back as the slide opened
function addButton(map, label, title, fn) {
  let b;
  const Btn = L.Control.extend({options: {position: "topleft"}, onAdd() {
    b = L.DomUtil.create("button", "map-reset");
    b.type = "button"; b.textContent = label; b.title = title;
    L.DomEvent.disableClickPropagation(b);
    L.DomEvent.on(b, "click", e => { L.DomEvent.stop(e); fn(b); });
    return b;
  }});
  new Btn().addTo(map);
  return b;
}
const addReset = (map, fn) => addButton(map, "Reset", "Put this map back as it started", fn);

/* ---------------- slides ---------------- */
const slides = [...document.querySelectorAll(".slide")];
const notes = document.getElementById("notes");
let cur = -1;
slides.forEach((s, i) => {
  const f = document.createElement("div"); f.className = "folio";
  const a = document.createElement("span"); a.textContent = s.dataset.part || "";
  const b = document.createElement("span"); b.textContent = i + 1;
  f.append(a, b); if (s.id !== "hook") s.appendChild(f);
});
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
// pointer events work the same in Firefox, Chrome and Safari; #deck has touch-action:pinch-zoom so the browser doesn't steal the swipe
let t0 = null;
const busy = el => el.closest(".map, .coastbar, .cell, form, a, button, input, select, textarea, #notes");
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

/* ---------------- discrete classes for a metric ---------------- */
// integers with few values (degree): one class each; steps from a start: four bands, nearest darkest;
// anything else: rank classes, the top 1%, 5%, 20% and 50%, the rest in grey
function classify(p) {
  const vals = p.items.map(it => it[it.length - 1]);
  const ints = vals.every(v => Number.isInteger(v));
  const distinct = [...new Set(vals)].sort((a, b) => a - b);
  if (/^steps/.test(p.label)) {
    const bands = [[0, 1, "0 to 1"], [2, 3, "2 to 3"], [4, 5, "4 to 5"], [6, Infinity, "6 or more"]];
    return {classes: bands.map(([lo, hi, label], i) => ({label, col: RAMP[3 - i], w: 3.4 - .6 * i})), of: v => bands.findIndex(([lo, hi]) => v >= lo && v <= hi)};
  }
  if (ints && distinct.length <= 4) {
    const cols = RAMP.slice(4 - distinct.length);
    return {classes: distinct.map((v, i) => ({label: v === 1 && /street/.test(p.label) ? "1, a dead end" : String(v), col: cols[i], w: 2 + i})), of: v => distinct.indexOf(v)};
  }
  const sorted = [...vals].sort((a, b) => b - a), n = sorted.length;
  const cut = f => sorted[Math.max(0, Math.ceil(n * f) - 1)];
  const th = [cut(.5), cut(.2), cut(.05), cut(.01)];
  const classes = [{label: "the rest", col: C.rest, w: 1.6}, {label: "top 50%", col: C.q1, w: 2.4}, {label: "top 20%", col: C.q2, w: 3.4}, {label: "top 5%", col: C.q3, w: 4.6}, {label: "top 1%", col: C.q4, w: 6}];
  return {classes, of: v => v >= th[3] ? 4 : v >= th[2] ? 3 : v >= th[1] ? 2 : v >= th[0] ? 1 : 0};
}
function legendHTML(title, rows) {
  return (title ? `<div class="t">${esc(title)}</div>` : "") + rows.map(([style, label]) => `<div class="k"><span class="sw ${style.cls || ""}" style="${style.css || ""}"></span>${esc(label)}</div>`).join("");
}

/* ---------------- network maps ---------------- */
const maps = {};            // cell id -> NetMap
const state = {};           // cell id -> {picks, blocked}
for (const id in CELLS) state[id] = JSON.parse(JSON.stringify(CELLS[id].state));

class NetMap {
  constructor(el, data, directed) {
    this.el = el; this.d = data; this.directed = !!directed;
    this.r = L.canvas({tolerance: 7, padding: .3});   // one canvas for every layer, so the top canvas never swallows clicks
    this.map = L.map(el, {zoomControl: true, attributionControl: true, preferCanvas: true, renderer: this.r, zoomSnap: .25});
    this.tiles = baseLayer(this.map);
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
      if (!this.directed && this.edges[v + "-" + u]) { this.edges[u + "-" + v] = this.edges[v + "-" + u]; continue; }
      const ll = geom.map(([x, y]) => [y, x]);
      const pl = L.polyline(ll, {renderer: this.r, color: C.net, weight: 2, opacity: .9, interactive: true});
      pl.e = e; pl.addTo(this.base); this.lines.push(pl);
      this.edges[u + "-" + v] = pl;
      if (!this.directed) this.edges[v + "-" + u] = pl;
      if (this.directed && oneway) this.arrow(ll);
      pl.on("click", ev => { L.DomEvent.stop(ev); this.onEdge && this.onEdge(e); });
    }
    for (const [id] of this.d.nodes) {
      this.nodes[id] = L.circleMarker(this.pos[id], {renderer: this.r, radius: 2.4, stroke: false, fillColor: C.node, fillOpacity: 1, interactive: false}).addTo(this.base);
    }
    this.bounds = L.latLngBounds(Object.values(this.pos));
    this.map.fitBounds(this.bounds, {padding: [16, 16]});
  }
  arrow(ll) {
    if (ll.length < 2) return;
    const m = Math.floor((ll.length - 1) / 2), a = ll[m], b = ll[m + 1];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = Math.cos(mid[0] * Math.PI / 180);
    let dx = (b[1] - a[1]) * k, dy = b[0] - a[0]; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
    const s = 0.00011, w = 0.00006;
    const tip = [mid[0] + dy * s, mid[1] + dx * s / k];
    const l = [mid[0] - dy * s * .3 + dx * w, mid[1] - dx * s * .3 / k - dy * w / k];
    const r = [mid[0] - dy * s * .3 - dx * w, mid[1] - dx * s * .3 / k + dy * w / k];
    L.polygon([tip, l, r], {renderer: this.r, stroke: false, fillColor: C.node, fillOpacity: .9, interactive: false}).addTo(this.base);
  }
  resetStyle() {
    this.overlay.clearLayers(); this.legend.hidden = true;
    for (const pl of this.lines) pl.setStyle({color: C.net, weight: 2, dashArray: null, opacity: .9});
    for (const id in this.nodes) this.nodes[id].setStyle({fillColor: C.node, radius: 2.4});
  }
  apply(p, st) {
    this.resetStyle();
    if (p.kind === "values") this.values(p);
    if (p.kind === "routes") this.routes(p.routes);
    if (p.kind === "parts") this.parts(p.parts, st);
    this.marks(st);
  }
  values(p) {
    const {classes, of} = classify(p);
    if (p.on === "nodes") {
      for (const pl of this.lines) pl.setStyle({color: C.rest, weight: 1.6});
      for (const id in this.nodes) this.nodes[id].setStyle({fillColor: C.rest, radius: 1.8});
      for (const [id, v] of p.items) {
        const c = classes[of(v)], n = this.nodes[id];
        if (n && c) { n.setStyle({fillColor: c.col, radius: 1.6 + c.w}); n.bringToFront(); }
      }
      const rows = classes.map(c => [{cls: "dot", css: `background:${c.col}`}, c.label]);
      if (/^steps/.test(p.label)) rows.push([{cls: "dot", css: `background:${C.rest}`}, "not reached"]);
      this.legend.innerHTML = legendHTML(p.label, rows);
    } else {
      for (const pl of this.lines) pl.setStyle({color: C.rest, weight: 1.6});
      const sorted = [...p.items].sort((a, b) => a[2] - b[2]);
      for (const [u, v, val] of sorted) {
        const pl = this.edges[u + "-" + v], c = classes[of(val)];
        if (pl && c) { pl.setStyle({color: c.col, weight: c.w}); pl.bringToFront(); }
      }
      for (const id in this.nodes) this.nodes[id].setStyle({radius: 0});
      const rows = [...classes].reverse().map(c => [{css: `background:${c.col}`}, c.label]);
      if (p.mark) rows.push([{css: `background:${C.ink}`}, "labelled: the highest"]);
      this.legend.innerHTML = legendHTML(p.label, rows);
      if (p.mark) this.markEdge(p.mark);
    }
    this.legend.hidden = false;
  }
  markEdge([u, v]) {
    const pl = this.edges[u + "-" + v]; if (!pl) return;
    const ll = pl.getLatLngs();
    L.polyline(ll, {color: C.halo, weight: 14, opacity: 1, interactive: false}).addTo(this.overlay);
    L.polyline(ll, {color: C.ink, weight: 7, opacity: 1, interactive: false}).addTo(this.overlay);
    const mid = ll[Math.floor(ll.length / 2)];
    const name = pl.e[5] || "unnamed street";
    L.tooltip({permanent: true, direction: "top", offset: [0, -10], className: "street-label"}).setLatLng(mid).setContent(esc(name)).addTo(this.overlay);
  }
  path(route) {
    const ll = [];
    for (let i = 0; i < route.length - 1; i++) {
      const u = route[i], v = route[i + 1];
      const pl = this.edges[u + "-" + v]; let g;
      if (pl) { g = pl.getLatLngs(); if (pl.e[1] !== u) g = [...g].reverse(); } else g = [this.pos[u], this.pos[v]];
      ll.push(...g);
    }
    return ll;
  }
  routes(rs) {
    for (const pl of this.lines) pl.setStyle({color: C.rest, weight: 1.6});
    rs.forEach((r, i) => {
      if (i === 0) L.polyline(this.path(r), {color: C.c1, weight: 6, opacity: 1}).addTo(this.overlay);
      else L.polyline(this.path(r), {color: C.c2, weight: 4.5, dashArray: "9 7", opacity: 1}).addTo(this.overlay);
    });
    this.legend.innerHTML = rs.length > 1
      ? legendHTML("", [[{css: `background:${C.c1}`}, "the way there, A to B"], [{css: `background:${C.c2}`}, "the way back, B to A"]])
      : legendHTML("", [[{css: `background:${C.c1}`}, "shortest route, A to B"]]);
    this.legend.hidden = false;
  }
  parts(parts, st) {
    const where = {}, cols = [C.c1, C.c2, C.c3];
    parts.forEach((p, i) => p.forEach(n => where[n] = i));
    const col = i => i < 3 ? cols[i] : C.rest;
    for (const pl of this.lines) { const [, u, v] = pl.e; const i = where[u]; const same = i === where[v]; pl.setStyle({color: same ? col(i) : C.rest, weight: same && i > 0 ? 3.6 : 2.4}); }
    for (const id in this.nodes) this.nodes[id].setStyle({fillColor: col(where[id] ?? 0), radius: where[id] > 0 ? 3.2 : 2});
    for (const [u, v] of st.blocked || []) {
      const pl = this.edges[u + "-" + v]; if (!pl) continue;
      const ll = pl.getLatLngs();
      L.polyline(ll, {color: C.halo, weight: 12, opacity: 1, interactive: false}).addTo(this.overlay);
      L.polyline(ll, {color: C.ink, weight: 6, dashArray: "4 6", opacity: 1, interactive: false}).addTo(this.overlay);
    }
    const rows = [[{css: `background:${C.c1}`}, "the largest piece"]];
    if (parts.length > 1) rows.push([{css: `background:${C.c2}`}, "cut off"]);
    if (parts.length > 2) rows.push([{css: `background:${C.c3}`}, "cut off, another piece"]);
    rows.push([{cls: "dash"}, "blocked"]);
    this.legend.innerHTML = legendHTML("", rows);
    this.legend.hidden = false;
  }
  marks(st) {
    (st.picks || []).forEach((n, i) => {
      if (!this.pos[n]) return;
      L.circleMarker(this.pos[n], {radius: 8, color: C.paper, weight: 3, fillColor: C.ink, fillOpacity: 1})
        .bindTooltip(i ? "B" : "A", {permanent: true, direction: "top", offset: [0, -8], className: "pick-label"}).addTo(this.overlay);
    });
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
  if (el.id === "coastmap") { initCoast(el); return; }
  if (el.id in PART1) { PART1[el.id](el); return; }
  const cid = el.dataset.cell;
  if (maps[cid]) { maps[cid].show(); return; }
  const m = new NetMap(el, DATA[el.dataset.net], cid === "oneway" || cid === "cor"); maps[cid] = m;
  addReset(m.map, () => resetCell(cid));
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

/* ---------------- Part 1: routes computed in the browser, no Python needed ---------------- */
const ukey = (u, v) => u < v ? u + "-" + v : v + "-" + u;
function adjOf(d, both) {                 // as a car drives (two-way streets are listed both ways), or every street both ways
  const adj = new Map(d.nodes.map(([id]) => [id, []]));
  for (const [, u, v, len] of d.edges) { adj.get(u).push([v, len]); if (both) adj.get(v).push([u, len]); }
  return adj;
}
function dijkstra(adj, s, blocked) {
  const dist = new Map([[s, 0]]), prev = new Map(), done = new Set(), order = [], open = new Set([s]);
  while (open.size) {
    let u = null, du = Infinity;
    for (const k of open) { const dk = dist.get(k); if (dk < du) { du = dk; u = k; } }
    open.delete(u); done.add(u); order.push(u);
    for (const [v, len] of adj.get(u)) {
      if (done.has(v) || (blocked && blocked.has(ukey(u, v)))) continue;
      if (du + len < (dist.get(v) ?? Infinity)) { dist.set(v, du + len); prev.set(v, u); open.add(v); }
    }
  }
  return {dist, prev, order};
}
// how many of all trips (every junction to every other, each on its own shortest route) use each street
function tripShares(adj, blocked) {
  const count = new Map(); let trips = 0;
  for (const s of adj.keys()) {
    const {prev, order} = dijkstra(adj, s, blocked), below = new Map();
    for (let i = order.length - 1; i > 0; i--) {
      const t = order[i], p = prev.get(t), b = (below.get(t) || 0) + 1;
      below.set(p, (below.get(p) || 0) + b);
      count.set(ukey(p, t), (count.get(ukey(p, t)) || 0) + b);
    }
    trips += order.length - 1;
  }
  return {count, trips};
}
const metricsHTML = rows => rows.map(([k, v]) => `<div>${esc(k)}<b>${esc(v)}</b></div>`).join("");
const fitNet = m => setTimeout(() => { m.show(); m.map.fitBounds(m.bounds, {padding: [16, 16]}); }, 30);
const part1 = {};
const PART1 = {
  arrivemap(el) {
    if (part1.arrive) return part1.arrive.show();
    const d = DATA.inpe, m = part1.arrive = new NetMap(el, d, true), adj = adjOf(d);
    m.base.remove();                                          // a plain map: the network appears on the next slide
    const near = ll => { let best, bd = Infinity; for (const id in m.pos) { const [a, b] = m.pos[id]; const dd = (a - ll[0]) ** 2 + (b - ll[1]) ** 2; if (dd < bd) { bd = dd; best = +id; } } return best; };
    const goal = near([-23.2085, -45.8600]);
    const draw = start => {
      const {dist, prev} = dijkstra(adj, start), route = [goal];
      while (route[0] !== start) route.unshift(prev.get(route[0]));
      m.overlay.clearLayers();
      L.polyline(m.path(route), {renderer: m.r, color: C.c1, weight: 6, opacity: 1, interactive: false}).addTo(m.overlay);
      [[start, "You"], [goal, "INPE"]].forEach(([n, t]) => L.circleMarker(m.pos[n], {renderer: m.r, radius: 8, color: C.paper, weight: 3, fillColor: C.ink, fillOpacity: 1, interactive: false})
        .bindTooltip(t, {permanent: true, direction: "top", offset: [0, -8], className: "pick-label"}).addTo(m.overlay));
      document.getElementById("arrivemetrics").innerHTML = metricsHTML([["Distance", (dist.get(goal) / 1000).toFixed(1) + " km"], ["Junctions passed", String(route.length - 2)], ["Street segments", String(route.length - 1)]]);
    };
    m.map.on("click", ev => { const n = near([ev.latlng.lat, ev.latlng.lng]); if (n !== goal) draw(n); });
    const start0 = CELLS.path.state.picks[0];
    addReset(m.map, () => { draw(start0); m.map.fitBounds(m.bounds, {padding: [16, 16]}); });
    fitNet(m); draw(start0);
  },
  graphmap(el) {
    if (part1.graph) return part1.graph.show();
    const m = part1.graph = new NetMap(el, DATA.inpe, false);
    for (const pl of m.lines) pl.geo = pl.getLatLngs();
    const step = k => {
      document.querySelectorAll("#graphsteps button").forEach(b => b.classList.toggle("ghost", +b.dataset.step !== k));
      if (k === 2) m.tiles.remove(); else m.tiles.addTo(m.map);
      el.classList.toggle("bare", k === 2);
      if (k === 0) m.base.remove(); else m.base.addTo(m.map);
      for (const pl of m.lines) { const [, u, v] = pl.e; pl.setLatLngs(k === 2 ? [m.pos[u], m.pos[v]] : pl.geo); pl.setStyle({color: C.net, weight: k === 2 ? 2.4 : 2}); }
      for (const id in m.nodes) m.nodes[id].setStyle({radius: k === 2 ? 4 : 2.4});
    };
    document.querySelectorAll("#graphsteps button").forEach(b => b.onclick = () => step(+b.dataset.step));
    addReset(m.map, () => { step(0); m.map.fitBounds(m.bounds, {padding: [16, 16]}); });
    fitNet(m); step(0);
  },
  flowmap(el) {
    if (part1.flow) return part1.flow.show();
    const d = DATA.inpe, m = part1.flow = new NetMap(el, d, false), adj = adjOf(d, true), blocked = new Set();
    const draw = () => {
      const {count, trips} = tripShares(adj, blocked);
      const items = [...count].map(([k, c]) => { const [u, v] = k.split("-").map(Number); return [u, v, c / trips]; });
      const top = items.reduce((a, b) => b[2] > a[2] ? b : a);
      m.resetStyle();
      m.values({kind: "values", on: "edges", items, label: "share of all trips", mark: [top[0], top[1]]});
      for (const k of blocked) {
        const [u, v] = k.split("-"), pl = m.edges[u + "-" + v]; if (!pl) continue;
        L.polyline(pl.getLatLngs(), {color: C.halo, weight: 12, opacity: 1, interactive: false}).addTo(m.overlay);
        L.polyline(pl.getLatLngs(), {color: C.ink, weight: 6, dashArray: "4 6", opacity: 1, interactive: false}).addTo(m.overlay);
      }
      document.getElementById("flowmetrics").innerHTML = metricsHTML([["Trips counted", trips.toLocaleString("en")], ["Busiest street carries", Math.round(100 * top[2]) + "%"], ["Streets blocked", String(blocked.size)]]);
    };
    m.onEdge = e => { const k = ukey(e[1], e[2]); blocked.has(k) ? blocked.delete(k) : blocked.add(k); draw(); };
    addReset(m.map, () => { blocked.clear(); draw(); m.map.fitBounds(m.bounds, {padding: [16, 16]}); });
    fitNet(m); setTimeout(draw, 40);
  },
};

/* ---------------- the São Sebastião case: São Paulo's north coast ---------------- */
let coast = null;
function initCoast(el) {
  if (coast) { coast.map.invalidateSize(); return; }
  const d = DATA.coast;
  const r = L.canvas({tolerance: 9, padding: .3});
  const map = L.map(el, {zoomControl: true, attributionControl: true, preferCanvas: true, renderer: r, zoomSnap: .25});
  baseLayer(map);
  const pos = {}; for (const [id, lon, lat] of d.nodes) pos[id] = [lat, lon];
  const adj = {}; for (const id in pos) adj[id] = [];
  const blocked = new Set();
  // three widths: the coastal highway, the other main roads, the local streets (residential and the rest)
  const W = {coast: [3.6, 7], road: [1.6, 4], local: [.7, 1.8]};
  const lines = d.edges.map(([u, v, len, ref, geom, local], i) => {
    adj[u].push([v, i]); adj[v].push([u, i]);
    const kind = local ? "local" : /SP-055|BR-101/.test(ref) ? "coast" : "road";
    const pl = L.polyline(geom.map(([x, y]) => [y, x]), {renderer: r, color: C.net, weight: W[kind][0], opacity: local ? .6 : .95, interactive: false});
    pl.main = kind === "coast"; pl.local = !!local; pl.kind = kind; pl.len = len; pl.ends = [u, v]; pl.state = "";
    return pl.addTo(map);
  });
  // a click blocks what is nearest the pointer: one local street, or the main road there with both carriageways
  // (divided highways are two parallel ways in OpenStreetMap, a few pixels apart)
  const px = (pl, p) => { const q = pl.getLatLngs().map(ll => map.latLngToContainerPoint(ll)); let m = Infinity; for (let k = 0; k < q.length - 1; k++) m = Math.min(m, L.LineUtil.pointToSegmentDistance(p, q[k], q[k + 1])); return m; };
  map.on("click", ev => {
    const near = map.containerPointToLatLng(ev.containerPoint.add([12, 12])), far = map.containerPointToLatLng(ev.containerPoint.subtract([12, 12]));
    const box = L.latLngBounds(near, far);
    const cand = lines.map((pl, i) => [i, pl]).filter(([, pl]) => box.intersects(pl.getBounds())).map(([i, pl]) => [i, px(pl, ev.containerPoint), pl]).filter(([, dd]) => dd < 9);
    cand.sort((a, b) => a[1] - b[1]);
    const mains = cand.filter(([, , pl]) => !pl.local), locals = cand.filter(([, , pl]) => pl.local);
    // a main road wins ties: side streets meet it at the same junctions
    const onMain = mains.length && (!locals.length || mains[0][1] <= locals[0][1] + 2);
    const hit = !cand.length ? [] : onMain ? mains.filter(([, dd]) => dd <= mains[0][1] + 3).map(([i]) => i) : [locals[0][0]];
    if (!hit.length) return;
    const reopen = hit.some(i => blocked.has(i));
    hit.forEach(i => reopen ? blocked.delete(i) : blocked.add(i));
    stopSim(); mark(-1); update();
  });
  const marks = L.layerGroup().addTo(map);
  for (const [n, label] of d.exits) {
    const [lat, lon] = pos[n];
    const dir = {"SP-098": "left", "Tamoios": "left", "SP-055": "right", "BR-101": "top"}[label.split(" ")[0]] || "right";
    const off = {left: [-8, 0], right: [8, 0], top: [0, -8]}[dir];
    L.circleMarker(pos[n], {radius: 6, color: C.paper, weight: 2, fillColor: C.ink, fillOpacity: 1, interactive: false})
      .bindTooltip(esc(label), {permanent: true, direction: dir, offset: off, className: "exit-label"}).addTo(map);
  }
  const towns = d.villages.map(([name, lat, lon, node]) => {
    const dot = L.circleMarker([lat, lon], {radius: 4.5, color: C.paper, weight: 2, fillColor: C.ink, fillOpacity: 1, interactive: false}).addTo(map);
    const icon = L.divIcon({className: "", iconSize: [0, 0], html: `<span class="town" style="position:absolute;left:.35rem;bottom:.2rem;white-space:nowrap;transform-origin:0 100%;transform:rotate(-38deg)">${esc(name)}</span>`});
    const m = L.marker([lat, lon], {icon, interactive: false, keyboard: false}).addTo(map);
    return {name, node, dot, m};
  });
  // the closures DER-SP posted from 19 to 21 February 2023, placed with the km posts (py/build_feb2023.py)
  const DIS = d.disaster || {closures: {}, steps: []}, CL = Object.values(DIS.closures);
  function update() {
    const seen = new Set(d.exits.map(([n]) => String(n))), q = [...seen];
    while (q.length) { const a = q.pop(); for (const [b, i] of adj[a]) if (!blocked.has(i) && !seen.has(String(b))) { seen.add(String(b)); q.push(String(b)); } }
    marks.clearLayers();
    let km = 0;
    lines.forEach((pl, i) => {
      const off = !seen.has(String(pl.ends[0])) && !seen.has(String(pl.ends[1]));
      if (off) km += pl.len;
      const state = blocked.has(i) ? "blocked" : off ? "off" : "";
      if (state !== pl.state) {        // restyle only what changed: thousands of streets
        const w = W[pl.kind];
        pl.setStyle(state === "blocked" ? {color: C.ink, weight: pl.local ? 4 : 7, dashArray: "3 5", opacity: 1} : state === "off" ? {color: C.q3, weight: w[1], dashArray: null, opacity: 1} : {color: C.net, weight: w[0], dashArray: null, opacity: pl.local ? .6 : .95});
        pl.state = state;
      }
      if (blocked.has(i)) L.polyline(pl.getLatLngs(), {color: C.halo, weight: pl.local ? 10 : 15, opacity: 1, interactive: false}).addTo(marks);
      if (state) pl.bringToFront();
    });
    const cut = towns.filter(t => !seen.has(String(t.node)));
    for (const t of towns) {
      const isCut = cut.includes(t);
      t.dot.setStyle({fillColor: isCut ? C.q3 : C.ink});
      t.m.getElement()?.querySelector(".town")?.classList.toggle("cut", isCut);
    }
    document.getElementById("ncut").textContent = cut.length;
    document.getElementById("kmcut").textContent = Math.round(km / 1000) + " km";
    for (const c of CL) if (c.edges.every(i => blocked.has(i))) {
      const dir = c.label.startsWith("SP-098") ? "right" : "bottom";
      L.circleMarker(c.at, {radius: 0, opacity: 0, interactive: false})
        .bindTooltip(esc(c.label), {permanent: true, direction: dir, offset: dir === "right" ? [10, 0] : [0, 10], className: "closure-label"}).addTo(marks);
    }
  }
  const b = L.latLngBounds([...d.villages.map(([, lat, lon]) => [lat, lon]), ...d.exits.map(([n]) => pos[n])]);
  const fit = () => { map.invalidateSize(); map.fitBounds(b, {paddingTopLeft: [130, 70], paddingBottomRight: [130, el.clientHeight * .2]}); };
  // the disaster replayed: each step is a DER-SP post, the closures in force after it, and the network's answer
  const STEP_MS = 5500, bar = el.parentElement.querySelector(".coastbar"), tl = bar.querySelector(".timeline");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let timer = null, sim = null, cur = -1;
  // the timeline: one button per DER-SP post; it appears with the simulation, and any step can be clicked
  const items = DIS.steps.map((st, k) => {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button"; b.title = st.text;
    b.innerHTML = `<span class="t">${esc(st.when)}</span><span class="s">${esc(st.short)}</span>`;
    b.onclick = () => { stopSim(); show(k); };
    li.append(b); tl.append(li); return li;
  });
  function mark(k) {
    cur = k;
    items.forEach((li, j) => { li.className = j < k ? "past" : j === k ? "now" : ""; li.firstChild.setAttribute("aria-current", j === k ? "step" : "false"); });
  }
  // fly to what this step changed: the closure that opened or closed, and every street now cut off;
  // a step that only reopens roads and leaves no one cut off goes back to the whole coast
  function focus(k) {
    const was = new Set(k ? DIS.steps[k - 1].closed : []), now = new Set(DIS.steps[k].closed);
    const added = [...now].filter(id => !was.has(id)), changed = added.concat([...was].filter(id => !now.has(id)));
    const off = lines.filter(pl => pl.state === "off");
    if (!added.length && !off.length) { fit(); return; }
    let bb = null;
    const add = pl => { const b2 = pl.getBounds(); bb = bb ? bb.extend(b2) : L.latLngBounds(b2.getSouthWest(), b2.getNorthEast()); };
    // the closures at the ends of the cut-off stretch belong in the frame too
    const offNodes = new Set(off.flatMap(pl => pl.ends.map(String)));
    const ends = [...now].filter(id => DIS.closures[id].edges.some(i => lines[i].ends.some(n => offNodes.has(String(n)))));
    new Set([...changed, ...ends]).forEach(id => DIS.closures[id].edges.forEach(i => add(lines[i])));
    off.forEach(add);
    map.flyToBounds(bb, {paddingTopLeft: [270, 90], paddingBottomRight: [90, bar.offsetHeight + 80], maxZoom: off.length ? 14 : 12, duration: 1.4, animate: !calm});
  }
  function show(k) {
    const st = DIS.steps[k];
    blocked.clear(); st.closed.forEach(id => DIS.closures[id].edges.forEach(i => blocked.add(i)));
    tl.hidden = false; bar.classList.add("open"); mark(k); update(); focus(k);
  }
  function stopSim() { clearTimeout(timer); timer = null; if (sim) sim.textContent = "Simulate the disaster"; }
  function play(k) {
    show(k);
    if (k + 1 < DIS.steps.length) timer = setTimeout(() => play(k + 1), STEP_MS); else stopSim();
  }
  addReset(map, () => { stopSim(); tl.hidden = true; bar.classList.remove("open"); mark(-1); blocked.clear(); update(); fit(); });
  if (DIS.steps.length) sim = addButton(map, "Simulate the disaster", "Replay the road closures of 19 to 21 February 2023", () => {
    if (timer) { stopSim(); return; }
    sim.textContent = "Stop"; fit(); play(0);
  });
  // the sources of the slide and the simulation, opened from a button under the others
  const src = el.parentElement.querySelector(".map-sources");
  if (src) {
    const x = document.createElement("button");
    x.type = "button"; x.className = "panel-close"; x.textContent = "×"; x.title = "Close the sources"; x.setAttribute("aria-label", "Close the sources");
    src.prepend(x);
    const Src = L.Control.extend({options: {position: "topleft"}, onAdd() { L.DomEvent.disableClickPropagation(src); L.DomEvent.disableScrollPropagation(src); return src; }});
    const sb = addButton(map, "Sources", "Show where the closures and figures come from", () => {
      src.hidden = !src.hidden; sb.setAttribute("aria-expanded", !src.hidden); if (!src.hidden) x.focus();
    });
    sb.setAttribute("aria-expanded", "false");
    new Src().addTo(map);
    x.onclick = () => { src.hidden = true; sb.setAttribute("aria-expanded", "false"); sb.focus(); };
  }
  coast = {map, lines, pos, villages: d.villages}; el.coast = coast; setTimeout(fit, 30); update();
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
  for (const name of ["inpe"]) { py.globals.set("_s", JSON.stringify(DATA[name])); py.runPython(`deck_lib.register(${JSON.stringify(name)}, json.loads(_s))`); }
  pyst.textContent = "Python: ready";
  return py;
})().catch(e => { pyst.textContent = "Python could not load (offline?). Cached results still shown."; throw e; });

let sinkTo = null;
window.deckSink = s => { if (sinkTo) sinkTo.push(JSON.parse(s)); };

const cellEls = {};
document.querySelectorAll(".cell").forEach(el => {
  const id = el.dataset.cell, c = CELLS[id];
  el.innerHTML = `<textarea spellcheck="false" aria-label="Python code"></textarea><div class="bar"><button type="button">Run</button><span class="badge">cached result, computed before class</span></div><pre></pre>`;
  const ta = el.querySelector("textarea"); ta.value = c.code; ta.rows = c.code.split("\n").length;
  ta.addEventListener("keydown", e => { if (e.key === "Tab") { e.preventDefault(); ta.setRangeText("    ", ta.selectionStart, ta.selectionEnd, "end"); } if (e.key === "Enter" && (e.ctrlKey || e.shiftKey)) { e.preventDefault(); runCell(id); } });
  el.querySelector("pre").textContent = c.out;
  el.querySelector("button").onclick = () => runCell(id);
  cellEls[id] = el;
});

function resetCell(id) {
  state[id] = JSON.parse(JSON.stringify(CELLS[id].state));
  const el = cellEls[id];
  if (el) {
    const ta = el.querySelector("textarea"), pre = el.querySelector("pre"), badge = el.querySelector(".badge");
    ta.value = CELLS[id].code; pre.className = ""; pre.textContent = CELLS[id].out;
    badge.className = "badge"; badge.textContent = "cached result, computed before class";
  }
  const m = maps[id]; if (!m) return;
  const last = CELLS[id].show.at(-1);
  if (last) m.apply(last, state[id]); else m.apply({kind: "none"}, state[id]);
  m.map.fitBounds(m.bounds, {padding: [16, 16]});
}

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
  badge.className = "badge live"; badge.textContent = `computed live in your browser, ${((performance.now() - t0) / 1000).toFixed(2)} s`;
  btn.disabled = false;
  const m = maps[id];
  if (m) { if (shown.length) m.apply(shown.at(-1), state[id]); else m.apply({kind: "none"}, state[id]); }
}

/* ---------------- 18-city ranking: one series, our city highlighted, every bar labelled ---------------- */
{
  const R = [["Berlin", .91], ["Buenos Aires", .91], ["Barcelona", .90], ["Paris", .90], ["Atlanta", .90], ["Los Angeles", .89], ["Salt Lake City", .89], ["Beijing", .83], ["Toulouse", .82], ["Wichita", .80], ["São Paulo", .80], ["Rio de Janeiro", .67], ["Amsterdam", .66], ["Manhattan", .56], ["Madrid", .54], ["London", .31], ["São José dos Campos", .28], ["Cardiff", .28]];
  document.getElementById("bars").innerHTML = R.map(([c, v]) => { const me = c === "São José dos Campos"; return `<span class="${me ? "me-l" : ""}">${c}</span><div title="${c}: ${Math.round(v * 100)}%"><div class="b${me ? " me" : ""}" style="width:${v * 100}%"></div></div><span class="v">${Math.round(v * 100)}%</span>`; }).join("");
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
  const nm = new NetMap(el, DATA.inpe, false);
  const group = hw => /^(motorway|trunk)/.test(hw) ? 0 : /^(primary|secondary|tertiary)/.test(hw) ? 1 : 2;
  const GC = [C.c2, C.c1, C.rest], GW = [4.5, 3.4, 1.8];
  let current = {data: DATA.inpe, stats: window.DECK_STATS.inpe};
  let box = null;
  const val = () => ({lat: +form.lat.value, lon: +form.lon.value, dist: +form.dist.value, kind: form.kind.value});
  // the Place field: a name or address goes to OpenStreetMap's place search (Nominatim), "lat, lon" is used as typed
  let placeDone = form.place.value, byName = false;
  const coords = t => { const m = t.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/); return m ? [+m[1], +m[2]] : null; };
  async function locate() {
    const t = form.place.value.trim();
    if (!t || t === placeDone) return true;
    const c = coords(t);
    if (c) { form.lat.value = c[0]; form.lon.value = c[1]; byName = false; status.textContent = "Using the coordinates as typed."; }
    else {
      status.textContent = "Looking the place up in OpenStreetMap…";
      try {
        const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=" + encodeURIComponent(t));
        const j = await r.json();
        if (!j.length) { status.textContent = "Could not find that place. Add the city or country, or click the map."; return false; }
        form.lat.value = (+j[0].lat).toFixed(6); form.lon.value = (+j[0].lon).toFixed(6); byName = true;
        status.textContent = "Found: " + j[0].display_name;
      } catch { status.textContent = "Could not reach the place search. Click the map instead."; return false; }
    }
    placeDone = t; drawBox(); nm.map.setView([+form.lat.value, +form.lon.value], 15);
    return true;
  }
  function drawBox() {
    const {lat, lon, dist} = val(), dl = dist / 111320, dk = dl / Math.cos(lat * Math.PI / 180);
    if (box) box.remove();
    box = L.rectangle([[lat - dl, lon - dk], [lat + dl, lon + dk]], {color: C.ink, weight: 2, fill: false, dashArray: "6 6", interactive: false}).addTo(nm.map);
    code.textContent = byName
      ? `import osmnx as ox\nG = ox.graph_from_address(${JSON.stringify(placeDone)},\n                          dist=${dist}, network_type="${val().kind}")`
      : `import osmnx as ox\nG = ox.graph_from_point((${lat.toFixed(4)}, ${lon.toFixed(4)}),\n                        dist=${dist}, network_type="${val().kind}")`;
  }
  function paint() {
    nm.resetStyle();
    for (const pl of nm.lines) { const g = group(pl.e[4]); pl.setStyle({color: GC[g], weight: GW[g]}); if (g < 2) pl.bringToFront(); }
    for (const id in nm.nodes) nm.nodes[id].setStyle({radius: 0});
    nm.legend.innerHTML = legendHTML("", [[{css: `background:${GC[0]}`}, "Group A: highways"], [{css: `background:${GC[1]}`}, "Group B: arterials"], [{css: `background:${GC[2]}`}, "Group C: local streets"]]);
    nm.legend.hidden = false;
    const s = current.stats;
    metrics.innerHTML = [["Intersections", s.nodes.toLocaleString("en")], ["Segments", s.edges.toLocaleString("en")], ["Street length", s.km + " km"], ["Group A", s.A + "%"], ["Group B", s.B + "%"], ["Group C", s.C + "%"]].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join("");
  }
  function load(res) { current = res; nm.d = res.data; nm.draw(); paint(); drawBox(); }
  nm.map.on("click", ev => {
    form.lat.value = ev.latlng.lat.toFixed(6); form.lon.value = ev.latlng.lng.toFixed(6);
    form.place.value = placeDone = `${ev.latlng.lat.toFixed(5)}, ${ev.latlng.lng.toFixed(5)}`; byName = false; drawBox();
  });
  ["dist", "kind"].forEach(k => form[k].addEventListener("change", drawBox));
  form.place.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); locate(); } });
  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    if (!(await locate())) return;
    const v = val(); if (v.dist > 1500) { status.textContent = "Keep the box at 1500 m or less so it stays fast."; return; }
    const key = `sn:${v.lat.toFixed(4)},${v.lon.toFixed(4)},${v.dist},${v.kind}`;
    let hit = null; try { hit = JSON.parse(localStorage.getItem(key)); } catch {}
    if (v.lat.toFixed(4) === "-23.2085" && v.lon.toFixed(4) === "-45.8600" && v.dist === 1000 && v.kind === "drive") hit = {data: DATA.inpe, stats: window.DECK_STATS.inpe};
    if (hit) { load(hit); status.textContent = "Loaded from this browser’s cache."; return; }
    const t0 = performance.now(); status.textContent = "Loading osmnx and downloading from OpenStreetMap… (10 to 60 s)";
    const tick = setInterval(() => status.textContent = `Downloading from OpenStreetMap… ${Math.round((performance.now() - t0) / 1000)} s`, 1000);
    try {
      const res = JSON.parse(await worker.call({cmd: "retrieve", ...v}));
      try { localStorage.setItem(key, JSON.stringify(res)); } catch {}
      load(res); status.textContent = `Retrieved in ${Math.round((performance.now() - t0) / 1000)} s and saved in this browser.`;
    } catch (e) { status.textContent = "Could not retrieve: " + e.message + ". Try a smaller box, or again in a minute."; }
    clearInterval(tick);
  });
  document.getElementById("snbet").onclick = async () => {
    const t0 = performance.now(); status.textContent = "Computing betweenness for every segment…";
    try {
      const items = JSON.parse(await worker.call({cmd: "bet", data: current.data}));
      const top = items.reduce((a, b) => b[2] > a[2] ? b : a);
      nm.apply({kind: "values", on: "edges", label: "share of routes", items, mark: [top[0], top[1]]}, {});
      status.textContent = `Chokepoints: darker carries more routes. ${((performance.now() - t0) / 1000).toFixed(1)} s`;
    } catch (e) { status.textContent = "Could not compute: " + e.message; }
  };
  const status0 = status.textContent, form0 = val(), place0 = form.place.value;
  addReset(nm.map, () => {
    form.lat.value = form0.lat; form.lon.value = form0.lon; form.dist.value = form0.dist; form.kind.value = form0.kind;
    form.place.value = placeDone = place0; byName = false;
    load({data: DATA.inpe, stats: window.DECK_STATS.inpe}); status.textContent = status0;
    nm.map.fitBounds(nm.bounds, {padding: [16, 16]});
  });
  lite = {nm}; paint(); drawBox();
  setTimeout(() => { nm.show(); nm.map.fitBounds(nm.bounds, {padding: [16, 16]}); }, 30);
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c])); }

fromHash();
}
