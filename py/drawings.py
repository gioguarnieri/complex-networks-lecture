"""Draw the deck's small network diagrams from coordinates, so every edge ends on a node.

Run from the deck folder:  python3 py/drawings.py
It rewrites the SVG between <!--svg:NAME--> and <!--/svg--> in index.html. Colours come from deck.css classes.
"""
import math, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 300, 170


def svg(label, body, h=H):
    return f'<svg viewBox="0 0 {W} {h}" role="img" aria-label="{label}">{body}</svg>'


def nodes_svg(P, r=7, big=(), off=(), rbig=11, sizes=None):
    out = []
    for k, (x, y) in P.items():
        rr = sizes[k] if sizes else (rbig if k in big else r)
        cls = "g-node" + (" big" if k in big else "") + (" off" if k in off else "")
        out.append(f'<circle class="{cls}" cx="{x}" cy="{y}" r="{rr}"/>')
    return "".join(out)


def line(P, a, b, cls="g-edge", extra=""):
    (x1, y1), (x2, y2) = P[a], P[b]
    return f'<line class="{cls}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}"{extra}/>'


def arrow(P, a, b, ra=7, rb=7):
    (x1, y1), (x2, y2) = P[a], P[b]
    d = math.hypot(x2 - x1, y2 - y1); ux, uy = (x2 - x1) / d, (y2 - y1) / d
    sx, sy = x1 + ux * ra, y1 + uy * ra
    tx, ty = x2 - ux * (rb + 2), y2 - uy * (rb + 2)          # tip just outside the target node
    bx, by = tx - ux * 9, ty - uy * 9
    head = f'<path class="g-arrow" d="M{tx:.1f},{ty:.1f} L{bx - uy * 5:.1f},{by + ux * 5:.1f} L{bx + uy * 5:.1f},{by - ux * 5:.1f} Z"/>'
    return f'<line class="g-edge" x1="{sx:.1f}" y1="{sy:.1f}" x2="{bx:.1f}" y2="{by:.1f}"/>' + head


def rivers():
    P = {"s1": (30, 22), "s2": (92, 14), "s3": (22, 98), "s4": (150, 18), "s5": (214, 14), "s6": (276, 52),
         "c1": (68, 58), "c2": (88, 116), "c3": (190, 58), "c4": (226, 112), "o": (160, 154)}
    E = [("s1", "c1", 3), ("s2", "c1", 3), ("c1", "c2", 5), ("s3", "c2", 3), ("s4", "c3", 3), ("s5", "c3", 3),
         ("c3", "c4", 5), ("s6", "c4", 3), ("c2", "o", 8), ("c4", "o", 8)]
    body = "".join(line(P, a, b, "g-river", f' stroke-width="{w}"') for a, b, w in E)
    return svg("A river network: streams join at confluences and flow to one outlet", body + nodes_svg(P, big=("o",)))


def streets():
    xs, ys = [36, 112, 188, 264], [30, 88, 146]
    P = {f"{i}{j}": (x, y) for i, x in enumerate(xs) for j, y in enumerate(ys)}
    E = []
    for i in range(4):
        for j in range(3):
            if i < 3 and not (i == 1 and j == 1):
                E.append((f"{i}{j}", f"{i + 1}{j}"))
            if j < 2 and not (i == 3 and j == 0):
                E.append((f"{i}{j}", f"{i}{j + 1}"))
    body = "".join(line(P, a, b) for a, b in E)
    return svg("A street grid: intersections joined by street segments", body + nodes_svg(P))


def habitat():
    P = {"a": (40, 40), "b": (110, 28), "c": (82, 108), "d": (166, 84), "e": (232, 40), "f": (262, 126), "g": (170, 150), "h": (28, 142)}
    S = {"a": 13, "b": 8, "c": 15, "d": 10, "e": 14, "f": 9, "g": 7, "h": 7}
    E = [("a", "b"), ("a", "c"), ("b", "d"), ("c", "d"), ("d", "e"), ("d", "g"), ("g", "f"), ("c", "h"), ("e", "f")]
    body = "".join(line(P, a, b) for a, b in E)
    return svg("Habitat patches of different sizes linked by corridors", body + nodes_svg(P, sizes=S))


def foodweb():
    P = {"p1": (50, 150), "p2": (150, 150), "p3": (250, 150), "h1": (60, 86), "h2": (150, 86), "h3": (240, 86), "t1": (100, 22), "t2": (200, 22)}
    E = [("p1", "h1"), ("p1", "h2"), ("p2", "h2"), ("p3", "h2"), ("p3", "h3"), ("h1", "t1"), ("h2", "t1"), ("h2", "t2"), ("h3", "t2")]
    body = "".join(arrow(P, a, b) for a, b in E)
    return svg("A food web: arrows from each species to the one that eats it", body + nodes_svg(P))


def flights():
    P = {"A": (96, 86), "B": (206, 70), "1": (24, 34), "2": (30, 140), "3": (110, 156), "4": (60, 14), "5": (272, 22), "6": (280, 118), "7": (210, 154), "8": (160, 16)}
    E = [("A", "B"), ("A", "1"), ("A", "2"), ("A", "3"), ("A", "4"), ("A", "8"), ("B", "5"), ("B", "6"), ("B", "7"), ("B", "8"), ("A", "7")]
    body = "".join(line(P, a, b) for a, b in E)
    return svg("Flight routes: two hub airports carry most connections", body + nodes_svg(P, big=("A", "B")))


def friends():
    P = {"a": (30, 50), "b": (78, 22), "c": (96, 82), "d": (40, 128), "e": (150, 86), "f": (206, 82), "g": (262, 30), "h": (272, 120), "i": (222, 150)}
    E = [("a", "b"), ("a", "c"), ("b", "c"), ("c", "d"), ("a", "d"), ("c", "e"), ("e", "f"), ("f", "g"), ("f", "h"), ("g", "h"), ("h", "i"), ("f", "i")]
    body = "".join(line(P, a, b) for a, b in E)
    return svg("Two friend groups joined through one person", body + nodes_svg(P, big=("e",)))


# ---- disaster vocabulary: one small road network, three questions ----
BASE = {"a": (24, 74), "b": (86, 74), "g": (86, 132), "c": (150, 74), "d": (214, 24), "e": (214, 124), "f": (276, 74)}
BASE_E = [("a", "b"), ("b", "g"), ("b", "c"), ("c", "d"), ("c", "e"), ("d", "f"), ("e", "f")]


def xmark(x, y, s=8):
    return f'<path class="g-x" d="M{x - s},{y - s} L{x + s},{y + s} M{x + s},{y - s} L{x - s},{y + s}"/>'


def vulnerability():
    P = BASE; cut = ("b", "c")
    body = "".join(line(P, a, b, "g-cut" if (a, b) == cut else "g-edge") for a, b in BASE_E)
    (x1, y1), (x2, y2) = P["b"], P["c"]
    body += xmark((x1 + x2) / 2, y1)
    return svg("One blocked segment cuts three places off from the rest", body + nodes_svg(P, off=("a", "b", "g")), 156)


def robustness():
    xs, ys = [24, 108, 192, 276], [20, 78, 136]
    P = {f"{i}{j}": (x, y) for i, x in enumerate(xs) for j, y in enumerate(ys)}
    E = [(f"{i}{j}", f"{i + 1}{j}") for i in range(3) for j in range(3)] + [(f"{i}{j}", f"{i}{j + 1}") for i in range(4) for j in range(2)]
    cuts = {("00", "10"), ("21", "31"), ("12", "22"), ("11", "12")}
    body = "".join(line(P, a, b, "g-cut" if (a, b) in cuts else "g-edge") for a, b in E)
    for a, b in cuts:
        (x1, y1), (x2, y2) = P[a], P[b]
        body += xmark((x1 + x2) / 2, (y1 + y2) / 2, 6)
    return svg("A grid with four blocked segments that still holds together in one piece", body + nodes_svg(P), 156)


def resilience():
    P = BASE; cut = ("c", "d")
    body = "".join(line(P, a, b, "g-cut" if (a, b) == cut else "g-edge") for a, b in BASE_E)
    pts = " ".join(f"{P[k][0]},{P[k][1]}" for k in ("c", "e", "f", "d"))
    body += f'<polyline class="g-detour" points="{pts}"/>'
    (x1, y1), (x2, y2) = P["c"], P["d"]
    body += xmark((x1 + x2) / 2, (y1 + y2) / 2)
    return svg("A blocked segment with a longer detour around it", body + nodes_svg(P), 156)


# ---- from a map to a network: what each piece of street becomes ----
def becomes():
    return '<path class="g-becomes" d="M138,78 L162,78 M154,70 L162,78 L154,86"/>'


def junction():
    road = '<path class="g-road" d="M62,18 L62,138 M14,78 L110,78"/>'
    P = {"c": (240, 78), "n": (240, 30), "s": (240, 126), "w": (192, 78), "e": (288, 78)}
    body = road + becomes() + "".join(line(P, "c", k) for k in "nswe")
    return svg("A crossroads on the map becomes one node with four edges", body + nodes_svg({"c": P["c"]}, r=9), 156)


def segment():
    road = '<path class="g-road" d="M16,112 C40,40 90,130 120,50"/><circle class="g-junction" cx="16" cy="112" r="9"/><circle class="g-junction" cx="120" cy="50" r="9"/>'
    P = {"a": (194, 104), "b": (282, 52)}
    lab = '<text class="g-label" x="252" y="104">182 m</text>'
    return svg("A curving street segment becomes one straight edge that keeps its length", road + becomes() + line(P, "a", "b") + lab + nodes_svg(P), 156)


def oneway():
    road = '<path class="g-road" d="M14,78 L124,78"/><path class="g-paint" d="M44,78 L80,78 M70,70 L80,78 L70,86"/>'
    P = {"a": (192, 78), "b": (284, 78)}
    return svg("A one-way street becomes an arrow", road + becomes() + arrow(P, "a", "b") + nodes_svg(P), 156)


# ---- the same two landslides on two networks ----
def coastroad():
    P = {f"v{i}": (24 + i * 50.4, 78 + (12 if i % 2 else -12)) for i in range(6)}
    E = [(f"v{i}", f"v{i + 1}") for i in range(5)]
    cuts = {("v1", "v2"), ("v3", "v4")}
    body = "".join(line(P, a, b, "g-cut" if (a, b) in cuts else "g-edge") for a, b in E)
    for a, b in cuts:
        (x1, y1), (x2, y2) = P[a], P[b]
        body += xmark((x1 + x2) / 2, (y1 + y2) / 2)
    return svg("A coast road with two blocks: the two villages between them are cut off", body + nodes_svg(P, big=("v0", "v5"), off=("v2", "v3")), 156)


def gridblock():
    xs, ys = [24, 108, 192, 276], [20, 78, 136]
    P = {f"{i}{j}": (x, y) for i, x in enumerate(xs) for j, y in enumerate(ys)}
    E = [(f"{i}{j}", f"{i + 1}{j}") for i in range(3) for j in range(3)] + [(f"{i}{j}", f"{i}{j + 1}") for i in range(4) for j in range(2)]
    cuts = {("01", "11"), ("21", "31")}
    body = "".join(line(P, a, b, "g-cut" if (a, b) in cuts else "g-edge") for a, b in E)
    for a, b in cuts:
        (x1, y1), (x2, y2) = P[a], P[b]
        body += xmark((x1 + x2) / 2, (y1 + y2) / 2)
    return svg("A street grid with the same two blocks: everyone still has a way around", body + nodes_svg(P, big=("01", "31")), 156)



# ---- Euler's Königsberg: the city (river, four pieces of land, seven bridges), then the graph ----
KW, KH = 400, 260
NORTH = [(-10, 130), (60, 130), (95, 122), (125, 100), (155, 78), (200, 68), (260, 68)]   # two cubics, then straight to the edge
SOUTH = [(112, 124), (150, 165), (190, 202), (260, 202)]


def bez(p0, p1, p2, p3, t):
    u = 1 - t
    return tuple(u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d for a, b, c, d in zip(p0, p1, p2, p3))


def on_curve(pts, x):
    """Point and unit tangent where a chain of cubics (or the straight run after it) crosses x."""
    segs = [pts[k:k + 4] for k in range(0, len(pts) - 1, 3)]
    for sg in segs:
        if sg[0][0] <= x <= sg[3][0]:
            lo, hi = 0.0, 1.0
            for _ in range(40):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if bez(*sg, mid)[0] < x else (lo, mid)
            a, b = bez(*sg, lo - 1e-3), bez(*sg, lo + 1e-3)
            n = math.hypot(b[0] - a[0], b[1] - a[1])
            return bez(*sg, lo), ((b[0] - a[0]) / n, (b[1] - a[1]) / n)
    return (x, pts[-1][1]), (1.0, 0.0)


def bridge(pt, tan, half=24):
    (x, y), (tx, ty) = pt, tan
    nx_, ny_ = -ty, tx                      # across the river
    return f'<line class="g-bridge" x1="{x - nx_ * half:.1f}" y1="{y - ny_ * half:.1f}" x2="{x + nx_ * half:.1f}" y2="{y + ny_ * half:.1f}"/>'


def konigsberg_map():
    d = lambda pts: "M" + " ".join(f"{a},{b}" for a, b in pts[:1]) + "".join(
        " C" + " ".join(f"{a},{b}" for a, b in pts[k:k + 3]) for k in range(1, len(pts) - 1, 3))
    water = (f'<path class="g-water" d="{d(NORTH)} L410,68"/>'
             f'<path class="g-water" d="{d(SOUTH)} L410,202"/>'
             '<path class="g-water" d="M250,64 C240,115 258,150 248,206"/>')
    b = [bridge(*on_curve(NORTH, 166)), bridge(*on_curve(NORTH, 214)), bridge(*on_curve(SOUTH, 166)), bridge(*on_curve(SOUTH, 214)),
         bridge((249, 136), (0.0, 1.0)), bridge(*on_curve(NORTH, 335)), bridge(*on_curve(SOUTH, 335))]
    lab = lambda x, y, k, name: (f'<text class="g-label big" x="{x}" y="{y}" text-anchor="middle">{k}</text>'
                                 f'<text class="g-label small" x="{x}" y="{y + 17}" text-anchor="middle">{name}</text>')
    labels = lab(80, 58, "C", "Altstadt") + lab(80, 204, "B", "Vorstadt") + lab(186, 124, "A", "Kneiphof") + lab(336, 124, "D", "Lomse")
    frame = f'<rect class="g-landbg" x="1" y="1" width="{KW - 2}" height="{KH - 2}"/>'
    clip = f'<clipPath id="kmap"><rect x="2" y="2" width="{KW - 4}" height="{KH - 4}"/></clipPath>'
    body = clip + frame + f'<g clip-path="url(#kmap)">{water}{"".join(b)}</g>' + labels
    return f'<svg viewBox="0 0 {KW} {KH}" role="img" aria-label="Königsberg: the river splits around the island Kneiphof; four pieces of land joined by seven bridges">{body}</svg>'


def konigsberg_graph():
    P = {"C": (200, 40), "A": (110, 130), "D": (290, 130), "B": (200, 220)}

    def curve(a, b, bow):
        (x1, y1), (x2, y2) = P[a], P[b]
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        dx, dy = x2 - x1, y2 - y1
        n = math.hypot(dx, dy)
        return f'<path class="g-edge thick" d="M{x1},{y1} Q{mx - dy / n * bow:.1f},{my + dx / n * bow:.1f} {x2},{y2}"/>'
    E = [("A", "C", 26), ("A", "C", -26), ("A", "B", 26), ("A", "B", -26), ("A", "D", 0), ("C", "D", 0), ("B", "D", 0)]
    edges = "".join(curve(a, b, w) for a, b, w in E)
    nodes = "".join(f'<circle class="g-node" cx="{x}" cy="{y}" r="19"/><text class="g-nodelabel" x="{x}" y="{y}" text-anchor="middle" dominant-baseline="central">{k}</text>' for k, (x, y) in P.items())
    return f'<svg viewBox="0 0 {KW} {KH}" role="img" aria-label="The same city as a graph: four nodes A to D and seven edges">{edges}{nodes}</svg>'


DRAW = {"rivers": rivers, "streets": streets, "habitat": habitat, "foodweb": foodweb, "flights": flights,
        "friends": friends, "vulnerability": vulnerability, "robustness": robustness, "resilience": resilience,
        "junction": junction, "segment": segment, "oneway": oneway, "coastroad": coastroad, "gridblock": gridblock,
        "konigsberg_map": konigsberg_map, "konigsberg_graph": konigsberg_graph}

if __name__ == "__main__":
    path = os.path.join(HERE, "..", "index.html")
    html = open(path, encoding="utf-8").read()
    for name, fn in DRAW.items():
        html, n = re.subn(rf"<!--svg:{name}-->.*?<!--/svg-->", lambda m: f"<!--svg:{name}-->{fn()}<!--/svg-->", html, flags=re.S)
        print(name, "placed" if n else "NO MARKER")
    open(path, "w", encoding="utf-8").write(html)
