"""Fetch a USGS National Map imagery mosaic (public domain) for a bbox, as PNG + world params."""
import math, sys, json, io, time, requests
from PIL import Image

URL = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"

def deg2num(lat, lon, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y

def main(s, w, n_, e, z, out):
    x0, y0 = deg2num(n_, w, z); x1, y1 = deg2num(s, e, z)
    tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
    W, H = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256
    img = Image.new("RGB", (W, H))
    sess = requests.Session(); sess.headers["User-Agent"] = "deer-camp-georef/0.1"
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            r = sess.get(URL.format(z=z, x=tx, y=ty), timeout=30); r.raise_for_status()
            img.paste(Image.open(io.BytesIO(r.content)).convert("RGB"), ((tx - tx0) * 256, (ty - ty0) * 256))
    img.save(out + ".png")
    json.dump({"z": z, "tx0": tx0, "ty0": ty0}, open(out + ".json", "w"))
    print(out, W, H)

if __name__ == "__main__":
    a = sys.argv[1:]
    main(*map(float, a[:4]), int(a[4]), a[5])
