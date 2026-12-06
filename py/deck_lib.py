"""Helpers shared by the slides (in the browser) and the cache builder (on a laptop).

Students only see load(), picks(), blocked(), show(), show_route() and show_parts().
"""
import networkx as nx

GROUP_A = {"motorway", "motorway_link", "trunk", "trunk_link"}
GROUP_B = {"primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link"}

_DATA = {}          # network name -> compact dict (see to_deck_json)
_STATE = {"picks": [], "blocked": []}
_SINK = {"fn": None}  # receives what show*() wants drawn


def register(name, data):
    _DATA[name] = data


def set_state(picks=None, blocked=None):
    if picks is not None:
        _STATE["picks"] = [int(p) for p in picks]
    if blocked is not None:
        _STATE["blocked"] = [(int(u), int(v)) for u, v in blocked]


def set_sink(fn):
    _SINK["fn"] = fn


def _emit(payload):
    if _SINK["fn"] is not None:
        _SINK["fn"](payload)


# ---------- what students call ----------

def load(name, directed=False):
    """Build a networkx graph from one of the deck's networks."""
    d = _DATA[name]
    G = nx.DiGraph() if directed else nx.Graph()
    for nid, lon, lat in d["nodes"]:
        G.add_node(nid, x=lon, y=lat)
    for eid, u, v, length, hw, name_, oneway, _geom in d["edges"]:
        if G.has_edge(u, v) and G.edges[u, v]["length"] <= length:
            continue
        G.add_edge(u, v, length=length, highway=hw, name=name_, oneway=oneway)
    return G


def picks():
    """The intersections clicked on the map (first = start, second = end)."""
    return list(_STATE["picks"])


def blocked():
    """The street segments clicked on the map to block them."""
    return list(_STATE["blocked"])


def show(values, on="nodes", label="", mark=None):
    """Colour the map: values is {node: number} or {(u, v): number}.
    mark: one segment (u, v) to call out by its street name."""
    if on == "nodes":
        items = [[int(k), float(v)] for k, v in values.items()]
    else:
        items = [[int(k[0]), int(k[1]), float(v)] for k, v in values.items()]
    p = {"kind": "values", "on": on, "label": label, "items": items}
    if mark is not None:
        p["mark"] = [int(mark[0]), int(mark[1])]
    _emit(p)


def show_route(*routes):
    """Draw one or more routes (lists of intersections) on the map."""
    _emit({"kind": "routes", "routes": [[int(n) for n in r] for r in routes]})


def show_parts(parts):
    """Colour each connected piece of the network differently."""
    parts = sorted((list(p) for p in parts), key=len, reverse=True)
    _emit({"kind": "parts", "parts": [[int(n) for n in p] for p in parts]})


# ---------- used by the cache builder and the "retrieve" slide ----------

def to_deck_json(G, name="", largest_scc=False):
    """Turn an osmnx MultiDiGraph into the compact format the deck draws."""
    if largest_scc:
        keep = max(nx.strongly_connected_components(G), key=len)
        G = G.subgraph(keep).copy()
    nodes = [[int(n), round(d["x"], 6), round(d["y"], 6)] for n, d in G.nodes(data=True)]
    edges = []
    for i, (u, v, k, d) in enumerate(G.edges(keys=True, data=True)):
        hw = d.get("highway", "")
        hw = hw[0] if isinstance(hw, list) else hw
        nm = d.get("name", "")
        nm = nm[0] if isinstance(nm, list) else (nm if isinstance(nm, str) else "")
        if "geometry" in d:
            geom = [[round(x, 6), round(y, 6)] for x, y in d["geometry"].coords]
        else:
            geom = [[G.nodes[u]["x"], G.nodes[u]["y"]], [G.nodes[v]["x"], G.nodes[v]["y"]]]
            geom = [[round(a, 6), round(b, 6)] for a, b in geom]
        edges.append([i, int(u), int(v), round(float(d.get("length", 0)), 1), hw, nm,
                      bool(d.get("oneway", False)), geom])
    ys = [n[2] for n in nodes]
    xs = [n[1] for n in nodes]
    return {"name": name, "center": [sum(ys) / len(ys), sum(xs) / len(xs)],
            "nodes": nodes, "edges": edges}


def stats(data):
    """Street statistics, counting a two-way street once (the same graph load() builds)."""
    seg = {}
    for e in data["edges"]:
        key = (min(e[1], e[2]), max(e[1], e[2]))
        if key not in seg or e[3] < seg[key][3]:
            seg[key] = e
    edges = list(seg.values())
    total = sum(e[3] for e in edges)
    groups = {"A": 0, "B": 0, "C": 0}
    for e in edges:
        groups["A" if e[4] in GROUP_A else "B" if e[4] in GROUP_B else "C"] += 1
    n_e = max(len(edges), 1)
    return {"nodes": len(data["nodes"]), "edges": len(edges),
            "km": round(total / 1000, 1), "avg": round(total / n_e, 1),
            "A": round(100 * groups["A"] / n_e, 1), "B": round(100 * groups["B"] / n_e, 1),
            "C": round(100 * groups["C"] / n_e, 1)}
