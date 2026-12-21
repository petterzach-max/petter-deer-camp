"""Walking-cost grid for walk-in routes, from NAIP imagery + NHD creeks + parcel boundary + traced trails.
Codes: 0 blocked (outside property), 1 trail, 2 open, 3 brushy edge, 4 timber, 5 creek channel, 6 water.
Output: private/cost_grid.json (goes to Supabase property.cost_grid; never commit)."""
import json, base64, sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
sys.path.insert(0, "tools"); from naip_px import ll2px, M
CELL = 6  # mosaic px (~6 m ground)
img = Image.open("private/georef/naip_property.jpg").convert("RGB").filter(ImageFilter.GaussianBlur(1.5))
a = np.asarray(img).astype(float)
R, G, B = a[..., 0], a[..., 1], a[..., 2]; V = a.mean(2)
canopy = (V < 105) & (G - R > 2)
water = (V < 75) & (B - G > -6) & (B > R)          # dark, bluish
fc = json.load(open("private/camp.geojson")); feats = fc["features"]
get = lambda k: next((f for f in feats if f["properties"]["kind"] == k), None)

W, H = M["W"] // CELL, M["H"] // CELL
def to_cells(mask):  # fraction of each cell covered
    return mask[: H * CELL, : W * CELL].reshape(H, CELL, W, CELL).mean((1, 3))
can_f, wat_f = to_cells(canopy), to_cells(water)

def raster(draw_fn):
    im = Image.new("L", (W, H), 0); draw_fn(ImageDraw.Draw(im)); return np.asarray(im) > 0
cellpt = lambda la, lo: tuple(v / CELL for v in ll2px(la, lo))
bnd = get("boundary_parcel")["geometry"]
inside = raster(lambda d: d.polygon([cellpt(la, lo) for lo, la in bnd["coordinates"][0]], fill=1))
inside = ndimage.binary_dilation(inside, iterations=1)
creeks = raster(lambda d: [d.line([cellpt(la, lo) for lo, la in ln], fill=1, width=2) for ln in get("creeks")["geometry"]["coordinates"]])
trails = np.zeros_like(inside)
if get("trails"):
    trails = raster(lambda d: [d.line([cellpt(la, lo) for lo, la in ln], fill=1, width=2) for ln in get("trails")["geometry"]["coordinates"]])

code = np.full((H, W), 2, np.uint8)
code[can_f > 0.25] = 3
code[ndimage.median_filter(can_f, 3) > 0.6] = 4
code[creeks] = 5
code[ndimage.binary_opening(wat_f > 0.5)] = 6
code[trails] = 1
code[~inside] = 0
json.dump({"cell_px": CELL, "w": int(W), "h": int(H), "bbox3857": [M["x0"], M["y0"], M["x1"] - (M["W"] - W * CELL) * (M["x1"] - M["x0"]) / M["W"],
           M["y1"]], "y_top_down": True, "codes": "0 blocked,1 trail,2 open,3 edge,4 timber,5 creek,6 water",
           "data": base64.b64encode(code.tobytes()).decode()}, open("private/cost_grid.json", "w"))
# preview
pal = {0: (40, 40, 40), 1: (255, 60, 255), 2: (215, 200, 150), 3: (140, 170, 100), 4: (40, 90, 45), 5: (60, 140, 230), 6: (20, 40, 160)}
rgb = np.zeros((H, W, 3), np.uint8)
for k, c in pal.items(): rgb[code == k] = c
Image.fromarray(rgb).resize((W * 2, H * 2), Image.NEAREST).save("private/georef/cost_preview.png")
u, n = np.unique(code, return_counts=True); print(W, H, dict(zip(u.tolist(), n.tolist())))
