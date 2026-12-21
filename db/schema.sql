-- Petter Deer Camp: Supabase schema.
-- Run once in the Supabase SQL editor. Safe to re-run (idempotent where practical).
-- Access model: ONE shared camp account (Supabase Auth email + passcode as password).
-- Every table is RLS-protected: only allow-listed camp accounts can read/write; everyone else sees nothing.
-- The worker (GitHub Actions) uses the service-role key, which bypasses RLS and never ships to phones.

create table if not exists stands (
  id int primary key,                 -- = Dad's number (1-9)
  number int not null,
  name text not null,                 -- Dad's legend text, verbatim
  kind text not null check (kind in ('stand', 'camp', 'poi')),
  lat double precision not null,
  lon double precision not null,
  good_wind_sectors int[] not null default '{}',  -- 0..7 = N, NE, E, SE, S, SW, W, NW (wind FROM)
  bad_wind_sectors int[] not null default '{}',
  notes text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists gates (
  id serial primary key,
  name text not null,
  lat double precision not null,
  lon double precision not null,
  notes text
);

create table if not exists property (
  id int primary key default 1 check (id = 1),
  name text not null default 'Petter Deer Camp',
  boundary_geojson jsonb,             -- county parcels (StratMap), dissolved
  boundary_hand_geojson jsonb,        -- Dad's hand-drawn line, georeferenced
  trails_geojson jsonb,               -- two-tracks / trails for walk-in routes
  creeks_geojson jsonb,
  cost_grid jsonb,                    -- walking-cost raster for walk-in routes (tools/build_cost_grid.py)
  settings jsonb not null default '{}'::jsonb   -- setupDone, welcomed, hunters[], demoPhotos[], lastSync...
);

alter table property add column if not exists cost_grid jsonb;

create table if not exists sits (
  id bigserial primary key,
  client_id uuid unique not null,     -- created on the phone; dedupes offline retries
  hunter text,
  stand_id int references stands(id),
  started_at timestamptz not null,
  ended_at timestamptz,
  bucks int not null default 0,
  does int not null default 0,
  hogs int not null default 0,
  turkey int not null default 0,
  predators int not null default 0,
  harvested boolean not null default false,
  harvest jsonb,                      -- { points, weight_lb, photo_path }
  notes text,
  wx jsonb,                           -- { windFrom, windMph, tempF, pressureHpa, pressureTrend, source }
  moon_phase real,
  moon_fraction real,
  created_at timestamptz not null default now()
);
create index if not exists sits_started_idx on sits (started_at desc);

create table if not exists cameras (
  id serial primary key,
  spypoint_camera_id text unique,
  nickname text,
  model text default 'FLEX-M'
);

create table if not exists camera_placements (
  id serial primary key,
  camera_id int references cameras(id),
  name text,
  lat double precision,
  lon double precision,
  facing_deg int,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists photos (
  id bigserial primary key,
  spypoint_photo_id text unique,      -- dedupe key for the worker
  camera_id int references cameras(id),
  placement_id int references camera_placements(id),
  captured_at timestamptz,
  storage_path text,
  species text,                       -- buck/doe/hog/other/empty/unknown
  species_source text,                -- 'spypoint' | 'manual' | 'demo'
  is_daylight boolean,
  wx_wind_dir int, wx_wind_mph real, wx_temp_f real, wx_pressure_hpa real, wx_pressure_trend text,
  moon_phase real,
  raw jsonb,
  created_at timestamptz not null default now()
);
create index if not exists photos_captured_idx on photos (captured_at desc);

create table if not exists push_subscriptions (
  id serial primary key,
  endpoint text unique not null,
  subscription jsonb not null,
  prefs jsonb not null default '{"morningDigest": true}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists worker_runs (
  id serial primary key,
  ran_at timestamptz not null default now(),
  ok boolean,
  photos_added int,
  message text
);

create table if not exists checkins (     -- "who's sitting where"
  id bigserial primary key,
  client_id uuid unique not null,
  hunter text not null,
  stand_id int references stands(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists checkins_open_idx on checkins (started_at) where ended_at is null;

-- ---------- Row Level Security: allow-listed camp account(s) only ----------
-- Being "signed in" is not enough: a stranger could sign up on the project. Only emails listed here get in.
create table if not exists camp_members (email text primary key);
alter table camp_members enable row level security;   -- no policies: invisible to the app

create or replace function is_camp_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from camp_members where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

do $$
declare t text;
begin
  foreach t in array array['stands','gates','property','sits','checkins','cameras','camera_placements','photos','push_subscriptions','worker_runs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists camp_rw on %I', t);
    execute format('create policy camp_rw on %I for all to authenticated using (is_camp_member()) with check (is_camp_member())', t);
  end loop;
end $$;

-- ---------- Data API grants ----------
-- The project is created with "grant API access to new tables automatically" OFF.
-- Signed-in users get table privileges (RLS above still limits them to camp members);
-- anonymous visitors get nothing at all. The service role (seed script, worker) gets full access.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
revoke all on camp_members from authenticated;
grant execute on function is_camp_member() to authenticated, service_role;
revoke all on all tables in schema public from anon;

-- ---------- Private photo bucket ----------
insert into storage.buckets (id, name, public) values ('camp-private', 'camp-private', false)
on conflict (id) do nothing;

drop policy if exists camp_photos_rw on storage.objects;
create policy camp_photos_rw on storage.objects for all to authenticated
  using (bucket_id = 'camp-private' and is_camp_member()) with check (bucket_id = 'camp-private' and is_camp_member());

-- After creating the shared camp user in Authentication > Users, allow-list it:
--   insert into camp_members (email) values ('<the camp account email>') on conflict do nothing;

-- ---------- Added 2026-12-21 ----------
-- Camp board, deer sign map, blood trail tracks. Same access model as everything else.
create table if not exists board_items (
  id bigserial primary key, client_id uuid unique not null,
  text text not null, done boolean not null default false,
  created_by text, created_at timestamptz not null default now(), done_at timestamptz
);
create table if not exists sign_marks (
  id bigserial primary key, client_id uuid unique not null,
  kind text not null, lat double precision not null, lon double precision not null,
  note text, photo_path text, hunter text,
  seen_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create table if not exists tracks (
  id bigserial primary key, client_id uuid unique not null,
  hunter text, stand_id int references stands(id),
  started_at timestamptz not null default now(), ended_at timestamptz,
  shot jsonb, hit jsonb, path jsonb, blood jsonb, outcome text, notes text,
  created_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['board_items','sign_marks','tracks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists camp_rw on %I', t);
    execute format('create policy camp_rw on %I for all to authenticated using (is_camp_member()) with check (is_camp_member())', t);
    execute format('grant select, insert, update, delete on %I to authenticated, service_role', t);
    execute format('grant usage, select on sequence %I to authenticated, service_role', t || '_id_seq');
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;
select table_name from information_schema.tables where table_schema = 'public' and table_name in ('board_items','sign_marks','tracks') order by 1;

-- Multi-camera: cameras and their spots can be added/moved from the app (offline-safe client ids).
alter table cameras add column if not exists client_id uuid unique default gen_random_uuid();
alter table cameras add column if not exists created_at timestamptz not null default now();
alter table cameras add column if not exists active boolean not null default true;
alter table camera_placements add column if not exists client_id uuid unique default gen_random_uuid();
alter table camera_placements add column if not exists camera_client_id uuid;
alter table camera_placements add column if not exists created_at timestamptz not null default now();
alter table camera_placements add column if not exists notes text;
select table_name, column_name from information_schema.columns
where table_schema = 'public' and table_name in ('cameras', 'camera_placements') and column_name in ('client_id', 'camera_client_id', 'created_at', 'active', 'notes') order by 1, 2;
