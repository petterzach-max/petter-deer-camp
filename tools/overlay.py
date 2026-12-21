import sys, json, numpy as np
from PIL import Image
sys.path.insert(0, "tools"); from homog import fit_h, apply_h
g = json.load(open(sys.argv[1])); out = sys.argv[2]
src = [p["hand"] for p in g]; dst = [p["usgs"] for p in g]
H = fit_h(src, dst)
res = apply_h(H, src) - np.array(dst)
for p, r in zip(g, res): print(f'{p["name"]:28s} resid {r[0]:6.1f} {r[1]:6.1f}')
hand = Image.open("private/hand-map.webp").convert("RGB").crop((0, 0, 1541, 1600))
usgs = Image.open("private/georef/usgs_z16.png").convert("RGB")
Hinv = np.linalg.inv(H); Hinv /= Hinv[2, 2]
warp = hand.transform(usgs.size, Image.PERSPECTIVE, tuple(Hinv.flatten()[:8]), Image.BILINEAR)
mask = Image.fromarray((np.array(warp).sum(2) > 0).astype(np.uint8) * 255)
blend = Image.composite(Image.blend(usgs, warp, 0.5), usgs, mask)
blend.crop((1150, 500, 2250, 1750)).save(out, quality=85)
np.save(out + ".H.npy", H)
