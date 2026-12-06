# Complex Networks: an introduction

Lecture slides with live Python (Pyodide + networkx + osmnx in the browser).

**Open the deck:** https://gioguarnieri.github.io/complex-networks-lecture/

Keys: arrows to move, `N` for speaker notes, `Ctrl+Enter` runs a code cell. On a phone: swipe, or tap the left/right edge.

Rebuild the data (needs osmnx):

- Coast map for the opening slide: `python py/build_coast.py coast.graphml villages.json` (see the docstring for how both files are made)
- Road closures of 19 to 21 February 2023, for the coast map's Simulate the disaster button: `python py/build_feb2023.py milestones.json`, right after `build_coast.py` (see the docstring for the Overpass query)
- Cached INPE results, drive network, 1 km around INPE: `python py/build_cache.py inpe_drive1k.graphml` (also bundles `data/coast.json`)
- Small diagrams in the slides: `python3 py/drawings.py`
