import sys, json
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, "tools"); from geo import ll2px
meta = json.load(open("private/georef/usgs_z16.json")); img = Image.open("private/georef/usgs_z16.png").convert("RGB")
fc = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "private/camp.geojson"))
d = ImageDraw.Draw(img); f = ImageFont.truetype("arialbd.ttf", 22); fs = ImageFont.truetype("arialbd.ttf", 18)
colors = {"boundary_hand": (255, 255, 255), "boundary_parcel": (255, 200, 0), "parcel": (255, 200, 0)}
for ft in fc["features"]:
    g, p = ft["geometry"], ft["properties"]
    if g["type"] == "Polygon":
        pts = [ll2px(la, lo, meta) for lo, la in g["coordinates"][0]]; d.line(pts, fill=colors.get(p["kind"], (0, 255, 255)), width=4)
for ft in fc["features"]:
    g, p = ft["geometry"], ft["properties"]
    if g["type"] != "Point": continue
    x, y = ll2px(g["coordinates"][1], g["coordinates"][0], meta)
    if p["kind"] == "gate":
        d.rectangle([x - 9, y - 9, x + 9, y + 9], fill=(255, 140, 0), outline="black", width=2)
        d.text((x + 12, y - 30), p["name"], fill=(255, 140, 0), font=fs, stroke_width=3, stroke_fill="black")
    else:
        col = (230, 40, 40) if p["kind"] == "stand" else (60, 140, 255)
        d.ellipse([x - 14, y - 14, x + 14, y + 14], fill=col, outline="white", width=3)
        d.text((x, y), str(p["number"]), fill="white", font=fs, anchor="mm")
        d.text((x + 18, y + 6), p["name"], fill="white", font=fs, stroke_width=3, stroke_fill="black")
img.crop((1150, 520, 2250, 1720)).save(sys.argv[2] if len(sys.argv) > 2 else "private/georef/check_stands.jpg", quality=88)
