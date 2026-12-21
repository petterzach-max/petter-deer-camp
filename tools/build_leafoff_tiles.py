"""One-time render of the StratMap 2020 3-inch leaf-off imagery into map tiles for the property.

The TxGIO server takes ~40 s per tile, too slow to use live. So this pulls 4096 px chunks (one per
z16 tile, = 8x8 z19 tiles at ~15 cm/px), cuts them into 512 px WebP tiles for zooms 14-19, skips empty
(no-data) tiles, and writes private/leafoff/tiles/{z}/{x}/{y}.webp plus a manifest. Output is private.
"""
import io, json, math, os, sys, time, concurrent.futures as cf
import requests
from PIL import Image
from shapely.geometry import shape, box

URL = "https://imagery.geographic.texas.gov/server/rest/services/StratMap/StratMap20_NCCIR_CapArea_McLennan/ImageServer/exportImage"
OUT = "private/leafoff"
W = 20037508.342789244
H = {"User-Agent": "deer-camp-build/0.1"}

def tile_bounds(x, y, z):
    s = 2 * W / 2 ** z; x0 = -W + x * s; y1 = W - y * s
    return x0, y1 - s, x0 + s, y1

def merc(lon, lat):
    return lon * W / 180, math.log(math.tan((90 + lat) * math.pi / 360)) * 6378137

fc = json.load(open("private/camp.geojson", encoding="utf-8"))
bnd = shape(next(f for f in fc["features"] if f["properties"]["kind"] == "boundary_parcel")["geometry"]).buffer(0.0008)  # ~80 m margin
bm = box(*merc(*bnd.bounds[:2]), *merc(*bnd.bounds[2:]))
from shapely.ops import transform
bnd_m = transform(lambda x, y, z=None: merc(x, y), bnd)

def z16_tiles():
    n = 2 ** 16; minx, miny, maxx, maxy = bm.bounds
    x0, x1 = int((minx + W) / (2 * W) * n), int((maxx + W) / (2 * W) * n)
    y0, y1 = int((W - maxy) / (2 * W) * n), int((W - miny) / (2 * W) * n)
    return [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1) if box(*tile_bounds(x, y, 16)).intersects(bnd_m)]

def fetch_chunk(xy):
    x, y = xy; path = f"{OUT}/chunks/{x}_{y}.png"
    if os.path.exists(path): return xy, "cached"
    b = ",".join(f"{v:.3f}" for v in tile_bounds(x, y, 16))
    for attempt in range(4):
        try:
            t = time.time()
            r = requests.get(URL, params=dict(bbox=b, bboxSR=3857, imageSR=3857, size="4096,4096", format="png32", transparent="true", f="image"), headers=H, timeout=900)
            if "image" not in r.headers.get("content-type", ""): raise RuntimeError(r.text[:200])
            Image.open(io.BytesIO(r.content)).verify()
            open(path, "wb").write(r.content)
            return xy, f"{time.time() - t:.0f}s {len(r.content) // 1024} KB"
        except Exception as e:
            err = e; time.sleep(10 * (attempt + 1))
    return xy, f"FAILED {err}"

def save_tile(img, z, x, y, manifest):
    a = img.getchannel("A")
    if a.getextrema()[1] == 0: return  # all transparent: no imagery here
    d = f"{OUT}/tiles/{z}/{x}"; os.makedirs(d, exist_ok=True)
    img.save(f"{d}/{y}.webp", "WEBP", quality=78, method=6)
    manifest.append(f"{z}/{x}/{y}")

def cut():
    manifest, chunks = [], {}
    for f in os.listdir(f"{OUT}/chunks"):
        x, y = map(int, f[:-4].split("_")); chunks[(x, y)] = f"{OUT}/chunks/{f}"
    for (x, y), p in chunks.items():
        im = Image.open(p).convert("RGBA")
        for z, size in ((19, 4096), (18, 2048), (17, 1024), (16, 512)):
            k = 2 ** (z - 16); sub = im if size == 4096 else im.resize((size, size), Image.LANCZOS)
            for i in range(k):
                for j in range(k):
                    save_tile(sub.crop((i * 512, j * 512, i * 512 + 512, j * 512 + 512)), z, x * k + i, y * k + j, manifest)
    # z15, z14: stitch the z16 tiles we just made
    for z in (15, 14):
        k = 2 ** (16 - z); parents = {(x // k, y // k) for (x, y) in chunks}
        for (px, py) in parents:
            canvas = Image.new("RGBA", (512 * k, 512 * k), (0, 0, 0, 0))
            for i in range(k):
                for j in range(k):
                    f = f"{OUT}/tiles/16/{px * k + i}/{py * k + j}.webp"
                    if os.path.exists(f): canvas.paste(Image.open(f).convert("RGBA"), (i * 512, j * 512))
            save_tile(canvas.resize((512, 512), Image.LANCZOS), z, px, py, manifest)
    json.dump({"layer": "StratMap 2020 3-inch leaf-off (TxGIO/CAPCOG)", "tileSize": 512, "minZoom": 14, "maxZoom": 19, "tiles": sorted(manifest)},
              open(f"{OUT}/manifest.json", "w"))
    print(f"cut {len(manifest)} tiles")

if __name__ == "__main__":
    os.makedirs(f"{OUT}/chunks", exist_ok=True)
    todo = z16_tiles(); print(f"{len(todo)} chunks to fetch", flush=True)
    with cf.ThreadPoolExecutor(3) as ex:
        for xy, msg in ex.map(fetch_chunk, todo):
            print(xy, msg, flush=True)
    cut()
