"""Load the private camp data (private/camp.geojson) into Supabase.

Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the environment (never from a file in the repo).
Upserts stands (keeping any wind sectors Dad already set), gates, and the property row.
Optional: --photos DIR uploads demo photos to the private bucket and lists them in property.settings.demoPhotos.

    python tools/seed_supabase.py
    python tools/seed_supabase.py --photos private/demo-photos
"""
import argparse, json, os, pathlib, re, sys, requests

ap = argparse.ArgumentParser(); ap.add_argument("--photos"); ap.add_argument("--data", default="private/camp.geojson")
args = ap.parse_args()
# Secrets come from the environment or from private/.env (git-ignored). Never print them.
envfile = pathlib.Path("private/.env")
if envfile.exists():
    for line in envfile.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1); os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SECRET_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
if not URL or not KEY: sys.exit("Set SUPABASE_URL and SUPABASE_SECRET_KEY (in private/.env or the environment) first.")
# New-style secret keys (sb_secret_...) go only in the apikey header; legacy JWT keys also go in Authorization.
H = {"apikey": KEY, "Content-Type": "application/json"}
if not KEY.startswith("sb_secret_"): H["Authorization"] = f"Bearer {KEY}"

def rest(method, path, **kw):
    r = requests.request(method, f"{URL}/rest/v1/{path}", headers={**H, **kw.pop("headers", {})}, timeout=60, **kw)
    if r.status_code >= 300: sys.exit(f"{method} {path}: {r.status_code} {r.text}")
    return r.json() if r.text else None

fc = json.load(open(args.data))
feats = fc["features"]
existing = {s["id"]: s for s in rest("GET", "stands?select=id,good_wind_sectors,bad_wind_sectors")}
stands = []
for f in feats:
    p = f["properties"]
    if p.get("kind") in ("stand", "camp", "poi"):
        old = existing.get(p["number"], {})
        stands.append({"id": p["number"], "number": p["number"], "name": p["name"], "kind": p["kind"],
                       "lat": f["geometry"]["coordinates"][1], "lon": f["geometry"]["coordinates"][0],
                       "good_wind_sectors": old.get("good_wind_sectors", []), "bad_wind_sectors": old.get("bad_wind_sectors", [])})
rest("POST", "stands", json=stands, headers={"Prefer": "resolution=merge-duplicates"})
print(f"stands: {len(stands)}")

rest("DELETE", "gates?id=gt.0")
gates = [{"name": f["properties"]["name"], "lat": f["geometry"]["coordinates"][1], "lon": f["geometry"]["coordinates"][0]}
         for f in feats if f["properties"].get("kind") == "gate"]
rest("POST", "gates", json=gates)
print(f"gates: {len(gates)}")

pick = lambda k: next((f for f in feats if f["properties"].get("kind") == k), None)
prop = rest("GET", "property?id=eq.1&select=settings")
settings = prop[0]["settings"] if prop else {}

if args.photos:
    demo = []
    for i, fp in enumerate(sorted(pathlib.Path(args.photos).glob("*.jp*g"))):
        path = f"demo/{i:02d}{fp.suffix.lower()}"
        r = requests.post(f"{URL}/storage/v1/object/camp-private/{path}", data=fp.read_bytes(), timeout=120,
                          headers={**{k: v for k, v in H.items() if k != "Content-Type"}, "Content-Type": "image/jpeg", "x-upsert": "true"})
        if r.status_code >= 300: sys.exit(f"upload {fp.name}: {r.status_code} {r.text}")
        demo.append({"path": path, "caption": re.sub(r"^\d+_", "", fp.stem).replace("_", " ")})
    settings["demoPhotos"] = demo
    print(f"demo photos: {len(demo)}")

row = {"id": 1, "name": "Petter Deer Camp", "boundary_geojson": pick("boundary_parcel"), "boundary_hand_geojson": pick("boundary_hand"),
       "trails_geojson": pick("trails"), "creeks_geojson": pick("creeks"), "settings": settings,
       "cost_grid": json.load(open("private/cost_grid.json")) if os.path.exists("private/cost_grid.json") else None}
rest("POST", "property", json=row, headers={"Prefer": "resolution=merge-duplicates"})
print("property: ok")
