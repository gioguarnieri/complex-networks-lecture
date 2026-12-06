"""Build deck/data/cache.js: the INPE networks, the slide code cells and their results.

Run from the deck folder:  python py/build_cache.py [path/to/inpe_drive.graphml]
(with no argument it downloads the network with osmnx). data/coast.json, if present, is bundled too.
"""
import contextlib, io, json, math, os, sys, time

import networkx as nx
import osmnx as ox

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import deck_lib as dl  # noqa: E402

INPE = (-23.2085, -45.8600)

CELLS = {
"intro": """G = load("inpe")
print(G.number_of_nodes(), "intersections")
print(G.number_of_edges(), "street segments")
km = sum(d["length"] for u, v, d in G.edges(data=True)) / 1000
print(round(km, 1), "km of streets")""",

"degree": """G = load("inpe")
deg = dict(G.degree())          # streets meeting at each junction
print("Dead ends:", sum(1 for d in deg.values() if d == 1))
print("Busiest junction:", max(deg.values()), "streets")
show(deg, label="streets meeting here")""",

"path": """G = load("inpe")
a, b = picks()                  # the two points you clicked
route = nx.shortest_path(G, a, b, weight="length")
metres = nx.shortest_path_length(G, a, b, weight="length")
print("Shortest route:", round(metres), "m")
print("Segments used:", len(route) - 1)
show_route(route)""",

"betweenness": """G = load("inpe")
share = nx.edge_betweenness_centrality(G, weight="length")
top = max(share, key=share.get)
print("Top chokepoint:", G.edges[top]["name"] or "unnamed")
print("Shortest routes through it:", round(100 * share[top]), "%")
show(share, on="edges", label="share of routes", mark=top)""",

"components": """G = load("inpe")
G.remove_edges_from(blocked())  # the segments you clicked
pieces = list(nx.connected_components(G))
cut = len(G) - max(len(p) for p in pieces)
print("Pieces:", len(pieces))
print("Intersections cut off:", cut)
show_parts(pieces)""",

"spread": """G = load("inpe")
start = picks()[0]              # where it starts
steps = nx.single_source_shortest_path_length(G, start, cutoff=6)
print("Reached", len(steps), "of", len(G), "intersections")
show(steps, label="steps from the start")""",

"oneway": """D = load("inpe", directed=True)   # one-way streets are arrows
a, b = picks()
there = nx.shortest_path_length(D, a, b, weight="length")
back = nx.shortest_path_length(D, b, a, weight="length")
print("Going there:", round(there), "m")
print("Coming back:", round(back), "m")
show_route(nx.shortest_path(D, a, b, weight="length"),
           nx.shortest_path(D, b, a, weight="length"))""",

"cor": """D = load("inpe", directed=True)
cor = {}
for j in D:                     # from each junction j ...
    back = nx.single_source_dijkstra_path_length(D, j, weight="length")
    for i in D.predecessors(j):  # ... how far back to i?
        cor[(i, j)] = back[i]
worst = max(cor, key=cor.get)
print("Highest Cost of Return:", round(cor[worst]), "m")
show(cor, on="edges", label="Cost of Return (m)", mark=worst)""",
}


def run_cell(code, state):
    shown = []
    dl.set_sink(shown.append)
    dl.set_state(**state)
    env = {"nx": nx, **{k: getattr(dl, k) for k in
                        ["load", "picks", "blocked", "show", "show_route", "show_parts"]}}
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        exec(code, env)
    return {"out": buf.getvalue().rstrip(), "show": shown}


def far_pair(data):
    nodes = data["nodes"]
    best, pair = -1, None
    for i in range(len(nodes)):
        for j in range(i + 1, len(nodes)):
            d = (nodes[i][1] - nodes[j][1]) ** 2 + (nodes[i][2] - nodes[j][2]) ** 2
            if d > best:
                best, pair = d, (nodes[i][0], nodes[j][0])
    return list(pair)


def central(data):
    cy, cx = data["center"]
    return min(data["nodes"], key=lambda n: (n[1] - cx) ** 2 + (n[2] - cy) ** 2)[0]


def main():
    if len(sys.argv) == 2:
        G = ox.load_graphml(sys.argv[1])
    else:
        G = ox.graph_from_point(INPE, dist=1000, network_type="drive")
    inpe = dl.to_deck_json(G, "INPE area, driving, 2 x 2 km", largest_scc=True)
    dl.register("inpe", inpe)
    coast_path = os.path.join(HERE, "..", "data", "coast.json")
    coast = json.load(open(coast_path)) if os.path.exists(coast_path) else None

    # default clicks, so every slide has a result before anyone touches it
    U = dl.load("inpe")
    # components: a cut of at most 3 segments that isolates the most intersections
    # (minimum cuts between random pairs, max-flow; seeded so the build is repeatable)
    import random
    random.seed(1)
    seen = {}
    for _ in range(400):
        s, t = random.sample(list(U), 2)
        cut = frozenset(tuple(sorted(e)) for e in nx.minimum_edge_cut(U, s, t))
        if cut in seen or len(cut) > 3:
            continue
        H = U.copy(); H.remove_edges_from(cut)
        seen[cut] = len(H) - len(max(nx.connected_components(H), key=len))
    block, best = max(seen.items(), key=lambda kv: (kv[1] / len(kv[0]) ** 1.5, sorted(kv[0])))
    block = sorted(block)
    D = dl.load("inpe", directed=True)
    dist = dict(nx.all_pairs_dijkstra_path_length(D, weight="length"))
    gap_best, ow = -1, None
    for a in D:
        for b in D:
            if a < b and 150 < dist[a][b] < 400:
                gap = dist[b][a] - dist[a][b]
                if gap > gap_best:
                    gap_best, ow = gap, [a, b]
    defaults = {
        "path": {"picks": far_pair(inpe)},
        "components": {"blocked": [list(e) for e in block]},
        "spread": {"picks": [central(inpe)]},
        "oneway": {"picks": ow},
    }
    cache = {}
    for cid, code in CELLS.items():
        d = defaults.get(cid, {})
        st = {"picks": d.get("picks", []), "blocked": d.get("blocked", [])}
        t = time.time()
        res = run_cell(code, st)
        cache[cid] = {"code": code, "state": st, **res}
        print(f"--- {cid} ({time.time() - t:.2f} s)\n{res['out']}")

    out = os.path.join(HERE, "..", "data", "cache.js")
    with open(out, "w") as f:
        data = {"inpe": inpe}
        f.write("window.DECK_DATA=" + json.dumps(data, separators=(",", ":")) + ";\n")
        f.write("window.DECK_CELLS=" + json.dumps(cache, separators=(",", ":")) + ";\n")
        f.write("window.DECK_STATS=" + json.dumps({"inpe": dl.stats(inpe)}) + ";\n")
        with open(os.path.join(HERE, "deck_lib.py")) as lib:
            f.write("window.DECK_LIB=" + json.dumps(lib.read()) + ";\n")
    if coast:   # the coast has every street: packed in its own file, unpacked by deck.js
        cout = os.path.join(HERE, "..", "data", "coast.js")
        with open(cout, "w") as f:
            f.write("window.DECK_COAST=" + json.dumps(pack_coast(coast), separators=(",", ":")) + ";\n")
        print("wrote", os.path.normpath(cout), os.path.getsize(cout) // 1024, "KB")
    print("blocked by default:", block, "cuts off", best)
    print("wrote", os.path.normpath(out), os.path.getsize(out) // 1024, "KB")


def pack_coast(c):
    """Small ints instead of OpenStreetMap ids and degrees: node i at (x0 + x[i], y0 + y[i]) * 1e-5 degrees;
    an edge is [u, v, metres, ref index, local flag, steps], the steps being the moves from u through the
    inner points of its geometry, in 1e-5 degrees. Edge order is kept, so the closures' edge numbers still hold."""
    x0, y0 = -46.3, -23.95
    idx = {n: i for i, (n, _, _) in enumerate(c["nodes"])}
    X = [round((lon - x0) * 1e5) for _, lon, _ in c["nodes"]]
    Y = [round((lat - y0) * 1e5) for _, _, lat in c["nodes"]]
    refs = sorted({e[3] for e in c["edges"]})
    ri = {r: i for i, r in enumerate(refs)}
    E = []
    for u, v, ln, ref, geom, *flag in c["edges"]:
        a, b = idx[u], idx[v]
        g = [(round((lon - x0) * 1e5), round((lat - y0) * 1e5)) for lon, lat in geom]
        if (g[0][0] - X[a]) ** 2 + (g[0][1] - Y[a]) ** 2 > (g[0][0] - X[b]) ** 2 + (g[0][1] - Y[b]) ** 2: g = g[::-1]
        steps, px, py = [], X[a], Y[a]
        for gx, gy in g[1:-1]:
            steps += [gx - px, gy - py]; px, py = gx, gy
        E.append([a, b, round(ln), ri[ref], flag[0] if flag else 0] + ([steps] if steps else []))
    return {"o": [x0, y0], "x": X, "y": Y, "refs": refs, "e": E,
            "exits": [[idx[n], lab] for n, lab in c["exits"]],
            "villages": [[name, lat, lon, idx[n]] for name, lat, lon, n in c["villages"]],
            "disaster": c.get("disaster")}


if __name__ == "__main__":
    main()
