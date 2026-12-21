# Petter Deer Camp

A small installable web app (PWA) for one family deer lease: which stands to hunt for today's wind, a map with
downwind scent cones, a sit log, and (soon) a trail-camera feed. Runs on an iPhone home screen. Costs $0/month.

**This repository holds code only.** Stand locations, the property boundary, photos and credentials live in
Supabase (private, row-level security) and in a local `private/` folder that is git-ignored. Never commit them.

## Stack

- Static app in `public/` (no build step): Leaflet, SunCalc, supabase-js vendored in `public/vendor/` (npm, hash-verified by `tools/vendor.py`)
- Imagery: USDA NAIP 2022 (60 cm) via TxGIO, plus USGS The National Map; both public domain
- Weather: Open-Meteo (primary), National Weather Service (fallback); no keys
- Data: Supabase free tier (Postgres + Auth + Storage)
- Hosting: Vercel Hobby (`vercel.json` serves `public/`)

## Run locally

```
python -m http.server 5173 --bind 127.0.0.1
```
Open http://localhost:5173/public/. With Supabase unset in `public/config.js`, the app runs in local mode and
reads `private/camp.geojson`. Unit tests: http://localhost:5173/public/tests/.

## One-time setup

1. **Supabase** (free): create a project, then run `db/schema.sql` in the SQL editor.
2. **Authentication → Providers → Email**: turn **off** "Allow new users to sign up". Then add one user,
   the shared camp account (an email you control, and the camp passcode as its password).
3. Allow-list that account in the SQL editor:
   `insert into camp_members (email) values ('<camp email>');`
4. Put the project URL, the **anon** key and the camp email in `public/config.js`. The anon key is meant to be public.
5. Load the private data (uses the **service-role** key from your shell; never put it in a file):
   ```
   $env:SUPABASE_URL = "https://<project>.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY = "<service role key>"
   python tools/seed_supabase.py --photos private/demo-photos
   ```
6. **Vercel**: import the GitHub repo, framework "Other", no build command. It serves `public/`.
7. On the iPhone: open the Vercel URL in Safari → Share → **Add to Home Screen** → open it from the home screen →
   enter the passcode.

## Wind convention

Wind direction is where the wind comes **from**. Scent travels toward `(from + 180) % 360`. Scent cones and
arrows point downwind. See `public/js/wind.js` and the tests.

## Regulations

Shooting hours are shown as ½ hour before sunrise to ½ hour after sunset (TPWD Outdoor Annual 2026–27).
The app tells users to check current TPWD regulations. It does not show seasons or bag limits.

## Keepalive and backups (GitHub Actions, runs in the cloud)

`.github/workflows/keepalive.yml` runs Mondays and Thursdays. It pings Supabase (free projects pause after
7 idle days), saves an **encrypted** backup of the camp tables as a 90-day artifact, and re-enables its own
schedule so GitHub doesn't disable it. Repository secrets needed: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
`BACKUP_PASSPHRASE`.

Restore a backup (download the artifact from the Actions run first):
```
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in camp-backup.tgz.enc -out backup.tgz
tar xzf backup.tgz
```
