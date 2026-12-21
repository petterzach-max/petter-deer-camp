"""Collect StratMap parcels under a grid of points inside the hand-drawn boundary (identify op; query is disabled)."""
import json, time, requests, numpy as np
from shapely.geometry import shape, Point, Polygon, mapping
U = "https://feature.geographic.texas.gov/arcgis/rest/services/Parcels/stratmap_land_parcels_48_most_recent/MapServer/identify"
fc = json.load(open("private/camp.geojson"))
hand = shape([f for f in fc["features"] if f["properties"]["kind"] == "boundary_hand"][0]["geometry"])
minx, miny, maxx, maxy = hand.bounds
s = requests.Session(); s.headers["User-Agent"] = "deer-camp-georef/0.1"
parcels = {}
pts = [Point(x, y) for x in np.arange(minx, maxx, 0.0012) for y in np.arange(miny, maxy, 0.0012)]
pts = [p for p in pts if hand.buffer(-0.0003).contains(p)]
print(len(pts), "sample points")
for p in pts:
    if any(shape(v["geometry"]).contains(p) for v in parcels.values()): continue
    r = s.get(U, params=dict(geometry=f"{p.x},{p.y}", geometryType="esriGeometryPoint", sr=4326, tolerance=0, mapExtent=f"{minx},{miny},{maxx},{maxy}",
              imageDisplay="800,800,96", layers="all", returnGeometry="true", f="json"), timeout=60).json()
    for res in r.get("results", []):
        a = res["attributes"]; g = res["geometry"]
        poly = Polygon(g["rings"][0], g["rings"][1:]) if len(g["rings"]) else None
        parcels[a["PROP_ID"]] = {"geometry": mapping(poly), "attrs": a}
    time.sleep(0.3)
print(len(parcels), "parcels; geometry SR:", r.get("results", [{}])[0].get("geometry", {}).get("spatialReference") if r.get("results") else None)
json.dump(parcels, open("private/georef/parcels_raw.json", "w"))
