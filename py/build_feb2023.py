"""Add the real road closures of 19 to 21 February 2023 to deck/data/coast.json, for the coast slide's "Simulate the disaster" button.

Run from the deck folder, after build_coast.py:  python py/build_feb2023.py milestones.json
  milestones.json  OpenStreetMap km posts, from the Overpass API:
                   [out:json];node["highway"="milestone"](-23.90,-46.25,-23.55,-45.30);out;
Then run build_cache.py, which bundles coast.json into data/cache.js.

The closures and their times are DER-SP (the state road department) posts, as reprinted by Mobilidade Sampa
(19, 20 and 22 Feb) and Diário do Transporte (21 Feb, 08:30). Times are when DER-SP posted, not when the slope fell.
Left out: the km 178 flood (19 Feb, 10:39; no reopening was reported), the extension of the Toque-Toque closure
to km 136 on the 20th (no network effect), and partial closures. Each km marker is placed on the map by
interpolating between the two nearest OpenStreetMap km posts along the same road.
"""
import heapq, json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CLOSURES = [  # id, road, from km, to km, label
    ("k140", "SP-055", 140.0, 142.0, "km 140–142"),
    ("k157", "SP-055", 157.0, 162.0, "km 157–162"),
    ("k174", "SP-055", 174.5, 174.5, "km 174.5"),
    ("k82", "SP-098", 82.1, 82.1, "SP-098 km 82"),
]
STEPS = [  # when DER-SP posted, a short label for the timeline, what happened, the closures in force afterwards
    ("19 Feb, 03:09", "SP-098 gives way in the Serra", "SP-098 closes in the Serra at km 82: the road gave way.", ["k82"]),
    ("19 Feb, 12:36", "Landslides close Toque-Toque", "Landslides, trees and rocks close SP-055 at Toque-Toque, km 140 to 142.", ["k82", "k140"]),
    ("19 Feb, 15:16", "Landslide at km 174.5, Juquehy", "A landslide closes SP-055 at km 174.5, by Juquehy.", ["k82", "k140", "k174"]),
    ("20 Feb, 11:03", "Landslide on the Maresias hill", "Another landslide closes the hill at Maresias, km 157 to 162.", ["k82", "k140", "k174", "k157"]),
    ("20 Feb, 12:13", "Toque-Toque reopens", "Toque-Toque reopens for stop-and-go traffic.", ["k82", "k174", "k157"]),
    ("21 Feb, 08:30", "Maresias reopens", "Maresias reopens for stop-and-go. Km 174.5 stays closed.", ["k82", "k174"]),
]


def xy(lon, lat):  # metres, local equirectangular
    return (lon + 45.7) * 111320 * math.cos(math.radians(23.7)), (lat + 23.7) * 110540


def road_path(d, ref, a, b):
    """Edge indices of the shortest way from node a to node b, preferring edges that carry the road's ref."""
    adj = {}
    for i, (u, v, ln, r, g, *_) in enumerate(d["edges"]):
        w = ln if ref in r else ln * 20
        adj.setdefault(u, []).append((v, i, w)); adj.setdefault(v, []).append((u, i, w))
    dist, prev, q = {a: 0}, {}, [(0, a)]
    while q:
        du, u = heapq.heappop(q)
        if u == b: break
        if du > dist[u]: continue
        for v, i, w in adj[u]:
            if du + w < dist.get(v, 1e18):
                dist[v] = du + w; prev[v] = (u, i); heapq.heappush(q, (du + w, v))
    out, n = [], b
    while n != a:
        n, i = prev[n]; out.append((i, n))
    return out[::-1]  # [(edge, from node)], in order a -> b


def chain(d, path):
    """The path as one polyline: vertices in metres, chainage, and the edge each segment belongs to."""
    pos = {n: (x, y) for n, x, y in d["nodes"]}
    pts, seg_edge = [], []
    for i, frm in path:
        u, v, ln, r, g, *_ = d["edges"][i]
        g = [tuple(p) for p in g]
        if math.dist(g[0], pos[frm]) > math.dist(g[-1], pos[frm]): g = g[::-1]
        for k, p in enumerate(g):
            if pts and k == 0: continue
            pts.append(xy(*p))
            if len(pts) > 1: seg_edge.append(i)
    c = [0.0]
    for p, q in zip(pts, pts[1:]): c.append(c[-1] + math.dist(p, q))
    return pts, c, seg_edge


def project(pts, c, p):
    best = (1e18, 0)
    for k, (a, b) in enumerate(zip(pts, pts[1:])):
        ab = (b[0] - a[0], b[1] - a[1]); L2 = ab[0] ** 2 + ab[1] ** 2 or 1
        t = max(0, min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L2))
        q = (a[0] + t * ab[0], a[1] + t * ab[1])
        dd = math.dist(p, q)
        if dd < best[0]: best = (dd, c[k] + t * math.sqrt(L2))
    return best  # distance off the road, chainage


def to_lonlat(p):
    return [round(p[0] / (111320 * math.cos(math.radians(23.7))) - 45.7, 5), round(p[1] / 110540 - 23.7, 5)]


def calibrate(d, ref, ends, posts):
    """The road as one polyline, and a function from km to chainage fitted on the OpenStreetMap km posts."""
    p = road_path(d, ref, *ends)
    pts, c, seg_edge = chain(d, p)
    cal = []
    for km, lon, lat, r in posts:
        if r and ref not in r and not (ref == "SP-055" and "BR-101" in r): continue
        off, ch = project(pts, c, xy(lon, lat))
        if off < 120: cal.append((ch, km))
    cal.sort()
    # keep the longest run of km posts that increase along the road (drops posts of a crossing road)
    best = [[q] for q in cal]
    for j in range(len(cal)):
        for i in range(j):
            if cal[i][1] < cal[j][1] - 0.01 and len(best[i]) + 1 > len(best[j]): best[j] = best[i] + [cal[j]]
    mono = max(best, key=len)
    def at(km):
        for (c1, k1), (c2, k2) in zip(mono, mono[1:]):
            if k1 <= km <= k2: return c1 + (km - k1) / (k2 - k1) * (c2 - c1)
        raise ValueError(f"{ref} km {km} is outside the km posts")
    return p, pts, c, seg_edge, at, [km for _, km in mono]


def split_at(d, ref, ends, posts, ch, new_id):
    """Cut the road's edge at chainage ch into two edges joined by a new node. Returns False if a node is already there."""
    p, pts, c, seg_edge, at, _ = calibrate(d, ref, ends, posts)
    k = max(j for j in range(len(seg_edge)) if c[j] <= ch)
    i = seg_edge[k]
    ks = [j for j in range(len(seg_edge)) if seg_edge[j] == i]
    k0, k1 = ks[0], ks[-1] + 1
    if ch - c[k0] < 15 or c[k1] - ch < 15: return False
    t = (ch - c[k]) / ((c[k + 1] - c[k]) or 1)
    P = (pts[k][0] + t * (pts[k + 1][0] - pts[k][0]), pts[k][1] + t * (pts[k + 1][1] - pts[k][1]))
    u, v, ln, r, g, *flag = d["edges"][i]
    frm = dict(p)[i]
    to = v if frm == u else u
    a = [to_lonlat(q) for q in pts[k0:k + 1]] + [to_lonlat(P)]
    b = [to_lonlat(P)] + [to_lonlat(q) for q in pts[k + 1:k1 + 1]]
    f = (ch - c[k0]) / (c[k1] - c[k0])
    d["nodes"].append([new_id, *to_lonlat(P)])
    d["edges"][i] = [frm, new_id, round(ln * f, 1), r, a, *flag]
    d["edges"].append([new_id, to, round(ln * (1 - f), 1), r, b, *flag])
    return True


def main(ms_path):
    path = os.path.join(HERE, "..", "data", "coast.json")
    d = json.load(open(path))
    if "disaster" in d or "feb2023" in d: sys.exit("coast.json already has the closures: run build_coast.py first, then this script once.")
    pos = {n: (x, y) for n, x, y in d["nodes"]}
    near = lambda lon, lat: min(pos, key=lambda n: (pos[n][0] - lon) ** 2 + (pos[n][1] - lat) ** 2)
    posts = []
    for e in json.load(open(ms_path))["elements"]:
        t = e.get("tags", {}); m = re.search(r"(\d+(?:[.,]\d+)?)", t.get("distance") or t.get("name") or "")
        if m: posts.append((float(m.group(1).replace(",", ".")), e["lon"], e["lat"], t.get("highway:ref") or t.get("ref") or ""))
    # the two roads, end to end across the map
    ends = {"SP-055": (near(-45.409, -23.810), next(n for n, lab in d["exits"] if lab.startswith("SP-055"))),
            "SP-098": (next(n for n, lab in d["exits"] if lab.startswith("SP-098")), near(-46.058, -23.7955))}
    new_id = -1
    for ref in ends:
        print(ref, "km posts used:", calibrate(d, ref, ends[ref], posts)[5])
        for cid, road, k1, k2, label in CLOSURES:
            if road != ref: continue
            at = calibrate(d, ref, ends[ref], posts)[4]
            ca, cb = at(k1), at(k2)
            if cb - ca < 1: ca, cb = ca - 150, cb + 150      # a point closure is drawn as 300 m of road
            for ch in (ca, cb):
                if split_at(d, ref, ends[ref], posts, ch, new_id): new_id -= 1
    out = {}
    for ref in ends:
        p, pts, c, seg_edge, at, _ = calibrate(d, ref, ends[ref], posts)
        for cid, road, k1, k2, label in CLOSURES:
            if road != ref: continue
            ca, cb = at(k1), at(k2)
            if cb - ca < 1: ca, cb = ca - 150, cb + 150
            edges = sorted({seg_edge[k] for k in range(len(seg_edge)) if c[k] >= ca - 20 and c[k + 1] <= cb + 20})
            cm = (ca + cb) / 2; k = max(j for j in range(len(c) - 1) if c[j] <= cm)
            lon, lat = to_lonlat(pts[k])
            out[cid] = {"label": label, "edges": edges, "at": [lat, lon]}
            print(f"  {label}: edges {edges}, {round(sum(d['edges'][i][2] for i in edges))} m")
    d["disaster"] = {"closures": out, "steps": [{"when": w, "short": sh, "text": t, "closed": c} for w, sh, t, c in STEPS]}
    json.dump(d, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(d["nodes"]), "nodes", len(d["edges"]), "edges", os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main(sys.argv[1])
