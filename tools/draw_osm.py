import json, sys
from PIL import Image, ImageDraw
sys.path.insert(0, "tools"); from geo import ll2px
base = "private/georef/usgs_z16"
meta = json.load(open(base + ".json")); img = Image.open(base + ".png"); d = ImageDraw.Draw(img)
osm = json.load(open("private/georef/osm.json"))
for e in osm["elements"]:
    t = e.get("tags", {}); g = e.get("geometry")
    if not g: continue
    pts = [ll2px(p["lat"], p["lon"], meta) for p in g]
    if "250" in t.get("name", ""): d.line(pts, fill=(255, 0, 0), width=5)
    elif t.get("highway"): d.line(pts, fill=(255, 255, 0), width=2)
    elif t.get("waterway"): d.line(pts, fill=(0, 160, 255), width=2)
    elif t.get("landuse") == "cemetery": d.polygon(pts, outline=(255, 0, 255), width=4)
img.save("private/georef/usgs_osm.png")
img.resize((img.width // 2, img.height // 2)).save("private/georef/usgs_osm_half.jpg", quality=85)
