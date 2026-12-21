"""Upload the rendered leaf-off tiles (private/leafoff) into the private camp storage bucket.

Reads SUPABASE_URL / SUPABASE_SECRET_KEY from private/.env. Tiles go to camp-private/tiles/leafoff/{z}/{x}/{y}.webp
and the manifest to camp-private/tiles/leafoff/manifest.json (uploaded last, so the app only sees a complete set).
"""
import concurrent.futures as cf, json, os, pathlib, sys, requests

env = {}
for line in pathlib.Path("private/.env").read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.lstrip().startswith("#"):
        k, v = line.split("=", 1); env[k.strip()] = v.strip()
URL, KEY = env["SUPABASE_URL"].rstrip("/"), env["SUPABASE_SECRET_KEY"]
H = {"apikey": KEY, "x-upsert": "true", "cache-control": "max-age=31536000"}
if not KEY.startswith("sb_secret_"): H["Authorization"] = f"Bearer {KEY}"
root = pathlib.Path("private/leafoff")
manifest = json.load(open(root / "manifest.json"))
s = requests.Session()

def put(rel, ctype):
    data = (root / "tiles" / rel).read_bytes() if rel != "manifest.json" else (root / "manifest.json").read_bytes()
    for attempt in range(3):
        r = s.post(f"{URL}/storage/v1/object/camp-private/tiles/leafoff/{rel}", data=data, headers={**H, "Content-Type": ctype}, timeout=120)
        if r.status_code < 300: return True
    print("FAILED", rel, r.status_code, r.text[:120]); return False

tiles = [f"{t}.webp" for t in manifest["tiles"]]
with cf.ThreadPoolExecutor(6) as ex:
    ok = sum(ex.map(lambda t: put(t, "image/webp"), tiles))
print(f"uploaded {ok}/{len(tiles)} tiles")
if ok == len(tiles):
    put("manifest.json", "application/json"); print("manifest uploaded")
else:
    sys.exit("not all tiles uploaded; manifest withheld")
