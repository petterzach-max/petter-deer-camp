import json, sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, "tools"); from naip_px import ll2px
im = Image.open("private/georef/naip_property.jpg").convert("RGB"); d = ImageDraw.Draw(im)
fc = json.load(open("private/camp.geojson")); f = ImageFont.truetype("arialbd.ttf", 16)
for ft in fc["features"]:
    k, g = ft["properties"]["kind"], ft["geometry"]
    if k == "boundary_parcel":
        d.line([ll2px(la, lo) for lo, la in g["coordinates"][0]], fill=(255, 230, 120), width=2)
    if k == "creeks":
        for line in g["coordinates"]: d.line([ll2px(la, lo) for lo, la in line], fill=(80, 180, 255), width=2)
    if k == "trails":
        for line in g["coordinates"]: d.line([ll2px(la, lo) for lo, la in line], fill=(255, 60, 255), width=3)
for ft in fc["features"]:
    k, g = ft["properties"]["kind"], ft["geometry"]
    if g["type"] == "Point":
        x, y = ll2px(g["coordinates"][1], g["coordinates"][0])
        d.ellipse([x-9, y-9, x+9, y+9], outline=(255, 40, 40), width=3)
        d.text((x+11, y-9), str(ft["properties"].get("number", ft["properties"]["name"])), fill=(255, 255, 0), font=f, stroke_width=2, stroke_fill="black")
im.save("private/georef/naip_annot.jpg", quality=90)
step = int(sys.argv[1]) if len(sys.argv) > 1 else 50
TW, TH = 620, 620
fs = ImageFont.truetype("arial.ttf", 12)
n = 0
for ty in range(0, im.height, TH - 60):
    for tx in range(0, im.width, TW - 60):
        c = im.crop((tx, ty, min(tx + TW, im.width), min(ty + TH, im.height))); dc = ImageDraw.Draw(c)
        for gx in range((tx // step + 1) * step, tx + c.width, step):
            dc.line([(gx - tx, 0), (gx - tx, c.height)], fill=(255, 0, 0, 90), width=1); dc.text((gx - tx + 2, 2), str(gx), fill=(255, 255, 255), font=fs, stroke_width=2, stroke_fill="black")
        for gy in range((ty // step + 1) * step, ty + c.height, step):
            dc.line([(0, gy - ty), (c.width, gy - ty)], fill=(255, 0, 0, 90), width=1); dc.text((2, gy - ty + 2), str(gy), fill=(255, 255, 255), font=fs, stroke_width=2, stroke_fill="black")
        c.save(f"private/georef/tile_{ty:04d}_{tx:04d}.jpg", quality=88); n += 1
print(n, "tiles", im.size)
