"""Build the Chicago-area line overlay from the site's IDOT town polygons (Shapely 2)."""
from collections import defaultdict
import gzip
import json
from pathlib import Path

from shapely import STRtree, get_parts, snap, line_merge
from shapely.geometry import shape, MultiLineString, mapping

DATA = Path(__file__).resolve().parent / "data"

def read(file):
    with gzip.open(file) as stream:
        return json.load(stream)

# The original overlay defines the extent, not the shapes. Match IDOT names.
aliases = {
    "Elk Grove Village": "Elk Grove", "St Charles": "St. Charles",
    "Saint Charles": "St. Charles", "Northlake": "North Lake",
    "North Aurora": "No Aurora", "Forest View": "Forestview",
    "Wilmington": "Wilmington (Will County)", "La Grange": "Lagrange",
    "La Grange Park": "Lagrange Park", "East Hazel Crest": "East Hazelcrest",
    "Round Lake Beach": "Round Lake Bch", "Hazel Crest": "Hazelcrest",
}
original = read(DATA / "base.bin")[0][5]["municipalities"]["features"]
names = sorted({aliases.get(n,n) for f in original if (n := f["properties"]["n"])})
towns = {n:shape(v[0]).boundary for file in DATA.glob("town-*.bin")
         for n,v in read(file).items() if n in names}
lines = [towns[n] for n in names]
index = STRtree(lines)
edges = defaultdict(set)
# The town files were simplified independently at 0.00002 degrees.
# Insert missing shared vertices before comparing undirected segments.
tol = 0.00004
for i,line in enumerate(lines):
    for j in sorted(index.query(line, predicate="dwithin", distance=tol)):
        if j != i:
            line = snap(line, lines[j], tol)
    lines[i] = line
    for ring in get_parts(line):
        points = list(ring.coords)
        for a,b in zip(points,points[1:]):
            if a != b:
                edges[tuple(sorted((a,b)))].add(names[i])

groups = defaultdict(list)
for edge, owners in edges.items():
    groups[tuple(sorted(owners))].append(edge)
features = [{"type":"Feature","properties":{"towns":owners},
             "geometry":mapping(line_merge(MultiLineString(parts)))}
            for owners,parts in groups.items()]
print(len(names), "towns,", len(edges), "unique edges,", sum(len(v)>1 for v in edges.values()), "shared")
assert all((name in towns) for name in ("Riverside","Lyons","Berwyn"))
assert ("Berwyn","Riverside") in groups
with gzip.GzipFile(DATA / "municipal-lines.bin","wb",mtime=0) as output:
    output.write(json.dumps({"type":"FeatureCollection","features":features},separators=(",",":")).encode())
