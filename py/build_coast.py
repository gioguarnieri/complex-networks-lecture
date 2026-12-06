"""Build deck/data/coast.json: the main roads of São Paulo's north coast, for the opening slide.

Run from the deck folder:  python py/build_coast.py coast.graphml villages.json
Only highways are kept (numbered roads, trunk, primary and link roads); unnumbered local streets are dropped. One edge per pair of junctions.
  coast.graphml  osmnx graph_from_bbox((-46.20, -23.88, -45.33, -23.55)) with
                 custom_filter '["highway"~"motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link"]'
  villages.json  [[name, lat, lon], ...] geocoded with ox.geocode
Then run build_cache.py, which bundles coast.json into data/cache.js.
"""
import json, os, sys

import networkx as nx
import osmnx as ox

HERE = os.path.dirname(os.path.abspath(__file__))


def refs(d):
    r = d.get("ref") or ""
    return ";".join(r) if isinstance(r, list) else str(r)


def main(graph_path, villages_path):
    U = ox.convert.to_undirected(ox.load_graphml(graph_path))
    # highways only: unnumbered secondary and tertiary streets beside the beach would offer detours a landslide usually cuts too
    def keep(d):
        hw = d.get("highway"); hw = hw[0] if isinstance(hw, list) else str(hw)
        return bool(refs(d)) or hw.startswith(("trunk", "primary", "motorway")) or hw.endswith("_link")
    U.remove_edges_from([(u, v, k) for u, v, k, d in U.edges(keys=True, data=True) if not keep(d)])
    U.remove_nodes_from([n for n in list(U) if U.degree(n) == 0])
    # the plateau beyond the top of the Serra is "out": crop it, the roads that climb there become exits
    U.remove_nodes_from([n for n, d in U.nodes(data=True) if d["y"] > -23.70 and d["x"] < -45.60])
    U = U.subgraph(max(nx.connected_components(U), key=len)).copy()

    def on(ref_part):
        return [n for n in U if any(ref_part in refs(d) for _, _, d in U.edges(n, data=True))]

    y = lambda n: U.nodes[n]["y"]
    x = lambda n: U.nodes[n]["x"]
    exits = [
        [max(on("SP-098"), key=y), "SP-098 to Mogi das Cruzes"],
        [max(on("SP-099"), key=y), "Tamoios SP-099 to São José dos Campos"],
        [min(on("SP-055"), key=x), "SP-055 to Santos"],
        [max(on("BR-101"), key=x), "BR-101 to Ubatuba"],
    ]
    coastal = on("SP-055")
    villages = []
    for name, lat, lon in json.load(open(villages_path)):
        pool = coastal if name not in ("Bertioga", "São Sebastião", "Caraguatatuba") else list(U)
        n = min(pool, key=lambda k: (x(k) - lon) ** 2 + (y(k) - lat) ** 2)
        villages.append([name, lat, lon, int(n)])

    nodes = [[int(n), round(d["x"], 5), round(d["y"], 5)] for n, d in U.nodes(data=True)]
    edges, seen = [], set()
    for u, v, d in U.edges(data=True):
        if (min(u, v), max(u, v)) in seen:      # one edge per pair of junctions: a click blocks the road, not one carriageway
            continue
        seen.add((min(u, v), max(u, v)))
        g = d.get("geometry")
        if g is not None:
            g = g.simplify(0.0003)
            geom = [[round(a, 5), round(b, 5)] for a, b in g.coords]
        else:
            geom = [[round(x(u), 5), round(y(u), 5)], [round(x(v), 5), round(y(v), 5)]]
        edges.append([int(u), int(v), round(float(d.get("length", 0)), 1), refs(d), geom])
    out = {"nodes": nodes, "edges": edges, "exits": [[int(n), lab] for n, lab in exits], "villages": villages}
    path = os.path.join(HERE, "..", "data", "coast.json")
    json.dump(out, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(nodes), "nodes", len(edges), "edges", os.path.getsize(path) // 1024, "KB")
    for n, lab in exits:
        print("exit", lab, y(n), x(n))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
