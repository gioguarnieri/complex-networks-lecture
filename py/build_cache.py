"""Build deck/data/cache.js: the INPE networks, the slide code cells and their results.

Run from the deck folder:  python py/build_cache.py path/to/inpe_all.graphml path/to/inpe_drive.graphml
(or with no arguments to download the two networks with osmnx)
"""
import contextlib, io, json, math, os, sys

import networkx as nx
import osmnx as ox

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import deck_lib as dl  # noqa: E402

INPE = (-23.2085, -45.8600)

CELLS = {
"intro": '''G = load("inpe_campus")
print(G.number_of_nodes(), "intersections")
print(G.number_of_edges(), "street and path segments")
km = sum(d["length"] for u, v, d in G.edges(data=True)) / 1000
print(round(km, 1), "km of streets and paths")''',

"degree": '''G = load("inpe_campus")
deg = dict(G.degree())          # connections per junction
hub = max(deg, key=deg.get)
print("Busiest junction:", deg[hub], "connections")
print("Average junction:", round(sum(deg.values()) / len(deg), 1))
show(deg, label="connections")''',

"path": '''G = load("inpe_campus")
a, b = picks()                  # the two points you clicked
route = nx.shortest_path(G, a, b, weight="length")
metres = nx.shortest_path_length(G, a, b, weight="length")
print("Shortest route:", round(metres), "m")
print("Segments used:", len(route) - 1)
show_route(route)''',

"betweenness": '''G = load("inpe_campus")
share = nx.edge_betweenness_centrality(G, weight="length")
top = max(share, key=share.get)
name = G.edges[top]["name"] or "an unnamed path"
print("Top chokepoint:", name)
print("Routes through it:", round(100 * share[top]), "%")
show(share, on="edges", label="share of shortest routes")''',

"components": '''G = load("inpe_campus")
G.remove_edges_from(blocked())  # the segments you clicked
pieces = list(nx.connected_components(G))
biggest = max(len(p) for p in pieces)
print("Pieces:", len(pieces))
pct = round(100 * biggest / len(G))
print("Largest piece keeps", pct, "% of intersections")
show_parts(pieces)''',

"spread": '''G = load("inpe_campus")
start = picks()[0]              # where the spill starts
steps = nx.single_source_shortest_path_length(G, start, cutoff=6)
print("Reached", len(steps), "of", len(G), "intersections")
show(steps, label="steps from the start")''',

"oneway": '''D = load("inpe_drive", directed=True)   # arrows: one-way streets
a, b = picks()
there = nx.shortest_path_length(D, a, b, weight="length")
back = nx.shortest_path_length(D, b, a, weight="length")
print("Going there:", round(there), "m")
print("Coming back:", round(back), "m")
show_route(nx.shortest_path(D, a, b, weight="length"),
           nx.shortest_path(D, b, a, weight="length"))''',

"cor": '''D = load("inpe_drive", directed=True)
cor = {}
for i, j in D.edges():
    # Cost of Return: from j, how far back to i?
    cor[(i, j)] = nx.shortest_path_length(D, j, i, weight="length")
worst = max(cor, key=cor.get)
print("Segments:", len(cor))
print("Highest Cost of Return:", round(cor[worst]), "m")
show(cor, on="edges", label="Cost of Return (m)")''',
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
    if len(sys.argv) == 3:
        G_all, G_drive = ox.load_graphml(sys.argv[1]), ox.load_graphml(sys.argv[2])
    else:
        G_all = ox.graph_from_point(INPE, dist=500, network_type="all")
        G_drive = ox.graph_from_point(INPE, dist=500, network_type="drive")
    campus = dl.to_deck_json(G_all, "INPE campus (all paths)")
    drive = dl.to_deck_json(G_drive, "INPE area (driving)", largest_scc=True)
    dl.register("inpe_campus", campus)
    dl.register("inpe_drive", drive)

    # default clicks, so every slide has a result before anyone touches it
    Gc = dl.load("inpe_campus")
    bc = nx.edge_betweenness_centrality(Gc, weight="length")
    ranked = sorted(bc, key=bc.get, reverse=True)
    block = []
    for e in ranked:  # block chokepoints until the campus splits
        block.append(e)
        H = Gc.copy(); H.remove_edges_from(block)
        if nx.number_connected_components(H) > 1 and len(max(nx.connected_components(H), key=len)) < 0.9 * len(H):
            break
    D = dl.load("inpe_drive", directed=True)
    dist = dict(nx.all_pairs_dijkstra_path_length(D, weight="length"))
    best, ow = -1, None
    for a in D:
        for b in D:
            if a < b and dist[a][b] > 150 and dist[b][a] > 150:
                gap = abs(dist[a][b] - dist[b][a])
                if gap > best:
                    best, ow = gap, [a, b]
    defaults = {
        "intro": {}, "degree": {},
        "path": {"picks": far_pair(campus)},
        "betweenness": {},
        "components": {"blocked": [list(e) for e in block]},
        "spread": {"picks": [central(campus)]},
        "oneway": {"picks": ow},
        "cor": {},
    }
    cache = {}
    for cid, code in CELLS.items():
        st = {"picks": defaults[cid].get("picks", []), "blocked": defaults[cid].get("blocked", [])}
        res = run_cell(code, st)
        cache[cid] = {"code": code, "state": st, **res}
        print(f"--- {cid}\n{res['out']}")

    out = os.path.join(HERE, "..", "data", "cache.js")
    with open(out, "w") as f:
        f.write("window.DECK_DATA=" + json.dumps({"inpe_campus": campus, "inpe_drive": drive},
                                                separators=(",", ":")) + ";\n")
        f.write("window.DECK_CELLS=" + json.dumps(cache, separators=(",", ":")) + ";\n")
        f.write("window.DECK_STATS=" + json.dumps({"inpe_campus": dl.stats(campus)}) + ";\n")
        with open(os.path.join(HERE, "deck_lib.py")) as lib:
            f.write("window.DECK_LIB=" + json.dumps(lib.read()) + ";\n")
    print("blocked by default:", len(block), "segments")
    print("wrote", os.path.normpath(out), os.path.getsize(out) // 1024, "KB")


if __name__ == "__main__":
    main()
