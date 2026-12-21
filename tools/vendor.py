"""Download npm tarballs from the official registry, verify sha512 integrity, extract chosen files into public/vendor."""
import sys, json, hashlib, base64, tarfile, io, os, requests
PKGS = {  # name: (version or 'latest', [(path in tarball, dest)])
    "leaflet": ("1.9.4", [("package/dist/leaflet.js", "leaflet/leaflet.js"), ("package/dist/leaflet.css", "leaflet/leaflet.css"),
                          ("package/dist/images/marker-icon.png", "leaflet/images/marker-icon.png"), ("package/LICENSE", "leaflet/LICENSE")]),
    "suncalc": ("1.9.0", [("package/suncalc.js", "suncalc/suncalc.js"), ("package/LICENSE", "suncalc/LICENSE")]),
    "@supabase/supabase-js": ("latest", [("package/dist/umd/supabase.js", "supabase/supabase.js"), ("package/LICENSE", "supabase/LICENSE")]),
}
s = requests.Session(); s.headers["User-Agent"] = "deer-camp-build/0.1"
for name, (ver, files) in PKGS.items():
    meta = s.get(f"https://registry.npmjs.org/{name.replace('/', '%2F')}", timeout=60).json()
    if ver == "latest": ver = meta["dist-tags"]["latest"]
    dist = meta["versions"][ver]["dist"]
    blob = s.get(dist["tarball"], timeout=120).content
    algo, b64 = dist["integrity"].split("-", 1)
    ok = base64.b64encode(hashlib.new(algo, blob).digest()).decode() == b64
    print(f"{name}@{ver} {dist['tarball'].split('/')[2]} {len(blob)} bytes integrity {algo} {'OK' if ok else 'MISMATCH'}")
    if not ok: sys.exit(1)
    tf = tarfile.open(fileobj=io.BytesIO(blob))
    names = tf.getnames()
    for src, dst in files:
        if src not in names:
            alt = [n for n in names if n.lower() == src.lower() or n.lower().startswith(src.lower().rsplit('.',1)[0])]
            if not alt: print("  missing", src); continue
            src = alt[0]
        out = os.path.join("public", "vendor", dst); os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, "wb").write(tf.extractfile(src).read()); print("  ->", out)
